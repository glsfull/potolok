<?php

namespace Np;

use InvalidArgumentException;
use RuntimeException;
use Throwable;

final class Photo {
	public static function webp(string $source, array $variants): array {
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
		$written = array();
		try {
			foreach ($variants as $path => $maximum) {
				self::prepare(dirname($path));
				$written[$path] = self::resize($image, $info, $maximum, $path);
			}
			return $written;
		} catch (Throwable $exception) {
			foreach (array_keys($written) as $path) {
				@unlink($path);
			}
			throw $exception;
		}
	}

	private static function prepare(string $directory): void {
		$storage = realpath(DIR_STORAGE);
		$web = realpath(dirname(DIR_APPLICATION));
		if (!$storage || !$web || strpos($storage . '/', $web . '/') === 0 || is_link($directory)
			|| (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory))) {
			throw new RuntimeException('Private photo directory unavailable');
		}
	}

	private static function resize($image, array $info, int $maximum, string $path): array {
		$scale = min(1, $maximum / max($info[0], $info[1]));
		$width = max(1, (int)round($info[0] * $scale));
		$height = max(1, (int)round($info[1] * $scale));
		$resized = imagecreatetruecolor($width, $height);
		if (!$resized) {
			throw new RuntimeException('Image resize unavailable');
		}
		imagealphablending($resized, false);
		imagesavealpha($resized, true);
		if (!imagecopyresampled($resized, $image, 0, 0, 0, 0, $width, $height, $info[0], $info[1])
			|| !imagewebp($resized, $path, 82) || !filesize($path) || !chmod($path, 0600)) {
			@unlink($path);
			throw new RuntimeException('WebP conversion failed');
		}
		return array('width' => $width, 'height' => $height);
	}
}
