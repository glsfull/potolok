<?php

class ControllerEventNpRedirect extends Controller {
	private const MODELS = array(
		'blog/article/editArticle' => array('article', 'article_id', '/blog/'),
		'blog/category/editCategory' => array('blog_category', 'blog_category_id', '/blog/'),
		'catalog/information/editInformation' => array('information', 'information_id', '/')
	);

	public function before(&$route, &$args) {
		$definition = self::MODELS[$route] ?? null;
		$id = (int)($args[0] ?? 0);
		if (!$definition || !$id) {
			return;
		}
		$this->registry->set('np_redirect_previous', $this->path($definition, $id));
	}

	public function after(&$route, &$args, &$output) {
		$definition = self::MODELS[$route] ?? null;
		$id = (int)($args[0] ?? 0);
		$previous = $this->registry->get('np_redirect_previous');
		if (!$definition || !$id || !$previous) {
			return;
		}
		$current = $this->path($definition, $id);
		if ($current === '' || $current === $previous) {
			return;
		}
		$prefix = DB_PREFIX;
		$source = $this->db->escape(rtrim($previous, '/'));
		$oldTarget = $this->db->escape($previous);
		$target = $this->db->escape($current);
		$hash = hash('sha256', rtrim($previous, '/'));
		$restored = hash('sha256', rtrim($current, '/'));
		$table = $definition[0];
		$this->db->query("UPDATE `{$prefix}np_redirect` SET active = 0 WHERE source_hash = '$restored' AND is_auto = 1");
		$this->db->query("UPDATE `{$prefix}np_redirect` SET target_path = '$target' WHERE target_path = '$oldTarget' AND active = 1");
		$this->db->query("INSERT INTO `{$prefix}np_redirect` (source_hash, source_path, target_path, is_auto, entity_type, entity_id)
			VALUES ('$hash', '$source', '$target', 1, '$table', $id)
			ON DUPLICATE KEY UPDATE target_path = IF(is_auto = 1, VALUES(target_path), target_path),
			active = IF(is_auto = 1, 1, active)");
		$this->db->query("UPDATE `{$prefix}np_404_log` SET resolved = 1 WHERE path_hash = '$hash'");
	}

	private function path(array $definition, $id) {
		list($table, $key, $section) = $definition;
		$lang = (int)$this->config->get('config_language_id');
		$prefix = DB_PREFIX;
		$row = $this->db->query("SELECT u.keyword FROM `{$prefix}{$table}` p
			JOIN `{$prefix}seo_url` u ON u.`query` = CONCAT('$key=', p.$key)
			WHERE p.$key = $id AND p.status = 1 AND u.store_id = 0 AND u.language_id = $lang
			ORDER BY u.seo_url_id LIMIT 1")->row;
		$keyword = $row['keyword'] ?? '';
		$slug = $section === '/blog/' ? preg_replace('#^blog/#', '', $keyword) : $keyword;
		if ($slug === '' || !preg_match('#^[a-z0-9-]+(?:/[a-z0-9-]+){0,2}$#D', $slug)) {
			return '';
		}
		return $section . $slug . '/';
	}
}
