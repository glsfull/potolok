<?php

use Np\Review;

class ControllerExtensionModuleNpReviews extends Controller {
	const ROUTE = 'extension/module/np_reviews';

	public function install() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->uninstall();
			$this->model_setting_event->addEvent('np_reviews_menu', 'admin/view/common/column_left/before', 'event/np_reviews/menu');
		}
	}

	public function uninstall() {
		if ($this->user->hasPermission('modify', 'extension/extension/module')) {
			$this->load->model('setting/event');
			$this->model_setting_event->deleteEventByCode('np_reviews_menu');
		}
	}

	public function index() {
		require_once DIR_SYSTEM . 'library/np/review.php';
		$this->load->language(self::ROUTE);
		$heading = $this->language->get('heading_title');
		$this->document->setTitle($heading);
		$token = $this->session->data['user_token'];
		$link = function (array $query = array()) use ($token): string {
			return $this->url->link(self::ROUTE, http_build_query(array('user_token' => $token) + $query), true);
		};
		$prefix = DB_PREFIX;
		$id = Review::id($this->request->get, 'review_id');
		$row = $id ? $this->db->query("SELECT * FROM `{$prefix}np_review` WHERE review_id = $id")->row : array();
		if (array_key_exists('photo', $this->request->get)) {
			return $this->photo($row, Review::id($this->request->get, 'photo'));
		}
		$canEdit = $this->user->hasPermission('modify', self::ROUTE);
		$badge = (string)($this->config->get('module_np_reviews_rating_badge') ?? '');
		$error = '';
		if (($this->request->server['REQUEST_METHOD'] ?? '') === 'POST') {
			try {
				if (!$canEdit) {
					throw new InvalidArgumentException('У вашей роли нет прав редактирования.');
				}
				if (Review::field($this->request->post, 'form') === 'rating_badge') {
					$source = Review::field($this->request->post, 'rating_badge');
					if ($source !== '' && Review::ratingBadgeId($source) === '') {
						throw new InvalidArgumentException('Укажите адрес src из кода бейджа в Яндекс Бизнесе.');
					}
					$this->load->model('setting/setting');
					$this->model_setting_setting->editSetting('module_np_reviews', array('module_np_reviews_rating_badge' => $source));
					$this->session->data['np_review_notice'] = 'Виджет рейтинга сохранён.';
					return $this->response->redirect($link());
				} elseif ($row) {
					$this->moderate($row);
				} elseif (!$id) {
					$id = $this->import();
				} else {
					throw new InvalidArgumentException('Отзыв не найден.');
				}
				$this->session->data['np_review_notice'] = 'Отзыв сохранён.';
				return $this->response->redirect($link(array('review_id' => $id)));
			} catch (InvalidArgumentException $exception) {
				$error = $exception->getMessage();
			} catch (Throwable $exception) {
				$this->log->write('np reviews: moderation update failed');
				$error = 'Отзыв не сохранился. Проверьте связи и повторите попытку.';
			}
		}

		$status = Review::field($this->request->get, 'status');
		$status = isset(Review::STATUSES[$status]) ? $status : 'pending';
		$limit = 20;
		$count = $this->db->query("SELECT COUNT(*) AS total FROM `{$prefix}np_review` WHERE status = '$status'")->row;
		$last = max(1, (int)ceil($count['total'] / $limit));
		$page = max(1, min($last, Review::id($this->request->get, 'review_page')));
		$offset = ($page - 1) * $limit;
		$reviews = $this->db->query("SELECT review_id, author_name, rating, source, review_date FROM `{$prefix}np_review`
			WHERE status = '$status' ORDER BY review_date DESC, review_id DESC LIMIT $offset, $limit")->rows;
		foreach ($reviews as &$review) {
			$review['url'] = $link(array('review_id' => $review['review_id'], 'status' => $status, 'review_page' => $page));
		}
		unset($review);
		$photos = array();
		foreach (array_keys(Review::photoNames($row['photos'] ?? null)) as $index) {
			$photos[] = $link(array('review_id' => $id, 'photo' => $index));
		}
		$tabs = array();
		foreach (Review::STATUSES as $key => $label) {
			$tabs[] = array('label' => $label, 'current' => $key === $status, 'url' => $link(array('status' => $key)));
		}
		$notice = $this->session->data['np_review_notice'] ?? '';
		unset($this->session->data['np_review_notice']);
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'header' => $this->load->controller('common/header'), 'column_left' => $this->load->controller('common/column_left'),
			'footer' => $this->load->controller('common/footer'), 'heading_title' => $heading,
			'can_edit' => $canEdit, 'error' => $error, 'notice' => $notice, 'reviews' => $reviews, 'photos' => $photos,
			'statuses' => Review::STATUSES, 'sources' => Review::SOURCES, 'review' => $row,
			'source_url' => Review::providerUrl($row['source_url'] ?? null, $row['source'] ?? ''),
			'video_url' => Review::providerUrl($row['video_url'] ?? null, 'video'),
			'action' => $link($id ? array('review_id' => $id) : array()), 'tabs' => $tabs,
			'previous' => $page > 1 ? $link(array('status' => $status, 'review_page' => $page - 1)) : '',
			'next' => $page < $last ? $link(array('status' => $status, 'review_page' => $page + 1)) : '',
			'new_review' => $link(), 'today' => date('Y-m-d'), 'rating_badge' => $badge
		)));
	}

	private function import(): int {
		$post = $this->request->post;
		$content = Review::content($post);
		$source = Review::field($post, 'source');
		$url = Review::providerUrl(Review::field($post, 'source_url'), $source);
		$date = Review::field($post, 'review_date');
		$parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
		if (!$url || $source === 'video' || !isset(Review::SOURCES[$source]) || $source === 'site') {
			throw new InvalidArgumentException('Укажите ссылку HTTPS на оригинал отзыва в выбранном источнике.');
		}
		if (!$parsed || $parsed->format('Y-m-d') !== $date || $date < '1900-01-01' || $date > date('Y-m-d')) {
			throw new InvalidArgumentException('Укажите дату исходного отзыва.');
		}
		if (Review::field($post, 'consent_publish') !== '1') {
			throw new InvalidArgumentException('Подтвердите право на публикацию отзыва.');
		}
		$name = $this->db->escape($content['author_name']);
		$text = $this->db->escape($content['text']);
		$rating = $content['rating'];
		$url = $this->db->escape($url);
		$this->db->query("INSERT INTO `" . DB_PREFIX . "np_review` SET author_name = '$name', text = '$text',
			rating = $rating, source = '$source', source_url = '$url', review_date = '$date', consent_publish = 1");
		return (int)$this->db->getLastId();
	}

	private function moderate(array $row): void {
		$id = (int)$row['review_id'];
		$post = $this->request->post;
		$status = Review::field($post, 'status');
		$answer = Review::field($post, 'answer');
		$video = Review::field($post, 'video_url');
		if (!isset(Review::STATUSES[$status]) || ($status === 'published' && !(int)$row['consent_publish'])) {
			throw new InvalidArgumentException('Для публикации требуется согласие автора.');
		}
		if (!mb_check_encoding($answer, 'UTF-8') || mb_strlen($answer, 'UTF-8') > 3000) {
			throw new InvalidArgumentException('Ответ компании может содержать до 3000 символов.');
		}
		if ($video !== '' && !Review::providerUrl($video, 'video')) {
			throw new InvalidArgumentException('Укажите ссылку HTTPS на Rutube или VK Видео.');
		}
		$project = $this->relation($post, 'project_id', 'np_project');
		$lead = $this->relation($post, 'lead_id', 'np_lead');
		$type = $this->relation($post, 'product_id', 'product', 'ceiling_type_id');
		$prefix = DB_PREFIX;
		if ($project !== 'NULL' && $this->db->query("SELECT 1 FROM `{$prefix}np_review`
			WHERE project_id = $project AND review_id <> $id")->num_rows) {
			throw new InvalidArgumentException('С этим проектом уже связан отзыв.');
		}
		$video = $video === '' ? 'NULL' : "'" . $this->db->escape($video) . "'";
		$answer = $answer === '' ? 'NULL' : "'" . $this->db->escape($answer) . "'";
		$schema = (int)($status === 'published' && Review::field($post, 'schema_approved') === '1');
		$this->db->query("UPDATE `{$prefix}np_review` SET status = '$status', project_id = $project,
			lead_id = $lead, ceiling_type_id = $type, video_url = $video, schema_approved = $schema,
			answered_at = CASE WHEN $answer IS NULL THEN NULL WHEN NOT (answer <=> $answer) THEN NOW() ELSE answered_at END,
			answer = $answer WHERE review_id = $id");
	}

	private function relation(array $post, string $key, string $table, ?string $field = null): string {
		$field = $field ?? $key;
		if (Review::field($post, $field) === '') {
			return 'NULL';
		}
		$value = Review::id($post, $field);
		if (!$value || !$this->db->query("SELECT 1 FROM `" . DB_PREFIX . "$table` WHERE $key = $value")->num_rows) {
			throw new InvalidArgumentException('Проект, заявка или тип потолка с указанным номером не найдены.');
		}
		return (string)$value;
	}

	private function photo(array $row, int $index) {
		$file = Review::photoNames($row['photos'] ?? null)[$index] ?? '';
		$data = $file === '' ? false : @file_get_contents(Review::photoPath($file));
		$this->response->addHeader('Cache-Control: private, no-store');
		if ($data === false) {
			$this->response->addHeader('HTTP/1.1 404 Not Found');
			return;
		}
		$this->response->addHeader('X-Content-Type-Options: nosniff');
		$this->response->addHeader('Content-Type: image/webp');
		$this->response->setOutput($data);
	}
}
