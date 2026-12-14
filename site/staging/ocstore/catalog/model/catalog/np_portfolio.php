<?php

use Np\Portfolio;
use Np\Review;

class ModelCatalogNpPortfolio extends Model {
	public function choices(): array {
		return Portfolio::choices($this->db, $this->config);
	}

	public function catalog(array $selected, array $choices, int $page): array {
		$prefix = DB_PREFIX;
		$conditions = array();
		foreach (Portfolio::RELATIONS as $filter => $entity) {
			if (!empty($selected[$filter])) {
				$ids = implode(',', $this->choiceIds($choices[$filter], $selected[$filter]));
				$conditions[] = "EXISTS (SELECT 1 FROM `{$prefix}np_project_relation` r WHERE r.project_id = p.project_id
					AND r.entity_type = '$entity' AND r.entity_id IN ($ids))";
			}
		}
		if (!empty($selected['district'])) {
			$conditions[] = 'p.region_id IN (' . implode(',', $this->choiceIds($choices['district'], $selected['district'])) . ')';
		}
		foreach (array('area' => 'p.area_m2', 'budget' => 'p.price_total') as $filter => $column) {
			$ranges = array();
			foreach ($choices[$filter] as $choice) {
				if (in_array($choice['slug'], $selected[$filter] ?? array(), true)) {
					$range = "$column >= " . (int)$choice['lower'];
					if ($choice['upper'] !== null) {
						$range .= " AND $column < " . (int)$choice['upper'];
					}
					$ranges[] = '(' . $range . ')';
				}
			}
			if ($ranges) {
				$conditions[] = '(' . implode(' OR ', $ranges) . ')';
			}
		}
		$limit = Portfolio::PAGE_SIZE;
		return $this->cards($conditions, $limit + 1, ($page - 1) * $limit, $choices);
	}

	public function featured(int $landing = 0): array {
		$prefix = DB_PREFIX;
		$entity = $landing <= 19 ? 'ceiling_page' : 'room_page';
		$where = $landing ? "EXISTS (SELECT 1 FROM `{$prefix}np_project_relation` r WHERE r.project_id = p.project_id
			AND r.entity_type = '$entity' AND r.entity_id = $landing)" : 'p.show_on_home = 1';
		return $this->cards(array($where), 6, 0, null);
	}

	public function related(int $id, array $choices): array {
		$prefix = DB_PREFIX;
		return $this->cards(array("p.project_id <> $id", "EXISTS (SELECT 1 FROM `{$prefix}np_project_relation` r
			JOIN `{$prefix}np_project_relation` f USING (entity_type, entity_id)
			WHERE r.project_id = p.project_id AND f.project_id = $id AND r.entity_type IN ('ceiling_page', 'room_page'))"), 4, 0, $choices);
	}

	public function nearStation(int $region): array {
		return $region > 0 ? $this->cards(array("p.region_id = $region"), 3, 0, null) : array();
	}

	public function withLinks(array $projects): array {
		$base = rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
		foreach ($projects as &$project) {
			$project['url'] = $base . Portfolio::PATH . $project['slug'] . '/';
			$project['cover'] = Portfolio::file($project['image'])
				? $base . 'index.php?route=information/np_portfolio/photo&image_id=' . (int)$project['image_id'] . '&size=thumb' : '';
		}
		return $projects;
	}

	public function project(string $slug): array {
		$prefix = DB_PREFIX;
		$slug = $this->db->escape($slug);
		return $this->db->query("SELECT p.*, r.name AS region FROM `{$prefix}np_project` p
			LEFT JOIN `{$prefix}np_region` r ON r.region_id = p.region_id WHERE p.slug = '$slug' AND p.status = 1")->row;
	}

	public function images(int $id): array {
		return $this->db->query('SELECT image_id, image, kind, alt, width, height FROM `' . DB_PREFIX . 'np_project_image`'
			. " WHERE project_id = $id ORDER BY is_cover DESC, sort, image_id LIMIT 40")->rows;
	}

	public function photo(int $id): array {
		$prefix = DB_PREFIX;
		return $this->db->query("SELECT i.image FROM `{$prefix}np_project_image` i
			JOIN `{$prefix}np_project` p USING (project_id) WHERE i.image_id = $id AND p.status = 1")->row;
	}

	public function reviews(int $id): array {
		$public = Review::PUBLIC_ROWS;
		return $this->db->query('SELECT author_name, rating, text FROM `' . DB_PREFIX . 'np_review`'
			. " WHERE $public AND project_id = $id ORDER BY review_date DESC, review_id DESC LIMIT 3")->rows;
	}

	private function cards(array $conditions, int $limit, int $offset, ?array $choices): array {
		$prefix = DB_PREFIX;
		$where = implode(' AND ', array_merge(array('p.status = 1'), $conditions));
		$rows = $this->db->query("SELECT p.project_id, p.slug, p.title, p.area_m2, p.price_total, p.duration_days,
			p.address_district, g.name AS region, i.image_id, i.image, i.alt, i.width, i.height
			FROM `{$prefix}np_project` p LEFT JOIN `{$prefix}np_region` g ON g.region_id = p.region_id
			LEFT JOIN `{$prefix}np_project_image` i ON i.image_id = (SELECT image_id FROM `{$prefix}np_project_image`
				WHERE project_id = p.project_id ORDER BY is_cover DESC, sort, image_id LIMIT 1)
			WHERE $where ORDER BY p.sort, p.completed_at DESC, p.project_id DESC LIMIT $offset, $limit")->rows;
		if (!$rows) {
			return array();
		}
		$choices = $choices ?? $this->choices();
		$ids = implode(',', array_map('intval', array_column($rows, 'project_id')));
		$labels = array();
		foreach (Portfolio::RELATIONS as $filter => $entity) {
			$labels[$entity] = array_column($choices[$filter], 'name', 'id');
		}
		$tags = array();
		foreach ($this->db->query("SELECT project_id, entity_type, entity_id FROM `{$prefix}np_project_relation`
			WHERE project_id IN ($ids) ORDER BY entity_type, entity_id")->rows as $relation) {
			$name = $labels[$relation['entity_type']][$relation['entity_id']] ?? '';
			if ($name !== '') {
				$tags[$relation['project_id']][] = $name;
			}
		}
		foreach ($rows as &$row) {
			$row['tags'] = $tags[$row['project_id']] ?? array();
		}
		return array_values(array_filter($rows, static function ($row) { return Portfolio::slug($row['slug']); }));
	}

	private function choiceIds(array $choices, array $selected): array {
		return array_map('intval', array_intersect_key(array_column($choices, 'id', 'slug'), array_flip($selected)));
	}
}
