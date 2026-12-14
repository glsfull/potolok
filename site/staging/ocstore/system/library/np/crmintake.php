<?php
namespace Np;

class CrmIntake {
	// Both intake paths hold an exclusive lock on the contact for the duration of this lookup.
	public static function opening($db, string $prefix, $pipeline): array {
		$selector = is_int($pipeline) ? "p.pipeline_id = $pipeline" : "p.code = '" . $db->escape($pipeline) . "'";
		return $db->query("SELECT p.pipeline_id, s.stage_id FROM `{$prefix}np_crm_pipeline` p
			JOIN `{$prefix}np_crm_stage` s ON s.pipeline_id = p.pipeline_id
			WHERE $selector AND p.active = 1 AND s.active = 1 AND s.is_won = 0 AND s.is_lost = 0
			AND s.code = IF(p.code = 'service', 'request', 'new') FOR UPDATE")->row;
	}

	public static function recent($db, string $prefix, int $contact, int $pipeline, ?string $at = null): array {
		$reference = $at === null ? 'CURRENT_TIMESTAMP' : "'" . $db->escape($at) . "'";
		return $db->query("SELECT deal_id, responsible_id FROM `{$prefix}np_crm_deal`
			WHERE contact_id = $contact AND pipeline_id = $pipeline AND is_closed = 0
			AND created_at >= DATE_SUB($reference, INTERVAL 30 DAY)
			ORDER BY created_at DESC, deal_id DESC LIMIT 1 FOR UPDATE")->row;
	}
}
