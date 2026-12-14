<?php

class ControllerEventNpRedirect extends Controller {
	public function missing(&$route) {
		if ($route !== 'error/not_found' || !in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)) {
			return;
		}
		require_once DIR_SYSTEM . 'library/np/redirectpath.php';
		$base = rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
		$uri = (string)($this->request->server['REQUEST_URI'] ?? '');
		list($path, $query) = array_pad(explode('?', $uri, 2), 2, '');
		$root = parse_url($base, PHP_URL_PATH) ?: '/';
		if (strpos($path, $root) !== 0) {
			return;
		}
		$source = \Np\RedirectPath::source('/' . substr($path, strlen($root)));
		if ($source === '') {
			return;
		}
		$hash = hash('sha256', $source);
		$prefix = DB_PREFIX;
		$entry = $this->db->query("SELECT redirect_id, target_path FROM `{$prefix}np_redirect`
			WHERE source_hash = '$hash' AND active = 1 AND http_code = 301")->row;
		$target = \Np\RedirectPath::target($entry['target_path'] ?? '');
		if ($target !== '' && \Np\RedirectPath::destinationSource($target, $base) !== $source) {
			if ($target[0] === '/') {
				parse_str($query, $parameters);
				unset($parameters['route'], $parameters['_route_']);
				$tail = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
				$target = $base . ltrim($target, '/') . ($tail !== '' ? '?' . $tail : '');
			}
			$this->db->query("UPDATE `{$prefix}np_redirect` SET hits = hits + 1, last_hit_at = CURRENT_TIMESTAMP
				WHERE redirect_id = " . (int)$entry['redirect_id']);
			$this->response->redirect($target, 301);
		}
		if ($this->request->server['REQUEST_METHOD'] === 'GET') {
			$source = $this->db->escape($source);
			$this->db->query("INSERT INTO `{$prefix}np_404_log` (path_hash, path) VALUES ('$hash', '$source')
				ON DUPLICATE KEY UPDATE hits = hits + 1, resolved = 0, updated_at = CURRENT_TIMESTAMP");
		}
	}
}
