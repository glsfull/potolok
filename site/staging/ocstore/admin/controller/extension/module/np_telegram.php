<?php
// Настройки каналов доставки заявок. Секрет Telegram никогда не выводится в HTML.
use Np\CrmSchedule;
use Np\LeadTelegram;
use Np\NpLeadNotification;

class ControllerExtensionModuleNpTelegram extends Controller {
	const ROUTE = 'extension/module/np_telegram';

	public function install() {
		$this->load->model('user/user_group');
		$this->model_user_user_group->addPermission($this->user->getGroupId(), 'access', self::ROUTE);
		$this->model_user_user_group->addPermission($this->user->getGroupId(), 'modify', self::ROUTE);
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/leadnotification.php';
		require_once DIR_SYSTEM . 'library/np/leadform.php';
		require_once DIR_SYSTEM . 'library/np/crmschedule.php';
		require_once DIR_SYSTEM . 'library/np/leadtelegram.php';
		$this->load->language(self::ROUTE);
		$this->document->setTitle($this->language->get('heading_title'));
		$userToken = $this->session->data['user_token'];
		$action = $this->url->link(self::ROUTE, 'user_token=' . $userToken, true);
		$error = '';
		$canManageBot = $this->user->hasPermission('modify', self::ROUTE)
			&& $this->user->hasPermission('modify', 'user/user_permission');
		if ($this->request->server['REQUEST_METHOD'] === 'POST') {
			$channel = $this->posted('test_channel');
			$section = $this->posted('settings_section');
			if (!$this->user->hasPermission('modify', self::ROUTE)) {
				$error = 'error_permission';
			} elseif ($section === 'hours') {
				$error = $this->saveHours();
			} elseif ($section === 'telegram_inbound') {
				$error = $canManageBot ? $this->saveTelegramBot() : 'error_permission';
			} elseif ($channel === '') {
				$error = $this->saveSettings();
			} elseif ($channel === 'email' || $channel === 'telegram') {
				$error = $this->testNotification($channel);
			} else {
				$error = 'error_test_channel';
			}
			if ($error === '') {
				$this->session->data['success'] = $this->language->get($channel === '' ? 'text_success' : 'text_test_' . $channel);
				$this->response->redirect($action);
				return;
			}
			$this->response->addHeader($error === 'error_permission' ? 'HTTP/1.1 403 Forbidden' : 'HTTP/1.1 422 Unprocessable Entity');
		}
		$this->response->addHeader('Cache-Control: no-store');
		$data['heading_title'] = $this->language->get('heading_title');
		foreach (array('text_edit', 'entry_email_to', 'entry_email_from', 'entry_telegram_status', 'entry_telegram_pd_confirmed', 'entry_bot_token', 'entry_chat_id', 'help_bot_token', 'help_chat_id', 'help_test', 'button_test_email', 'button_test_telegram', 'button_save', 'button_cancel') as $key) {
			$data[$key] = $this->language->get($key);
		}
		$data['error_warning'] = $error === '' ? '' : $this->language->get($error);
		$data['success'] = $this->session->data['success'] ?? '';
		unset($this->session->data['success']);
		$data['np_lead_email_to'] = implode("\n", NpLeadNotification::emailRecipients($this->config));
		$data['np_lead_email_from'] = NpLeadNotification::emailFrom($this->config);
		$data['np_lead_email_status'] = NpLeadNotification::emailEnabled($this->config);
		$data['np_lead_email_subject'] = (string)$this->config->get('np_lead_email_subject') ?: '{{subject}}';
		$data['np_lead_email_template'] = (string)$this->config->get('np_lead_email_template') ?: '{{message}}';
		$data['np_lead_telegram_status'] = $this->config->get('np_lead_telegram_status');
		$data['np_lead_telegram_pd_confirmed'] = (int)$this->config->get('np_lead_telegram_pd_confirmed') === 1;
		$chatLines = array();
		foreach (NpLeadNotification::telegramChats($this->config) as $chat => $types) {
			$chatLines[] = $chat . ($types ? ' | ' . implode(', ', $types) : '');
		}
		$data['np_lead_telegram_chat_id'] = implode("\n", $chatLines);
		$data['manage_telegram_bot'] = $canManageBot;
		if ($canManageBot) {
			$settings = LeadTelegram::load($this->db, DB_PREFIX);
			$data['telegram_bot_active'] = LeadTelegram::enabled($settings, $this->config);
			$data['telegram_staff'] = LeadTelegram::staff($this->db, $this->config);
			$data['telegram_bindings'] = $settings['staff'];
		}
		$data['lead_types'] = implode(', ', array_unique(NpLeadForm::FORMS));
		$data['work_hours'] = CrmSchedule::hours($this->config);
		$data['weekdays'] = array('Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье');
		$data['user_token'] = $userToken;
		$data['action'] = $action;
		$data['cancel'] = $this->url->link('extension/module/np_crm', 'user_token=' . $userToken . '&section=leads', true);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function posted($key) {
		$value = $this->request->post[$key] ?? '';
		return is_string($value) ? trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8')) : '';
	}

	private function saveHours(): string {
		try {
			$hours = CrmSchedule::validateHours($this->request->post['hours'] ?? null);
		} catch (InvalidArgumentException $e) {
			return $e->getMessage();
		}
		$this->load->model('setting/setting');
		$this->model_setting_setting->editSetting('np_lead_hours', array('np_lead_hours_week' => $hours));
		return '';
	}

	private function saveTelegramBot(): string {
		$operation = $this->posted('telegram_operation');
		if (!in_array($operation, array('save', 'register', 'disable'), true)) {
			return 'error_telegram_webhook';
		}
		$settings = LeadTelegram::load($this->db, DB_PREFIX);
		try {
			$settings['staff'] = LeadTelegram::bindings($this->request->post['telegram_staff'] ?? array(),
				LeadTelegram::staff($this->db, $this->config));
		} catch (InvalidArgumentException $e) {
			return $e->getMessage();
		}
		$admin = rtrim(HTTPS_SERVER ?: HTTP_SERVER, '/') . '/';
		$store = rtrim(HTTPS_CATALOG ?: HTTP_CATALOG, '/') . '/';
		if (strpos($admin, 'https://') !== 0 || strlen($admin) > 255 || strpos($store, 'https://') !== 0) {
			return 'error_telegram_url';
		}
		$settings['admin_url'] = $admin;
		if ($operation === 'register') {
			$token = (string)$this->config->get('np_lead_telegram_bot_token');
			if (!NpLeadNotification::telegramConfigValid($token, '1')) {
				return 'error_telegram_token_required';
			}
			$secret = bin2hex(random_bytes(32));
			try {
				NpLeadNotification::setTelegramWebhook($this->config, $store . 'index.php?route=api/np/telegram', $secret);
			} catch (Throwable $e) {
				return 'error_telegram_webhook';
			}
			$settings['secret_hash'] = hash('sha256', $secret);
			$settings['bot_hash'] = hash('sha256', $token);
		}
		if ($operation === 'disable') {
			if (LeadTelegram::enabled($settings, $this->config)) {
				try {
					NpLeadNotification::deleteTelegramWebhook($this->config);
				} catch (Throwable $e) {
					return 'error_telegram_webhook_remove';
				}
			}
			$settings['secret_hash'] = null;
			$settings['bot_hash'] = null;
		}
		LeadTelegram::save($this->db, DB_PREFIX, $settings, (int)$this->user->getId());
		return '';
	}

	private function saveSettings() {
		$email = $this->posted('np_lead_email_to');
		$chatLines = $this->posted('np_lead_telegram_chat_id');
		if (strlen($email) > 2500) {
			return 'error_email';
		}
		if (strlen($chatLines) > 2400) {
			return 'error_chat_list';
		}
		try {
			$emails = NpLeadNotification::parseEmailRecipients($email);
			$chats = NpLeadNotification::parseTelegramChats($chatLines, array_unique(NpLeadForm::FORMS));
		} catch (InvalidArgumentException $e) {
			return $e->getMessage();
		}
		$emailEnabled = !isset($this->request->post['np_lead_email_status']) || $this->posted('np_lead_email_status') === '1';
		if ($emailEnabled && !$emails) {
			return 'error_email';
		}
		$subject = $this->posted('np_lead_email_subject');
		$template = $this->posted('np_lead_email_template');
		if (mb_strlen($subject, 'UTF-8') > 200 || preg_match('/[\x00-\x1f\x7f]|\{\{message\}\}/', $subject)
			|| mb_strlen($template, 'UTF-8') > 4000 || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $template)) {
			return 'error_email_template';
		}
		$token = $this->posted('np_lead_telegram_bot_token') ?: (string)$this->config->get('np_lead_telegram_bot_token');
		$chatId = (string)(array_key_first($chats) ?? '');
		$enabled = $this->posted('np_lead_telegram_status') === '1';
		if (($enabled && !$chatId) || ($token !== '' && !NpLeadNotification::telegramConfigValid($token, $chatId ?: '1')) || ($enabled && !$token)) {
			return 'error_telegram';
		}
		$this->load->model('setting/setting');
		$this->model_setting_setting->editSetting('np_lead_telegram', array(
			'np_lead_telegram_status' => (int)$enabled,
			'np_lead_telegram_pd_confirmed' => (int)($this->posted('np_lead_telegram_pd_confirmed') === '1'),
			'np_lead_telegram_bot_token' => $token,
			'np_lead_telegram_chat_id' => $chatId,
			'np_lead_telegram_chats' => $chats
		));
		$this->model_setting_setting->editSetting('np_lead_email', array(
			'np_lead_email_to' => $emails[0] ?? '',
			'np_lead_email_from' => NpLeadNotification::emailFrom($this->config),
			'np_lead_email_status' => (int)$emailEnabled,
			'np_lead_email_recipients' => $emails,
			'np_lead_email_subject' => $subject,
			'np_lead_email_template' => $template
		));
		return '';
	}

	private function testNotification($channel) {
		$subject = $this->language->get('text_test_subject');
		$text = $this->language->get('text_test_message');
		$enabled = $channel === 'email' ? NpLeadNotification::emailEnabled($this->config) : (int)$this->config->get('np_lead_telegram_status');
		$targets = $channel === 'email' ? NpLeadNotification::emailRecipients($this->config) : NpLeadNotification::telegramRecipients($this->config);
		if (!$enabled || !$targets) {
			return 'error_' . $channel . '_disabled';
		}
		$letter = NpLeadNotification::emailLetter($this->config, array('subject' => $subject, 'text' => $text));
		$failed = false;
		foreach ($targets as $target) {
			try {
				if ($channel === 'email') {
					NpLeadNotification::email($this->config, $letter, $target);
				} else {
					NpLeadNotification::telegram($this->config, $subject . "\n" . $text, $target);
				}
			} catch (Throwable $e) {
				$failed = true;
			}
		}
		if ($failed) {
			$this->log->write('np lead: test ' . $channel . ' failed');
			return 'error_test_' . $channel;
		}
		return '';
	}
}
