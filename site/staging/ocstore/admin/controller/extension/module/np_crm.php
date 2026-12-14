<?php
class ControllerExtensionModuleNpCrm extends Controller {
	const ROUTE = 'extension/module/np_crm';
	const ROLES = array('leader' => 'Руководитель продаж', 'manager' => 'Менеджер', 'field' => 'Замерщик / бригадир', 'accountant' => 'Бухгалтер');
	const COMPANY_SEGMENTS = array('office' => 'Офис', 'retail' => 'Розница', 'horeca' => 'HoReCa',
		'medical' => 'Медицина и образование', 'developer' => 'Застройщик', 'government' => 'Госучреждение');

	public function install() {
		if (!$this->user->hasPermission('modify', 'extension/extension/module')) {
			return;
		}
		$this->uninstall();
		$this->model_setting_event->addEvent('np_crm_menu', 'admin/view/common/column_left/before', 'event/np_crm/menu');
	}

	public function uninstall() {
		if (!$this->user->hasPermission('modify', 'extension/extension/module')) {
			return;
		}
		$this->load->model('setting/event');
		$this->model_setting_event->deleteEventByCode('np_crm_menu');
	}

	public function index() {
		$this->load->model(self::ROUTE);
		$crm = $this->model_extension_module_np_crm;
		$role = $crm->role();
		if ($role === '' || !$this->user->hasPermission('access', self::ROUTE)) {
			$this->fail('403 Forbidden', 'CRM недоступна для вашей роли.');
			return;
		}
		$this->load->language(self::ROUTE);
		$today = new DateTimeImmutable('today', new DateTimeZone('Europe/Moscow'));
		$mode = $this->request->get['section'] ?? '';
		if ($mode === 'export') {
			$this->exportDeals($crm, $role);
			return;
		}
		if ($mode === 'reports' && !in_array($role, array('admin', 'leader'), true)) {
			$this->fail('403 Forbidden', 'Отчёты доступны администратору и руководителю продаж.');
			return;
		}
		if ($role === 'field' && !in_array($mode, array('calendar', 'visit'), true)) {
			$mode = 'calendar';
		}
		$data = array(
			'role' => $role,
			'mode' => $mode,
			'heading_title' => $this->language->get('heading_title'),
			'home' => $this->url(),
			'calendar' => $this->url('section=calendar'),
			'reports' => in_array($role, array('admin', 'leader'), true) ? $this->url('section=reports') : '',
			'settings' => $this->url('section=settings'),
			'token' => $this->session->data['user_token'],
			'crm_route' => self::ROUTE,
			'error' => ''
		);
		if ($mode === 'settings') {
			if ($role !== 'admin') {
				$this->fail('403 Forbidden', 'Настройки групп доступны администратору.');
				return;
			}
			$this->settings($data);
		} elseif ($mode === 'reports') {
			$data['pipelines'] = $crm->pipelines();
			$data['pipeline'] = $this->id($this->request->get['pipeline_id'] ?? null) ?: (int)($data['pipelines'][0]['pipeline_id'] ?? 0);
			$from = $this->date($this->request->get['from'] ?? $today->modify('-29 days')->format('Y-m-d'), 'Y-m-d', $today->getTimezone());
			$through = $this->date($this->request->get['through'] ?? $today->format('Y-m-d'), 'Y-m-d', $today->getTimezone());
			$data['from'] = $from ? $from->format('Y-m-d') : '';
			$data['through'] = $through ? $through->format('Y-m-d') : '';
			if (!$from || !$through || $from > $through || $through > $from->modify('+365 days')) {
				$data['error'] = 'Выберите период до 366 дней включительно.';
			} elseif (!in_array($data['pipeline'], array_map('intval', array_column($data['pipelines'], 'pipeline_id')), true)) {
				$data['error'] = 'Выберите активную воронку.';
			} else {
				$data['report'] = $crm->report($role, $data['pipeline'], $from, $through);
			}
		} elseif ($mode === 'deal') {
			$id = $this->id($this->request->get['deal_id'] ?? null);
			$data['deal'] = $crm->getDeal($role, $id);
			if (!$data['deal']) {
				$this->fail('404 Not Found', 'Сделка недоступна.');
				return;
			}
			$data['deal_url'] = $this->url('section=deal&deal_id=' . $id);
			$data['manager_options'] = in_array($role, array('admin', 'leader'), true) ? $crm->activeStaff('manager') : array();
			$data['visit_options'] = !$data['deal']['is_closed'] && $role !== 'accountant' ? $crm->activeStaff('field') : array();
			$data['today'] = $today->format('Y-m-d');
			$data['estimate'] = $this->estimate($data['deal']['calc_payload']);
			$data['company_segments'] = self::COMPANY_SEGMENTS;
			$data['can_edit_company'] = $data['deal']['pipeline_code'] === 'b2b'
				&& in_array($role, array('admin', 'leader'), true) && $this->user->hasPermission('modify', self::ROUTE);
			$data['can_record_call'] = !$data['deal']['is_closed'] && !$data['deal']['first_call_at']
				&& in_array($role, array('admin', 'leader', 'manager'), true) && $this->user->hasPermission('modify', self::ROUTE);
			if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST'
					&& $this->editDeal($data, $role, $id, $today)) {
				$this->response->redirect($data['deal_url']);
				return;
			}
			if ($data['deal']['contact_id'] && $role !== 'accountant') {
				$page = min(max(1, $this->id($this->request->get['history_page'] ?? null)), 100000);
				$data['history'] = $crm->contactHistory($role, $id, $page);
				foreach ($data['history'] as &$item) {
					$item['href'] = $this->url('section=deal&deal_id=' . $item['deal_id']);
				}
				unset($item);
				if (count($data['history']) > 50) {
					array_pop($data['history']);
					$data['history_next'] = $data['deal_url'] . '&history_page=' . ($page + 1) . '#np-crm-history';
				}
				if ($page > 1) {
					$data['history_previous'] = $data['deal_url'] . '&history_page=' . ($page - 1) . '#np-crm-history';
				}
			}
		} elseif ($mode === 'calendar') {
			$day = $this->date($this->request->get['day'] ?? '', 'Y-m-d', $today->getTimezone()) ?? $today;
			$data['day'] = $day->format('Y-m-d');
			$data['previous'] = $this->url('section=calendar&day=' . $day->modify('-1 day')->format('Y-m-d'));
			$data['next'] = $this->url('section=calendar&day=' . $day->modify('+1 day')->format('Y-m-d'));
			$data['visits'] = $crm->visits($role, $day);
			foreach ($data['visits'] as &$visit) {
				$visit['href'] = $this->url('section=visit&task_id=' . $visit['task_id']);
				$visit['time'] = substr($visit['due_at'], 11, 5);
			}
			unset($visit);
		} elseif ($mode === 'visit') {
			$data['visit'] = $crm->getVisit($role, $this->id($this->request->get['task_id'] ?? null));
			if (!$data['visit']) {
				$this->fail('404 Not Found', 'Выезд недоступен.');
				return;
			}
			$data['deal_url'] = $this->url('section=deal&deal_id=' . $data['visit']['deal_id']);
			$data['estimate'] = $this->estimate($data['visit']['calc_payload']);
			$data['visit_url'] = $this->url('section=visit&task_id=' . $data['visit']['task_id']);
			$data['can_complete'] = in_array($role, array('admin', 'leader', 'field'), true)
				&& $data['visit']['status'] === 'open' && $this->user->hasPermission('modify', self::ROUTE);
			$data['evidence'] = $crm->visitEvidence($data['visit']);
			if (($this->request->get['photo'] ?? '') === '1') {
				$this->photo($data['evidence']['photo'] ?? '');
				return;
			}
			if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
				if ($data['can_complete'] && $this->completeVisit($role, $data['visit']['task_id'])) {
					$this->session->data['np_crm_saved'] = 'Выезд отмечен выполненным.';
					$this->response->redirect($data['visit_url']);
					return;
				}
				$data['error'] = 'Выезд не завершён. Приложите фотографию JPEG, PNG или WebP до 6 МБ.';
			}
		} else {
			$data['pipelines'] = $crm->pipelines();
			$pipeline = $this->id($this->request->get['pipeline_id'] ?? null) ?: (int)($data['pipelines'][0]['pipeline_id'] ?? 0);
			$page = min(max(1, $this->id($this->request->get['page'] ?? null)), 100000);
			$data['pipeline'] = $pipeline;
			if ($pipeline && in_array($role, array('admin', 'leader'), true)) {
				$data['export_url'] = $this->url('section=export&pipeline_id=' . $pipeline);
			}
			$data['deals'] = $crm->listDeals($role, $pipeline, $page);
			if (count($data['deals']) > 50) {
				array_pop($data['deals']);
				$data['next'] = $this->url('pipeline_id=' . $pipeline . '&page=' . ($page + 1));
			}
			if ($page > 1) {
				$data['previous'] = $this->url('pipeline_id=' . $pipeline . '&page=' . ($page - 1));
			}
			foreach ($data['deals'] as &$deal) {
				$deal['href'] = $this->url('section=deal&deal_id=' . $deal['deal_id']);
			}
			unset($deal);
		}
		$this->render($data);
	}

	private function exportDeals($crm, $role) {
		if (!in_array($role, array('admin', 'leader'), true)) {
			$this->fail('403 Forbidden', 'Выгрузка доступна руководителю продаж и администратору.');
			return;
		}
		if (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST') {
			$this->response->addHeader('Allow: POST');
			$this->fail('405 Method Not Allowed', 'Запустите выгрузку из списка сделок.');
			return;
		}
		$format = $this->request->post['format'] ?? '';
		$pipeline = $this->id($this->request->get['pipeline_id'] ?? null);
		if (!in_array($format, array('csv', 'xlsx'), true) || !$pipeline
				|| !in_array($pipeline, array_map('intval', array_column($crm->pipelines(), 'pipeline_id')), true)) {
			$this->fail('400 Bad Request', 'Выберите воронку и формат выгрузки.');
			return;
		}
		require_once DIR_SYSTEM . 'library/np/dealexport.php';
		$rows = $crm->exportRows($role, $pipeline);
		$output = $format === 'csv' ? Np\DealExport::csv($rows) : Np\DealExport::xlsx($rows);
		$crm->auditExport($role, $pipeline, $format);
		$type = $format === 'csv' ? 'text/csv; charset=UTF-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
		$this->response->addHeader('Content-Type: ' . $type);
		$this->response->addHeader('Content-Disposition: attachment; filename="deals-' . $pipeline . '.' . $format . '"');
		$this->response->addHeader('X-Content-Type-Options: nosniff');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->setOutput($output);
	}

	private function editDeal(array &$data, $role, $id, DateTimeImmutable $today) {
		$crm = $this->model_extension_module_np_crm;
		$post = $this->request->post;
		if (!$this->user->hasPermission('modify', self::ROUTE)) {
			$data['error'] = 'У вашей роли нет прав редактирования.';
			return false;
		}
		if (($post['action'] ?? '') === 'manager') {
			if ($crm->assignManager($role, $id, $this->id($post['assignee'] ?? null))) {
				$this->session->data['np_crm_saved'] = 'Ответственный назначен.';
				return true;
			}
			$data['error'] = 'Выберите активного менеджера.';
			return false;
		}
		if (($post['action'] ?? '') === 'first_call') {
			if ($data['can_record_call'] && $crm->recordFirstCall($role, $id)) {
				$this->session->data['np_crm_saved'] = 'Первый звонок записан.';
				return true;
			}
			$data['error'] = 'Первый звонок недоступен для записи или уже записан.';
			return false;
		}
		if (($post['action'] ?? '') === 'company') {
			if (!$data['can_edit_company']) {
				$data['error'] = 'Реквизиты может изменить руководитель продаж в сделке B2B.';
				return false;
			}
			$fields = $this->companyFields($post['company'] ?? array());
			if ($fields && $crm->saveCompany($role, $id, $fields)) {
				$this->session->data['np_crm_saved'] = 'Реквизиты компании сохранены.';
				return true;
			}
			$data['error'] = 'Укажите название компании и проверьте реквизиты.';
			return false;
		}
		$start = $this->date($post['starts'] ?? '', 'Y-m-d\TH:i', $today->getTimezone());
		if (($post['action'] ?? '') === 'book' && $start && $start >= $today
				&& $crm->book($role, $id, $this->id($post['assignee'] ?? null), $post['type'] ?? null,
					$start, $this->id($post['duration'] ?? null))) {
			$this->session->data['np_crm_saved'] = 'Выезд добавлен в календарь.';
			return true;
		}
		$data['error'] = 'Выезд не назначен. Проверьте дату, исполнителя и свободное время. Открытый выезд того же типа можно назначить один раз.';
		return false;
	}

	private function companyFields($input) {
		if (!is_array($input)) {
			return array();
		}
		$fields = array();
		foreach (array('name' => 191, 'inn' => 12, 'kpp' => 9, 'ogrn' => 15, 'address' => 500, 'segment' => 16) as $key => $limit) {
			$value = $input[$key] ?? '';
			if (!is_string($value) || mb_strlen($value, 'UTF-8') > $limit) {
				return array();
			}
			$fields[$key] = trim($value);
		}
		if ($fields['name'] === '' || ($fields['segment'] !== '' && !isset(self::COMPANY_SEGMENTS[$fields['segment']]))) {
			return array();
		}
		foreach (array('inn' => '/\A(?:[0-9]{10}|[0-9]{12})\z/', 'kpp' => '/\A[0-9]{9}\z/', 'ogrn' => '/\A(?:[0-9]{13}|[0-9]{15})\z/') as $key => $pattern) {
			if ($fields[$key] !== '' && !preg_match($pattern, $fields[$key])) {
				return array();
			}
		}
		return $fields;
	}

	private function settings(array &$data) {
		$this->load->model('user/user_group');
		$this->load->model('setting/setting');
		$data['groups'] = $this->model_user_user_group->getUserGroups();
		$data['roles'] = self::ROLES;
		$data['mapping'] = (array)$this->config->get('module_np_crm_groups');
		if (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST') {
			return;
		}
		$available = array_map('intval', array_column($data['groups'], 'user_group_id'));
		$mapping = array();
		foreach (self::ROLES as $role => $label) {
			$id = $this->id($this->request->post[$role] ?? null);
			if ($id && (!in_array($id, $available, true) || in_array($id, $mapping, true))) {
				$data['error'] = 'Для каждой роли выберите отдельную существующую группу.';
				return;
			}
			if ($id) {
				$mapping[$role] = $id;
			}
		}
		if (!$this->user->hasPermission('modify', self::ROUTE)) {
			$data['error'] = 'У вашей роли нет прав редактирования.';
			return;
		}
		$this->model_setting_setting->editSetting('module_np_crm', array('module_np_crm_groups' => $mapping));
		$data['mapping'] = $mapping;
		$this->session->data['np_crm_saved'] = 'Группы сохранены.';
	}

	private function completeVisit($role, $id) {
		$file = $this->request->files['photo'] ?? array();
		$tmp = $file['tmp_name'] ?? null;
		if (($file['error'] ?? null) !== (string)UPLOAD_ERR_OK && ($file['error'] ?? null) !== UPLOAD_ERR_OK) {
			return false;
		}
		$tmp = is_string($tmp) ? html_entity_decode($tmp, ENT_QUOTES, 'UTF-8') : '';
		if (!is_uploaded_file($tmp) || filesize($tmp) > 6 * 1024 * 1024) {
			return false;
		}
		$info = @getimagesize($tmp);
		$formats = array(IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp');
		$ext = $formats[$info[2] ?? 0] ?? null;
		if (!$ext || $info[0] > 6000 || $info[1] > 6000) {
			return false;
		}
		$notes = $this->request->post['notes'] ?? '';
		$notes = is_string($notes) ? trim(html_entity_decode($notes, ENT_QUOTES, 'UTF-8')) : '';
		if (mb_strlen($notes, 'UTF-8') > 1000) {
			return false;
		}
		$storage = realpath(DIR_STORAGE);
		$web = realpath(dirname(DIR_APPLICATION));
		if (!$storage || !$web || strpos($storage . '/', $web . '/') === 0) {
			return false;
		}
		$directory = $storage . '/np-crm-visits/';
		if (!is_dir($directory) && !@mkdir($directory, 0700, true) && !is_dir($directory)) {
			return false;
		}
		$filename = bin2hex(random_bytes(24)) . '.' . $ext;
		$path = $directory . $filename;
		if (!move_uploaded_file($tmp, $path)) {
			return false;
		}
		chmod($path, 0600);
		$saved = false;
		try {
			$saved = $this->model_extension_module_np_crm->completeVisit($role, $id, $filename, $notes);
			return $saved;
		} finally {
			if (!$saved) {
				unlink($path);
			}
		}
	}

	private function photo($filename) {
		if (!is_string($filename) || !preg_match('/^[a-f0-9]{48}\.(jpg|png|webp)$/D', $filename)) {
			$this->fail('404 Not Found', 'Фото недоступно.');
			return;
		}
		$image = @file_get_contents(DIR_STORAGE . 'np-crm-visits/' . $filename);
		if ($image === false) {
			$this->fail('404 Not Found', 'Фото недоступно.');
			return;
		}
		$this->response->addHeader('Content-Type: application/octet-stream');
		$this->response->addHeader('Content-Disposition: attachment; filename="visit-' . $filename . '"');
		$this->response->addHeader('X-Content-Type-Options: nosniff');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->setOutput($image);
	}

	private function render(array $data) {
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->document->setTitle($data['heading_title']);
		$data['success'] = $this->session->data['np_crm_saved'] ?? '';
		unset($this->session->data['np_crm_saved']);
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function estimate($value) {
		$quote = json_decode((string)$value, true);
		return is_array($quote) ? ($quote['estimate']['lines'] ?? $quote['lines'] ?? array()) : array();
	}

	private function id($value) {
		return max(0, (int)filter_var($value, FILTER_VALIDATE_INT));
	}

	private function date($value, $format, DateTimeZone $zone) {
		if (!is_string($value) || strlen($value) > 24) {
			return null;
		}
		$date = DateTimeImmutable::createFromFormat('!' . $format, $value, $zone);
		return $date && $date->format($format) === $value ? $date : null;
	}

	private function url($args = '') {
		return $this->url->link(self::ROUTE, 'user_token=' . $this->session->data['user_token'] . ($args ? '&' . $args : ''), true);
	}

	private function fail($status, $message) {
		$this->response->addHeader(($this->request->server['SERVER_PROTOCOL'] ?? 'HTTP/1.1') . ' ' . $status);
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->setOutput($message);
	}
}
