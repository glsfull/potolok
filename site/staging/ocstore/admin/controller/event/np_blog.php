<?php
use Np\BlogContent;

class ControllerEventNpBlog extends Controller {
	public function checkForm(&$route, &$args) {
		if (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST' || !$this->user->hasPermission('modify', 'blog/article')) {
			return;
		}
		$descriptions = $this->request->post['article_description'] ?? array();
		foreach ($this->db->query("SELECT language_id FROM " . DB_PREFIX . "language WHERE status = 0")->rows as $inactive) {
			$id = $inactive['language_id'];
			if (isset($descriptions[$id]) && !array_filter($descriptions[$id], 'trim')) {
				unset($descriptions[$id]);
			}
		}
		$this->request->post['article_description'] = $descriptions;
		if (!empty($this->request->post['status']) && !$this->valid($descriptions)) {
			$this->request->server['REQUEST_METHOD'] = 'GET';
			$this->registry->set('np_blog_error', true);
		}
	}

	public function checkBulk(&$route, &$args) {
		if (empty($this->request->post['selected'])) {
			return;
		}
		$this->load->model('blog/article');
		foreach ((array)$this->request->post['selected'] as $id) {
			if (!$this->user->hasPermission('modify', 'blog/article') ||
				!$this->valid($this->model_blog_article->getArticleDescriptions((int)$id))) {
				unset($this->request->post['selected']);
				$this->registry->set('np_blog_error', true);
				break;
			}
		}
	}

	public function showError(&$route, &$data) {
		if ($this->registry->get('np_blog_error')) {
			$data['error_warning'] = 'Для публикации нужен текст от 1 100 слов и пять разных загруженных изображений с alt в теле статьи.';
		}
	}

	private function valid(array $descriptions) {
		require_once DIR_SYSTEM . 'library/np/blogcontent.php';
		$languages = $this->db->query("SELECT language_id FROM " . DB_PREFIX . "language WHERE status = 1")->rows;
		foreach ($languages as $language) {
			$html = $descriptions[$language['language_id']]['description'] ?? '';
			$body = BlogContent::body(html_entity_decode($html, ENT_QUOTES, 'UTF-8'));
			if (!$body || BlogContent::words($body) < BlogContent::MIN_WORDS ||
				BlogContent::images($body, DIR_IMAGE, HTTPS_CATALOG) < BlogContent::MIN_IMAGES) {
				return false;
			}
		}
		return !empty($languages);
	}
}
