<?php
class ControllerEventNpSeo extends Controller {
	private const SERVICE_PRICES = array(
		11 => 'canvas.matte', 12 => 'canvas.satin', 13 => 'canvas.glossy', 14 => 'canvas.descor',
		15 => 'profile.floating', 16 => 'profile.shadow', 17 => 'item.secondLevelM',
		18 => 'item.lightLineM', 19 => 'profile.seamless'
	);

	public function normalize(&$route, &$args) {
		if (!in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)) {
			return;
		}
		$base = $this->base();
		$root = parse_url($base, PHP_URL_PATH) ?: '/';
		$uri = html_entity_decode((string)($this->request->server['REQUEST_URI'] ?? ''), ENT_QUOTES, 'UTF-8');
		if (preg_match('/[\x00-\x20\x7f]/', $uri)) {
			return;
		}
		list($path, $query) = array_pad(explode('?', $uri, 2), 2, '');
		$destination = '';
		if ($path === $root . 'index.php') {
			if ($route === 'common/home') {
				$destination = $base;
			} elseif ($route === 'information/contact') {
				$destination = $this->contactCanonical();
			}
		} elseif (in_array($route, array('information/contact', 'error/not_found'), true)
			&& in_array(strtolower($path), array(strtolower($root) . 'contact-us', strtolower($root) . 'contact-us/'), true)) {
			$destination = $this->contactCanonical();
		}
		if ($destination !== '') {
			parse_str($query, $parameters);
			unset($parameters['route'], $parameters['_route_']);
			$tail = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
			$this->response->redirect($destination . ($tail !== '' ? '?' . $tail : ''), 301);
			return;
		}
		if ($route === 'error/not_found' || $path === $root || strpos($path, $root) !== 0 || empty($this->request->get['_route_'])) {
			return;
		}
		$relative = trim(preg_replace('#/+#', '/', substr($path, strlen($root))), '/');
		if (preg_match('#^[a-z0-9-]+(?:/[a-z0-9-]+){0,2}$#iD', $relative)) {
			$clean = strtolower($relative) . '/';
			if ($root . $clean !== $path) {
				$this->response->redirect($base . $clean . ($query !== '' ? '?' . $query : ''), 301);
			}
		}
	}

	public function header(&$route, &$data) {
		$requestRoute = $this->request->get['route'] ?? 'common/home';
		$base = $this->base();
		$canonical = '';
		foreach ($data['links'] as $link) {
			if ($link['rel'] === 'canonical') {
				$canonical = $this->urlValue($link['href']);
				break;
			}
		}
		if (empty($data['description'])) {
			if ($requestRoute === 'information/contact') {
				$data['description'] = 'Контакты компании «Натяжные потолки» в Москве. Узнайте адрес, позвоните или оставьте заявку на бесплатный замер.';
			} elseif ($requestRoute === 'blog/category') {
				$data['description'] = $data['title'] . ' — статьи о выборе материалов, проектировании и монтаже натяжных потолков с примерами и советами.';
			}
		}
		if ($requestRoute === 'common/home') {
			$canonical = $base;
			$data['home'] = $base;
			$data['np_seo_graph'] = $this->encode(array($this->organization()));
		} elseif ($requestRoute === 'information/contact') {
			$canonical = $this->contactCanonical() ?: $this->urlValue($this->url->link('information/contact', '', true));
			$data['np_seo_graph'] = $this->encode(array($this->organization()));
		} elseif ($requestRoute === 'information/information' && !empty($this->request->get['information_id'])) {
			$this->load->model('catalog/information');
			$id = (int)$this->request->get['information_id'];
			if ($this->model_catalog_information->getInformation($id)) {
				$canonical = $this->informationCanonical($id) ?: $canonical ?: $this->urlValue($this->url->link('information/information', 'information_id=' . $id, true));
			}
		} elseif (in_array($requestRoute, array('blog/latest', 'blog/category'), true)) {
			$parameters = array();
			if ($requestRoute === 'blog/category') {
				$parameters['blog_category_id'] = $this->request->get['blog_category_id'] ?? '';
			}
			$page = (int)($this->request->get['page'] ?? 1);
			if ($page > 1) {
				$parameters['page'] = $page;
			}
			$canonical = $this->urlValue($this->url->link($requestRoute, http_build_query($parameters), true));
			if ($canonical !== '') {
				$crumbs = array(array('text' => 'Главная', 'href' => $base));
				if ($requestRoute === 'blog/category') {
					$crumbs[] = array('text' => 'Блог', 'href' => $this->url->link('blog/latest', '', true));
				}
				$crumbs[] = array('text' => $data['title'], 'href' => $canonical);
				$data['np_seo_graph'] = $this->encode(array($this->breadcrumbList($this->breadcrumbs($crumbs))));
			}
		}
		if ($canonical !== '') {
			$data['og_url'] = $canonical;
			$data['links'] = array_values(array_filter($data['links'], static function ($link) {
				return $link['rel'] !== 'canonical';
			}));
			$data['links'][] = array('rel' => 'canonical', 'href' => htmlspecialchars($canonical, ENT_QUOTES, 'UTF-8'));
		}
		if ($requestRoute === 'blog/article' && $canonical !== '') {
			$data['np_seo_og_type'] = 'article';
		}
	}

	public function page(&$route, &$data) {
		$nodes = array();
		$breadcrumbs = $this->breadcrumbs($data['breadcrumbs'] ?? array());
		if (count($breadcrumbs) >= 2) {
			if ($route === 'information/information' && ($canonical = $this->informationCanonical((int)($this->request->get['information_id'] ?? 0)))) {
				$breadcrumbs[count($breadcrumbs) - 1]['item'] = $canonical;
			}
			if ($route === 'information/contact' && ($canonical = $this->contactCanonical())) {
				$breadcrumbs[count($breadcrumbs) - 1]['item'] = $canonical;
			}
			$nodes[] = $this->breadcrumbList($breadcrumbs);
		}
		if ($route === 'information/np_landing') {
			foreach ($data['blocks'] as $block) {
				if ($block['type'] === 'faq') {
					$questions = array();
					foreach ($block['rows'] as $pair) {
						$questions[] = array('@type' => 'Question', 'name' => $pair[0],
							'acceptedAnswer' => array('@type' => 'Answer', 'text' => $pair[1]));
					}
					$nodes[] = array('@type' => 'FAQPage', 'mainEntity' => $questions);
				}
			}
		}
		$last = end($breadcrumbs);
		$id = (int)($this->request->get['information_id'] ?? 0);
		if ($route === 'information/information' && $last && isset(self::SERVICE_PRICES[$id])) {
			$nodes[] = $this->service($id, $data['heading_title'], $last['item']);
		}
		foreach ($data['np_landing_promos'] ?? array() as $promo) {
			$nodes[] = $promo['offer'];
		}
		if ($route === 'blog/article' && $last) {
			$this->load->model('blog/article');
			$article = $this->model_blog_article->getArticle((int)($data['article_id'] ?? 0));
			if ($article) {
				$nodes[] = $this->article($article, $data['heading_title'], $last['item']);
			}
		}
		if ($nodes) {
			$data['np_seo_graph'] = $this->encode($nodes);
		}
	}

	private function breadcrumbs(array $items) {
		$breadcrumbs = array();
		foreach ($items as $crumb) {
			$name = trim(html_entity_decode(strip_tags($crumb['text']), ENT_QUOTES, 'UTF-8'));
			$url = $this->urlValue($crumb['href']);
			if (!$breadcrumbs && $name === '') {
				$name = 'Главная';
				$url = $this->base();
			}
			if ($name !== '' && $url !== '') {
				$breadcrumbs[] = array('@type' => 'ListItem', 'position' => count($breadcrumbs) + 1,
					'name' => $name, 'item' => $url);
			}
		}
		return $breadcrumbs;
	}

	private function breadcrumbList(array $breadcrumbs) {
		return array('@type' => 'BreadcrumbList', 'itemListElement' => $breadcrumbs);
	}

	private function organization() {
		$base = $this->base();
		$organization = array(
			'@type' => 'HomeAndConstructionBusiness', '@id' => $base . '#org',
			'name' => $this->config->get('config_name'), 'url' => $base,
			'logo' => $base . 'catalog/view/theme/potolki/image/favicon.svg',
			'telephone' => preg_replace('/[^+0-9]/', '', (string)$this->config->get('config_telephone')),
			'areaServed' => array('Москва', 'Московская область')
		);
		if ($address = trim((string)$this->config->get('config_address'))) {
			$organization['address'] = array('@type' => 'PostalAddress', 'streetAddress' => $address, 'addressCountry' => 'RU');
		}
		return $organization;
	}

	private function service($id, $title, $url) {
		$code = self::SERVICE_PRICES[$id];
		$price = $this->db->query("SELECT MIN(price) AS price, MAX(unit) AS unit FROM " . DB_PREFIX . "np_calc_price
			WHERE code = '" . $this->db->escape($code) . "' AND active = 1")->row;
		$service = array('@type' => 'Service', 'name' => $title, 'serviceType' => 'Монтаж натяжного потолка',
			'url' => $url, 'areaServed' => array('Москва', 'Московская область'),
			'provider' => array('@id' => $this->base() . '#org'));
		if (isset($price['price'])) {
			$units = array('m2' => 'м²', 'm' => 'пог. м', 'pcs' => 'шт.');
			$service['offers'] = array('@type' => 'Offer', 'url' => $url,
				'priceSpecification' => array('@type' => 'UnitPriceSpecification',
					'priceCurrency' => 'RUB', 'price' => (float)$price['price'], 'unitText' => $units[$price['unit']] ?? $price['unit']));
		}
		return $service;
	}

	private function article(array $article, $title, $url) {
		$publication = array('@type' => 'BlogPosting', 'headline' => $title, 'mainEntityOfPage' => $url,
			'publisher' => array('@id' => $this->base() . '#org'));
		foreach (array('date_added' => 'datePublished', 'date_modified' => 'dateModified') as $field => $property) {
			$date = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $article[$field], new DateTimeZone('Europe/Moscow'));
			if ($date && $date->format('Y-m-d H:i:s') === $article[$field]) {
				$publication[$property] = $date->format(DATE_ATOM);
			}
		}
		if (!empty($article['image'])) {
			$publication['image'] = $this->base() . 'image/' . implode('/', array_map('rawurlencode', explode('/', $article['image'])));
		}
		return $publication;
	}

	private function informationCanonical($id) {
		$store = (int)$this->config->get('config_store_id');
		$language = (int)$this->config->get('config_language_id');
		$result = $this->db->query("SELECT keyword FROM " . DB_PREFIX . "seo_url WHERE store_id = $store
			AND language_id = $language AND `query` = 'information_id=$id' ORDER BY seo_url_id LIMIT 1");
		$slug = $result->row['keyword'] ?? '';
		return preg_match('/^[a-z0-9-]+$/D', $slug) ? $this->base() . $slug . '/' : '';
	}

	private function contactCanonical() {
		if ((int)$this->config->get('config_store_id') !== 0) {
			return '';
		}
		$languageId = (int)$this->config->get('config_language_id');
		$contact = $this->db->query("SELECT seo_url_id FROM " . DB_PREFIX . "seo_url WHERE store_id = 0
			AND language_id = $languageId AND `query` = 'information/contact' AND keyword = 'kontakty' LIMIT 1");
		return $contact->num_rows ? $this->base() . 'kontakty/' : '';
	}

	private function base() {
		return rtrim((string)($this->config->get('config_ssl') ?: $this->config->get('config_url')), '/') . '/';
	}

	private function urlValue($url) {
		$url = html_entity_decode($url, ENT_QUOTES, 'UTF-8');
		if (!preg_match('#^https?://#i', $url)) {
			return '';
		}
		if (strpos($url, $this->base()) === 0 && !strpbrk($url, '?#')) {
			return rtrim($url, '/') . '/';
		}
		return $url;
	}

	private function encode(array $nodes) {
		return json_encode(array('@context' => 'https://schema.org', '@graph' => $nodes),
			JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
	}
}
