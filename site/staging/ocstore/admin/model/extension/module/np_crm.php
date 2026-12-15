<?php

use Np\CrmStage;
use Np\CrmPayment;
use Np\CrmDocument;
use Np\CrmConversions;
use Np\CrmSchedule;
use Np\CrmIntake;
use Np\CrmTask;
use Np\CrmAccess;

require_once DIR_SYSTEM . 'library/np/crmschedule.php';
require_once DIR_SYSTEM . 'library/np/crmtask.php';
require_once DIR_SYSTEM . 'library/np/crmaccess.php';

class ModelExtensionModuleNpCrm extends Model {
	public function role() {
		return CrmAccess::role($this->user->hasPermission('modify', 'user/user_permission'),
			(int)$this->user->getGroupId(), (array)$this->config->get('module_np_crm_groups'));
	}

	private function dealsScope($role) {
		return CrmAccess::deals($role, (int)$this->user->getId());
	}

	private function visitsScope($role) {
		return CrmAccess::visits($role, (int)$this->user->getId());
	}

	public function leadRows(string $role, array $filters, int $limit, int $offset = 0): array {
		require_once DIR_SYSTEM . 'library/np/leadregistry.php';
		return Np\LeadRegistry::rows($this->db, DB_PREFIX, CrmAccess::leads($role, (int)$this->user->getId()), $filters, $limit, $offset);
	}

	public function leadDetail(string $role, int $id): array {
		require_once DIR_SYSTEM . 'library/np/leadregistry.php';
		$lead = Np\LeadRegistry::detail($this->db, DB_PREFIX, CrmAccess::leads($role, (int)$this->user->getId()), $id);
		if ($lead && !$lead['anonymized_at']) {
			$this->audit('lead', $id, 'view_pd');
		}
		return $lead;
	}

	public function retryLeadDelivery(string $role, int $lead, int $queue): bool {
		if (!in_array($role, array('admin', 'leader'), true)
				|| !$this->user->hasPermission('modify', 'extension/module/np_crm')) {
			return false;
		}
		require_once DIR_SYSTEM . 'library/np/leadqueue.php';
		$worker = new Np\LeadQueue($this->db, DB_PREFIX, $this->config);
		return $worker->retryFailed($lead, $queue, (int)$this->user->getId());
	}

	public function auditLeadExport(string $format, int $count): void {
		$this->audit('lead_registry', 0, 'export', array('format' => $format, 'count' => $count));
	}

	public function pipelines() {
		return $this->db->query("SELECT pipeline_id, name FROM " . DB_PREFIX . "np_crm_pipeline WHERE active = 1 ORDER BY sort, pipeline_id")->rows;
	}

	public function importContacts(string $role, string $csv): array {
		if (!in_array($role, array('admin', 'leader'), true)) {
			throw new InvalidArgumentException('Импорт контактов недоступен для вашей роли.');
		}
		require_once DIR_SYSTEM . 'library/np/crmcontactimport.php';
		$contacts = Np\CrmContactImport::parse($csv);
		$table = DB_PREFIX . 'np_crm_contact';
		$created = 0;
		$this->db->query('START TRANSACTION');
		try {
			foreach ($contacts as $row) {
				$values = array_map(function (string $value): string {
					return $value === '' ? 'NULL' : "'" . $this->db->escape($value) . "'";
				}, $row);
				$values['consent_pd'] = $row['consent_pd_at'] !== '' ? 1 : 0;
				$this->db->query("INSERT INTO $table (phone, name, email, consent_pd_version, consent_pd_at, consent_pd) VALUES
					(" . implode(', ', $values) . ") ON DUPLICATE KEY UPDATE contact_id = contact_id");
				if ($this->db->countAffected() > 0) {
					$this->audit('contact', $this->db->getLastId(), 'create', array('source' => 'csv'));
					$created++;
				}
			}
			$summary = array('created' => $created, 'existing' => count($contacts) - $created);
			$this->audit('contact_import', 0, 'import', $summary);
			$this->db->query('COMMIT');
			return $summary;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function createDeal(string $role, int $pipeline, int $manager, array $input): array {
		if (!in_array($role, array('admin', 'leader', 'manager'), true)) {
			throw new InvalidArgumentException('Создание сделки недоступно.');
		}
		require_once DIR_SYSTEM . 'library/np/crmintake.php';
		require_once DIR_SYSTEM . 'library/np/leadform.php';
		$phone = $input['phone'] ?? '';
		$source = $input['source'] ?? '';
		$key = $input['intake_key'] ?? '';
		if (!is_string($phone) || !preg_match('/\A[0-9+()\p{Zs}.\-]{10,40}\z/u', $phone) || !($phone = NpLeadForm::normalizePhone($phone))) {
			throw new InvalidArgumentException('Укажите российский номер телефона, 10 цифр после +7.');
		}
		if (!in_array($source, array('phone', 'manual'), true) || !is_string($key) || !preg_match('/\A[a-f0-9]{32}\z/', $key)) {
			throw new InvalidArgumentException('Обновите форму и выберите источник обращения.');
		}
		if (($input['consent'] ?? '') !== '1') {
			throw new InvalidArgumentException('Подтвердите, что клиент дал согласие на обработку персональных данных.');
		}
		$fields = array();
		foreach (array('name' => 100, 'address' => 500) as $field => $limit) {
			$value = $input[$field] ?? '';
			if (!is_string($value) || !preg_match('/\A[^\p{C}<>]*\z/u', $value) || mb_strlen($value) > $limit) {
				throw new InvalidArgumentException('Проверьте имя и адрес клиента.');
			}
			$fields[$field] = trim($value) === '' ? 'NULL' : "'" . $this->db->escape(trim($value)) . "'";
		}
		$user = (int)$this->user->getId();
		$managers = $role === 'manager' ? array($user) : array_map('intval', array_column($this->activeStaff('manager'), 'user_id'));
		$manager = $role === 'manager' ? $user : $manager;
		if ($manager && !in_array($manager, $managers, true)) {
			throw new InvalidArgumentException('Выберите активного ответственного менеджера.');
		}
		$prefix = DB_PREFIX;
		$deals = "`{$prefix}np_crm_deal`";
		$contacts = "`{$prefix}np_crm_contact`";
		$activities = "`{$prefix}np_crm_activity`";
		$version = $this->db->escape(NpLeadForm::CONSENT_VERSION);
		$managerId = $manager ?: 'NULL';
		$this->db->query('START TRANSACTION');
		try {
			$this->db->query("INSERT INTO $contacts (phone) VALUES ('$phone')
				ON DUPLICATE KEY UPDATE contact_id = contact_id");
			$newContact = $this->db->countAffected() > 0;
			$contact = $this->db->query("SELECT contact_id, anonymized_at FROM $contacts WHERE phone = '$phone' FOR UPDATE")->row;
			$contactId = (int)$contact['contact_id'];
			$start = CrmIntake::opening($this->db, $prefix, $pipeline);
			if (!$start) {
				throw new InvalidArgumentException('Выберите активную воронку с начальным этапом.');
			}
			$recent = CrmIntake::recent($this->db, $prefix, $contactId, $pipeline);
			$scope = $this->dealsScope($role);
			$owned = $role !== 'manager' || $newContact || ($recent
				? (int)$recent['responsible_id'] === $user
				: (bool)$this->db->query("SELECT deal_id FROM $deals d WHERE contact_id = $contactId AND $scope LIMIT 1 FOR UPDATE")->row);
			if (!$owned || $contact['anonymized_at']) {
				throw new InvalidArgumentException('Сделка недоступна. Обратитесь к руководителю продаж.');
			}
			$stage = (int)$start['stage_id'];
			$deal = (int)($recent['deal_id'] ?? 0);
			$created = !$deal;
			if ($created) {
				$title = $source === 'phone' ? 'Входящий звонок' : 'Ручная сделка';
				$this->db->query("INSERT INTO $deals SET pipeline_id = $pipeline, stage_id = $stage,
					contact_id = $contactId, title = '$title', address = {$fields['address']},
					source = '$source', responsible_id = $managerId");
				$deal = (int)$this->db->getLastId();
				$this->audit('deal', $deal, 'create', array('source' => $source));
			}
			$this->db->query("UPDATE $contacts SET name = COALESCE(name, {$fields['name']})
				WHERE contact_id = $contactId AND name IS NULL");
			$nameChanged = $this->db->countAffected() > 0;
			$this->db->query("UPDATE $contacts SET consent_pd = 1, consent_pd_version = '$version',
				consent_pd_at = CURRENT_TIMESTAMP, consent_lead_id = NULL, consent_revoked_at = NULL
				WHERE contact_id = $contactId AND (consent_pd = 0 OR consent_pd_at IS NULL
				OR NOT (consent_pd_version <=> '$version') OR consent_revoked_at IS NOT NULL)");
			$consentRecorded = $this->db->countAffected() > 0;
			if ($newContact || $consentRecorded || $nameChanged) {
				$this->audit('contact', $contactId, $newContact ? 'create' : 'update',
					array('consent_recorded' => $consentRecorded, 'source' => $source));
			}
			if ($source === 'phone') {
				$request = $user . ':' . $key;
				$this->db->query("INSERT INTO $activities (deal_id, contact_id, type, call_direction, user_id, provider, external_id)
					VALUES ($deal, $contactId, 'call', 'in', $user, 'crm_manual', '$request')
					ON DUPLICATE KEY UPDATE activity_id = activity_id");
				if (!$this->db->countAffected()) {
					$recorded = $this->db->query("SELECT deal_id FROM $activities
						WHERE provider = 'crm_manual' AND external_id = '$request' FOR UPDATE")->row;
					if ((int)$recorded['deal_id'] !== $deal) {
						throw new InvalidArgumentException('Форма уже отправлена. Откройте новую форму сделки.');
					}
				} else {
					$this->audit('deal', $deal, 'update', array('incoming_call' => true));
				}
				$this->db->query("UPDATE $deals SET first_call_at = CURRENT_TIMESTAMP WHERE deal_id = $deal AND first_call_at IS NULL");
			}
			$this->db->query('COMMIT');
			return array('deal_id' => $deal, 'created' => $created);
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function listDeals($role, $pipelineId, $page, int $stage = 0, string $state = '') {
		$scope = $this->dealsScope($role);
		$id = (int)$pipelineId;
		$offset = (max(1, (int)$page) - 1) * 50;
		$scope .= $stage ? " AND d.stage_id = $stage" : '';
		$scope .= $state === 'open' ? ' AND d.is_closed = 0' : ($state === 'closed' ? ' AND d.is_closed = 1' : '');
		return $this->db->query("SELECT d.deal_id, d.amount, d.created_at, s.name AS stage_name
			FROM " . DB_PREFIX . "np_crm_deal d JOIN " . DB_PREFIX . "np_crm_stage s USING(stage_id)
			WHERE $scope AND d.pipeline_id = $id ORDER BY d.deal_id DESC LIMIT 51 OFFSET $offset")->rows;
	}

	public function pipelineStages(int $pipeline): array {
		return $this->db->query("SELECT stage_id, code, name, sort, color, sla_hours, required_fields, is_won, is_lost, active
			FROM " . DB_PREFIX . "np_crm_stage WHERE pipeline_id = $pipeline ORDER BY sort, stage_id")->rows;
	}

	public function board($role, int $pipeline): array {
		$scope = $this->dealsScope($role);
		$stages = array_column($this->pipelineStages($pipeline), null, 'stage_id');
		$prefix = DB_PREFIX;
		$localNow = CrmSchedule::moscowTime('UNIX_TIMESTAMP()');
		$localStage = CrmSchedule::moscowTime('UNIX_TIMESTAMP(d.stage_changed_at)');
		$hours = CrmSchedule::hours($this->config);
		$elapsed = CrmSchedule::workingSeconds($localNow, $hours) . ' - ' . CrmSchedule::workingSeconds($localStage, $hours);
		$rows = $this->db->query("SELECT d.deal_id, d.stage_id, d.amount, CASE
			WHEN s.sla_hours IS NOT NULL THEN $elapsed > s.sla_hours * 3600
			WHEN s.code = 'measure_scheduled' THEN d.measure_at < $localNow
			WHEN s.code IN ('install_scheduled', 'install') THEN d.install_at < $localNow
			ELSE 0 END AS overdue
			FROM `{$prefix}np_crm_deal` d JOIN `{$prefix}np_crm_stage` s USING (stage_id)
			WHERE $scope AND d.pipeline_id = $pipeline AND d.is_closed = 0 AND d.anonymized_at IS NULL
			ORDER BY d.stage_id, d.sort, d.deal_id")->rows;
		foreach ($rows as $deal) {
			$stage = (int)$deal['stage_id'];
			if (isset($stages[$stage])) {
				$stages[$stage]['deals'][] = $deal;
			}
		}
		return $stages;
	}

	public function lostReasons(int $pipeline): array {
		return $this->db->query("SELECT lost_reason_id, name FROM " . DB_PREFIX . "np_crm_lost_reason
			WHERE active = 1 AND (pipeline_id = $pipeline OR pipeline_id IS NULL) ORDER BY sort, lost_reason_id")->rows;
	}

	public function stageChanges($role, int $deal): array {
		$prefix = DB_PREFIX;
		$scope = $this->dealsScope($role);
		return $this->db->query("SELECT a.created_at, prior.name AS previous_stage, target.name AS next_stage
			FROM `{$prefix}np_crm_activity` a JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			LEFT JOIN `{$prefix}np_crm_stage` prior ON prior.stage_id = JSON_EXTRACT(a.payload, '$.from')
			LEFT JOIN `{$prefix}np_crm_stage` target ON target.stage_id = JSON_EXTRACT(a.payload, '$.to')
			WHERE d.deal_id = $deal AND a.type = 'stage' AND $scope
			ORDER BY a.activity_id DESC LIMIT 50")->rows;
	}

	public function timeline(string $role, int $deal, int $offset = 0): array {
		if (!in_array($role, array('admin', 'leader', 'manager'), true)) {
			return array();
		}
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$clock = CrmSchedule::moscowTime('UNIX_TIMESTAMP(events.created_at)');
		return $this->db->query("SELECT events.*, $clock AS created_moscow, u.firstname, u.lastname FROM (
			SELECT a.activity_id AS event_id, a.created_at, a.lead_id, a.type, a.call_direction, a.user_id,
				prior.name AS previous_stage, target.name AS next_stage,
				CASE WHEN a.type = 'note' THEN JSON_UNQUOTE(JSON_EXTRACT(a.payload, '$.text')) END AS note,
				CASE WHEN a.type = 'file' THEN JSON_EXTRACT(a.payload, '$.task_id') END AS visit_id
			FROM `{$prefix}np_crm_activity` a JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			LEFT JOIN `{$prefix}np_crm_stage` prior ON a.type = 'stage' AND prior.stage_id = JSON_EXTRACT(a.payload, '$.from')
			LEFT JOIN `{$prefix}np_crm_stage` target ON a.type = 'stage' AND target.stage_id = JSON_EXTRACT(a.payload, '$.to')
			WHERE d.deal_id = $deal AND $scope AND a.type IN ('lead', 'call', 'stage', 'file', 'note')
			UNION ALL
			SELECT q.queue_id, q.sent_at, l.lead_id, 'email', NULL, NULL, NULL, NULL, NULL, NULL
			FROM `{$prefix}np_lead` l JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			JOIN `{$prefix}np_lead_queue` q ON q.lead_id = l.lead_id AND q.channel = 'email'
			WHERE d.deal_id = $deal AND $scope AND q.status = 'sent' AND q.sent_at IS NOT NULL
		) events LEFT JOIN `{$prefix}user` u ON u.user_id = events.user_id
		ORDER BY events.created_at DESC, events.type, events.event_id DESC LIMIT 26 OFFSET $offset")->rows;
	}

	public function addNote(string $role, int $deal, $note, $key): bool {
		if (!in_array($role, array('admin', 'leader', 'manager'), true) || !is_string($note) || !is_string($key)
			|| !preg_match('/\A[a-f0-9]{32}\z/', $key) || !preg_match('/\A[^\x00-\x08\x0B\x0C\x0E-\x1F\x7F]*\z/u', $note)
			|| trim($note) === '' || mb_strlen($note) > 1000) {
			return false;
		}
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$user = (int)$this->user->getId();
		$request = $user . ':' . $key;
		$payload = $this->db->escape(json_encode(array('text' => trim($note)), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
		$events = "`{$prefix}np_crm_activity`";
		$this->db->query('START TRANSACTION');
		try {
			$row = $this->db->query("SELECT contact_id FROM `{$prefix}np_crm_deal` d
				WHERE d.deal_id = $deal AND d.anonymized_at IS NULL AND $scope FOR UPDATE")->row;
			if (!$row) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$contact = (int)$row['contact_id'] ?: 'NULL';
			$this->db->query("INSERT INTO $events (deal_id, contact_id, type, payload, user_id, provider, external_id)
				VALUES ($deal, $contact, 'note', '$payload', $user, 'crm_note', '$request')
				ON DUPLICATE KEY UPDATE activity_id = activity_id");
			if ($this->db->countAffected() > 0) {
				$this->audit('deal', $deal, 'update', array('note_added' => true));
			}
			$exists = $this->db->query("SELECT activity_id FROM $events WHERE deal_id = $deal
				AND provider = 'crm_note' AND external_id = '$request'")->num_rows > 0;
			$this->db->query('COMMIT');
			return $exists;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function saveStage($role, int $pipeline, int $id, array $input): void {
		if (!in_array($role, array('admin', 'leader'), true)) {
			throw new InvalidArgumentException('Настройки этапов доступны руководителю продаж.');
		}
		require_once DIR_SYSTEM . 'library/np/crmstage.php';
		$values = CrmStage::settings($input);
		$prefix = DB_PREFIX;
		$name = $this->db->escape($values['name']);
		$color = $values['color'];
		$sort = $values['sort'];
		$sla = $values['sla_hours'] === '' ? 'NULL' : $values['sla_hours'];
		$required = $this->db->escape(json_encode($values['required'], JSON_THROW_ON_ERROR));
		$this->db->query('START TRANSACTION');
		try {
			if (!$this->db->query("SELECT 1 FROM `{$prefix}np_crm_pipeline` WHERE pipeline_id = $pipeline AND active = 1 FOR UPDATE")->num_rows) {
				throw new InvalidArgumentException('Выберите активную воронку.');
			}
			$fields = "name = '$name', color = '$color', sort = $sort, sla_hours = $sla, required_fields = '$required'";
			if ($id) {
				if (!$this->db->query("SELECT 1 FROM `{$prefix}np_crm_stage` WHERE pipeline_id = $pipeline AND stage_id = $id AND active = 1")->num_rows) {
					throw new InvalidArgumentException('Этап не найден в этой воронке.');
				}
				$this->db->query("UPDATE `{$prefix}np_crm_stage` SET $fields WHERE stage_id = $id");
			} else {
				$code = 'custom_' . bin2hex(random_bytes(6));
				$this->db->query("INSERT INTO `{$prefix}np_crm_stage` SET $fields, pipeline_id = $pipeline, code = '$code'");
				$id = (int)$this->db->getLastId();
			}
			$this->audit('stage', $id, 'update', array('pipeline_id' => $pipeline));
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function moveStage($role, int $pipeline, int $id, int $from, int $to, int $reason): void {
		if (!in_array($role, array('admin', 'leader', 'manager'), true)) {
			throw new InvalidArgumentException('У вашей роли нет прав менять этап сделки.');
		}
		require_once DIR_SYSTEM . 'library/np/crmstage.php';
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$this->db->query('START TRANSACTION');
		try {
			if (!$this->db->query("SELECT 1 FROM `{$prefix}np_crm_pipeline` WHERE pipeline_id = $pipeline AND active = 1 FOR UPDATE")->num_rows) {
				throw new InvalidArgumentException('Выберите активную воронку.');
			}
			$deal = $this->db->query("SELECT d.* FROM `{$prefix}np_crm_deal` d
				WHERE $scope AND d.deal_id = $id AND d.pipeline_id = $pipeline AND d.is_closed = 0 AND d.anonymized_at IS NULL FOR UPDATE")->row;
			$stages = array_column($this->pipelineStages($pipeline), null, 'stage_id');
			if (!$deal || (int)$deal['stage_id'] !== $from) {
				throw new InvalidArgumentException('Сделка недоступна на выбранном этапе. Обновите доску.');
			}
			$target = $stages[$to] ?? array();
			if ($from === $to || empty($target['active']) || !isset($stages[$from])) {
				throw new InvalidArgumentException('Выберите другой активный этап этой воронки.');
			}
			$lost = (int)$target['is_lost'];
			$lostReason = 'NULL';
			if ($lost) {
				$reasons = array_column($this->lostReasons($pipeline), null, 'lost_reason_id');
				if (!isset($reasons[$reason])) {
					throw new InvalidArgumentException('Выберите причину провала сделки.');
				}
				$lostReason = (string)$reason;
			}
			$missing = $this->missingForMove($deal, $stages, $to, $lostReason !== 'NULL');
			if ($missing) {
				$labels = array_map(static function ($field) { return CrmStage::REQUIREMENTS[$field] ?? $field; }, $missing);
				throw new InvalidArgumentException('Для перехода заполните: ' . implode(', ', $labels) . '.');
			}
			$this->applyStageMove($id, $from, $target, $lostReason, $deal['amount']);
			$deal['stage_id'] = $to;
			$deal['is_closed'] = $target['is_lost'] || $target['is_won'];
			$this->closePaidDeal($deal, $stages);
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	private function missingForMove(array $deal, array $stages, int $to, bool $lossReason = false): array {
		$required = $this->requirementsForMove($stages, (int)$deal['stage_id'], $to, (bool)$stages[$to]['is_lost']);
		$facts = $this->stageFacts($deal, $required);
		$facts['lost_reason_id'] = $lossReason;
		$hasContractStage = in_array('contract', array_column($stages, 'code'), true);
		if ($hasContractStage && $stages[$to]['code'] === 'paid' && !empty($facts['paid_amount=amount'])) {
			$required[] = 'document:contract';
			$facts['document:contract'] = $this->hasPaidContract($deal);
		}
		return array_filter(array_unique($required), static function ($field) use ($facts) { return empty($facts[$field]); });
	}

	private function applyStageMove(int $id, int $from, array $target, string $lossReason = 'NULL', ?string $amount = null): void {
		$table = DB_PREFIX . 'np_crm_deal';
		$to = (int)$target['stage_id'];
		$closed = (int)($target['is_lost'] || $target['is_won']);
		$closedAt = $closed ? 'CURRENT_TIMESTAMP' : 'NULL';
		$this->db->query("UPDATE $table SET stage_id = $to, stage_changed_at = CURRENT_TIMESTAMP,
			is_closed = $closed, closed_at = $closedAt, lost_reason_id = $lossReason WHERE deal_id = $id");
		$change = array('from' => $from, 'to' => $to);
		$this->addActivity($id, 'stage', $change + array('amount' => $amount));
		$this->audit('deal', $id, 'update', $change);
	}

	private function addActivity(int $id, string $type, array $data): void {
		$prefix = DB_PREFIX;
		$user = (int)$this->user->getId();
		$payload = $this->db->escape(json_encode($data, JSON_THROW_ON_ERROR));
		$this->db->query("INSERT INTO `{$prefix}np_crm_activity` (deal_id, contact_id, type, payload, user_id)
			SELECT deal_id, contact_id, '$type', '$payload', $user FROM `{$prefix}np_crm_deal` WHERE deal_id = $id");
	}

	private function requirementsForMove(array $stages, int $from, int $to, bool $lost): array {
		$required = array();
		if (!$lost) {
			$forward = false;
			foreach ($stages as $id => $stage) {
				if ($id === $to) {
					break;
				}
				$forward = $forward || $id === $from;
				if ($forward && $stage['active'] && !$stage['is_won'] && !$stage['is_lost']) {
					$required = array_merge($required, json_decode($stage['required_fields'] ?: '[]', true) ?? array());
				}
			}
		}
		$target = $stages[$to];
		if ($lost || $target['is_won']) {
			$required = array_merge($required, json_decode($target['required_fields'] ?: '[]', true) ?? array());
		}
		if ($target['code'] === 'paid') {
			$required[] = 'paid_amount=amount';
		}
		return array_unique($required);
	}

	public function documents(string $role, int $id, int $documentId = 0): array {
		require_once DIR_SYSTEM . 'library/np/crmdocument.php';
		$scope = $this->dealsScope($role);
		$types = $role === 'accountant' ? "AND c.type IN ('invoice', 'act')" : '';
		$prefix = DB_PREFIX;
		$filter = $documentId ? "AND c.document_id = $documentId" : '';
		$rows = $this->db->query("SELECT c.document_id, c.type, c.number, c.issued_on, c.total, c.status, c.file
			FROM `{$prefix}np_crm_document` c JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			WHERE $scope AND d.deal_id = $id $types $filter ORDER BY c.document_id DESC LIMIT 50")->rows;
		return $documentId ? ($rows[0] ?? array()) : $rows;
	}

	public function auditDocumentDownload(int $document, int $deal): void {
		$this->audit('document', $document, 'view_pd', array('deal_id' => $deal));
	}

	public function createDocument(string $role, int $id, array $input): void {
		require_once DIR_SYSTEM . 'library/np/crmdocument.php';
		$type = $input['type'] ?? null;
		$key = $input['document_key'] ?? null;
		if (!in_array($role, array('admin', 'leader', 'manager', 'accountant'), true)
			|| !is_string($type) || !isset(CrmDocument::typesForRole($role)[$type])
			|| !is_string($key) || !preg_match('/\A[a-f0-9]{32}\z/', $key) || !is_array($input['items'] ?? null)) {
			throw new InvalidArgumentException('Проверьте доступ и поля документа.');
		}
		$prefix = DB_PREFIX;
		$scope = $this->dealsScope($role);
		$user = (int)$this->user->getId();
		$table = $prefix . 'np_crm_document';
		$path = '';
		$this->db->query('START TRANSACTION');
		try {
			$deal = $this->db->query("SELECT d.amount, d.is_closed, s.is_lost, d.contact_id, d.company_id
				FROM `{$prefix}np_crm_deal` d JOIN `{$prefix}np_crm_stage` s USING(stage_id)
				WHERE $scope AND d.deal_id = $id AND d.anonymized_at IS NULL FOR UPDATE")->row;
			if (!$deal || $deal['is_lost'] || ($deal['is_closed'] && in_array($type, array('contract', 'offer', 'estimate'), true))) {
				throw new InvalidArgumentException('Документ недоступен для этой сделки.');
			}
			if ($this->db->query("SELECT 1 FROM $table WHERE deal_id = $id AND request_key = '$key'")->num_rows) {
				$this->db->query('COMMIT');
				return;
			}
			$contactId = (int)$deal['contact_id'];
			$contact = $this->db->query("SELECT name, company_id FROM `{$prefix}np_crm_contact` WHERE contact_id = $contactId")->row;
			$companyId = (int)($deal['company_id'] ?: ($contact['company_id'] ?? 0));
			$customer = $this->db->query("SELECT name, inn, kpp, ogrn, address FROM `{$prefix}np_crm_company` WHERE company_id = $companyId")->row;
			$customer['name'] = ($input['customer'] ?? '') ?: ($customer['name'] ?? ($role === 'accountant' ? '' : ($contact['name'] ?? '')));
			$seller = CrmDocument::seller((array)$this->config->get('module_np_crm_docs_seller'));
			$values = CrmDocument::details($type, $seller, $customer, $input['items']);
			$total = $values['total'];
			if (in_array($type, array('contract', 'act', 'invoice'), true)
				&& CrmPayment::cents($total) !== CrmPayment::cents((string)$deal['amount'])) {
				throw new InvalidArgumentException('Сумма позиций должна совпадать с суммой сделки.');
			}
			$number = $this->nextDocumentNumber($type);
			$issued = (new DateTimeImmutable('today', new DateTimeZone('Europe/Moscow')))->format('Y-m-d');
			$directory = CrmDocument::directory();
			if (!is_dir($directory) && !@mkdir($directory, 0700, true) && !is_dir($directory)) {
				throw new RuntimeException('Каталог документов недоступен.');
			}
			$file = bin2hex(random_bytes(24)) . '.pdf';
			$path = $directory . $file;
			$pdf = CrmDocument::render($type, $number, $issued, $values);
			$written = file_put_contents($path, $pdf);
			if ($written !== strlen($pdf) || !chmod($path, 0600)) {
				throw new RuntimeException('Файл PDF не записан.');
			}
			$items = $this->db->escape(json_encode($values, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
			$this->db->query("INSERT INTO $table SET deal_id = $id, type = '$type', number = '$number',
				issued_on = '$issued', file = '$file', total = $total, items = '$items', user_id = $user, request_key = '$key'");
			$documentId = (int)$this->db->getLastId();
			$this->addActivity($id, 'file', array('document_id' => $documentId));
			$this->audit('document', $documentId, 'create', array('deal_id' => $id, 'type' => $type));
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			if ($path !== '' && is_file($path)) {
				unlink($path);
			}
			throw $e;
		}
	}

	private function nextDocumentNumber(string $type): string {
		$prefix = DB_PREFIX;
		$code = array('estimate' => 'SM', 'contract' => 'DG', 'act' => 'AK', 'invoice' => 'SC', 'offer' => 'KP')[$type];
		$table = $prefix . 'np_crm_document_sequence';
		$this->db->query("INSERT IGNORE INTO $table (type, last_number)
			SELECT '$type', COALESCE(MAX(CAST(SUBSTRING_INDEX(number, '-', -1) AS UNSIGNED)), 0)
			FROM `{$prefix}np_crm_document` WHERE type = '$type' AND number REGEXP '^$code-[0-9]{1,9}$'");
		$last = (int)$this->db->query("SELECT last_number FROM $table WHERE type = '$type' FOR UPDATE")->row['last_number'];
		$next = $last + 1;
		$this->db->query("UPDATE $table SET last_number = $next WHERE type = '$type'");
		return $code . '-' . str_pad((string)$next, 6, '0', STR_PAD_LEFT);
	}

	public function setDocumentStatus(string $role, int $pipeline, int $dealId, int $id, $status): void {
		require_once DIR_SYSTEM . 'library/np/crmdocument.php';
		require_once DIR_SYSTEM . 'library/np/crmstage.php';
		if (!in_array($role, array('admin', 'leader', 'manager', 'accountant'), true)
			|| !is_string($status) || !isset(CrmDocument::STATUSES[$status])) {
			throw new InvalidArgumentException('Проверьте доступ и статус документа.');
		}
		$prefix = DB_PREFIX;
		$scope = $this->dealsScope($role);
		$table = $prefix . 'np_crm_document';
		$this->db->query('START TRANSACTION');
		try {
			$this->db->query("SELECT pipeline_id FROM `{$prefix}np_crm_pipeline` WHERE pipeline_id = $pipeline FOR UPDATE");
			$deal = $this->db->query("SELECT d.* FROM `{$prefix}np_crm_deal` d
				WHERE $scope AND d.deal_id = $dealId AND d.pipeline_id = $pipeline AND d.anonymized_at IS NULL FOR UPDATE")->row;
			$document = $this->db->query("SELECT type, status FROM $table WHERE document_id = $id AND deal_id = $dealId")->row;
			if (!$deal || !$document || !isset(CrmDocument::typesForRole($role)[$document['type']])) {
				throw new InvalidArgumentException('Документ недоступен.');
			}
			if ($document['status'] !== $status) {
				if (!in_array($status, CrmDocument::TRANSITIONS[$document['status']] ?? array(), true)) {
					throw new InvalidArgumentException('Статус подписанного или отменённого документа зафиксирован.');
				}
				$this->db->query("UPDATE $table SET status = '$status' WHERE document_id = $id");
				$this->addActivity($dealId, 'change', array('document_id' => $id, 'status' => $status));
				$this->audit('document', $id, 'update', array('deal_id' => $dealId, 'status' => $status));
				$this->closePaidDeal($deal, array_column($this->pipelineStages($pipeline), null, 'stage_id'));
			}
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function payments($role, int $id, int $page): array {
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$offset = (max(1, $page) - 1) * 25;
		return $this->db->query("SELECT p.payment_id, p.kind, p.amount, p.method, p.status, p.due_at,
			TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(p.paid_at), '1970-01-01 03:00:00') AS paid_moscow
			FROM `{$prefix}np_crm_payment` p JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			WHERE $scope AND p.deal_id = $id ORDER BY p.payment_id DESC LIMIT 26 OFFSET $offset")->rows;
	}

	public function savePayment($role, int $pipeline, int $id, array $input): void {
		if (!in_array($role, array('admin', 'leader', 'accountant'), true)) {
			throw new InvalidArgumentException('Платежи может проводить бухгалтер или руководитель.');
		}
		require_once DIR_SYSTEM . 'library/np/crmpayment.php';
		require_once DIR_SYSTEM . 'library/np/crmstage.php';
		$prefix = DB_PREFIX;
		$payments = $prefix . 'np_crm_payment';
		$user = (int)$this->user->getId();
		$existing = filter_var($input['payment_id'] ?? 0, FILTER_VALIDATE_INT, array('options' => array('min_range' => 0)));
		if ($existing === false) {
			throw new InvalidArgumentException('Платёж не найден.');
		}
		$this->db->query('START TRANSACTION');
		try {
			if (!$this->db->query("SELECT 1 FROM `{$prefix}np_crm_pipeline`
				WHERE pipeline_id = $pipeline AND active = 1 FOR UPDATE")->num_rows) {
				throw new InvalidArgumentException('Воронка недоступна.');
			}
			$deal = $this->db->query("SELECT * FROM `{$prefix}np_crm_deal`
				WHERE deal_id = $id AND pipeline_id = $pipeline AND anonymized_at IS NULL FOR UPDATE")->row;
			if (!$deal) {
				throw new InvalidArgumentException('Сделка недоступна.');
			}
			$stages = array_column($this->pipelineStages($pipeline), null, 'stage_id');
			$stage = $stages[$deal['stage_id']];
			if ($stage['is_lost']) {
				throw new InvalidArgumentException('Платёж по отменённой сделке недоступен.');
			}
			if ($existing) {
				$status = $input['status'] ?? null;
				$payment = $this->db->query("SELECT kind, status FROM $payments WHERE payment_id = $existing AND deal_id = $id")->row;
				if (!$payment || !in_array($status, array('paid', 'canceled'), true)
					|| !in_array($payment['status'], array('planned', $status), true)) {
					throw new InvalidArgumentException('Можно изменить статус только планового платежа этой сделки.');
				}
				if ($payment['status'] === $status) {
					$this->db->query('COMMIT');
					return;
				}
				$kind = $payment['kind'];
				$this->validateClosedPayment($stage, $kind, $status);
				$paidAt = $status === 'paid' ? 'CURRENT_TIMESTAMP' : 'NULL';
				$this->db->query("UPDATE $payments SET status = '$status', paid_at = $paidAt, user_id = $user WHERE payment_id = $existing");
				$paymentId = $existing;
			} else {
				$payment = CrmPayment::input($input);
				$key = $payment['key'];
				if ($this->db->query("SELECT 1 FROM $payments WHERE deal_id = $id AND request_key = '$key'")->num_rows) {
					$this->db->query('COMMIT');
					return;
				}
				$kind = $payment['kind'];
				$status = $payment['status'];
				$this->validateClosedPayment($stage, $kind, $status);
				$method = $payment['method'];
				$amount = $payment['amount'];
				$due = $payment['due'] ? "'" . $payment['due'] . "'" : 'NULL';
				$paidAt = $status === 'paid' ? 'CURRENT_TIMESTAMP' : 'NULL';
				$this->db->query("INSERT INTO $payments SET deal_id = $id, request_key = '$key', kind = '$kind',
					method = '$method', status = '$status', amount = $amount, due_at = $due, paid_at = $paidAt, user_id = $user");
				$paymentId = (int)$this->db->getLastId();
			}
			if ($status === 'paid') {
				$this->updatePaymentBalance($deal, $stages);
			}
			$this->addActivity($id, 'change', array('payment_id' => $paymentId, 'status' => $status));
			$this->audit('payment', $paymentId, $existing ? 'update' : 'create', array('deal_id' => $id, 'status' => $status));
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	private function validateClosedPayment(array $stage, string $kind, string $status): void {
		if ($stage['is_won'] && $status !== 'canceled' && !($stage['code'] === 'paid' && $kind === 'refund')) {
			throw new InvalidArgumentException('По закрытой сделке доступны возврат и отмена планового платежа.');
		}
	}

	private function updatePaymentBalance(array $deal, array $stages): void {
		$prefix = DB_PREFIX;
		$id = (int)$deal['deal_id'];
		$from = (int)$deal['stage_id'];
		$total = $this->db->query("SELECT COALESCE(SUM(IF(kind = 'refund', -amount, amount)), 0) AS total
			FROM `{$prefix}np_crm_payment` WHERE deal_id = $id AND status = 'paid'")->row['total'];
		if ((float)$total < 0 || (float)$total > 9999999999.99) {
			throw new InvalidArgumentException('Итоговая сумма оплат должна быть от 0 до 9 999 999 999,99 ₽.');
		}
		$this->db->query("UPDATE `{$prefix}np_crm_deal` SET paid_amount = $total WHERE deal_id = $id");
		$deal['paid_amount'] = $total;
		if ($stages[$from]['code'] === 'paid') {
			if (CrmPayment::cents($total) !== CrmPayment::cents((string)$deal['amount'])) {
				$this->reopenAfterRefund($id, $from, $stages);
			}
			return;
		}
		$this->closePaidDeal($deal, $stages);
	}

	private function closePaidDeal(array $deal, array $stages): void {
		require_once DIR_SYSTEM . 'library/np/crmpayment.php';
		$amount = CrmPayment::cents((string)$deal['amount']);
		if ($deal['is_closed'] || $amount <= 0 || $amount !== CrmPayment::cents((string)$deal['paid_amount'])) {
			return;
		}
		$paid = array_column($stages, null, 'code')['paid'] ?? null;
		if (!$paid || !$paid['active'] || !$paid['is_won']) {
			return;
		}
		if ($this->hasPaidContract($deal)
			&& !$this->missingForMove($deal, $stages, (int)$paid['stage_id'])) {
			$this->applyStageMove((int)$deal['deal_id'], (int)$deal['stage_id'], $paid, 'NULL', $deal['amount']);
		}
	}

	private function hasPaidContract(array $deal): bool {
		require_once DIR_SYSTEM . 'library/np/crmpayment.php';
		$id = (int)$deal['deal_id'];
		$prefix = DB_PREFIX;
		$contract = $this->db->query("SELECT total FROM `{$prefix}np_crm_document`
			WHERE deal_id = $id AND type = 'contract' AND status = 'signed' AND file IS NOT NULL AND file <> ''
			ORDER BY document_id DESC LIMIT 1")->row;
		return $contract && CrmPayment::cents((string)$contract['total']) === CrmPayment::cents((string)$deal['paid_amount']);
	}

	private function reopenAfterRefund(int $id, int $from, array $stages): void {
		$activity = DB_PREFIX . 'np_crm_activity';
		$prior = $this->db->query("SELECT JSON_EXTRACT(payload, '$.from') AS stage_id FROM $activity
			WHERE deal_id = $id AND type = 'stage' AND JSON_EXTRACT(payload, '$.to') = $from
			ORDER BY activity_id DESC LIMIT 1")->row;
		$options = array_filter($stages, static function ($stage) {
			return $stage['active'] && !$stage['is_lost'] && !$stage['is_won'];
		});
		$target = $options[(int)($prior['stage_id'] ?? 0)] ?? end($options);
		if (!$target) {
			throw new InvalidArgumentException('Добавьте открытый этап для возврата сделки.');
		}
		$this->applyStageMove($id, $from, $target);
	}

	private function stageFacts(array $deal, array $required): array {
		$info = json_decode($deal['stage_data'] ?? 'null', true) ?? array();
		$details = $deal + array_intersect_key($info, CrmStage::DETAILS);
		$details['amount'] = $deal['amount'] !== null && (float)$deal['amount'] >= 0;
		$details['area_m2'] = (float)$deal['area_m2'] > 0;
		$details['calc_payload'] = (bool)json_decode($deal['calc_payload'] ?? 'null', true);
		$details['paid_amount=amount'] = (float)$deal['amount'] > 0
			&& (int)round(100 * (float)$deal['paid_amount']) === (int)round(100 * (float)$deal['amount']);
		$prefix = DB_PREFIX;
		$id = (int)$deal['deal_id'];
		if (in_array('company_id', $required, true) || in_array('segment', $required, true)) {
			$company = $this->db->query("SELECT company.company_id, company.segment FROM `{$prefix}np_crm_deal` d
				LEFT JOIN `{$prefix}np_crm_contact` c USING (contact_id)
				LEFT JOIN `{$prefix}np_crm_company` company ON company.company_id = COALESCE(d.company_id, c.company_id)
				WHERE d.deal_id = $id")->row;
			$details = array_replace($details, $company);
		}
		if (array_intersect($required, array('photos', 'photos_after', 'file:as_built', 'measure_at|file:tz'))) {
			$photos = $this->db->query("SELECT DISTINCT t.type FROM `{$prefix}np_crm_activity` a
				JOIN `{$prefix}np_crm_task` t ON t.task_id = JSON_EXTRACT(a.payload, '$.task_id') AND t.deal_id = a.deal_id
				WHERE a.deal_id = $id AND a.type = 'file' AND t.status = 'done' AND JSON_EXTRACT(a.payload, '$.photo') IS NOT NULL")->rows;
			$kinds = array_column($photos, 'type');
			$details['photos'] = in_array('measure', $kinds, true);
			$details['photos_after'] = in_array('install', $kinds, true);
			$attachments = $this->db->query("SELECT DISTINCT JSON_UNQUOTE(JSON_EXTRACT(payload, '$.kind')) AS kind
				FROM `{$prefix}np_crm_activity` WHERE deal_id = $id AND type = 'file' AND JSON_EXTRACT(payload, '$.file') IS NOT NULL")->rows;
			$files = array_column($attachments, 'kind');
			$details['file:as_built'] = in_array('as_built', $files, true);
			$details['measure_at|file:tz'] = !empty($deal['measure_at']) || in_array('tz', $files, true);
		}
		if (array_intersect($required, array('document:estimate', 'document:offer', 'document:contract', 'document:act'))) {
			$documents = $this->db->query("SELECT DISTINCT type FROM `{$prefix}np_crm_document` WHERE deal_id = $id
				AND file IS NOT NULL AND file <> '' AND status IN ('sent', 'signed') AND (type <> 'act' OR status = 'signed')")->rows;
			foreach ($documents as $document) {
				$details['document:' . $document['type']] = true;
			}
		}
		if (in_array('payment:prepay', $required, true)) {
			$details['payment:prepay'] = $this->db->query("SELECT 1 FROM `{$prefix}np_crm_payment` WHERE deal_id = $id
				AND kind = 'prepay' AND status = 'paid' AND amount > 0 LIMIT 1")->num_rows > 0;
		}
		return $details;
	}

	public function activeCrews(int $assigned = 0): array {
		return $this->db->query("SELECT crew_id, name, active FROM " . DB_PREFIX . "np_crm_crew
			WHERE (active = 1 AND kind = 'install') OR crew_id = $assigned
			ORDER BY active DESC, sort, crew_id")->rows;
	}

	public function installCrews(): array {
		return $this->db->query("SELECT crew_id, name, active FROM " . DB_PREFIX . "np_crm_crew
			WHERE kind = 'install' ORDER BY active DESC, sort, crew_id")->rows;
	}

	public function saveCrew($role, int $id, $name, bool $active): void {
		if (!in_array($role, array('admin', 'leader'), true)) {
			throw new InvalidArgumentException('Справочник бригад доступен руководителю продаж.');
		}
		$name = is_string($name) ? trim(html_entity_decode($name, ENT_QUOTES, 'UTF-8')) : '';
		if (!preg_match('/\A[^\p{C}]{1,64}\z/u', $name)) {
			throw new InvalidArgumentException('Укажите название бригады до 64 символов.');
		}
		$table = DB_PREFIX . 'np_crm_crew';
		$name = $this->db->escape($name);
		$enabled = (int)$active;
		$this->db->query('START TRANSACTION');
		try {
			if ($this->db->query("SELECT crew_id FROM $table WHERE name = '$name' AND crew_id <> $id")->num_rows) {
				throw new InvalidArgumentException('Бригада с таким названием уже существует.');
			}
			if ($id) {
				if (!$this->db->query("SELECT crew_id FROM $table WHERE crew_id = $id AND kind = 'install' FOR UPDATE")->num_rows) {
					throw new InvalidArgumentException('Бригада не найдена.');
				}
				$this->db->query("UPDATE $table SET name = '$name', active = $enabled WHERE crew_id = $id");
			} else {
				$this->db->query("INSERT INTO $table SET name = '$name', active = $enabled, kind = 'install'");
				$id = (int)$this->db->getLastId();
			}
			$this->audit('crew', $id, 'update');
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			if ($e->getCode() === 1062) {
				throw new InvalidArgumentException('Бригада с таким названием уже существует.');
			}
			throw $e;
		}
	}

	public function saveStageDetails($role, int $id, array $input): void {
		if (!in_array($role, array('admin', 'leader', 'manager'), true)) {
			throw new InvalidArgumentException('У вашей роли нет прав редактирования.');
		}
		require_once DIR_SYSTEM . 'library/np/crmstage.php';
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$crew = filter_var($input['crew_id'] ?? '', FILTER_VALIDATE_INT);
		$address = $input['address'] ?? '';
		$area = $input['area_m2'] ?? '';
		$amount = $input['amount'] ?? '';
		if (!is_string($address) || !mb_check_encoding($address, 'UTF-8') || mb_strlen($address) > 500
			|| !is_string($area) || !preg_match('/\A(?:[0-9]{1,6}(?:[.,][0-9]{1,2})?)?\z/', $area)
			|| !is_string($amount) || !preg_match('/\A(?:[0-9]{1,10}(?:[.,][0-9]{1,2})?)?\z/', $amount)) {
			throw new InvalidArgumentException('Проверьте адрес, площадь и сумму сделки.');
		}
		$address = $this->db->escape(trim(html_entity_decode($address, ENT_QUOTES, 'UTF-8')));
		$area = $area === '' ? 'NULL' : str_replace(',', '.', $area);
		$amount = $amount === '' ? 'NULL' : str_replace(',', '.', $amount);
		$crew = $crew ?: 'NULL';
		$changes = CrmStage::details($input);
		$this->db->query('START TRANSACTION');
		try {
			$deal = $this->db->query("SELECT d.stage_data, d.crew_id FROM `{$prefix}np_crm_deal` d
				WHERE $scope AND d.deal_id = $id AND d.is_closed = 0 AND d.anonymized_at IS NULL FOR UPDATE")->row;
			if (!$deal) {
				throw new InvalidArgumentException('Открытая сделка недоступна.');
			}
			if (!array_key_exists('crew_id', $input)) {
				$crew = (int)$deal['crew_id'] ?: 'NULL';
			}
			if ($crew !== 'NULL' && $crew !== (int)$deal['crew_id']
				&& !in_array($crew, array_map('intval', array_column($this->activeCrews(), 'crew_id')), true)) {
				throw new InvalidArgumentException('Выберите действующую бригаду.');
			}
			if ((int)$crew !== (int)$deal['crew_id'] && $this->db->query("SELECT task_id FROM `{$prefix}np_crm_task`
				WHERE deal_id = $id AND type = 'install' AND status = 'open' LIMIT 1")->num_rows) {
				throw new InvalidArgumentException('Бригада уже закреплена за открытым выездом на монтаж.');
			}
			$data = array_replace(json_decode($deal['stage_data'] ?? 'null', true) ?? array(), $changes);
			$details = $this->db->escape(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
			$this->db->query("UPDATE `{$prefix}np_crm_deal` SET address = '$address', area_m2 = $area,
				amount = $amount, crew_id = $crew, stage_data = '$details' WHERE deal_id = $id");
			if ($this->db->countAffected()) {
				$this->audit('deal', $id, 'update', array('stage_details_updated' => true));
			}
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function exportRows($role, $pipelineId) {
		if (!in_array($role, array('admin', 'leader'), true)) {
			return array();
		}
		$id = (int)$pipelineId;
		return $this->db->query("SELECT d.deal_id, d.title, s.name AS stage_name, d.amount, d.paid_amount,
			d.source, d.responsible_id, d.created_at, d.closed_at
			FROM " . DB_PREFIX . "np_crm_deal d JOIN " . DB_PREFIX . "np_crm_stage s USING(stage_id)
			WHERE d.pipeline_id = $id ORDER BY d.deal_id DESC")->rows;
	}

	public function auditExport($role, $pipelineId, $format) {
		if (in_array($role, array('admin', 'leader'), true)) {
			$this->audit('pipeline', (int)$pipelineId, 'export', array('format' => $format));
		}
	}

	public function offlineConversions($role, int $pipelineId, string $kind, DateTimeImmutable $from, DateTimeImmutable $through): array {
		require_once DIR_SYSTEM . 'library/np/crmconversions.php';
		if (!in_array($role, array('admin', 'leader'), true) || !isset(CrmConversions::IDENTIFIERS[$kind])) {
			return array();
		}
		$prefix = DB_PREFIX;
		$goals = "'" . implode("', '", array_keys(CrmConversions::GOALS)) . "'";
		$identifier = $kind === 'client_id' ? 'd.ym_client_id' : 'd.yclid';
		$clientId = "COALESCE(d.ym_client_id, '') REGEXP '^[0-9]{1,32}$'";
		$hasId = $kind === 'client_id' ? $clientId : "d.yclid REGEXP '^[0-9]{1,64}$' AND NOT ($clientId)";
		$start = $from->setTime(0, 0)->getTimestamp();
		$end = $through->setTime(0, 0)->modify('+1 day')->getTimestamp();
		return $this->db->query("SELECT $identifier AS identifier, s.code,
			UNIX_TIMESTAMP(a.created_at) AS occurred_at, JSON_UNQUOTE(JSON_EXTRACT(a.payload, '$.amount')) AS price
			FROM `{$prefix}np_crm_activity` a
			JOIN `{$prefix}np_crm_deal` d ON d.deal_id = a.deal_id
			JOIN `{$prefix}np_crm_stage` s ON s.stage_id = JSON_EXTRACT(a.payload, '$.to') AND s.pipeline_id = d.pipeline_id
			WHERE d.pipeline_id = $pipelineId AND $hasId AND a.type = 'stage' AND s.code IN ($goals)
				AND a.created_at >= FROM_UNIXTIME($start) AND a.created_at < FROM_UNIXTIME($end)
				AND NOT EXISTS (SELECT 1 FROM `{$prefix}np_crm_activity` prior_move
					WHERE prior_move.deal_id = a.deal_id AND prior_move.type = 'stage'
					AND JSON_EXTRACT(prior_move.payload, '$.to') = s.stage_id
					AND (prior_move.created_at < a.created_at OR
						(prior_move.created_at = a.created_at AND prior_move.activity_id < a.activity_id)))
			ORDER BY a.created_at, a.activity_id")->rows;
	}

	public function report($role, $pipelineId, DateTimeImmutable $from, DateTimeImmutable $through): array {
		if (!in_array($role, array('admin', 'leader'), true)) {
			return array();
		}
		$prefix = DB_PREFIX;
		$id = (int)$pipelineId;
		$start = $from->format('Y-m-d');
		$end = $through->modify('+1 day')->format('Y-m-d');
		$cohort = "d.pipeline_id = $id AND d.created_at >= '$start' AND d.created_at < '$end'";
		$stages = $this->db->query("SELECT s.name, s.is_won, s.is_lost, COUNT(d.deal_id) AS deals
			FROM `{$prefix}np_crm_stage` s
			LEFT JOIN `{$prefix}np_crm_deal` d ON d.stage_id = s.stage_id AND $cohort
			WHERE s.pipeline_id = $id
			GROUP BY s.stage_id, s.name, s.is_won, s.is_lost, s.sort ORDER BY s.sort, s.stage_id")->rows;
		$sources = $this->db->query("SELECT NULLIF(d.source, '') AS source, COUNT(*) AS deals, SUM(s.is_won) AS won
			FROM `{$prefix}np_crm_deal` d JOIN `{$prefix}np_crm_stage` s ON s.stage_id = d.stage_id
			WHERE $cohort GROUP BY NULLIF(d.source, '') ORDER BY deals DESC, source")->rows;
		$reasons = $this->db->query("SELECT r.name, COUNT(*) AS deals
			FROM `{$prefix}np_crm_deal` d JOIN `{$prefix}np_crm_stage` s ON s.stage_id = d.stage_id
			LEFT JOIN `{$prefix}np_crm_lost_reason` r ON r.lost_reason_id = d.lost_reason_id
			WHERE $cohort AND s.is_lost = 1 GROUP BY r.name ORDER BY deals DESC, r.name")->rows;

		$revenue = $this->db->query("SELECT DATE_FORMAT(p.paid_at, '%Y-%m') AS month,
			SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END) AS total
			FROM `{$prefix}np_crm_payment` p JOIN `{$prefix}np_crm_deal` d ON d.deal_id = p.deal_id
			WHERE d.pipeline_id = $id AND p.status = 'paid' AND p.paid_at >= '$start' AND p.paid_at < '$end'
			GROUP BY DATE_FORMAT(p.paid_at, '%Y-%m') WITH ROLLUP")->rows;
		$revenueTotal = array_pop($revenue)['total'] ?? 0;
		$sla = $this->db->query("SELECT sla_hours FROM `{$prefix}np_crm_stage` WHERE pipeline_id = $id AND active = 1
			ORDER BY sort, stage_id LIMIT 1")->row;
		$slaSeconds = isset($sla['sla_hours']) ? (int)round((float)$sla['sla_hours'] * 3600) : CrmSchedule::DEFAULT_FIRST_CALL_SECONDS;
		$hours = CrmSchedule::hours($this->config);
		$callSeconds = CrmSchedule::workingSeconds('call_local', $hours) . ' - ' . CrmSchedule::workingSeconds('lead_local', $hours);
		$leadTime = CrmSchedule::moscowTime('UNIX_TIMESTAMP(d.created_at)');
		$callTime = CrmSchedule::moscowTime('UNIX_TIMESTAMP(d.first_call_at)');
		$calls = $this->db->query("SELECT COUNT(*) AS total,
			COUNT(CASE WHEN $callSeconds >= 0 THEN 1 END) AS recorded,
			ROUND(AVG(CASE WHEN $callSeconds >= 0 THEN $callSeconds END) / 60, 1) AS average_minutes,
			COUNT(CASE WHEN $callSeconds BETWEEN 0 AND $slaSeconds THEN 1 END) AS on_time
			FROM (SELECT $leadTime AS lead_local,
				CASE WHEN d.first_call_at >= d.created_at THEN $callTime END AS call_local
				FROM `{$prefix}np_crm_deal` d WHERE $cohort) calls")->row;
		$visits = $this->db->query("SELECT c.name, t.type, COUNT(*) AS visits, SUM(t.duration_min) AS minutes
			FROM `{$prefix}np_crm_task` t JOIN `{$prefix}np_crm_deal` d ON d.deal_id = t.deal_id
			LEFT JOIN `{$prefix}np_crm_crew` c ON c.crew_id = t.crew_id
			WHERE d.pipeline_id = $id AND t.status IN ('open', 'done') AND t.type IN ('measure', 'install')
				AND t.due_at >= '$start' AND t.due_at < '$end'
			GROUP BY c.crew_id, c.name, t.type ORDER BY c.name, t.type")->rows;

		$total = array_sum(array_column($stages, 'deals'));
		$won = array_sum(array_column(array_filter($stages, static function ($stage) { return $stage['is_won']; }), 'deals'));
		return array('total' => $total, 'won' => $won, 'conversion' => $total > 0 ? round($won / $total * 100, 1) : null,
			'stages' => $stages, 'sources' => $sources, 'reasons' => $reasons, 'revenue' => $revenueTotal, 'revenue_by_month' => $revenue,
			'calls' => $calls, 'sla_minutes' => $slaSeconds / 60, 'visits' => $visits);
	}

	public function overdueFirstCalls($role, int $limit, int $offset = 0): array {
		return in_array($role, array('admin', 'leader'), true)
			? CrmSchedule::overdueFirstCalls($this->db, time(), $limit, $offset, false, CrmSchedule::hours($this->config)) : array();
	}

	public function tasks(string $role, int $deal, int $limit, int $offset = 0, bool $overdue = false): array {
		if (!in_array($role, array('admin', 'leader', 'manager'), true)) {
			return array();
		}
		$scope = $this->dealsScope($role);
		$scope .= $deal ? " AND d.deal_id = $deal" : " AND d.is_closed = 0 AND t.status = 'open'";
		$prefix = DB_PREFIX;
		$now = CrmSchedule::moscowTime('UNIX_TIMESTAMP()');
		if ($overdue) {
			$scope .= " AND t.status = 'open' AND t.due_at < $now";
		}
		return $this->db->query("SELECT t.task_id, t.deal_id, t.type, t.due_at, t.status, t.assignee_id,
			u.firstname, u.lastname,
			(t.status = 'open' AND t.due_at < $now) AS overdue,
			(t.status = 'open' AND t.remind_at <= $now AND t.due_at >= $now) AS due_soon
			FROM `{$prefix}np_crm_task` t JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			LEFT JOIN `{$prefix}user` u ON u.user_id = t.assignee_id
			WHERE $scope AND t.type IN ('call', 'measure', 'install', 'payment')
			ORDER BY (t.status = 'open') DESC, t.due_at IS NULL, t.due_at, t.task_id DESC LIMIT $limit OFFSET $offset")->rows;
	}

	public function createTask(string $role, int $deal, string $type, DateTimeImmutable $due, int $assignee): bool {
		if (!in_array($role, array('admin', 'leader', 'manager'), true) || !isset(CrmTask::MANUAL[$type])) {
			return false;
		}
		$user = (int)$this->user->getId();
		if ($role === 'manager') {
			$assignee = $user;
		}
		if ($assignee !== $user && !in_array($assignee, array_map('intval', array_column($this->activeStaff('manager'), 'user_id')), true)) {
			return false;
		}
		$due = $due->setTimezone(new DateTimeZone('Europe/Moscow'));
		$deadline = $due->format('Y-m-d H:i:s');
		$remind = $due->modify('-30 minutes')->format('Y-m-d H:i:s');
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$tasks = "`{$prefix}np_crm_task`";
		$title = CrmTask::MANUAL[$type];
		$this->db->query('START TRANSACTION');
		try {
			if (!$this->db->query("SELECT d.deal_id FROM `{$prefix}np_crm_deal` d
				WHERE $scope AND d.deal_id = $deal AND d.is_closed = 0 AND d.anonymized_at IS NULL FOR UPDATE")->num_rows) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$this->db->query("INSERT INTO $tasks (deal_id, type, title, due_at, assignee_id, remind_at, created_by)
				SELECT $deal, '$type', '$title', '$deadline', $assignee, '$remind', $user FROM DUAL
				WHERE NOT EXISTS (SELECT 1 FROM $tasks WHERE deal_id = $deal AND status = 'open'
					AND type = '$type' AND assignee_id = $assignee AND due_at = '$deadline')");
			if ($this->db->countAffected() > 0) {
				$this->audit('task', $this->db->getLastId(), 'create', array('deal_id' => $deal, 'type' => $type, 'assignee_id' => $assignee));
			}
			$this->db->query('COMMIT');
			return true;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function finishTask(string $role, int $deal, int $task, string $status): bool {
		if (!in_array($role, array('admin', 'leader', 'manager'), true) || !in_array($status, array('done', 'canceled'), true)) {
			return false;
		}
		$scope = $this->dealsScope($role);
		$prefix = DB_PREFIX;
		$tasks = "`{$prefix}np_crm_task`";
		$done = $status === 'done' ? 'CURRENT_TIMESTAMP' : 'NULL';
		$this->db->query('START TRANSACTION');
		try {
			$row = $this->db->query("SELECT t.status FROM $tasks t JOIN `{$prefix}np_crm_deal` d USING (deal_id)
				WHERE $scope AND d.deal_id = $deal AND d.anonymized_at IS NULL
				AND t.task_id = $task AND t.type IN ('call', 'payment') FOR UPDATE")->row;
			if (!$row || !in_array($row['status'], array('open', $status), true)) {
				$this->db->query('ROLLBACK');
				return false;
			}
			if ($row['status'] === 'open') {
				$this->db->query("UPDATE $tasks SET status = '$status', done_at = $done WHERE task_id = $task");
				$this->audit('task', $task, 'update', array('status' => $status));
			}
			$this->db->query('COMMIT');
			return true;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function getDeal($role, $id) {
		$scope = $this->dealsScope($role);
		$id = (int)$id;
		$deal = $this->db->query("SELECT d.deal_id, d.pipeline_id, d.stage_id, d.amount, d.paid_amount, d.address, d.area_m2, d.crew_id,
				d.stage_data, d.calc_payload, d.responsible_id,
				d.is_closed, d.anonymized_at, d.first_call_at,
				TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(d.first_call_at), '1970-01-01 03:00:00') AS first_call_moscow,
				s.name AS stage_name, s.code AS stage_code, s.is_lost, p.name AS pipeline_name, c.name AS contact_name,
				p.code AS pipeline_code, c.contact_id, c.phone, c.email, c.messenger, c.messenger_handle,
				c.consent_pd, c.consent_pd_version, c.consent_pd_at, c.consent_revoked_at,
				company.company_id, company.name AS company_name, company.inn, company.kpp, company.ogrn,
				company.address AS company_address, company.segment
			FROM " . DB_PREFIX . "np_crm_deal d JOIN " . DB_PREFIX . "np_crm_stage s USING(stage_id)
			JOIN " . DB_PREFIX . "np_crm_pipeline p ON p.pipeline_id = d.pipeline_id
			LEFT JOIN " . DB_PREFIX . "np_crm_contact c ON c.contact_id = d.contact_id
			LEFT JOIN " . DB_PREFIX . "np_crm_company company ON company.company_id = COALESCE(d.company_id, c.company_id)
			WHERE $scope AND d.deal_id = $id")->row;
		if ($deal) {
			$this->audit('deal', $id, 'view_pd');
		}
		return $deal;
	}

	public function privacyContact(int $id, ?string $phone): array {
		if ($id) {
			$where = "contact_id = $id";
		} elseif ($phone !== null) {
			$where = "phone = '" . $this->db->escape($phone) . "'";
		} else {
			return array();
		}
		$contact = $this->db->query('SELECT contact_id, name, phone FROM ' . DB_PREFIX . 'np_crm_contact'
			. " WHERE $where AND anonymized_at IS NULL")->row;
		if ($contact) {
			$this->audit('contact', (int)$contact['contact_id'], 'view_pd');
		}
		return $contact;
	}

	public function recordFirstCall($role, $dealId) {
		if (!in_array($role, array('admin', 'leader', 'manager'), true)) {
			return false;
		}
		$scope = $this->dealsScope($role);
		$dealId = (int)$dealId;
		$userId = (int)$this->user->getId();
		$deals = DB_PREFIX . 'np_crm_deal';
		$activities = DB_PREFIX . 'np_crm_activity';
		$this->db->query('START TRANSACTION');
		try {
			$this->db->query("UPDATE $deals d SET first_call_at = CURRENT_TIMESTAMP
				WHERE $scope AND d.deal_id = $dealId AND d.first_call_at IS NULL AND d.is_closed = 0
				AND d.anonymized_at IS NULL AND d.created_at <= CURRENT_TIMESTAMP");
			if (!$this->db->countAffected()) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$this->db->query("INSERT INTO $activities (deal_id, contact_id, type, call_direction, user_id, created_at)
				SELECT deal_id, contact_id, 'call', 'out', $userId, first_call_at FROM $deals WHERE deal_id = $dealId");
			$this->audit('deal', $dealId, 'update', array('first_call_recorded' => true));
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
		return true;
	}

	public function contactHistory($role, $dealId, $page) {
		if ($role === 'accountant') {
			return array();
		}
		$scope = $this->dealsScope($role);
		$dealId = (int)$dealId;
		$offset = (max(1, (int)$page) - 1) * 50;
		$deals = DB_PREFIX . 'np_crm_deal';
		return $this->db->query("SELECT d.deal_id, d.created_at, d.amount, p.name AS pipeline_name, s.name AS stage_name
			FROM $deals d JOIN " . DB_PREFIX . "np_crm_stage s USING(stage_id)
			JOIN " . DB_PREFIX . "np_crm_pipeline p ON p.pipeline_id = d.pipeline_id
			JOIN $deals anchor_deal ON anchor_deal.contact_id = d.contact_id
			WHERE $scope AND anchor_deal.deal_id = $dealId AND d.deal_id <> $dealId"
			. ($role === 'manager' ? ' AND anchor_deal.responsible_id = ' . (int)$this->user->getId() : '') . "
			ORDER BY d.deal_id DESC LIMIT 51 OFFSET $offset")->rows;
	}

	public function saveCompany($role, $dealId, array $fields) {
		if (!in_array($role, array('admin', 'leader'), true)) {
			return false;
		}
		$dealId = (int)$dealId;
		$deals = DB_PREFIX . 'np_crm_deal';
		$contacts = DB_PREFIX . 'np_crm_contact';
		$companies = DB_PREFIX . 'np_crm_company';
		$this->db->query('START TRANSACTION');
		try {
			$deal = $this->db->query("SELECT d.contact_id, COALESCE(d.company_id, c.company_id) AS company_id FROM $deals d
				JOIN " . DB_PREFIX . "np_crm_pipeline p ON p.pipeline_id = d.pipeline_id
				LEFT JOIN $contacts c ON c.contact_id = d.contact_id
				WHERE d.deal_id = $dealId AND d.anonymized_at IS NULL AND p.code = 'b2b' FOR UPDATE")->row;
			if (!$deal) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$values = array();
			foreach (array('name', 'inn', 'kpp', 'ogrn', 'address', 'segment') as $key) {
				$value = $fields[$key];
				$values[] = $key . ' = ' . ($value === '' ? 'NULL' : "'" . $this->db->escape($value) . "'");
			}
			$assignments = implode(', ', $values);
			$companyId = (int)$deal['company_id'];
			if ($companyId) {
				$this->db->query("UPDATE $companies SET $assignments WHERE company_id = $companyId");
				if ($this->db->countAffected()) {
					$this->audit('company', $companyId, 'update');
				}
			} else {
				$this->db->query("INSERT INTO $companies SET $assignments");
				$companyId = (int)$this->db->getLastId();
				$contactId = (int)$deal['contact_id'];
				$this->db->query("UPDATE $deals SET company_id = $companyId WHERE deal_id = $dealId");
				if ($contactId) {
					$this->db->query("UPDATE $contacts SET company_id = $companyId WHERE contact_id = $contactId");
					$this->audit('contact', $contactId, 'update', array('company_id' => $companyId));
				}
				$this->audit('company', $companyId, 'create');
				$this->audit('deal', $dealId, 'update', array('company_id' => $companyId));
			}
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
		return true;
	}

	public function activeStaff($role) {
		$groups = (array)$this->config->get('module_np_crm_groups');
		$id = (int)($groups[$role] ?? 0);
		if (!$id) {
			return array();
		}
		return $this->db->query("SELECT user_id, firstname, lastname FROM " . DB_PREFIX . "user
			WHERE user_group_id = $id AND status = 1 ORDER BY lastname, firstname, user_id")->rows;
	}

	public function assignManager($role, $dealId, $managerId) {
		if (!in_array($role, array('admin', 'leader'), true)) {
			return false;
		}
		$dealId = (int)$dealId;
		$managerId = (int)$managerId;
		if (!in_array($managerId, array_map('intval', array_column($this->activeStaff('manager'), 'user_id')), true)) {
			return false;
		}
		$this->db->query('START TRANSACTION');
		try {
			$this->db->query("UPDATE " . DB_PREFIX . "np_crm_deal SET responsible_id = $managerId WHERE deal_id = $dealId AND anonymized_at IS NULL");
			if ($this->db->countAffected() > 0) {
				$this->audit('deal', $dealId, 'update', array('responsible_id' => $managerId));
			}
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
		return true;
	}

	public function visits($role, DateTimeImmutable $day, int $assignee = 0, int $crew = 0) {
		$first = $day->format('Y-m-d 00:00:00');
		$next = $day->modify('+1 day')->format('Y-m-d 00:00:00');
		$scope = $this->visitsScope($role);
		$scope .= $assignee ? " AND t.assignee_id = $assignee" : '';
		$scope .= $crew ? " AND t.crew_id = $crew" : '';
		return $this->db->query("SELECT t.task_id, t.type, t.due_at, t.duration_min, t.status, d.deal_id,
				u.firstname, u.lastname, c.name AS crew_name
			FROM " . DB_PREFIX . "np_crm_task t JOIN " . DB_PREFIX . "np_crm_deal d USING(deal_id)
			LEFT JOIN " . DB_PREFIX . "user u ON u.user_id = t.assignee_id
			LEFT JOIN " . DB_PREFIX . "np_crm_crew c ON c.crew_id = t.crew_id
			WHERE $scope AND t.type IN ('measure', 'install') AND t.status <> 'canceled'
				AND t.due_at >= '$first' AND t.due_at < '$next' ORDER BY t.due_at, t.task_id")->rows;
	}

	public function getVisit($role, $id) {
		$scope = $this->visitsScope($role);
		$id = (int)$id;
		$visit = $this->db->query("SELECT t.task_id, t.type, t.due_at, t.duration_min, t.status, d.deal_id, d.address,
				d.amount, d.calc_payload, c.phone, c.name AS contact_name
			FROM " . DB_PREFIX . "np_crm_task t JOIN " . DB_PREFIX . "np_crm_deal d USING(deal_id)
			LEFT JOIN " . DB_PREFIX . "np_crm_contact c USING(contact_id)
			WHERE $scope AND t.task_id = $id AND t.type IN ('measure', 'install') AND t.status <> 'canceled'")->row;
		if ($visit) {
			$this->audit('task', $id, 'view_pd');
		}
		return $visit;
	}

	public function completeVisit($role, $taskId, $filename, $notes) {
		if (!in_array($role, array('admin', 'leader', 'field'), true)) {
			return false;
		}
		$scope = $this->visitsScope($role);
		$id = (int)$taskId;
		$user = (int)$this->user->getId();
		$this->db->query('START TRANSACTION');
		try {
			$task = $this->db->query("SELECT t.task_id, t.deal_id FROM " . DB_PREFIX . "np_crm_task t
				JOIN " . DB_PREFIX . "np_crm_deal d USING(deal_id)
				WHERE $scope AND t.task_id = $id AND t.status = 'open' AND t.type IN ('measure', 'install') FOR UPDATE")->row;
			if (!$task) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$deal = (int)$task['deal_id'];
			$payload = $this->db->escape(json_encode(array('task_id' => $id, 'photo' => $filename, 'notes' => $notes),
				JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
			$this->db->query("UPDATE " . DB_PREFIX . "np_crm_task SET status = 'done', done_at = NOW() WHERE task_id = $id");
			$this->db->query("INSERT INTO " . DB_PREFIX . "np_crm_activity SET deal_id = $deal, type = 'file', payload = '$payload', user_id = $user");
			$this->audit('task', $id, 'update', array('status' => 'done'));
			$this->db->query('COMMIT');
			return true;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	public function visitEvidence($visit) {
		$id = (int)$visit['task_id'];
		$deal = (int)$visit['deal_id'];
		$row = $this->db->query("SELECT payload FROM " . DB_PREFIX . "np_crm_activity WHERE deal_id = $deal AND type = 'file'
			AND JSON_EXTRACT(payload, '$.task_id') = $id ORDER BY activity_id DESC LIMIT 1")->row;
		return json_decode($row['payload'] ?? 'null', true);
	}

	public function book($role, $dealId, $assigneeId, $type, DateTimeImmutable $start, $duration, int $crew = 0) {
		if (!in_array($role, array('admin', 'leader', 'manager'), true) || !in_array($type, array('measure', 'install'), true)
				|| $duration < 15 || $duration > 720 || ($crew && $type !== 'install')) {
			return false;
		}
		$scope = $this->dealsScope($role);
		$dealId = (int)$dealId;
		$assigneeId = (int)$assigneeId;
		$duration = (int)$duration;
		$first = $start->format('Y-m-d H:i:s');
		$last = $start->modify("+$duration minutes")->format('Y-m-d H:i:s');
		$remind = $start->modify('-30 minutes')->format('Y-m-d H:i:s');
		$lock = 'np-crm-' . substr(hash('sha256', DB_DATABASE . '/' . DB_PREFIX . '/' . $assigneeId), 0, 40);
		if ((int)$this->db->query("SELECT GET_LOCK('$lock', 5) AS acquired")->row['acquired'] !== 1) {
			return false;
		}
		try {
			$this->db->query('START TRANSACTION');
			$deal = $this->db->query("SELECT d.deal_id, d.crew_id FROM " . DB_PREFIX . "np_crm_deal d
				WHERE $scope AND d.deal_id = $dealId AND d.is_closed = 0 AND d.anonymized_at IS NULL FOR UPDATE")->row;
			$crew = $type === 'install' ? ($crew ?: (int)($deal['crew_id'] ?? 0)) : 0;
			$activeCrew = !$crew || $this->db->query("SELECT crew_id FROM " . DB_PREFIX . "np_crm_crew
				WHERE crew_id = $crew AND kind = 'install' AND active = 1 FOR UPDATE")->num_rows;
			$staff = in_array($assigneeId, array_map('intval', array_column($this->activeStaff('field'), 'user_id')), true);
			$resource = "assignee_id = $assigneeId" . ($crew ? " OR crew_id = $crew" : '');
			$overlap = $this->db->query("SELECT task_id FROM " . DB_PREFIX . "np_crm_task WHERE ($resource)
				AND status <> 'canceled' AND type IN ('measure', 'install') AND due_at < '$last'
				AND TIMESTAMPADD(MINUTE, COALESCE(duration_min, 60), due_at) > '$first' LIMIT 1")->num_rows > 0;
			$existing = $this->db->query("SELECT task_id FROM " . DB_PREFIX . "np_crm_task
				WHERE deal_id = $dealId AND type = '$type' AND status = 'open' LIMIT 1")->num_rows > 0;
			if (!$deal || !$staff || !$activeCrew || $overlap || $existing) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$title = $type === 'measure' ? 'Замер' : 'Монтаж';
			$user = (int)$this->user->getId();
			$crewValue = $crew ?: 'NULL';
			$this->db->query("INSERT INTO " . DB_PREFIX . "np_crm_task SET deal_id = $dealId, assignee_id = $assigneeId, type = '$type',
				crew_id = $crewValue, title = '$title', due_at = '$first', remind_at = '$remind', duration_min = $duration, created_by = $user");
			$task = (int)$this->db->getLastId();
			$column = $type === 'measure' ? 'measure_at' : 'install_at';
			$resource = $type === 'measure' ? "measurer_id = $assigneeId" : "crew_id = $crewValue";
			$this->db->query("UPDATE " . DB_PREFIX . "np_crm_deal SET $column = '$first', $resource WHERE deal_id = $dealId");
			$this->audit('task', $task, 'create', array('deal_id' => $dealId, 'assignee_id' => $assigneeId, 'crew_id' => $crew, 'type' => $type));
			$this->db->query('COMMIT');
			return true;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		} finally {
			$this->db->query("SELECT RELEASE_LOCK('$lock')");
		}
	}

	private function audit($entity, $id, $action, array $fields = array()) {
		$user = (int)$this->user->getId();
		$changes = $fields ? "'" . $this->db->escape(json_encode($fields, JSON_THROW_ON_ERROR)) . "'" : 'NULL';
		$this->db->query("INSERT INTO " . DB_PREFIX . "np_audit_log SET user_id = $user, actor = 'admin',
			module = 'np_crm', entity_type = '$entity', entity_id = $id, action = '$action', changes = $changes");
	}
}
