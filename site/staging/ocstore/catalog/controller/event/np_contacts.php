<?php
use Np\Contacts;

class ControllerEventNpContacts extends Controller {
	public function render(&$route, &$data) {
		require_once DIR_SYSTEM . 'library/np/contacts.php';
		$settings = array();
		foreach (Contacts::DEFAULTS as $field => $default) {
			$settings[$field] = (string)($this->config->get('module_np_contacts_' . $field) ?? $default);
		}
		$base = $this->config->get('config_ssl') ?: $this->config->get('config_url');
		$path = explode('?', (string)($this->request->server['REQUEST_URI'] ?? '/'), 2)[0];
		$origin = preg_replace('#^(https?://[^/]+).*$#D', '$1', $base);
		$data['np_contacts'] = Contacts::links($settings, $origin . '/' . ltrim($path, '/'));
		$data['np_contacts_home'] = ($this->request->get['route'] ?? 'common/home') === 'common/home';
		$data['np_contacts_calc'] = $data['np_contacts_home'] ? '#calc' : rtrim($base, '/') . '/#calc';
	}
}
