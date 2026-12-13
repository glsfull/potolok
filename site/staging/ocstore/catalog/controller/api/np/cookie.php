<?php
use Np\Consent;

class ControllerApiNpCookie extends Controller {
	public function index() {
		require_once DIR_SYSTEM . 'library/np/consent.php';
		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->addHeader('Cache-Control: no-store');
		$key = $this->config->get('np_cookie_signing_key');
		if (!$this->config->get('module_np_cookie_status') || !$key) {
			return $this->respond('404 Not Found');
		}
		if (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST') {
			$this->response->addHeader('Allow: POST');
			return $this->respond('405 Method Not Allowed');
		}
		$post = $this->request->post;
		$token = $post['token'] ?? null;
		if (empty($this->session->data['np_cookie_csrf']) || !is_string($token)
				|| !hash_equals($this->session->data['np_cookie_csrf'], $token)) {
			return $this->respond('403 Forbidden');
		}
		$version = Consent::version($this->config);
		if (($post['version'] ?? '') !== $version) {
			return $this->respond('409 Conflict');
		}
		$action = $post['choice'] ?? '';
		if (!in_array($action, array('accept_all', 'necessary', 'custom'), true)) {
			return $this->respond('422 Unprocessable Entity');
		}
		$categories = Consent::categories(
			$action === 'accept_all' || ($action === 'custom' && ($post['analytics'] ?? '') === '1'),
			$action === 'accept_all' || ($action === 'custom' && ($post['marketing'] ?? '') === '1')
		);
		$last = Consent::read($this->request->cookie[Consent::COOKIE] ?? null, $key);
		if ($last && $last['version'] === $version && $last['categories'] === $categories) {
			return $this->respond('200 OK', true);
		}
		$choice = Consent::create($version, $categories, $last['id'] ?? null);
		if ($last && (($last['categories']['analytics'] && !$categories['analytics'])
				|| ($last['categories']['marketing'] && !$categories['marketing']))) {
			$action = 'revoke';
		}
		$idHash = hash('sha256', $choice['id']);
		$version = $this->db->escape($version);
		$categoryJson = $this->db->escape(json_encode($categories, JSON_THROW_ON_ERROR));
		try {
			$this->db->query("INSERT INTO `" . DB_PREFIX . "np_consent_log` SET consent_hash = '$idHash',
				policy_version = '$version', categories = '$categoryJson', action = '$action'");
		} catch (Throwable $e) {
			$this->log->write('np cookie: consent log unavailable');
			return $this->respond('503 Service Unavailable');
		}
		$base = $this->config->get('config_url');
		$path = parse_url($base, PHP_URL_PATH) ?: '/';
		$secure = !empty($this->request->server['HTTPS']) && $this->request->server['HTTPS'] !== 'off';
		setcookie(Consent::COOKIE, Consent::encode($choice, $key), array(
			'expires' => time() + Consent::duration($categories), 'path' => $path,
			'secure' => $secure || parse_url($base, PHP_URL_SCHEME) === 'https',
			'httponly' => true, 'samesite' => 'Lax'
		));
		return $this->respond('200 OK', true);
	}

	private function respond($status, $ok = false) {
		$this->response->addHeader(($this->request->server['SERVER_PROTOCOL'] ?? 'HTTP/1.1') . ' ' . $status);
		$this->response->setOutput(json_encode(array('ok' => $ok)));
	}
}
