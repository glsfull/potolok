<?php

use Np\Portfolio;
use Np\Review;

class ControllerInformationNpPortfolio extends Controller {
	const ROUTE = 'information/np_portfolio';

	public function route(&$route) {
		if (preg_match('#\Aportfolio(?:/[a-z0-9-]+|/page/[1-9][0-9]{0,8})?\z#i', $this->path())) {
			$this->request->get['route'] = $route = self::ROUTE;
		}
	}

	public function index() {
		$this->setup();
		$method = $this->request->server['REQUEST_METHOD'] ?? '';
		if (!in_array($method, array('GET', 'HEAD'), true)) {
			return $this->notFound();
		}
		$parts = explode('/', strtolower($this->path()));
		$slug = count($parts) === 2 ? $parts[1] : '';
		$page = count($parts) === 3 ? (int)$parts[2] : 1;
		if ($parts[0] !== 'portfolio' || ($slug !== '' && !Portfolio::slug($slug))) {
			return $this->notFound();
		}
		$base = $this->base();
		$catalog = $base . Portfolio::PATH;
		$choices = $this->model_catalog_np_portfolio->choices();
		$breadcrumbs = array(array('name' => 'Главная', 'url' => $base), array('name' => 'Портфолио', 'url' => $catalog));
		if ($slug !== '') {
			$project = $this->model_catalog_np_portfolio->project($slug);
			if (!$project) {
				return $this->notFound();
			}
			$canonical = $catalog . $slug . '/';
			if (!$this->hasPath($canonical)) {
				return $this->redirectPath($canonical);
			}
			$breadcrumbs[] = array('name' => $project['title'], 'url' => $canonical);
			return $this->detail($project, $canonical, $breadcrumbs, $choices);
		}

		$url = $page > 1 ? $catalog . 'page/' . $page . '/' : $catalog;
		if (!$this->hasPath($url)) {
			return $this->redirectPath($url);
		}
		$selected = Portfolio::filter($this->request->get, $choices);
		$filtered = (bool)array_intersect_key($this->request->get, Portfolio::FILTERS);
		$projects = $this->model_catalog_np_portfolio->catalog($selected, $choices, $page);
		if ($page > 1 && !$projects) {
			return $this->notFound();
		}
		$next = count($projects) > Portfolio::PAGE_SIZE;
		$projects = $this->galleryCards(array_slice($projects, 0, Portfolio::PAGE_SIZE));
		$canonical = $filtered ? $catalog : $url;
		if ($page > 1 && !$filtered) {
			$breadcrumbs[] = array('name' => 'Страница ' . $page, 'url' => $canonical);
		}
		$query = array_map(static function ($options) { return implode(',', $options); }, $selected);
		$pagination = static function (int $number) use ($catalog, $query): string {
			return $catalog . ($number > 1 ? 'page/' . $number . '/' : '')
				. ($query ? '?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986) : '');
		};
		$this->document->setTitle('Портфолио натяжных потолков' . ($page > 1 ? ' — страница ' . $page : ''));
		$this->document->setDescription('Фотографии работ, параметры и решения для натяжных потолков.');
		if ($filtered || !$projects) {
			$this->document->setRobots('noindex,follow');
		}
		$this->render('information/np_portfolio', $canonical, $breadcrumbs, array(
			'@type' => 'CollectionPage', 'url' => $canonical, 'name' => 'Портфолио натяжных потолков',
		), array(
			'catalog' => $catalog, 'projects' => $projects, 'filters' => Portfolio::FILTERS, 'choices' => $choices,
			'selected' => $selected, 'filtered' => $filtered, 'page' => $page,
			'previous' => $page > 1 ? $pagination($page - 1) : '', 'next' => $next ? $pagination($page + 1) : ''
		));
	}

	public function photo() {
		$this->setup();
		$id = Review::id($this->request->get, 'image_id');
		$file = $this->model_catalog_np_portfolio->photo($id)['image'] ?? '';
		$path = Portfolio::file($file) ? Portfolio::photoPath($file) : '';
		if (($this->request->get['size'] ?? '') === 'thumb' && $path !== '') {
			$thumb = Portfolio::photoPath('thumb-' . $file);
			$path = is_file($thumb) ? $thumb : $path;
		}
		$contents = $path !== '' ? @file_get_contents($path) : false;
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

	public function featured(&$route, &$data) {
		$id = $route === 'common/home' ? 0 : (int)($this->request->get['information_id'] ?? 0);
		if ($route !== 'common/home' && !(($id >= 11 && $id <= 19) || ($id >= 21 && $id <= 26))) {
			return;
		}
		$this->setup();
		$data['np_portfolio_cards'] = $this->galleryCards($this->model_catalog_np_portfolio->featured($id));
	}

	private function detail(array $project, string $canonical, array $breadcrumbs, array $choices) {
		$id = (int)$project['project_id'];
		$base = $this->base();
		$images = array();
		foreach ($this->model_catalog_np_portfolio->images($id) as $image) {
			if (Portfolio::file($image['image'])) {
				$image['url'] = $this->photoUrl((int)$image['image_id']);
				$image['label'] = Portfolio::IMAGE_KINDS[$image['kind']] ?? '';
				$images[] = $image;
			}
		}
		$preset = json_decode($project['calc_preset'] ?? '', true);
		$preset = Portfolio::preset((is_array($preset) ? $preset : array()) + array('area' => $project['area_m2']));
		$estimate = json_decode($project['estimate'] ?? '', true);
		$this->document->setTitle($project['meta_title'] ?: $project['title']);
		$this->document->setDescription($project['meta_description'] ?: $project['title']);
		$node = array('@type' => 'CreativeWork', 'name' => $project['title'], 'url' => $canonical);
		if ($images) {
			$node['image'] = array_column($images, 'url');
		}
		if ($project['task_text']) {
			$node['about'] = array('@type' => 'Thing', 'name' => $project['task_text']);
		}
		$this->render('information/np_project', $canonical, $breadcrumbs, $node, array(
			'project' => $project, 'images' => $images,
			'estimate' => is_string($estimate) ? $estimate : '', 'video' => Review::providerUrl($project['video_url'], 'video'),
			'calc' => $base . ($preset ? '?' . http_build_query($preset, '', '&', PHP_QUERY_RFC3986) : '') . '#calc',
			'reviews' => $this->model_catalog_np_portfolio->reviews($id),
			'projects' => $this->galleryCards($this->model_catalog_np_portfolio->related($id, $choices))
		));
	}

	private function render(string $view, string $canonical, array $breadcrumbs, array $node, array $data) {
		$this->document->addLink($canonical, 'canonical');
		$this->document->addScript('catalog/view/theme/potolki/javascript/portfolio.js');
		$items = array();
		foreach ($breadcrumbs as $index => $crumb) {
			$items[] = array('@type' => 'ListItem', 'position' => $index + 1, 'name' => $crumb['name'], 'item' => $crumb['url']);
		}
		$graph = array('@context' => 'https://schema.org', '@graph' => array(
			$node, array('@type' => 'BreadcrumbList', 'itemListElement' => $items)
		));
		$this->response->setOutput($this->load->view($view, $data + array(
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer'),
			'breadcrumbs' => $breadcrumbs,
			'np_seo_graph' => json_encode($graph, JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
		)));
	}

	private function galleryCards(array $projects): array {
		$base = $this->base() . Portfolio::PATH;
		foreach ($projects as &$project) {
			$project['url'] = $base . $project['slug'] . '/';
			$project['cover'] = Portfolio::file($project['image']) ? $this->photoUrl((int)$project['image_id']) . '&size=thumb' : '';
		}
		return $projects;
	}

	private function photoUrl(int $id): string {
		return $this->base() . 'index.php?route=' . self::ROUTE . '/photo&image_id=' . $id;
	}

	private function setup(): void {
		require_once DIR_SYSTEM . 'library/np/portfolio.php';
		require_once DIR_SYSTEM . 'library/np/review.php';
		$this->load->model('catalog/np_portfolio');
	}

	private function notFound() {
		$this->document->setTitle('Проект не найден');
		$this->document->setRobots('noindex,follow');
		$this->response->addHeader('HTTP/1.1 404 Not Found');
		$this->response->setOutput($this->load->view('error/not_found', array(
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer'),
			'heading_title' => 'Проект не найден', 'text_error' => 'Проверьте адрес или выберите проект в портфолио.',
			'continue' => $this->base() . Portfolio::PATH, 'button_continue' => 'К портфолио', 'breadcrumbs' => array()
		)));
	}

	private function redirectPath(string $canonical) {
		$parameters = $this->request->get;
		unset($parameters['route'], $parameters['_route_']);
		$query = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
		return $this->response->redirect($canonical . ($query === '' ? '' : '?' . $query), 301);
	}

	private function hasPath(string $url): bool {
		return explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0] === parse_url($url, PHP_URL_PATH);
	}

	private function path(): string {
		$path = explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0];
		$root = parse_url($this->base(), PHP_URL_PATH) ?: '/';
		return strpos($path, $root) === 0 ? trim(preg_replace('#/+#', '/', substr($path, strlen($root))), '/') : '';
	}

	private function base(): string {
		return rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
	}
}
