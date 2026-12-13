<?php
// Настройки каналов доставки заявок. Секрет Telegram никогда не выводится в HTML.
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
		$this->load->language(self::ROUTE);
		$this->document->setTitle($this->language->get('heading_title'));
		$userToken = $this->session->data['user_token'];
		$action = $this->url->link(self::ROUTE, 'user_token=' . $userToken, true);
		$error = '';
		if ($this->request->server['REQUEST_METHOD'] === 'POST') {
			$channel = $this->posted('test_channel');
			if (!$this->user->hasPermission('modify', self::ROUTE)) {
				$error = 'error_permission';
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
		}
		$data['heading_title'] = $this->language->get('heading_title');
		foreach (array('text_edit', 'entry_email_to', 'entry_email_from', 'entry_telegram_status', 'entry_telegram_pd_confirmed', 'entry_bot_token', 'entry_chat_id', 'help_bot_token', 'help_chat_id', 'help_test', 'button_test_email', 'button_test_telegram', 'button_save', 'button_cancel') as $key) {
			$data[$key] = $this->language->get($key);
		}
		$data['error_warning'] = $error === '' ? '' : $this->language->get($error);
		$data['success'] = $this->session->data['success'] ?? '';
		unset($this->session->data['success']);
		$data['np_lead_email_to'] = NpLeadNotification::emailTo($this->config);
		$data['np_lead_email_from'] = NpLeadNotification::emailFrom($this->config);
		$data['np_lead_telegram_status'] = $this->config->get('np_lead_telegram_status');
		$data['np_lead_telegram_pd_confirmed'] = (int)$this->config->get('np_lead_telegram_pd_confirmed') === 1;
		$data['np_lead_telegram_chat_id'] = $this->config->get('np_lead_telegram_chat_id');
		$data['user_token'] = $userToken;
		$data['action'] = $action;
		$data['cancel'] = $this->url->link('marketplace/extension', 'user_token=' . $userToken . '&type=module', true);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function posted($key) {
		$value = $this->request->post[$key] ?? '';
		return is_string($value) ? trim($value) : '';
	}

	private function saveSettings() {
		$email = $this->posted('np_lead_email_to');
		if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
			return 'error_email';
		}
		$token = $this->posted('np_lead_telegram_bot_token') ?: (string)$this->config->get('np_lead_telegram_bot_token');
		$chatId = $this->posted('np_lead_telegram_chat_id');
		$enabled = $this->posted('np_lead_telegram_status') === '1';
		if ($enabled && !NpLeadNotification::telegramConfigValid($token, $chatId)) {
			return 'error_telegram';
		}
		$this->load->model('setting/setting');
		$this->model_setting_setting->editSetting('np_lead_telegram', array(
			'np_lead_telegram_status' => (int)$enabled,
			'np_lead_telegram_pd_confirmed' => (int)($this->posted('np_lead_telegram_pd_confirmed') === '1'),
			'np_lead_telegram_bot_token' => $token,
			'np_lead_telegram_chat_id' => $chatId
		));
		$this->model_setting_setting->editSetting('np_lead_email', array(
			'np_lead_email_to' => $email,
			'np_lead_email_from' => NpLeadNotification::emailFrom($this->config)
		));
		return '';
	}

	private function testNotification($channel) {
		$subject = $this->language->get('text_test_subject');
		$text = $this->language->get('text_test_message');
		try {
			if ($channel === 'email') {
				NpLeadNotification::email($this->config, array('subject' => $subject, 'text' => $text));
			} elseif ((int)$this->config->get('np_lead_telegram_status')) {
				NpLeadNotification::telegram($this->config, $subject . "\n" . $text);
			} else {
				return 'error_telegram_disabled';
			}
		} catch (Throwable $e) {
			$this->log->write('np lead: test ' . $channel . ' failed: ' . $e->getMessage());
			return 'error_test_' . $channel;
		}
		return '';
	}
}
