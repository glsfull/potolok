<?php
use Np\BlogContent;

class ControllerApiNpAutoblog extends Controller {
	private $languageId;

	public function links() {
		$this->handle(array('GET'), function () {
			$links = array();
			foreach ($this->publishedLinks() as $url => $anchor) {
				$links[] = compact('url', 'anchor');
			}
			return array(200, array('links' => $links));
		});
	}

	public function prices() {
		$this->handle(array('GET'), function () {
			$rows = $this->db->query("SELECT code, MAX(title) AS title FROM " . DB_PREFIX . "np_calc_price
				WHERE active = 1 AND group_code IN ('canvas', 'profile', 'item') GROUP BY code ORDER BY code")->rows;
			$placeholders = array();
			foreach ($rows as $row) {
				$placeholders[] = array('key' => $row['code'], 'title' => $row['title']);
			}
			return array(200, array('placeholders' => $placeholders));
		});
	}

	public function article() {
		$this->handle(array('GET', 'POST', 'PATCH'), function ($method) {
			$id = filter_var($this->request->get['article_id'] ?? '', FILTER_VALIDATE_INT, array('options' => array('min_range' => 1)));
			if ($method === 'GET') {
				return $this->articleStatus($id);
			}
			$raw = file_get_contents('php://input', false, null, 0, 49153);
			if (strlen($raw) > 49152) {
				return array(413, array());
			}
			$data = json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
			if (!is_array($data)) {
				return array(400, array('fields' => array('body')));
			}
			return $this->store($method, $id, $data, hash('sha256', $raw));
		});
	}

	private function handle(array $methods, callable $action) {
		$secret = (string)$this->config->get('np_autoblog_token');
		$ip = $this->request->server['REMOTE_ADDR'] ?? '';
		$allowlist = preg_split('/[\s,]+/', trim((string)$this->config->get('np_autoblog_ips')), -1, PREG_SPLIT_NO_EMPTY);
		$authorization = $this->request->server['HTTP_AUTHORIZATION'] ?? $this->request->server['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
		$token = strncmp($authorization, 'Bearer ', 7) === 0 ? substr($authorization, 7)
			: ($this->request->server['HTTP_X_NP_AUTOBLOG_TOKEN'] ?? '');
		if (strlen($secret) < 32 || !in_array($ip, $allowlist, true) || !hash_equals($secret, $token)) {
			$this->reply(401, array());
			return;
		}
		$method = $this->request->server['REQUEST_METHOD'] ?? '';
		if (!in_array($method, $methods, true)) {
			$this->response->addHeader('Allow: ' . implode(', ', $methods));
			$this->reply(405, array());
			return;
		}
		try {
			$bucket = hash_hmac('sha256', 'autoblog:' . $ip, $secret);
			$start = (int)(floor(time() / 300) * 300);
			$this->db->query("INSERT INTO " . DB_PREFIX . "np_ratelimit (bucket, window_start, window_sec, hits)
				VALUES ('$bucket', FROM_UNIXTIME($start), 300, 1) ON DUPLICATE KEY UPDATE hits = hits + 1");
			$limit = $this->db->query("SELECT hits FROM " . DB_PREFIX . "np_ratelimit
				WHERE bucket = '$bucket' AND window_start = FROM_UNIXTIME($start) AND window_sec = 300")->row;
			if ((int)$limit['hits'] > 120) {
				$this->response->addHeader('Retry-After: ' . max(1, $start + 300 - time()));
				$this->reply(429, array());
				return;
			}
			$language = $this->db->query("SELECT language_id FROM " . DB_PREFIX . "language
				WHERE code = 'ru-ru' AND status = 1")->row;
			$this->languageId = (int)($language['language_id'] ?? 0);
			if (!$this->languageId) {
				$this->reply(503, array());
				return;
			}
			list($status, $body) = $action($method);
			$this->reply($status, $body);
		} catch (JsonException $e) {
			$this->reply(400, array('fields' => array('body')));
		} catch (Throwable $e) {
			$this->log->write('np autoblog: request could not be processed');
			$this->reply(503, array());
		}
	}

	private function store($method, $id, array $data, $hash) {
		require_once DIR_SYSTEM . 'library/np/blogcontent.php';
		$db = $this->db;
		$prefix = DB_PREFIX;
		$job = $data['job_id'] ?? '';
		$slug = $data['slug'] ?? '';
		if (!is_string($job) || !preg_match('/^BLOG-\d{3}-[a-z0-9-]{1,48}$/D', $job) ||
			!is_string($slug) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) || strlen($slug) > 80 ||
			($data['status'] ?? '') !== 'review') {
			return array(400, array('fields' => array('job_id', 'slug', 'status')));
		}
		$fields = array('h1' => 255, 'meta_title' => 70, 'meta_description' => 160, 'lead' => 2000, 'main_keyword' => 191,
			'category_slug' => 80, 'html' => 44000);
		foreach ($fields as $key => $max) {
			$value = $data[$key] ?? null;
			if (!is_string($value) || trim($value) === '' || mb_strlen($value, 'UTF-8') > $max) {
				return array(400, array('fields' => array($key)));
			}
		}
		$body = BlogContent::body($data['html']);
		$html = BlogContent::sanitize($body, $this->publishedLinks());
		$storedHtml = htmlspecialchars($html, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
		if (strlen($storedHtml) > 65535 || BlogContent::words(BlogContent::body($html)) < BlogContent::MIN_WORDS) {
			return array(400, array('fields' => array('html')));
		}
		$hints = $data['image_hints'] ?? null;
		$faq = $data['faq'] ?? null;
		if (!is_array($hints) || !is_array($faq) || count($faq) < 3 || count($faq) > 12 || count($hints) > 20) {
			return array(400, array('fields' => array('image_hints', 'faq')));
		}
		$distinct = array();
		foreach ($hints as $hint) {
			if (!is_string($hint) || trim($hint) === '' || mb_strlen($hint, 'UTF-8') > 300) {
				return array(400, array('fields' => array('image_hints')));
			}
			$distinct[] = trim(preg_replace('/[^\p{L}\p{N}]+/u', ' ', mb_strtolower($hint, 'UTF-8')));
		}
		if (count(array_unique(array_filter($distinct))) < BlogContent::MIN_IMAGES) {
			return array(400, array('fields' => array('image_hints')));
		}
		foreach ($faq as $pair) {
			if (!is_array($pair) || !is_string($pair['q'] ?? null) || !is_string($pair['a'] ?? null)
				|| trim($pair['q']) === '' || trim($pair['a']) === '') {
				return array(400, array('fields' => array('faq')));
			}
		}
		$publishAt = $data['publish_at'] ?? null;
		$date = is_string($publishAt) ? DateTimeImmutable::createFromFormat(DateTimeInterface::ATOM, $publishAt) : false;
		if ($publishAt !== null && (!$date || $date->format(DateTimeInterface::ATOM) !== $publishAt)) {
			return array(400, array('fields' => array('publish_at')));
		}
		$q = function ($value) use ($db) {
			return $value === null ? 'NULL' : "'" . $db->escape((string)$value) . "'";
		};
		$when = $q($date ? $date->setTimezone(new DateTimeZone('+03:00'))->format('Y-m-d H:i:s') : null);
		$jobKey = $q($job);
		$lock = $q(hash('sha224', DB_DATABASE . ':' . $prefix . ':np_autoblog'));
		if (!(int)$db->query("SELECT GET_LOCK($lock, 5) AS acquired")->row['acquired']) {
			return array(503, array());
		}
		try {
			$db->query('START TRANSACTION');
			$old = $db->query("SELECT ai_job_id, article_id, request_hash FROM {$prefix}np_ai_job WHERE job_id = $jobKey FOR UPDATE")->row;
			$existing = (int)($old['article_id'] ?? 0);
			if ($method === 'POST' && $existing && $old['request_hash'] === $hash) {
				$db->query("UPDATE {$prefix}np_ai_job SET attempts = attempts + 1 WHERE job_id = $jobKey");
				$db->query('COMMIT');
				return array(200, $this->result($existing));
			}
			if ($method === 'PATCH' && (!$id || $id !== $existing)) {
				return array(404, array());
			}
			if ($existing) {
				$id = $existing;
				$native = $db->query("SELECT status FROM {$prefix}article WHERE article_id = $existing FOR UPDATE")->row;
				if (!$native || (int)$native['status']) {
					return array(409, array());
				}
			}
			$keyword = $q($slug);
			$ownSlug = $q('article_id=' . $existing);
			if ($db->query("SELECT seo_url_id FROM {$prefix}seo_url
				WHERE store_id = 0 AND keyword = $keyword AND `query` <> $ownSlug LIMIT 1")->num_rows) {
				return array(409, array('fields' => array('slug')));
			}
			$language = $this->languageId;
			if (!$existing) {
				$db->query("INSERT INTO {$prefix}article (date_available, date_added, date_modified, status, noindex)
				VALUES (CURRENT_DATE(), NOW(), NOW(), 0, 0)");
				$id = (int)$db->getLastId();
				$db->query("INSERT INTO {$prefix}article_to_store (article_id, store_id) VALUES ($id, 0)");
			}
			$db->query("INSERT INTO {$prefix}article_description (article_id, language_id, name, description, meta_title,
				meta_h1, meta_description, meta_keyword, tag) VALUES ($id, $language, " . $q($data['h1']) . ", "
				. $q($storedHtml) . ", " . $q($data['meta_title']) . ", "
				. $q($data['h1']) . ", " . $q($data['meta_description']) . ", " . $q($data['main_keyword']) . ", '')
				ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), meta_title=VALUES(meta_title),
				meta_h1=VALUES(meta_h1), meta_description=VALUES(meta_description), meta_keyword=VALUES(meta_keyword)");
			$db->query("DELETE FROM {$prefix}seo_url WHERE store_id = 0 AND language_id = $language AND `query` = 'article_id=$id'");
			$db->query("INSERT INTO {$prefix}seo_url (store_id, language_id, `query`, keyword) VALUES (0, $language, 'article_id=$id', $keyword)");
			$ai = is_array($data['ai'] ?? null) ? $data['ai'] : array();
			$unique = filter_var($ai['uniqueness'] ?? null, FILTER_VALIDATE_FLOAT);
			$quality = $unique !== false && $unique >= 0 && $unique <= 100 ? $q($unique) : 'NULL';
			$model = $q(is_string($ai['model'] ?? null) ? mb_substr($ai['model'], 0, 64, 'UTF-8') : null);
			$version = $q(is_string($ai['prompt_version'] ?? null) ? mb_substr($ai['prompt_version'], 0, 32, 'UTF-8') : null);
			$in = max(0, min(10000000, (int)($ai['tokens_in'] ?? 0)));
			$out = max(0, min(10000000, (int)($ai['tokens_out'] ?? 0)));
			$status = $existing ? 'updated' : 'created';
			$db->query("INSERT INTO {$prefix}np_ai_job (job_id, topic_id, topic, keyword, cluster, status, article_id,
				publish_at, request_hash, model, prompt_version, tokens_in, tokens_out, uniqueness) VALUES
				($jobKey, " . $q(substr($job, 0, 8)) . ", " . $q($data['h1']) . ", " . $q($data['main_keyword']) . ", "
				. $q($data['category_slug']) . ", '$status', $id, $when, '$hash', $model, $version, $in, $out, $quality)
				ON DUPLICATE KEY UPDATE status=VALUES(status), topic=VALUES(topic), keyword=VALUES(keyword), cluster=VALUES(cluster),
				publish_at=VALUES(publish_at), request_hash=VALUES(request_hash), attempts=attempts+" . (int)($method === 'POST') . ",
				model=VALUES(model), prompt_version=VALUES(prompt_version), tokens_in=VALUES(tokens_in), tokens_out=VALUES(tokens_out),
				uniqueness=VALUES(uniqueness)");
			$jobId = (int)$db->query("SELECT ai_job_id FROM {$prefix}np_ai_job WHERE job_id = $jobKey")->row['ai_job_id'];
			$db->query("INSERT INTO {$prefix}np_article_meta (article_id, lead, faq, source, ai_job_id, status, publish_at)
				VALUES ($id, " . $q($data['lead']) . ", " . $q(json_encode($faq, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) . ",
				'ai', $jobId, 'review', $when) ON DUPLICATE KEY UPDATE lead=VALUES(lead), faq=VALUES(faq), publish_at=VALUES(publish_at)");
			$db->query("INSERT INTO {$prefix}np_blog_draft (article_id, image_hints) VALUES
				($id, " . $q(json_encode($hints, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) . ")
				ON DUPLICATE KEY UPDATE image_hints=VALUES(image_hints)");
			$db->query('COMMIT');
			$this->cache->delete('article');
			$this->cache->delete('seopro');
			return array($existing ? 200 : 201, $this->result($id));
		} finally {
			$db->query('ROLLBACK'); // Для ранних возвратов, если транзакция ещё открыта.
			$db->query("DO RELEASE_LOCK($lock)");
		}
	}

	private function articleStatus($id) {
		if (!$id) {
			return array(404, array());
		}
		$row = $this->db->query("SELECT a.status, a.date_modified, m.status AS editorial
			FROM " . DB_PREFIX . "np_article_meta m LEFT JOIN " . DB_PREFIX . "article a USING (article_id)
			WHERE m.article_id = " . (int)$id . " AND m.source = 'ai'")->row;
		if (!$row) {
			return array(404, array());
		}
		$result = $this->result($id);
		if ($row['status'] === null) {
			$result['status'] = 'rejected';
		} elseif ((int)$row['status']) {
			$result['status'] = 'published';
			$result['url'] = str_replace('&amp;', '&', $this->url->link('blog/article', 'article_id=' . (int)$id, true));
			$result['published_at'] = $row['date_modified'];
		} else {
			$result['status'] = $row['editorial'];
		}
		return array(200, $result);
	}

	private function result($id) {
		$result = array('article_id' => (int)$id, 'status' => 'review');
		$admin = rtrim((string)$this->config->get('np_autoblog_admin_url'), '/');
		if ($admin !== '') {
			$result['admin_url'] = $admin . '/index.php?route=blog/article/edit&article_id=' . (int)$id;
		}
		return $result;
	}

	private function publishedLinks() {
		$rows = $this->db->query("SELECT s.keyword, d.title FROM " . DB_PREFIX . "seo_url s
			JOIN " . DB_PREFIX . "information i ON s.`query` = CONCAT('information_id=', i.information_id)
			JOIN " . DB_PREFIX . "information_description d ON d.information_id = i.information_id
				AND d.language_id = s.language_id
			WHERE i.status = 1 AND s.store_id = 0 AND s.language_id = " . $this->languageId . " ORDER BY s.keyword")->rows;
		$links = array('/' => 'Натяжные потолки');
		foreach ($rows as $row) {
			if (preg_match('/^[a-z0-9-]+$/D', $row['keyword'])) {
				$links['/' . $row['keyword'] . '/'] = $row['title'];
			}
		}
		return $links;
	}

	private function reply($status, array $body) {
		$codes = array(200 => 'OK', 201 => 'Created', 400 => 'Bad Request', 401 => 'Unauthorized', 404 => 'Not Found',
			405 => 'Method Not Allowed', 409 => 'Conflict', 413 => 'Payload Too Large', 429 => 'Too Many Requests', 503 => 'Service Unavailable');
		$this->response->addHeader(($this->request->server['SERVER_PROTOCOL'] ?? 'HTTP/1.1') . " $status " . $codes[$status]);
		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->addHeader('Cache-Control: no-store');
		$this->response->addHeader('X-Robots-Tag: noindex');
		$this->response->setOutput(json_encode((object)$body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE));
	}
}
