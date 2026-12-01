<?php
// Смоук-проверка ocStore на нужной версии PHP без смены версии сайта в панели Beget (этап 2, ТЗ 2.2.2, Q1).
// Запуск на сервере из каталога стенда:  php8.2 ~/php8_smoke.php 'route=common/home' [host] [path]
// Рендерит витрину ocStore через CLI так, как её рендерит веб-сервер, и печатает:
// код ответа, размер HTML, <title>, и все предупреждения PHP (E_ALL, включая E_DEPRECATED).
// Basic-auth здесь не участвует: он на уровне Apache.
$query = $argv[1] ?? 'route=common/home';
$host  = $argv[2] ?? 'naketano.ru';
$path  = $argv[3] ?? '/staging/';
parse_str($query, $_GET);
$_REQUEST = $_GET;
$_SERVER += [
  'HTTP_HOST' => $host, 'SERVER_NAME' => $host, 'SERVER_PORT' => 443, 'HTTPS' => 'on',
  'REQUEST_METHOD' => 'GET', 'REQUEST_URI' => $path . 'index.php?' . $query,
  'SCRIPT_NAME' => $path . 'index.php', 'PHP_SELF' => $path . 'index.php',
  'REMOTE_ADDR' => '127.0.0.1', 'HTTP_USER_AGENT' => 'php8-smoke', 'HTTP_ACCEPT_LANGUAGE' => 'ru',
];
$issues = [];
error_reporting(E_ALL);
ini_set('display_errors', '0');
set_error_handler(function ($no, $str, $file, $line) use (&$issues) {
  $issues[] = sprintf('%s: %s @ %s:%d', [E_DEPRECATED => 'DEPRECATED', E_USER_DEPRECATED => 'DEPRECATED', E_NOTICE => 'NOTICE', E_WARNING => 'WARNING', E_USER_NOTICE => 'NOTICE', E_USER_WARNING => 'WARNING'][$no] ?? "E$no", $str, $file, $line);
  return true; // ocStore ставит свой обработчик позже — он тоже перехватывается ниже через лог
});
register_shutdown_function(function () use (&$issues) {
  $html = ob_get_clean();
  $e = error_get_last();
  if ($e && in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) $issues[] = "FATAL: {$e['message']} @ {$e['file']}:{$e['line']}";
  preg_match('~<title>(.*?)</title>~s', (string) $html, $m);
  // ocStore ставит свой set_error_handler и при config_error_display печатает ошибки прямо в HTML:
  // «<b>Deprecated</b>: текст in <b>файл</b> on line <b>N</b>» — собираем их тоже.
  preg_match_all('~<b>(Notice|Warning|Deprecated|Fatal error|Error|Unknown)</b>: (.*?) in <b>(.*?)</b> on line <b>(\d+)</b>~s', (string) $html, $mm, PREG_SET_ORDER);
  foreach ($mm as $x) $issues[] = ($x[1] === 'Unknown' ? 'DEPRECATED' : strtoupper($x[1])) . ': ' . strip_tags($x[2]) . ' @ ' . $x[3] . ':' . $x[4];
  $kinds = array_count_values(array_map(fn ($i) => strtok($i, ':'), array_unique($issues)));
  ksort($kinds);
  fwrite(STDOUT, sprintf("PHP %s | %s | html %d байт | title: %s | разных сообщений: %d %s\n", PHP_VERSION, $GLOBALS['query'], strlen((string) $html), trim($m[1] ?? '-'), count(array_unique($issues)), json_encode($kinds)));
  if (getenv('SMOKE_QUIET')) return;
  foreach (array_count_values($issues) as $msg => $n) fwrite(STDOUT, "  [{$n}x] $msg\n");
});
ob_start();
require 'index.php';
