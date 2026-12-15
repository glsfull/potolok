<?php

namespace Np;

final class CrmConversions {
	public const IDENTIFIERS = array('client_id' => 'ClientId', 'yclid' => 'yclid');
	public const GOALS = array(
		'measure_done' => 'crm_measure_done',
		'contract' => 'crm_contract',
		'install_done' => 'crm_install_done',
		'paid' => 'crm_paid'
	);

	public static function csv(string $kind, array $rows): string {
		$output = self::IDENTIFIERS[$kind] . ",Target,DateTime,Price,Currency\r\n";
		foreach ($rows as $row) {
			$id = $row['identifier'];
			$goal = self::GOALS[$row['code']] ?? '';
			$timestamp = (int)$row['occurred_at'];
			if (!$goal || $timestamp < 1 || !preg_match('/\A[0-9]{1,64}\z/', $id)) {
				continue;
			}
			$price = $row['price'] ?? '';
			$price = preg_match('/\A[0-9]{1,10}(?:\.[0-9]{1,2})?\z/', $price) ? $price : '';
			$output .= "$id,$goal,$timestamp,$price," . ($price === '' ? '' : 'RUB') . "\r\n";
		}
		return $output;
	}
}
