<?php

use Np\Portfolio;
use Np\Review;

class ControllerExtensionModuleNpPortfolio extends Controller {
	const ROUTE = 'extension/module/np_portfolio';

	public function install() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->uninstall();
			$this->model_setting_event->addEvent('np_portfolio_menu', 'admin/view/common/column_left/before', 'event/np_portfolio/menu');
		}
	}

	public function uninstall() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->load->model('setting/event');
			$this->model_setting_event->deleteEventByCode('np_portfolio_menu');
		}
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/portfolio.php';
		require_once DIR_SYSTEM . 'library/np/review.php';
		require_once DIR_SYSTEM . 'library/np/photo.php';
		$this->load->model(self::ROUTE);
		$model = $this->model_extension_module_np_portfolio;
		$this->load->language(self::ROUTE);
		$heading = $this->language->get('heading_title');
		$this->document->setTitle($heading);
		$this->document->addScript('view/javascript/np-portfolio.js');
		$token = $this->session->data['user_token'];
		$link = function (array $query = array()) use ($token): string {
			return $this->url->link(self::ROUTE, http_build_query(array('user_token' => $token) + $query), true);
		};
		$edit = array_key_exists('project_id', $this->request->get);
		$id = Review::id($this->request->get, 'project_id');
		$project = $id ? $model->getProject($id) : array();
		$images = $project ? $model->images($id) : array();
		if (isset($this->request->get['photo'])) {
			return $this->photo($images, Review::id($this->request->get, 'photo'));
		}
		$choices = $edit ? Portfolio::choices($this->db, $this->config) : array();
		$canEdit = $this->user->hasPermission('modify', self::ROUTE);
		$error = $id && !$project ? 'Проект не найден.' : '';
		$notice = $this->session->data['np_portfolio_notice'] ?? '';
		unset($this->session->data['np_portfolio_notice']);
		$relations = $project ? $model->relations($id) : array();
		$preset = json_decode($project['calc_preset'] ?? '', true) ?: array();
		$estimate = json_decode($project['estimate'] ?? '', true);
		$project['estimate'] = is_string($estimate) ? $estimate : '';
		$project['estimate_consent'] = $project['estimate'] !== '';
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST' && $error === '') {
			$post = $this->request->post;
			try {
				if (!$edit || !$canEdit) {
					throw new InvalidArgumentException('У вашей роли нет прав редактирования.');
				}
				$operation = Review::field($post, 'operation');
				if ($operation === 'delete' && $id && Review::field($post, 'confirm_delete') === '1') {
					$model->deleteDraft($id);
					$this->session->data['np_portfolio_notice'] = 'Проект удалён.';
					return $this->response->redirect($link());
				}
				if ($operation !== 'save') {
					throw new InvalidArgumentException('Выберите действие. Для удаления установите подтверждение.');
				}
				$id = $model->save($id, $post, $this->request->files['photos'] ?? array(), $choices);
				$this->session->data['np_portfolio_notice'] = 'Проект сохранён.';
				return $this->response->redirect($link(array('project_id' => $id)));
			} catch (InvalidArgumentException $exception) {
				$error = $exception->getMessage();
			} catch (Throwable $exception) {
				$this->log->write('np portfolio: project update failed');
				$error = 'Проект не сохранился. Проверьте поля и фотографии.';
			}
			if (($post['operation'] ?? '') === 'save' && $canEdit) {
				foreach (array('h1', 'title', 'meta_title', 'meta_description', 'completed_at', 'region_id', 'address_district',
					'area_m2', 'price_total', 'duration_days', 'sort', 'status', 'show_on_home', 'task_text', 'solution_text',
					'materials', 'video_url', 'estimate', 'estimate_consent') as $key) {
					$project[$key] = Review::field($post, $key);
				}
				if (!$id) {
					$project['slug'] = Review::field($post, 'slug');
				}
				foreach (Portfolio::RELATIONS as $key => $entity) {
					$relations[$entity] = is_array($post[$key] ?? null) ? array_filter($post[$key], 'is_string') : array();
				}
				$preset = Portfolio::preset(is_array($post['calc'] ?? null) ? $post['calc'] : array());
			}
		}
		foreach ($images as &$image) {
			$image['url'] = $link(array('project_id' => $id, 'photo' => $image['image_id']));
		}
		unset($image);
		$page = max(1, min(999999, Review::id($this->request->get, 'project_page')));
		$list = $edit ? array() : $model->listProjects($page);
		$projects = array_slice($list, 0, 20);
		foreach ($projects as &$entry) {
			$entry['url'] = $link(array('project_id' => $entry['project_id']));
		}
		unset($entry);
		$public = rtrim(HTTPS_CATALOG ?: HTTP_CATALOG, '/') . '/' . Portfolio::PATH;
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'header' => $this->load->controller('common/header'), 'column_left' => $this->load->controller('common/column_left'),
			'footer' => $this->load->controller('common/footer'), 'heading_title' => $heading,
			'id' => $id, 'edit' => $edit && (!$id || isset($project['project_id'])), 'can_edit' => $canEdit,
			'error' => $error, 'notice' => $notice, 'project' => $project, 'projects' => $projects, 'images' => $images,
			'choices' => $choices, 'relations' => $relations, 'relation_keys' => Portfolio::RELATIONS, 'filters' => Portfolio::FILTERS,
			'kinds' => Portfolio::IMAGE_KINDS, 'preset' => $preset, 'calc_choices' => Portfolio::CALC_OPTIONS, 'calc_numbers' => Portfolio::CALC_NUMBERS,
			'list' => $link(), 'new' => $link(array('project_id' => 0)), 'action' => $link(array('project_id' => $id)),
			'public' => $public . ($id && isset($project['slug']) ? $project['slug'] . '/' : ''),
			'previous' => $page > 1 ? $link(array('project_page' => $page - 1)) : '',
			'next' => count($list) > 20 ? $link(array('project_page' => $page + 1)) : ''
		)));
	}

	private function photo(array $images, int $id) {
		$row = array_column($images, null, 'image_id')[$id] ?? array();
		$file = $row['image'] ?? '';
		$contents = Portfolio::file($file) ? @file_get_contents(Portfolio::photoPath('thumb-' . $file)) : false;
		$this->response->addHeader('Cache-Control: private, no-store');
		if ($contents === false) {
			$this->response->addHeader('HTTP/1.1 404 Not Found');
			$this->response->setOutput('Фото не найдено.');
			return;
		}
		$this->response->addHeader('Content-Type: image/webp');
		$this->response->addHeader('X-Content-Type-Options: nosniff');
		$this->response->setOutput($contents);
	}
}
