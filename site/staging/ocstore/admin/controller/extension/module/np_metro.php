<?php
use Np\MetroStation;

class ControllerExtensionModuleNpMetro extends Controller {
	const ROUTE = 'extension/module/np_metro';

	public function install() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->uninstall();
			$this->model_setting_event->addEvent('np_metro_menu', 'admin/view/common/column_left/before', 'event/np_metro/menu');
		}
	}

	public function uninstall() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->load->model('setting/event');
			$this->model_setting_event->deleteEventByCode('np_metro_menu');
		}
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/metrostation.php';
		$this->load->language(self::ROUTE);
		$token = 'user_token=' . $this->session->data['user_token'];
		$id = (int)($this->request->get['station_id'] ?? 0);
		$heading = $this->language->get('heading_title');
		$this->document->setTitle($heading);
		$data = array(
			'heading_title' => $heading,
			'action' => $this->url->link(self::ROUTE, $token, true),
			'cancel' => $this->url->link('marketplace/extension', $token . '&type=module', true),
			'user_token' => $this->session->data['user_token'],
			'can_edit' => $this->user->hasPermission('modify', self::ROUTE),
			'error' => '', 'notice' => $this->session->data['np_metro_notice'] ?? '',
			'id' => $id, 'values' => array()
		);
		unset($this->session->data['np_metro_notice']);
		$prefix = DB_PREFIX;
		$data['stations'] = $this->db->query("SELECT station_id, name, line_no, active FROM `{$prefix}np_metro_station`
			ORDER BY name, `system`, line_no, station_id")->rows;
		$data['station'] = $id > 0 ? $this->db->query("SELECT * FROM `{$prefix}np_metro_station` WHERE station_id = $id")->row : array();
		$currentRegion = (int)($data['station']['region_id'] ?? 0);
		$data['regions'] = $this->db->query("SELECT region_id, name FROM `{$prefix}np_region`
			WHERE status = 1 OR region_id = $currentRegion ORDER BY name, region_id")->rows;
		$data['columns'] = MetroStation::CSV_COLUMNS;
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			try {
				if (!$data['can_edit']) {
					throw new InvalidArgumentException('У вашей роли нет прав редактирования.');
				}
				$operation = $this->request->post['operation'] ?? '';
				foreach (MetroStation::CSV_COLUMNS as $field) {
					$data['values'][$field] = $this->field($field);
				}
				if ($operation === 'service' && $data['station']) {
					$id = (int)$data['station']['station_id'];
					$this->updateService($id, array_column($data['regions'], 'region_id'));
					$this->session->data['np_metro_notice'] = 'Настройки выезда сохранены.';
				} elseif ($operation === 'add' && $id === 0) {
					$id = $this->add(MetroStation::validate($data['values']));
					$this->session->data['np_metro_notice'] = 'Станция добавлена.';
				} elseif ($operation === 'import' && $id === 0) {
					$count = $this->import($this->request->files['stations_csv'] ?? array());
					$this->session->data['np_metro_notice'] = 'Строк обработано: ' . $count . '.';
				} else {
					throw new InvalidArgumentException('Выберите станцию или действие.');
				}
				$this->response->redirect($this->url->link(self::ROUTE, $token . '&station_id=' . $id, true));
				return;
			} catch (InvalidArgumentException $exception) {
				$data['error'] = $exception->getMessage();
			}
		}
		$data['edit_action'] = $this->url->link(self::ROUTE, $token . '&station_id=' . $id, true);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function field(string $name): string {
		$value = $this->request->post[$name] ?? '';
		return is_string($value) ? trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8')) : '';
	}

	private function updateService(int $id, array $regions): void {
		$days = $this->field('visit_days');
		$minutes = $this->field('travel_min');
		$region = $this->field('region_id');
		if (!preg_match('/\A[^\p{C}]{0,32}\z/u', $days)) {
			throw new InvalidArgumentException('Укажите дни выезда, до 32 символов.');
		}
		if ($minutes !== '' && (!ctype_digit($minutes) || (int)$minutes > 65535)) {
			throw new InvalidArgumentException('Укажите время выезда целым числом минут.');
		}
		if ($region !== '' && (!ctype_digit($region) || !in_array((int)$region, array_map('intval', $regions), true))) {
			throw new InvalidArgumentException('Выберите район из списка.');
		}
		$days = $days === '' ? 'NULL' : "'" . $this->db->escape($days) . "'";
		$minutes = $minutes === '' ? 'NULL' : (int)$minutes;
		$region = $region === '' ? 'NULL' : (int)$region;
		$active = (int)($this->field('active') === '1');
		$this->db->query("UPDATE `" . DB_PREFIX . "np_metro_station` SET visit_days = $days, travel_min = $minutes,
			region_id = $region, active = $active WHERE station_id = $id");
	}

	private function add(array $row): int {
		$prefix = DB_PREFIX;
		$values = $this->insertValues($row);
		$this->db->query("INSERT INTO `{$prefix}np_metro_station`
			(`system`, line_no, line_name, line_color, name, sort, lat, lng, travel_min) VALUES $values
			ON DUPLICATE KEY UPDATE station_id = station_id");
		if ($this->db->countAffected() !== 1) {
			throw new InvalidArgumentException('Такая станция уже есть на этой линии.');
		}
		return (int)$this->db->getLastId();
	}

	private function import(array $upload): int {
		$source = $upload['tmp_name'] ?? '';
		if (!in_array($upload['error'] ?? null, array(UPLOAD_ERR_OK, (string)UPLOAD_ERR_OK), true)
				|| !is_string($source) || !is_uploaded_file($source)) {
			throw new InvalidArgumentException('Выберите CSV-файл со станциями.');
		}
		$csv = file_get_contents($source, false, null, 0, 262145);
		$rows = MetroStation::parseCsv($csv === false ? '' : $csv);
		$prefix = DB_PREFIX;
		$this->db->query('START TRANSACTION');
		try {
			foreach (array_chunk($rows, 100) as $chunk) {
				$values = implode(', ', array_map(array($this, 'insertValues'), $chunk));
				$this->db->query("INSERT INTO `{$prefix}np_metro_station`
					(`system`, line_no, line_name, line_color, name, sort, lat, lng, travel_min) VALUES $values
					ON DUPLICATE KEY UPDATE line_name = VALUES(line_name), line_color = VALUES(line_color),
					sort = VALUES(sort), lat = VALUES(lat), lng = VALUES(lng), travel_min = COALESCE(travel_min, VALUES(travel_min))");
			}
			$this->db->query('COMMIT');
		} catch (Throwable $exception) {
			$this->db->query('ROLLBACK');
			throw $exception;
		}
		return count($rows);
	}

	private function insertValues(array $row): string {
		$text = array();
		foreach (array('system', 'line_no', 'line_name', 'line_color', 'name') as $field) {
			$text[] = "'" . $this->db->escape($row[$field]) . "'";
		}
		return '(' . implode(', ', array_merge($text, array($row['sort'], $row['lat'], $row['lng'], $row['travel_min']))) . ')';
	}
}
