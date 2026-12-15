<?php

class ControllerEventNpBlogRoute extends Controller {
	private const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
	private const PAGE = '[1-9][0-9]{0,5}';

	public function route(&$route) {
		if (!$this->enabled()) {
			return;
		}
		if ($route === 'error/not_found') {
			$this->decode();
			$route = $this->request->get['route'] ?? $route;
		}
		if ($route === 'blog/article') {
			$this->document->addStyle('catalog/view/theme/potolki/stylesheet/np-blog.css');
		}
		$this->register();
	}

	public function cover(&$route, &$args, &$output) {
		$file = $args[0] ?? '';
		if (!is_string($file) || !preg_match('#^catalog/blog/(?:[a-z0-9_-]+/)*[a-z0-9_-]+\.webp$#iD', $file)
			|| $output !== DIR_IMAGE . $file) {
			return;
		}

		// Native ocStore returns the local filename for formats it cannot resize.
		$base = $this->config->get('config_ssl') ?: $this->config->get('config_url');
		$output = rtrim($base, '/') . '/image/' . $file;
	}

	private function decode() {
		$path = $this->request->get['_route_'] ?? '';
		if (!is_string($path) || !preg_match('#^blog(?:/|$)#iD', $path)) {
			return;
		}

		unset($this->request->get['_route_'], $this->request->get['article_id'],
			$this->request->get['blog_category_id']);
		$this->request->get['route'] = 'error/not_found';
		$pattern = '#^blog(?:/(' . self::SLUG . '))?(?:/page/(' . self::PAGE . '))?/?$#iD';
		if (!preg_match($pattern, trim($path, '/'), $parts)) {
			return;
		}
		$slug = strtolower($parts[1] ?? '');
		if ($slug === 'page') {
			return;
		}
		if (isset($parts[2])) {
			$this->request->get['page'] = $parts[2];
		}
		if ($slug === '') {
			$this->request->get['route'] = 'blog/latest';
			return;
		}
		$key = $this->slugQuery($slug);
		if (preg_match('/^blog_category_id=(\d+)$/D', $key, $matches)) {
			$this->request->get['route'] = 'blog/category';
			$this->request->get['blog_category_id'] = $matches[1];
		} elseif (!isset($parts[2]) && preg_match('/^article_id=(\d+)$/D', $key, $matches)) {
			$this->request->get['route'] = 'blog/article';
			$this->request->get['article_id'] = $matches[1];
		}
	}

	private function register() {
		$this->url->addRewrite($this);
		if (!in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)) {
			return;
		}
		$request = $this->request->get;
		$path = $this->path($request);
		if ($path === '') {
			return;
		}
		$base = rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
		$uri = html_entity_decode((string)($this->request->server['REQUEST_URI'] ?? ''), ENT_QUOTES, 'UTF-8');
		list($originalPath, $query) = array_pad(explode('?', $uri, 2), 2, '');
		parse_str($query, $parameters);
		$target = (parse_url($base, PHP_URL_PATH) ?: '/') . $path;
		if ($originalPath === $target && !array_intersect_key($parameters, array_flip(array('route', 'page')))) {
			if ($request['route'] === 'blog/latest') {
				$this->document->addLink($base . $path, 'canonical');
			}
			return;
		}
		$tail = $this->queryString($parameters);
		$this->response->redirect($base . $path . ($tail !== '' ? '?' . $tail : ''), 301);
	}

	public function rewrite($link) {
		$parts = parse_url(html_entity_decode($link, ENT_QUOTES, 'UTF-8'));
		if (!isset($parts['query']) || !isset($parts['path']) || substr($parts['path'], -10) !== '/index.php') {
			return $link;
		}
		parse_str($parts['query'], $parameters);
		$path = $this->path($parameters);
		if ($path === '') {
			return $link;
		}
		$tail = $this->queryString($parameters);
		$index = strpos($link, '/index.php?');
		return substr($link, 0, $index + 1) . $path . ($tail !== '' ? '?' . str_replace('&', '&amp;', $tail) : '');
	}

	private function path(array $parameters) {
		$route = $parameters['route'] ?? '';
		if ($route === 'blog/latest') {
			$path = 'blog/';
		} elseif (in_array($route, array('blog/article', 'blog/category'), true)) {
			$type = $route === 'blog/article' ? 'article_id' : 'blog_category_id';
			$id = $parameters[$type] ?? '';
			if ($type === 'blog_category_id' && is_scalar($id)) {
				$parents = explode('_', (string)$id);
				$id = end($parents);
			}
			$id = filter_var($id, FILTER_VALIDATE_INT, array('options' => array('min_range' => 1)));
			$slug = $id ? $this->keyword($type . '=' . $id) : '';
			if ($slug === '' || $slug === 'page') {
				return '';
			}
			$path = 'blog/' . $slug . '/';
		} else {
			return '';
		}
		$page = $parameters['page'] ?? '1';
		if ($route !== 'blog/article' && is_scalar($page) && preg_match('/^' . self::PAGE . '$/D', (string)$page) && (int)$page > 1) {
			return $path . 'page/' . $page . '/';
		}
		// Native ocStore builds its pagination URL with an unexpanded placeholder.
		if ($route !== 'blog/article' && $page === '{page}') {
			return $path . 'page/{page}/';
		}
		return $path;
	}

	private function queryString(array $parameters) {
		unset($parameters['route'], $parameters['_route_'], $parameters['page'],
			$parameters['article_id'], $parameters['blog_category_id']);
		return http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
	}

	private function keyword($key) {
		$row = $this->lookup('query', $key);
		$slug = preg_replace('#^blog/#', '', $row['keyword'] ?? '');
		return preg_match('/^' . self::SLUG . '$/D', $slug) ? $slug : '';
	}

	private function slugQuery($slug) {
		foreach (array('blog/' . $slug, $slug) as $keyword) {
			$key = $this->lookup('keyword', $keyword)['query'] ?? '';
			if (preg_match('/^(?:article_id|blog_category_id)=\d+$/D', $key)) {
				return $key;
			}
		}
		return '';
	}

	private function lookup($column, $value) {
		$store = (int)$this->config->get('config_store_id');
		$language = (int)$this->config->get('config_language_id');
		return $this->db->query("SELECT `query`, keyword FROM " . DB_PREFIX . "seo_url WHERE store_id = $store
			AND language_id = $language AND `$column` = '" . $this->db->escape($value) . "' ORDER BY seo_url_id LIMIT 1")->row;
	}

	private function enabled() {
		return !$this->config->get('config_seo_pro')
			&& ($this->config->get('config_seo_url') || $this->config->get('np_blog_route_status'));
	}
}
