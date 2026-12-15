<?php
use Np\Contacts;

class ControllerExtensionModuleNpContacts extends Controller {
	const ROUTE = 'extension/module/np_contacts';
	const CODE = 'module_np_contacts';
	const VIEWS = array('common/header', 'common/footer', 'common/home', 'information/contact');

	public function install() {
		if (!$this->user->hasPermission('modify', 'extension/extension/module')) {
			return;
		}
		$this->uninstall();
		foreach (self::VIEWS as $view) {
			$this->model_setting_event->addEvent($this->event($view), 'catalog/view/' . $view . '/before', 'event/np_contacts/render');
		}
	}

	public function uninstall() {
		if (!$this->user->hasPermission('modify', 'extension/extension/module')) {
			return;
		}
		$this->load->model('setting/event');
		foreach (self::VIEWS as $view) {
			$this->model_setting_event->deleteEventByCode($this->event($view));
		}
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/contacts.php';
		$this->load->language(self::ROUTE);
		$data = array('heading_title' => $this->language->get('heading_title'), 'error' => '');
		$this->document->setTitle($data['heading_title']);
		$token = 'user_token=' . $this->session->data['user_token'];
		$data['action'] = $this->url->link(self::ROUTE, $token, true);
		$data['cancel'] = $this->url->link('marketplace/extension', $token . '&type=module', true);
		foreach (Contacts::DEFAULTS as $field => $default) {
			$data['values'][$field] = (string)($this->config->get(self::CODE . '_' . $field) ?? $default);
		}
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			foreach (Contacts::DEFAULTS as $field => $default) {
				$value = $this->request->post[$field] ?? null;
				$data['values'][$field] = is_string($value) ? trim($value) : '';
			}
			$data['values']['order'] = preg_replace('/\s+/', '', $data['values']['order']);
			$data['error'] = $this->user->hasPermission('modify', self::ROUTE)
				? Contacts::validate($data['values']) : 'У вашей роли нет прав редактирования.';
			if ($data['error'] === '') {
				$settings = array();
				foreach ($data['values'] as $field => $value) {
					$settings[self::CODE . '_' . $field] = $value;
				}
				$this->load->model('setting/setting');
				$this->model_setting_setting->editSetting(self::CODE, $settings);
				$this->session->data['np_contacts_saved'] = true;
				$this->response->redirect($data['action']);
				return;
			}
		}
		$data['success'] = $this->session->data['np_contacts_saved'] ?? false;
		unset($this->session->data['np_contacts_saved']);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function event($view) {
		return 'np_contacts_' . str_replace('/', '_', $view);
	}
}
