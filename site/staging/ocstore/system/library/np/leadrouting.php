<?php
namespace Np;

use InvalidArgumentException;
use Throwable;

require_once __DIR__ . '/crmapi.php';

final class LeadRouting {
	public const MODES = array('manual' => 'Вручную', 'round_robin' => 'По очереди', 'district' => 'По району');

	public static function load($db, string $prefix): array {
		$row = $db->query("SELECT rules FROM `{$prefix}np_crm_lead_routing` WHERE routing_id = 1")->row;
		$rules = json_decode($row['rules'] ?? '{}', true);
		return (array)$rules + array('stages' => array(), 'mode' => 'manual', 'managers' => array(), 'districts' => array());
	}

	public static function stageOptions($db, string $prefix, int $stage = 0): array {
		$selector = $stage ? "AND s.stage_id = $stage FOR UPDATE" : 'ORDER BY p.sort, p.pipeline_id, s.sort, s.stage_id';
		$rows = $db->query("SELECT s.stage_id, s.name, p.pipeline_id, p.name AS pipeline_name
			FROM `{$prefix}np_crm_pipeline` p JOIN `{$prefix}np_crm_stage` s USING (pipeline_id)
			WHERE p.active = 1 AND s.active = 1 AND s.is_won = 0 AND s.is_lost = 0
			AND (s.required_fields IS NULL OR JSON_LENGTH(s.required_fields) = 0) $selector")->rows;
		return array_column($rows, null, 'stage_id');
	}

	public static function districts($db, string $prefix): array {
		$rows = $db->query("SELECT r.region_id, r.name, p.name AS parent
			FROM `{$prefix}np_region` r LEFT JOIN `{$prefix}np_region` p ON p.region_id = r.parent_id
			WHERE r.status = 1 AND r.type = 'district' AND EXISTS (
				SELECT 1 FROM `{$prefix}np_metro_station` s WHERE s.region_id = r.region_id AND s.active = 1
			) ORDER BY r.name, r.region_id")->rows;
		return array_column($rows, null, 'region_id');
	}

	public static function managers($db, array $groups): array {
		if (empty($groups['manager'])) {
			return array();
		}
		return array_filter(CrmApi::staff($db, $groups), static function ($staff) {
			return $staff['role'] === 'manager';
		});
	}

	public static function validate(array $input, array $types, array $stages, array $managers, array $districts): array {
		$mode = $input['mode'] ?? 'manual';
		if (!is_string($mode) || !isset(self::MODES[$mode])) {
			throw new InvalidArgumentException('Выберите способ назначения ответственного.');
		}
		$rules = array('mode' => $mode, 'stages' => array(), 'managers' => array(), 'districts' => array());
		foreach ($types as $type => $label) {
			$stage = self::id($input['stages'][$type] ?? '0');
			if ($stage && !isset($stages[$stage])) {
				throw new InvalidArgumentException('Выберите доступный начальный этап для типа «' . $label . '».');
			}
			if ($stage) {
				$rules['stages'][$type] = $stage;
			}
		}
		foreach ((array)($input['managers'] ?? array()) as $manager) {
			$id = self::id($manager);
			if (!isset($managers[$id])) {
				throw new InvalidArgumentException('Для очереди выберите действующих менеджеров CRM.');
			}
			$rules['managers'][$id] = $id;
		}
		$rules['managers'] = array_values($rules['managers']);
		foreach ((array)($input['districts'] ?? array()) as $district => $manager) {
			$id = self::id($manager);
			if (!$id) {
				continue;
			}
			if (!isset($districts[$district], $managers[$id])) {
				throw new InvalidArgumentException('Назначьте действующего менеджера на доступный район.');
			}
			$rules['districts'][$district] = $id;
		}
		if (($mode === 'round_robin' && !$rules['managers']) || ($mode === 'district' && !$rules['districts'])) {
			throw new InvalidArgumentException('Добавьте менеджеров для выбранного способа назначения.');
		}
		return $rules;
	}

	public static function save($db, string $prefix, array $rules, int $actor): void {
		$json = $db->escape(json_encode($rules, JSON_THROW_ON_ERROR));
		$db->query('START TRANSACTION');
		try {
			$db->query("INSERT INTO `{$prefix}np_crm_lead_routing` SET routing_id = 1, rules = '$json'
				ON DUPLICATE KEY UPDATE rules = VALUES(rules)");
			$db->query("INSERT INTO `{$prefix}np_audit_log` SET user_id = $actor, actor = 'admin', module = 'np_leads',
				entity_type = 'lead_routing', entity_id = 1, action = 'update', changes = '$json'");
			$db->query('COMMIT');
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		}
	}

	public static function region($db, string $prefix, int $station): ?int {
		if (!$station) {
			return null;
		}
		$row = $db->query("SELECT r.region_id FROM `{$prefix}np_metro_station` s
			JOIN `{$prefix}np_region` r ON r.region_id = s.region_id
			WHERE s.station_id = $station AND s.active = 1 AND r.type = 'district' AND r.status = 1")->row;
		return $row ? (int)$row['region_id'] : null;
	}

	// Двигает очередь только при записи новой сделки и в той же транзакции.
	public static function assign($db, string $prefix, array $groups, array $rules, ?int $region): ?int {
		if ($rules['mode'] === 'district') {
			$id = $region === null ? 0 : (int)($rules['districts'][$region] ?? 0);
			return $id && isset(self::managers($db, $groups)[$id]) ? $id : null;
		}
		if ($rules['mode'] !== 'round_robin') {
			return null;
		}
		$eligible = array_intersect(array_map('intval', $rules['managers']), array_keys(self::managers($db, $groups)));
		if (!$eligible) {
			return null;
		}
		sort($eligible, SORT_NUMERIC);
		$table = "`{$prefix}np_crm_lead_routing`";
		$last = (int)$db->query("SELECT last_user_id FROM $table WHERE routing_id = 1 FOR UPDATE")->row['last_user_id'];
		$next = $eligible[0];
		foreach ($eligible as $id) {
			if ($id > $last) {
				$next = $id;
				break;
			}
		}
		$db->query("UPDATE $table SET last_user_id = $next WHERE routing_id = 1");
		return $next;
	}

	private static function id($value): int {
		if ((!is_string($value) && !is_int($value)) || !preg_match('/\A[0-9]{1,10}\z/', (string)$value)) {
			throw new InvalidArgumentException('Проверьте выбранные значения и повторите сохранение.');
		}
		return (int)$value;
	}
}
