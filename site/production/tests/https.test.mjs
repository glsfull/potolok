// Проверка перевода боевого сайта на https (site/production/https.sh + server/https-remote.sh).
// Запуск: node --test site/production/tests/https.test.mjs
//
// Регрессия задачи #9 (02.12.2026): в Beget выпущен SSL и включён редирект на https, а в config.php
// остались адреса http:// — витрина и админка без стилей (mixed content), вход в админку не проходит
// (POST на http:// → 301 → GET без логина). Тест «установка с адресами http» воспроизводит это
// состояние так же, как его оставляет install.sh по умолчанию, и проверяет, что после https.sh
// адресов http:// этого домена не остаётся.
//
// «Сервер» — временный каталог: SSH_CMD заменён на «env HOME=… bash -c», mysql и curl — подделки,
// которые пишут вызовы в лог. PHP настоящий: он читает доступ к базе из config.php и проверяет синтаксис.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, chmodSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const HTTPS = join(ROOT, 'site/production/https.sh');
const REMOTE = join(ROOT, 'site/production/server/https-remote.sh');
const PHP = spawnSync('php', ['-v']).status === 0 ? 'php' : null;
const skip = PHP ? false : 'нет PHP';
const DB_PASSWORD = 'db-Secret-42';

// config.php и admin/config.php в том виде, в каком их пишет установщик ocStore 3.0.3.7
// (install/cli_install.php, write_config_files) с адресом http://natyazhnyye-potolki.ru/.
const config = (s, host = 'natyazhnyye-potolki.ru') => `<?php
// HTTP
define('HTTP_SERVER', '${s}://${host}/');

// HTTPS
define('HTTPS_SERVER', '${s}://${host}/');

// DIR
define('DIR_APPLICATION', '/home/d/x/${host}/public_html/catalog/');

// DB
define('DB_DRIVER', 'mysqli');
define('DB_HOSTNAME', 'localhost');
define('DB_USERNAME', 'dmzacksc_db');
define('DB_PASSWORD', '${DB_PASSWORD}');
define('DB_DATABASE', 'dmzacksc_db');
define('DB_PORT', '3306');
define('DB_PREFIX', 'potolki_');
`;
const adminConfig = (s, host = 'natyazhnyye-potolki.ru') => `<?php
// HTTP
define('HTTP_SERVER', '${s}://${host}/admin/');
define('HTTP_CATALOG', '${s}://${host}/');

// HTTPS
define('HTTPS_SERVER', '${s}://${host}/admin/');
define('HTTPS_CATALOG', '${s}://${host}/');
define('OPENCART_SERVER', 'https://www.opencart.com/');
`;

const FAKE_MYSQL = `#!/usr/bin/env bash
log="$NP_TEST_LOG/mysql.log"
printf 'ARGS:' >> "$log"; printf ' [%s]' "$@" >> "$log"; printf '\\nPWD:%s\\n' "\${MYSQL_PWD:+set}" >> "$log"
[ "$MYSQL_PWD" = "$NP_TEST_DB_PASSWORD" ] || echo 'PWD-MISMATCH' >> "$log"
[ -t 0 ] || { echo 'STDIN:' >> "$log"; cat >> "$log"; }
`;
// curl: NP_TEST_TLS=bad — как curl без -k на сайте без действительного сертификата (код 60).
const FAKE_CURL = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$NP_TEST_LOG/curl.log"
[ "\${NP_TEST_TLS:-ok}" = ok ] || { echo "curl: (60) SSL certificate problem" >&2; exit 60; }
`;

function makeWorld({ scheme = 'http', host = 'natyazhnyye-potolki.ru', installed = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'np-https-'));
  const home = join(dir, 'home');
  const bin = join(dir, 'bin');
  const log = join(dir, 'log');
  for (const d of [join(home, 'admin'), join(home, 'system/storage'), bin, log]) mkdirSync(d, { recursive: true });
  if (installed) {
    writeFileSync(join(home, 'config.php'), config(scheme, host), { mode: 0o640 });
    writeFileSync(join(home, 'admin/config.php'), adminConfig(scheme, host), { mode: 0o640 });
  }
  writeFileSync(join(bin, 'mysql'), FAKE_MYSQL);
  writeFileSync(join(bin, 'curl'), FAKE_CURL);
  chmodSync(join(bin, 'mysql'), 0o755);
  chmodSync(join(bin, 'curl'), 0o755);
  return { dir, home, bin, log };
}

function run(w, overrides = {}) {
  const env = {
    PATH: [w.bin, process.env.PATH].join(delimiter),
    NP_TEST_LOG: w.log,
    NP_TEST_DB_PASSWORD: DB_PASSWORD,
    SSH_CMD: `env HOME=${w.home} bash -c`,
    PHP_BIN: PHP,
    ...overrides,
  };
  return spawnSync('bash', [HTTPS], { env, cwd: w.dir, encoding: 'utf8', timeout: 60_000 });
}

const read = (p) => readFileSync(p, 'utf8');
const backups = (w) => (existsSync(join(w.home, 'system/storage/backup-config'))
  ? readdirSync(join(w.home, 'system/storage/backup-config')).sort() : []);

test('https.sh и https-remote.sh: синтаксис bash, паролей в файлах нет', () => {
  for (const f of [HTTPS, REMOTE]) {
    const r = spawnSync('bash', ['-n', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    assert.doesNotMatch(read(f), /(PASS(WORD)?|PWD)=(?!["']?\$|…|\s|$)/m, `${f}: значение пароля вписано в файл`);
  }
});

test('регрессия #9: адреса http после выпуска SSL → все адреса домена https, config_secure=1, копии', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const before = read(join(w.home, 'config.php')) + read(join(w.home, 'admin/config.php'));
  assert.match(before, /'http:\/\/natyazhnyye-potolki\.ru\//, 'исходное состояние — как оставил install.sh');

  const r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /сертификат действителен/);
  assert.match(r.stdout, /готово: https:\/\/natyazhnyye-potolki\.ru\//);
  assert.match(read(join(w.log, 'curl.log')), /https:\/\/natyazhnyye-potolki\.ru\//);
  assert.doesNotMatch(read(join(w.log, 'curl.log')), /(^|\s)(-k|--insecure)(\s|$)/, 'сертификат проверяется');

  const cfg = read(join(w.home, 'config.php'));
  const admin = read(join(w.home, 'admin/config.php'));
  assert.doesNotMatch(cfg + admin, /http:\/\/natyazhnyye-potolki\.ru/);
  assert.match(cfg, /define\('HTTP_SERVER', 'https:\/\/natyazhnyye-potolki\.ru\/'\)/);
  assert.match(cfg, /define\('HTTPS_SERVER', 'https:\/\/natyazhnyye-potolki\.ru\/'\)/);
  for (const c of ['HTTP_SERVER', 'HTTPS_SERVER']) {
    assert.match(admin, new RegExp(`define\\('${c}', 'https://natyazhnyye-potolki\\.ru/admin/'\\)`));
  }
  for (const c of ['HTTP_CATALOG', 'HTTPS_CATALOG']) {
    assert.match(admin, new RegExp(`define\\('${c}', 'https://natyazhnyye-potolki\\.ru/'\\)`));
  }
  // Кроме адресов, ничего не меняется.
  assert.equal(cfg, config('https'));
  assert.equal(admin, adminConfig('https'));
  assert.equal(statSync(join(w.home, 'config.php')).mode & 0o777, 0o640);
  assert.equal(statSync(join(w.home, 'admin/config.php')).mode & 0o777, 0o640);

  // Копии исходных файлов — в system/storage (закрыт .htaccess), только для владельца.
  const b = backups(w);
  assert.equal(b.length, 2);
  assert.match(b[0], /^admin-config\.php\.\d{8}-\d{6}\.bak$/);
  assert.match(b[1], /^config\.php\.\d{8}-\d{6}\.bak$/);
  assert.equal(read(join(w.home, 'system/storage/backup-config', b[1])), config('http'));
  assert.equal(statSync(join(w.home, 'system/storage/backup-config', b[1])).mode & 0o777, 0o600);

  // config_secure: доступ из config.php, пароль — только в MYSQL_PWD.
  const mysqlLog = read(join(w.log, 'mysql.log'));
  assert.match(mysqlLog, /UPDATE `potolki_setting` SET value='1' WHERE store_id=0 AND `code`='config' AND `key`='config_secure';/);
  assert.match(mysqlLog, /\[-h\] \[localhost\] \[-u\] \[dmzacksc_db\] \[dmzacksc_db\]/);
  assert.doesNotMatch(mysqlLog, /PWD-MISMATCH|PWD:\n/);
  assert.ok(!mysqlLog.includes(DB_PASSWORD), 'пароль MySQL не попадает в argv mysql');
  assert.ok(!(r.stdout + r.stderr).includes(DB_PASSWORD), 'пароль MySQL не попадает в вывод');
});

test('повторный запуск: адреса уже https — файлы и копии не меняются', { skip }, (t) => {
  const w = makeWorld({ scheme: 'https' });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /адреса уже https/);
  assert.equal(read(join(w.home, 'config.php')), config('https'));
  assert.deepEqual(backups(w), []);
});

test('нет действительного сертификата: на сервер не ходим, адреса остаются http', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w, { NP_TEST_TLS: 'bad' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /выпустите SSL в Beget/);
  assert.equal(read(join(w.home, 'config.php')), config('http'));
  assert.ok(!existsSync(join(w.log, 'mysql.log')));
  // TLS_CHECK=0 — проверка сертификата пропускается сознательно.
  const r2 = run(w, { NP_TEST_TLS: 'bad', TLS_CHECK: '0' });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(read(join(w.log, 'curl.log')).trim().split('\n').length, 1, 'curl вызывался только в первом запуске');
  assert.equal(read(join(w.home, 'config.php')), config('https'));
});

test('ocStore не установлен или config.php другого домена: ничего не меняется', { skip }, (t) => {
  const empty = makeWorld({ installed: false });
  const other = makeWorld({ host: 'naketano.ru' });
  t.after(() => { rmSync(empty.dir, { recursive: true, force: true }); rmSync(other.dir, { recursive: true, force: true }); });
  let r = run(empty);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /ocStore не установлен/);
  r = run(other);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /это другой сайт/);
  assert.equal(read(join(other.home, 'config.php')), config('http', 'naketano.ru'));
  assert.deepEqual(backups(other), []);
});

test('локальные проверки: SITE_HOST и PHP_BIN', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  let r = run(w, { SITE_HOST: 'https://natyazhnyye-potolki.ru/' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /SITE_HOST/);
  r = run(w, { PHP_BIN: 'php; rm -rf ~' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /PHP_BIN/);
  assert.equal(read(join(w.home, 'config.php')), config('http'));
});
