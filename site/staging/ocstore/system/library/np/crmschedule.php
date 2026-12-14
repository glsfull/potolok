<?php

namespace Np;

final class CrmSchedule {
	public const DEFAULT_FIRST_CALL_SECONDS = 900;

	public static function moscowTime(string $timestamp): string {
		return "TIMESTAMPADD(SECOND, $timestamp, '1970-01-01 03:00:00')";
	}

	public static function workingSeconds(string $time): string {
		// Q16: Monday–Friday, 09:00–18:00 Moscow time.
		$weekday = "WEEKDAY($time)";
		$week = "TO_DAYS(DATE_SUB(DATE($time), INTERVAL $weekday DAY)) DIV 7";
		return "(($week) * 162000 + LEAST($weekday, 5) * 32400
			+ CASE WHEN $weekday < 5 THEN LEAST(32400, GREATEST(TIME_TO_SEC(TIME($time)) - 32400, 0)) ELSE 0 END)";
	}

	public static function overdueFirstCalls($db, int $now, int $limit, int $offset = 0, bool $unsentOnly = false): array {
		$prefix = DB_PREFIX;
		$start = self::moscowTime('UNIX_TIMESTAMP(d.created_at)');
		$elapsed = self::workingSeconds(self::moscowTime((string)$now)) . ' - ' . self::workingSeconds($start);
		$unsent = $unsentOnly ? 'AND d.first_call_notified_at IS NULL' : '';
		$defaultSeconds = self::DEFAULT_FIRST_CALL_SECONDS;
		return $db->query("SELECT d.deal_id, p.name AS pipeline_name, $start AS created_moscow,
			FLOOR(($elapsed) / 60) AS working_minutes, ROUND(COALESCE(s.sla_hours * 3600, $defaultSeconds) / 60, 1) AS sla_minutes
			FROM `{$prefix}np_crm_deal` d JOIN `{$prefix}np_crm_pipeline` p ON p.pipeline_id = d.pipeline_id
			LEFT JOIN `{$prefix}np_crm_stage` s ON s.stage_id = (
				SELECT stage_id FROM `{$prefix}np_crm_stage` WHERE pipeline_id = p.pipeline_id AND active = 1
				ORDER BY sort, stage_id LIMIT 1)
			WHERE p.active = 1 AND d.is_closed = 0 AND d.anonymized_at IS NULL AND d.first_call_at IS NULL $unsent
				AND d.created_at < FROM_UNIXTIME($now) AND ($elapsed) > COALESCE(s.sla_hours * 3600, $defaultSeconds)
			ORDER BY d.created_at, d.deal_id LIMIT $limit OFFSET $offset")->rows;
	}
}
