<?php
namespace Np;

use RuntimeException;
use Throwable;

require_once __DIR__ . '/leadform.php';
require_once __DIR__ . '/leadnotification.php';
require_once __DIR__ . '/crmintake.php';
require_once __DIR__ . '/leadrouting.php';

class LeadQueue {
	public const RETENTION_CUTOFF = 'UTC_TIMESTAMP() - INTERVAL 3 YEAR';

	private $db;
	private $prefix;
	private $config;
	private $deliver;

	public function __construct($db, $prefix, $config, ?callable $deliver = null) {
		$this->db = $db;
		$this->prefix = $prefix;
		$this->config = $config;
		$this->deliver = $deliver ?? array($this, 'deliverNotification');
	}

	// Вызывается в транзакции сохранения заявки.
	public function enqueue(int $leadId, string $type): void {
		$dealId = $this->createDeal($leadId, 'api');
		$queue = $this->table('lead_queue');
		$jobs = array("($leadId, 'crm', '', 'sent', 1, " . $this->quote($dealId) . ", NOW())");
		$config = $this->config;
		// Store the chat ID even with the legacy single-chat setting. Callbacks
		// must match the original destination and message, including after retries.
		$chats = NpLeadNotification::telegramRecipients($config, $type);
		if (!is_array($config->get('np_lead_telegram_chats'))) {
			$chats = $chats ?: array('');
		} elseif (!(int)$config->get('np_lead_telegram_status')) {
			$chats = array();
		}
		$targets = array(
			'email' => !is_array($config->get('np_lead_email_recipients')) ? array('')
				: (NpLeadNotification::emailEnabled($config) ? NpLeadNotification::emailRecipients($config) : array()),
			'telegram' => $chats
		);
		foreach ($targets as $channel => $destinations) {
			foreach ($destinations as $target) {
				$target = $this->db->escape($target);
				$jobs[] = "($leadId, '$channel', '$target', 'pending', 0, NULL, NULL)";
			}
		}
		$this->db->query("INSERT INTO $queue (lead_id, channel, target, status, attempts, external_id, sent_at) VALUES " . implode(', ', $jobs));
		$this->event($leadId, 'delivered', array('channel' => 'crm'));
	}

	public function testInquiry(string $type, int $station = 0): array {
		$db = $this->db;
		$leads = $this->table('lead');
		$deals = $this->table('crm_deal');
		$pipelines = $this->table('crm_pipeline');
		$stages = $this->table('crm_stage');
		$queue = $this->table('lead_queue');
		$uuid = $this->quote(\NpLeadForm::uuid());
		$phone = $this->quote('test-' . bin2hex(random_bytes(5)));
		$leadType = $this->quote($type);
		$stationId = $station ?: 'NULL';
		$db->query('START TRANSACTION');
		try {
			$db->query("INSERT INTO $leads SET uuid = $uuid, type = $leadType, form_id = 'admin_test',
				phone = $phone, metro_station_id = $stationId, consent_pd = 1,
				consent_pd_version = 'synthetic', consent_pd_at = NOW()");
			$id = (int)$db->getLastId();
			$this->enqueue($id, $type);
			$result = $db->query("SELECT p.name AS pipeline_name, s.name AS stage_name, d.responsible_id
				FROM $leads l JOIN $deals d USING (deal_id)
				JOIN $pipelines p USING (pipeline_id) JOIN $stages s USING (stage_id)
				WHERE l.lead_id = $id")->row;
			$result['jobs'] = $db->query("SELECT channel, COUNT(*) AS total FROM $queue WHERE lead_id = $id
				GROUP BY channel ORDER BY channel")->rows;
			return $result;
		} finally {
			$db->query('ROLLBACK');
		}
	}

	public function run($limit = 12, ?int $leadId = null) {
		$db = $this->db;
		$lock = $this->quote(self::lockName($this->prefix));
		if ((int)$db->query("SELECT GET_LOCK($lock, 0) AS acquired")->row['acquired'] !== 1) {
			return 0;
		}
		try {
			$queue = $this->table('lead_queue');
			$leads = $this->table('lead');
			$leadFilter = $leadId === null ? '' : "AND q.lead_id = $leadId";
			$retention = $this->retentionFilter();
			$rows = $db->query("SELECT q.queue_id, q.lead_id, q.channel, q.target, q.attempts FROM $queue q JOIN $leads l USING (lead_id)
				WHERE q.status IN ('pending', 'retry') AND q.next_try_at <= NOW()
				AND (q.locked_until IS NULL OR q.locked_until <= NOW())
				AND (q.channel = 'crm' OR (q.channel IN ('email', 'telegram') AND l.deal_id IS NOT NULL))
				$retention $leadFilter ORDER BY q.next_try_at, q.queue_id LIMIT " . max(1, min(50, (int)$limit)))->rows;
			foreach ($rows as $job) {
				$this->process($job);
			}
			return count($rows);
		} finally {
			$db->query("DO RELEASE_LOCK($lock)");
		}
	}

	public static function lockName(string $prefix): string {
		return hash('sha224', DB_DATABASE . ':' . $prefix . ':np_lead_queue');
	}

	public static function retentionEnabled($db, string $prefix): bool {
		$table = $prefix . 'np_lead_retention';
		$row = $db->query("SELECT enabled FROM $table WHERE policy_id = 1")->row;
		return (int)($row['enabled'] ?? 0) === 1;
	}

	private function retentionFilter(): string {
		return self::retentionEnabled($this->db, $this->prefix) ? 'AND l.created_at > ' . self::RETENTION_CUTOFF : '';
	}

	public function retryFailed(int $leadId, int $queueId, int $actor): bool {
		$db = $this->db;
		$lock = $this->quote(self::lockName($this->prefix));
		if ((int)$db->query("SELECT GET_LOCK($lock, 0) AS acquired")->row['acquired'] !== 1) {
			return false;
		}
		$queue = $this->table('lead_queue');
		$leads = $this->table('lead');
		$retention = $this->retentionFilter();
		try {
			$db->query('START TRANSACTION');
			$job = $db->query("SELECT q.channel, q.target, l.type FROM $queue q JOIN $leads l USING(lead_id)
				WHERE q.queue_id = $queueId AND l.lead_id = $leadId AND q.status = 'failed'
				AND q.channel IN ('email', 'telegram') AND l.is_spam = 0 AND l.phone IS NOT NULL
				AND (q.last_error IS NULL OR q.last_error <> 'Destination removed')
				AND l.anonymized_at IS NULL $retention FOR UPDATE")->row;
			if (!$job || !$this->targetAllowed($job['channel'], $job['target'], $job['type'])) {
				$db->query('ROLLBACK');
				return false;
			}
			$db->query("UPDATE $queue SET status = 'pending', attempts = 0, next_try_at = UTC_TIMESTAMP(),
				locked_until = NULL WHERE queue_id = $queueId");
			$channel = $this->quote($job['channel']);
			$db->query("INSERT INTO " . $this->table('lead_event') . " (lead_id, type, user_id, payload)
				VALUES ($leadId, 'delivery_requeued', $actor, JSON_OBJECT('channel', $channel))");
			$db->query("INSERT INTO " . $this->table('audit_log') . " (user_id, actor, module, entity_type, entity_id, action, changes)
				VALUES ($actor, 'admin', 'np_leads', 'lead', $leadId, 'retry_delivery', JSON_OBJECT('channel', $channel))");
			$db->query('COMMIT');
			return true;
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		} finally {
			$db->query("DO RELEASE_LOCK($lock)");
		}
	}

	private function process(array $job) {
		$db = $this->db;
		$id = (int)$job['queue_id'];
		$leadId = (int)$job['lead_id'];
		$channel = $job['channel'];
		$target = $job['target'];
		$queue = $this->table('lead_queue');
		if ($channel === 'telegram' && !(int)$this->config->get('np_lead_telegram_status')) {
			$db->query("UPDATE $queue SET status = 'retry', last_error = 'Telegram disabled',
				next_try_at = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE queue_id = $id");
			return;
		}
		if ($channel === 'email' && (!NpLeadNotification::emailEnabled($this->config) || !NpLeadNotification::emailRecipients($this->config))) {
			$db->query("UPDATE $queue SET status = 'retry', last_error = 'Email disabled or recipient unset',
				next_try_at = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE queue_id = $id");
			return;
		}
		$db->query("UPDATE $queue SET locked_until = DATE_ADD(NOW(), INTERVAL 2 MINUTE) WHERE queue_id = $id");
		$attempt = (int)$job['attempts'] + 1;
		$lead = $db->query("SELECT * FROM " . $this->table('lead') . " WHERE lead_id = $leadId")->row;
		if (!$lead) {
			return;
		}
		if ($lead['is_spam'] || !$lead['phone'] || $lead['anonymized_at']) {
			$db->query("UPDATE $queue SET status = 'failed', last_error = 'Lead unavailable', locked_until = NULL WHERE queue_id = $id");
			return;
		}
		if (!$this->targetAllowed($channel, $target, $lead['type'])) {
			$this->record($leadId, $channel, 'delivery_failed', "status = 'failed', last_error = 'Destination removed', locked_until = NULL", $id);
			return;
		}
		try {
			$externalId = $channel === 'crm' ? $this->completeIntake($leadId) : call_user_func($this->deliver, $channel, $lead, $target);
		} catch (Throwable $e) {
			// Сообщения драйверов могут содержать данные клиента или параметры транспорта.
			$delay = 60 * (2 ** min($attempt - 1, 6));
			$status = $attempt >= 8 ? 'failed' : 'retry';
			$this->record($leadId, $channel, 'delivery_failed', "status = '$status', attempts = $attempt,
				last_error = 'Delivery failed', next_try_at = DATE_ADD(NOW(), INTERVAL $delay SECOND), locked_until = NULL", $id);
			return;
		}
		$this->record($leadId, $channel, 'delivered', "status = 'sent', attempts = $attempt,
			external_id = " . $this->quote($externalId) . ", sent_at = NOW(), last_error = NULL, locked_until = NULL", $id);
	}

	private function completeIntake(int $leadId): string {
		$this->db->query('START TRANSACTION');
		try {
			$dealId = $this->createDeal($leadId, 'cron');
			$this->db->query('COMMIT');
			return $dealId;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	private function createDeal(int $leadId, string $actor): string {
		$db = $this->db;
		$leads = $this->table('lead');
		$lead = $db->query("SELECT * FROM $leads WHERE lead_id = $leadId FOR UPDATE")->row;
		if (!$lead || !$lead['phone'] || $lead['anonymized_at'] || $lead['is_spam']) {
			throw new RuntimeException('Lead unavailable');
		}
		if ($lead['deal_id']) {
			return (string)$lead['deal_id'];
		}

		$phone = $this->quote($lead['phone']);
		$name = $this->quote($lead['name']);
		$version = $this->quote($lead['consent_pd_version']);
		$at = $this->quote($lead['consent_pd_at']);
		$contacts = $this->table('crm_contact');
		$db->query("INSERT INTO $contacts (name, phone, consent_pd, consent_pd_version, consent_pd_at, consent_lead_id)
			VALUES ($name, $phone, 1, $version, $at, $leadId) ON DUPLICATE KEY UPDATE
			name = COALESCE(VALUES(name), name),
			consent_pd = IF((consent_revoked_at IS NULL OR consent_revoked_at < VALUES(consent_pd_at))
				AND (consent_pd_at IS NULL OR consent_pd_at <= VALUES(consent_pd_at)), 1, consent_pd),
			consent_pd_version = IF(consent_pd_at IS NULL OR consent_pd_at <= VALUES(consent_pd_at), VALUES(consent_pd_version), consent_pd_version),
			consent_lead_id = IF(consent_pd_at IS NULL OR consent_pd_at <= VALUES(consent_pd_at), VALUES(consent_lead_id), consent_lead_id),
			consent_revoked_at = IF(consent_revoked_at < VALUES(consent_pd_at), NULL, consent_revoked_at),
			consent_pd_at = IF(consent_pd_at IS NULL OR consent_pd_at <= VALUES(consent_pd_at), VALUES(consent_pd_at), consent_pd_at)");
		$contactId = (int)$db->query("SELECT contact_id FROM $contacts WHERE phone = $phone FOR UPDATE")->row['contact_id'];
		$pipeline = in_array($lead['type'], array('b2b', 'service'), true) ? $lead['type'] : 'b2c';
		$rules = LeadRouting::load($db, $this->prefix);
		$stage = (int)($rules['stages'][$lead['type']] ?? 0);
		$start = $stage ? (LeadRouting::stageOptions($db, $this->prefix, $stage)[$stage] ?? array()) : array();
		$start = $start ?: CrmIntake::opening($db, $this->prefix, $pipeline);
		if (!$start) {
			throw new RuntimeException('CRM pipeline unavailable');
		}
		$pipelineId = (int)$start['pipeline_id'];
		$stageId = (int)$start['stage_id'];
		$deals = $this->table('crm_deal');
		$existing = CrmIntake::recent($db, $this->prefix, $contactId, $pipelineId, $lead['created_at']);
		if ($existing) {
			$dealId = (int)$existing['deal_id'];
		} else {
			$region = LeadRouting::region($db, $this->prefix, (int)$lead['metro_station_id']);
			$manager = LeadRouting::assign($db, $this->prefix, (array)$this->config->get('module_np_crm_groups'), $rules, $region);
			$values = array(
				'title' => 'Заявка №' . $leadId, 'amount' => $lead['calc_total'], 'calc_payload' => $lead['calc_payload'],
				'area_m2' => $lead['area_m2'], 'address' => $lead['address'], 'metro_station_id' => $lead['metro_station_id'],
				'region_id' => $region, 'responsible_id' => $manager,
				'yclid' => $lead['yclid'], 'ym_client_id' => $lead['ym_client_id'], 'promo_id' => $lead['promo_id'],
				'source' => $lead['utm_source'] !== null ? mb_substr($lead['utm_source'], 0, 32, 'UTF-8') : 'site',
				'utm' => $this->json(array_filter(array_intersect_key($lead, array_flip(array(
					'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
				))), static function ($value) { return $value !== null && $value !== ''; })),
			);
			$fields = array();
			foreach ($values as $key => $value) {
				$fields[] = $key . ' = ' . $this->quote($value);
			}
			$db->query("INSERT INTO $deals SET pipeline_id = $pipelineId, stage_id = $stageId,
				contact_id = $contactId, lead_id = $leadId, " . implode(', ', $fields));
			$dealId = (int)$db->getLastId();
			$db->query("INSERT INTO " . $this->table('audit_log') . "
				SET actor = " . $this->quote($actor) . ", module = 'np_crm', entity_type = 'deal', entity_id = $dealId, action = 'create'");
		}
		$db->query("UPDATE $leads SET deal_id = $dealId, contact_id = $contactId WHERE lead_id = $leadId");
		$db->query("INSERT INTO " . $this->table('crm_activity') . "
			SET deal_id = $dealId, lead_id = $leadId, contact_id = $contactId, type = 'lead'");
		$this->event($leadId, $existing ? 'repeat' : 'deal_created', array('deal_id' => $dealId));
		return (string)$dealId;
	}

	private function targetAllowed(string $channel, string $target, string $type): bool {
		if ($channel === 'crm') {
			return true;
		}
		$config = $this->config;
		if ($channel === 'email') {
			return $target === '' || in_array($target, NpLeadNotification::emailRecipients($config), true);
		}
		$chats = NpLeadNotification::telegramRecipients($config, $type);
		return $target === '' ? (!is_array($config->get('np_lead_telegram_chats')) || (bool)$chats) : in_array($target, $chats, true);
	}

	public function deliverNotification($channel, array $row, string $target = '') {
		$payload = json_decode($row['calc_payload'] ?? 'null', true);
		$lead = array(
			'type' => $row['type'], 'phone' => $row['phone'], 'name' => (string)$row['name'],
			'comment' => (string)$row['comment'], 'calc' => $payload['display'] ?? array(),
			'meta' => array('page_url' => $row['page_url']),
		);
		$site = preg_replace('~^https?://|/$~', '', (string)$this->config->get('config_url')) ?: 'Натяжные потолки';
		$id = $row['lead_id'];
		$letter = \NpLeadForm::mail($lead, $id, $site);
		$station = (int)($row['metro_station_id'] ?? 0);
		if ($station) {
			$row['metro'] = $this->db->query("SELECT name FROM " . $this->table('metro_station')
				. " WHERE station_id = $station")->row['name'] ?? '';
		}
		$details = array('address' => 'Адрес', 'preferred_time' => 'Удобное время', 'company_name' => 'Компания',
			'email' => 'E-mail', 'area_m2' => 'Площадь, м²', 'metro' => 'Станция метро',
			'utm_source' => 'Источник', 'utm_medium' => 'Канал', 'utm_campaign' => 'Кампания', 'yclid' => 'yclid', 'deal_id' => 'Сделка CRM');
		foreach ($details as $key => $label) {
			if (!empty($row[$key])) {
				$letter['text'] .= "\n" . $label . ': ' . $row[$key];
			}
		}
		if ($channel === 'email') {
			$to = $target !== '' ? $target : (NpLeadNotification::emailRecipients($this->config)[0] ?? null);
			NpLeadNotification::email($this->config, NpLeadNotification::emailLetter($this->config, $letter), $to);
			return null;
		}
		$chat = $target !== '' ? $target : (NpLeadNotification::telegramRecipients($this->config, $row['type'])[0] ?? null);
		require_once __DIR__ . '/leadtelegram.php';
		$settings = LeadTelegram::load($this->db, $this->prefix);
		$deal = (int)$row['deal_id'];
		$info = $this->db->query("SELECT p.name AS pipeline, s.name AS stage, u.firstname, u.lastname
			FROM " . $this->table('crm_deal') . " d JOIN " . $this->table('crm_pipeline') . " p USING (pipeline_id)
			JOIN " . $this->table('crm_stage') . " s USING (stage_id)
			LEFT JOIN `{$this->prefix}user` u ON u.user_id = d.responsible_id WHERE d.deal_id = $deal")->row;
		if ($info) {
			$owner = trim($info['firstname'] . ' ' . $info['lastname']) ?: 'ответственный не назначен';
			$letter['text'] .= "\nВоронка: " . $info['pipeline'] . ' · «' . $info['stage'] . '» · ' . $owner;
		}
		if (empty($row['utm_source'])) {
			$letter['text'] .= "\nИсточник: сайт";
		}
		return NpLeadNotification::telegramLead($this->config, $letter['text'], $id, $row['phone'], $deal, $chat,
			LeadTelegram::button($settings, $this->config, (int)$id, $target), LeadTelegram::dealLink($settings, $deal));
	}

	private function record($leadId, $channel, $event, $changes, $jobId) {
		$this->db->query('START TRANSACTION');
		try {
			$this->db->query("UPDATE " . $this->table('lead_queue') . " SET $changes WHERE queue_id = $jobId");
			$this->event($leadId, $event, array('channel' => $channel));
			$this->db->query('COMMIT');
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	private function event($leadId, $type, array $payload) {
		$this->db->query("INSERT INTO " . $this->table('lead_event') . " (lead_id, type, payload)
			VALUES ($leadId, " . $this->quote($type) . ", " . $this->quote($this->json($payload)) . ")");
	}

	private function table($name) {
		return "`" . $this->prefix . "np_$name`";
	}

	private function quote($value) {
		return $value === null || $value === '' ? 'NULL' : "'" . $this->db->escape((string)$value) . "'";
	}

	private function json(array $value) {
		return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
	}
}
