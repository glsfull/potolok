<?php

use Np\RedirectPath;

class ControllerExtensionModuleNpRedirect extends Controller {
	private const ROUTE = 'extension/module/np_redirect';

	public function index() {
		require_once DIR_SYSTEM . 'library/np/redirectpath.php';
		$this->load->language(self::ROUTE);
		$title = $this->language->get('heading_title');
		$this->document->setTitle($title);
		$token = 'user_token=' . $this->session->data['user_token'];
		$data = array(
			'heading_title' => $title,
			'action' => $this->url->link(self::ROUTE, $token, true),
			'cancel' => $this->url->link('marketplace/extension', $token . '&type=module', true),
			'csv' => '', 'error' => '', 'success' => $this->session->data['np_redirect_saved'] ?? false,
			'can_edit' => $this->user->hasPermission('modify', self::ROUTE)
		);
		unset($this->session->data['np_redirect_saved']);
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			$csv = $this->request->post['csv'] ?? '';
			$data['csv'] = is_string($csv) ? html_entity_decode($csv, ENT_QUOTES, 'UTF-8') : '';
			if (!$data['can_edit']) {
				$data['error'] = 'У вашей роли нет права менять редиректы.';
			} else {
				try {
					$this->import($this->pairs($data['csv']));
					$this->session->data['np_redirect_saved'] = true;
					$this->response->redirect($data['action']);
				} catch (InvalidArgumentException $exception) {
					$data['error'] = $exception->getMessage();
				}
			}
		}
		$prefix = DB_PREFIX;
		$data['missing'] = $this->db->query("SELECT path, hits, updated_at FROM `{$prefix}np_404_log`
			WHERE resolved = 0 ORDER BY hits DESC, updated_at DESC LIMIT 50")->rows;
		$data['redirects'] = $this->db->query("SELECT source_path, target_path, hits FROM `{$prefix}np_redirect`
			WHERE active = 1 ORDER BY updated_at DESC LIMIT 50")->rows;
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function pairs($csv) {
		if (strlen($csv) > 65536) {
			throw new InvalidArgumentException('За один импорт можно добавить до 64 КБ CSV.');
		}
		$file = fopen('php://temp', 'r+');
		fwrite($file, preg_replace('/^\xEF\xBB\xBF/', '', $csv));
		rewind($file);
		$pairs = array();
		try {
			$row = 0;
			while (($fields = fgetcsv($file, 0, ',', '"', '')) !== false) {
				$row++;
				if ($fields === array(null) || ($row === 1 && $fields === array('source', 'target'))) {
					continue;
				}
				$source = RedirectPath::source(trim($fields[0] ?? ''));
				$target = RedirectPath::target(trim($fields[1] ?? ''));
				if (count($fields) !== 2 || $source === '' || $target === '' || isset($pairs[$source])) {
					throw new InvalidArgumentException('Проверьте исходный и целевой адрес в строке ' . $row . '.');
				}
				$pairs[$source] = $target;
			}
		} finally {
			fclose($file);
		}
		if (!$pairs) {
			throw new InvalidArgumentException('Добавьте хотя бы одну строку CSV.');
		}
		return $pairs;
	}

	private function import(array $pairs) {
		$prefix = DB_PREFIX;
		$this->db->query('START TRANSACTION');
		try {
			$current = $this->db->query("SELECT source_path, target_path FROM `{$prefix}np_redirect`
				WHERE active = 1 FOR UPDATE")->rows;
			$destinations = $pairs + array_column($current, 'target_path', 'source_path');
			foreach ($destinations as $target) {
				if (isset($destinations[RedirectPath::destinationSource($target, HTTPS_CATALOG)])) {
					throw new InvalidArgumentException('Редирект ведёт на другой редирект. Укажите конечный адрес.');
				}
			}
			foreach ($pairs as $source => $target) {
				$hash = hash('sha256', $source);
				$source = $this->db->escape($source);
				$target = $this->db->escape($target);
				$this->db->query("INSERT INTO `{$prefix}np_redirect` (source_hash, source_path, target_path)
					VALUES ('$hash', '$source', '$target') ON DUPLICATE KEY UPDATE target_path = VALUES(target_path),
					http_code = 301, active = 1, is_auto = 0");
				$this->db->query("UPDATE `{$prefix}np_404_log` SET resolved = 1 WHERE path_hash = '$hash'");
			}
			$this->db->query('COMMIT');
		} catch (Throwable $exception) {
			$this->db->query('ROLLBACK');
			throw $exception;
		}
	}
}
