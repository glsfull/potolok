<?php
// POST /index.php?route=api/np/lead — приём заявки со всех форм витрины (шапка, главная, калькулятор,
// «Контакты»). Спецификация — docs/stage-2/api.openapi.json, маршрут — docs/stage-2/marshruty.md.
// Порядок: метод → источник запроса → проверка полей → honeypot → лимиты → np_lead → уведомления.
// Ответ JSON при «Accept: application/json»; без JS — 303 на «Спасибо» (api/np/lead/thanks).
// IP не хранится: только HMAC-SHA256 с солью из настроек (np_lead_salt), как в ТЗ 2.2.6.
use Np\NpLeadNotification;
use Np\CrmSchedule;

class ControllerApiNpLead extends Controller {
	const PER_10_MIN = 3;
	const PER_DAY = 20;

	public function index() {
		require_once DIR_SYSTEM . 'library/np/leadform.php';
		require_once DIR_SYSTEM . 'library/np/leadnotification.php';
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
			return $this->reply(200, array('ok' => true, 'message' => $this->acknowledgement()), $wantsJson);
		}
		if (!$check['ok']) {
			return $this->reply(422, array('ok' => false, 'errors' => $check['errors'], 'message' => 'Проверьте поля формы.'), $wantsJson);
		}

		$queued = (bool)$this->config->get('np_lead_queue_status');
		$metro = $lead['form_id'] === 'metro_zamer';
		if ($queued || $metro) {
			try {
				$lead = $this->prepareQueuedLead($lead, $input);
			} catch (DomainException $e) {
				return $this->reply(422, array('ok' => false, 'message' => 'Проверьте параметры расчёта и повторите отправку.'), $wantsJson);
			} catch (Throwable $e) {
				$this->log->write('np lead: server estimate unavailable');
				return $this->reply(500, array('ok' => false, 'message' => 'Не удалось рассчитать стоимость. Позвоните нам, пожалуйста.'), $wantsJson);
			}
		}
		if ($metro && $lead['metro_station_id'] === null) {
			return $this->reply(422, array('ok' => false, 'errors' => array('metro_station_id' => 'Выберите станцию.'),
				'message' => 'Выберите станцию и повторите отправку.'), $wantsJson);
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
			$id = $queued ? $this->saveQueued($lead, $check['spam'], $ipHash, $server)
				: $this->save($lead, $check['spam'], $ipHash, $server);
		} catch (Exception $e) {
			$this->log->write('np lead: save failed');
		}
		if ($queued) {
			if ($id !== null && !$check['spam']) {
				$this->kickDelivery((int)$id, $lead['type']);
			}
			return $id === null
				? $this->reply(500, array('ok' => false, 'message' => 'Не получилось сохранить заявку. Позвоните нам, пожалуйста.'), $wantsJson)
				: $this->reply(200, array('ok' => true, 'id' => $id, 'message' => $this->acknowledgement()), $wantsJson);
		}

		$emailSent = false;
		$telegramSent = false;
		if (!$check['spam']) {
			$emailSent = $this->notifyEmail($lead, $id);
			if ((int)$this->config->get('np_lead_telegram_status')) {
				$telegramSent = $this->notifyTelegram($lead, $id);
			}
		}
		if ($id === null && !$emailSent && !$telegramSent) {
			return $this->reply(500, array('ok' => false, 'message' => 'Не получилось отправить заявку. Позвоните нам, пожалуйста.'), $wantsJson);
		}

		return $this->reply(200, array('ok' => true, 'id' => $id, 'message' => $this->acknowledgement()), $wantsJson);
	}

	// GET api/np/lead/thanks — страница «Спасибо» для формы без JS (после 303).
	public function thanks() {
		$this->document->setTitle('Заявка принята — Натяжные потолки');
		$this->document->setDescription('Заявка принята. Перезвоним в рабочее время.');
		$this->response->addHeader('Cache-Control: no-store');
		$this->response->addHeader('X-Robots-Tag: noindex');
		return $this->page(200, array('ok' => true, 'message' => $this->callbackMessage()));
	}

	private function acknowledgement(): string {
		return 'Спасибо! Заявка принята. ' . $this->callbackMessage();
	}

	private function callbackMessage(): string {
		require_once DIR_SYSTEM . 'library/np/crmschedule.php';
		return CrmSchedule::callbackMessage(time(), CrmSchedule::hours($this->config));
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
		$area = $lead['quote']['input']['area'] ?? ($lead['calc']['area'] ?? ($lead['area_m2'] ?? null));
		$payload = $lead['quote'] ?? $lead['calc'];
		$extra = array();
		foreach (array('address', 'email', 'preferred_time', 'company_name', 'metro_station_id') as $field) {
			if (array_key_exists($field, $lead)) {
				$extra[] = $field . ' = ' . $s($lead[$field]) . ',';
			}
		}
		if (!empty($lead['quote']['estimate']['promotions'])) {
			$extra[] = 'promo_id = ' . (int)$lead['quote']['estimate']['promotions'][0]['id'] . ',';
		}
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
			" . implode(' ', $extra) . "
			area_m2 = " . ($area === null ? 'NULL' : "'" . $area . "'") . ",
			calc_payload = " . ($payload ? $s(json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) : 'NULL') . ",
			calc_total = " . $s($lead['quote']['estimate']['total'] ?? null) . ",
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

	private function prepareQueuedLead(array $lead, array $post) {
		if ($lead['type'] === 'calc' && ($post['calc_area'] ?? '') !== '') {
			require_once DIR_SYSTEM . 'library/np/calculator.php';
			$input = \Np\Calculator::fromLead($post);
			$pricing = \Np\Calculator::pricing($this->db, DB_PREFIX);
			$estimate = \Np\Calculator::calculate($input, $pricing);
			$lead['calc']['perimeter'] = $estimate['perimeter'];
			$lead['calc']['estimate'] = $estimate['total'];
			$lead['quote'] = array('v' => 2, 'currency' => $pricing['currency'], 'input' => $input,
				'estimate' => $estimate, 'display' => $lead['calc']);
		} else {
			$lead['calc'] = array();
		}
		foreach (array('address' => 255, 'preferred_time' => 64, 'company_name' => 255) as $field => $limit) {
			$lead[$field] = mb_substr(NpLeadForm::clean($post[$field] ?? ''), 0, $limit, 'UTF-8');
		}
		$lead['email'] = filter_var($post['email'] ?? '', FILTER_VALIDATE_EMAIL) ?: null;
		$area = $post['area_m2'] ?? '';
		$lead['area_m2'] = is_numeric($area) && $area > 0 && $area <= 999999 ? (float)$area : null;
		$station = $post['metro_station_id'] ?? '';
		$metroId = ctype_digit($station) ? (int)$station : 0;
		$lead['metro_station_id'] = $metroId > 0 && $this->db->query("SELECT station_id FROM `" . DB_PREFIX
			. "np_metro_station` WHERE active = 1 AND station_id = " . $metroId)->num_rows ? $metroId : null;
		return $lead;
	}

	private function saveQueued(array $lead, array $spam, $ipHash, array $server) {
		require_once DIR_SYSTEM . 'library/np/leadqueue.php';
		$this->db->query('START TRANSACTION');
		try {
			$id = $this->save($lead, $spam, $ipHash, $server);
			if (!$spam) {
				(new \Np\LeadQueue($this->db, DB_PREFIX, $this->config))->enqueue($id, $lead['type']);
			}
			$this->db->query('COMMIT');
			return $id;
		} catch (Throwable $e) {
			$this->db->query('ROLLBACK');
			throw $e;
		}
	}

	private function kickDelivery(int $id, string $type): void {
		if (PHP_SAPI === 'cli') {
			return;
		}
		$email = NpLeadNotification::emailEnabled($this->config) && NpLeadNotification::emailRecipients($this->config);
		$telegram = (int)$this->config->get('np_lead_telegram_status') && NpLeadNotification::telegramRecipients($this->config, $type);
		if (!$email && !$telegram) {
			return;
		}
		register_shutdown_function(function () use ($id) {
			ignore_user_abort(true);
			try {
				if (function_exists('fastcgi_finish_request') && fastcgi_finish_request()) {
					(new \Np\LeadQueue($this->db, DB_PREFIX, $this->config))->run(24, $id);
					return;
				}
				$php = PHP_BINDIR . '/php';
				$worker = realpath(DIR_STORAGE . 'np-lead-worker.php');
				$root = realpath(dirname(rtrim(DIR_APPLICATION, '/')));
				if (!function_exists('proc_open') || !$worker || !$root || !is_readable($worker)
					|| !is_executable($php) || strpos($worker, $root . '/') === 0) {
					return;
				}
				// Apache mod_php has no FastCGI shutdown hook. Only fixed paths and the saved ID reach the worker.
				$background = @proc_open(array('/bin/sh', '-c', '"$@" </dev/null >/dev/null 2>&1 &',
					'np-lead-worker', $php, $worker, $root, (string)$id), array(), $pipes, $root);
				if (is_resource($background)) {
					proc_close($background);
				}
			} catch (Throwable $e) {
				$this->log->write('np lead: delivery deferred to scheduler');
			}
		});
	}

	private function notifyEmail(array $lead, $id) {
		if (!NpLeadNotification::emailEnabled($this->config)) {
			return false;
		}
		$letter = NpLeadForm::mail($lead, $id === null ? 'без номера' : $id, $this->siteName());
		$letter = NpLeadNotification::emailLetter($this->config, $letter);
		$sent = false;
		foreach (NpLeadNotification::emailRecipients($this->config, true) as $recipient) {
			try {
				NpLeadNotification::email($this->config, $letter, $recipient);
				$this->deliveryEvent($id, 'email', true);
				$sent = true;
			} catch (Throwable $e) {
				$this->log->write('np lead: mail failed');
				$error = $e->getMessage() === 'PHP mail did not accept the message' ? $e->getMessage() : 'Delivery failed';
				$this->deliveryEvent($id, 'email', false, $error);
			}
		}
		return $sent;
	}

	private function notifyTelegram(array $lead, $id) {
		$titles = array('callback' => 'Перезвонить', 'zamer' => 'Замер', 'calc' => 'Расчёт', 'question' => 'Вопрос');
		$text = implode("\n", array(
			'Новая заявка №' . ($id === null ? '—' : (int)$id),
			'Тип: ' . (isset($titles[$lead['type']]) ? $titles[$lead['type']] : 'Заявка'),
			'Телефон: ' . NpLeadForm::formatPhone($lead['phone']),
			'Имя: ' . ($lead['name'] !== '' ? $lead['name'] : '—'),
			'Комментарий: ' . ($lead['comment'] !== '' ? $lead['comment'] : '—'),
			'Сайт: ' . $this->siteName()
		));
		if ($lead['calc']) {
			$text .= "\nРасчёт: " . json_encode($lead['calc'], JSON_UNESCAPED_UNICODE);
		}
		$sent = false;
		foreach (NpLeadNotification::telegramRecipients($this->config, $lead['type']) as $chat) {
			try {
				NpLeadNotification::telegramLead($this->config, $text, $id, $lead['phone'], null, $chat);
				$this->deliveryEvent($id, 'telegram', true);
				$sent = true;
			} catch (Throwable $e) {
				$this->log->write('np lead: Telegram failed');
				$this->deliveryEvent($id, 'telegram', false);
			}
		}
		return $sent;
	}

	private function siteName() {
		return preg_replace('~^https?://|/$~', '', (string)$this->config->get('config_url')) ?: 'natyazhnyye-potolki.ru';
	}

	private function deliveryEvent($id, $channel, $ok, $error = null) {
		if ($id === null) {
			return;
		}
		try {
			$payload = array('channel' => $channel);
			if ($error !== null) {
				$payload['error'] = mb_strcut($error, 0, 200, 'UTF-8');
			}
			$payload = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
			$this->db->query("INSERT INTO `" . DB_PREFIX . "np_lead_event` SET lead_id = " . (int)$id . ", `type` = '" . ($ok ? 'delivered' : 'delivery_failed') . "', payload = '" . $this->db->escape($payload) . "'");
		} catch (Exception $e) {
			$this->log->write('np lead: delivery event failed: ' . $e->getMessage());
		}
	}
}
