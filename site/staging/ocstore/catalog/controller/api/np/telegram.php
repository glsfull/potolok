<?php
use Np\LeadTelegram;
use Np\NpLeadNotification;

class ControllerApiNpTelegram extends Controller {
	public function index() {
		require_once DIR_SYSTEM . 'library/np/leadtelegram.php';
		$headers = $this->request->server;
		if (($headers['REQUEST_METHOD'] ?? '') !== 'POST') {
			$this->response->addHeader('Allow: POST');
			$this->reply('405 Method Not Allowed', array('error' => 'method_not_allowed'));
			return;
		}
		$secret = $headers['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN'] ?? '';
		try {
			$settings = LeadTelegram::load($this->db, DB_PREFIX);
			if (!LeadTelegram::authenticate($settings, $this->config, $secret)) {
				$this->reply('403 Forbidden', array('error' => 'forbidden'));
				return;
			}
			$body = file_get_contents('php://input', false, null, 0, 65537);
			$this->process($settings, $body === false ? '' : $body);
		} catch (Throwable $e) {
			$this->log->write('np telegram: callback could not be processed');
			$this->reply('503 Service Unavailable', array('error' => 'unavailable'));
		}
	}

	private function process(array $settings, string $body): void {
		if (strlen($body) > 65536) {
			$this->reply('413 Payload Too Large', array('error' => 'payload_too_large'));
			return;
		}
		$update = json_decode($body, true, 16, JSON_BIGINT_AS_STRING);
		if (!is_array($update)) {
			$this->reply('400 Bad Request', array('error' => 'invalid_json'));
			return;
		}
		$result = LeadTelegram::receive($this->db, $this->config, $settings, $update, function (string $chat, string $text) {
			try {
				NpLeadNotification::telegram($this->config, $text, $chat);
			} catch (Throwable $e) {
				$this->log->write('np telegram: claim notification could not be delivered');
			}
		});
		$this->reply('200 OK', $result);
	}

	private function reply(string $status, array $data): void {
		$this->response->addHeader('HTTP/1.1 ' . $status);
		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->addHeader('X-Robots-Tag: noindex, nofollow');
		$this->response->setOutput(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR));
	}
}
