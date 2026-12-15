<?php
use Np\Landing;
use Np\Review;

class ControllerExtensionModuleNpLanding extends Controller {
	const ROUTE = 'extension/module/np_landing';

	public function index() {
		require_once DIR_SYSTEM . 'library/np/landing.php';
		require_once DIR_SYSTEM . 'library/np/review.php';
		$this->document->setTitle('SEO-лендинги');
		$prefix = DB_PREFIX;
		$link = $this->url->link(self::ROUTE, 'user_token=' . $this->session->data['user_token'], true);
		$listLink = $link;
		$choices = array();
		$list = $this->db->query("SELECT c.cluster_id, c.target_url, c.name, c.meta_title, c.meta_description, c.h1,
			l.landing_id, l.title, l.status FROM `{$prefix}np_keyword_cluster` c
			LEFT JOIN `{$prefix}np_landing` l ON l.slug = c.target_url AND l.cluster_id = c.cluster_id
			WHERE NOT EXISTS (SELECT 1 FROM `{$prefix}seo_url` s WHERE s.keyword = SUBSTRING_INDEX(TRIM(TRAILING '/' FROM c.target_url), '/', -1))
			ORDER BY c.target_url")->rows;
		foreach ($list as $item) {
			if (Landing::type($item['target_url'])) {
				$choices[$item['cluster_id']] = $item;
			}
		}
		$id = Review::id($this->request->get, 'cluster_id');
		$choice = $choices[$id] ?? array();
		$canEdit = $this->user->hasPermission('modify', self::ROUTE);
		$fields = $choice;
		$error = '';
		if ($choice) {
			$link .= '&amp;cluster_id=' . $id;
			$rowId = (int)$choice['landing_id'];
			$row = $this->db->query("SELECT * FROM `{$prefix}np_landing` WHERE landing_id = $rowId")->row;
			$fields = $row ?: array('title' => $choice['name']) + $choice;
			foreach (json_decode($row['content'] ?? '[]', true) ?: array() as $position => $block) {
				$key = $block['type'];
				$fields['order'][$key] = $position + 1;
				$fields[$key] = implode("\n", array_map(function ($pair) { return implode(' | ', $pair); }, $block['rows']));
			}
			if ($this->request->server['REQUEST_METHOD'] === 'POST') {
				if (!$canEdit) {
					$this->response->addHeader('HTTP/1.1 403 Forbidden');
					$error = 'Недостаточно прав для записи.';
				} else {
					$post = $this->request->post;
					$fields = array('order' => is_array($post['order'] ?? null) ? $post['order'] : array());
					foreach (array_merge(array('title', 'meta_title', 'meta_description', 'h1', 'intro', 'status', 'robots'), array_keys(Landing::BLOCKS)) as $key) {
						$fields[$key] = Review::field($post, $key);
					}
					try {
						$this->save($rowId, $choice, $fields, $post);
						return $this->response->redirect($link . '&amp;saved=1');
					} catch (InvalidArgumentException $exception) {
						$error = $exception->getMessage();
					} catch (Throwable $exception) {
						$error = 'Ошибка записи. Проверьте уникальность адреса.';
					}
				}
			}
		}
		$this->response->setOutput($this->load->view(self::ROUTE, array(
			'list' => $listLink, 'choices' => $choices, 'choice' => $choice, 'action' => $link, 'fields' => $fields,
			'blocks' => Landing::BLOCKS, 'error' => $error, 'can_edit' => $canEdit,
			'saved' => isset($this->request->get['saved']), 'header' => $this->load->controller('common/header'),
			'column_left' => $this->load->controller('common/column_left'), 'footer' => $this->load->controller('common/footer')
		)));
	}

	private function save(int $rowId, array $choice, array $fields, array $post) {
		$blocks = Landing::blocks($post, DIR_CATALOG . 'view/theme/potolki/image/photo/');
		$values = array();
		foreach (array('title' => 255, 'meta_title' => 255, 'meta_description' => 500, 'h1' => 255, 'intro' => 4000) as $key => $limit) {
			if ($fields[$key] === '' || mb_strlen($fields[$key]) > $limit) {
				throw new InvalidArgumentException("Проверьте поле $key (от 1 до $limit символов).");
			}
			$values[$key] = $fields[$key];
		}
		$values['content'] = json_encode($blocks, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
		$values['status'] = $fields['status'] === '1' ? '1' : '0';
		$values['robots'] = $fields['robots'] === 'index,follow' ? 'index,follow' : 'noindex,follow';
		$values['slug'] = $choice['target_url'];
		$values['type'] = Landing::type($values['slug']);
		$values['cluster_id'] = (int)$choice['cluster_id'];
		$set = array();
		foreach ($values as $key => $value) {
			$set[] = "`$key` = '" . $this->db->escape($value) . "'";
		}
		$table = DB_PREFIX . 'np_landing';
		$sql = implode(', ', $set);
		$this->db->query($rowId ? "UPDATE `$table` SET $sql WHERE landing_id = $rowId" : "INSERT INTO `$table` SET $sql");
	}
}
