<?php

namespace Np;

require_once __DIR__ . '/leadnotification.php';
require_once __DIR__ . '/crmschedule.php';
require_once __DIR__ . '/crmtask.php';

final class CrmReminder {
	public static function sendFirstCalls($db, $config, ?callable $send = null, ?int $now = null): int {
		$recipient = trim((string)$config->get('module_np_crm_first_call_email'));
		if ($recipient === '') {
			return 0;
		}
		$send = $send ?? array(NpLeadNotification::class, 'email');
		$lock = hash('sha224', DB_DATABASE . ':' . DB_PREFIX . ':np_crm_first_call');
		if (!(int)$db->query("SELECT GET_LOCK('$lock', 0) AS acquired")->row['acquired']) {
			return 0;
		}
		$deals = DB_PREFIX . 'np_crm_deal';
		$count = 0;
		try {
			foreach (CrmSchedule::overdueFirstCalls($db, $now ?? time(), 6, 0, true, CrmSchedule::hours($config)) as $row) {
				$id = (int)$row['deal_id'];
				if (!$db->query("SELECT 1 FROM $deals WHERE deal_id = $id AND is_closed = 0 AND first_call_at IS NULL")->num_rows) {
					continue;
				}
				$send($config, array(
					'subject' => "Просрочен первый звонок по сделке №$id",
					'text' => "В CRM истёк срок первого звонка по сделке №$id. Откройте раздел «Первые звонки» в CRM."
				), $recipient);
				$db->query("UPDATE $deals SET first_call_notified_at = UTC_TIMESTAMP() WHERE deal_id = $id");
				$count++;
			}
		} finally {
			$db->query("DO RELEASE_LOCK('$lock')");
		}
		return $count;
	}

	public static function sendDue($db, $config, ?callable $send = null): int {
		if (!(int)$config->get('np_lead_telegram_status')) {
			return 0;
		}
		$send = $send ?? array(NpLeadNotification::class, 'telegram');
		$lock = hash('sha224', DB_DATABASE . ':' . DB_PREFIX . ':np_crm_visit_reminder');
		if (!(int)$db->query("SELECT GET_LOCK('$lock', 0) AS acquired")->row['acquired']) {
			return 0;
		}
		$tasks = DB_PREFIX . 'np_crm_task';
		$now = '(UTC_TIMESTAMP() + INTERVAL 3 HOUR)';
		$count = 0;
		try {
			$rows = $db->query("SELECT t.task_id, t.deal_id, t.type, t.due_at FROM $tasks t
				JOIN " . DB_PREFIX . "np_crm_deal d USING (deal_id)
				WHERE t.remind_at <= $now AND t.due_at > $now AND t.status = 'open' AND t.reminded_at IS NULL
					AND t.type IN ('call', 'measure', 'install', 'payment') AND d.is_closed = 0
				ORDER BY t.remind_at, t.task_id LIMIT 6")->rows;
			foreach ($rows as $row) {
				$id = (int)$row['task_id'];
				$type = CrmTask::TYPES[$row['type']];
				$send($config, "$type №$id по сделке №" . (int)$row['deal_id'] . " · " . substr($row['due_at'], 0, 16) . ' МСК');
				$db->query("UPDATE $tasks SET reminded_at = $now WHERE task_id = $id AND reminded_at IS NULL");
				$count++;
			}
		} finally {
			$db->query("DO RELEASE_LOCK('$lock')");
		}
		return $count;
	}
}
