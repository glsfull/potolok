<?php
// Заявка с сайта: проверка полей, телефон РФ, признаки спама, текст письма менеджеру.
// Без зависимостей от ocStore — чтобы проверять юнит-тестом (site/production/tests/lead.test.mjs).
// Совместимо с PHP 7.4 (боевой хостинг) и 8.x. Правила — ТЗ 2.6.2 и заглушка этапа 1
// (site/stub/private/lib/LeadValidator.php, Phone.php); поля — таблица np_lead (np-schema.sql).
class NpLeadForm {
	const NAME_MAX = 50;
	const COMMENT_MAX = 1000;
	const MIN_FILL_SECONDS = 3;
	const CONSENT_VERSION = '2026-12-01';

	// Код формы (скрытое поле form_id) → тип заявки np_lead.type.
	const FORMS = array(
		'callback' => 'callback', // «Перезвоните мне» в шапке
		'zamer'    => 'zamer',    // «Вызвать замерщика»
		'metro_zamer' => 'zamer', // «Замер у станции метро»
		'calc'     => 'calc',     // калькулятор на главной
		'question' => 'question', // «Задать вопрос», FAQ
		'contact'  => 'question', // страница «Контакты»
		'b2b'      => 'b2b',
		'service'  => 'service',
	);

	// Поля калькулятора, которые сохраняются в calc_payload: только числа и коды из списка.
	const CALC_NUMBERS = array('area' => 500, 'perimeter' => 400, 'corners' => 40, 'pipes' => 40, 'lights' => 100,
		'chandeliers' => 20, 'light_line_m' => 500, 'second_level_m' => 500, 'estimate' => 10000000);
	const CALC_CODES = array('type' => '/^[a-z0-9_]{1,32}$/', 'profile' => '/^[a-z0-9_]{1,32}$/');
	const CALC_WALLS = array(
		'concrete' => 'Бетон / кирпич',
		'drywall' => 'ГКЛ',
		'tile' => 'Кафель',
		'porcelain' => 'Керамогранит',
	);

	const META = array('page_url', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'yclid', 'ym_client_id');

	/** +7XXXXXXXXXX или null, если номер не похож на российский. */
	public static function normalizePhone($raw) {
		$digits = preg_replace('/\D+/', '', (string)$raw);
		if (strlen($digits) === 11 && ($digits[0] === '7' || $digits[0] === '8')) {
			$digits = substr($digits, 1);
		}
		if (strlen($digits) !== 10 || !in_array($digits[0], array('3', '4', '8', '9'), true) || preg_match('/^(\d)\1{9}$/', $digits)) {
			return null;
		}
		return '+7' . $digits;
	}

	/** +79161234567 → +7 (916) 123-45-67 */
	public static function formatPhone($e164) {
		$d = substr($e164, 2);
		return sprintf('+7 (%s) %s-%s-%s', substr($d, 0, 3), substr($d, 3, 3), substr($d, 6, 2), substr($d, 8, 2));
	}

	/** Обрезка, удаление HTML и управляющих символов. */
	public static function clean($value) {
		$value = strip_tags((string)$value);
		$value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value);
		$value = preg_replace('/[ \t]+/u', ' ', (string)$value);
		return trim((string)$value);
	}

	private static function cut($value, $max) {
		return function_exists('mb_substr') ? mb_substr($value, 0, $max, 'UTF-8') : substr($value, 0, $max);
	}

	private static function len($value) {
		return function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
	}

	/**
	 * Проверка POST формы. $now — для теста.
	 * Возвращает ok, errors (поле → текст для посетителя), spam (причины), lead (поля для np_lead).
	 */
	public static function validate(array $input, $now = null) {
		$now = $now === null ? time() : (int)$now;
		$errors = array();
		$spam = array();

		$formId = isset($input['form_id']) ? (string)$input['form_id'] : '';
		if (!isset(self::FORMS[$formId])) {
			$formId = 'zamer';
		}

		$name = self::clean(isset($input['name']) ? $input['name'] : '');
		if ($name !== '' && (self::len($name) > self::NAME_MAX || !preg_match('/^[\p{L}][\p{L}\s.\-]*$/u', $name))) {
			$errors['name'] = 'Имя — только буквы, до 50 символов. Можно оставить пустым.';
		}

		$phone = self::normalizePhone(isset($input['phone']) ? $input['phone'] : '');
		if ($phone === null) {
			$errors['phone'] = 'Проверьте номер: нужен российский телефон, 10 цифр после +7.';
		}

		$comment = self::clean(isset($input['comment']) ? $input['comment'] : '');
		if (self::len($comment) > self::COMMENT_MAX) {
			$errors['comment'] = 'Комментарий длиннее 1000 символов — сократите, пожалуйста.';
		}
		if (preg_match_all('~(https?://|www\.)~iu', $comment) > 2) {
			$spam[] = 'links';
		}

		$consent = isset($input['consent']) && (string)$input['consent'] === '1';
		if (!$consent) {
			$errors['consent'] = 'Без согласия на обработку данных мы не сможем перезвонить.';
		}

		// Honeypot: поле скрыто от людей, его заполняют только боты.
		if (isset($input['website']) && trim((string)$input['website']) !== '') {
			$spam[] = 'honeypot';
		}

		// Время заполнения: скрытое поле ts ставит скрипт формы при первом вводе. Без JS его нет — не спам.
		$fill = null;
		if (isset($input['ts']) && ctype_digit((string)$input['ts'])) {
			$fill = $now - (int)$input['ts'];
			if ($fill < 0 || $fill > 86400) {
				$fill = null;
			} elseif ($fill < self::MIN_FILL_SECONDS) {
				$spam[] = 'fast_fill';
			}
		}

		$calc = array();
		foreach (self::CALC_NUMBERS as $key => $max) {
			if (isset($input['calc_' . $key]) && is_numeric($input['calc_' . $key])) {
				$v = (float)$input['calc_' . $key];
				if ($v >= 0 && $v <= $max) {
					$calc[$key] = round($v, 2);
				}
			}
		}
		foreach (self::CALC_CODES as $key => $re) {
			if (isset($input['calc_' . $key]) && preg_match($re, (string)$input['calc_' . $key])) {
				$calc[$key] = (string)$input['calc_' . $key];
			}
		}
		if (isset($input['calc_wall']) && is_string($input['calc_wall']) && isset(self::CALC_WALLS[$input['calc_wall']])) {
			$calc['wall'] = $input['calc_wall'];
		}
		if (isset($input['calc_height_over_3m']) && in_array($input['calc_height_over_3m'], array('0', '1'), true)) {
			$calc['height_over_3m'] = $input['calc_height_over_3m'] === '1';
		}

		$meta = array();
		foreach (self::META as $key) {
			$value = self::clean(isset($input[$key]) ? $input[$key] : '');
			if ($value !== '') {
				$limits = array('page_url' => 2048, 'referrer' => 2048, 'yclid' => 64, 'ym_client_id' => 32);
				$meta[$key] = self::cut($value, $limits[$key] ?? 255);
			}
		}

		return array(
			'ok' => !$errors,
			'errors' => $errors,
			'spam' => $spam,
			'lead' => array(
				'type' => self::FORMS[$formId],
				'form_id' => $formId,
				'name' => $name,
				'phone' => $phone,
				'comment' => $comment,
				'consent' => $consent,
				'fill_seconds' => $fill,
				'calc' => $calc,
				'meta' => $meta,
			),
		);
	}

	/** UUID v4 заявки. */
	public static function uuid() {
		$b = random_bytes(16);
		$b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
		$b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
		return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
	}

	/** Тема и текст письма менеджеру. В письме — полный телефон: менеджер перезванивает. */
	public static function mail(array $lead, $id, $site) {
		$titles = array('callback' => 'Перезвонить', 'zamer' => 'Замер', 'calc' => 'Расчёт по калькулятору',
			'question' => 'Вопрос', 'b2b' => 'Заявка для бизнеса', 'service' => 'Сервис и гарантия');
		$title = isset($titles[$lead['type']]) ? $titles[$lead['type']] : 'Заявка';
		$lines = array(
			'Заявка №' . $id . ' с сайта ' . $site . ' — ' . $title,
			'',
			'Телефон: ' . self::formatPhone($lead['phone']),
			'Имя: ' . ($lead['name'] !== '' ? $lead['name'] : '—'),
			'Комментарий: ' . ($lead['comment'] !== '' ? $lead['comment'] : '—'),
		);
		if ($lead['calc']) {
			$labels = array('type' => 'Полотно', 'profile' => 'Профиль', 'area' => 'Площадь, м²', 'perimeter' => 'Периметр, м', 'corners' => 'Углы', 'pipes' => 'Обводы труб', 'lights' => 'Светильники', 'chandeliers' => 'Люстры', 'estimate' => 'Оценка калькулятора, ₽', 'wall' => 'Материал стен', 'height_over_3m' => 'Высота более 3 м');
			$lines[] = '';
			$lines[] = 'Калькулятор:';
			foreach ($lead['calc'] as $k => $v) {
				if ($k === 'wall') {
					$v = self::CALC_WALLS[$v];
				} elseif ($k === 'height_over_3m') {
					$v = $v ? 'да' : 'нет';
				}
				$lines[] = '  ' . (isset($labels[$k]) ? $labels[$k] : $k) . ': ' . $v;
			}
		}
		if (!empty($lead['meta']['page_url'])) {
			$lines[] = '';
			$lines[] = 'Страница: ' . $lead['meta']['page_url'];
		}
		$lines[] = '';
		$lines[] = 'Согласие на обработку персональных данных: да, версия ' . self::CONSENT_VERSION . '.';
		return array('subject' => $title . ': ' . self::formatPhone($lead['phone']) . ' — ' . $site, 'text' => implode("\n", $lines));
	}
}
