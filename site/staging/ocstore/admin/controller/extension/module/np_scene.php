<?php
class ControllerExtensionModuleNpScene extends Controller {
	const ROUTE = 'extension/module/np_scene';

	public function install() {
		$this->load->model('user/user_group');
		$this->model_user_user_group->addPermission($this->user->getGroupId(), 'access', self::ROUTE);
		$this->model_user_user_group->addPermission($this->user->getGroupId(), 'modify', self::ROUTE);
	}

	public function index() {
		$this->load->language(self::ROUTE);
		$this->document->setTitle($this->language->get('heading_title'));
		$token = 'user_token=' . $this->session->data['user_token'];
		$data = array('heading_title' => $this->language->get('heading_title'));
		$data['action'] = $this->url->link(self::ROUTE, $token, true);
		$data['error'] = '';
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			if (!$this->user->hasPermission('modify', self::ROUTE)) {
				$data['error'] = 'У вашей роли нет права менять точки и прайс.';
			} elseif (!$this->save($this->request->post)) {
				$data['error'] = 'Заполните текст и проверьте значения позиции или цены.';
			} else {
				$this->session->data['np_scene_saved'] = true;
				$this->response->redirect($data['action']);
				return;
			}
		}
		$data['success'] = $this->session->data['np_scene_saved'] ?? false;
		unset($this->session->data['np_scene_saved']);
		$data['hotspots'] = $this->db->query("SELECT hotspot_id, code, title, text, pos_left, pos_top
			FROM `" . DB_PREFIX . "np_ceiling3d_hotspot` WHERE scene = 'main' AND active = 1 ORDER BY sort, code")->rows;
		$data['prices'] = $this->db->query("SELECT price_id, title, group_code, tier_min_area, unit, price
			FROM `" . DB_PREFIX . "np_calc_price` WHERE active = 1 AND group_code IN ('canvas','install','profile','insert','item')
			ORDER BY group_code, code, tier_min_area DESC")->rows;
		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');
		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	private function save(array $post) {
		$id = filter_var($post['id'] ?? '', FILTER_VALIDATE_INT, array('options' => array('min_range' => 1)));
		if (!$id) {
			return false;
		}
		if (($post['edit'] ?? '') === 'hotspot') {
			$title = $this->readText($post['title'] ?? null, 191);
			$body = $this->readText($post['text'] ?? null, 2000);
			$left = $this->decimal($post['left'] ?? null, 100);
			$top = $this->decimal($post['top'] ?? null, 100);
			if ($title === '' || $body === '' || $left === null || $top === null) {
				return false;
			}
			$this->db->query("UPDATE `" . DB_PREFIX . "np_ceiling3d_hotspot` SET title = '$title', text = '$body',
				pos_left = $left, pos_top = $top WHERE hotspot_id = $id AND scene = 'main' AND active = 1");
			return true;
		}
		$price = $this->decimal($post['price'] ?? null, 9999999.99);
		if (($post['edit'] ?? '') !== 'price' || $price === null || (float)$price <= 0) {
			return false;
		}
		$this->db->query("UPDATE `" . DB_PREFIX . "np_calc_price` SET price = $price
			WHERE price_id = $id AND active = 1 AND group_code IN ('canvas','install','profile','insert','item')");
		return true;
	}

	private function readText($value, $max) {
		$text = is_string($value) ? trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8')) : '';
		return mb_strlen($text, 'UTF-8') <= $max ? $this->db->escape($text) : '';
	}

	private function decimal($value, $max) {
		return is_string($value) && preg_match('/^\d{1,7}(?:\.\d{1,2})?$/D', $value) && (float)$value <= $max
			? $value : null;
	}
}
