<?php
namespace Np;

final class Contacts {
	const DEFAULTS = array(
		'phone' => '+79969771843',
		'tg' => '+79969771843',
		'wa' => '79969771843',
		'max' => '',
		'chat' => '',
		'order' => 'tg,wa,phone,max,chat'
	);

	public static function validate(array $settings) {
		$order = explode(',', $settings['order']);
		$channels = array('tg', 'wa', 'phone', 'max', 'chat');
		if (count($order) !== count($channels) || array_diff($channels, $order)) {
			return 'Перечислите tg, wa, phone, max и chat по одному разу, через запятую.';
		}
		$checks = array(
			'phone' => '#^\+[1-9][0-9]{7,14}$#D',
			'tg' => '#^(?:\+[1-9][0-9]{7,14}|[A-Za-z][A-Za-z0-9_]{3,31})$#D',
			'wa' => '#^[1-9][0-9]{7,14}$#D',
			'max' => '#^https://max\.ru/[A-Za-z0-9_/-]+$#D',
			'chat' => '#^[A-Za-z0-9]{6,32}$#D'
		);
		foreach ($checks as $key => $pattern) {
			if ($settings[$key] !== '' && (strlen($settings[$key]) > 160 || !preg_match($pattern, $settings[$key]))) {
				return 'Проверьте формат канала ' . $key . '.';
			}
		}
		return '';
	}

	public static function links(array $settings, $page) {
		if (self::validate($settings) !== '') {
			return array();
		}
		$whatsAppText = 'Здравствуйте! Хочу рассчитать потолок, пишу со страницы ' . $page;
		$links = array(
			'tg' => array('label' => 'Telegram', 'href' => 'https://t.me/' . $settings['tg']),
			'wa' => array('label' => 'WhatsApp', 'href' => 'https://wa.me/' . $settings['wa'] . '?text=' . rawurlencode($whatsAppText)),
			'phone' => array('label' => 'Позвонить', 'href' => 'tel:' . $settings['phone']),
			'max' => array('label' => 'MAX', 'href' => $settings['max']),
			'chat' => array('label' => 'Онлайн-чат', 'widget' => $settings['chat'])
		);
		$ordered = array();
		foreach (explode(',', $settings['order']) as $key) {
			if ($settings[$key] !== '') {
				$ordered[$key] = $links[$key];
			}
		}
		return $ordered;
	}
}
