<?php
use Np\Landing;

class ControllerInformationNpLanding extends Controller {
	const ROUTE = 'information/np_landing';

	public function route(&$route) {
		if ($route === 'error/not_found' && $this->published()) {
			$this->request->get['route'] = $route = self::ROUTE;
		}
	}

	private function base(): string {
		return rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
	}

	private function published(): array {
		require_once DIR_SYSTEM . 'library/np/landing.php';
		$uri = explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0];
		$root = parse_url($this->base(), PHP_URL_PATH) ?: '/';
		$slug = '/' . rtrim(substr($uri, strlen($root)), '/') . '/';
		if (strpos($uri, $root) !== 0 || !Landing::type($slug)
			|| !in_array($this->request->server['REQUEST_METHOD'], array('GET', 'HEAD'), true)) {
			return array();
		}
		return $this->db->query("SELECT * FROM `" . DB_PREFIX . "np_landing` WHERE slug = '" . $this->db->escape($slug) . "' AND status = 1")->row;
	}

	public function index() {
		$page = $this->published();
		if (!$page) {
			return new Action('error/not_found');
		}
		$canonical = $this->base() . ltrim($page['slug'], '/');
		if (explode('?', $this->request->server['REQUEST_URI'], 2)[0] !== parse_url($canonical, PHP_URL_PATH)) {
			$params = $this->request->get;
			unset($params['route'], $params['_route_']);
			return $this->response->redirect($canonical . ($params ? '?' . http_build_query($params) : ''), 301);
		}
		$this->document->setTitle($page['meta_title']);
		$this->document->setDescription($page['meta_description']);
		$this->document->setRobots($page['robots']);
		$this->document->addLink($canonical, 'canonical');
		$this->response->addHeader('Cache-Control: no-cache');
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'breadcrumbs' => array(
				array('text' => 'Главная', 'href' => $this->base()),
				array('text' => $page['title'], 'href' => $canonical)
			),
			'page' => $page, 'blocks' => json_decode($page['content'], true), 'home' => $this->base(),
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer')
		)));
	}
}
