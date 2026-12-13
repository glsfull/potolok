<?php
use Np\Consent;

class ControllerExtensionModuleNpCookie extends Controller {
	const ROUTE = 'extension/module/np_cookie';
	const CODE = 'module_np_cookie';
	const FIELDS = array('status', 'version', 'message', 'metrika', 'analytics', 'marketing');

	public function install() {
		if (!$this->user->hasPermission('modify', 'extension/extension/module')) {
			return;
		}
		$this->load->model('setting/setting');
		if (!$this->config->get('np_cookie_signing_key')) {
			$this->model_setting_setting->editSetting('np_cookie', array('np_cookie_signing_key' => bin2hex(random_bytes(32))));
		}
		$this->uninstall();
		$this->model_setting_event->addEvent('np_cookie_header', 'catalog/view/common/header/before', 'event/np_cookie/header');
		$this->model_setting_event->addEvent('np_cookie_footer', 'catalog/view/common/footer/before', 'event/np_cookie/footer');
	}

	public function uninstall() {
		if (!$this->user->hasPermission('modify', 'extension/extension/module')) {
			return;
		}
		$this->load->model('setting/event');
		$this->model_setting_event->deleteEventByCode('np_cookie_header');
		$this->model_setting_event->deleteEventByCode('np_cookie_footer');
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/consent.php';
		$this->load->language(self::ROUTE);
		$data = array('heading_title' => $this->language->get('heading_title'), 'error' => '');
		$this->document->setTitle($data['heading_title']);
		$token = 'user_token=' . $this->session->data['user_token'];
		$data['action'] = $this->url->link(self::ROUTE, $token, true);
		$data['cancel'] = $this->url->link('marketplace/extension', $token . '&type=module', true);
		foreach (self::FIELDS as $field) {
			$data[$field] = $this->config->get(self::CODE . '_' . $field) ?? '';
		}
		$data['version'] = $data['version'] ?: Consent::DEFAULT_VERSION;
		$data['message'] = $data['message'] ?: Consent::DEFAULT_TEXT;
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			foreach (self::FIELDS as $field) {
				$value = $this->request->post[$field] ?? '';
				$data[$field] = is_string($value) ? trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8')) : '';
			}
			$data['error'] = $this->validate($data);
			if ($data['error'] === '') {
				$settings = array();
				foreach (self::FIELDS as $field) {
					$settings[self::CODE . '_' . $field] = $data[$field];
				}
				$this->load->model('setting/setting');
				$this->model_setting_setting->editSetting(self::CODE, $settings);
				$this->session->data['np_cookie_saved'] = true;
				$this->response->redirect($data['action']);
				return;
			}
		}
		$data['success'] = $this->session->data['np_cookie_saved'] ?? false;
		unset($this->session->data['np_cookie_saved']);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function validate(array $data) {
		if (!$this->user->hasPermission('modify', self::ROUTE)) {
			return 'У вашей роли нет права менять настройки cookie.';
		}
		if (!in_array($data['status'], array('0', '1'), true) || !preg_match('/^[A-Za-z0-9._-]{1,32}$/D', $data['version'])
				|| $data['message'] === '' || mb_strlen($data['message'], 'UTF-8') > 300
				|| ($data['metrika'] !== '' && !preg_match('/^[1-9][0-9]{0,11}$/D', $data['metrika']))) {
			return 'Проверьте версию политики, текст баннера и числовой номер счётчика.';
		}
		if (Consent::scripts($data['analytics']) === null || Consent::scripts($data['marketing']) === null) {
			return 'В каждой категории можно указать до 12 HTTPS-адресов, по одному в строке.';
		}
		return '';
	}
}
