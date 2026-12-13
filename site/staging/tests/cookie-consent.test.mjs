import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ocstore = fileURLToPath(new URL('../ocstore/', import.meta.url));

const runtime = String.raw`
  class Controller {
    private $state;
    public function __construct($state) { $this->state = $state; }
    public function __get($key) { return $this->state[$key]; }
  }
  class Config {
    public $settings;
    public function __construct($settings) { $this->settings = $settings; }
    public function get($key) { return $this->settings[$key] ?? null; }
  }
  class Response {
    public $headers = array();
    public $body;
    public function addHeader($value) { $this->headers[] = $value; }
    public function setOutput($value) { $this->body = json_decode($value, true); }
  }
  class Db {
    public $log = array();
    public function escape($value) { return addslashes($value); }
    public function query($sql) { $this->log[] = $sql; }
  }
  define('DIR_SYSTEM', $argv[1] . '/system/');
  define('DB_PREFIX', 'test_');
  require DIR_SYSTEM . 'library/np/consent.php';
  require $argv[1] . '/catalog/controller/api/np/cookie.php';
  require $argv[1] . '/catalog/controller/event/np_cookie.php';
  use Np\Consent;
  $input = json_decode(stream_get_contents(STDIN), true);
  $config = new Config(array(
    'module_np_cookie_status' => 1,
    'module_np_cookie_version' => 'current',
    'module_np_cookie_metrika' => '123456789',
    'module_np_cookie_analytics' => 'https://analytics.example/tag.js',
    'module_np_cookie_marketing' => 'https://marketing.example/tag.js',
    'np_cookie_signing_key' => 'local-test-key',
    'config_url' => 'https://local.test/staging/'
  ));
  $response = new Response();
  $db = new Db();
  $cookie = array();
  if (isset($input['cookie'])) {
    $choice = $input['cookie'];
    $policy = $choice['version'] ?? 'current';
    $consent = Consent::create($policy, Consent::categories($choice['analytics'] ?? false, $choice['marketing'] ?? false));
    $consent['date'] -= 86400 * ($choice['age'] ?? 0);
    $cookie[Consent::COOKIE] = htmlspecialchars(Consent::encode($consent, 'local-test-key'), ENT_QUOTES, 'UTF-8');
    if (!empty($choice['tamper'])) {
      $cookie[Consent::COOKIE] = str_replace('true', 'false', $cookie[Consent::COOKIE]);
    }
  }
  $session = (object)array('data' => array('np_cookie_csrf' => 'csrf-test'));
  $request = (object)array('server' => array('REQUEST_METHOD' => 'POST'), 'cookie' => $cookie, 'post' => $input['post'] ?? array());
  $url = new class { public function link($route) { return $route; } };
  $state = compact('config', 'response', 'db', 'session', 'request', 'url');
  $data = array();
  $route = '';
  $events = new ControllerEventNpCookie($state);
  $events->header($route, $data);
  $events->footer($route, $data);
  if (isset($input['post'])) {
    (new ControllerApiNpCookie($state))->index();
  }
  echo json_encode(array('view' => $data, 'headers' => $response->headers, 'body' => $response->body, 'log' => $db->log));
`;

function run(input) {
  const result = spawnSync('php', ['-r', runtime, ocstore], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return JSON.parse(result.stdout);
}

test('скрипт включён только для разрешённой категории и действующей версии', () => {
  const first = run({}).view;
  assert.equal(first.np_cookie.selected, false);
  assert.equal(first.np_cookie_analytics, false);
  assert.equal(first.np_cookie.metrika, '');
  assert.deepEqual(first.np_cookie.scripts, []);
  const analytics = run({ cookie: { analytics: true, age: 364 } }).view;
  assert.equal(analytics.np_cookie_analytics, true);
  assert.equal(analytics.np_cookie.metrika, '123456789');
  assert.deepEqual(analytics.np_cookie.scripts, ['https://analytics.example/tag.js']);
  const marketing = run({ cookie: { marketing: true } }).view;
  assert.equal(marketing.np_cookie.metrika, '');
  assert.deepEqual(marketing.np_cookie.scripts, ['https://marketing.example/tag.js']);
  for (const cookie of [{ age: 182 }, { analytics: true, age: 365 }, { version: 'old', analytics: true }, { tamper: true }]) {
    const data = run({ cookie }).view;
    assert.equal(data.np_cookie.selected, false);
    assert.deepEqual(data.np_cookie.scripts, []);
  }
});

test('сервер требует CSRF и версию политики, пишет хэш согласия и сохраняет отзыв', () => {
  const decision = { token: 'csrf-test', version: 'current', choice: 'necessary' };
  const accepted = run({ post: { ...decision, choice: 'accept_all' } });
  assert.equal(accepted.body.ok, true);
  assert.match(accepted.log[0], /consent_hash = '[0-9a-f]{64}'/);
  assert.match(accepted.log[0], /action = 'accept_all'/);
  const revoked = run({ cookie: { analytics: true }, post: decision });
  assert.equal(revoked.body.ok, true);
  assert.match(revoked.log[0], /action = 'revoke'/);
  assert.deepEqual(run({ cookie: {}, post: decision }).log, []);
  for (const [changes, status] of [[{ token: 'invalid' }, '403'], [{ version: 'old' }, '409'], [{ choice: 'invalid' }, '422']]) {
    const result = run({ post: { ...decision, ...changes } });
    assert.ok(result.headers.some(header => header.startsWith(`HTTP/1.1 ${status} `)));
    assert.deepEqual(result.log, []);
  }
});
