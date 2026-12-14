<?php

use Np\Promo;

class ControllerInformationNpPromo extends Controller {
	const ROUTE = 'information/np_promo';

	public function route(&$route) {
		if (preg_match('#\Aakcii(?:/[a-z0-9-]+)?\z#i', $this->path())) {
			$this->request->get['route'] = $route = self::ROUTE;
		}
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/promo.php';
		$base = $this->base();
		$catalog = $base . Promo::PATH;
		$path = strtolower($this->path());
		$slug = strpos($path, Promo::PATH) === 0 ? substr($path, strlen(Promo::PATH)) : '';
		$active = Promo::active($this->db, DB_PREFIX);
		$promo = $active[$slug] ?? array();
		if (!in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)) {
			return $this->notFound($catalog);
		}
		if ($path !== 'akcii' && !$promo) {
			$expired = array();
			if (Promo::slug($slug)) {
				$safe = $this->db->escape($slug);
				$today = Promo::today();
				$expired = $this->db->query("SELECT repeatable FROM `" . DB_PREFIX . "np_promo`
					WHERE slug = '$safe' AND status = 1 AND date_end < '$today'")->row;
			}
			if (!empty($expired['repeatable'])) {
				$this->response->addHeader('Cache-Control: no-cache');
				return $this->redirectPath($catalog);
			}
			return $this->notFound($catalog, (bool)$expired);
		}
		$canonical = $promo ? $catalog . $slug . '/' : $catalog;
		$uri = explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0];
		if ($uri !== parse_url($canonical, PHP_URL_PATH)) {
			return $this->redirectPath($canonical);
		}
		$title = $promo['title'] ?? 'Акции';
		$this->document->setTitle($title);
		$this->document->setDescription($promo ? mb_substr($promo['conditions'], 0, 170) : 'Действующие акции на натяжные потолки.');
		$this->document->addLink($canonical, 'canonical');
		if (!$active) {
			$this->document->setRobots('noindex,follow');
		}
		$this->response->addHeader('Cache-Control: no-cache');
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'title' => $title, 'promo' => $promo ? $this->presentation($promo) : array(),
			'promos' => $promo ? array() : array_map(array($this, 'presentation'), $active),
			'home' => $base, 'catalog' => $catalog,
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer'),
			'np_seo_graph' => $promo ? json_encode(array('@context' => 'https://schema.org',
				'@graph' => array(Promo::offer($promo, $canonical))), JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : ''
		)));
	}

	public function featured(&$route, &$data) {
		require_once DIR_SYSTEM . 'library/np/promo.php';
		$id = (int)($this->request->get['information_id'] ?? 0);
		if ($route !== 'common/home' && !isset(Promo::LANDINGS[$id])) {
			return;
		}
		$active = Promo::active($this->db, DB_PREFIX);
		if ($route === 'common/home') {
			foreach ($active as $promo) {
				if ((int)$promo['show_on_home'] === 1) {
					$data['np_home_promo'] = $this->presentation($promo);
					break;
				}
			}
		} else {
			$data['np_landing_promos'] = array_map(array($this, 'presentation'), Promo::forLanding($active, $id));
		}
	}

	private function presentation(array $promo): array {
		$banner = (string)($promo['banner'] ?? '');
		return array(
			'title' => $promo['title'], 'conditions' => $promo['conditions'],
			'summary' => mb_strimwidth($promo['conditions'], 0, 320, '…', 'UTF-8'),
			'percent' => $promo['basisPoints'] > 0 ? rtrim(rtrim(number_format($promo['basisPoints'] / 100, 2, ',', ''), '0'), ',') : '',
			'url' => $this->base() . Promo::PATH . $promo['slug'] . '/',
			'image' => Promo::banner($banner) ? $this->base() . 'image/' . $banner : '',
			'end' => $promo['date_end'], 'end_label' => Promo::date($promo['date_end'])->format('d.m.Y'),
			'offer' => Promo::offer($promo, $this->base() . Promo::PATH . $promo['slug'] . '/')
		);
	}

	private function notFound(string $catalog, bool $ended = false) {
		$title = $ended ? 'Акция завершилась' : 'Акция не найдена';
		$this->document->setTitle($title);
		$this->document->setRobots('noindex,follow');
		$this->response->addHeader($ended ? 'HTTP/1.1 410 Gone' : 'HTTP/1.1 404 Not Found');
		$this->response->addHeader('Cache-Control: no-cache');
		$this->response->setOutput($this->load->view('error/not_found', array(
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer'),
			'heading_title' => $title, 'text_error' => $ended
				? 'Посмотрите действующие предложения.' : 'Проверьте адрес и срок действия акции.',
			'continue' => $catalog, 'button_continue' => 'Действующие акции', 'breadcrumbs' => array()
		)));
	}

	private function path(): string {
		$uri = explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0];
		$root = parse_url($this->base(), PHP_URL_PATH) ?: '/';
		return strpos($uri, $root) === 0 ? trim(substr($uri, strlen($root)), '/') : '';
	}

	private function redirectPath(string $canonical) {
		$parameters = $this->request->get;
		unset($parameters['route'], $parameters['_route_']);
		$query = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
		return $this->response->redirect($canonical . ($query === '' ? '' : '?' . $query), 301);
	}

	private function base(): string {
		return rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
	}
}
