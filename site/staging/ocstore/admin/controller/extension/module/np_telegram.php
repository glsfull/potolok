<?php
// Настройки каналов доставки заявок. Секрет Telegram никогда не выводится в HTML.
class ControllerExtensionModuleNpTelegram extends Controller {
	public function install() {
		$this->load->model('user/user_group');
		$this->model_user_user_group->addPermission($this->user->getGroupId(), 'access', 'extension/module/np_telegram');
		$this->model_user_user_group->addPermission($this->user->getGroupId(), 'modify', 'extension/module/np_telegram');
	}
	public function index() {
		$this->load->language('extension/module/np_telegram');
		$this->document->setTitle($this->language->get('heading_title'));
		$this->load->model('setting/setting');
		$this->error = array();
		if ($this->request->server['REQUEST_METHOD'] === 'POST' && $this->validate()) {
			$token = trim((string)$this->request->post['np_lead_telegram_bot_token']);
			if ($token === '') $token = (string)$this->config->get('np_lead_telegram_bot_token');
			$this->model_setting_setting->editSetting('np_lead_telegram', array(
				'np_lead_telegram_status' => isset($this->request->post['np_lead_telegram_status']) ? 1 : 0,
				'np_lead_telegram_bot_token' => $token,
				'np_lead_telegram_chat_id' => trim((string)$this->request->post['np_lead_telegram_chat_id'])
			));
			$this->model_setting_setting->editSetting('np_lead_email', array(
				'np_lead_email_to' => trim((string)$this->request->post['np_lead_email_to']),
				'np_lead_email_from' => 'no-reply@natyazhnyye-potolki.ru'
			));
			$this->session->data['success'] = $this->language->get('text_success');
			$this->response->redirect($this->url->link('extension/module/np_telegram', 'user_token=' . $this->session->data['user_token'], true));
			return;
		}
		$data['heading_title'] = $this->language->get('heading_title');
		foreach (array('text_edit','entry_email_to','entry_telegram_status','entry_bot_token','entry_chat_id','help_bot_token','help_chat_id','button_save','button_cancel') as $key) $data[$key] = $this->language->get($key);
		$data['error_warning'] = isset($this->error['warning']) ? $this->error['warning'] : '';
		$data['success'] = isset($this->session->data['success']) ? $this->session->data['success'] : '';
		unset($this->session->data['success']);
		$data['np_lead_email_to'] = $this->config->get('np_lead_email_to') ? $this->config->get('np_lead_email_to') : 'Glsfull@ya.ru';
		$data['np_lead_telegram_status'] = $this->config->get('np_lead_telegram_status');
		$data['np_lead_telegram_chat_id'] = $this->config->get('np_lead_telegram_chat_id');
		$data['user_token'] = $this->session->data['user_token'];
		$data['action'] = $this->url->link('extension/module/np_telegram', 'user_token=' . $data['user_token'], true);
		$data['cancel'] = $this->url->link('marketplace/extension', 'user_token=' . $data['user_token'] . '&type=module', true);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view('extension/module/np_telegram', $data));
	}
	private function validate() {
		if (!$this->user->hasPermission('modify', 'extension/module/np_telegram')) $this->error['warning'] = $this->language->get('error_permission');
		$email = trim((string)$this->request->post['np_lead_email_to']);
		if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) $this->error['warning'] = $this->language->get('error_email');
		$chatId = trim((string)$this->request->post['np_lead_telegram_chat_id']);
		$token = trim((string)$this->request->post['np_lead_telegram_bot_token']);
		if (isset($this->request->post['np_lead_telegram_status']) && ($chatId === '' || ($token === '' && !$this->config->get('np_lead_telegram_bot_token')))) $this->error['warning'] = $this->language->get('error_telegram');
		return !$this->error;
	}
}
