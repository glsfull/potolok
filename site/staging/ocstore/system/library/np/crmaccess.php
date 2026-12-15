<?php
namespace Np;

final class CrmAccess {
	public const ROUTE = 'extension/module/np_crm';
	public const GROUP_ROLES = array('leader', 'manager', 'field', 'accountant');

	public static function role(bool $admin, int $group, array $groups): string {
		if ($admin) {
			return 'admin';
		}
		foreach (self::GROUP_ROLES as $role) {
			if ($group > 0 && $group === (int)($groups[$role] ?? 0)) {
				return $role;
			}
		}
		return '';
	}

	public static function deals(string $role, int $user): string {
		if (in_array($role, array('admin', 'leader', 'accountant'), true)) {
			return '1=1';
		}
		return $role === 'manager' ? "d.responsible_id = $user" : '1=0';
	}

	public static function visits(string $role, int $user): string {
		if ($role === 'field') {
			return "t.assignee_id = $user";
		}
		return $role === 'accountant' ? '1=0' : self::deals($role, $user);
	}

	public static function leads(string $role, int $user): string {
		return $role === 'accountant' ? '1=0' : self::deals($role, $user);
	}
}
