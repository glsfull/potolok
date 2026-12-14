<?php

namespace Np;

use InvalidArgumentException;
use RuntimeException;
use Throwable;

final class Review {
	const SOURCES = array('site' => 'Сайт', 'yandex_maps' => 'Яндекс Карты', '2gis' => '2ГИС', 'avito' => 'Авито');
	const STATUSES = array('pending' => 'На модерации', 'published' => 'Опубликован', 'rejected' => 'Отклонён');
	const PUBLIC_ROWS = "status = 'published' AND consent_publish = 1 AND rating BETWEEN 1 AND 5";
	const PAGE_SIZE = 12;

	private const HOSTS = array(
		'yandex_maps' => array('yandex.ru', 'www.yandex.ru', 'maps.yandex.ru', 'ya.ru'),
		'2gis' => array('2gis.ru', 'www.2gis.ru'),
		'avito' => array('avito.ru', 'www.avito.ru', 'm.avito.ru'),
		'video' => array('rutube.ru', 'vkvideo.ru', 'vk.com')
	);

	public static function field(array $input, string $key): string {
		$value = $input[$key] ?? '';
		return is_string($value) ? trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8')) : '';
	}

	public static function id(array $input, string $key): int {
		$value = self::field($input, $key);
		return ctype_digit($value) && strlen($value) <= 10 && (int)$value <= 4294967295 ? (int)$value : 0;
	}

	public static function content(array $input): array {
		$name = self::field($input, 'author_name');
		$text = self::field($input, 'text');
		$rating = self::id($input, 'rating');
		if (!preg_match('/\A[^\p{C}]{1,100}\z/u', $name)) {
			throw new InvalidArgumentException('Укажите имя, до 100 символов.');
		}
		if ($text === '' || !mb_check_encoding($text, 'UTF-8') || mb_strlen($text, 'UTF-8') > 4000) {
			throw new InvalidArgumentException('Напишите отзыв, до 4000 символов.');
		}
		if ($rating < 1 || $rating > 5) {
			throw new InvalidArgumentException('Выберите оценку от 1 до 5.');
		}
		return array('author_name' => $name, 'text' => $text, 'rating' => $rating);
	}

	public static function providerUrl(?string $value, string $provider): string {
		$url = $value ?? '';
		if ($url === '' || strlen($url) > ($provider === 'video' ? 255 : 500)
			|| preg_match('/[\x00-\x20\x7f\\\\]/', $url) || !filter_var($url, FILTER_VALIDATE_URL)) {
			return '';
		}
		$parts = parse_url($url);
		$host = strtolower($parts['host'] ?? '');
		if (strtolower($parts['scheme'] ?? '') !== 'https' || isset($parts['user']) || isset($parts['port'])
			|| !in_array($host, self::HOSTS[$provider] ?? array(), true)) {
			return '';
		}
		return $url;
	}

	public static function photoNames(?string $json): array {
		$decoded = json_decode($json ?? '[]', true);
		return is_array($decoded) ? array_values(array_slice(array_filter($decoded, static function ($path) {
			return is_string($path) && preg_match('/\A[a-f0-9]{32}\.webp\z/D', $path);
		}), 0, 5)) : array();
	}

	public static function photoPath(string $file): string {
		return rtrim(DIR_STORAGE, '/\\') . '/np-review-photos/' . $file;
	}

	public static function storePhotos(array $upload): array {
		$errors = $upload['error'] ?? array();
		if (!is_array($errors) || count($errors) > 5 || !is_array($upload['tmp_name'] ?? array())) {
			throw new InvalidArgumentException('К отзыву можно прикрепить до пяти фотографий.');
		}
		$photos = array();
		try {
			foreach ($errors as $index => $error) {
				if ((int)$error === UPLOAD_ERR_NO_FILE) {
					continue;
				}
				$tmp = self::field($upload['tmp_name'] ?? array(), (string)$index);
				if ((int)$error !== UPLOAD_ERR_OK || !is_uploaded_file($tmp) || filesize($tmp) > 5 * 1024 * 1024) {
					throw new InvalidArgumentException('Загрузите фотографии размером до 5 МБ каждая.');
				}
				$photos[] = self::convertPhoto($tmp);
			}
		} catch (Throwable $exception) {
			self::removePhotos($photos);
			throw $exception;
		}
		return $photos;
	}

	public static function removePhotos(array $photos): void {
		foreach ($photos as $photo) {
			@unlink(self::photoPath($photo));
		}
	}

	private static function convertPhoto(string $source): string {
		$info = @getimagesize($source);
		if (!$info || !in_array($info[2], array(IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP), true)
			|| $info[0] * $info[1] > 6000000) {
			throw new InvalidArgumentException('Поддерживаются JPEG, PNG и WebP, до 6 мегапикселей.');
		}
		if (!function_exists('imagewebp')) {
			throw new RuntimeException('GD WebP unavailable');
		}
		$image = @imagecreatefromstring(file_get_contents($source));
		if (!$image) {
			throw new InvalidArgumentException('Не удалось прочитать фотографию.');
		}
		$scale = min(1, 1280 / max($info[0], $info[1]));
		$width = max(1, (int)round($info[0] * $scale));
		$height = max(1, (int)round($info[1] * $scale));
		$resized = imagecreatetruecolor($width, $height);
		$directory = dirname(self::photoPath('file.webp'));
		$storage = realpath(DIR_STORAGE);
		$web = realpath(dirname(DIR_APPLICATION));
		$file = bin2hex(random_bytes(16)) . '.webp';
		$path = self::photoPath($file);
		try {
			if (!$storage || !$web || strpos($storage . '/', $web . '/') === 0 || is_link($directory)
				|| (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory))) {
				throw new RuntimeException('Review photo directory unavailable');
			}
			if (!$resized || !imagecopyresampled($resized, $image, 0, 0, 0, 0, $width, $height, $info[0], $info[1])
				|| !imagewebp($resized, $path, 82) || !filesize($path) || !chmod($path, 0600)) {
				@unlink($path);
				throw new RuntimeException('WebP conversion failed');
			}
			return $file;
		} finally {
			imagedestroy($image);
			if ($resized) {
				imagedestroy($resized);
			}
		}
	}
}
