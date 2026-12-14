<?php
class ModelExtensionModuleNpCrm extends Model {
	public function role() {
		if ($this->user->hasPermission('modify', 'user/user_permission')) {
			return 'admin';
		}
		$groups = (array)$this->config->get('module_np_crm_groups');
		$group = (int)$this->user->getGroupId();
		foreach (array('leader', 'manager', 'field', 'accountant') as $role) {
			if ($group > 0 && $group === (int)($groups[$role] ?? 0)) {
				return $role;
			}
		}
		return '';
	}

	private function dealsScope($role) {
		if (in_array($role, array('admin', 'leader', 'accountant'), true)) {
			return '1=1';
		}
		return $role === 'manager' ? 'd.responsible_id = ' . (int)$this->user->getId() : '1=0';
	}

	private function visitsScope($role) {
		if ($role === 'field') {
			return 't.assignee_id = ' . (int)$this->user->getId();
		}
		return $role === 'accountant' ? '1=0' : $this->dealsScope($role);
	}

	public function pipelines() {
		return $this->db->query("SELECT pipeline_id, name FROM " . DB_PREFIX . "np_crm_pipeline WHERE active = 1 ORDER BY sort, pipeline_id")->rows;
	}

	public function listDeals($role, $pipelineId, $page) {
		$scope = $this->dealsScope($role);
		$id = (int)$pipelineId;
		$offset = (max(1, (int)$page) - 1) * 50;
		return $this->db->query("SELECT d.deal_id, d.amount, d.created_at, s.name AS stage_name
			FROM " . DB_PREFIX . "np_crm_deal d JOIN " . DB_PREFIX . "np_crm_stage s USING(stage_id)
			WHERE $scope AND d.pipeline_id = $id ORDER BY d.deal_id DESC LIMIT 51 OFFSET $offset")->rows;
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
		$slaSeconds = isset($sla['sla_hours']) ? (int)round((float)$sla['sla_hours'] * 3600) : 'NULL';
		$callSeconds = $this->workingSeconds('call_local') . ' - ' . $this->workingSeconds('lead_local');
		$calls = $this->db->query("SELECT COUNT(*) AS total,
			COUNT(CASE WHEN $callSeconds >= 0 THEN 1 END) AS recorded,
			ROUND(AVG(CASE WHEN $callSeconds >= 0 THEN $callSeconds END) / 60, 1) AS average_minutes,
			COUNT(CASE WHEN $callSeconds BETWEEN 0 AND $slaSeconds THEN 1 END) AS on_time
			FROM (SELECT TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(d.created_at), '1970-01-01 03:00:00') AS lead_local,
				CASE WHEN d.first_call_at >= d.created_at THEN
					TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(d.first_call_at), '1970-01-01 03:00:00') END AS call_local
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
			'calls' => $calls, 'sla_minutes' => $slaSeconds === 'NULL' ? null : $slaSeconds / 60, 'visits' => $visits);
	}

	private function workingSeconds($time) {
		// Business hours agreed in Q16: Monday–Friday, 09:00–18:00 Moscow time.
		// Count complete weeks, completed workdays and today's elapsed working seconds.
		$weekday = "WEEKDAY($time)";
		$week = "TO_DAYS(DATE_SUB(DATE($time), INTERVAL $weekday DAY)) DIV 7";
		return "(($week) * 162000 + LEAST($weekday, 5) * 32400
			+ CASE WHEN $weekday < 5 THEN LEAST(32400, GREATEST(TIME_TO_SEC(TIME($time)) - 32400, 0)) ELSE 0 END)";
	}

	public function getDeal($role, $id) {
		$scope = $this->dealsScope($role);
		$id = (int)$id;
		$deal = $this->db->query("SELECT d.deal_id, d.amount, d.address, d.calc_payload, d.responsible_id,
				d.is_closed, d.first_call_at,
				TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(d.first_call_at), '1970-01-01 03:00:00') AS first_call_moscow,
				s.name AS stage_name, p.name AS pipeline_name, c.name AS contact_name,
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
				WHERE $scope AND d.deal_id = $dealId AND d.first_call_at IS NULL AND d.is_closed = 0 AND d.created_at <= CURRENT_TIMESTAMP");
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
				WHERE d.deal_id = $dealId AND p.code = 'b2b' FOR UPDATE")->row;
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
			$this->db->query("UPDATE " . DB_PREFIX . "np_crm_deal SET responsible_id = $managerId WHERE deal_id = $dealId");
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

	public function visits($role, DateTimeImmutable $day) {
		$first = $day->format('Y-m-d 00:00:00');
		$next = $day->modify('+1 day')->format('Y-m-d 00:00:00');
		$scope = $this->visitsScope($role);
		return $this->db->query("SELECT t.task_id, t.type, t.due_at, t.duration_min, t.status, d.deal_id,
				u.firstname, u.lastname
			FROM " . DB_PREFIX . "np_crm_task t JOIN " . DB_PREFIX . "np_crm_deal d USING(deal_id)
			LEFT JOIN " . DB_PREFIX . "user u ON u.user_id = t.assignee_id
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

	public function book($role, $dealId, $assigneeId, $type, DateTimeImmutable $start, $duration) {
		if (!in_array($role, array('admin', 'leader', 'manager'), true) || !in_array($type, array('measure', 'install'), true)
				|| $duration < 15 || $duration > 720) {
			return false;
		}
		$scope = $this->dealsScope($role);
		$dealId = (int)$dealId;
		$assigneeId = (int)$assigneeId;
		$duration = (int)$duration;
		$first = $start->format('Y-m-d H:i:s');
		$last = $start->modify("+$duration minutes")->format('Y-m-d H:i:s');
		$lock = 'np-crm-' . substr(hash('sha256', DB_DATABASE . '/' . DB_PREFIX . '/' . $assigneeId), 0, 40);
		if ((int)$this->db->query("SELECT GET_LOCK('$lock', 5) AS acquired")->row['acquired'] !== 1) {
			return false;
		}
		try {
			$this->db->query('START TRANSACTION');
			$deal = $this->db->query("SELECT d.deal_id FROM " . DB_PREFIX . "np_crm_deal d WHERE $scope AND d.deal_id = $dealId AND d.is_closed = 0 FOR UPDATE")->row;
			$staff = in_array($assigneeId, array_map('intval', array_column($this->activeStaff('field'), 'user_id')), true);
			$overlap = $this->db->query("SELECT task_id FROM " . DB_PREFIX . "np_crm_task WHERE assignee_id = $assigneeId
				AND status <> 'canceled' AND type IN ('measure', 'install') AND due_at < '$last'
				AND TIMESTAMPADD(MINUTE, COALESCE(duration_min, 60), due_at) > '$first' LIMIT 1")->num_rows > 0;
			$existing = $this->db->query("SELECT task_id FROM " . DB_PREFIX . "np_crm_task
				WHERE deal_id = $dealId AND type = '$type' AND status = 'open' LIMIT 1")->num_rows > 0;
			if (!$deal || !$staff || $overlap || $existing) {
				$this->db->query('ROLLBACK');
				return false;
			}
			$title = $type === 'measure' ? 'Замер' : 'Монтаж';
			$user = (int)$this->user->getId();
			$this->db->query("INSERT INTO " . DB_PREFIX . "np_crm_task SET deal_id = $dealId, assignee_id = $assigneeId, type = '$type',
				title = '$title', due_at = '$first', duration_min = $duration, created_by = $user");
			$task = (int)$this->db->getLastId();
			$column = $type === 'measure' ? 'measure_at' : 'install_at';
			$this->db->query("UPDATE " . DB_PREFIX . "np_crm_deal SET $column = '$first'" . ($type === 'measure' ? ", measurer_id = $assigneeId" : '') . " WHERE deal_id = $dealId");
			$this->audit('task', $task, 'create', array('deal_id' => $dealId, 'assignee_id' => $assigneeId, 'type' => $type));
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
