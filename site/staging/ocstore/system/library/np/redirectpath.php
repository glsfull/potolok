<?php
namespace Np;

final class RedirectPath {
	public static function source($path) {
		if (!is_string($path) || strlen($path) > 1024 || !preg_match('#^/[a-z0-9._~/-]+$#iD', $path)) {
			return '';
		}
		$parts = explode('/', trim(preg_replace('#/+#', '/', strtolower($path)), '/'));
		if (in_array('', $parts, true) || in_array('.', $parts, true) || in_array('..', $parts, true)) {
			return '';
		}
		return '/' . implode('/', $parts);
	}

	public static function target($path) {
		if ($path === '/') {
			return $path;
		}
		if (self::source($path) && !preg_match('#^//#', $path)) {
			return $path;
		}
		if (is_string($path) && strlen($path) <= 1024 && filter_var($path, FILTER_VALIDATE_URL)) {
			$url = parse_url($path);
			if (strtolower($url['scheme'] ?? '') === 'https' && !isset($url['user'])
				&& !isset($url['pass']) && strpos($path, '\\') === false) {
				return $path;
			}
		}
		return '';
	}

	public static function destinationSource($target, $base) {
		if ($target === '' || $target[0] === '/') {
			return self::source($target);
		}
		$url = parse_url($target);
		$store = parse_url($base);
		$root = rtrim($store['path'] ?? '/', '/') . '/';
		$path = $url['path'] ?? '/';
		if (strcasecmp($url['host'] ?? '', $store['host'] ?? '') === 0 && strpos($path, $root) === 0) {
			return self::source('/' . substr($path, strlen($root)));
		}
		return '';
	}
}
