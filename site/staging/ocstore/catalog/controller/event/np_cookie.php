<?php
use Np\Consent;

class ControllerEventNpCookie extends Controller {
	public function header(&$route, &$data) {
		require_once DIR_SYSTEM . 'library/np/consent.php';
		$choice = $this->choice();
		$data['np_cookie_analytics'] = !empty($choice['categories']['analytics']);
		if ($this->config->get('module_np_cookie_status')) {
			$this->response->addHeader('Cache-Control: private, no-store');
		}
	}

	public function footer(&$route, &$data) {
		if (!$this->config->get('module_np_cookie_status') || !$this->config->get('np_cookie_signing_key')) {
			return;
		}
		require_once DIR_SYSTEM . 'library/np/consent.php';
		$choice = $this->choice();
		if (empty($this->session->data['np_cookie_csrf'])) {
			$this->session->data['np_cookie_csrf'] = bin2hex(random_bytes(32));
		}
		$analytics = !empty($choice['categories']['analytics']);
		$marketing = !empty($choice['categories']['marketing']);
		$scripts = array();
		foreach (array('analytics' => $analytics, 'marketing' => $marketing) as $category => $allowed) {
			if ($allowed) {
				$scripts = array_merge($scripts, Consent::scripts($this->config->get('module_np_cookie_' . $category)) ?? array());
			}
		}
		$counter = (string)$this->config->get('module_np_cookie_metrika');
		$data['np_cookie'] = array(
			'selected' => $choice !== null,
			'analytics' => $analytics,
			'marketing' => $marketing,
			'metrika' => $analytics && preg_match('/^[1-9][0-9]{0,11}$/D', $counter) ? $counter : '',
			'scripts' => array_unique($scripts),
			'message' => $this->config->get('module_np_cookie_message') ?: Consent::DEFAULT_TEXT,
			'version' => Consent::version($this->config),
			'csrf' => $this->session->data['np_cookie_csrf'],
			'action' => $this->url->link('api/np/cookie', '', true)
		);
	}

	private function choice() {
		if (!$this->config->get('module_np_cookie_status')) {
			return null;
		}
		return Consent::read($this->request->cookie[Consent::COOKIE] ?? null,
			$this->config->get('np_cookie_signing_key'), Consent::version($this->config));
	}
}
