<?php
// POST /index.php?route=api/np/lead — приём заявки со всех форм витрины (шапка, главная, калькулятор,
// «Контакты»). Спецификация — docs/stage-2/api.openapi.json, маршрут — docs/stage-2/marshruty.md.
// Порядок: метод → источник запроса → проверка полей → honeypot → лимиты → np_lead → письмо менеджеру.
// Ответ JSON при «Accept: application/json»; без JS — 303 на «Спасибо» (api/np/lead/thanks).
// IP не хранится: только HMAC-SHA256 с солью из настроек (np_lead_salt), как в ТЗ 2.2.6.
class ControllerApiNpLead extends Controller {
	const PER_10_MIN = 3;
	const PER_DAY = 20;

	public function index() {
		require_once DIR_SYSTEM . 'library/np/leadform.php';
		$server = $this->request->server;
		$wantsJson = isset($server['HTTP_ACCEPT']) && strpos($server['HTTP_ACCEPT'], 'application/json') !== false;

		if (!isset($server['REQUEST_METHOD']) || $server['REQUEST_METHOD'] !== 'POST') {
			$this->response->addHeader('Allow: POST');
			return $this->reply(405, array('ok' => false, 'message' => 'Заявки принимаются только из формы на сайте.'), $wantsJson);
		}

		// Запрос — с нашего сайта: Origin (или Referer, если браузер не прислал Origin) — наш домен.
		$host = strtolower(preg_replace('/:\d+$/', '', isset($server['HTTP_HOST']) ? $server['HTTP_HOST'] : ''));
		$from = !empty($server['HTTP_ORIGIN']) ? $server['HTTP_ORIGIN'] : (isset($server['HTTP_REFERER']) ? $server['HTTP_REFERER'] : '');
		if ($from === '' || strtolower((string)parse_url($from, PHP_URL_HOST)) !== $host) {
			return $this->reply(403, array('ok' => false, 'message' => 'Заявка отправлена не с сайта. Обновите страницу и попробуйте ещё раз.'), $wantsJson);
		}

		// ocStore экранирует POST (htmlspecialchars) — возвращаем исходный текст, HTML режет NpLeadForm::clean.
		$input = array();
		foreach ($this->request->post as $k => $v) {
			if (is_string($v)) {
				$input[$k] = html_entity_decode($v, ENT_QUOTES, 'UTF-8');
			}
		}
		$check = NpLeadForm::validate($input);
		$lead = $check['lead'];

		if (in_array('honeypot', $check['spam'], true)) {
			// Бот: «успех» без сохранения и письма.
			return $this->reply(200, array('ok' => true, 'message' => 'Спасибо! Перезвоним в рабочее время.'), $wantsJson);
		}
		if (!$check['ok']) {
			return $this->reply(422, array('ok' => false, 'errors' => $check['errors'], 'message' => 'Проверьте поля формы.'), $wantsJson);
		}

		$ip = isset($server['REMOTE_ADDR']) ? $server['REMOTE_ADDR'] : '';
		$salt = $this->salt();
		$ipHash = hash_hmac('sha256', $ip, $salt);
		try {
			$ok = $this->hit('lead:ip:' . $ipHash) && $this->hit('lead:phone:' . hash_hmac('sha256', $lead['phone'], $salt));
		} catch (Exception $e) {
			$ok = true; // лимит не должен терять заявки при сбое таблицы
			$this->log->write('np lead: rate limit failed: ' . $e->getMessage());
		}
		if (!$ok) {
			return $this->reply(429, array('ok' => false, 'message' => 'Заявок с этого номера уже несколько — мы перезвоним. Или позвоните нам сами.'), $wantsJson);
		}

		$id = null;
		try {
			$id = $this->save($lead, $check['spam'], $ipHash, $server);
		} catch (Exception $e) {
			$this->log->write('np lead: save failed: ' . $e->getMessage());
		}

		$sent = false;
		if (!$check['spam']) {
			$sent = $this->notify($lead, $id);
			$telegramSent = $this->notifyTelegram($lead, $id);
		}
		if ($id === null && !$sent && empty($telegramSent)) {
			return $this->reply(500, array('ok' => false, 'message' => 'Не получилось отправить заявку. Позвоните нам, пожалуйста.'), $wantsJson);
		}

		return $this->reply(200, array('ok' => true, 'id' => $id, 'message' => 'Спасибо! Заявка принята — перезвоним в рабочее время.'), $wantsJson);
	}

	// GET api/np/lead/thanks — страница «Спасибо» для формы без JS (после 303).
	public function thanks() {
		$this->document->setTitle('Заявка принята — Натяжные потолки');
		$this->document->setDescription('Заявка принята. Перезвоним в рабочее время и договоримся о замере.');
		$this->response->addHeader('X-Robots-Tag: noindex');
		return $this->page(200, array('ok' => true, 'message' => 'Заявка принята — перезвоним в рабочее время и договоримся о бесплатном замере.'));
	}

	private function reply($status, array $body, $wantsJson) {
		$this->response->addHeader('Cache-Control: no-store');
		$this->response->addHeader('X-Robots-Tag: noindex');
		if ($wantsJson) {
			$this->status($status);
			$this->response->addHeader('Content-Type: application/json; charset=utf-8');
			$this->response->setOutput(json_encode($body, JSON_UNESCAPED_UNICODE));
			return;
		}
		if ($status === 200 && !empty($body['ok'])) {
			$this->response->redirect($this->url->link('api/np/lead/thanks'), 303);
			return;
		}
		$this->document->setTitle('Заявка не отправлена — Натяжные потолки');
		return $this->page($status, $body);
	}

	private function page($status, array $body) {
		$this->status($status);
		$data = array(
			'ok' => !empty($body['ok']),
			'message' => isset($body['message']) ? $body['message'] : '',
			'errors' => isset($body['errors']) ? array_values($body['errors']) : array(),
			'telephone' => $this->config->get('config_telephone'),
			'home' => $this->url->link('common/home'),
			'header' => $this->load->controller('common/header'),
			'footer' => $this->load->controller('common/footer'),
		);
		$this->response->setOutput($this->load->view('information/np_lead_result', $data));
	}

	private function status($code) {
		$texts = array(200 => 'OK', 403 => 'Forbidden', 405 => 'Method Not Allowed', 422 => 'Unprocessable Entity', 429 => 'Too Many Requests', 500 => 'Internal Server Error');
		if ($code !== 200) {
			$proto = isset($this->request->server['SERVER_PROTOCOL']) ? $this->request->server['SERVER_PROTOCOL'] : 'HTTP/1.1';
			$this->response->addHeader($proto . ' ' . $code . ' ' . $texts[$code]);
		}
	}

	// Соль для хэшей IP и телефона: создаётся при первой заявке и хранится в настройках (не в коде).
	private function salt() {
		$salt = (string)$this->config->get('np_lead_salt');
		if (strlen($salt) < 32) {
			$salt = bin2hex(random_bytes(32));
			$this->db->query("DELETE FROM `" . DB_PREFIX . "setting` WHERE store_id = 0 AND `code` = 'np_lead' AND `key` = 'np_lead_salt'");
			$this->db->query("INSERT INTO `" . DB_PREFIX . "setting` SET store_id = 0, `code` = 'np_lead', `key` = 'np_lead_salt', `value` = '" . $this->db->escape($salt) . "', serialized = 0");
			$this->config->set('np_lead_salt', $salt);
		}
		return $salt;
	}

	// Лимит ТЗ 2.2.6: не больше 3 заявок за 10 минут и 20 в сутки на IP и на телефон (таблица np_ratelimit).
	private function hit($key) {
		$bucket = hash('sha256', $key);
		foreach (array(600 => self::PER_10_MIN, 86400 => self::PER_DAY) as $sec => $max) {
			$start = date('Y-m-d H:i:s', (int)(floor(time() / $sec) * $sec));
			$this->db->query("INSERT INTO `" . DB_PREFIX . "np_ratelimit` (bucket, window_start, window_sec, hits) VALUES ('" . $bucket . "', '" . $start . "', " . (int)$sec . ", 1) ON DUPLICATE KEY UPDATE hits = hits + 1");
			$q = $this->db->query("SELECT hits FROM `" . DB_PREFIX . "np_ratelimit` WHERE bucket = '" . $bucket . "' AND window_sec = " . (int)$sec . " AND window_start = '" . $start . "'");
			if ($q->num_rows && (int)$q->row['hits'] > $max) {
				return false;
			}
		}
		return true;
	}

	private function save(array $lead, array $spam, $ipHash, array $server) {
		$db = $this->db;
		$s = function ($v) use ($db) {
			return $v === null || $v === '' ? 'NULL' : "'" . $db->escape($v) . "'";
		};
		$meta = $lead['meta'];
		$m = function ($k) use ($meta, $s) {
			return $s(isset($meta[$k]) ? $meta[$k] : null);
		};
		$area = isset($lead['calc']['area']) ? (float)$lead['calc']['area'] : null;
		$agent = isset($server['HTTP_USER_AGENT']) ? substr(NpLeadForm::clean($server['HTTP_USER_AGENT']), 0, 512) : null;
		$db->query("INSERT INTO `" . DB_PREFIX . "np_lead` SET
			uuid = " . $s(NpLeadForm::uuid()) . ",
			`type` = " . $s($lead['type']) . ",
			form_id = " . $s($lead['form_id']) . ",
			status = " . ($spam ? "'spam'" : "'new'") . ",
			is_spam = " . ($spam ? 1 : 0) . ",
			spam_reason = " . $s($spam ? implode(',', $spam) : null) . ",
			name = " . $s($lead['name']) . ",
			phone = " . $s($lead['phone']) . ",
			comment = " . $s($lead['comment']) . ",
			area_m2 = " . ($area === null ? 'NULL' : "'" . $area . "'") . ",
			calc_payload = " . ($lead['calc'] ? $s(json_encode($lead['calc'])) : 'NULL') . ",
			page_url = " . $m('page_url') . ", referrer = " . $m('referrer') . ",
			utm_source = " . $m('utm_source') . ", utm_medium = " . $m('utm_medium') . ", utm_campaign = " . $m('utm_campaign') . ",
			utm_content = " . $m('utm_content') . ", utm_term = " . $m('utm_term') . ", yclid = " . $m('yclid') . ", ym_client_id = " . $m('ym_client_id') . ",
			fill_seconds = " . ($lead['fill_seconds'] === null ? 'NULL' : (int)$lead['fill_seconds']) . ",
			consent_pd = 1, consent_pd_version = " . $s(NpLeadForm::CONSENT_VERSION) . ", consent_pd_at = NOW(),
			ip_hash = " . $s($ipHash) . ",
			user_agent = " . $s($agent));
		$id = (int)$db->getLastId();
		$db->query("INSERT INTO `" . DB_PREFIX . "np_lead_event` SET lead_id = " . $id . ", `type` = " . ($spam ? "'spam'" : "'created'") . ", status_to = " . ($spam ? "'spam'" : "'new'"));
		return $id;
	}

	// Письмо на e-mail магазина (config_email) штатной почтой ocStore. Итог — событие delivered / delivery_failed.
	private function notify(array $lead, $id) {
		$to = trim((string)$this->config->get('np_lead_email_to'));
		if ($to === '') $to = 'Glsfull@ya.ru';
		$from = trim((string)$this->config->get('np_lead_email_from'));
		if ($from === '') $from = 'no-reply@natyazhnyye-potolki.ru';
		$site = preg_replace('~^https?://|/$~', '', (string)$this->config->get('config_url'));
		$letter = NpLeadForm::mail($lead, $id === null ? 'без номера' : $id, $site !== '' ? $site : 'natyazhnyye-potolki.ru');
		$ok = false;
		$error = '';
		try {
			if ($to === '') {
				throw new Exception('config_email is empty');
			}
			$mail = new Mail($this->config->get('config_mail_engine'));
			$mail->parameter = $this->config->get('config_mail_parameter');
			$mail->smtp_hostname = $this->config->get('config_mail_smtp_hostname');
			$mail->smtp_username = $this->config->get('config_mail_smtp_username');
			$mail->smtp_password = html_entity_decode((string)$this->config->get('config_mail_smtp_password'), ENT_QUOTES, 'UTF-8');
			$mail->smtp_port = $this->config->get('config_mail_smtp_port');
			$mail->smtp_timeout = $this->config->get('config_mail_smtp_timeout');
			$mail->setTo($to);
			$mail->setFrom($from);
			$mail->setSender('Натяжные потолки — сайт');
			$mail->setSubject($letter['subject']);
			$mail->setText($letter['text']);
			$mail->send();
			$ok = true;
		} catch (Exception $e) {
			$error = $e->getMessage();
			$this->log->write('np lead: mail failed: ' . $error);
		}
		if ($id !== null) {
			try {
				$payload = json_encode($ok ? array('channel' => 'email') : array('channel' => 'email', 'error' => substr($error, 0, 200)), JSON_UNESCAPED_UNICODE);
				$this->db->query("INSERT INTO `" . DB_PREFIX . "np_lead_event` SET lead_id = " . (int)$id . ", `type` = '" . ($ok ? 'delivered' : 'delivery_failed') . "', payload = '" . $this->db->escape($payload) . "'");
			} catch (Exception $e) {
				$this->log->write('np lead: event failed: ' . $e->getMessage());
			}
		}
		return $ok;
	}

	private function notifyTelegram(array $lead, $id) {
		if (!(int)$this->config->get('np_lead_telegram_status')) return false;
		$token = trim((string)$this->config->get('np_lead_telegram_bot_token'));
		$chatId = trim((string)$this->config->get('np_lead_telegram_chat_id'));
		if ($token === '' || $chatId === '' || !function_exists('curl_init')) {
			$this->log->write('np lead: Telegram enabled but configuration or cURL is missing');
			$this->telegramEvent($id, false);
			return false;
		}
		$site = preg_replace('~^https?://|/$~', '', (string)$this->config->get('config_url'));
		$titles = array('callback' => 'Перезвонить', 'zamer' => 'Замер', 'calc' => 'Расчёт', 'question' => 'Вопрос');
		$text = implode("\n", array(
			'Новая заявка №' . ($id === null ? '—' : (int)$id),
			'Тип: ' . (isset($titles[$lead['type']]) ? $titles[$lead['type']] : 'Заявка'),
			'Телефон: ' . NpLeadForm::formatPhone($lead['phone']),
			'Имя: ' . ($lead['name'] !== '' ? $lead['name'] : '—'),
			'Комментарий: ' . ($lead['comment'] !== '' ? $lead['comment'] : '—'),
			'Сайт: ' . ($site !== '' ? $site : 'natyazhnyye-potolki.ru')
		));
		if (!empty($lead['calc'])) $text .= "\nРасчёт: " . json_encode($lead['calc'], JSON_UNESCAPED_UNICODE);
		$ch = curl_init('https://api.telegram.org/bot' . $token . '/sendMessage');
		curl_setopt($ch, CURLOPT_POST, true);
		curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query(array('chat_id' => $chatId, 'text' => $text)));
		curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
		curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 3);
		curl_setopt($ch, CURLOPT_TIMEOUT, 5);
		curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
		curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
		$response = curl_exec($ch);
		$status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
		$error = curl_error($ch);
		curl_close($ch);
		$data = is_string($response) ? json_decode($response, true) : null;
		$ok = $status >= 200 && $status < 300 && is_array($data) && !empty($data['ok']);
		if (!$ok) $this->log->write('np lead: Telegram delivery failed (HTTP ' . $status . ')' . ($error !== '' ? ': transport error' : ''));
		$this->telegramEvent($id, $ok);
		return $ok;
	}

	private function telegramEvent($id, $ok) {
		if ($id === null) return;
		try {
			$payload = json_encode(array('channel' => 'telegram'), JSON_UNESCAPED_UNICODE);
			$this->db->query("INSERT INTO " . DB_PREFIX . "np_lead_event SET lead_id = " . (int)$id . ", type = '" . ($ok ? 'delivered' : 'delivery_failed') . "', payload = '" . $this->db->escape($payload) . "'");
		} catch (Exception $e) {
			$this->log->write('np lead: Telegram event failed: ' . $e->getMessage());
		}
	}

}
