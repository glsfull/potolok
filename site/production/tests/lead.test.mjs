// Приём заявок с форм боевого сайта (задача #9, этап 2: «форма — телефон и комментарий, без e-mail»).
// PHP-оверлей ocStore: site/staging/ocstore/system/library/np/leadform.php (проверка полей) и
// catalog/controller/api/np/lead.php (маршрут api/np/lead). Контроллер проверяется в поддельном
// окружении ocStore: Controller, request/response/config/db/url/load — заглушки, запросы к базе
// записываются, почта подменяется FakeMail, Telegram выключен по умолчанию. Без php тесты пропускаются.
// Запуск: node --test site/production/tests/lead.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OVERLAY = join(ROOT, 'site/staging/ocstore');
const LIB = join(OVERLAY, 'system/library/np/leadform.php');
const NOTIFICATION = join(OVERLAY, 'system/library/np/leadnotification.php');
const SCHEDULE = join(OVERLAY, 'system/library/np/crmschedule.php');
const CONTROLLER = join(OVERLAY, 'catalog/controller/api/np/lead.php');
const ADMIN = join(OVERLAY, 'admin/controller/extension/module/np_telegram.php');
const hasPhp = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;
const skip = hasPhp ? false : 'php не установлен';

/** Выполняет PHP-код (без <?php) и возвращает JSON, который он напечатал. */
function php(code) {
  const dir = mkdtempSync(join(tmpdir(), 'np-lead-'));
  try {
    const file = join(dir, 'run.php');
    writeFileSync(file, `<?php\n${code}\n`);
    const r = spawnSync('php', [file], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return JSON.parse(r.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const validate = (input, now = 1000) => php(`require ${JSON.stringify(LIB)};
echo json_encode(NpLeadForm::validate(json_decode(${JSON.stringify(JSON.stringify(input))}, true), ${now}), JSON_UNESCAPED_UNICODE);`);

const GOOD = { form_id: 'zamer', phone: '+7 (916) 123-45-67', name: 'Анна', comment: 'Кухня 12 м²', consent: '1', ts: '990' };

test('php -l: файлы оверлея без синтаксических ошибок', { skip }, () => {
  for (const f of [LIB, NOTIFICATION, SCHEDULE, CONTROLLER, ADMIN]) {
    const r = spawnSync('php', ['-l', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
});

test('рабочее время: автоответ учитывает границы дня, выходные и переход на новую неделю', { skip }, () => {
  const messages = php(`require ${JSON.stringify(SCHEDULE)};
$hours = array_fill(0, 7, array('', ''));
$hours[1] = array('11:30', '14:00');
$times = array('2026-03-03T08:29:59Z', '2026-03-03T08:30:00Z', '2026-03-03T10:59:59Z', '2026-03-03T11:00:00Z', '2026-03-08T11:00:00Z');
echo json_encode(array_map(static function ($time) use ($hours) {
  return Np\\CrmSchedule::callbackMessage(strtotime($time), Np\\CrmSchedule::validateHours($hours));
}, $times), JSON_UNESCAPED_UNICODE);`);
  assert.deepEqual(messages, [
    'Перезвоним 03.03 с 11:30 мск.',
    'Перезвоним в рабочее время.',
    'Перезвоним в рабочее время.',
    'Перезвоним 10.03 с 11:30 мск.',
    'Перезвоним 10.03 с 11:30 мск.',
  ]);
});

test('NpLeadForm::validate: телефон обязателен, имя и комментарий по желанию, согласие обязательно', { skip }, () => {
  const ok = validate(GOOD);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.spam, []);
  assert.equal(ok.lead.phone, '+79161234567');
  assert.equal(ok.lead.type, 'zamer');
  assert.equal(ok.lead.fill_seconds, 10);

  const onlyPhone = validate({ phone: '89161234567', consent: '1' });
  assert.equal(onlyPhone.ok, true, 'хватает телефона и согласия');
  assert.equal(onlyPhone.lead.phone, '+79161234567');

  const bad = validate({ phone: '123', name: '<b>1</b>', consent: '' });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['consent', 'name', 'phone']);
  assert.ok(!('email' in bad.errors) && !('email' in bad.lead), 'e-mail не спрашиваем');

  for (const phone of ['+7 (111) 111-11-11', '+7 (000) 123-45-67', '+1 202 555 0100']) {
    assert.equal(validate({ ...GOOD, phone }).errors.phone !== undefined, true, phone);
  }
  assert.ok(validate({ ...GOOD, comment: 'я'.repeat(1001) }).errors.comment);
  assert.equal(validate({ ...GOOD, comment: '<script>alert(1)</script>Позвоните' }).lead.comment, 'alert(1)Позвоните', 'HTML вырезается');
});

test('NpLeadForm::validate: формы, калькулятор, метки визита, признаки спама', { skip }, () => {
  assert.equal(validate({ ...GOOD, form_id: 'contact' }).lead.type, 'question', '«Контакты» — вопрос');
  assert.equal(validate({ ...GOOD, form_id: 'evil' }).lead.form_id, 'zamer', 'неизвестная форма — замер');

  const calc = validate({
    ...GOOD, form_id: 'calc', calc_type: 'coldstretch', calc_profile: 'floating', calc_area: '18.5', calc_perimeter: '17.2',
    calc_corners: '4', calc_lights: '6', calc_chandeliers: '1', calc_pipes: '1', calc_estimate: '23456', calc_evil: '1',
  });
  assert.deepEqual(calc.lead.calc, { area: 18.5, perimeter: 17.2, corners: 4, pipes: 1, lights: 6, chandeliers: 1, estimate: 23456, type: 'coldstretch', profile: 'floating' });
  assert.deepEqual(validate({ ...GOOD, form_id: 'calc', calc_wall: 'tile', calc_height_over_3m: '1' }).lead.calc,
    { wall: 'tile', height_over_3m: true });
  assert.deepEqual(validate({ ...GOOD, form_id: 'calc', calc_wall: 'concrete', calc_height_over_3m: '0' }).lead.calc,
    { wall: 'concrete', height_over_3m: false });
  const calcBad = validate({ ...GOOD, form_id: 'calc', calc_type: 'coldStretch; DROP', calc_area: '9999', calc_wall: ['tile'], calc_height_over_3m: '1.0' });
  assert.deepEqual(calcBad.lead.calc, [], 'коды и числа вне правил не сохраняются (пустой массив PHP)');

  const meta = validate({ ...GOOD, page_url: 'https://natyazhnyye-potolki.ru/', utm_source: 'yandex', other: 'x' });
  assert.deepEqual(meta.lead.meta, { page_url: 'https://natyazhnyye-potolki.ru/', utm_source: 'yandex' });

  assert.deepEqual(validate({ ...GOOD, website: 'http://spam' }).spam, ['honeypot']);
  assert.deepEqual(validate({ ...GOOD, ts: '999' }).spam, ['fast_fill'], 'заполнено за 1 с');
  assert.equal(validate({ ...GOOD, ts: '' }).lead.fill_seconds, null, 'без JS ts нет — не спам');
  assert.deepEqual(validate({ ...GOOD, comment: 'http://a http://b www.c' }).spam, ['links']);
});

test('NpLeadForm::mail: письмо менеджеру — телефон, комментарий, расчёт калькулятора', { skip }, () => {
  const r = php(`require ${JSON.stringify(LIB)};
$v = NpLeadForm::validate(array('form_id' => 'calc', 'phone' => '9161234567', 'comment' => 'Зал', 'consent' => '1', 'calc_area' => '20', 'calc_type' => 'matte', 'calc_wall' => 'tile', 'calc_height_over_3m' => '1'), 1000);
echo json_encode(NpLeadForm::mail($v['lead'], 7, 'natyazhnyye-potolki.ru'), JSON_UNESCAPED_UNICODE);`);
  assert.equal(r.subject, 'Расчёт по калькулятору: +7 (916) 123-45-67 — natyazhnyye-potolki.ru');
  assert.match(r.text, /^Заявка №7 с сайта natyazhnyye-potolki\.ru/);
  assert.match(r.text, /Комментарий: Зал/);
  assert.match(r.text, /Площадь, м²: 20/);
  assert.match(r.text, /Полотно: matte/);
  assert.match(r.text, /Материал стен: Кафель\n  Высота более 3 м: да/);
  assert.match(r.text, /Согласие на обработку персональных данных: да, версия 2026-12-01\./);
});

// Поддельное окружение ocStore 3: ровно то, чем пользуется контроллер.
const HARNESS = `
namespace Np {
  function mail($to, $subject, $body, $headers, $parameter) {
    $GLOBALS['mail_calls'][] = array('to' => $to, 'body' => base64_decode($body), 'headers' => $headers);
    return !$GLOBALS['mail_failed'];
  }
  function curl_init($url) { return $url; }
  function curl_setopt_array($ch, $options) {
    $fields = json_decode($options[CURLOPT_POSTFIELDS], true, 512, JSON_THROW_ON_ERROR);
    $GLOBALS['telegram_calls'][] = array('url' => $ch, 'fields' => $fields);
    return true;
  }
  function curl_exec($ch) { return $GLOBALS['telegram_failed'] ? '{"ok":false}' : '{"ok":true,"result":{"message_id":731}}'; }
  function curl_getinfo($ch, $info) { return $GLOBALS['telegram_failed'] ? 403 : 200; }
}
namespace {
define('DIR_SYSTEM', ${JSON.stringify(`${OVERLAY}/system/`)});
define('DB_PREFIX', 'potolki_');
class Controller { protected $registry; public function __construct($r) { $this->registry = $r; } public function __get($k) { return $this->registry[$k]; } }
class FakeRequest { public $server; public $post; }
class FakeResponse { public $headers = array(); public $output = ''; public $redirect = null;
  public function addHeader($h) { $this->headers[] = $h; } public function setOutput($o) { $this->output = $o; }
  public function redirect($url, $status = 302) { $this->redirect = array($url, $status); } }
class FakeConfig { public $data = array('config_mail_engine' => 'smtp', 'config_url' => 'https://natyazhnyye-potolki.ru/', 'config_telephone' => '+7 (996) 977-18-43');
  public function get($k) { return isset($this->data[$k]) ? $this->data[$k] : null; } public function set($k, $v) { $this->data[$k] = $v; } }
class FakeResult { public $num_rows = 1; public $row = array('hits' => 1); }
class FakeDb { public $queries = array(); public $hits = 1;
  public function query($sql) { $this->queries[] = $sql; $r = new FakeResult(); $r->row['hits'] = $this->hits; return $r; }
  public function escape($v) { return addslashes($v); } public function getLastId() { return 42; } }
class FakeLog { public $lines = array(); public function write($m) { $this->lines[] = $m; } }
class FakeUrl { public function link($route) { return 'https://natyazhnyye-potolki.ru/index.php?route=' . $route; } }
class FakeLoad {
  public function model($r) {} public function language($r) {}
  public function controller($r) { return '[' . $r . ']'; }
  public function view($t, $d) { return json_encode(array('view' => $t, 'data' => $d), JSON_UNESCAPED_UNICODE); }
}
class FakeDocument { public function setTitle($t) {} public function setDescription($d) {} }
$GLOBALS['mail_calls'] = array();
class Mail {
  public $to, $from, $subject, $smtp_hostname, $smtp_username, $smtp_password, $smtp_port, $smtp_timeout;
  public function __construct($engine) {}
  public function setTo($v) { $this->to=$v; } public function setFrom($v) { $this->from=$v; }
  public function setSender($v) {} public function setSubject($v) { $this->subject=$v; } public function setText($v) {}
  public function send() { $GLOBALS['mail_calls'][]=array('to'=>$this->to,'from'=>$this->from,'subject'=>$this->subject); }
}
require ${JSON.stringify(CONTROLLER)};
function run(array $server, array $post, $hits = 1, array $config = array(), $mailFailed = false, $telegramFailed = false) {
  $GLOBALS['mail_failed'] = $mailFailed; $GLOBALS['telegram_failed'] = $telegramFailed; $GLOBALS['telegram_calls'] = array();
  $req = new FakeRequest(); $req->server = $server; $req->post = $post;
  $db = new FakeDb(); $db->hits = $hits;
  $reg = array('request' => $req, 'response' => new FakeResponse(), 'config' => new FakeConfig(), 'db' => $db, 'log' => new FakeLog(),
    'url' => new FakeUrl(), 'load' => new FakeLoad(), 'document' => new FakeDocument());
  $reg['config']->data = array_replace($reg['config']->data, $config);
  $c = new ControllerApiNpLead($reg);
  $c->index();
  return array('headers' => $reg['response']->headers, 'output' => $reg['response']->output, 'redirect' => $reg['response']->redirect,
    'queries' => $db->queries, 'log' => $reg['log']->lines, 'mail' => $GLOBALS['mail_calls'], 'telegram' => $GLOBALS['telegram_calls']);
}
`;

const SERVER = { REQUEST_METHOD: 'POST', HTTP_HOST: 'natyazhnyye-potolki.ru', HTTP_ORIGIN: 'https://natyazhnyye-potolki.ru', HTTP_ACCEPT: 'application/json', REMOTE_ADDR: '203.0.113.5', HTTP_USER_AGENT: 'test' };
const POST = { form_id: 'calc', phone: '+7 (916) 123-45-67', comment: 'Зал &quot;20&quot; м²', consent: '1', calc_area: '20', calc_type: 'matte' };
const phpJson = (value) => `json_decode(${JSON.stringify(JSON.stringify(value))}, true)`;
const controller = (server, post, hits = 1, config = {}, mailFailed = false, telegramFailed = false) => php(`${HARNESS}
echo json_encode(run(${phpJson(server)}, ${phpJson(post)}, ${hits}, ${phpJson(config)}, ${mailFailed}, ${telegramFailed}), JSON_UNESCAPED_UNICODE);
}`);
const body = (r) => JSON.parse(r.output);
const statusLine = (r) => r.headers.find((h) => /^HTTP\/1\.1 \d{3}/.test(h)) || 'HTTP/1.1 200 OK';

test('api/np/lead: заявка сохраняется и отправляется на заданный e-mail с доменного адреса', { skip }, () => {
  const r = controller({ ...SERVER, SERVER_PROTOCOL: 'HTTP/1.1' }, POST);
  assert.equal(statusLine(r), 'HTTP/1.1 200 OK');
  assert.equal(body(r).ok, true);
  assert.equal(body(r).id, 42);
  assert.match(body(r).message, /^Спасибо! Заявка принята\. Перезвоним (?:в рабочее время|\d{2}\.\d{2} с \d{2}:\d{2} мск)\.$/);
  assert.ok(r.headers.includes('Cache-Control: no-store'));
  const insert = r.queries.find((q) => q.startsWith('INSERT INTO `potolki_np_lead` SET'));
  assert.ok(insert, 'INSERT в potolki_np_lead');
  assert.match(insert, /phone = '\+79161234567'/);
  assert.match(insert, /comment = 'Зал \\"20\\" м²'/, 'экранирование ocStore снято, кавычки экранирует db->escape');
  assert.match(insert, /status = 'new'/);
  assert.match(insert, /calc_payload = '{\\"area\\":20,\\"type\\":\\"matte\\"}'/);
  assert.doesNotMatch(insert, /203\.0\.113\.5/, 'IP не хранится — только HMAC');
  assert.ok(r.queries.some((q) => /np_lead_event` SET lead_id = 42, `type` = 'created'/.test(q)));
  assert.ok(r.queries.some((q) => /'delivered'/.test(q)), 'успешная отправка записана в истории заявки');
  assert.deepEqual(r.mail[0], { to: 'Glsfull@ya.ru', from: 'no-reply@natyazhnyye-potolki.ru', subject: 'Расчёт по калькулятору: +7 (916) 123-45-67 — natyazhnyye-potolki.ru' });
  assert.deepEqual(r.telegram, []);
  assert.ok(r.queries.some((q) => /np_ratelimit/.test(q)), 'лимит заявок');
});

test('api/np/lead: все формы используют один адрес получателя, включая настройку модуля', { skip }, () => {
  const config = { np_lead_email_to: 'manager@example.test' };
  for (const formId of ['callback', 'zamer', 'calc', 'question', 'contact']) {
    const r = controller(SERVER, { ...POST, form_id: formId }, 1, config);
    assert.equal(body(r).id, 42, formId);
    assert.ok(r.queries.some(q => q.includes(`form_id = '${formId}'`)), formId);
    assert.equal(r.mail[0].to, config.np_lead_email_to, formId);
  }
});

test('api/np/lead: отказ PHP mail фиксируется, настроенный Telegram продолжает работать', { skip: skip || spawnSync('php', ['--ri', 'curl'], { stdio: 'ignore' }).status !== 0 }, () => {
  const config = {
    config_mail_engine: 'mail',
    np_lead_telegram_status: 1,
    np_lead_telegram_bot_token: '123:fake_test',
    np_lead_telegram_chat_id: '-100123',
  };
  const r = controller(SERVER, POST, 1, config, true);
  assert.equal(body(r).id, 42);
  assert.match(r.mail[0].headers.From, /<no-reply@natyazhnyye-potolki\.ru>$/);
  assert.match(r.mail[0].body, /Заявка №42/);
  assert.ok(r.queries.some(q => q.includes("'delivery_failed'") && q.includes('email') &&
    q.includes('PHP mail did not accept the message')));
  assert.ok(r.queries.some(q => q.includes("'delivered'") && q.includes('telegram')));
  assert.deepEqual(r.telegram.map(call => call.url), ['https://api.telegram.org/bot123:fake_test/sendMessage']);
  assert.deepEqual(r.telegram[0].fields.link_preview_options, { is_disabled: true });
  assert.equal(r.telegram[0].fields.chat_id, config.np_lead_telegram_chat_id);
  assert.equal(r.telegram[0].fields.text, 'Новая заявка №42\nТелефон: +7 (***) ***-**-67');
  const confirmed = controller(SERVER, POST, 1, { ...config, np_lead_telegram_pd_confirmed: '1' });
  assert.match(confirmed.telegram[0].fields.text, /Телефон: \+7 \(916\) 123-45-67/);

  const denied = controller(SERVER, POST, 1, config, false, true);
  assert.equal(body(denied).id, 42);
  assert.ok(denied.queries.some(q => q.includes("'delivered'") && q.includes('email')));
  assert.ok(denied.queries.some(q => q.includes("'delivery_failed'") && q.includes('telegram')));
  assert.ok(denied.log.every(entry => !entry.includes(config.np_lead_telegram_bot_token)));
});

test('api/np/lead: метод, чужой источник, ошибки полей, ловушка, лимит; без JS — 303 на «Спасибо»', { skip }, () => {
  const get = controller({ ...SERVER, REQUEST_METHOD: 'GET' }, {});
  assert.equal(statusLine(get), 'HTTP/1.1 405 Method Not Allowed');
  assert.ok(get.headers.includes('Allow: POST'));

  const foreign = controller({ ...SERVER, HTTP_ORIGIN: 'https://evil.example' }, POST);
  assert.equal(statusLine(foreign), 'HTTP/1.1 403 Forbidden');
  const noOrigin = controller({ ...SERVER, HTTP_ORIGIN: '', HTTP_REFERER: 'https://natyazhnyye-potolki.ru/index.php?route=common/home' }, POST);
  assert.equal(body(noOrigin).ok, true, 'без Origin — по Referer');

  const invalid = controller(SERVER, { ...POST, phone: '12', consent: '' });
  assert.equal(statusLine(invalid), 'HTTP/1.1 422 Unprocessable Entity');
  assert.deepEqual(Object.keys(body(invalid).errors).sort(), ['consent', 'phone']);
  assert.equal(invalid.queries.length, 0, 'ошибочная заявка не пишется в базу');

  const bot = controller(SERVER, { ...POST, website: 'x' });
  assert.equal(body(bot).ok, true, 'боту — «успех»');
  assert.equal(bot.queries.length, 0, 'без сохранения');

  const limited = controller(SERVER, POST, 4);
  assert.equal(statusLine(limited), 'HTTP/1.1 429 Too Many Requests');

  const plain = controller({ ...SERVER, HTTP_ACCEPT: 'text/html' }, POST);
  assert.deepEqual(plain.redirect, ['https://natyazhnyye-potolki.ru/index.php?route=api/np/lead/thanks', 303]);
  const plainBad = controller({ ...SERVER, HTTP_ACCEPT: 'text/html' }, { ...POST, phone: '' });
  const page = JSON.parse(plainBad.output);
  assert.equal(page.view, 'information/np_lead_result');
  assert.equal(page.data.ok, false);
  assert.ok(page.data.errors.length >= 1 && page.data.errors.every((e) => typeof e === 'string'));
});

test('админка содержит защищённую настройку Telegram и e-mail без вывода токена', () => {
  const view = join(OVERLAY, 'admin/view/template/extension/module/np_telegram.twig');
  const controller = readFileSync(ADMIN, 'utf8');
  const html = readFileSync(view, 'utf8');
  assert.match(controller, /hasPermission\('modify', self::ROUTE\)/);
  assert.match(controller, /editSetting\('np_lead_telegram'/);
  assert.match(controller, /editSetting\('np_lead_email'/);
  assert.match(html, /np_lead_telegram_status/);
  assert.match(html, /np_lead_telegram_bot_token/);
  assert.match(html, /np_lead_telegram_chat_id/);
  assert.match(html, /np_lead_email_from/);
  assert.match(html, /name="test_channel" value="email"/);
  assert.match(html, /name="test_channel" value="telegram"/);
  assert.doesNotMatch(html, /value=\"{{ np_lead_telegram_bot_token }}/);
});

const admin = (post, canModify = true, config = {}) => php(`${HARNESS}
class FakeSettings {
  public $writes = array();
  public function editSetting($key, $value) { $this->writes[$key] = $value; }
}
class FakeLanguage { public function get($key) { return $key; } }
class FakeUser {
  public function hasPermission($permission, $route) {
    return $permission === 'modify' && $route === 'extension/module/np_telegram' && ${canModify};
  }
}
require ${JSON.stringify(ADMIN)};
$req = new FakeRequest();
$req->server = array('REQUEST_METHOD' => 'POST');
$req->post = ${phpJson(post)};
$reg = array('request' => $req, 'response' => new FakeResponse(), 'config' => new FakeConfig(),
  'url' => new FakeUrl(), 'load' => new FakeLoad(), 'document' => new FakeDocument(), 'log' => new FakeLog(),
  'language' => new FakeLanguage(), 'user' => new FakeUser(), 'model_setting_setting' => new FakeSettings(),
  'session' => (object)array('data' => array('user_token' => 'test')));
$reg['config']->data = array_replace($reg['config']->data, ${phpJson(config)});
(new ControllerExtensionModuleNpTelegram($reg))->index();
echo json_encode(array('output' => $reg['response']->output, 'writes' => $reg['model_setting_setting']->writes,
  'success' => $reg['session']->data['success'] ?? '', 'mail' => $GLOBALS['mail_calls']), JSON_UNESCAPED_UNICODE);
}`);

test('админка: пустой токен сохраняет действующий, тест письма использует сохранённый адрес', { skip }, () => {
  const config = { np_lead_email_to: 'saved@example.test', np_lead_telegram_bot_token: '123:fake_test' };
  const form = {
    np_lead_email_to: 'new@example.test',
    np_lead_telegram_status: '1',
    np_lead_telegram_chat_id: '-100456',
  };
  const saved = admin(form, true, config);
  assert.equal(saved.success, 'text_success');
  assert.deepEqual(saved.writes.np_lead_telegram, {
    np_lead_telegram_status: 1,
    np_lead_telegram_pd_confirmed: 0,
    np_lead_telegram_bot_token: config.np_lead_telegram_bot_token,
    np_lead_telegram_chat_id: '-100456',
    np_lead_telegram_chats: { '-100456': [] },
  });
  assert.equal(saved.writes.np_lead_email.np_lead_email_to, form.np_lead_email_to);

  const test = admin({ ...form, test_channel: 'email' }, true, config);
  assert.equal(test.success, 'text_test_email');
  assert.deepEqual(test.writes, []);
  assert.equal(test.mail[0].to, config.np_lead_email_to);

  const denied = admin({ ...form, test_channel: 'email' }, false, config);
  assert.equal(JSON.parse(denied.output).data.error_warning, 'error_permission');
  assert.doesNotMatch(denied.output, /123:fake_test/);
  assert.deepEqual(denied.writes, []);
  assert.deepEqual(denied.mail, []);
});

test('админка проверяет список адресов, шаблон письма и фильтры чатов', { skip }, () => {
  const form = {
    np_lead_email_status: '1',
    np_lead_email_to: 'first@example.test\r\nsecond@example.test\nfirst@example.test',
    np_lead_email_subject: 'Стенд {{subject}}',
    np_lead_email_template: 'Входящая заявка\n{{message}}',
    np_lead_telegram_status: '1',
    np_lead_telegram_bot_token: '123:fake_test',
    np_lead_telegram_chat_id: '-100456 | calc, zamer\n-100789',
  };
  const saved = admin(form);
  assert.equal(saved.success, 'text_success');
  assert.deepEqual(saved.writes.np_lead_email.np_lead_email_recipients, ['first@example.test', 'second@example.test']);
  assert.deepEqual(saved.writes.np_lead_telegram.np_lead_telegram_chats, { '-100456': ['calc', 'zamer'], '-100789': [] });

  const config = { ...saved.writes.np_lead_email, ...saved.writes.np_lead_telegram };
  const tested = admin({ test_channel: 'email' }, true, config);
  assert.deepEqual(tested.mail.map(mail => mail.to), ['first@example.test', 'second@example.test']);
  assert.match(tested.mail[0].subject, /^Стенд /);

  const direct = controller(SERVER, POST, 1, { ...config, np_lead_telegram_status: 0 });
  assert.deepEqual(direct.mail.map(mail => mail.to), ['first@example.test', 'second@example.test']);
  const disabled = controller(SERVER, POST, 1, { ...config, np_lead_email_status: 0, np_lead_telegram_status: 0 });
  assert.deepEqual(disabled.mail, []);

  for (const [invalid, error] of [
    [{ np_lead_telegram_chat_id: '-100456 | calc\n-100456 | b2b' }, 'error_chat_list'],
    [{ np_lead_telegram_chat_id: '-100456 | other' }, 'error_chat_list'],
    [{ np_lead_email_to: 'first@example.test\nnot-an-address' }, 'error_email'],
    [{ np_lead_email_subject: 'a\r\nb' }, 'error_email_template'],
  ]) {
    const result = admin({ ...form, ...invalid });
    assert.equal(JSON.parse(result.output).data.error_warning, error);
    assert.deepEqual(result.writes, []);
  }
});
