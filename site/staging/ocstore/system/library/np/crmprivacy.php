<?php

namespace Np;

use InvalidArgumentException;
use Throwable;

require_once __DIR__ . '/leadqueue.php';

final class CrmPrivacy {
	public static function setRetention($db, bool $enabled, int $actor): void {
		$lock = LeadQueue::lockName(DB_PREFIX);
		if ((int)$db->query("SELECT GET_LOCK('$lock', 0) AS acquired")->row['acquired'] !== 1) {
			throw new InvalidArgumentException('Очередь заявок занята. Повторите операцию после её завершения.');
		}
		$p = DB_PREFIX . 'np_';
		try {
			if (LeadQueue::retentionEnabled($db, DB_PREFIX) === $enabled) {
				return;
			}
			$status = (int)$enabled;
			$db->query('START TRANSACTION');
			$db->query("INSERT INTO {$p}lead_retention (policy_id, enabled) VALUES (1, $status)
				ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)");
			$db->query("INSERT INTO {$p}audit_log (user_id, actor, module, entity_type, entity_id, action, changes)
				VALUES ($actor, 'admin', 'np_crm', 'retention_policy', 1, 'update', JSON_OBJECT('enabled', $status))");
			$db->query('COMMIT');
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		} finally {
			$db->query("DO RELEASE_LOCK('$lock')");
		}
	}

	public static function retentionCounts($db): array {
		$table = DB_PREFIX . 'np_lead';
		return $db->query("SELECT COUNT(*) AS expired, COUNT(NULLIF(file_path, '')) AS with_files
			FROM $table WHERE anonymized_at IS NULL AND created_at <= " . LeadQueue::RETENTION_CUTOFF)->row;
	}

	public static function expireLeads($db): int {
		$lock = LeadQueue::lockName(DB_PREFIX);
		if ((int)$db->query("SELECT GET_LOCK('$lock', 0) AS acquired")->row['acquired'] !== 1) {
			return 0;
		}
		$p = DB_PREFIX . 'np_';
		try {
			if (!LeadQueue::retentionEnabled($db, DB_PREFIX)) {
				return 0;
			}
			$db->query('START TRANSACTION');
			$leads = $db->query("SELECT lead_id FROM {$p}lead WHERE anonymized_at IS NULL
				AND created_at <= " . LeadQueue::RETENTION_CUTOFF . " AND (file_path IS NULL OR file_path = '')
				ORDER BY created_at, lead_id LIMIT 100 FOR UPDATE")->rows;
			if ($leads) {
				$ids = self::ids($leads, 'lead_id');
				$db->query("UPDATE {$p}crm_contact SET consent_lead_id = NULL WHERE consent_lead_id IN ($ids)");
				$db->query("UPDATE {$p}crm_deal SET title = IF(title = CONCAT('Заявка №', lead_id),
					CONCAT('Сделка №', deal_id), title), lead_id = NULL WHERE lead_id IN ($ids)");
				$db->query("UPDATE {$p}crm_activity SET lead_id = NULL WHERE lead_id IN ($ids)");
				$db->query("UPDATE {$p}lead SET deal_id = NULL WHERE lead_id IN ($ids)");
				self::scrubLeads($db, $p, $ids);
				$db->query("INSERT INTO {$p}lead_event (lead_id, type)
					SELECT lead_id, 'anonymized' FROM {$p}lead WHERE lead_id IN ($ids)");
				$db->query("INSERT INTO {$p}audit_log (actor, module, entity_type, entity_id, action, changes)
					SELECT 'cron', 'np_crm', 'lead', lead_id, 'anonymize', JSON_OBJECT('reason', 'retention')
					FROM {$p}lead WHERE lead_id IN ($ids)");
			}
			$db->query('COMMIT');
			return count($leads);
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		} finally {
			$db->query("DO RELEASE_LOCK('$lock')");
		}
	}

	public static function erase($db, int $contactId, int $actor): void {
		$lock = LeadQueue::lockName(DB_PREFIX);
		if ((int)$db->query("SELECT GET_LOCK('$lock', 0) AS acquired")->row['acquired'] !== 1) {
			throw new InvalidArgumentException('Очередь заявок занята. Повторите операцию после её завершения.');
		}
		$p = DB_PREFIX . 'np_';
		try {
			$db->query('START TRANSACTION');
			$contact = $db->query("SELECT phone, anonymized_at FROM {$p}crm_contact WHERE contact_id = $contactId FOR UPDATE")->row;
			if (!$contact) {
				throw new InvalidArgumentException('Контакт не найден.');
			}
			if (!$contact['anonymized_at']) {
				self::scrub($db, $p, $contactId, $contact['phone'], $actor);
			}
			$db->query('COMMIT');
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		} finally {
			$db->query("DO RELEASE_LOCK('$lock')");
		}
	}

	private static function scrub($db, string $p, int $contactId, ?string $phone, int $actor): void {
		$deals = $db->query("SELECT deal_id, lead_id FROM {$p}crm_deal WHERE contact_id = $contactId ORDER BY deal_id FOR UPDATE")->rows;
		$dealIds = self::ids($deals, 'deal_id');
		$anchorLeads = self::ids($deals, 'lead_id');
		$phone = $phone === null ? 'NULL' : "'" . $db->escape($phone) . "'";
		$leads = $db->query("SELECT lead_id, file_path FROM {$p}lead WHERE anonymized_at IS NULL AND (contact_id = $contactId
			OR (contact_id IS NULL AND (phone = $phone OR deal_id IN ($dealIds) OR lead_id IN ($anchorLeads))))
			ORDER BY lead_id FOR UPDATE")->rows;
		$leadIds = self::ids($leads, 'lead_id');
		foreach ($leads as $lead) {
			if ($lead['file_path']) {
				throw new InvalidArgumentException('У заявки есть вложение прежнего формата. Сначала проверьте его в хранилище.');
			}
		}

		$activity = "contact_id = $contactId OR deal_id IN ($dealIds) OR lead_id IN ($leadIds)
			OR (contact_id IS NULL AND deal_id IS NULL AND call_phone = $phone)";
		$photos = $db->query("SELECT JSON_UNQUOTE(JSON_EXTRACT(payload, '$.photo')) AS filename,
			JSON_UNQUOTE(JSON_EXTRACT(payload, '$.file')) AS legacy_file FROM {$p}crm_activity
			WHERE type = 'file' AND ($activity) FOR UPDATE")->rows;
		foreach ($photos as $photo) {
			if ($photo['legacy_file'] !== null) {
				throw new InvalidArgumentException('У сделки есть вложение прежнего формата. Сначала проверьте его в хранилище.');
			}
			self::queueFile($db, $p, $contactId, 'visit', $photo['filename']);
		}
		$documents = $db->query("SELECT file FROM {$p}crm_document WHERE deal_id IN ($dealIds) AND file IS NOT NULL FOR UPDATE")->rows;
		foreach ($documents as $document) {
			self::queueFile($db, $p, $contactId, 'document', $document['file']);
		}

		$db->query("UPDATE {$p}crm_document SET file = NULL, items = NULL WHERE deal_id IN ($dealIds)");
		$db->query("UPDATE {$p}crm_payment SET comment = NULL WHERE deal_id IN ($dealIds)");
		$db->query("UPDATE {$p}crm_task SET title = 'Задача CRM', description = NULL, remind_at = NULL,
			status = IF(status = 'open', 'canceled', status) WHERE deal_id IN ($dealIds)");
		$db->query("UPDATE {$p}crm_activity SET contact_id = NULL, call_phone = NULL, call_record_url = NULL,
			external_id = IF(provider = 'crm_manual', external_id, NULL), provider = IF(provider = 'crm_manual', provider, NULL),
			payload = IF(type = 'stage' AND payload IS NOT NULL,
				JSON_OBJECT('from', JSON_EXTRACT(payload, '$.from'), 'to', JSON_EXTRACT(payload, '$.to'),
				'amount', JSON_EXTRACT(payload, '$.amount')), NULL) WHERE $activity");
		self::scrubLeads($db, $p, $leadIds);
		$db->query("UPDATE {$p}project SET deal_id = NULL WHERE deal_id IN ($dealIds)");
		$db->query("UPDATE {$p}crm_deal SET contact_id = NULL, company_id = NULL, title = CONCAT('Сделка №', deal_id),
			calc_payload = NULL, address = NULL, metro_station_id = NULL, region_id = NULL, utm = NULL, yclid = NULL,
			ym_client_id = NULL, lost_reason = NULL, stage_data = NULL, anonymized_at = UTC_TIMESTAMP(),
			source = CASE WHEN source IN ('organic_yandex','yandex_business','direct','ads','b2b','phone','manual','site')
				THEN source WHEN lead_id IS NOT NULL THEN 'site' ELSE NULL END WHERE deal_id IN ($dealIds)");
		$db->query("UPDATE {$p}crm_contact SET company_id = NULL, name = NULL, phone = NULL, email = NULL,
			messenger = NULL, messenger_handle = NULL, position = NULL, customer_id = NULL, consent_pd = 0,
			consent_pd_version = NULL, consent_pd_at = NULL, consent_lead_id = NULL,
			consent_revoked_at = UTC_TIMESTAMP(), anonymized_at = UTC_TIMESTAMP() WHERE contact_id = $contactId");
		$db->query("INSERT INTO {$p}audit_log (user_id, actor, module, entity_type, entity_id, action, changes)
			VALUES ($actor, 'admin', 'np_crm', 'contact', $contactId, 'anonymize',
			JSON_OBJECT('deals', " . count($deals) . ", 'leads', " . count($leads) . '))');
	}

	private static function scrubLeads($db, string $p, string $leadIds): void {
		$db->query("UPDATE {$p}lead_event SET payload = NULL WHERE lead_id IN ($leadIds)");
		$db->query("DELETE FROM {$p}lead_queue WHERE lead_id IN ($leadIds)");
		$db->query("UPDATE {$p}review SET lead_id = NULL WHERE lead_id IN ($leadIds)");
		$db->query("UPDATE {$p}lead SET name = NULL, phone = NULL, email = NULL, comment = NULL, contact_method = NULL,
			address = NULL, preferred_time = NULL, company_name = NULL, inn = NULL, deadline = NULL,
			file_path = NULL, file_name = NULL, file_mime = NULL, file_size = NULL, calc_payload = NULL,
			metro_station_id = NULL, page_url = NULL, referrer = NULL, utm_source = NULL, utm_medium = NULL,
			utm_campaign = NULL, utm_content = NULL, utm_term = NULL, yclid = NULL, ym_client_id = NULL,
			consent_pd = 0, consent_pd_version = NULL, consent_pd_at = NULL, ip_hash = NULL, user_agent = NULL,
			contact_id = NULL, anonymized_at = UTC_TIMESTAMP() WHERE lead_id IN ($leadIds)");
	}

	private static function ids(array $rows, string $column): string {
		return implode(',', array_map('intval', array_column($rows, $column))) ?: '0';
	}

	private static function queueFile($db, string $prefix, int $contact, string $kind, ?string $file): void {
		if ($file === null || $file === '') {
			return;
		}
		if (!self::validFilename($kind, $file)) {
			throw new InvalidArgumentException('Не удалось определить путь вложения. Проверьте хранилище.');
		}
		$db->query("INSERT INTO {$prefix}crm_erasure_file (contact_id, kind, filename) VALUES
			($contact, '$kind', '$file') ON DUPLICATE KEY UPDATE erasure_file_id = erasure_file_id");
	}

	public static function purgeFiles($db, int $contact = 0): int {
		$table = DB_PREFIX . 'np_crm_erasure_file';
		$where = $contact ? "WHERE contact_id = $contact" : '';
		$storage = realpath(DIR_STORAGE);
		$web = realpath(dirname(DIR_APPLICATION));
		$rows = $db->query("SELECT erasure_file_id, kind, filename FROM $table $where ORDER BY updated_at, erasure_file_id LIMIT 100")->rows;
		foreach ($rows as $row) {
			$id = (int)$row['erasure_file_id'];
			$directory = $storage . ($row['kind'] === 'document' ? '/np-crm-documents' : '/np-crm-visits');
			$file = $directory . '/' . $row['filename'];
			if ($storage && $web && strpos($storage . '/', $web . '/') !== 0 && self::validFilename($row['kind'], $row['filename'])
					&& !is_link($directory) && !is_link($file)
					&& (!file_exists($file) || (is_file($file) && @unlink($file)))) {
				$db->query("DELETE FROM $table WHERE erasure_file_id = $id");
			} else {
				$db->query("UPDATE $table SET updated_at = UTC_TIMESTAMP() WHERE erasure_file_id = $id");
			}
		}
		return (int)$db->query("SELECT COUNT(*) AS remaining FROM $table $where")->row['remaining'];
	}

	private static function validFilename(string $kind, string $file): bool {
		return ($kind === 'document' && preg_match('/\A[a-f0-9]{48}\.pdf\z/', $file))
			|| ($kind === 'visit' && preg_match('/\A[a-f0-9]{48}\.(jpg|png|webp)\z/', $file));
	}
}
