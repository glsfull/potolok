<?php
use Np\Calculator;

class ControllerApiNpCalculator extends Controller {
	public function index() {
		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->addHeader('Cache-Control: no-store');
		$this->response->addHeader('X-Robots-Tag: noindex');
		if (!$this->config->get('np_lead_queue_status')) {
			return $this->reply(array(), '404 Not Found');
		}

		$method = $this->request->server['REQUEST_METHOD'] ?? '';
		if ($method !== 'GET' && $method !== 'POST') {
			$this->response->addHeader('Allow: GET, POST');
			return $this->reply(array(), '405 Method Not Allowed');
		}

		require_once DIR_SYSTEM . 'library/np/calculator.php';
		try {
			$pricing = Calculator::pricing($this->db, DB_PREFIX);
			if ($method === 'GET') {
				$result = array('pricing' => $pricing);
				if (($this->request->get['view'] ?? '') === 'scene') {
					$result['hotspots'] = $this->db->query("SELECT code, title, text, pos_left, pos_top, price_code
						FROM `" . DB_PREFIX . "np_ceiling3d_hotspot` WHERE scene = 'main' AND active = 1")->rows;
				}
				return $this->reply($result);
			}
			$raw = file_get_contents('php://input', false, null, 0, 16385);
			if (strlen($raw) > 16384) {
				return $this->reply(array(), '413 Payload Too Large');
			}
			$input = json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
			if (!is_array($input)) {
				throw new DomainException('Ожидаются параметры расчёта.');
			}
			unset($input['promoPercent']); // Акции назначаются сервером.
			return $this->reply(array('estimate' => Calculator::calculate($input, $pricing)));
		} catch (DomainException | JsonException $e) {
			return $this->reply(array('message' => 'Проверьте параметры расчёта.'), '422 Unprocessable Entity');
		} catch (Throwable $e) {
			$this->log->write('np calculator: prices unavailable');
			return $this->reply(array('message' => 'Прайс временно недоступен.'), '503 Service Unavailable');
		}
	}

	private function reply(array $result, $status = null) {
		if ($status !== null) {
			$this->response->addHeader(($this->request->server['SERVER_PROTOCOL'] ?? 'HTTP/1.1') . ' ' . $status);
		}
		$this->response->setOutput(json_encode($result, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE));
	}
}
