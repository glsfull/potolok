<?php

class ControllerCommonNpSearch extends Controller {
	public function index() {
		$input = $this->request->get['q'] ?? '';
		$query = is_string($input) ? preg_replace('/\s+/u', ' ', trim(html_entity_decode($input, ENT_QUOTES, 'UTF-8'))) : '';
		$query = utf8_substr($query ?? '', 0, 120);
		preg_match_all('/[\p{L}\p{N}]{3,48}/u', $query, $words);
		$suggest = ($this->request->get['suggest'] ?? '') === '1';
		$terms = array_slice(array_unique($words[0]), 0, 8);
		$results = $terms ? $this->results($query, $terms, $suggest ? 5 : 30) : array();
		$this->response->addHeader('X-Robots-Tag: noindex, follow');
		if ($suggest) {
			$this->response->addHeader('Content-Type: application/json; charset=utf-8');
			$this->response->setOutput(json_encode($results, JSON_UNESCAPED_UNICODE));
			return;
		}

		if (!$results && ($this->request->server['REQUEST_METHOD'] ?? '') === 'GET'
			&& preg_match('/^[а-яё-]{3,48}(?: [а-яё-]{2,48}){0,7}$/iuD', $query)) {
			$phrase = $this->db->escape(utf8_strtolower($query));
			$this->db->query("INSERT INTO " . DB_PREFIX . "np_search_empty (phrase) VALUES ('$phrase')
				ON DUPLICATE KEY UPDATE hits = hits + 1, last_seen = CURRENT_TIMESTAMP");
		}
		$this->document->setTitle('Поиск по сайту');
		$this->document->setRobots('noindex,follow');
		$this->response->setOutput($this->load->view('common/np_search', array(
			'header' => $this->load->controller('common/header'),
			'footer' => $this->load->controller('common/footer'),
			'search_action' => $this->searchUrl(),
			'query' => htmlspecialchars($query, ENT_QUOTES, 'UTF-8'),
			'results' => $results
		)));
	}

	public function route(&$route) {
		if (!in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)) {
			return;
		}
		$path = $this->request->get['_route_'] ?? '';
		if (is_string($path) && strcasecmp(trim($path, '/'), 'search') === 0) {
			$this->request->get['route'] = $route = 'common/np_search';
			$this->event->trigger('controller/common/np_search/before', array(&$route));
			return;
		}
		if ($route === 'product/search') {
			$search = $this->request->get['search'] ?? '';
			$query = is_string($search) ? '?q=' . rawurlencode(html_entity_decode($search, ENT_QUOTES, 'UTF-8')) : '';
			$this->response->redirect($this->searchUrl() . $query, 301);
		}
	}

	public function header(&$route, &$data) {
		$data['np_search_action'] = $this->searchUrl();
	}

	public function form(&$route, &$data) {
		$search = $this->load->view('common/np_search_form', array('search_action' => $this->searchUrl()));
		if ($route === 'error/not_found') {
			$data['text_error'] = ($data['text_error'] ?? $this->language->get('text_error'))
				. ' Потолок на месте. Попробуйте найти нужную страницу по названию.';
		}
		$data['content_top'] = ($data['content_top'] ?? '') . $search;
	}

	private function searchUrl() {
		$base = $this->config->get('config_ssl') ?: $this->config->get('config_url');
		return rtrim($base, '/') . '/search/';
	}

	private function results($query, array $terms, $limit) {
		$needle = $this->db->escape('+' . implode('* +', $terms) . '*');
		$titlePhrase = $this->db->escape(implode(' ', $terms));
		$title = $this->db->escape($query);
		$prefix = DB_PREFIX;
		$store = (int)$this->config->get('config_store_id');
		$lang = (int)$this->config->get('config_language_id');
		$matches = "MATCH(d.title, d.description) AGAINST ('$needle' IN BOOLEAN MODE)";
		$articles = "MATCH(d.name, d.description) AGAINST ('$needle' IN BOOLEAN MODE)";
		$rows = $this->db->query("SELECT 'information' AS kind, i.information_id AS id, d.title, $matches AS score,
			CASE WHEN d.title = '$title' THEN 2 WHEN LOCATE('$titlePhrase', d.title) > 0 THEN 1 ELSE 0 END AS title_rank
			FROM `{$prefix}information` i JOIN `{$prefix}information_description` d USING (information_id)
			JOIN `{$prefix}information_to_store` s USING (information_id)
			WHERE i.status = 1 AND d.language_id = $lang AND s.store_id = $store AND $matches
			UNION ALL
			SELECT 'article', a.article_id, d.name, $articles,
			CASE WHEN d.name = '$title' THEN 2 WHEN LOCATE('$titlePhrase', d.name) > 0 THEN 1 ELSE 0 END
			FROM `{$prefix}article` a JOIN `{$prefix}article_description` d USING (article_id)
			JOIN `{$prefix}article_to_store` s USING (article_id)
			WHERE a.status = 1 AND a.date_available <= NOW()
			AND d.language_id = $lang AND s.store_id = $store AND $articles
			ORDER BY title_rank DESC, score DESC, kind, id LIMIT " . (int)$limit)->rows;

		$results = array();
		foreach ($rows as $row) {
			$link = $row['kind'] === 'article'
				? $this->url->link('blog/article', 'article_id=' . (int)$row['id'], true)
				: $this->url->link('information/information', 'information_id=' . (int)$row['id'], true);
			if (parse_url($link, PHP_URL_QUERY) === null) {
				$link = rtrim($link, '/') . '/';
			}
			$results[] = array('title' => html_entity_decode($row['title'], ENT_QUOTES, 'UTF-8'),
				'href' => html_entity_decode($link, ENT_QUOTES, 'UTF-8'));
		}
		return $results;
	}
}
