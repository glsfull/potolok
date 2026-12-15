<?php

use Np\Consent;
use Np\Review;

class ControllerInformationNpReviews extends Controller {
	const ROUTE = 'information/np_reviews';
	const PATH = 'otzyvy/';

	public function route(&$route) {
		if (strcasecmp(trim($this->path(), '/'), 'otzyvy') === 0) {
			$this->request->get['route'] = $route = self::ROUTE;
		}
	}

	public function featured(&$route, &$data) {
		if ($route === 'information/np_landing') {
			if (!in_array('reviews', array_column($data['blocks'], 'type'), true)) {
				return;
			}
			$this->featuredRows(0, $data);
			return;
		}
		$id = $route === 'common/home' ? 0 : (int)($this->request->get['information_id'] ?? 0);
		if ($route !== 'common/home' && !(($id >= 11 && $id <= 19) || ($id >= 21 && $id <= 26))) {
			return;
		}
		$this->featuredRows($id, $data);
	}

	private function featuredRows(int $id, array &$data) {
		require_once DIR_SYSTEM . 'library/np/review.php';
		$prefix = DB_PREFIX;
		$conditions = Review::PUBLIC_ROWS;
		if ($id) {
			$entity = $id <= 19 ? 'ceiling_page' : 'room_page';
			$conditions .= " AND EXISTS (SELECT 1 FROM `{$prefix}np_project` p
				JOIN `{$prefix}np_project_relation` f USING (project_id) WHERE p.project_id = r.project_id
				AND p.status = 1 AND f.entity_type = '$entity' AND f.entity_id = $id)";
		}
		$data['np_featured_reviews'] = $this->db->query("SELECT review_id, author_name, rating, text, answer,
			project_id, lead_id, review_date FROM `{$prefix}np_review` r WHERE $conditions
			ORDER BY review_date DESC, review_id DESC LIMIT 3")->rows;
		$data['np_reviews_page'] = $this->base() . self::PATH;
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/review.php';
		$base = $this->base();
		$canonical = $base . self::PATH;
		$method = $this->request->server['REQUEST_METHOD'] ?? '';
		if ($this->path() !== self::PATH) {
			if ($method !== 'GET' && $method !== 'HEAD') {
				return $this->notFound();
			}
			$parameters = $this->request->get;
			unset($parameters['route'], $parameters['_route_']);
			$query = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
			return $this->response->redirect($canonical . ($query === '' ? '' : '?' . $query), 301);
		}
		if ($method !== 'GET' && $method !== 'HEAD' && $method !== 'POST') {
			return $this->notFound();
		}

		$this->response->addHeader('Cache-Control: private, no-store');
		$error = '';
		if ($method === 'POST') {
			$error = $this->submit();
			if ($error === '') {
				$this->session->data['np_review_received'] = true;
				return $this->response->redirect($canonical . '#review-form', 303);
			}
		}

		$this->session->data['np_review_csrf'] = $this->session->data['np_review_csrf'] ?? bin2hex(random_bytes(24));
		$token = $this->session->data['np_review_csrf'];
		$received = !empty($this->session->data['np_review_received']);
		unset($this->session->data['np_review_received']);
		$rating = min(5, Review::id($this->request->get, 'rating'));
		$type = min(2147483647, Review::id($this->request->get, 'type'));
		$prefix = DB_PREFIX;
		$public = Review::PUBLIC_ROWS;
		$conditions = $public . ($rating ? " AND rating = $rating" : '') . ($type ? " AND ceiling_type_id = $type" : '');
		$summary = $this->db->query("SELECT COUNT(*) AS total, ROUND(AVG(rating), 1) AS average FROM `{$prefix}np_review` WHERE $public")->row;
		$total = ($type || $rating) ? (int)$this->db->query("SELECT COUNT(*) AS total FROM `{$prefix}np_review` WHERE $conditions")->row['total']
			: (int)$summary['total'];
		$last = max(1, (int)ceil($total / Review::PAGE_SIZE));
		$page = max(1, min($last, Review::id($this->request->get, 'p')));
		$offset = ($page - 1) * Review::PAGE_SIZE;
		$limit = Review::PAGE_SIZE;
		$rows = $this->db->query("SELECT review_id, author_name, rating, text, photos, source, source_url, video_url,
			project_id, lead_id, review_date, answer, status, consent_publish, schema_approved FROM `{$prefix}np_review` WHERE $conditions
			ORDER BY review_date DESC, review_id DESC LIMIT $offset, $limit")->rows;
		$reviews = array();
		foreach ($rows as $row) {
			$id = (int)$row['review_id'];
			$row['verified'] = $row['project_id'] !== null || $row['lead_id'] !== null;
			$row['source_name'] = Review::SOURCES[$row['source']] ?? '';
			$row['source_url'] = Review::providerUrl($row['source_url'], $row['source']);
			$row['video_url'] = Review::providerUrl($row['video_url'], 'video');
			$photos = $row['photos'];
			$row['photos'] = array();
			foreach (array_keys(Review::photoNames($photos)) as $index) {
				$row['photos'][] = $base . 'index.php?route=' . self::ROUTE . "/photo&review_id=$id&n=$index";
			}
			$reviews[] = $row;
		}

		$query = array_filter(array('rating' => $rating, 'type' => $type));
		$graph = !$query && $method !== 'POST' ? Review::schema($rows, $base, (string)$this->config->get('config_name')) : array();
		$badge = (string)($this->config->get('module_np_reviews_rating_badge') ?? '');
		$badgeId = Review::ratingBadgeId($badge);
		$loadBadge = false;
		if ($badgeId !== '' && $this->config->get('module_np_cookie_status')) {
			require_once DIR_SYSTEM . 'library/np/consent.php';
			$choice = Consent::read($this->request->cookie[Consent::COOKIE] ?? null,
				$this->config->get('np_cookie_signing_key'), Consent::version($this->config));
			$loadBadge = !empty($choice['categories']['marketing']);
		}
		$pageUrl = static function (int $number) use ($canonical, $query): string {
			$arguments = $query;
			if ($number > 1) {
				$arguments['p'] = $number;
			}
			return $canonical . ($arguments ? '?' . http_build_query($arguments) : '');
		};
		$lang = (int)$this->config->get('config_language_id');
		$store = (int)$this->config->get('config_store_id');
		$types = $this->db->query("SELECT DISTINCT d.product_id AS id, d.name
			FROM `{$prefix}np_review` r JOIN `{$prefix}product_description` d ON d.product_id = r.ceiling_type_id
			JOIN `{$prefix}product_to_store` s ON s.product_id = d.product_id
			WHERE r.status = 'published' AND r.consent_publish = 1 AND r.rating BETWEEN 1 AND 5
			AND d.language_id = $lang AND s.store_id = $store ORDER BY d.name")->rows;
		$this->document->setTitle('Отзывы о натяжных потолках');
		$this->document->setDescription('Отзывы о замере и установке натяжных потолков. Расскажите, как прошёл ваш монтаж.');
		$this->document->addLink($query ? $canonical : $pageUrl($page), 'canonical');
		if ($query || !$summary['total'] || $method === 'POST') {
			$this->document->setRobots('noindex,follow');
		}
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer'),
			'base' => $base, 'canonical' => $canonical, 'reviews' => $reviews, 'summary' => $summary,
			'np_seo_graph' => $graph ? json_encode($graph, JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : '',
			'rating_badge' => $loadBadge ? $badge : '', 'rating_link' => $badgeId ? "https://yandex.ru/maps/org/$badgeId/reviews/" : '',
			'rating' => $rating, 'type' => $type, 'types' => $types, 'page' => $page, 'last' => $last,
			'previous' => $page > 1 ? $pageUrl($page - 1) : '', 'next' => $page < $last ? $pageUrl($page + 1) : '',
			'csrf' => $token, 'received' => $received, 'error' => $error,
			'input' => array(
				'author_name' => Review::field($this->request->post, 'author_name'),
				'text' => Review::field($this->request->post, 'text'),
				'rating' => Review::id($this->request->post, 'rating'),
				'consent_publish' => Review::field($this->request->post, 'consent_publish')
			)
		)));
	}

	public function photo() {
		require_once DIR_SYSTEM . 'library/np/review.php';
		$id = Review::id($this->request->get, 'review_id');
		$index = Review::id($this->request->get, 'n');
		$prefix = DB_PREFIX;
		$public = Review::PUBLIC_ROWS;
		$row = $this->db->query("SELECT photos FROM `{$prefix}np_review` WHERE review_id = $id AND $public")->row;
		$file = Review::photoNames($row['photos'] ?? null)[$index] ?? '';
		$contents = $file === '' ? false : @file_get_contents(Review::photoPath($file));
		if ($contents === false) {
			return $this->notFound();
		}
		$this->response->addHeader('Content-Type: image/webp');
		$this->response->addHeader('X-Content-Type-Options: nosniff');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->setOutput($contents);
	}

	private function submit(): string {
		$post = $this->request->post;
		$token = $this->session->data['np_review_csrf'] ?? '';
		if ($token === '' || !hash_equals($token, Review::field($post, 'csrf'))) {
			$this->response->addHeader('HTTP/1.1 403 Forbidden');
			return 'Обновите страницу и отправьте отзыв ещё раз.';
		}
		$photos = array();
		try {
			$content = Review::content($post);
			if (Review::field($post, 'website') !== '' || Review::field($post, 'consent_publish') !== '1') {
				throw new InvalidArgumentException('Подтвердите согласие на обработку данных и публикацию отзыва.');
			}
			$salt = $this->config->get('np_lead_salt') ?: hash_hmac('sha256', 'np_reviews', DB_PASSWORD);
			$ip = hash_hmac('sha256', $this->request->server['REMOTE_ADDR'] ?? '', $salt);
			$bucket = hash('sha256', 'review:' . $ip);
			$prefix = DB_PREFIX;
			$window = gmdate('Y-m-d H:i:s', intdiv(time(), 3600) * 3600);
			$this->db->query("INSERT INTO `{$prefix}np_ratelimit` (bucket, window_start, window_sec, hits)
				VALUES ('$bucket', '$window', 3600, 1) ON DUPLICATE KEY UPDATE hits = hits + 1");
			$hits = $this->db->query("SELECT hits FROM `{$prefix}np_ratelimit` WHERE bucket = '$bucket'
				AND window_start = '$window' AND window_sec = 3600")->row['hits'];
			if ((int)$hits > 3) {
				$this->response->addHeader('HTTP/1.1 429 Too Many Requests');
				return 'За последний час уже отправлено несколько отзывов. Попробуйте позже.';
			}
			$photos = Review::storePhotos($this->request->files['photos'] ?? array());
			$name = $this->db->escape($content['author_name']);
			$text = $this->db->escape($content['text']);
			$rating = $content['rating'];
			$images = $this->db->escape(json_encode($photos));
			$this->db->query("INSERT INTO `{$prefix}np_review` SET author_name = '$name', text = '$text',
				rating = $rating, photos = '$images', review_date = CURRENT_DATE, consent_publish = 1, ip_hash = '$ip'");
			unset($this->session->data['np_review_csrf']);
			return '';
		} catch (InvalidArgumentException $exception) {
			$this->response->addHeader('HTTP/1.1 422 Unprocessable Entity');
			return $exception->getMessage();
		} catch (Throwable $exception) {
			Review::removePhotos($photos);
			$this->log->write('np reviews: submission failed');
			$this->response->addHeader('HTTP/1.1 500 Internal Server Error');
			return 'Отзыв не сохранился. Попробуйте отправить его ещё раз.';
		}
	}

	private function notFound() {
		$this->response->addHeader('HTTP/1.1 404 Not Found');
		$this->response->addHeader('Cache-Control: private, no-store');
		$this->response->setOutput('Страница не найдена.');
	}

	private function path(): string {
		$path = explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0];
		$root = parse_url($this->base(), PHP_URL_PATH) ?: '/';
		return strpos($path, $root) === 0 ? substr($path, strlen($root)) : '';
	}

	private function base(): string {
		return rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
	}
}
