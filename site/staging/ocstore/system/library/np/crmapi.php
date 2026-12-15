<?php
namespace Np;

require_once __DIR__ . '/crmaccess.php';

final class CrmApi {
	public static function staff($db, array $groups, bool $requireModify = false): array {
		$prefix = DB_PREFIX;
		$rows = $db->query("SELECT u.user_id, u.firstname, u.lastname, u.user_group_id, g.permission
			FROM `{$prefix}user` u JOIN `{$prefix}user_group` g USING (user_group_id)
			WHERE u.status = 1 ORDER BY u.lastname, u.firstname, u.user_id")->rows;
		$staff = array();
		foreach ($rows as $user) {
			$role = self::role($user, $groups, $requireModify);
			if ($role !== '') {
				$staff[(int)$user['user_id']] = array('user_id' => (int)$user['user_id'],
					'name' => trim($user['firstname'] . ' ' . $user['lastname']), 'role' => $role);
			}
		}
		return $staff;
	}

	private static function role(array $user, array $groups, bool $requireModify = false): string {
		$rules = json_decode($user['permission'] ?: '{}', true);
		if (!in_array(CrmAccess::ROUTE, (array)($rules['access'] ?? array()), true)
			|| ($requireModify && !in_array(CrmAccess::ROUTE, (array)($rules['modify'] ?? array()), true))) {
			return '';
		}
		return CrmAccess::role(in_array('user/user_permission', (array)($rules['modify'] ?? array()), true),
			(int)$user['user_group_id'], $groups);
	}

	public static function tokens($db): array {
		return $db->query("SELECT token_id, user_id, created_at, expires_at, revoked_at
			FROM " . DB_PREFIX . "np_crm_api_token ORDER BY token_id DESC")->rows;
	}

	public static function rotate($db, int $user, int $actor): string {
		$token = bin2hex(random_bytes(32));
		$hash = hash('sha256', $token);
		$table = DB_PREFIX . 'np_crm_api_token';
		$db->query('START TRANSACTION');
		try {
			$db->query("INSERT INTO $table (user_id, token_hash, created_at, expires_at) VALUES
				($user, '$hash', UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 90 DAY)
				ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), created_at = VALUES(created_at),
					expires_at = VALUES(expires_at), revoked_at = NULL");
			$id = (int)$db->query("SELECT token_id FROM $table WHERE user_id = $user")->row['token_id'];
			self::audit($db, $actor, 'admin', 'api_token', $id, 'update');
			$db->query('COMMIT');
			return $token;
		} catch (\Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		}
	}

	public static function revoke($db, int $token, int $actor): void {
		$table = DB_PREFIX . 'np_crm_api_token';
		$db->query('START TRANSACTION');
		try {
			$db->query("UPDATE $table SET revoked_at = UTC_TIMESTAMP() WHERE token_id = $token AND revoked_at IS NULL");
			if ($db->countAffected() > 0) {
				self::audit($db, $actor, 'admin', 'api_token', $token, 'delete');
			}
			$db->query('COMMIT');
		} catch (\Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		}
	}

	public static function authenticate($db, array $groups, string $token): array {
		if (!preg_match('/\A[a-f0-9]{64}\z/', $token)) {
			return array();
		}
		$hash = hash('sha256', $token);
		$prefix = DB_PREFIX;
		$user = $db->query("SELECT t.user_id, t.token_id, u.user_group_id, g.permission
			FROM `{$prefix}np_crm_api_token` t JOIN `{$prefix}user` u USING (user_id)
			JOIN `{$prefix}user_group` g USING (user_group_id)
			WHERE t.token_hash = '$hash' AND t.revoked_at IS NULL AND t.expires_at > UTC_TIMESTAMP() AND u.status = 1")->row;
		$role = $user ? self::role($user, $groups) : '';
		return $role === '' ? array() : array('role' => $role, 'user_id' => (int)$user['user_id'], 'token_id' => (int)$user['token_id']);
	}

	public static function deals($db, array $identity, int $id, int $after = 0): array {
		$prefix = DB_PREFIX;
		$scope = CrmAccess::deals($identity['role'], $identity['user_id']);
		$match = $id ? "d.deal_id = $id" : "d.deal_id > $after";
		$columns = 'd.deal_id, p.code AS pipeline, s.code AS stage, d.is_closed, d.amount, d.paid_amount,
			d.responsible_id, d.lost_reason_id, d.created_at, d.closed_at';
		$details = $id && $identity['role'] !== 'accountant';
		if ($details) {
			$columns .= ', d.title, d.address, d.area_m2, d.calc_payload, c.contact_id, c.name, c.phone, c.email, m.name AS station';
		}
		$join = $details ? "LEFT JOIN `{$prefix}np_crm_contact` c USING (contact_id)
			LEFT JOIN `{$prefix}np_metro_station` m ON m.station_id = d.metro_station_id" : '';
		$rows = $db->query("SELECT $columns FROM `{$prefix}np_crm_deal` d
			JOIN `{$prefix}np_crm_pipeline` p USING (pipeline_id)
			JOIN `{$prefix}np_crm_stage` s USING (stage_id)
			$join WHERE $scope AND $match ORDER BY d.deal_id LIMIT 51")->rows;
		if ($details && $rows) {
			$rows[0]['calc_payload'] = json_decode($rows[0]['calc_payload'] ?? 'null', true);
			self::audit($db, $identity['user_id'], 'api', 'deal', $id, 'view_pd');
		}
		return $rows;
	}

	public static function visits($db, array $identity, int $id, int $after = 0): array {
		$prefix = DB_PREFIX;
		$scope = CrmAccess::visits($identity['role'], $identity['user_id']);
		$match = $id ? "t.task_id = $id" : "t.task_id > $after";
		$details = $id ? ', d.address, c.phone, d.amount, d.calc_payload' : '';
		$rows = $db->query("SELECT t.task_id, t.deal_id, t.type, t.due_at AS due_at_msk, t.status,
			t.duration_min, t.assignee_id, t.crew_id $details
			FROM `{$prefix}np_crm_task` t JOIN `{$prefix}np_crm_deal` d USING (deal_id)
			LEFT JOIN `{$prefix}np_crm_contact` c USING (contact_id)
			WHERE $scope AND $match AND t.type IN ('measure', 'install') AND t.status <> 'canceled'
			ORDER BY t.task_id LIMIT 51")->rows;
		if ($id && $rows) {
			$rows[0]['calc_payload'] = json_decode($rows[0]['calc_payload'] ?? 'null', true);
			self::audit($db, $identity['user_id'], 'api', 'task', $id, 'view_pd');
		}
		return $rows;
	}

	private static function audit($db, int $user, string $actor, string $entity, int $id, string $action): void {
		$db->query("INSERT INTO " . DB_PREFIX . "np_audit_log SET user_id = $user, actor = '$actor', module = 'np_crm',
			entity_type = '$entity', entity_id = $id, action = '$action'");
	}
}
