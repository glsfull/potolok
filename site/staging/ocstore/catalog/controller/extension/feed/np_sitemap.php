<?php

use Np\Promo;

class ControllerExtensionFeedNpSitemap extends Controller {
	private const FILES = array('sitemap.xml', 'sitemap-pages.xml', 'sitemap-services.xml', 'sitemap-blog.xml');
	private const HTML_PATH = 'karta-sayta/';
	private const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

	public function route(&$route) {
		if (in_array($this->filename(), self::FILES, true)) {
			$this->request->get['route'] = $route = 'extension/feed/np_sitemap';
		}
	}

	public function htmlRoute(&$route) {
		if (!in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)) {
			return;
		}
		$path = $this->filename();
		if ($route !== 'information/sitemap' && strcasecmp(trim($path, '/'), trim(self::HTML_PATH, '/')) !== 0) {
			return;
		}
		$this->request->get['route'] = $route = 'extension/feed/np_sitemap/html';
	}

	public function html() {
		if ($this->filename() !== self::HTML_PATH) {
			$uri = html_entity_decode($this->request->server['REQUEST_URI'] ?? '', ENT_QUOTES, 'UTF-8');
			parse_str(explode('?', $uri, 2)[1] ?? '', $parameters);
			unset($parameters['route'], $parameters['_route_']);
			$tail = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
			$this->response->redirect($this->base() . self::HTML_PATH . ($tail !== '' ? '?' . $tail : ''), 301);
		}
		$this->document->setTitle('Карта сайта — Натяжные потолки');
		$this->document->setDescription('Страницы сайта, виды натяжных потолков, услуги и статьи блога.');
		$this->document->addLink($this->base() . self::HTML_PATH, 'canonical');
		$this->response->setOutput($this->load->view('information/np_sitemap', array(
			'header' => $this->load->controller('common/header'),
			'footer' => $this->load->controller('common/footer'),
			'base' => $this->base(),
			'breadcrumbs' => array(
				array('text' => 'Главная', 'href' => $this->base()),
				array('text' => 'Карта сайта', 'href' => $this->base() . self::HTML_PATH),
			),
			'sections' => array(
				'Страницы' => iterator_to_array($this->pages(false)),
				'Потолки и услуги' => iterator_to_array($this->pages(true)),
				'Портфолио' => iterator_to_array($this->portfolio()),
				'Акции' => iterator_to_array($this->promotions()),
				'Блог' => iterator_to_array($this->blog()),
			)
		)));
	}

	public function index() {
		$file = $this->filename();
		if (!in_array($file, self::FILES, true)) {
			$this->response->redirect($this->base() . self::FILES[0], 301);
		}

		$xml = new XMLWriter();
		$xml->openMemory();
		$xml->startDocument('1.0', 'UTF-8');
		if ($file === self::FILES[0]) {
			$xml->startElementNS(null, 'sitemapindex', self::NS);
			foreach (array_slice(self::FILES, 1) as $section) {
				$this->location($xml, 'sitemap', $section);
			}
		} else {
			$xml->startElementNS(null, 'urlset', self::NS);
			$entries = $file === 'sitemap-blog.xml' ? $this->blog() : $this->pages($file === 'sitemap-services.xml');
			foreach ($entries as $entry) {
				$this->location($xml, 'url', $entry['path'], $entry['changed'] ?? null);
			}
			if ($file === 'sitemap-pages.xml') {
				$this->location($xml, 'url', self::HTML_PATH);
				foreach ($this->portfolio() as $project) {
					$this->location($xml, 'url', $project['path'], $project['changed'] ?? null);
				}
				foreach ($this->promotions() as $promotion) {
					$this->location($xml, 'url', $promotion['path'], $promotion['changed'] ?? null);
				}
			}
		}
		$xml->endDocument();
		$this->response->addHeader('Content-Type: application/xml; charset=utf-8');
		$this->response->setOutput($xml->outputMemory());
	}

	private function pages($services) {
		if (!$services) {
			require_once DIR_SYSTEM . 'library/np/landing.php';
			$rows = $this->db->query("SELECT slug, title, updated_at FROM `" . DB_PREFIX . "np_landing`
				WHERE status = 1 AND robots = 'index,follow' ORDER BY sort, slug")->rows;
			foreach ($rows as $row) {
				if (\Np\Landing::type($row['slug'])) {
					yield array('path' => ltrim($row['slug'], '/'), 'title' => $row['title'], 'changed' => $row['updated_at']);
				}
			}
		}
		if (!$services) {
			yield array('path' => '', 'title' => 'Главная');
			$scene = dirname(DIR_APPLICATION) . '/potolok-v-razreze/index.html';
			$head = is_readable($scene) ? file_get_contents($scene, false, null, 0, 8192) : '';
			$canonical = 'rel="canonical" href="' . $this->base() . 'potolok-v-razreze/"';
			if ($head && strpos($head, '</head>') !== false && stripos($head, 'noindex') === false
				&& strpos($head, $canonical) !== false) {
				yield array('path' => 'potolok-v-razreze/', 'title' => 'Потолок в разрезе');
			}
			$contact = $this->query("SELECT keyword FROM `" . DB_PREFIX . "seo_url` WHERE `query` = 'information/contact'
				AND store_id = %d AND language_id = %d ORDER BY seo_url_id LIMIT 1");
			if ($contact && $this->slug($contact[0]['keyword'])) {
				yield array('path' => $contact[0]['keyword'] . '/', 'title' => 'Контакты');
			}
			if ($this->db->query("SELECT 1 FROM `" . DB_PREFIX . "np_metro_station` WHERE active = 1 LIMIT 1")->num_rows) {
				yield array('path' => 'metro/', 'title' => 'Метро');
			}
		}
		$prefix = DB_PREFIX;
		// The approved service, ceiling type, room and price pages use these information IDs.
		$group = $services ? '' : 'NOT';
		foreach ($this->query("SELECT DISTINCT u.keyword, d.title FROM `{$prefix}information` i
			JOIN `{$prefix}information_to_store` s USING (information_id)
			JOIN `{$prefix}seo_url` u ON u.store_id = s.store_id AND u.`query` = CONCAT('information_id=', i.information_id)
			JOIN `{$prefix}information_description` d ON d.information_id = i.information_id AND d.language_id = u.language_id
			WHERE i.status = 1 AND i.noindex = 1 AND s.store_id = %d AND u.language_id = %d
			AND $group (i.information_id BETWEEN 9 AND 28 OR i.information_id = 7)
			ORDER BY u.keyword LIMIT 49996") as $row) {
			if ($this->slug($row['keyword'])) {
				yield array('path' => $row['keyword'] . '/', 'title' => $this->title($row['title']));
			}
		}
	}

	private function blog() {
		yield array('path' => 'blog/', 'title' => 'Все статьи');
		$prefix = DB_PREFIX;
		$sections = array('blog_category' => 'blog_category_id', 'article' => 'article_id');
		$remaining = 49999;
		$visited = array();
		foreach ($sections as $table => $id) {
			$dates = $table === 'article' ? 'a.date_modified AS changed' : 'NULL AS changed';
			$available = $table === 'article' ? 'AND a.date_available <= NOW()' : '';
			foreach ($this->query("SELECT u.keyword, d.name AS title, $dates FROM `{$prefix}{$table}` a
				JOIN `{$prefix}{$table}_to_store` s USING ($id)
				JOIN `{$prefix}{$table}_description` d USING ($id)
				JOIN `{$prefix}seo_url` u ON u.store_id = s.store_id AND u.language_id = d.language_id
					AND u.`query` = CONCAT('$id=', a.$id)
				WHERE a.status = 1 AND a.noindex = 1 AND s.store_id = %d AND u.language_id = %d $available
				ORDER BY u.keyword LIMIT $remaining") as $row) {
				$slug = preg_replace('#^blog/#', '', $row['keyword']);
				if ($slug !== 'page' && !isset($visited[$slug]) && $this->slug($slug)) {
					yield array('path' => 'blog/' . $slug . '/', 'title' => $this->title($row['title']), 'changed' => $row['changed']);
					$visited[$slug] = true;
					$remaining--;
				}
			}
		}
	}

	private function portfolio() {
		$prefix = DB_PREFIX;
		$entries = $this->db->query("SELECT slug, title, updated_at FROM `{$prefix}np_project`
			WHERE status = 1 ORDER BY sort, project_id DESC LIMIT 10000")->rows;
		$catalog = false;
		foreach ($entries as $row) {
			if (!$this->slug($row['slug'])) {
				continue;
			}
			if (!$catalog) {
				yield array('path' => 'portfolio/', 'title' => 'Портфолио');
				$catalog = true;
			}
			yield array('path' => 'portfolio/' . $row['slug'] . '/', 'title' => $row['title'], 'changed' => $row['updated_at']);
		}
	}

	private function promotions() {
		require_once DIR_SYSTEM . 'library/np/promo.php';
		$active = Promo::active($this->db, DB_PREFIX);
		if ($active) {
			yield array('path' => Promo::PATH, 'title' => 'Все акции');
		}
		foreach ($active as $promo) {
			yield array('path' => Promo::PATH . $promo['slug'] . '/', 'title' => $promo['title'], 'changed' => $promo['updated_at']);
		}
	}

	private function title($title) {
		return html_entity_decode($title, ENT_QUOTES, 'UTF-8');
	}

	private function query($sql) {
		return $this->db->query(sprintf($sql, (int)$this->config->get('config_store_id'),
			(int)$this->config->get('config_language_id')))->rows;
	}

	private function location(XMLWriter $xml, $tag, $path, $changed = null) {
		$xml->startElement($tag);
		$xml->writeElement('loc', $this->base() . $path);
		if ($changed && $changed >= '2000-01-01') {
			$xml->writeElement('lastmod', substr($changed, 0, 10));
		}
		$xml->endElement();
	}

	private function slug($keyword) {
		return preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $keyword);
	}

	private function filename() {
		$uri = (string)($this->request->server['REQUEST_URI'] ?? '');
		$path = explode('?', $uri, 2)[0];
		$root = parse_url($this->base(), PHP_URL_PATH) ?: '/';
		return strpos($path, $root) === 0 ? substr($path, strlen($root)) : '';
	}

	private function base() {
		return rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
	}
}
