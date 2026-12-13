<?php
namespace Np;

final class Consent {
	const COOKIE = 'np_consent';
	const ACCEPT_DAYS = 365;
	const NECESSARY_DAYS = 182;
	const DEFAULT_VERSION = '1';
	const DEFAULT_TEXT = 'Мы используем cookie, чтобы сайт работал, а мы понимали, какие потолки вам интереснее.';

	public static function version($config) {
		return (string)($config->get('module_np_cookie_version') ?: self::DEFAULT_VERSION);
	}

	public static function duration(array $categories) {
		return 86400 * ($categories['analytics'] || $categories['marketing'] ? self::ACCEPT_DAYS : self::NECESSARY_DAYS);
	}

	public static function categories($analytics, $marketing) {
		return array('necessary' => true, 'analytics' => $analytics, 'marketing' => $marketing);
	}

	public static function create($version, array $categories, $id = null) {
		return array('id' => $id ?? bin2hex(random_bytes(16)), 'version' => $version, 'categories' => $categories, 'date' => time());
	}

	public static function encode(array $consent, $key) {
		$data = json_encode($consent, JSON_THROW_ON_ERROR);
		return $data . '.' . hash_hmac('sha256', $data, $key);
	}

	public static function read($value, $key, $version = null) {
		if (!is_string($value) || !$key || strlen($value) > 1024) {
			return null;
		}
		$value = html_entity_decode($value, ENT_QUOTES, 'UTF-8');
		$split = strrpos($value, '.');
		if ($split === false) {
			return null;
		}
		$data = substr($value, 0, $split);
		if (!hash_equals(hash_hmac('sha256', $data, $key), substr($value, $split + 1))) {
			return null;
		}
		$consent = json_decode($data, true);
		if (!$consent || ($version !== null && $consent['version'] !== $version)) {
			return null;
		}
		$now = time();
		return $consent['date'] <= $now && $now - $consent['date'] < self::duration($consent['categories']) ? $consent : null;
	}

	public static function scripts($value) {
		$urls = preg_split('/\R/', trim((string)$value), -1, PREG_SPLIT_NO_EMPTY);
		if (count($urls) > 12) {
			return null;
		}
		$urls = array_unique(array_map('trim', $urls));
		foreach ($urls as $url) {
			if (strlen($url) > 1024 || !filter_var($url, FILTER_VALIDATE_URL) || parse_url($url, PHP_URL_SCHEME) !== 'https'
					|| parse_url($url, PHP_URL_USER) !== null || parse_url($url, PHP_URL_FRAGMENT) !== null) {
				return null;
			}
		}
		return $urls;
	}
}
