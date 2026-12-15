<?php
namespace Np;

use DateTimeImmutable;
use DateTimeZone;

class Promo {
	const PATH = 'akcii/';
	const LANDINGS = array(
		9 => array('install.pvc', 'install.fabric'),
		11 => array('canvas.matte'), 12 => array('canvas.satin'), 13 => array('canvas.glossy'),
		14 => array('canvas.descor', 'canvas.clipso'), 15 => array('profile.floating'), 16 => array('profile.shadow'),
		17 => array('item.secondLevelM', 'item.secondLevelCurvedM', 'item.secondLevelLitM', 'item.secondLevelLitCurvedM'),
		18 => array('item.lightLineM'), 19 => array('profile.seamless'),
		27 => array('item.spotLight', 'item.chandelier', 'item.chandelierHook', 'item.wiringM', 'item.ledStripM', 'item.trackM'),
		28 => array('item.pipe', 'item.conditioner', 'item.dismantlingM2', 'item.hiddenCorniceM', 'item.hiddenCorniceBendM',
			'item.curtainNicheM', 'item.curtainRailM', 'item.curtainRailCeilingM', 'item.wallReinforcementM')
	);

	public static function slug(string $value): bool {
		return (bool)preg_match('/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/', $value) && strlen($value) <= 128;
	}

	public static function date(string $value): ?DateTimeImmutable {
		$date = DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('Europe/Moscow'));
		return $date && $date->format('Y-m-d') === $value && $value >= '2000-01-01' ? $date : null;
	}

	public static function banner(string $value): bool {
		return strlen($value) <= 255 && (bool)preg_match('#\Acatalog/(?:[a-z0-9_-]+/)*[a-z0-9_-]+\.(?:webp|jpe?g|png)\z#i', $value);
	}

	public static function scopes(?string $value): ?array {
		if ($value === null) {
			return array();
		}
		$data = json_decode($value, true);
		if (!is_array($data) || array_diff(array_keys($data), array('landings', 'ceiling_types', 'services'))) {
			return null;
		}
		foreach ($data as $ids) {
			if (!is_array($ids) || count($ids) > 100) {
				return null;
			}
			foreach ($ids as $id) {
				if (!is_int($id) || $id <= 0) {
					return null;
				}
			}
		}
		return array_filter($data);
	}

	public static function active($db, string $prefix, ?DateTimeImmutable $at = null): array {
		$today = self::today($at);
		$rows = $db->query("SELECT * FROM `{$prefix}np_promo` WHERE status = 1
			AND (date_start IS NULL OR date_start <= '$today') AND date_end >= '$today'
			ORDER BY sort, promo_id")->rows;
		$active = array();
		foreach ($rows as $row) {
			$scope = self::scopes($row['applies_to']);
			$end = self::date($row['date_end']);
			if ($scope === null || !$end || !self::slug($row['slug'])) {
				continue;
			}
			$row['scope'] = $scope;
			$row['id'] = (int)$row['promo_id'];
			$row['basisPoints'] = (int)round($row['discount_percent'] * 100);
			$row['validThrough'] = $end->setTime(23, 59, 59)->format(DATE_ATOM);
			$row['expiresAt'] = $end->modify('+1 day')->getTimestamp();
			$active[$row['slug']] = $row;
		}
		return $active;
	}

	public static function today(?DateTimeImmutable $at = null): string {
		$zone = new DateTimeZone('Europe/Moscow');
		return ($at ?? new DateTimeImmutable('now', $zone))->setTimezone($zone)->format('Y-m-d');
	}

	public static function forPricing(array $active, array $products): array {
		$discounts = array();
		foreach ($active as $promo) {
			if ($promo['basisPoints'] <= 0) {
				continue;
			}
			$scope = $promo['scope'];
			$codes = array();
			foreach ($scope['landings'] ?? array() as $id) {
				$codes = array_merge($codes, self::LANDINGS[$id] ?? array());
			}
			foreach (array_merge($scope['ceiling_types'] ?? array(), $scope['services'] ?? array()) as $id) {
				$codes = array_merge($codes, $products[$id] ?? array());
			}
			if (!$scope || $codes) {
				$discounts[] = array_intersect_key($promo, array_flip(array('id', 'slug', 'title', 'basisPoints', 'expiresAt')))
					+ array('codes' => array_values(array_unique($codes)));
			}
		}
		return $discounts;
	}

	public static function forLanding(array $active, int $id): array {
		return array_filter($active, static function ($promo) use ($id) {
			return isset(self::LANDINGS[$id]) && (!$promo['scope'] || in_array($id, $promo['scope']['landings'] ?? array(), true));
		});
	}

	public static function offer(array $promo, string $url): array {
		return array('@type' => 'Offer', 'name' => $promo['title'], 'description' => $promo['conditions'],
			'url' => $url, 'validThrough' => $promo['validThrough']);
	}
}
