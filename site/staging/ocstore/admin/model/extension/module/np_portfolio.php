<?php

use Np\Photo;
use Np\Portfolio;
use Np\Review;

class ModelExtensionModuleNpPortfolio extends Model {
	const TEXT = array('title' => 255, 'h1' => 255, 'meta_title' => 255, 'meta_description' => 500,
		'address_district' => 128, 'task_text' => 4000, 'solution_text' => 8000, 'materials' => 4000);

	public function listProjects(int $page): array {
		$limit = 21;
		$offset = ($page - 1) * ($limit - 1);
		return $this->db->query('SELECT project_id, title, slug, status, updated_at FROM `' . DB_PREFIX . 'np_project`'
			. " ORDER BY project_id DESC LIMIT $offset, $limit")->rows;
	}

	public function getProject(int $id): array {
		return $this->db->query('SELECT * FROM `' . DB_PREFIX . 'np_project`' . " WHERE project_id = $id")->row;
	}

	public function images(int $id): array {
		return $this->db->query('SELECT * FROM `' . DB_PREFIX . 'np_project_image`'
			. " WHERE project_id = $id ORDER BY sort, image_id LIMIT 40")->rows;
	}

	public function relations(int $id): array {
		$rows = $this->db->query('SELECT entity_type, entity_id FROM `' . DB_PREFIX . 'np_project_relation`'
			. " WHERE project_id = $id")->rows;
		$result = array();
		foreach ($rows as $row) {
			$result[$row['entity_type']][] = (int)$row['entity_id'];
		}
		return $result;
	}

	public function save(int $id, array $input, array $uploads, array $choices): int {
		$prefix = DB_PREFIX;
		$row = $this->data($input, $choices);
		$relations = $this->validatedRelations($input, $choices);
		$added = $removed = array();
		$this->db->query('START TRANSACTION');
		try {
			$current = $id ? $this->db->query("SELECT slug, updated_at FROM `{$prefix}np_project` WHERE project_id = $id FOR UPDATE")->row : array();
			if ($id && (!$current || Review::field($input, 'updated_at') !== $current['updated_at'])) {
				throw new InvalidArgumentException('Проект изменился. Откройте свежую карточку перед сохранением.');
			}
			$slug = $current['slug'] ?? Review::field($input, 'slug');
			if (!Portfolio::slug($slug) || $slug === 'page') {
				throw new InvalidArgumentException('Укажите ЧПУ из строчных латинских букв, цифр и дефисов.');
			}
			if ($this->db->query("SELECT project_id FROM `{$prefix}np_project` WHERE slug = " . $this->quote($slug)
				. " AND project_id <> $id")->num_rows) {
				throw new InvalidArgumentException('Этот адрес проекта уже используется.');
			}
			$fields = array();
			foreach ($row as $key => $value) {
				$fields[] = "`$key` = " . $this->quote($value);
			}
			$fields = implode(', ', $fields);
			if ($id) {
				$this->db->query("UPDATE `{$prefix}np_project` SET $fields, updated_at = GREATEST(NOW(), updated_at + INTERVAL 1 SECOND) WHERE project_id = $id");
			} else {
				$this->db->query("INSERT INTO `{$prefix}np_project` SET $fields, slug = " . $this->quote($slug));
				$id = (int)$this->db->getLastId();
			}
			$photos = $this->images($id);
			$removed = $this->updateImages($id, $photos, $input);
			$added = $this->addImages($id, $uploads, 40 - count($photos) + count($removed));
			if ($row['status'] && count($photos) - count($removed) + count($added) === 0) {
				throw new InvalidArgumentException('Добавьте фотографию перед публикацией.');
			}
			foreach ($relations as $entity => $ids) {
				$this->db->query("DELETE FROM `{$prefix}np_project_relation` WHERE project_id = $id AND entity_type = '$entity'");
				foreach ($ids as $target) {
					$this->db->query("INSERT INTO `{$prefix}np_project_relation` SET project_id = $id, entity_type = '$entity', entity_id = $target");
				}
			}
			$this->db->query('COMMIT');
		} catch (Throwable $exception) {
			$this->db->query('ROLLBACK');
			$this->removeFiles($added);
			throw $exception;
		}
		$this->removeFiles($removed);
		return $id;
	}

	public function deleteDraft(int $id): void {
		$prefix = DB_PREFIX;
		$this->db->query('START TRANSACTION');
		try {
			$row = $this->db->query("SELECT status FROM `{$prefix}np_project` WHERE project_id = $id FOR UPDATE")->row;
			if (!$row || $row['status']) {
				throw new InvalidArgumentException('Снимите проект с публикации перед удалением.');
			}
			$removed = array_column($this->images($id), 'image');
			$this->db->query("DELETE FROM `{$prefix}np_project` WHERE project_id = $id");
			$this->db->query('COMMIT');
		} catch (Throwable $exception) {
			$this->db->query('ROLLBACK');
			throw $exception;
		}
		$this->removeFiles($removed);
	}

	private function data(array $input, array $choices): array {
		$row = array();
		foreach (self::TEXT as $key => $limit) {
			$value = Review::field($input, $key);
			if (!mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $limit) {
				throw new InvalidArgumentException('Проверьте длину текстовых полей.');
			}
			$row[$key] = $value;
		}
		$row['show_on_home'] = Review::field($input, 'show_on_home') === '1' ? 1 : 0;
		$row['status'] = Review::field($input, 'status') === '1' ? 1 : 0;
		if ($row['title'] === '' || ($row['status'] && (!$row['task_text'] || !$row['solution_text'] || !$row['materials']))) {
			throw new InvalidArgumentException('Укажите название проекта. Для публикации заполните задачу, решение и материалы.');
		}
		if ($row['address_district'] !== '' && !preg_match('/\A[\p{L}\p{M} .«»„“”\'()–-]+\z/u', $row['address_district'])) {
			throw new InvalidArgumentException('Укажите только название района или ЖК без номера дома и квартиры.');
		}
		$region = Review::id($input, 'region_id');
		if ($region && !in_array($region, array_map('intval', array_column($choices['district'], 'id')), true)) {
			throw new InvalidArgumentException('Выберите район из списка.');
		}
		$row['region_id'] = $region ?: null;
		$date = Review::field($input, 'completed_at');
		$parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
		if ($date !== '' && (!$parsed || $parsed->format('Y-m-d') !== $date)) {
			throw new InvalidArgumentException('Проверьте дату монтажа.');
		}
		$row['completed_at'] = $date ?: null;
		foreach (array('area_m2' => 999999.99, 'price_total' => 9999999999.99, 'duration_days' => 65535, 'sort' => 2147483647) as $key => $max) {
			$value = Review::field($input, $key);
			$format = is_int($max) ? '/\A\d{1,10}\z/' : '/\A\d{1,10}(?:[.,]\d{1,2})?\z/';
			if ($value !== '' && (!preg_match($format, $value) || (float)str_replace(',', '.', $value) > $max)) {
				throw new InvalidArgumentException('Проверьте площадь, цену, длительность и порядок показа.');
			}
			$row[$key] = $value !== '' ? str_replace(',', '.', $value) : ($key === 'sort' ? 0 : null);
		}
		$video = Review::field($input, 'video_url');
		$row['video_url'] = Review::providerUrl($video, 'video');
		if ($video !== '' && !$row['video_url']) {
			throw new InvalidArgumentException('Для видео используйте ссылку HTTPS на Rutube или VK Видео.');
		}
		$estimate = Review::field($input, 'estimate');
		if ($estimate !== '' && (Review::field($input, 'estimate_consent') !== '1' || mb_strlen($estimate) > 4000)) {
			throw new InvalidArgumentException('Для сметы длиной до 4 000 символов подтвердите согласие клиента.');
		}
		$row['estimate'] = $estimate === '' ? null : json_encode($estimate, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
		$preset = Portfolio::preset(is_array($input['calc'] ?? null) ? $input['calc'] : array());
		$row['calc_preset'] = $preset ? json_encode($preset, JSON_THROW_ON_ERROR) : null;
		return $row;
	}

	private function validatedRelations(array $input, array $choices): array {
		$result = array();
		foreach (Portfolio::RELATIONS as $key => $entity) {
			$allowed = array_map('strval', array_column($choices[$key], 'id'));
			$picked = is_array($input[$key] ?? null) ? array_filter($input[$key], 'is_string') : array();
			$result[$entity] = array_map('intval', array_intersect($allowed, $picked));
		}
		return $result;
	}

	private function updateImages(int $id, array $images, array $input): array {
		$prefix = DB_PREFIX;
		$changed = $input['images'] ?? array();
		$cover = Review::id($input, 'cover');
		$removed = array();
		foreach ($images as $image) {
			$imageId = (int)$image['image_id'];
			$values = $changed[$imageId] ?? array();
			if (!is_array($values)) {
				continue;
			}
			if (Review::field($values, 'remove') === '1') {
				$this->db->query("DELETE FROM `{$prefix}np_project_image` WHERE image_id = $imageId AND project_id = $id");
				$removed[] = $image['image'];
				continue;
			}
			$kind = Review::field($values, 'kind');
			$kind = $this->quote(isset(Portfolio::IMAGE_KINDS[$kind]) ? $kind : $image['kind']);
			$alt = $this->quote(array_key_exists('alt', $values) ? mb_substr(Review::field($values, 'alt'), 0, 255) : $image['alt']);
			$selected = $cover === $imageId ? 1 : 0;
			$this->db->query("UPDATE `{$prefix}np_project_image` SET kind = $kind, alt = $alt, is_cover = $selected
				WHERE image_id = $imageId AND project_id = $id");
		}
		return $removed;
	}

	private function addImages(int $id, array $upload, int $remaining): array {
		$errors = $upload['error'] ?? array();
		if (!is_array($errors)) {
			throw new InvalidArgumentException('Выберите фотографии.');
		}
		$errors = array_filter($errors, static function ($error) { return (int)$error !== UPLOAD_ERR_NO_FILE; });
		if (count($errors) > min(10, $remaining)) {
			throw new InvalidArgumentException('До 10 фотографий за загрузку и до 40 на проект.');
		}
		$added = array();
		try {
			foreach ($errors as $index => $error) {
				$tmp = $upload['tmp_name'][$index] ?? '';
				if ((int)$error !== UPLOAD_ERR_OK || !is_string($tmp) || !is_uploaded_file($tmp) || filesize($tmp) > 5 * 1024 * 1024) {
					throw new InvalidArgumentException('Загрузите фотографии размером до 5 МБ каждая.');
				}
				$filename = bin2hex(random_bytes(16)) . '.webp';
				$full = Portfolio::photoPath($filename);
				$size = Photo::webp($tmp, array($full => 1600, Portfolio::photoPath('thumb-' . $filename) => 640))[$full];
				$added[] = $filename;
				$width = $size['width'];
				$height = $size['height'];
				$this->db->query('INSERT INTO `' . DB_PREFIX . 'np_project_image`'
					. " SET project_id = $id, image = '$filename', width = $width, height = $height");
			}
		} catch (Throwable $exception) {
			$this->removeFiles($added);
			throw $exception;
		}
		return $added;
	}

	private function removeFiles(array $files): void {
		foreach ($files as $file) {
			if (Portfolio::file($file)) {
				@unlink(Portfolio::photoPath($file));
				@unlink(Portfolio::photoPath('thumb-' . $file));
			}
		}
	}

	private function quote($value): string {
		return $value === null ? 'NULL' : "'" . $this->db->escape((string)$value) . "'";
	}
}
