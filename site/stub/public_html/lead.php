<?php
declare(strict_types=1);

require __DIR__ . '/../private/bootstrap.php';

use Np\Stub\FormToken;
use Np\Stub\LeadService;
use Np\Stub\LeadStore;
use Np\Stub\Notifier;
use Np\Stub\RateLimiter;

$wantsJson = str_contains((string) ($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json');

/** @param array<string, mixed> $body */
$respond = static function (int $status, array $body) use ($wantsJson): void {
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
    if ($wantsJson) {
        http_response_code($status);
        header('Content-Type: application/json; charset=UTF-8');
        echo json_encode($body, JSON_UNESCAPED_UNICODE);
        return;
    }
    if ($status === 200 && !empty($body['ok'])) {
        header('Location: /spasibo/', true, 303);
        return;
    }
    np_render('lead-error', [
        'title' => 'Заявка не отправлена — Натяжные потолки',
        'description' => 'Заявка не отправлена.',
        'path' => '/lead.php',
        'robots' => 'noindex, nofollow',
        'status' => $status,
    ], ['result' => $body]);
};

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    $respond(405, ['ok' => false, 'message' => 'Заявки принимаются только из формы на сайте.']);
    return;
}

// Запрос должен прийти с нашего сайта (защита от CSRF вместе с токеном формы).
$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
$host = (string) ($_SERVER['HTTP_HOST'] ?? '');
$hostName = strtolower(explode(':', $host)[0]);
if ($origin !== '' && strtolower((string) parse_url($origin, PHP_URL_HOST)) !== $hostName) {
    $respond(403, ['ok' => false, 'message' => 'Заявка отправлена не с сайта natyazhnyye-potolki.ru.']);
    return;
}

$config = np_config();
try {
    $token = new FormToken((string) ($config['secret'] ?? ''));
} catch (InvalidArgumentException $e) {
    error_log('[np-stub] secret is not configured: leads are disabled');
    $respond(503, ['ok' => false, 'message' => 'Приём заявок через сайт ещё настраивается. Позвоните нам, пожалуйста.']);
    return;
}

$storage = (string) ($config['storage_dir'] ?? __DIR__ . '/../private/storage');
$limits = $config['leads']['rate_limit'] ?? [];
$service = new LeadService(
    $config,
    $token,
    new RateLimiter($storage . '/ratelimit', (int) ($limits['per_10_min'] ?? 3), (int) ($limits['per_day'] ?? 20)),
    new LeadStore($config['db'] ?? [], $storage . '/leads'),
    new Notifier($config),
);

$result = $service->handle($_POST, (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
$respond($result['status'], $result['body']);
