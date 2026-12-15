<?php

namespace Np;

final class CrmSchedule {
	public const DEFAULT_FIRST_CALL_SECONDS = 900;
	private const DEFAULT_HOURS = array(
		array('09:00', '18:00'), array('09:00', '18:00'), array('09:00', '18:00'),
		array('09:00', '18:00'), array('09:00', '18:00'), array('', ''), array('', '')
	);

	public static function hours($config): array {
		try {
			return self::validateHours($config->get('np_lead_hours_week'));
		} catch (\InvalidArgumentException $e) {
			return self::DEFAULT_HOURS;
		}
	}

	public static function validateHours($hours): array {
		if (!is_array($hours) || array_keys($hours) !== range(0, 6)) {
			throw new \InvalidArgumentException('error_hours');
		}
		$hasWorkingDay = false;
		foreach ($hours as $day) {
			if ($day === array('', '')) {
				continue;
			}
			if (!is_array($day) || array_keys($day) !== array(0, 1)
				|| !is_string($day[0]) || !is_string($day[1])
				|| !preg_match('/\A(?:[01][0-9]|2[0-3]):[0-5][0-9]\z/', $day[0])
				|| !preg_match('/\A(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)\z/', $day[1])
				|| $day[0] >= $day[1]) {
				throw new \InvalidArgumentException('error_hours');
			}
			$hasWorkingDay = true;
		}
		if (!$hasWorkingDay) {
			throw new \InvalidArgumentException('error_hours');
		}
		return $hours;
	}

	public static function callbackMessage(int $now, array $hours): string {
		$local = (new \DateTimeImmutable('@' . $now))->setTimezone(new \DateTimeZone('+03:00'));
		$time = $local->format('H:i');
		$weekday = (int)$local->format('N') - 1;
		list($open, $close) = $hours[$weekday];
		if ($open === '' || $time < $open || $time >= $close) {
			for ($days = 0; $days <= 7; $days++) {
				$open = $hours[($weekday + $days) % 7][0];
				if ($open !== '' && ($days > 0 || $time < $open)) {
					$date = $local->modify("+$days days")->format('d.m');
					return "Перезвоним $date с $open мск.";
				}
			}
		}
		return 'Перезвоним в рабочее время.';
	}

	public static function moscowTime(string $timestamp): string {
		return "TIMESTAMPADD(SECOND, $timestamp, '1970-01-01 03:00:00')";
	}

	public static function workingSeconds(string $time, array $hours = self::DEFAULT_HOURS): string {
		$weekday = "WEEKDAY($time)";
		$week = "TO_DAYS(DATE_SUB(DATE($time), INTERVAL $weekday DAY)) DIV 7";
		$starts = $durations = $totals = array();
		$weekly = 0;
		foreach ($hours as list($open, $close)) {
			$start = self::seconds($open);
			$duration = self::seconds($close) - $start;
			$starts[] = $start;
			$durations[] = $duration;
			$totals[] = $weekly;
			$weekly += $duration;
		}
		$day = "$weekday + 1";
		$start = "ELT($day, " . implode(', ', $starts) . ')';
		$duration = "ELT($day, " . implode(', ', $durations) . ')';
		$prior = "ELT($day, " . implode(', ', $totals) . ')';
		return "(($week) * $weekly + $prior + LEAST($duration, GREATEST(TIME_TO_SEC(TIME($time)) - $start, 0)))";
	}

	private static function seconds(string $time): int {
		return (int)substr($time, 0, 2) * 3600 + (int)substr($time, 3) * 60;
	}

	public static function overdueFirstCalls($db, int $now, int $limit, int $offset = 0, bool $unsentOnly = false,
		array $hours = self::DEFAULT_HOURS): array {
		$prefix = DB_PREFIX;
		$start = self::moscowTime('UNIX_TIMESTAMP(d.created_at)');
		$elapsed = self::workingSeconds(self::moscowTime((string)$now), $hours) . ' - ' . self::workingSeconds($start, $hours);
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
