<?php
namespace Np;

use DOMDocument;
use DOMElement;
use DOMNode;
use DOMXPath;

class BlogContent {
	const MIN_WORDS = 1100;
	const MIN_IMAGES = 5;

	public static function body($html) {
		$document = new DOMDocument('1.0', 'UTF-8');
		$document->loadHTML('<?xml encoding="UTF-8"><!DOCTYPE html><html><body>' . $html . '</body></html>',
			LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
		return $document->getElementsByTagName('body')->item(0);
	}

	public static function words(DOMElement $body) {
		$ignored = array('script', 'style', 'template', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'noscript');
		$text = preg_replace('/\{\{[^}]+\}\}/u', ' ', self::text($body, $ignored));
		return preg_match_all('/\p{L}[\p{L}\p{M}]*(?:[-‑]\p{L}[\p{L}\p{M}]*)*/u', $text);
	}

	private static function text(DOMNode $node, array $ignored) {
		if (in_array($node->nodeName, $ignored, true) || ($node instanceof DOMElement && $node->hasAttribute('hidden'))) {
			return '';
		}
		if ($node->nodeType === XML_TEXT_NODE) {
			return $node->nodeValue;
		}
		$text = array();
		foreach ($node->childNodes as $child) {
			$text[] = self::text($child, $ignored);
		}
		return implode(' ', $text);
	}

	public static function images(DOMElement $body, $directory, $storeUrl) {
		$root = realpath($directory);
		$store = parse_url($storeUrl);
		$prefix = rtrim($store['path'] ?? '', '/') . '/image/';
		$files = array();
		$xpath = new DOMXPath($body->ownerDocument);
		$images = $xpath->query('.//img[not(ancestor::noscript or ancestor::template or ancestor::*[@hidden])]', $body);
		foreach ($images as $image) {
			$url = parse_url($image->getAttribute('src'));
			if (!$url || trim($image->getAttribute('alt')) === '' ||
				(isset($url['host']) && strcasecmp($url['host'], $store['host'] ?? '') !== 0) ||
				(isset($url['scheme']) && !in_array($url['scheme'], array('http', 'https'), true))) {
				continue;
			}
			$path = rawurldecode($url['path'] ?? '');
			if (strpos($path, $prefix) === 0) {
				$path = substr($path, strlen($prefix));
			} elseif (strpos($path, 'image/') === 0) {
				$path = substr($path, 6);
			} else {
				continue;
			}
			if ($root && strpos($path, "\0") === false) {
				$file = realpath($root . '/' . $path);
				if ($file && strpos($file, $root . DIRECTORY_SEPARATOR) === 0 && is_file($file)) {
					$info = @getimagesize($file);
					if ($info && in_array($info['mime'], array('image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'), true)) {
						$files[hash_file('sha256', $file)] = true;
					}
				}
			}
			if (count($files) >= self::MIN_IMAGES) {
				break;
			}
		}
		return count($files);
	}

	public static function sanitize(DOMElement $body, array $links) {
		$allowed = array('h2', 'h3', 'p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'strong', 'em', 'a', 'blockquote');
		$discard = array('script', 'style', 'template', 'noscript', 'iframe', 'object', 'svg', 'math', 'img', 'picture');
		$render = static function (DOMNode $node) use (&$render, $allowed, $discard, $links) {
			if ($node->nodeType === XML_TEXT_NODE) {
				return htmlspecialchars($node->nodeValue, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
			}
			if (!($node instanceof DOMElement) || in_array($node->nodeName, $discard, true) || $node->hasAttribute('hidden')) {
				return '';
			}
			$content = '';
			foreach ($node->childNodes as $child) {
				$content .= $render($child);
			}
			$tag = $node->nodeName;
			if (!in_array($tag, $allowed, true)) {
				return $content;
			}
			$attr = '';
			if ($tag === 'a') {
				$href = $node->getAttribute('href');
				if (!isset($links[$href])) {
					return $content;
				}
				$attr = ' href="' . htmlspecialchars($href, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '"';
			}
			return "<$tag$attr>$content</$tag>";
		};
		$html = '';
		foreach ($body->childNodes as $node) {
			$html .= $render($node);
		}
		return $html;
	}
}
