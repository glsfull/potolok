<?php

use Np\Promo;
use Np\Review;

class ControllerExtensionModuleNpPromo extends Controller {
	const ROUTE = 'extension/module/np_promo';

	public function install() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->uninstall();
			$this->model_setting_event->addEvent('np_promo_menu', 'admin/view/common/column_left/before', 'event/np_promo/menu');
		}
	}

	public function uninstall() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->load->model('setting/event');
			$this->model_setting_event->deleteEventByCode('np_promo_menu');
		}
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/promo.php';
		require_once DIR_SYSTEM . 'library/np/review.php';
		$this->load->language(self::ROUTE);
		$this->document->setTitle($this->language->get('heading_title'));
		$token = $this->session->data['user_token'];
		$link = function (array $query = array()) use ($token): string {
			return $this->url->link(self::ROUTE, http_build_query(array('user_token' => $token) + $query), true);
		};
		$edit = array_key_exists('promo_id', $this->request->get);
		$id = Review::id($this->request->get, 'promo_id');
		$table = DB_PREFIX . 'np_promo';
		$row = $id ? $this->db->query("SELECT * FROM `$table` WHERE promo_id = $id")->row : array();
		$canEdit = $this->user->hasPermission('modify', self::ROUTE);
		$error = $id && !$row ? 'Акция не найдена.' : '';
		$edit = $edit && $error === '';
		$choices = $edit ? $this->choices() : array();
		$fields = $row;
		$scope = Promo::scopes($row['applies_to'] ?? null) ?: array();
		$selected = $scope['landings'] ?? array();
		$notice = $this->session->data['np_promo_notice'] ?? '';
		unset($this->session->data['np_promo_notice']);
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST' && $edit) {
			$post = $this->request->post;
			try {
				if (!$canEdit) {
					$this->response->addHeader('HTTP/1.1 403 Forbidden');
					throw new InvalidArgumentException('У вашей роли нет прав редактирования.');
				}
				$selected = $this->selection($post, $choices);
				$id = $this->save($id, $post, $selected);
				$this->session->data['np_promo_notice'] = 'Акция сохранена.';
				return $this->response->redirect($link(array('promo_id' => $id)));
			} catch (InvalidArgumentException $exception) {
				$error = $exception->getMessage();
			} catch (Throwable $exception) {
				$this->log->write('np promo: campaign update failed');
				$error = 'Акция не сохранилась. Проверьте поля и уникальность адреса.';
			}
			if ($canEdit) {
				foreach (array('title', 'discount_percent', 'date_start', 'date_end', 'conditions', 'banner', 'sort',
					'status', 'show_on_home', 'repeatable') as $field) {
					$fields[$field] = Review::field($post, $field);
				}
				$fields['slug'] = $row['slug'] ?? Review::field($post, 'slug');
			}
		}

		$rows = array();
		$previous = $next = '';
		if (!$edit) {
			$limit = 30;
			$count = $this->db->query("SELECT COUNT(*) AS total FROM `$table`")->row;
			$last = max(1, (int)ceil($count['total'] / $limit));
			$page = max(1, min($last, Review::id($this->request->get, 'page')));
			$offset = ($page - 1) * $limit;
			$rows = $this->db->query("SELECT promo_id, title, status, date_start, date_end, discount_percent
				FROM `$table` ORDER BY promo_id DESC LIMIT $offset, $limit")->rows;
			foreach ($rows as &$campaign) {
				$campaign['url'] = $link(array('promo_id' => $campaign['promo_id']));
			}
			unset($campaign);
			$previous = $page > 1 ? $link(array('page' => $page - 1)) : '';
			$next = $page < $last ? $link(array('page' => $page + 1)) : '';
		}
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'header' => $this->load->controller('common/header'), 'column_left' => $this->load->controller('common/column_left'),
			'footer' => $this->load->controller('common/footer'), 'heading_title' => $this->language->get('heading_title'),
			'notice' => $notice, 'error' => $error, 'can_edit' => $canEdit, 'edit' => $edit, 'id' => $id,
			'rows' => $rows, 'fields' => $fields, 'choices' => $choices, 'selected' => $selected,
			'has_product_scope' => isset($scope['ceiling_types']) || isset($scope['services']),
			'version' => $row ? $this->version($row) : '',
			'list' => $link(), 'new' => $link(array('promo_id' => 0)),
			'action' => $link(array('promo_id' => $id)), 'previous' => $previous, 'next' => $next
		)));
	}

	private function choices(): array {
		$ids = implode(',', array_keys(Promo::LANDINGS));
		$language = (int)$this->config->get('config_language_id');
		return $this->db->query("SELECT information_id, title FROM `" . DB_PREFIX . "information_description`
			WHERE language_id = $language AND information_id IN ($ids) ORDER BY information_id")->rows;
	}

	private function selection(array $post, array $choices): array {
		$selection = $post['landings'] ?? array();
		if (!is_array($selection) || count($selection) > count($choices)) {
			throw new InvalidArgumentException('Выберите типы потолков и услуги из списка.');
		}
		$allowed = array_map('intval', array_column($choices, 'information_id'));
		$ids = array();
		foreach ($selection as $value) {
			if (!is_string($value) || !ctype_digit($value) || !in_array((int)$value, $allowed, true)) {
				throw new InvalidArgumentException('Выберите типы потолков и услуги из списка.');
			}
			$ids[] = (int)$value;
		}
		return array_values(array_unique($ids));
	}

	private function save(int $id, array $post, array $landings): int {
		$values = array();
		foreach (array('title', 'slug', 'date_start', 'date_end', 'conditions', 'banner') as $field) {
			$values[$field] = Review::field($post, $field);
		}
		if (!Promo::slug($values['slug']) || !preg_match('/\A[^\p{C}]{1,255}\z/u', $values['title'])
			|| $values['conditions'] === '' || !mb_check_encoding($values['conditions'], 'UTF-8')
			|| mb_strlen($values['conditions']) > 5000) {
			throw new InvalidArgumentException('Укажите название, адрес латиницей и условия акции до 5000 символов.');
		}
		if (!Promo::date($values['date_start']) || !Promo::date($values['date_end']) || $values['date_start'] > $values['date_end']) {
			throw new InvalidArgumentException('Укажите даты начала и окончания в правильном порядке.');
		}
		if ($values['banner'] !== '' && (!Promo::banner($values['banner']) || !is_file(DIR_IMAGE . $values['banner']))) {
			throw new InvalidArgumentException('Выберите существующее изображение JPG, PNG или WebP из папки catalog.');
		}
		$percent = str_replace(',', '.', Review::field($post, 'discount_percent'));
		$sort = Review::field($post, 'sort');
		if (!preg_match('/\A[0-9]{1,2}(?:\.[0-9]{1,2})?\z/', $percent) || (float)$percent > 50
			|| !preg_match('/\A[0-9]{1,4}\z/', $sort)) {
			throw new InvalidArgumentException('Допустима скидка до 50% и порядок показа от 0 до 9999.');
		}
		$values['discount_percent'] = number_format((float)$percent, 2, '.', '');
		$values['sort'] = $sort;
		$values['status'] = Review::field($post, 'status') === '1' ? '1' : '0';
		$values['show_on_home'] = Review::field($post, 'show_on_home') === '1' ? '1' : '0';
		$values['repeatable'] = Review::field($post, 'repeatable') === '1' ? '1' : '0';
		$table = DB_PREFIX . 'np_promo';
		$this->db->query('START TRANSACTION');
		try {
			$before = $id ? $this->db->query("SELECT * FROM `$table` WHERE promo_id = $id FOR UPDATE")->row : array();
			if ($id && (!$before || $before['slug'] !== $values['slug']
				|| !hash_equals($this->version($before), Review::field($post, 'version')))) {
				throw new InvalidArgumentException('Карточка изменилась. Откройте её заново и повторите правку.');
			}
			$scope = Promo::scopes($before['applies_to'] ?? null);
			if ($scope === null) {
				throw new InvalidArgumentException('В карточке есть некорректные связи.');
			}
			$scope['landings'] = $landings;
			$values['applies_to'] = json_encode(array_filter($scope) ?: new stdClass(), JSON_THROW_ON_ERROR);
			$set = array();
			foreach ($values as $field => $value) {
				$set[] = "`$field` = '" . $this->db->escape($value) . "'";
			}
			$assignments = implode(', ', $set);
			$action = $id ? 'update' : 'create';
			if ($id) {
				$this->db->query("UPDATE `$table` SET $assignments WHERE promo_id = $id");
			} else {
				$this->db->query("INSERT INTO `$table` SET $assignments");
				$id = (int)$this->db->getLastId();
			}
			$changes = array();
			foreach (array_diff_key($values, array_flip(array('title', 'conditions', 'banner'))) as $field => $value) {
				if (($before[$field] ?? null) !== $value) {
					$changes[$field] = array($before[$field] ?? null, $value);
				}
			}
			$user = (int)$this->user->getId();
			$json = $this->db->escape(json_encode($changes, JSON_THROW_ON_ERROR));
			$this->db->query("INSERT INTO `" . DB_PREFIX . "np_audit_log` SET user_id = $user, module = 'np_promo',
				entity_type = 'promo', entity_id = $id, action = '$action', changes = '$json'");
			$this->db->query('COMMIT');
			return $id;
		} catch (Throwable $exception) {
			$this->db->query('ROLLBACK');
			throw $exception;
		}
	}

	private function version(array $row): string {
		return hash('sha256', serialize($row));
	}
}
