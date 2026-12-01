<?php
declare(strict_types=1);

/**
 * Общая загрузка для всех страниц заглушки.
 * private/ лежит вне веб-корня: ~/natyazhnyye-potolki.ru/private рядом с public_html.
 */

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
 * Конфиг: private/config.php; путь можно переопределить переменной окружения
 * NP_STUB_CONFIG (используют тесты). Без config.php берётся config.sample.php —
 * страницы работают, а приём заявок выключен до настройки секрета.
 *
 * @return array<string, mixed>
 */
function np_config(): array
{
    static $config = null;
    if ($config === null) {
        $path = getenv('NP_STUB_CONFIG') ?: __DIR__ . '/config.php';
        if (!is_file($path)) {
            $path = __DIR__ . '/config.sample.php';
        }
        $config = require $path;
    }
    return $config;
}

/** Значение конфига по пути через точку: np_cfg('company.phone'). */
function np_cfg(string $path, mixed $default = ''): mixed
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

function e(mixed $value): string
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
    } catch (InvalidArgumentException) {
        return null;
    }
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
    $page['content'] = np_partial($template, $vars + ['page' => $page]);
    echo np_partial('layout', ['page' => $page]);
}

const NP_LAUNCH_DATE = '2027-04-19';
