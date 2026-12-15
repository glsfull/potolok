<?php
namespace Np;

use InvalidArgumentException;

final class Landing {
	const BLOCKS = array(
		'text' => 'Текст',
		'table' => 'Таблица • работа | стоимость',
		'faq' => 'FAQ • вопрос | ответ',
		'gallery' => 'Галерея • имя фото темы (например, living-720.webp) | подпись',
		'reviews' => 'Опубликованные отзывы',
		'calculator' => 'Калькулятор',
		'form' => 'Заявка на замер',
		'links' => 'Ссылки • путь (например, /ceny/) | название'
	);

	public static function type(string $path): string {
		if (!preg_match('~^/(pomeshcheniya|dlya-biznesa|vidy|uslugi|osveshchenie|o-kompanii)/[a-z0-9]+(?:-[a-z0-9]+)*/$~D', $path, $parts)) {
			return '';
		}
		return array('pomeshcheniya' => 'room', 'dlya-biznesa' => 'b2b')[$parts[1]] ?? 'landing';
	}

	public static function blocks(array $input, string $photos): array {
		$blocks = array();
		foreach (self::BLOCKS as $key => $label) {
			$order = $input['order'][$key] ?? '';
			if ($order === '') {
				continue;
			}
			if (!is_string($order) || !preg_match('/^[1-8]$/D', $order) || isset($blocks[$order])) {
				throw new InvalidArgumentException('Укажите разные номера блоков от 1 до 8.');
			}
			$rows = array();
			if (!in_array($key, array('calculator', 'reviews', 'form'), true)) {
				$value = Review::field($input, $key);
				if ($value === '' || mb_strlen($value) > 16000) {
					throw new InvalidArgumentException('Заполните блок до 16 000 символов — ' . $label);
				}
				foreach (preg_split('/\R/u', $value) as $line) {
					if (trim($line) === '') {
						continue;
					}
					$pair = $key === 'text' ? array(trim($line)) : array_map('trim', explode('|', $line, 2));
					if ($pair[0] === '' || ($key !== 'text' && ($pair[1] ?? '') === '')) {
						throw new InvalidArgumentException('Проверьте строку блока «' . $label . '».');
					}
					if ($key === 'gallery' && (!preg_match('/^[a-z0-9-]+\.webp$/D', $pair[0]) || !is_file($photos . $pair[0]))) {
						throw new InvalidArgumentException('Выберите существующее фото темы WebP.');
					}
					if ($key === 'links' && !preg_match('~^/(?:[a-z0-9-]+/)*$~D', $pair[0])) {
						throw new InvalidArgumentException('Разрешены только внутренние ссылки вида /ceny/.');
					}
					$rows[] = $pair;
				}
			}
			$blocks[$order] = array('type' => $key, 'rows' => $rows);
		}
		if (!$blocks) {
			throw new InvalidArgumentException('Добавьте хотя бы один блок.');
		}
		ksort($blocks);
		return array_values($blocks);
	}
}
