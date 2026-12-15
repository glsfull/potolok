<?php

namespace Np;

final class Portfolio {
	const PATH = 'portfolio/';
	const PAGE_SIZE = 12;
	const IMAGE_KINDS = array('after' => 'После монтажа', 'before' => 'До монтажа', 'process' => 'В процессе');
	const RELATIONS = array('type' => 'ceiling_page', 'room' => 'room_page', 'light' => 'lighting');
	const FILTERS = array(
		'type' => 'Тип потолка', 'room' => 'Помещение', 'light' => 'Освещение',
		'district' => 'Район', 'area' => 'Площадь', 'budget' => 'Бюджет'
	);
	const LIGHTING = array(
		array('id' => 1, 'slug' => 'svetovye-linii', 'name' => 'Световые линии'),
		array('id' => 2, 'slug' => 'treki', 'name' => 'Треки'),
		array('id' => 3, 'slug' => 'podsvetka', 'name' => 'Подсветка')
	);
	const RANGES = array(
		'area' => array(
			array('slug' => 'do-15', 'name' => 'До 15 м²', 'lower' => 0, 'upper' => 15),
			array('slug' => '15-30', 'name' => '15–30 м²', 'lower' => 15, 'upper' => 30),
			array('slug' => '30-50', 'name' => '30–50 м²', 'lower' => 30, 'upper' => 50),
			array('slug' => 'ot-50', 'name' => 'От 50 м²', 'lower' => 50, 'upper' => null)
		),
		'budget' => array(
			array('slug' => 'do-30000', 'name' => 'До 30 000 ₽', 'lower' => 0, 'upper' => 30000),
			array('slug' => '30000-60000', 'name' => '30 000–60 000 ₽', 'lower' => 30000, 'upper' => 60000),
			array('slug' => '60000-100000', 'name' => '60 000–100 000 ₽', 'lower' => 60000, 'upper' => 100000),
			array('slug' => 'ot-100000', 'name' => 'От 100 000 ₽', 'lower' => 100000, 'upper' => null)
		)
	);
	const CALC_NUMBERS = array(
		'area' => array(1, 500), 'perimeter' => array(0, 400), 'corners' => array(3, 40),
		'spotLight' => array(0, 100), 'chandelier' => array(0, 20), 'pipe' => array(0, 40)
	);
	const CALC_OPTIONS = array(
		'canvas' => array('matte', 'satin', 'glossy', 'coldStretch', 'descor', 'clipso'),
		'profile' => array('standard', 'floating', 'shadow', 'seamless'),
		'wall' => array('concrete', 'drywall', 'tile', 'porcelain'), 'heightOver3m' => array('0', '1')
	);

	public static function choices($db, $config): array {
		$prefix = DB_PREFIX;
		$store = (int)$config->get('config_store_id');
		$language = (int)$config->get('config_language_id');
		$pages = $db->query("SELECT i.information_id AS id, u.keyword AS slug, d.title AS name
			FROM `{$prefix}information` i JOIN `{$prefix}information_description` d USING (information_id)
			JOIN `{$prefix}information_to_store` s USING (information_id)
			JOIN `{$prefix}seo_url` u ON u.store_id = s.store_id AND u.language_id = d.language_id
			AND u.`query` = CONCAT('information_id=', i.information_id)
			WHERE i.status = 1 AND s.store_id = $store AND d.language_id = $language
			AND (i.information_id BETWEEN 11 AND 19 OR i.information_id BETWEEN 21 AND 26)
			ORDER BY i.information_id, u.seo_url_id")->rows;
		$types = $rooms = array();
		foreach ($pages as $page) {
			if (self::slug($page['slug'])) {
				$id = (int)$page['id'];
				if ($id <= 19) {
					$types[$id] = $types[$id] ?? $page;
				} else {
					$rooms[$id] = $rooms[$id] ?? $page;
				}
			}
		}
		$districts = $db->query("SELECT region_id AS id, slug, name FROM `{$prefix}np_region`
			WHERE status = 1 ORDER BY sort, name")->rows;
		return array('type' => $types, 'room' => $rooms, 'light' => self::LIGHTING, 'district' => $districts) + self::RANGES;
	}

	public static function slug(string $value): bool {
		return strlen($value) <= 128 && preg_match('/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/', $value);
	}

	public static function filter(array $input, array $choices): array {
		$selected = array();
		foreach ($choices as $key => $options) {
			$value = $input[$key] ?? array();
			$values = is_string($value) ? explode(',', $value, 101) : (is_array($value) ? $value : array());
			$allowed = array_intersect(array_column($options, 'slug'), array_filter(array_slice($values, 0, 100), 'is_string'));
			if ($allowed) {
				$selected[$key] = array_values($allowed);
			}
		}
		return $selected;
	}

	public static function preset(array $input): array {
		$preset = array();
		foreach (self::CALC_NUMBERS as $key => list($min, $max)) {
			$value = $input[$key] ?? '';
			if (is_numeric($value) && $value >= $min && $value <= $max) {
				$preset[$key] = in_array($key, array('area', 'perimeter'), true) ? (float)$value : (int)$value;
			}
		}
		foreach (self::CALC_OPTIONS as $key => $choices) {
			$value = $input[$key] ?? '';
			if (is_scalar($value) && in_array((string)$value, $choices, true)) {
				$preset[$key] = (string)$value;
			}
		}
		return $preset;
	}

	public static function file(?string $value): bool {
		return (bool)preg_match('/\A[a-f0-9]{32}\.webp\z/', $value ?? '');
	}

	public static function photoPath(string $file): string {
		return rtrim(DIR_STORAGE, '/\\') . '/np-project-photos/' . $file;
	}
}
