<?php

use Np\CrmStage;
use Np\CrmPayment;
use Np\CrmDocument;
use Np\CrmConversions;
use Np\CrmTask;
use Np\CrmApi;
use Np\CrmContactImport;
use Np\CrmPrivacy;
use Np\LeadQueue;
use Np\LeadRegistry;
use Np\LeadRouting;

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
		$supervisor = in_array($role, array('admin', 'leader'), true);
		$canRoute = $supervisor && $this->user->hasPermission('modify', self::ROUTE);
		if ($mode === 'lead_routing' && !$canRoute) {
			$this->fail('403 Forbidden', 'Настройки распределения доступны администратору и руководителю продаж.');
			return;
		}
		if (in_array($mode, array('reports', 'stages', 'crews', 'call_alerts'), true) && !$supervisor) {
			$this->fail('403 Forbidden', 'Раздел доступен администратору и руководителю продаж.');
			return;
		}
		if ($mode === 'api_tokens' && ($role !== 'admin' || !$this->user->hasPermission('modify', self::ROUTE))) {
			$this->fail('403 Forbidden', 'Управление токенами API доступно администратору.');
			return;
		}
		$canErase = $role === 'admin' && $this->user->hasPermission('modify', self::ROUTE);
		if ($mode === 'privacy' && !$canErase) {
			$this->fail('403 Forbidden', 'Обезличивание доступно администратору.');
			return;
		}
		$canImport = $supervisor && $this->user->hasPermission('modify', self::ROUTE);
		if ($mode === 'contacts_import' && !$canImport) {
			$this->fail('403 Forbidden', 'Импорт контактов доступен администратору и руководителю продаж.');
			return;
		}
		if ($role === 'accountant' && $mode === 'calendar') {
			$this->fail('403 Forbidden', 'Календарь выездов недоступен для вашей роли.');
			return;
		}
		$canCreate = $this->canMove($role);
		$sales = in_array($role, array('admin', 'leader', 'manager'), true);
		if (in_array($mode, array('leads', 'lead', 'lead_export'), true)
				&& (!$sales || ($mode === 'lead_export' && !$supervisor))) {
			$this->fail('403 Forbidden', 'Реестр заявок недоступен для вашей роли.');
			return;
		}
		if ($mode === 'new' && !$canCreate) {
			$this->fail('403 Forbidden', 'Создание сделки недоступно для вашей роли.');
			return;
		}
		if ($mode === 'tasks' && !$sales) {
			$this->fail('403 Forbidden', 'Задачи CRM недоступны для вашей роли.');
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
			'board_url' => $this->url('section=board'),
			'new_deal_url' => $canCreate ? $this->url('section=new') : '',
			'tasks_url' => $sales ? $this->url('section=tasks') : '',
			'leads_url' => $sales ? $this->url('section=leads') : '',
			'lead_routing_url' => $canRoute ? $this->url('section=lead_routing') : '',
			'lead_delivery_url' => $supervisor && $this->user->hasPermission('access', 'extension/module/np_telegram')
				? $this->url->link('extension/module/np_telegram', 'user_token=' . $this->session->data['user_token'], true) : '',
			'api_tokens_url' => $role === 'admin' && $this->user->hasPermission('modify', self::ROUTE) ? $this->url('section=api_tokens') : '',
			'contacts_import_url' => $canImport ? $this->url('section=contacts_import') : '',
			'privacy_url' => $canErase ? $this->url('section=privacy') : '',
			'calendar' => $this->url('section=calendar'),
			'reports' => $supervisor ? $this->url('section=reports') : '',
			'call_alerts_url' => $supervisor ? $this->url('section=call_alerts') : '',
			'stages_url' => $supervisor ? $this->url('section=stages') : '',
			'crews_url' => $supervisor ? $this->url('section=crews') : '',
			'settings' => $this->url('section=settings'),
			'document_settings' => $role === 'admin' ? $this->url('section=document_settings') : '',
			'token' => $this->session->data['user_token'],
			'crm_route' => self::ROUTE,
			'error' => ''
		);
		if ($supervisor && in_array($mode, array('', 'board'), true)) {
			$data['overdue_call_alert'] = (bool)$crm->overdueFirstCalls($role, 1);
		}
		if ($sales && in_array($mode, array('', 'board'), true)) {
			$data['overdue_task_alert'] = (bool)$crm->tasks($role, 0, 1, 0, true);
		}
		if ($mode === 'new') {
			$this->newDeal($data, $role);
			return;
		} elseif ($mode === 'tasks') {
			$this->taskList($data, $role, 0);
		} elseif (in_array($mode, array('leads', 'lead', 'lead_export'), true)) {
			$this->leadRegistry($data, $role, $supervisor, $today);
			return;
		} elseif ($mode === 'lead_routing') {
			$this->leadRouting($data);
			return;
		} elseif ($mode === 'api_tokens') {
			$this->apiTokens($data);
			return;
		} elseif ($mode === 'contacts_import') {
			$this->importContacts($data, $role);
			return;
		} elseif ($mode === 'privacy') {
			$this->contactPrivacy($data);
			return;
		} elseif ($mode === 'call_alerts') {
			$page = min(max(1, $this->id($this->request->get['page'] ?? null)), 100000);
			$data['call_alerts'] = $crm->overdueFirstCalls($role, 51, ($page - 1) * 50);
			if (count($data['call_alerts']) > 50) {
				array_pop($data['call_alerts']);
				$data['call_alerts_next'] = $data['call_alerts_url'] . '&page=' . ($page + 1);
			}
			if ($page > 1) {
				$data['call_alerts_previous'] = $data['call_alerts_url'] . '&page=' . ($page - 1);
			}
			foreach ($data['call_alerts'] as &$alert) {
				$alert['href'] = $this->url('section=deal&deal_id=' . (int)$alert['deal_id']);
			}
			unset($alert);
		} elseif ($mode === 'document_settings') {
			if ($role !== 'admin') {
				$this->fail('403 Forbidden', 'Реквизиты документов доступны администратору.');
				return;
			}
			$this->documentSettings($data);
		} elseif ($mode === 'settings') {
			if ($role !== 'admin') {
				$this->fail('403 Forbidden', 'Настройки групп доступны администратору.');
				return;
			}
			$this->settings($data);
		} elseif (in_array($mode, array('board', 'stages'), true)) {
			$this->pipelineView($data, $role);
			return;
		} elseif ($mode === 'crews') {
			$crew = $this->id($this->request->get['crew_id'] ?? null);
			$data['install_crews'] = array_column($crm->installCrews(), null, 'crew_id');
			$data['editing_crew'] = $data['install_crews'][$crew] ?? array();
			$data['can_edit_crews'] = $this->user->hasPermission('modify', self::ROUTE);
			$data['crew_action'] = $data['crews_url'] . ($crew ? '&crew_id=' . $crew : '');
			if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
				if (!$data['can_edit_crews']) {
					$this->fail('403 Forbidden', 'У вашей роли нет прав редактирования.');
					return;
				}
				try {
					$crm->saveCrew($role, $crew, $this->request->post['name'] ?? '', ($this->request->post['active'] ?? '') === '1');
					$this->session->data['np_crm_saved'] = 'Бригада сохранена.';
					$this->response->redirect($data['crews_url']);
					return;
				} catch (InvalidArgumentException $exception) {
					$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
					$data['error'] = $exception->getMessage();
				}
			}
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
				$data['conversion_export'] = $this->url('section=export&pipeline_id=' . $data['pipeline']);
				$data['conversion_day'] = $today->modify('-1 day')->format('Y-m-d');
			}
		} elseif ($mode === 'deal') {
			$id = $this->id($this->request->get['deal_id'] ?? null);
			$data['deal'] = $crm->getDeal($role, $id);
			if (!$data['deal']) {
				$this->fail('404 Not Found', 'Сделка недоступна.');
				return;
			}
			$data['deal_url'] = $this->url('section=deal&deal_id=' . $id);
			$archived = $data['deal']['anonymized_at'] !== null;
			if ($archived && ($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
				$this->fail('409 Conflict', 'Обезличенная сделка доступна только для просмотра.');
				return;
			}
			if ($canErase && $data['deal']['contact_id']) {
				$data['erase_contact_url'] = $data['privacy_url'] . '&contact_id=' . (int)$data['deal']['contact_id'];
			}
			$documentId = $this->id($this->request->get['document_id'] ?? null);
			if ($documentId && ($this->request->server['REQUEST_METHOD'] ?? '') === 'GET') {
				$this->downloadDocument($crm, $role, $id, $documentId);
				return;
			}
			$data['manager_options'] = !$archived && $supervisor ? $crm->activeStaff('manager') : array();
			$data['visit_options'] = !$archived && !$data['deal']['is_closed'] && $role !== 'accountant' ? $crm->activeStaff('field') : array();
			$data['today'] = $today->format('Y-m-d');
			$data['estimate'] = $this->estimate($data['deal']['calc_payload']);
			$data['company_segments'] = self::COMPANY_SEGMENTS;
			$data['can_edit_company'] = !$archived && $data['deal']['pipeline_code'] === 'b2b'
				&& in_array($role, array('admin', 'leader'), true) && $this->user->hasPermission('modify', self::ROUTE);
			$data['can_record_call'] = !$archived && !$data['deal']['is_closed'] && !$data['deal']['first_call_at']
				&& in_array($role, array('admin', 'leader', 'manager'), true) && $this->user->hasPermission('modify', self::ROUTE);
			$data['can_edit_stage_details'] = !$archived && !$data['deal']['is_closed'] && $this->canMove($role);
			$data['show_timeline'] = $sales;
			$data['can_add_note'] = !$archived && $data['show_timeline'] && $this->canMove($role);
			$data['stage_changes'] = $data['show_timeline'] ? array() : $crm->stageChanges($role, $id);
			if ($data['can_edit_stage_details']) {
				require_once DIR_SYSTEM . 'library/np/crmstage.php';
				$data['crews'] = $crm->activeCrews((int)$data['deal']['crew_id']);
				$data['visit_crews'] = array_filter($data['crews'], static function ($crew) { return $crew['active']; });
				$data['detail_values'] = json_decode($data['deal']['stage_data'] ?? 'null', true) ?? array();
				$required = array();
				foreach ($crm->pipelineStages((int)$data['deal']['pipeline_id']) as $stage) {
					$required = array_merge($required, json_decode($stage['required_fields'] ?: '[]', true) ?? array());
				}
				$data['detail_fields'] = array_intersect_key(CrmStage::DETAILS, array_flip($required));
				$data['requirements'] = CrmStage::REQUIREMENTS;
			}
			if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST'
					&& $this->editDeal($data, $role, $id, $today)) {
				$anchors = array('note' => '#np-crm-timeline', 'task_add' => '#np-crm-tasks', 'task_status' => '#np-crm-tasks');
				$action = $this->request->post['action'] ?? '';
				$this->response->redirect($data['deal_url'] . (is_string($action) ? ($anchors[$action] ?? '') : ''));
				return;
			}
			if ($data['show_timeline']) {
				$this->dealTimeline($data, $role, $id);
				$this->taskList($data, $role, $id);
			}
			$this->dealDocuments($data, $role, $id);
			if ($archived) {
				$data['can_edit_documents'] = false;
				$data['can_add_task'] = false;
				$data['can_edit_tasks'] = false;
			}
			require_once DIR_SYSTEM . 'library/np/crmpayment.php';
			$paymentPage = min(max(1, $this->id($this->request->get['payment_page'] ?? null)), 100000);
			$data['payments'] = $crm->payments($role, $id, $paymentPage);
			if (count($data['payments']) > 25) {
				array_pop($data['payments']);
				$data['payments_next'] = $data['deal_url'] . '&payment_page=' . ($paymentPage + 1) . '#np-crm-payments';
			}
			if ($paymentPage > 1) {
				$data['payments_previous'] = $data['deal_url'] . '&payment_page=' . ($paymentPage - 1) . '#np-crm-payments';
			}
			$data['payment_kinds'] = CrmPayment::KINDS;
			$data['payment_methods'] = CrmPayment::METHODS;
			$data['payment_statuses'] = CrmPayment::STATUSES;
			$data['payment_key'] = bin2hex(random_bytes(16));
			$data['can_edit_payments'] = !$archived && in_array($role, array('admin', 'leader', 'accountant'), true)
				&& !$data['deal']['is_lost'] && $this->user->hasPermission('modify', self::ROUTE);
			$data['can_add_payment'] = $data['can_edit_payments']
				&& (!$data['deal']['is_closed'] || $data['deal']['stage_code'] === 'paid');
			$paid = CrmPayment::cents((string)$data['deal']['paid_amount']);
			$amount = CrmPayment::cents((string)$data['deal']['amount']);
			$data['payment_balance'] = $data['deal']['amount'] === null ? null : CrmPayment::amount(abs($amount - $paid));
			$data['overpayment'] = $amount < $paid;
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
			$data['assignee_filter'] = $role === 'field' ? 0 : $this->id($this->request->get['assignee'] ?? null);
			$data['crew_filter'] = $role === 'field' ? 0 : $this->id($this->request->get['crew'] ?? null);
			if ($role !== 'field') {
				$data['calendar_staff'] = $crm->activeStaff('field');
				$data['calendar_crews'] = $crm->activeCrews($data['crew_filter']);
			}
			$calendar = 'section=calendar&assignee=' . $data['assignee_filter'] . '&crew=' . $data['crew_filter'] . '&day=';
			$data['previous'] = $this->url($calendar . $day->modify('-1 day')->format('Y-m-d'));
			$data['next'] = $this->url($calendar . $day->modify('+1 day')->format('Y-m-d'));
			$data['visits'] = $crm->visits($role, $day, $data['assignee_filter'], $data['crew_filter']);
			$now = (new DateTimeImmutable('now', $today->getTimezone()))->format('Y-m-d H:i:s');
			foreach ($data['visits'] as &$visit) {
				$visit['href'] = $this->url('section=visit&task_id=' . $visit['task_id']);
				$visit['time'] = substr($visit['due_at'], 11, 5);
				$visit['overdue'] = $visit['status'] === 'open' && $visit['due_at'] < $now;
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
			$data['stages'] = $crm->pipelineStages($pipeline);
			$data['stage_filter'] = $this->id($this->request->get['stage_id'] ?? null);
			if (!in_array($data['stage_filter'], array_map('intval', array_column($data['stages'], 'stage_id')), true)) {
				$data['stage_filter'] = 0;
			}
			$data['state_filter'] = in_array($this->request->get['state'] ?? '', array('open', 'closed'), true) ? $this->request->get['state'] : '';
			$filters = 'pipeline_id=' . $pipeline . '&stage_id=' . $data['stage_filter'] . '&state=' . $data['state_filter'];
			$data['board_url'] = $this->url('section=board&pipeline_id=' . $pipeline);
			$data['new_deal_url'] = $data['new_deal_url'] ? $this->url('section=new&pipeline_id=' . $pipeline) : '';
			if ($pipeline && in_array($role, array('admin', 'leader'), true)) {
				$data['stages_url'] = $this->url('section=stages&pipeline_id=' . $pipeline);
				$data['export_url'] = $this->url('section=export&pipeline_id=' . $pipeline);
			}
			$data['deals'] = $crm->listDeals($role, $pipeline, $page, $data['stage_filter'], $data['state_filter']);
			if (count($data['deals']) > 50) {
				array_pop($data['deals']);
				$data['next'] = $this->url($filters . '&page=' . ($page + 1));
			}
			if ($page > 1) {
				$data['previous'] = $this->url($filters . '&page=' . ($page - 1));
			}
			foreach ($data['deals'] as &$deal) {
				$deal['href'] = $this->url('section=deal&deal_id=' . $deal['deal_id']);
			}
			unset($deal);
		}
		$this->render($data);
	}

	private function canMove(string $role): bool {
		return in_array($role, array('admin', 'leader', 'manager'), true) && $this->user->hasPermission('modify', self::ROUTE);
	}

	private function contactPrivacy(array $data): void {
		require_once DIR_SYSTEM . 'library/np/crmprivacy.php';
		$id = $this->id($this->request->get['contact_id'] ?? null);
		$phone = null;
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			$post = $this->request->post;
			$action = $post['action'] ?? '';
			try {
				if ($action === 'retention') {
					$status = $post['retention_status'] ?? '';
					if (!in_array($status, array('0', '1'), true) || ($status === '1' && ($post['retention_confirmed'] ?? null) !== '1')) {
						throw new InvalidArgumentException('Укажите режим хранения и подтвердите запуск обезличивания.');
					}
					CrmPrivacy::setRetention($this->db, $status === '1', (int)$this->user->getId());
					$this->session->data['np_crm_saved'] = 'Настройка срока хранения сохранена.';
					$this->response->redirect($data['privacy_url']);
					return;
				}
				if ($action === 'erase') {
					$id = $this->id($post['contact_id'] ?? null);
					if (!$id || ($post['confirmed'] ?? null) !== '1') {
						throw new InvalidArgumentException('Выберите контакт и подтвердите обезличивание.');
					}
					CrmPrivacy::erase($this->db, $id, (int)$this->user->getId());
					try {
						$remaining = CrmPrivacy::purgeFiles($this->db, $id);
					} catch (Throwable $exception) {
						$this->log->write('CRM private attachment cleanup failed (' . get_class($exception) . ')');
						$remaining = true;
					}
					$this->session->data['np_crm_saved'] = $remaining
						? 'Контакт обезличен. Закрытые вложения ожидают удаления обработчиком.' : 'Контакт обезличен.';
					$this->response->redirect($data['privacy_url']);
					return;
				}
				$phone = is_string($post['phone'] ?? null) ? NpLeadForm::normalizePhone($post['phone']) : null;
				if ($action !== 'search' || !$phone) {
					throw new InvalidArgumentException('Введите номер телефона контакта.');
				}
				$id = 0;
			} catch (InvalidArgumentException $exception) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $exception->getMessage();
			} catch (Throwable $exception) {
				$this->log->write('CRM privacy update failed (' . get_class($exception) . ')');
				$this->response->addHeader('HTTP/1.1 500 Internal Server Error');
				$data['error'] = 'Операцию с персональными данными не удалось выполнить. Повторите попытку.';
			}
		}
		$data['retention_enabled'] = LeadQueue::retentionEnabled($this->db, DB_PREFIX);
		$data['retention_counts'] = CrmPrivacy::retentionCounts($this->db);
		if ($id || $phone) {
			$data['privacy_contact'] = $this->model_extension_module_np_crm->privacyContact($id, $phone);
			if (!$data['privacy_contact'] && !$data['error']) {
				$data['error'] = 'Активный контакт не найден.';
			}
		}
		$this->render($data);
	}

	private function importContacts(array $data, string $role): void {
		require_once DIR_SYSTEM . 'library/np/crmcontactimport.php';
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			$file = $this->request->files['contacts'] ?? array();
			$path = $file['tmp_name'] ?? '';
			$path = is_string($path) ? html_entity_decode($path, ENT_QUOTES, 'UTF-8') : '';
			try {
				if (!in_array($file['error'] ?? null, array(UPLOAD_ERR_OK, (string)UPLOAD_ERR_OK), true) || !is_uploaded_file($path)
						|| ($file['size'] ?? 0) > CrmContactImport::MAX_BYTES) {
					throw new InvalidArgumentException('Загрузите файл CSV размером до 256 КБ.');
				}
				$csv = file_get_contents($path, false, null, 0, CrmContactImport::MAX_BYTES + 1);
				if (!is_string($csv)) {
					throw new InvalidArgumentException('Файл CSV не читается.');
				}
				$result = $this->model_extension_module_np_crm->importContacts($role, $csv);
				$this->session->data['np_crm_saved'] = 'Добавлено контактов — ' . $result['created']
					. '. Уже было в CRM — ' . $result['existing'] . '.';
				$this->response->redirect($data['contacts_import_url']);
				return;
			} catch (InvalidArgumentException $e) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $e->getMessage();
			}
		}
		$this->render($data);
	}

	private function apiTokens(array $data): void {
		require_once DIR_SYSTEM . 'library/np/crmapi.php';
		$this->response->addHeader('Cache-Control: private, no-store');
		$data['api_staff'] = CrmApi::staff($this->db, (array)$this->config->get('module_np_crm_groups'));
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			$post = $this->request->post;
			$user = $this->id($post['staff_id'] ?? null);
			$token = $this->id($post['token_id'] ?? null);
			$actor = (int)$this->user->getId();
			if (($post['action'] ?? '') === 'rotate' && isset($data['api_staff'][$user])) {
				$data['api_token'] = CrmApi::rotate($this->db, $user, $actor);
			} elseif (($post['action'] ?? '') === 'revoke' && $token) {
				CrmApi::revoke($this->db, $token, $actor);
				$this->session->data['np_crm_saved'] = 'Токен отозван.';
				$this->response->redirect($data['api_tokens_url']);
				return;
			} else {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = 'Выберите сотрудника с доступом к CRM или действующий токен.';
			}
		}
		$data['api_tokens'] = CrmApi::tokens($this->db);
		$this->render($data);
	}

	private function newDeal(array $data, string $role): void {
		$crm = $this->model_extension_module_np_crm;
		$data['pipelines'] = $crm->pipelines();
		$data['pipeline'] = $this->id($this->request->get['pipeline_id'] ?? null) ?: (int)($data['pipelines'][0]['pipeline_id'] ?? 0);
		$data['manager_options'] = $role === 'manager' ? array() : $crm->activeStaff('manager');
		$data['intake'] = array('source' => 'manual', 'intake_key' => bin2hex(random_bytes(16)));
		$data['consent_href'] = (defined('HTTPS_CATALOG') && HTTPS_CATALOG ? HTTPS_CATALOG : HTTP_CATALOG)
			. 'index.php?route=information/information&information_id=5';
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			$post = $this->request->post;
			$data['pipeline'] = $this->id($post['pipeline_id'] ?? null);
			$data['manager'] = $this->id($post['manager_id'] ?? null);
			foreach (array('name', 'address', 'phone', 'source', 'consent', 'intake_key') as $field) {
				if (isset($post[$field]) && is_string($post[$field])) {
					$data['intake'][$field] = $post[$field];
				}
			}
			try {
				$result = $crm->createDeal($role, $data['pipeline'], $data['manager'], $post);
				$this->session->data['np_crm_saved'] = $result['created'] ? 'Сделка создана.' : 'Открыта существующая сделка.';
				$this->response->addHeader('Cache-Control: private, no-store');
				$this->response->redirect($this->url('section=deal&deal_id=' . $result['deal_id']));
				return;
			} catch (InvalidArgumentException $exception) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $exception->getMessage();
			}
		}
		$this->render($data);
	}

	private function documentSettings(array &$data): void {
		require_once DIR_SYSTEM . 'library/np/crmdocument.php';
		$data['seller'] = (array)$this->config->get('module_np_crm_docs_seller');
		$data['seller_fields'] = CrmDocument::SELLER_FIELDS;
		$data['can_edit_seller'] = $this->user->hasPermission('modify', self::ROUTE);
		if (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST' || !$data['can_edit_seller']) {
			return;
		}
		try {
			$seller = CrmDocument::seller((array)($this->request->post['seller'] ?? array()));
			$this->load->model('setting/setting');
			$this->model_setting_setting->editSetting('module_np_crm_docs', array('module_np_crm_docs_seller' => $seller));
			$data['seller'] = $seller;
			$this->session->data['np_crm_saved'] = 'Настройки документов сохранены.';
		} catch (InvalidArgumentException $exception) {
			$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
			$data['error'] = $exception->getMessage();
		}
	}

	private function dealTimeline(array &$data, string $role, int $deal): void {
		$page = min(max(1, $this->id($this->request->get['timeline_page'] ?? null)), 100000);
		$data['timeline'] = $this->model_extension_module_np_crm->timeline($role, $deal, ($page - 1) * 25);
		if (count($data['timeline']) > 25) {
			array_pop($data['timeline']);
			$data['timeline_next'] = $data['deal_url'] . '&timeline_page=' . ($page + 1) . '#np-crm-timeline';
		}
		if ($page > 1) {
			$data['timeline_previous'] = $data['deal_url'] . '&timeline_page=' . ($page - 1) . '#np-crm-timeline';
		}
		foreach ($data['timeline'] as &$item) {
			$visit = (int)($item['visit_id'] ?? 0);
			$item['visit_href'] = $visit > 0 ? $this->url('section=visit&task_id=' . $visit) : '';
		}
		unset($item);
		$data['note_key'] = bin2hex(random_bytes(16));
	}

	private function taskList(array &$data, string $role, int $deal): void {
		$page = min(max(1, $this->id($this->request->get['task_page'] ?? null)), 100000);
		$data['task_items'] = $this->model_extension_module_np_crm->tasks($role, $deal, 26, ($page - 1) * 25);
		$url = $deal ? $data['deal_url'] : $data['tasks_url'];
		if (count($data['task_items']) > 25) {
			array_pop($data['task_items']);
			$data['task_next'] = $url . '&task_page=' . ($page + 1) . '#np-crm-tasks';
		}
		if ($page > 1) {
			$data['task_previous'] = $url . '&task_page=' . ($page - 1) . '#np-crm-tasks';
		}
		foreach ($data['task_items'] as &$item) {
			$item['href'] = $this->url('section=deal&deal_id=' . (int)$item['deal_id']) . '#np-crm-tasks';
			$item['visit_href'] = in_array($item['type'], array('measure', 'install'), true)
				? $this->url('section=visit&task_id=' . (int)$item['task_id']) : '';
		}
		unset($item);
		$data['task_types'] = CrmTask::TYPES;
		$data['manual_task_types'] = CrmTask::MANUAL;
		$data['task_statuses'] = CrmTask::STATUSES;
		$data['can_edit_tasks'] = $deal && $this->canMove($role);
		$data['can_add_task'] = $data['can_edit_tasks'] && !$data['deal']['is_closed'];
		$data['task_self'] = (int)$this->user->getId();
	}

	private function dealDocuments(array &$data, string $role, int $id): void {
		require_once DIR_SYSTEM . 'library/np/crmdocument.php';
		$crm = $this->model_extension_module_np_crm;
		$data['documents'] = $crm->documents($role, $id);
		foreach ($data['documents'] as &$item) {
			$item['href'] = $data['deal_url'] . '&document_id=' . $item['document_id'];
			$item['transitions'] = CrmDocument::TRANSITIONS[$item['status']] ?? array();
		}
		unset($item);
		$data['document_types'] = CrmDocument::typesForRole($role);
		$data['document_statuses'] = CrmDocument::STATUSES;
		$data['can_edit_documents'] = !$data['deal']['is_lost'] && $this->user->hasPermission('modify', self::ROUTE);
		$data['document_pdf'] = CrmDocument::available();
		if ($data['deal']['is_closed']) {
			$data['new_document_types'] = array_intersect_key($data['document_types'], array('act' => true, 'invoice' => true));
		} else {
			$data['new_document_types'] = $data['document_types'];
		}
		if ($data['can_edit_documents'] && $data['document_pdf']) {
			$data['document_key'] = bin2hex(random_bytes(16));
			$data['document_lines'] = array_slice($data['estimate'], 0, 40);
			if (!$data['document_lines'] && (float)$data['deal']['amount'] > 0) {
				$data['document_lines'][] = array('title' => 'Монтаж и материалы', 'qty' => '1', 'unitPrice' => $data['deal']['amount']);
			}
			$data['document_customer'] = $data['deal']['company_name'] ?: ($role === 'accountant' ? '' : $data['deal']['contact_name']);
			$this->document->addScript('view/javascript/np-crm-documents.js');
		}
	}

	private function downloadDocument($crm, string $role, int $deal, int $id): void {
		$document = $crm->documents($role, $deal, $id);
		$file = $document['file'] ?? '';
		$pdf = is_string($file) && preg_match('/\A[a-f0-9]{48}\.pdf\z/', $file)
			? @file_get_contents(CrmDocument::directory() . $file) : false;
		if ($pdf === false) {
			$this->fail('404 Not Found', 'Документ недоступен.');
			return;
		}
		$crm->auditDocumentDownload($id, $deal);
		$this->response->addHeader('Content-Type: application/pdf');
		$this->response->addHeader('Content-Disposition: attachment; filename="crm-document-' . $id . '.pdf"');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->addHeader('X-Content-Type-Options: nosniff');
		$this->response->setOutput($pdf);
	}

	private function pipelineView(array $data, string $role): void {
		$crm = $this->model_extension_module_np_crm;
		$board = $data['mode'] === 'board';
		$data['pipelines'] = $crm->pipelines();
		$pipeline = $this->id($this->request->get['pipeline_id'] ?? null) ?: (int)($data['pipelines'][0]['pipeline_id'] ?? 0);
		if (!in_array($pipeline, array_map('intval', array_column($data['pipelines'], 'pipeline_id')), true)) {
			$data['error'] = 'Выберите активную воронку.';
			$this->render($data);
			return;
		}
		$data['pipeline'] = $pipeline;
		$data['home'] = $this->url('pipeline_id=' . $pipeline);
		$data['board_url'] = $this->url('section=board&pipeline_id=' . $pipeline);
		$data['new_deal_url'] = $data['new_deal_url'] ? $this->url('section=new&pipeline_id=' . $pipeline) : '';
		$data['stages_url'] = $data['stages_url'] ? $this->url('section=stages&pipeline_id=' . $pipeline) : '';
		$data['can_move'] = $this->canMove($role);
		$data['can_edit_stages'] = $this->user->hasPermission('modify', self::ROUTE);
		$data['stage_deal_url'] = $this->url('section=deal&deal_id=');
		$stage = $this->id($this->request->get['stage_id'] ?? null);
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			try {
				if ($board && $data['can_move']) {
					$post = $this->request->post;
					$crm->moveStage($role, $pipeline, $this->id($post['deal'] ?? null), $this->id($post['from'] ?? null),
						$this->id($post['to'] ?? null), $this->id($post['reason'] ?? null));
					$this->session->data['np_crm_saved'] = 'Этап сделки изменён.';
					$this->response->redirect($data['board_url']);
					return;
				}
				if (!$board && $data['can_edit_stages']) {
					$crm->saveStage($role, $pipeline, $stage, $this->request->post);
					$this->session->data['np_crm_saved'] = 'Настройки этапа сохранены.';
					$this->response->redirect($data['stages_url']);
					return;
				}
				$this->fail('403 Forbidden', 'У вашей роли нет прав редактирования.');
				return;
			} catch (InvalidArgumentException $exception) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $exception->getMessage();
			}
		}
		if ($board) {
			$data['stages'] = $crm->board($role, $pipeline);
			$data['lost_reasons'] = $crm->lostReasons($pipeline);
			$this->document->addScript('view/javascript/np-crm-board.js');
		} else {
			require_once DIR_SYSTEM . 'library/np/crmstage.php';
			$data['requirements'] = CrmStage::REQUIREMENTS;
			$data['stages'] = array_column($crm->pipelineStages($pipeline), null, 'stage_id');
			$data['editing_stage'] = $data['stages'][$stage] ?? array();
			$data['required_fields'] = json_decode($data['editing_stage']['required_fields'] ?? '[]', true) ?? array();
			$data['stage_action'] = $data['stages_url'] . ($stage ? '&stage_id=' . $stage : '');
		}
		$this->render($data);
	}

	private function leadRouting(array $data): void {
		require_once DIR_SYSTEM . 'library/np/leadrouting.php';
		require_once DIR_SYSTEM . 'library/np/leadregistry.php';
		$data['lead_types'] = LeadRegistry::TYPES;
		$data['routing_modes'] = LeadRouting::MODES;
		$data['routing_stages'] = LeadRouting::stageOptions($this->db, DB_PREFIX);
		$data['routing_managers'] = LeadRouting::managers($this->db, (array)$this->config->get('module_np_crm_groups'));
		$data['routing_districts'] = LeadRouting::districts($this->db, DB_PREFIX);
		$data['routing'] = LeadRouting::load($this->db, DB_PREFIX);
		$data['lead_channels'] = LeadRegistry::CHANNELS;
		$data['test_stations'] = array_column($this->db->query("SELECT station_id, CONCAT(name, ' · ', line_name) AS label
			FROM `" . DB_PREFIX . "np_metro_station` WHERE active = 1 ORDER BY name, station_id")->rows, 'label', 'station_id');
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			if (($this->request->post['operation'] ?? '') === 'test') {
				$this->testLeadRouting($data);
				return;
			}
			try {
				$rules = LeadRouting::validate($this->request->post, $data['lead_types'], $data['routing_stages'],
					$data['routing_managers'], $data['routing_districts']);
				LeadRouting::save($this->db, DB_PREFIX, $rules, (int)$this->user->getId());
				$this->session->data['np_crm_saved'] = 'Распределение заявок сохранено.';
				$this->response->redirect($data['lead_routing_url']);
				return;
			} catch (InvalidArgumentException $e) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $e->getMessage();
			}
		}
		$this->render($data);
	}

	private function testLeadRouting(array $data): void {
		$type = $this->request->post['test_type'] ?? '';
		$rawStation = $this->request->post['test_station'] ?? '0';
		$station = $this->id($rawStation);
		if (!is_string($type) || !isset($data['lead_types'][$type])
			|| ($rawStation !== '0' && ($type !== 'zamer' || !isset($data['test_stations'][$station])))) {
			$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
			$data['routing_test_error'] = 'Выберите тип заявки. Станцию можно выбрать для заявки на замер.';
		} else {
			require_once DIR_SYSTEM . 'library/np/leadqueue.php';
			$data['test_type'] = $type;
			$data['test_station'] = $station;
			try {
				$queue = new LeadQueue($this->db, DB_PREFIX, $this->config);
				$data['routing_test'] = $queue->testInquiry($type, $station);
			} catch (Throwable $e) {
				$this->log->write('np crm: test inquiry failed');
				$this->response->addHeader('HTTP/1.1 500 Internal Server Error');
				$data['routing_test_error'] = 'Проверка заявки завершилась ошибкой. Проверьте начальный этап и правила распределения.';
			}
		}
		$this->render($data);
	}

	private function leadRegistry(array $data, string $role, bool $supervisor, DateTimeImmutable $today): void {
		require_once DIR_SYSTEM . 'library/np/leadregistry.php';
		$crm = $this->model_extension_module_np_crm;
		$data['lead_types'] = LeadRegistry::TYPES;
		$data['delivery_statuses'] = LeadRegistry::DELIVERY;
		$data['lead_channels'] = LeadRegistry::CHANNELS;
		$method = $this->request->server['REQUEST_METHOD'] ?? 'GET';
		if ($data['mode'] === 'lead') {
			$id = $this->id($this->request->get['lead_id'] ?? null);
			$data['can_retry'] = $supervisor && $this->user->hasPermission('modify', self::ROUTE);
			$data['lead_action'] = $this->url('section=lead&lead_id=' . $id);
			if ($method === 'POST') {
				if (!$data['can_retry']) {
					$this->fail('403 Forbidden', 'Повтор доставки доступен руководителю и администратору.');
					return;
				}
				if ($crm->retryLeadDelivery($role, $id, $this->id($this->request->post['queue_id'] ?? null))) {
					$this->session->data['np_crm_saved'] = 'Канал снова в очереди.';
					$this->response->redirect($data['lead_action']);
					return;
				}
				$this->response->addHeader('HTTP/1.1 409 Conflict');
				$data['error'] = 'Канал недоступен для повтора. Обновите заявку и проверьте его статус.';
			}
			$data['lead'] = $crm->leadDetail($role, $id);
			if (!$data['lead']) {
				$this->fail('404 Not Found', 'Заявка недоступна.');
				return;
			}
			$data['lead_deal_url'] = $data['lead']['deal_id'] ? $this->url('section=deal&deal_id=' . (int)$data['lead']['deal_id']) : '';
			$this->render($data);
			return;
		}

		$export = $data['mode'] === 'lead_export';
		if ($export && $method !== 'POST') {
			$this->response->addHeader('Allow: POST');
			$this->fail('405 Method Not Allowed', 'Запустите выгрузку из реестра заявок.');
			return;
		}
		$get = $this->request->get;
		$zone = $today->getTimezone();
		$from = $this->date($get['from'] ?? $today->modify('-29 days')->format('Y-m-d'), 'Y-m-d', $zone);
		$through = $this->date($get['through'] ?? $today->format('Y-m-d'), 'Y-m-d', $zone);
		$filters = array(
			'manager' => $supervisor ? $this->id($get['manager'] ?? null) : 0,
			'source' => is_string($get['source'] ?? null) ? mb_substr(html_entity_decode($get['source'], ENT_QUOTES, 'UTF-8'), 0, 255) : '',
		);
		foreach (array('type' => LeadRegistry::TYPES, 'channel' => LeadRegistry::CHANNELS,
			'delivery' => LeadRegistry::DELIVERY, 'spam' => array('0' => true, '1' => true)) as $key => $values) {
			$value = $get[$key] ?? '';
			$filters[$key] = is_string($value) && isset($values[$value]) ? $value : '';
		}
		$data['leader_view'] = $supervisor;
		$data['lead_filters'] = array('from' => $from ? $from->format('Y-m-d') : '',
			'through' => $through ? $through->format('Y-m-d') : '') + $filters;
		if (!$from || !$through || $from > $through || $through > $from->modify('+365 days')) {
			$data['error'] = 'Выберите период до 366 дней включительно.';
			if ($export) {
				$this->fail('422 Unprocessable Entity', $data['error']);
			} else {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$this->render($data);
			}
			return;
		}

		$utc = new DateTimeZone('UTC');
		$filters['start'] = $from->setTimezone($utc);
		$filters['end'] = $through->modify('+1 day')->setTimezone($utc);
		if ($export) {
			$this->exportLeadRows($crm, $role, $filters);
			return;
		}
		$query = http_build_query($data['lead_filters'], '', '&', PHP_QUERY_RFC3986);
		$data['lead_export'] = $supervisor ? $this->url('section=lead_export&' . $query) : '';
		$page = min(100000, max(1, $this->id($get['page'] ?? null)));
		$data['leads'] = $crm->leadRows($role, $filters, 51, ($page - 1) * 50);
		if (count($data['leads']) > 50) {
			array_pop($data['leads']);
			$data['lead_next'] = $this->url('section=leads&' . $query . '&page=' . ($page + 1));
		}
		if ($page > 1) {
			$data['lead_previous'] = $this->url('section=leads&' . $query . '&page=' . ($page - 1));
		}
		foreach ($data['leads'] as &$lead) {
			$lead['href'] = $this->url('section=lead&lead_id=' . (int)$lead['lead_id']);
		}
		unset($lead);
		$this->render($data);
	}

	private function exportLeadRows($crm, string $role, array $filters): void {
		$format = $this->request->post['format'] ?? '';
		if (!in_array($format, array('csv', 'xlsx'), true)) {
			$this->fail('400 Bad Request', 'Выберите формат CSV или XLSX.');
			return;
		}
		$rows = $crm->leadRows($role, $filters, 5001);
		if (count($rows) > 5000) {
			$this->fail('422 Unprocessable Entity', 'Сузьте период. Один файл содержит до 5 000 заявок.');
			return;
		}
		require_once DIR_SYSTEM . 'library/np/dealexport.php';
		$columns = LeadRegistry::EXPORT_COLUMNS;
		$numeric = LeadRegistry::EXPORT_NUMERIC;
		$output = $format === 'csv' ? Np\DealExport::csv($rows, $columns, $numeric)
			: Np\DealExport::xlsx($rows, $columns, $numeric, 'Заявки');
		$type = $format === 'csv' ? 'text/csv; charset=UTF-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
		$crm->auditLeadExport($format, count($rows));
		$this->exportResponse($output, $type, 'leads.' . $format);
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
		if (!in_array($format, array('csv', 'xlsx', 'metrika'), true) || !$pipeline
				|| !in_array($pipeline, array_map('intval', array_column($crm->pipelines(), 'pipeline_id')), true)) {
			$this->fail('400 Bad Request', 'Выберите воронку и формат выгрузки.');
			return;
		}
		if ($format === 'metrika') {
			$this->exportConversions($crm, $role, $pipeline);
			return;
		}
		require_once DIR_SYSTEM . 'library/np/dealexport.php';
		$rows = $crm->exportRows($role, $pipeline);
		$output = $format === 'csv' ? Np\DealExport::csv($rows) : Np\DealExport::xlsx($rows);
		$crm->auditExport($role, $pipeline, $format);
		$type = $format === 'csv' ? 'text/csv; charset=UTF-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
		$this->exportResponse($output, $type, 'deals-' . $pipeline . '.' . $format);
	}

	private function exportConversions($crm, string $role, int $pipeline): void {
		require_once DIR_SYSTEM . 'library/np/crmconversions.php';
		$kind = $this->request->post['identifier'] ?? '';
		$tz = new DateTimeZone('Europe/Moscow');
		$today = new DateTimeImmutable('today', $tz);
		$from = $this->date($this->request->post['from'] ?? '', 'Y-m-d', $tz);
		$through = $this->date($this->request->post['through'] ?? '', 'Y-m-d', $tz);
		if (!is_string($kind) || !isset(CrmConversions::IDENTIFIERS[$kind]) || !$from || !$through
			|| $from > $through || $through > $today || $through > $from->modify('+20 days')) {
			$this->fail('400 Bad Request', 'Выберите тип идентификатора и период конверсий до 21 дня включительно.');
			return;
		}
		$rows = $crm->offlineConversions($role, $pipeline, $kind, $from, $through);
		$crm->auditExport($role, $pipeline, 'metrika_' . $kind);
		$this->exportResponse(CrmConversions::csv($kind, $rows), 'text/csv; charset=UTF-8', 'metrika-' . $kind . '.csv');
	}

	private function exportResponse(string $output, string $type, string $filename): void {
		$this->response->addHeader('Content-Type: ' . $type);
		$this->response->addHeader('Content-Disposition: attachment; filename="' . $filename . '"');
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
		if (($post['action'] ?? '') === 'note') {
			$note = is_string($post['note'] ?? null) ? html_entity_decode($post['note'], ENT_QUOTES, 'UTF-8') : '';
			$key = $post['note_key'] ?? '';
			if ($data['can_add_note'] && $crm->addNote($role, $id, $note, $key)) {
				$this->session->data['np_crm_saved'] = 'Комментарий добавлен.';
				return true;
			}
			$data['note'] = mb_substr($note, 0, 1000);
			$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
			$data['error'] = 'Комментарий не сохранён. Проверьте права и длину текста до 1 000 символов.';
			return false;
		}
		if (in_array($post['action'] ?? '', array('task_add', 'task_status'), true)) {
			if ($this->canMove($role)) {
				if ($post['action'] === 'task_add') {
					$due = $this->date($post['due_at'] ?? '', 'Y-m-d\TH:i', $today->getTimezone());
					$type = $post['type'] ?? '';
					$assignee = $this->id($post['assignee'] ?? $this->user->getId());
					if ($due && $due->format('Y') >= '2000' && is_string($type) && $crm->createTask($role, $id, $type, $due, $assignee)) {
						$this->session->data['np_crm_saved'] = 'Задача сохранена.';
						return true;
					}
				} else {
					$status = $post['status'] ?? '';
					if (is_string($status) && $crm->finishTask($role, $id, $this->id($post['task_id'] ?? null), $status)) {
						$this->session->data['np_crm_saved'] = 'Статус задачи сохранён.';
						return true;
					}
				}
			}
			$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
			$data['error'] = 'Задача не сохранена. Проверьте права, тип, срок и исполнителя.';
			return false;
		}
		if (in_array($post['action'] ?? '', array('document_create', 'document_status'), true)) {
			try {
				if ($post['action'] === 'document_create') {
					$crm->createDocument($role, $id, $post);
					$this->session->data['np_crm_saved'] = 'PDF создан.';
				} else {
					$crm->setDocumentStatus($role, (int)$data['deal']['pipeline_id'], $id,
						$this->id($post['document_id'] ?? null), $post['status'] ?? '');
					$this->session->data['np_crm_saved'] = 'Статус документа сохранён.';
				}
				return true;
			} catch (InvalidArgumentException $exception) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $exception->getMessage();
				return false;
			} catch (Throwable $exception) {
				$this->response->addHeader('HTTP/1.1 500 Internal Server Error');
				$this->log->write('CRM document operation failed (' . get_class($exception) . ')');
				$data['error'] = 'Документ не сохранён. Проверьте хранилище и конфигурацию PDF.';
				return false;
			}
		}
		if (($post['action'] ?? '') === 'payment') {
			try {
				$crm->savePayment($role, (int)$data['deal']['pipeline_id'], $id, $post);
				$this->session->data['np_crm_saved'] = 'Платёж сохранён.';
				return true;
			} catch (InvalidArgumentException $exception) {
				$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
				$data['error'] = $exception->getMessage();
				return false;
			}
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
		if (($post['action'] ?? '') === 'stage_details') {
			try {
				if (!$data['can_edit_stage_details'] || !is_array($post['details'] ?? null)) {
					throw new InvalidArgumentException('Данные можно изменить только в доступной открытой сделке.');
				}
				$crm->saveStageDetails($role, $id, $post['details']);
				$this->session->data['np_crm_saved'] = 'Данные этапа сохранены.';
				return true;
			} catch (InvalidArgumentException $exception) {
				$data['error'] = $exception->getMessage();
				return false;
			}
		}
		$start = $this->date($post['starts'] ?? '', 'Y-m-d\TH:i', $today->getTimezone());
		if (($post['action'] ?? '') === 'book' && $start && $start >= $today
				&& $crm->book($role, $id, $this->id($post['assignee'] ?? null), $post['type'] ?? null,
					$start, $this->id($post['duration'] ?? null), $this->id($post['crew'] ?? null))) {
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
		$data['first_call_email'] = (string)$this->config->get('module_np_crm_first_call_email');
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
		$email = $this->request->post['first_call_email'] ?? $data['first_call_email'];
		if (!is_string($email) || (trim($email) !== '' && !filter_var(trim($email), FILTER_VALIDATE_EMAIL))) {
			$data['error'] = 'Укажите действительный адрес руководителя продаж.';
			return;
		}
		$data['first_call_email'] = trim($email);
		$this->model_setting_setting->editSetting('module_np_crm', array(
			'module_np_crm_groups' => $mapping, 'module_np_crm_first_call_email' => $data['first_call_email']
		));
		$data['mapping'] = $mapping;
		$this->session->data['np_crm_saved'] = 'Настройки CRM сохранены.';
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
