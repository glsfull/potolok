<?php
namespace Np;

final class MetroStation {
	public const CSV_COLUMNS = array('system', 'line_no', 'line_name', 'line_color', 'order', 'station', 'lat', 'lng');

	public static function parseCsv(string $csv): array {
		if (strlen($csv) > 262144) {
			throw new \InvalidArgumentException('За один импорт можно добавить до 256 КБ CSV.');
		}
		$file = fopen('php://temp', 'r+');
		fwrite($file, preg_replace('/^\xEF\xBB\xBF/', '', $csv));
		rewind($file);
		try {
			if (fgetcsv($file, 0, ',', '"', '') !== self::CSV_COLUMNS) {
				throw new \InvalidArgumentException('Используйте заголовки из metro-stations.csv.');
			}
			$stations = array();
			$line = 1;
			while (($values = fgetcsv($file, 0, ',', '"', '')) !== false) {
				$line++;
				if ($values === array(null)) {
					continue;
				}
				try {
					$station = self::validate(count($values) === count(self::CSV_COLUMNS) ? array_combine(self::CSV_COLUMNS, $values) : array());
				} catch (\InvalidArgumentException $exception) {
					throw new \InvalidArgumentException('Строка ' . $line . '. ' . $exception->getMessage());
				}
				$key = mb_strtolower($station['system'] . '/' . $station['line_no'] . '/' . $station['name'], 'UTF-8');
				if (isset($stations[$key])) {
					throw new \InvalidArgumentException('Станция на этой линии повторяется в строке ' . $line . '.');
				}
				$stations[$key] = $station;
			}
		} finally {
			fclose($file);
		}
		if (!$stations) {
			throw new \InvalidArgumentException('Добавьте в CSV хотя бы одну станцию.');
		}
		return array_values($stations);
	}

	public static function validate(array $fields): array {
		$row = array();
		foreach (self::CSV_COLUMNS as $field) {
			$row[$field] = is_string($fields[$field] ?? null) ? trim($fields[$field]) : '';
		}
		if (!in_array($row['system'], array('metro', 'mck', 'mcd'), true) || !preg_match('/\A[0-9a-zа]{1,8}\z/iu', $row['line_no'])
				|| !preg_match('/\A#[0-9a-f]{6}\z/i', $row['line_color']) || !preg_match('/\A[1-9][0-9]{0,2}\z/', $row['order'])) {
			throw new \InvalidArgumentException('Проверьте систему, номер и цвет линии, порядок станции.');
		}
		foreach (array('line_name', 'station') as $field) {
			if (!preg_match('/\A[^\p{C}]{1,64}\z/u', $row[$field])) {
				throw new \InvalidArgumentException('Названия линии и станции должны содержать от 1 до 64 символов.');
			}
		}
		foreach (array('lat' => 90, 'lng' => 180) as $field => $limit) {
			if (!preg_match('/\A-?[0-9]{1,3}(?:\.[0-9]{1,6})?\z/', $row[$field]) || abs((float)$row[$field]) > $limit) {
				throw new \InvalidArgumentException('Введите координаты станции в десятичных градусах.');
			}
		}
		// Match the existing estimate from the showroom in the approved metro prototype.
		$distance = hypot(((float)$row['lat'] - 55.6765) * 111, ((float)$row['lng'] - 37.7617) * 63);
		$row['travel_min'] = (int)max(20, round((15 + 2.5 * $distance) / 5) * 5);
		$row['name'] = $row['station'];
		$row['sort'] = (int)$row['order'];
		unset($row['station'], $row['order']);
		return $row;
	}
}
