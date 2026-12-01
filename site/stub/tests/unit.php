<?php
declare(strict_types=1);

/**
 * Юнит-тесты заглушки без внешних зависимостей (на Beget нет Composer/PHPUnit).
 * Запуск: php site/stub/tests/unit.php — код выхода 1, если хоть одна проверка упала.
 * Запускается из `npm test` через site/stub/tests/stub.test.mjs.
 */

require __DIR__ . '/../private/bootstrap.php';

use Np\Stub\FormToken;
use Np\Stub\LeadService;
use Np\Stub\LeadStore;
use Np\Stub\LeadValidator;
use Np\Stub\Notifier;
use Np\Stub\Phone;
use Np\Stub\RateLimiter;
use Np\Stub\Requisites;

$failures = 0;
$count = 0;

function check(string $name, bool $ok, string $details = ''): void
{
    global $failures, $count;
    $count++;
    if ($ok) {
        echo "ok - {$name}\n";
        return;
    }
    $failures++;
    echo "not ok - {$name}" . ($details !== '' ? " ({$details})" : '') . "\n";
}

/**
 * @param mixed $expected
 * @param mixed $actual
 */
function same(string $name, $expected, $actual): void
{
    check($name, $expected === $actual, 'ожидали ' . var_export($expected, true) . ', получили ' . var_export($actual, true));
}

function tmpdir(): string
{
    static $dirs = [];
    if ($dirs === []) {
        register_shutdown_function(static function () use (&$dirs): void {
            foreach ($dirs as $dir) {
                rrmdir($dir);
            }
        });
    }
    $dir = sys_get_temp_dir() . '/np-stub-test-' . bin2hex(random_bytes(4));
    mkdir($dir, 0700, true);
    $dirs[] = $dir;
    return $dir;
}

function rrmdir(string $path): void
{
    if (is_dir($path) && !is_link($path)) {
        foreach (scandir($path) ?: [] as $item) {
            if ($item !== '.' && $item !== '..') {
                rrmdir($path . '/' . $item);
            }
        }
        rmdir($path);
    } elseif (file_exists($path) || is_link($path)) {
        unlink($path);
    }
}

$secret = str_repeat('ab', 32);
$now = 1_800_000_000;

// ---------- Phone ----------
same('Phone: 8 (916) … → E.164', '+79161234567', Phone::normalize('8 (916) 123-45-67'));
same('Phone: +7 916 … → E.164', '+79161234567', Phone::normalize('+7 916 123 45 67'));
same('Phone: 10 цифр без кода страны', '+74951234567', Phone::normalize('4951234567'));
same('Phone: код 7xx отклоняется', null, Phone::normalize('+7 (716) 123-45-67'));
same('Phone: одинаковые цифры — мусор', null, Phone::normalize('+7 (999) 999-99-99'));
same('Phone: короткий номер', null, Phone::normalize('916 12'));
same('Phone: 12 цифр', null, Phone::normalize('+7 9161234567 1'));
same('Phone::format', '+7 (916) 123-45-67', Phone::format('+79161234567'));
same('Phone::mask', '+7 (916) ***-**-67', Phone::mask('+79161234567'));

// ---------- FormToken ----------
$tokens = new FormToken($secret);
$t = $tokens->issue($now);
same('FormToken: валиден через 10 с', true, $tokens->verify($t, 3, 86400, $now + 10)['ok']);
same('FormToken: быстрее 3 с — too_fast', 'too_fast', $tokens->verify($t, 3, 86400, $now + 1)['reason'] ?? null);
same('FormToken: старше суток — expired', 'expired', $tokens->verify($t, 3, 86400, $now + 86401)['reason'] ?? null);
same('FormToken: из будущего — expired', 'expired', $tokens->verify($t, 3, 86400, $now - 5)['reason'] ?? null);
same('FormToken: чужая подпись', 'signature', (new FormToken(str_repeat('cd', 32)))->verify($t, 3, 86400, $now + 10)['reason'] ?? null);
same('FormToken: мусор вместо токена', 'malformed', $tokens->verify('abc', 3, 86400, $now)['reason'] ?? null);
$threw = false;
try {
    new FormToken('REPLACE_WITH_RANDOM_64_HEX');
} catch (InvalidArgumentException $e) {
    $threw = true;
}
check('FormToken: секрет-заглушка REPLACE_WITH_RANDOM_64_HEX не принимается', $threw);

// ---------- LeadValidator ----------
$valid = ['name' => ' Анна ', 'phone' => '+7 (916) 123-45-67', 'comment' => '<b>2 комнаты</b>', 'consent' => '1', 'utm_source' => 'yandex', 'page_url' => '/'];
$r = LeadValidator::validate($valid);
check('LeadValidator: корректная заявка', $r['ok'], json_encode($r['errors'], JSON_UNESCAPED_UNICODE));
same('LeadValidator: имя обрезано', 'Анна', $r['lead']['name']);
same('LeadValidator: HTML вырезан из комментария', '2 комнаты', $r['lead']['comment']);
same('LeadValidator: телефон нормализован', '+79161234567', $r['lead']['phone']);
same('LeadValidator: UTM в meta', 'yandex', $r['lead']['meta']['utm_source'] ?? null);
$r = LeadValidator::validate(['name' => 'А', 'phone' => '123', 'consent' => '']);
same('LeadValidator: ошибки имени, телефона и согласия', ['name', 'phone', 'consent'], array_keys($r['errors']));
$r = LeadValidator::validate($valid + ['website' => 'http://spam']);
same('LeadValidator: honeypot', ['honeypot'], $r['spam']);
$r = LeadValidator::validate(['comment' => 'http://a http://b www.c'] + $valid);
same('LeadValidator: > 2 ссылок — спам', ['links'], $r['spam']);
$r = LeadValidator::validate(['comment' => str_repeat('я', 1001)] + $valid);
check('LeadValidator: комментарий > 1000 символов', isset($r['errors']['comment']));
$r = LeadValidator::validate(['name' => 'Robert<script>'] + $valid);
same('LeadValidator: теги в имени вырезаются', 'Robert', $r['lead']['name']);

// ---------- RateLimiter ----------
$dir = tmpdir();
$rl = new RateLimiter($dir, 3, 5);
$hits = [];
for ($i = 0; $i < 4; $i++) {
    $hits[] = $rl->hit('ip:1.2.3.4', $now + $i);
}
same('RateLimiter: 3 за 10 минут, 4-я отклонена', [true, true, true, false], $hits);
same('RateLimiter: через 10 минут снова можно', true, $rl->hit('ip:1.2.3.4', $now + 601));
same('RateLimiter: другой ключ считается отдельно', true, $rl->hit('ip:5.6.7.8', $now));
$rl->hit('ip:1.2.3.4', $now + 1300);
same('RateLimiter: дневной лимит (5)', false, $rl->hit('ip:1.2.3.4', $now + 2000));
same('RateLimiter: на следующий день лимит сброшен', true, $rl->hit('ip:1.2.3.4', $now + 86400 + 2001));

// ---------- Notifier ----------
$lead = ['name' => 'Анна', 'phone' => '+79161234567', 'comment' => '', 'consent_version' => '2026-12-01', 'consent_at' => '2026-12-01 10:00:00', 'meta' => ['page_url' => '/', 'utm_source' => 'yandex', 'utm_medium' => 'cpc']];
$tgConfig = static fn (bool $rkn): array => ['telegram' => ['enabled' => true, 'bot_token' => '1:x', 'chat_ids' => ['-100', '-200'], 'full_data' => true, 'rkn_cross_border_notified' => $rkn, 'api_base' => 'https://tg.example/']];
$n = new Notifier($tgConfig(false));
$text = $n->telegramText($lead, 'db-1');
check('Notifier: до уведомления РКН телефон замаскирован', str_contains($text, '+7 (916) ***-**-67') && !str_contains($text, '123-45-67'), $text);
check('Notifier: источник в сообщении', str_contains($text, 'yandex / cpc'), $text);
$text = (new Notifier($tgConfig(true)))->telegramText($lead, 'db-1');
check('Notifier: после уведомления РКН — полный номер', str_contains($text, '+7 (916) 123-45-67') && !str_contains($text, '🔒'), $text);
$calls = [];
$n = new Notifier($tgConfig(false), static function (string $url, array $fields) use (&$calls): bool {
    $calls[] = [$url, $fields['chat_id']];
    return true;
});
same('Notifier: доставка во все чаты', ['telegram' => true], $n->send($lead, 'db-1'));
same('Notifier: URL Bot API и чаты', [['https://tg.example/bot1:x/sendMessage', '-100'], ['https://tg.example/bot1:x/sendMessage', '-200']], $calls);
$n = new Notifier($tgConfig(false), static fn (): bool => false);
same('Notifier: сбой Telegram → false', ['telegram' => false], $n->send($lead, 'db-1'));
$mails = [];
$mailer = static function (string $to, string $subject, string $body) use (&$mails): bool {
    $mails[] = [$to, $body, $subject];
    return true;
};
$n = new Notifier(['mail' => ['enabled' => true, 'to' => ['m@example.test'], 'from' => 'no-reply@example.test']], null, $mailer);
same('Notifier: e-mail', ['mail' => true], $n->send($lead, 'db-2'));
check('Notifier: в письме полный номер и версия согласия', str_contains($mails[0][1] ?? '', '+7 (916) 123-45-67') && str_contains($mails[0][1] ?? '', '2026-12-01'));
$subject = static fn (string $encoded): string => base64_decode(substr($encoded, 10, -2));
same('Notifier: тема письма — боевой домен по умолчанию', 'Заявка db-2 с natyazhnyye-potolki.ru', $subject($mails[0][2] ?? ''));
(new Notifier(['base_url' => 'https://naketano.ru/', 'mail' => ['enabled' => true, 'to' => ['m@example.test'], 'from' => 'no-reply@example.test']], null, $mailer))->send($lead, 'db-3');
same('Notifier: тема письма со стенда — домен стенда', 'Заявка db-3 с naketano.ru', $subject($mails[1][2] ?? ''));

// ---------- LeadStore ----------
$dir = tmpdir();
$store = new LeadStore([], $dir . '/leads');
$saved = $store->save($lead + ['form_id' => 'zamer_stub', 'spam' => [], 'ip_hash' => 'h']);
same('LeadStore: без БД — файл', 'file', $saved['storage']);
$files = glob($dir . '/leads/leads-*.jsonl') ?: [];
$row = $files ? json_decode((string) file_get_contents($files[0]), true) : null;
same('LeadStore: строка JSONL с телефоном', '+79161234567', $row['phone'] ?? null);
same('LeadStore: права 0600', '0600', $files ? substr(sprintf('%o', fileperms($files[0])), -4) : null);
$store = new LeadStore(['dsn' => 'mysql:host=127.0.0.1;port=1;dbname=x'], $dir . '/leads');
$saved = @$store->save($lead + ['form_id' => 'zamer_stub', 'spam' => []]);
same('LeadStore: БД недоступна — запасной файл', 'file', $saved['storage']);
if (in_array('sqlite', PDO::getAvailableDrivers(), true)) {
    $db = $dir . '/leads.sqlite';
    $pdo = new PDO('sqlite:' . $db);
    $pdo->exec('CREATE TABLE np_stub_lead (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, form_id TEXT, name TEXT, phone TEXT, comment TEXT, consent_version TEXT, consent_at TEXT, is_spam INTEGER, spam_reasons TEXT, meta TEXT, ip_hash TEXT)');
    $saved = (new LeadStore(['dsn' => 'sqlite:' . $db], $dir . '/leads'))->save($lead + ['form_id' => 'zamer_stub', 'spam' => ['too_fast']]);
    same('LeadStore: запись в БД', 'db-1', $saved['id']);
    $dbRow = $pdo->query('SELECT is_spam, spam_reasons, meta FROM np_stub_lead')->fetch(PDO::FETCH_ASSOC);
    $dbRow['is_spam'] = (int) $dbRow['is_spam']; // PDO SQLite до PHP 8.1 отдаёт числа строками
    same('LeadStore: флаг спама и meta в БД', ['is_spam' => 1, 'spam_reasons' => 'too_fast', 'meta' => '{"page_url":"/","utm_source":"yandex","utm_medium":"cpc"}'], $dbRow);
}

// ---------- LeadService ----------
$makeService = static function (array $overrides = [], ?callable $http = null) use ($secret): array {
    $dir = tmpdir();
    $config = array_replace_recursive([
        'secret' => $secret,
        'leads' => ['enabled' => true, 'consent_version' => '2026-12-01', 'min_fill_seconds' => 3],
        'telegram' => ['enabled' => true, 'bot_token' => '1:x', 'chat_ids' => ['-100'], 'full_data' => true, 'rkn_cross_border_notified' => false],
    ], $overrides);
    $sent = new ArrayObject();
    $http ??= static function (string $url, array $fields) use ($sent): bool {
        $sent[] = $fields['text'];
        return true;
    };
    $service = new LeadService($config, new FormToken($secret), new RateLimiter($dir . '/rl'), new LeadStore([], $dir . '/leads'), new Notifier($config, $http));
    return [$service, $sent, $dir];
};
$form = static fn (array $extra = []): array => array_merge(['name' => 'Анна', 'phone' => '9161234567', 'consent' => '1', 'token' => $tokens->issue($now)], $extra);

[$svc, $sent, $dir] = $makeService();
$res = $svc->handle($form(), '10.0.0.1', $now + 10);
same('LeadService: успешная заявка — 200', 200, $res['status']);
same('LeadService: заявка ушла в Telegram', 1, count($sent));
check('LeadService: номер заявки из хранилища', str_starts_with((string) ($res['body']['id'] ?? ''), 'file-'));
$stored = json_decode((string) file_get_contents((glob($dir . '/leads/*.jsonl') ?: [''])[0]), true);
check('LeadService: IP хранится только хэшем', ($stored['ip_hash'] ?? '') === hash_hmac('sha256', '10.0.0.1', $secret) && !str_contains(json_encode($stored), '10.0.0.1'));
same('LeadService: версия согласия сохранена', '2026-12-01', $stored['consent_version'] ?? null);

[$svc, $sent] = $makeService();
$res = $svc->handle($form(['website' => 'x']), '10.0.0.1', $now + 10);
same('LeadService: honeypot — тихий успех без отправки', [200, 0], [$res['status'], count($sent)]);

[$svc, $sent, $dir] = $makeService();
$res = $svc->handle($form(), '10.0.0.1', $now + 1);
same('LeadService: слишком быстро — сохраняется как спам, без уведомления', [200, 0], [$res['status'], count($sent)]);
$stored = json_decode((string) file_get_contents((glob($dir . '/leads/*.jsonl') ?: [''])[0]), true);
same('LeadService: причина спама записана', 'too_fast', $stored['spam_reasons'] ?? null);

[$svc] = $makeService();
same('LeadService: поддельный токен — 400', 400, $svc->handle($form(['token' => '123.abc']), '10.0.0.1', $now + 10)['status']);
$res = $svc->handle($form(['phone' => '123']), '10.0.0.1', $now + 10);
same('LeadService: ошибка поля — 422 с текстом', [422, ['phone']], [$res['status'], array_keys($res['body']['errors'] ?? [])]);

[$svc] = $makeService();
$statuses = [];
for ($i = 0; $i < 4; $i++) {
    $statuses[] = $svc->handle($form(['phone' => '916123456' . $i]), '10.0.0.2', $now + 10 + $i)['status'];
}
same('LeadService: лимит по IP — 4-я заявка 429', [200, 200, 200, 429], $statuses);
$statuses = [];
foreach (['10.0.0.3', '10.0.0.4', '10.0.0.5', '10.0.0.6'] as $i => $ip) {
    $statuses[] = $svc->handle($form(), $ip, $now + 10 + $i)['status'];
}
same('LeadService: лимит по телефону — 4-я заявка 429', [200, 200, 200, 429], $statuses);

[$svc] = $makeService(['leads' => ['enabled' => false]]);
same('LeadService: приём выключен — 503', 503, $svc->handle($form(), '10.0.0.1', $now + 10)['status']);

// Хранилище недоступно, но Telegram доставил — клиенту успех; недоступно всё — 500.
$blocked = tmpdir() . '/file';
touch($blocked);
$config = ['secret' => $secret, 'leads' => ['enabled' => true, 'min_fill_seconds' => 3], 'telegram' => ['enabled' => true, 'bot_token' => '1:x', 'chat_ids' => ['-1']]];
$svc = new LeadService($config, new FormToken($secret), new RateLimiter(tmpdir()), new LeadStore([], $blocked . '/leads'), new Notifier($config, static fn (): bool => true));
same('LeadService: нет хранилища, но Telegram доставил — 200', 200, @$svc->handle($form(), '10.0.0.1', $now + 10)['status']);
$svc = new LeadService($config, new FormToken($secret), new RateLimiter(tmpdir()), new LeadStore([], $blocked . '/leads'), new Notifier($config, static fn (): bool => false));
same('LeadService: не сохранили и не доставили — 500', 500, @$svc->handle($form(), '10.0.0.1', $now + 10)['status']);

// ---------- Настройки: settings.php + config.php, автосекрет, реквизиты ----------
$settings = require __DIR__ . '/../private/settings.php';
same('settings: телефон заказчика (issue #7)', '+79969771843', $settings['company']['phone']);
same('settings: e-mail для заявок (Q27)', ['glsfull@ya.ru'], $settings['mail']['to']);
check('settings: e-mail-уведомления включены без config.php', $settings['mail']['enabled'] === true);
same('settings: цена «от» 319 ₽/м² (Q9)', '319', $settings['company']['price_from']);
same('settings: пн–пт 09:00–18:00 (Q16)', [['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], '09:00', '18:00'],
    [$settings['company']['days'], $settings['company']['opens'], $settings['company']['closes']]);
same('settings: WhatsApp и Telegram по номеру', ['https://wa.me/79969771843', 'https://t.me/+79969771843'],
    [$settings['company']['whatsapp'], $settings['company']['telegram']]);
check('settings: до уведомления РКН полные данные в Telegram не уходят', $settings['telegram']['rkn_cross_border_notified'] === false);
check('settings: секретов в файле нет', $settings['secret'] === '' && $settings['db']['password'] === '' && $settings['telegram']['bot_token'] === '');

$merged = np_merge_config($settings, ['db' => ['dsn' => 'mysql:x'], 'telegram' => ['enabled' => true, 'chat_ids' => ['-1']], 'mail' => ['to' => []]]);
same('np_merge_config: вложенный ключ перекрывается, соседние остаются', ['mysql:x', ''], [$merged['db']['dsn'], $merged['db']['user']]);
same('np_merge_config: список заменяется целиком', [['-1'], []], [$merged['telegram']['chat_ids'], $merged['mail']['to']]);
same('np_merge_config: остальное из settings.php', ['https://api.telegram.org', '+79969771843'], [$merged['telegram']['api_base'], $merged['company']['phone']]);

$secretDir = tmpdir() . '/storage';
$s1 = np_secret(['secret' => '', 'storage_dir' => $secretDir]);
check('np_secret: без секрета создаётся storage/secret.key (64 hex)', preg_match('/^[0-9a-f]{64}$/', $s1) === 1 && is_file($secretDir . '/secret.key'), $s1);
same('np_secret: файл секрета с правами 0600', '600', substr(sprintf('%o', fileperms($secretDir . '/secret.key')), -3));
same('np_secret: при повторном вызове секрет тот же', $s1, np_secret(['secret' => 'REPLACE_WITH_RANDOM_64_HEX', 'storage_dir' => $secretDir]));
same('np_secret: секрет из config.php главнее файла', str_repeat('ef', 32), np_secret(['secret' => str_repeat('ef', 32), 'storage_dir' => $secretDir]));
$blockedStorage = tmpdir() . '/file';
touch($blockedStorage);
same('np_secret: каталог недоступен — пусто (заявки выключатся)', '', @np_secret(['secret' => '', 'storage_dir' => $blockedStorage . '/storage']));

check('Requisites: ИНН юрлица с верной контрольной цифрой', Requisites::isValidInn('7707083893'));
check('Requisites: ИНН ИП/физлица (12 цифр)', Requisites::isValidInn('500100732259'));
check('Requisites: ИНН 000000000 из issue #7 некорректен', !Requisites::isValidInn('000000000'));
check('Requisites: ИНН из нулей и с неверной контрольной цифрой', !Requisites::isValidInn('0000000000') && !Requisites::isValidInn('7707083894'));
check('Requisites: ОГРН юрлица (13 цифр)', Requisites::isValidOgrn('1027700132195'));
check('Requisites: ОГРНИП (15 цифр)', Requisites::isValidOgrn('304500116000157'));
check('Requisites: ОГРН с неверной контрольной цифрой и пустой', !Requisites::isValidOgrn('1027700132196') && !Requisites::isValidOgrn(''));

echo "\n{$count} проверок, ошибок: {$failures}\n";
exit($failures > 0 ? 1 : 0);
