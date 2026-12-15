<?php

namespace Np;

use InvalidArgumentException;

final class CrmStage {
	const REQUIREMENTS = array(
		'address' => 'адрес объекта', 'area_m2' => 'площадь', 'measure_dates' => 'удобные даты замера',
		'measure_at' => 'дата замера', 'measurer_id' => 'замерщик', 'photos' => 'фотографии замера',
		'calc_payload' => 'расчёт', 'document:estimate' => 'смета', 'send_method' => 'способ отправки сметы',
		'document:contract' => 'договор', 'amount' => 'сумма', 'payment:prepay' => 'предоплата',
		'install_at' => 'дата монтажа', 'crew_id' => 'бригада', 'photos_after' => 'фотографии монтажа',
		'document:act' => 'акт', 'paid_amount=amount' => 'полная оплата', 'lost_reason_id' => 'причина провала',
		'company_id' => 'компания', 'segment' => 'сегмент', 'deadline' => 'срок проекта', 'vat' => 'условие по НДС',
		'measure_at|file:tz' => 'дата выезда или файл ТЗ', 'document:offer' => 'коммерческое предложение',
		'tender_url' => 'ссылка на закупку', 'tender_deadline' => 'дата подачи на тендер',
		'work_schedule' => 'график работ', 'file:as_built' => 'исполнительная документация',
		'service_type' => 'тип обращения', 'resolution' => 'итог работ', 'warranty' => 'тип обслуживания по гарантии'
	);
	const DETAILS = array(
		'measure_dates' => array('type' => 'text', 'length' => 255),
		'send_method' => array('type' => 'text', 'length' => 64),
		'deadline' => array('type' => 'date', 'length' => 10),
		'vat' => array('type' => 'select', 'length' => 3, 'options' => array('yes' => 'Нужен', 'no' => 'Без НДС')),
		'tender_url' => array('type' => 'url', 'length' => 500),
		'tender_deadline' => array('type' => 'date', 'length' => 10),
		'work_schedule' => array('type' => 'text', 'length' => 255),
		'service_type' => array('type' => 'text', 'length' => 80),
		'resolution' => array('type' => 'text', 'length' => 1000),
		'warranty' => array('type' => 'select', 'length' => 8, 'options' => array('warranty' => 'По гарантии', 'paid' => 'Платно'))
	);

	public static function apply($db, int $deal, int $from, array $target, int $user, string $actor,
		?int $reason = null, ?string $amount = null, array $extra = array()): void {
		$prefix = DB_PREFIX;
		$to = (int)$target['stage_id'];
		$closed = (int)($target['is_lost'] || $target['is_won']);
		$closedAt = $closed ? 'CURRENT_TIMESTAMP' : 'NULL';
		$lostReason = $reason ?? 'NULL';
		$db->query("UPDATE `{$prefix}np_crm_deal` SET stage_id = $to, stage_changed_at = CURRENT_TIMESTAMP,
			is_closed = $closed, closed_at = $closedAt, lost_reason_id = $lostReason WHERE deal_id = $deal");
		$change = array('from' => $from, 'to' => $to) + $extra;
		$payload = $db->escape(json_encode($change + array('amount' => $amount), JSON_THROW_ON_ERROR));
		$db->query("INSERT INTO `{$prefix}np_crm_activity` (deal_id, contact_id, type, payload, user_id)
			SELECT deal_id, contact_id, 'stage', '$payload', $user FROM `{$prefix}np_crm_deal` WHERE deal_id = $deal");
		$audit = $db->escape(json_encode($change, JSON_THROW_ON_ERROR));
		$actor = $db->escape($actor);
		$db->query("INSERT INTO `{$prefix}np_audit_log` SET user_id = $user, actor = '$actor', module = 'np_crm',
			entity_type = 'deal', entity_id = $deal, action = 'update', changes = '$audit'");
	}

	public static function settings(array $input): array {
		$name = self::field($input, 'name');
		$color = self::field($input, 'color');
		$sort = filter_var(self::field($input, 'sort'), FILTER_VALIDATE_INT, array('options' => array('min_range' => 0, 'max_range' => 99999)));
		$sla = str_replace(',', '.', self::field($input, 'sla_hours'));
		$required = $input['required'] ?? array();
		if ($name === '' || !preg_match('/\A[^\p{C}]{1,64}\z/u', $name) || !preg_match('/\A#[0-9a-f]{6}\z/i', $color)
			|| $sort === false || ($sla !== '' && (!preg_match('/\A(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,2})?\z/', $sla) || (float)$sla <= 0))
			|| !is_array($required) || count($required) > count(self::REQUIREMENTS)) {
			throw new InvalidArgumentException('Проверьте название, цвет, порядок, SLA и обязательные поля.');
		}
		foreach ($required as $field) {
			if (!is_string($field) || !isset(self::REQUIREMENTS[$field])) {
				throw new InvalidArgumentException('Выберите обязательные поля из списка.');
			}
		}
		return array('name' => $name, 'color' => strtoupper($color), 'sort' => $sort,
			'sla_hours' => $sla, 'required' => array_values(array_unique($required)));
	}

	public static function details(array $input): array {
		$details = array();
		foreach (array_intersect_key(self::DETAILS, $input) as $key => $field) {
			$value = self::field($input, $key);
			$date = $field['type'] === 'date' && preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z/', $value)
				? \DateTimeImmutable::createFromFormat('!Y-m-d', $value) : null;
			if (!mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $field['length']
				|| ($value !== '' && $field['type'] === 'date' && (!$date || $date->format('Y-m-d') !== $value))
				|| ($value !== '' && $field['type'] === 'select' && !isset($field['options'][$value]))
				|| ($value !== '' && $field['type'] === 'url' && (!filter_var($value, FILTER_VALIDATE_URL) || stripos($value, 'https://') !== 0))) {
				throw new InvalidArgumentException('Проверьте поле «' . self::REQUIREMENTS[$key] . '».');
			}
			$details[$key] = $value;
		}
		return $details;
	}

	private static function field(array $input, string $key): string {
		return isset($input[$key]) && is_string($input[$key]) ? trim(html_entity_decode($input[$key], ENT_QUOTES, 'UTF-8')) : '';
	}
}
