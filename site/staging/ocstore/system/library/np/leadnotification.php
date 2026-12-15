<?php
// Каналы для заявок витрины и тестовых уведомлений из админки.
namespace Np;

use InvalidArgumentException;
use Mail;
use RuntimeException;

class NpLeadNotification {
	const DEFAULT_EMAIL_TO = 'Glsfull@ya.ru';
	const DEFAULT_EMAIL_FROM = 'no-reply@natyazhnyye-potolki.ru';
	const SENDER = 'Натяжные потолки — сайт';
	const MAX_DESTINATIONS = 12;

	public static function emailTo($config) {
		return trim((string)$config->get('np_lead_email_to')) ?: self::DEFAULT_EMAIL_TO;
	}

	public static function emailFrom($config) {
		return trim((string)$config->get('np_lead_email_from')) ?: self::DEFAULT_EMAIL_FROM;
	}

	public static function emailEnabled($config): bool {
		$status = $config->get('np_lead_email_status');
		return $status === null || (int)$status === 1;
	}

	public static function emailRecipients($config, bool $default = false): array {
		$list = $config->get('np_lead_email_recipients');
		if (is_array($list)) {
			return $list;
		}
		$address = $default ? self::emailTo($config) : trim((string)$config->get('np_lead_email_to'));
		return $address !== '' ? array($address) : array();
	}

	public static function parseEmailRecipients(string $input): array {
		$addresses = preg_split('/\R/u', $input);
		$list = array();
		foreach ($addresses ?: array($input) as $address) {
			$address = trim($address);
			if ($address === '') {
				continue;
			}
			if (strlen($address) > 191 || !filter_var($address, FILTER_VALIDATE_EMAIL)) {
				throw new InvalidArgumentException('error_email');
			}
			$list[strtolower($address)] = $address;
		}
		if (count($list) > self::MAX_DESTINATIONS) {
			throw new InvalidArgumentException('error_email');
		}
		return array_values($list);
	}

	public static function emailLetter($config, array $letter): array {
		$values = array('{{subject}}' => $letter['subject'], '{{message}}' => $letter['text']);
		$subject = strtr((string)$config->get('np_lead_email_subject') ?: '{{subject}}', $values);
		$text = strtr((string)$config->get('np_lead_email_template') ?: '{{message}}', $values);
		$subject = mb_strcut(str_replace(array("\r", "\n"), ' ', $subject), 0, 250, 'UTF-8');
		return array('subject' => $subject, 'text' => $text);
	}

	public static function email($config, array $letter, ?string $recipient = null) {
		$to = $recipient ?? self::emailTo($config);
		$from = self::emailFrom($config);
		if (!filter_var($to, FILTER_VALIDATE_EMAIL) || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
			throw new RuntimeException('Invalid lead email address');
		}

		$engine = (string)$config->get('config_mail_engine');
		if ($engine === '' || $engine === 'mail') {
			// Штатный адаптер ocStore не проверяет результат PHP mail().
			$headers = array(
				'From' => self::encodeHeader(self::SENDER) . ' <' . $from . '>',
				'Reply-To' => $from,
				'MIME-Version' => '1.0',
				'Content-Type' => 'text/plain; charset=UTF-8',
				'Content-Transfer-Encoding' => 'base64'
			);
			$parameter = (string)$config->get('config_mail_parameter');
			if (!mail($to, self::encodeHeader($letter['subject']), chunk_split(base64_encode($letter['text'])), $headers, $parameter)) {
				throw new RuntimeException('PHP mail did not accept the message');
			}
			return;
		}
		if ($engine !== 'smtp') {
			throw new RuntimeException('Unknown ocStore mail engine');
		}

		$mail = new Mail('smtp');
		$mail->smtp_hostname = $config->get('config_mail_smtp_hostname');
		$mail->smtp_username = $config->get('config_mail_smtp_username');
		$mail->smtp_password = html_entity_decode((string)$config->get('config_mail_smtp_password'), ENT_QUOTES, 'UTF-8');
		$mail->smtp_port = $config->get('config_mail_smtp_port');
		$mail->smtp_timeout = $config->get('config_mail_smtp_timeout');
		$mail->setTo($to);
		$mail->setFrom($from);
		$mail->setSender(self::SENDER);
		$mail->setSubject($letter['subject']);
		$mail->setText($letter['text']);
		$mail->send();
	}

	private static function encodeHeader($text) {
		return mb_encode_mimeheader($text, 'UTF-8', 'B', "\r\n");
	}

	public static function telegramLead($config, $text, $id, $phone, $dealId = null, ?string $chatId = null,
		array $markup = array(), string $link = '') {
		return self::telegram($config, self::telegramLeadText($config, $text, $id, $phone, $dealId, $link), $chatId, $markup);
	}

	public static function telegramLeadText($config, string $text, $id, string $phone, $dealId, string $link): string {
		if ((int)$config->get('np_lead_telegram_pd_confirmed') !== 1) {
			$text = 'Новая заявка №' . ($id === null ? '—' : (int)$id)
				. "\nТелефон: +7 (***) ***-**-" . substr($phone, -2);
			if ($dealId) {
				$text .= "\nСделка CRM: " . (int)$dealId;
			}
		}
		$footer = $link !== '' ? "\nОткрыть в CRM: " . $link : '';
		return mb_substr($text, 0, 3900 - mb_strlen($footer, 'UTF-8'), 'UTF-8') . $footer;
	}

	public static function telegramConfigValid($token, $chatId) {
		return strlen($token) <= 128 && preg_match('/^\d+:[A-Za-z0-9_-]+$/D', $token)
			&& self::validChatId($chatId);
	}

	private static function validChatId(string $chatId): bool {
		return (bool)preg_match('/^(?:-?[1-9]\d{0,18}|@[A-Za-z][A-Za-z0-9_]{1,63})$/D', $chatId);
	}

	public static function parseTelegramChats(string $input, array $types): array {
		$list = array();
		foreach (preg_split('/\R/u', $input) ?: array($input) as $line) {
			if (trim($line) === '') {
				continue;
			}
			$parts = explode('|', $line, 2);
			$chatId = strtolower(trim($parts[0]));
			$filter = trim($parts[1] ?? '');
			$filter = $filter === '' ? array() : array_values(array_unique(array_map('trim', explode(',', $filter))));
			if (!self::validChatId($chatId) || isset($list[$chatId]) || array_diff($filter, $types)) {
				throw new InvalidArgumentException('error_chat_list');
			}
			$list[$chatId] = $filter;
		}
		if (count($list) > self::MAX_DESTINATIONS) {
			throw new InvalidArgumentException('error_chat_list');
		}
		return $list;
	}

	public static function telegramChats($config): array {
		$chats = $config->get('np_lead_telegram_chats');
		if (is_array($chats)) {
			return $chats;
		}
		$chatId = trim((string)$config->get('np_lead_telegram_chat_id'));
		return $chatId === '' ? array() : array($chatId => array());
	}

	public static function telegramRecipients($config, ?string $type = null): array {
		$chats = self::telegramChats($config);
		if ($type !== null) {
			$chats = array_filter($chats, static function ($types) use ($type) {
				return is_array($types) && (!$types || in_array($type, $types, true));
			});
		}
		return array_map('strval', array_keys($chats));
	}

	public static function telegram($config, $text, ?string $chatId = null, array $markup = array()) {
		$chatId = $chatId ?? (self::telegramRecipients($config)[0] ?? '');
		if (!self::validChatId($chatId)) {
			throw new RuntimeException('Telegram chat is invalid');
		}
		$payload = array('chat_id' => $chatId, 'text' => $text, 'link_preview_options' => array('is_disabled' => true));
		if ($markup) {
			$payload['reply_markup'] = $markup;
		}
		$result = self::telegramRequest($config, 'sendMessage', $payload);
		if (!isset($result['message_id'])) {
			throw new RuntimeException('Telegram did not return a message ID');
		}
		return (string)$result['message_id'];
	}

	public static function setTelegramWebhook($config, string $url, string $secret): void {
		if (self::telegramRequest($config, 'setWebhook', array('url' => $url, 'secret_token' => $secret,
			'allowed_updates' => array('message', 'callback_query'))) !== true) {
			throw new RuntimeException('Telegram did not confirm the webhook');
		}
	}

	public static function deleteTelegramWebhook($config): void {
		if (self::telegramRequest($config, 'deleteWebhook', array('drop_pending_updates' => false)) !== true) {
			throw new RuntimeException('Telegram did not remove the webhook');
		}
	}

	private static function telegramRequest($config, string $method, array $payload) {
		$token = trim((string)$config->get('np_lead_telegram_bot_token'));
		if (!self::telegramConfigValid($token, '1') || !function_exists('curl_init')) {
			throw new RuntimeException('Telegram configuration is invalid or cURL is unavailable');
		}
		$ch = curl_init('https://api.telegram.org/bot' . $token . '/' . $method);
		if ($ch === false) {
			throw new RuntimeException('Could not initialize Telegram transport');
		}
		try {
			curl_setopt_array($ch, array(
				CURLOPT_POST => true,
				CURLOPT_HTTPHEADER => array('Content-Type: application/json'),
				CURLOPT_POSTFIELDS => json_encode($payload, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE),
				CURLOPT_RETURNTRANSFER => true,
				CURLOPT_CONNECTTIMEOUT => 3,
				CURLOPT_TIMEOUT => 5,
				CURLOPT_SSL_VERIFYPEER => true,
				CURLOPT_SSL_VERIFYHOST => 2
			));
			$response = curl_exec($ch);
			$status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
		} finally {
			unset($ch);
		}
		$data = is_string($response) ? json_decode($response, true) : null;
		if ($status < 200 || $status >= 300 || !is_array($data) || ($data['ok'] ?? false) !== true) {
			throw new RuntimeException('Telegram ' . $method . ' failed (HTTP ' . $status . ')');
		}
		return $data['result'] ?? null;
	}
}
