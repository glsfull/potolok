<?php
namespace Np;

use DomainException;
use RuntimeException;

class Calculator {
	const TIERS = array(100, 40, 25, 15, 5);

	public static function pricing($db, $prefix) {
		require_once __DIR__ . '/promo.php';
		$pricing = array('currency' => 'RUB', 'canvas' => array());
		$products = array();
		$rows = $db->query("SELECT code, tier_min_area, group_code, title, price, material, product_id
			FROM `" . $prefix . "np_calc_price` WHERE active = 1 ORDER BY tier_min_area DESC")->rows;
		foreach ($rows as $row) {
			if (!empty($row['product_id'])) {
				$products[(int)$row['product_id']][] = $row['code'];
			}
			$code = explode('.', $row['code'], 2)[1] ?? '';
			$price = (float)$row['price'];
			$item = array('title' => $row['title']);
			switch ($row['group_code']) {
				case 'canvas':
					$tier = array_search((int)$row['tier_min_area'], self::TIERS, true);
					if ($tier !== false) {
						$pricing['canvas'][$code]['title'] = $row['title'];
						$pricing['canvas'][$code]['material'] = $row['material'];
						$pricing['canvas'][$code]['tiers'][$tier] = $price;
					}
					break;
				case 'install':
					$pricing['install'][$code] = $item + array('pricePerM2' => $price);
					break;
				case 'profile':
					$pricing['profile'][$code] = $item + array('pricePerM' => $price, 'needsInsert' => $code === 'standard');
					break;
				case 'insert':
				case 'wall':
					$pricing[$row['group_code']][$code] = $item + array('pricePerM' => $price);
					break;
				case 'item':
					if ($code === 'extraCorner') {
						$pricing['pricePerExtraCorner'] = $price;
					} else {
						$pricing['items'][$code] = $item + array('price' => $price);
					}
					break;
				case 'coefficient':
					$pricing['coefficients'][$code] = $price;
					break;
				case 'setting':
					$pricing[$code] = $price;
					break;
			}
		}
		// Витрина использует один и тот же индекс ступени для всех фактур.
		foreach ($pricing['canvas'] as $entry) {
			if (count($entry['tiers']) !== count(self::TIERS) || !isset($pricing['install'][$entry['material']])) {
				throw new RuntimeException('Incomplete canvas pricing');
			}
		}
		if (!$pricing['canvas'] || !isset($pricing['minOrder'], $pricing['includedCorners'], $pricing['pricePerExtraCorner'],
			$pricing['maxDiscountPercent'], $pricing['coefficients']['heightOver3m'])) {
			throw new RuntimeException('Calculator prices are not installed');
		}
		$promotions = Promo::forPricing(Promo::active($db, $prefix), $products);
		return $promotions ? $pricing + compact('promotions') : $pricing;
	}

	public static function fromLead(array $post) {
		$input = array(
			'area' => self::field($post, 'calc_area', null, 1, 500),
			'canvas' => ($post['calc_type'] ?? '') === 'coldstretch' ? 'coldStretch' : ($post['calc_type'] ?? ''),
			'profile' => $post['calc_profile'] ?? 'standard',
			'wall' => $post['calc_wall'] ?? 'concrete',
			'corners' => self::field($post, 'calc_corners', 4, 3, 40),
			'heightOver3m' => ($post['calc_height_over_3m'] ?? '') === '1',
			'items' => array(
				'spotLight' => self::field($post, 'calc_lights', 0, 0, 100),
				'chandelier' => self::field($post, 'calc_chandeliers', 0, 0, 20),
				'pipe' => self::field($post, 'calc_pipes', 0, 0, 40),
				'lightLineM' => self::field($post, 'calc_light_line_m', 0, 0, 500),
				'secondLevelM' => self::field($post, 'calc_second_level_m', 0, 0, 500),
			),
		);
		if (($post['calc_perimeter'] ?? '') !== '' && ($post['calc_perimeter_estimated'] ?? '') !== '1') {
			$input['perimeter'] = self::field($post, 'calc_perimeter', null, 0, 400);
		}
		return $input;
	}

	private static function field(array $post, $key, $default, $min, $max) {
		$value = $post[$key] ?? '';
		return self::number($value === '' ? $default : (is_numeric($value) ? (float)$value : null), $min, $max);
	}

	private static function number($value, $min = 0, $max = INF) {
		if ((!is_int($value) && !is_float($value)) || !is_finite($value) || $value < $min || $value > $max) {
			throw new DomainException('Число вне допустимого диапазона.');
		}
		return $value;
	}

	private static function entry(array $entries, $key) {
		if (!is_string($key) || !isset($entries[$key])) {
			throw new DomainException('Неизвестная позиция прайса.');
		}
		return $entries[$key];
	}

	private static function round($value) {
		$whole = floor($value);
		return (int)($whole + ($value - $whole >= 0.5 ? 1 : 0));
	}

	public static function calculate(array $input, array $pricing) {
		$area = self::number($input['area'] ?? null, 1, 500);
		$corners = self::number($input['corners'] ?? $pricing['includedCorners'], 3, 40);
		if (floor($corners) != $corners) {
			throw new DomainException('Количество углов должно быть целым.');
		}
		$canvas = self::entry($pricing['canvas'], $input['canvas'] ?? null);
		$install = self::entry($pricing['install'], $canvas['material']);
		$profile = self::entry($pricing['profile'], $input['profile'] ?? 'standard');
		$insert = self::entry($pricing['insert'], $input['insert'] ?? 'white');
		$wall = self::entry($pricing['wall'], $input['wall'] ?? 'concrete');
		$perimeterEstimated = !isset($input['perimeter']);
		$perimeter = self::round(self::number($input['perimeter'] ?? (4 * sqrt($area)), 0, 400) * 100) / 100;
		$tierIndex = count(self::TIERS) - 1;
		foreach (self::TIERS as $index => $tier) {
			if ($area >= $tier) {
				$tierIndex = $index;
				break;
			}
		}
		$tier = self::TIERS[$tierIndex];
		$lines = array();
		$add = static function ($code, $title, $qty, $unitPrice) use (&$lines) {
			if ($qty > 0 && $unitPrice > 0) {
				$sum = self::round($qty * $unitPrice);
				$lines[] = compact('code', 'title', 'qty', 'unitPrice', 'sum');
			}
		};
		$add('canvas', $canvas['title'] . ', ступень «от ' . $tier . ' м²»', $area, $canvas['tiers'][$tierIndex]);
		$add('install', $install['title'], $area, $install['pricePerM2']);
		$add('profile', $profile['title'], $perimeter, $profile['pricePerM']);
		if ($profile['needsInsert']) {
			$add('insert', $insert['title'], $perimeter, $insert['pricePerM']);
		}
		$add('wall', $wall['title'], $perimeter, $wall['pricePerM']);
		$add('corners', 'Дополнительные углы', max(0, $corners - $pricing['includedCorners']), $pricing['pricePerExtraCorner']);
		$items = $input['items'] ?? array();
		if (!is_array($items)) {
			throw new DomainException('Проверьте дополнительные работы.');
		}
		foreach ($items as $code => $qty) {
			$item = self::entry($pricing['items'], $code);
			$add($code, $item['title'], self::number($qty, 0, $code === 'photoPrintM2' ? $area : 500), $item['price']);
		}
		$base = array_sum(array_column($lines, 'sum'));
		$above = $input['heightOver3m'] ?? false;
		if (!is_bool($above)) {
			throw new DomainException('Проверьте высоту помещения.');
		}
		$subtotal = self::round($base * ($above ? $pricing['coefficients']['heightOver3m'] : 1));
		$promo = 0;
		foreach ((array)($input['promoPercent'] ?? 0) as $percent) {
			$promo += self::number($percent);
		}
		self::number($promo, 0, $pricing['maxDiscountPercent']);
		$profileCode = $input['profile'] ?? 'standard';
		$codes = array('canvas.' . $input['canvas'], 'install.' . $canvas['material']);
		if ($perimeter > 0) {
			$codes[] = 'profile.' . $profileCode;
			$codes[] = 'wall.' . ($input['wall'] ?? 'concrete');
			if ($profile['needsInsert']) {
				$codes[] = 'insert.' . ($input['insert'] ?? 'white');
			}
		}
		foreach (array_keys(array_filter($items)) as $code) {
			$codes[] = 'item.' . $code;
		}
		$promotions = array_values(array_filter($pricing['promotions'] ?? array(), static function ($record) use ($codes) {
			return !$record['codes'] || array_intersect($record['codes'], $codes);
		}));
		$promo += array_sum(array_column($promotions, 'basisPoints')) / 100;
		$promo = min($promo, $pricing['maxDiscountPercent'], 50);
		$discount = self::round($subtotal * $promo / 100);
		$minOrderApplied = $subtotal - $discount < $pricing['minOrder'];
		$total = max($subtotal - $discount, $pricing['minOrder']);
		$result = compact('total', 'subtotal', 'discount', 'minOrderApplied', 'tier', 'perimeter', 'perimeterEstimated', 'lines');
		return $promotions ? $result + compact('promotions') : $result;
	}
}
