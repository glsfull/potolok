<?php
namespace Np;

use DateTimeImmutable;
use DateTimeZone;

final class LeadRegistry {
	public const TYPES = array('callback' => 'Обратный звонок', 'zamer' => 'Замер', 'calc' => 'Калькулятор',
		'question' => 'Вопрос', 'b2b' => 'Бизнес', 'service' => 'Сервис и гарантия', 'promo' => 'Акция', 'chat' => 'Чат');
	public const DELIVERY = array('pending' => 'В очереди', 'retry' => 'Ожидает повтора',
		'failed' => 'Ошибка доставки', 'sent' => 'Доставлено');
	public const CHANNELS = array('crm' => 'CRM', 'email' => 'E-mail', 'telegram' => 'Telegram');
	public const EXPORT_COLUMNS = array('lead_id' => 'Номер заявки', 'created_at' => 'Принята, МСК', 'type_label' => 'Тип',
		'form_id' => 'Форма', 'source' => 'Источник', 'deal_id' => 'Номер сделки', 'manager_id' => 'Номер ответственного',
		'crm_label' => 'CRM', 'email_label' => 'E-mail', 'telegram_label' => 'Telegram', 'spam_label' => 'Спам');
	public const EXPORT_NUMERIC = array('lead_id', 'deal_id', 'manager_id');

	public static function rows($db, string $prefix, string $scope, array $filters, int $limit, int $offset = 0): array {
		$p = $prefix . 'np_';
		$start = $filters['start']->format('Y-m-d H:i:s');
		$end = $filters['end']->format('Y-m-d H:i:s');
		$where = array($scope, "l.created_at >= '$start'", "l.created_at < '$end'");
		if ($filters['type'] !== '') {
			$where[] = "l.type = '" . $db->escape($filters['type']) . "'";
		}
		if ($filters['source'] !== '') {
			$where[] = "COALESCE(l.utm_source, 'site') = '" . $db->escape($filters['source']) . "'";
		}
		if ($filters['manager'] > 0) {
			$where[] = 'COALESCE(d.responsible_id, l.manager_id) = ' . (int)$filters['manager'];
		}
		if ($filters['spam'] !== '') {
			$where[] = 'l.is_spam = ' . (int)$filters['spam'];
		}
		if ($filters['delivery'] !== '' || $filters['channel'] !== '') {
			$channel = $filters['channel'] === '' ? '' : " AND q.channel = '" . $db->escape($filters['channel']) . "'";
			$status = $filters['delivery'] === '' ? '' : " AND q.status = '" . $db->escape($filters['delivery']) . "'";
			$where[] = "EXISTS (SELECT 1 FROM {$p}lead_queue q WHERE q.lead_id = l.lead_id$status$channel)";
		}
		$selection = implode(' AND ', $where);
		$rows = $db->query("SELECT l.lead_id, l.created_at, l.type, l.form_id, l.is_spam, l.anonymized_at,
				l.deal_id, COALESCE(l.utm_source, 'site') AS source, COALESCE(d.responsible_id, l.manager_id) AS manager_id
			FROM {$p}lead l LEFT JOIN {$p}crm_deal d ON d.deal_id = l.deal_id
			WHERE $selection ORDER BY l.created_at DESC, l.lead_id DESC LIMIT $limit OFFSET $offset")->rows;
		if (!$rows) {
			return array();
		}
		$ids = implode(',', array_map('intval', array_column($rows, 'lead_id')));
		$delivery = array();
		foreach ($db->query("SELECT lead_id, channel, status FROM {$p}lead_queue WHERE lead_id IN ($ids)
			ORDER BY queue_id")->rows as $job) {
			$delivery[$job['lead_id']][$job['channel']][] = self::DELIVERY[$job['status']] ?? 'Неизвестно';
		}
		foreach ($rows as &$row) {
			$row['created_at'] = self::moscow($row['created_at']);
			$row['type_label'] = self::TYPES[$row['type']] ?? $row['type'];
			$row['spam_label'] = $row['is_spam'] ? 'Да' : 'Нет';
			foreach (self::CHANNELS as $channel => $label) {
				$row[$channel . '_label'] = implode(', ', array_unique($delivery[$row['lead_id']][$channel] ?? array()));
			}
		}
		unset($row);
		return $rows;
	}

	public static function detail($db, string $prefix, string $scope, int $id): array {
		$p = $prefix . 'np_';
		$row = $db->query("SELECT l.lead_id, l.created_at, l.type, l.form_id, l.deal_id, l.is_spam, l.anonymized_at,
				l.name, l.phone, l.email, l.address, l.comment, l.calc_total, l.consent_pd_at, l.consent_pd_version,
				COALESCE(l.utm_source, 'site') AS source
			FROM {$p}lead l LEFT JOIN {$p}crm_deal d ON d.deal_id = l.deal_id WHERE l.lead_id = $id AND $scope")->row;
		if (!$row) {
			return array();
		}
		$row['created_at'] = self::moscow($row['created_at']);
		$row['consent_pd_at'] = self::moscow($row['consent_pd_at']);
		$row['type_label'] = self::TYPES[$row['type']] ?? $row['type'];
		$row['delivery'] = $db->query("SELECT queue_id, channel, target, status, attempts, next_try_at, sent_at,
			COALESCE(last_error = 'Destination removed', 0) AS destination_removed
			FROM {$p}lead_queue WHERE lead_id = $id ORDER BY queue_id")->rows;
		foreach ($row['delivery'] as &$job) {
			$job['next_try_at'] = self::moscow($job['next_try_at']);
			$job['sent_at'] = self::moscow($job['sent_at']);
		}
		unset($job);
		$row['events'] = $db->query("SELECT type, created_at, JSON_UNQUOTE(JSON_EXTRACT(payload, '$.channel')) AS channel
			FROM {$p}lead_event WHERE lead_id = $id ORDER BY event_id DESC LIMIT 100")->rows;
		foreach ($row['events'] as &$event) {
			$event['created_at'] = self::moscow($event['created_at']);
		}
		unset($event);
		return $row;
	}

	private static function moscow(?string $date): string {
		return $date ? (new DateTimeImmutable($date, new DateTimeZone('UTC')))
			->setTimezone(new DateTimeZone('Europe/Moscow'))->format('Y-m-d H:i:s') : '';
	}
}
