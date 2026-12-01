<?php
declare(strict_types=1);

/**
 * Общая загрузка для всех страниц заглушки.
 * private/ лежит вне веб-корня: ~/natyazhnyye-potolki.ru/private рядом с public_html.
 */

// Хостинг тестового стенда (Beget, naketano.ru) отдаёт сайт на PHP 7.4 — заглушка совместима с 7.4+.
if (!function_exists('str_starts_with')) {
    function str_starts_with(string $haystack, string $needle): bool
    {
        return strncmp($haystack, $needle, strlen($needle)) === 0;
    }
}
if (!function_exists('str_contains')) {
    function str_contains(string $haystack, string $needle): bool
    {
        return $needle === '' || strpos($haystack, $needle) !== false;
    }
}
if (!function_exists('array_is_list')) {
    function array_is_list(array $array): bool
    {
        return $array === [] || array_keys($array) === range(0, count($array) - 1);
    }
}

if (!defined('NP_PUBLIC')) {
    define('NP_PUBLIC', dirname(__DIR__) . '/public_html');
}

spl_autoload_register(static function (string $class): void {
    $prefix = 'Np\\Stub\\';
    if (str_starts_with($class, $prefix)) {
        $file = __DIR__ . '/lib/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
        if (is_file($file)) {
            require $file;
        }
    }
});

/**
 * Конфиг = private/settings.php (публичные данные, в Git) + private/config.php
 * (секреты, не в Git; путь можно переопределить переменной окружения
 * NP_STUB_CONFIG — так делают тесты). Без config.php заглушка тоже работает.
 *
 * @return array<string, mixed>
 */
function np_config(): array
{
    static $config = null;
    if ($config === null) {
        $config = require __DIR__ . '/settings.php';
        $path = getenv('NP_STUB_CONFIG') ?: __DIR__ . '/config.php';
        if (is_file($path)) {
            $config = np_merge_config($config, require $path);
        }
        $config['secret'] = np_secret($config);
    }
    return $config;
}

/**
 * Сливает настройки: ассоциативные массивы — рекурсивно, списки и скаляры — заменяются.
 *
 * @param array<string, mixed> $base
 * @param array<string, mixed> $override
 * @return array<string, mixed>
 */
function np_merge_config(array $base, array $override): array
{
    foreach ($override as $key => $value) {
        if (is_array($value) && !array_is_list($value) && isset($base[$key]) && is_array($base[$key]) && !array_is_list($base[$key])) {
            $base[$key] = np_merge_config($base[$key], $value);
        } else {
            $base[$key] = $value;
        }
    }
    return $base;
}

/**
 * Секрет формы: из конфига, а если там пусто или заглушка — из storage/secret.key.
 * Файл создаётся при первом обращении (права 0600), поэтому после выкладки
 * «руками» ничего генерировать не нужно. Пустая строка — каталог недоступен
 * для записи, тогда приём заявок выключается (lead.php отвечает 503).
 *
 * @param array<string, mixed> $config
 */
function np_secret(array $config): string
{
    $secret = (string) ($config['secret'] ?? '');
    if (strlen($secret) >= 32 && !str_starts_with($secret, 'REPLACE_')) {
        return $secret;
    }
    $dir = (string) ($config['storage_dir'] ?? __DIR__ . '/storage');
    $file = $dir . '/secret.key';
    if (is_file($file)) {
        $stored = trim((string) @file_get_contents($file));
        if (preg_match('/^[0-9a-f]{64}$/', $stored) === 1) {
            return $stored;
        }
    }
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return '';
    }
    $fresh = bin2hex(random_bytes(32));
    // x — не перезаписывать файл, если параллельный запрос успел его создать.
    $fh = @fopen($file, 'x');
    if ($fh === false) {
        $stored = trim((string) @file_get_contents($file));
        return preg_match('/^[0-9a-f]{64}$/', $stored) === 1 ? $stored : '';
    }
    fwrite($fh, $fresh . "\n");
    fclose($fh);
    @chmod($file, 0600);
    return $fresh;
}

/**
 * Значение конфига по пути через точку: np_cfg('company.phone').
 *
 * @param mixed $default
 * @return mixed
 */
function np_cfg(string $path, $default = '')
{
    $value = np_config();
    foreach (explode('.', $path) as $key) {
        if (!is_array($value) || !array_key_exists($key, $value)) {
            return $default;
        }
        $value = $value[$key];
    }
    return $value;
}

/** @param mixed $value */
function e($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Абсолютный URL от base_url: np_url('/politika-cookie/'). */
function np_url(string $path = '/'): string
{
    return rtrim((string) np_cfg('base_url', '/'), '/') . '/' . ltrim($path, '/');
}

/** URL статики с версией по времени изменения файла (кэш на год в .htaccess). */
function np_asset(string $path): string
{
    $file = NP_PUBLIC . '/' . ltrim($path, '/');
    $v = is_file($file) ? (string) filemtime($file) : '0';
    return '/' . ltrim($path, '/') . '?v=' . $v;
}

/** Токен формы или null, если секрет не настроен (тогда заявки не принимаются). */
function np_form_token(): ?string
{
    try {
        return (new Np\Stub\FormToken((string) np_cfg('secret')))->issue();
    } catch (InvalidArgumentException $e) {
        return null;
    }
}

/**
 * Реквизиты оператора для показа: ИНН и ОГРН — только если проходят проверку
 * контрольных цифр. complete=false — реквизиты ещё уточняются.
 *
 * @return array{legal: string, inn: string, ogrn: string, complete: bool}
 */
function np_requisites(): array
{
    $legal = trim((string) np_cfg('company.legal_name'));
    $inn = trim((string) np_cfg('company.inn'));
    $ogrn = trim((string) np_cfg('company.ogrn'));
    $inn = Np\Stub\Requisites::isValidInn($inn) ? $inn : '';
    $ogrn = Np\Stub\Requisites::isValidOgrn($ogrn) ? $ogrn : '';
    return ['legal' => $legal, 'inn' => $inn, 'ogrn' => $ogrn, 'complete' => $legal !== '' && $inn !== '' && $ogrn !== ''];
}

/** Телефон для ссылки tel: и для показа. */
function np_phone(): ?array
{
    $raw = (string) np_cfg('company.phone');
    $e164 = $raw !== '' ? Np\Stub\Phone::normalize($raw) : null;
    if ($e164 === null) {
        return null;
    }
    return ['href' => 'tel:' . $e164, 'text' => Np\Stub\Phone::format($e164)];
}

/** @param array<string, mixed> $vars */
function np_partial(string $name, array $vars = []): string
{
    extract($vars, EXTR_SKIP);
    ob_start();
    require __DIR__ . '/templates/' . $name . '.php';
    return (string) ob_get_clean();
}

/**
 * Выводит страницу в общем макете.
 *
 * @param array{title: string, description: string, path: string, robots?: string, body_class?: string, json_ld?: array<mixed>|null, status?: int} $page
 */
function np_render(string $template, array $page, array $vars = []): void
{
    http_response_code($page['status'] ?? 200);
    header('Content-Type: text/html; charset=UTF-8');
    if (np_cfg('noindex', false) === true) {
        // Тестовый стенд: ни одна страница не попадает в индекс.
        header('X-Robots-Tag: noindex, nofollow');
        $page['robots'] = 'noindex, nofollow';
    }
    $page['content'] = np_partial($template, $vars + ['page' => $page]);
    echo np_partial('layout', ['page' => $page]);
}

const NP_LAUNCH_DATE = '2027-04-19';
