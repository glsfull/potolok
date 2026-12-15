<?php
use Np\CrmApi;

class ControllerApiNpCrm extends Controller {
	public function deals() {
		$this->read('deals', false);
	}

	public function deal() {
		$this->read('deals', true);
	}

	public function visits() {
		$this->read('visits', false);
	}

	public function visit() {
		$this->read('visits', true);
	}

	private function read(string $resource, bool $one): void {
		require_once DIR_SYSTEM . 'library/np/crmapi.php';
		$headers = $this->request->server;
		$authorization = $headers['HTTP_AUTHORIZATION'] ?? $headers['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
		$token = strncasecmp($authorization, 'Bearer ', 7) === 0 ? substr($authorization, 7) : ($headers['HTTP_X_NP_CRM_TOKEN'] ?? '');
		try {
			$identity = CrmApi::authenticate($this->db, (array)$this->config->get('module_np_crm_groups'), $token);
			if (!$identity) {
				$this->response->addHeader('WWW-Authenticate: Bearer');
				$this->reply('401 Unauthorized', array('error' => 'unauthorized'));
				return;
			}
			if (($headers['REQUEST_METHOD'] ?? '') !== 'GET') {
				$this->response->addHeader('Allow: GET');
				$this->reply('405 Method Not Allowed', array('error' => 'method_not_allowed'));
				return;
			}
			if (($resource === 'deals' && $identity['role'] === 'field')
					|| ($resource === 'visits' && $identity['role'] === 'accountant')) {
				$this->reply('403 Forbidden', array('error' => 'forbidden'));
				return;
			}
			$key = $one ? ($resource === 'deals' ? 'deal_id' : 'task_id') : 'after';
			$value = $this->request->get[$key] ?? ($one ? '' : '0');
			$id = filter_var($value, FILTER_VALIDATE_INT, array('options' => array('min_range' => $one ? 1 : 0, 'max_range' => 4294967295)));
			if ($id === false) {
				$this->reply('400 Bad Request', array('error' => 'invalid_' . $key));
				return;
			}
			$rows = CrmApi::$resource($this->db, $identity, $one ? $id : 0, $one ? 0 : $id);
			if ($one) {
				$this->reply($rows ? '200 OK' : '404 Not Found', $rows[0] ?? array('error' => 'not_found'));
				return;
			}
			$next = null;
			if (count($rows) > 50) {
				array_pop($rows);
				$next = (int)$rows[49][$resource === 'deals' ? 'deal_id' : 'task_id'];
			}
			$this->reply('200 OK', array('items' => $rows, 'next_after' => $next));
		} catch (Throwable $e) {
			$this->log->write('np crm api: request could not be processed');
			$this->reply('503 Service Unavailable', array('error' => 'unavailable'));
		}
	}

	private function reply(string $status, array $data): void {
		$this->response->addHeader('HTTP/1.1 ' . $status);
		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->addHeader('X-Robots-Tag: noindex, nofollow');
		$this->response->setOutput(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR));
	}
}
