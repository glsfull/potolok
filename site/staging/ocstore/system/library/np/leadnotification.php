<?php
// Каналы для заявок витрины и тестовых уведомлений из админки.
namespace Np;

use Mail;
use RuntimeException;

class NpLeadNotification {
	const DEFAULT_EMAIL_TO = 'Glsfull@ya.ru';
	const DEFAULT_EMAIL_FROM = 'no-reply@natyazhnyye-potolki.ru';
	const SENDER = 'Натяжные потолки — сайт';

	public static function emailTo($config) {
		return trim((string)$config->get('np_lead_email_to')) ?: self::DEFAULT_EMAIL_TO;
	}

	public static function emailFrom($config) {
		return trim((string)$config->get('np_lead_email_from')) ?: self::DEFAULT_EMAIL_FROM;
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

	public static function telegramLead($config, $text, $id, $phone, $dealId = null) {
		if ((int)$config->get('np_lead_telegram_pd_confirmed') === 1) {
			return self::telegram($config, mb_substr($text, 0, 3900, 'UTF-8'));
		}
		$text = 'Новая заявка №' . ($id === null ? '—' : (int)$id)
			. "\nТелефон: +7 (***) ***-**-" . substr($phone, -2);
		if ($dealId) {
			$text .= "\nСделка CRM: " . (int)$dealId;
		}
		return self::telegram($config, $text);
	}

	public static function telegramConfigValid($token, $chatId) {
		return preg_match('/^\d+:[A-Za-z0-9_-]+$/D', $token)
			&& preg_match('/^(?:-?\d+|@[A-Za-z][A-Za-z0-9_]+)$/D', $chatId);
	}

	public static function telegram($config, $text) {
		$token = trim((string)$config->get('np_lead_telegram_bot_token'));
		$chatId = trim((string)$config->get('np_lead_telegram_chat_id'));
		if (!self::telegramConfigValid($token, $chatId) || !function_exists('curl_init')) {
			throw new RuntimeException('Telegram configuration is invalid or cURL is unavailable');
		}
		$ch = curl_init('https://api.telegram.org/bot' . $token . '/sendMessage');
		if ($ch === false) {
			throw new RuntimeException('Could not initialize Telegram transport');
		}
		try {
			curl_setopt_array($ch, array(
				CURLOPT_POST => true,
				CURLOPT_POSTFIELDS => http_build_query(array('chat_id' => $chatId, 'text' => $text)),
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
			throw new RuntimeException('Telegram sendMessage failed (HTTP ' . $status . ')');
		}
		return isset($data['result']['message_id']) ? (string)$data['result']['message_id'] : null;
	}
}
