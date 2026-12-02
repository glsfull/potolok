// Проверка установщика боевого сайта (site/production/install.sh + server/install-remote.sh).
// Запуск: node --test site/production/tests/install.test.mjs
//
// «Сервер» — временный каталог: SSH_CMD заменён на «env HOME=… bash -c», mysql — подделка,
// которая пишет запросы в лог, cp ведёт себя как на Beget, а штатный cli_install.php ocStore — подделка, которая пишет
// config.php так же, как настоящий. Обёртка np-cli-install.php и PHP — настоящие.
// Без PHP в системе тесты пропускаются (как тесты заглушки).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, chmodSync, readdirSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const INSTALL = join(ROOT, 'site/production/install.sh');
const REMOTE = join(ROOT, 'site/production/server/install-remote.sh');
const PHP = spawnSync('php', ['-v']).status === 0 ? 'php' : null;
const skip = PHP ? false : 'нет PHP';

const DB_PASSWORD = 'db-Secret-42';
const ADMIN_PASS = 'Adm1n-Secret!';
const BEGET_STUB = '<!DOCTYPE html><title>Новый сайт успешно создан и готов к работе</title>';

// Поддельный cli_install.php: разбирает argv как настоящий и пишет config.php/admin/config.php
// в формате ocStore 3.0.3.7 (install/cli_install.php, write_config_files).
const FAKE_CLI_INSTALL = String.raw`<?php
$a = $_SERVER['argv']; $o = [];
for ($i = 2; $i < count($a); $i += 2) $o[substr($a[$i], 2)] = $a[$i + 1];
file_put_contents(getenv('NP_TEST_LOG') . '/cli-args.json', json_encode($o));
$root = dirname(__DIR__) . '/'; $h = $o['http_server'];
file_put_contents($root . 'config.php', "<?php\n// HTTP\ndefine('HTTP_SERVER', '$h');\n\n// HTTPS\ndefine('HTTPS_SERVER', '$h');\ndefine('DB_PASSWORD', '" . addslashes($o['db_password']) . "');\n");
file_put_contents($root . 'admin/config.php', "<?php\n// HTTP\ndefine('HTTP_SERVER', '{$h}admin/');\ndefine('HTTP_CATALOG', '$h');\n\n// HTTPS\ndefine('HTTPS_SERVER', '{$h}admin/');\ndefine('HTTPS_CATALOG', '$h');\n");
echo "SUCCESS! Opencart successfully installed on your server\n";
`;

// Поддельный mysql: пишет argv, stdin и наличие MYSQL_PWD в лог; на COUNT(*) отвечает
// сначала NP_TEST_COUNT (таблиц до установки), потом 159 (после).
const FAKE_MYSQL = `#!/usr/bin/env bash
log="$NP_TEST_LOG/mysql.log"
printf 'ARGS:' >> "$log"; printf ' [%s]' "$@" >> "$log"; printf '\\nPWD:%s\\n' "\${MYSQL_PWD:+set}" >> "$log"
for a in "$@"; do
  case "$a" in *"COUNT(*)"*)
    n="$NP_TEST_LOG/count-calls"; c=$(( $(cat "$n" 2>/dev/null || echo 0) + 1 )); echo "$c" > "$n"
    if [ "$c" = 1 ]; then echo "\${NP_TEST_COUNT:-0}"; else echo 159; fi; exit 0 ;;
  esac
done
[ -t 0 ] || { echo 'STDIN:' >> "$log"; cat >> "$log"; }
`;

// Поддельный cp, как на Beget: каталог сайта принадлежит root, и «cp -a … .» не может выставить
// время самому «.» (cp: preserving times for './.': Operation not permitted) — так упала первая
// установка на боевой сервер. Остальные вызовы — настоящему cp.
const FAKE_CP = `#!/usr/bin/env bash
if [ "$1" = -a ] && [ "\${@: -1}" = . ]; then echo "cp: preserving times for './.': Operation not permitted" >&2; exit 1; fi
PATH="\${PATH#*:}" exec cp "$@"
`;

function makeWorld({ index = BEGET_STUB, extra = {}, count = '0' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'np-prod-'));
  const home = join(dir, 'home');
  const src = join(dir, 'upload');
  const bin = join(dir, 'bin');
  const log = join(dir, 'log');
  for (const d of [home, join(home, 'cgi-bin'), bin, log, join(src, 'install'), join(src, 'admin'),
    join(src, 'catalog'), join(src, 'system/storage/vendor/react/promise/src')]) mkdirSync(d, { recursive: true });
  if (index !== null) writeFileSync(join(home, 'index.php'), index);
  for (const [name, body] of Object.entries(extra)) writeFileSync(join(home, name), body);
  writeFileSync(join(src, 'index.php'), '<?php // ocStore\n');
  writeFileSync(join(src, '.htaccess.txt'), 'RewriteEngine On\nRewriteBase /\n');
  writeFileSync(join(src, 'php.ini'), 'memory_limit = 64M\n');
  writeFileSync(join(src, 'robots.txt'), 'User-agent: *\nDisallow: /*route=account/\n');
  writeFileSync(join(src, 'install/cli_install.php'), FAKE_CLI_INSTALL);
  writeFileSync(join(src, 'system/storage/vendor/react/promise/src/functions_include.php'), '<?php\n');
  writeFileSync(join(bin, 'mysql'), FAKE_MYSQL);
  chmodSync(join(bin, 'mysql'), 0o755);
  writeFileSync(join(bin, 'cp'), FAKE_CP);
  chmodSync(join(bin, 'cp'), 0o755);
  return { dir, home, src, bin, log, count };
}

function run(w, overrides = {}) {
  const env = {
    PATH: [w.bin, process.env.PATH].join(delimiter),
    NP_TEST_LOG: w.log,
    NP_TEST_COUNT: w.count,
    SSH_CMD: `env HOME=${w.home} bash -c`,
    SRC_DIR: w.src,
    DB_NAME: 'dmzacksc_db',
    DB_USER: 'dmzacksc_db',
    DB_PASSWORD,
    ADMIN_USER: 'owner',
    ADMIN_PASS,
    ADMIN_EMAIL: 'owner@example.com',
    PHP_BIN: PHP,
    ...overrides,
  };
  return spawnSync('bash', [INSTALL], { env, cwd: w.dir, encoding: 'utf8', timeout: 60_000 });
}

const read = (p) => readFileSync(p, 'utf8');

test('install-remote.sh и install.sh: синтаксис bash', () => {
  for (const f of [INSTALL, REMOTE]) {
    const r = spawnSync('bash', ['-n', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test('в репозитории нет паролей и почты заказчика: всё берётся из окружения', () => {
  // Сами секреты в тест не вписываем: ищем любое присваивание пароля значением, а не переменной,
  // и любой адрес почты.
  const files = [INSTALL, REMOTE, join(ROOT, 'site/production/README.md'),
    join(ROOT, 'experiments/production_live_check.mjs'), join(ROOT, 'experiments/production_unishop2_step.mjs')];
  for (const f of files) {
    const s = read(f);
    assert.doesNotMatch(s, /(PASS(WORD)?|PWD|ADMIN_EMAIL)=(?!["']?\$|…|\s|$)/m, `${f}: значение пароля или почты вписано в файл`);
    assert.doesNotMatch(s, /[\w.+-]+@(?!LOGIN\.)[\w-]+\.[a-z]{2,}/, `${f}: в файле адрес почты (кроме шаблона LOGIN@LOGIN.beget.tech)`);
  }
});

test('регрессия #9 (Unishop2): шаг «Настройки шаблона» в порядке установки, проверка карточки товара и маска почты', () => {
  // Без модуля uni_settings нет таблицы DB_PREFIX.uni_setting, и витрина с темой unishop2 отвечает 500
  // (02.12.2026). Главная может этого не показать, поэтому боевая проверка открывает и карточку товара.
  const readme = read(join(ROOT, 'site/production/README.md'));
  const steps = readme.slice(readme.indexOf('## Что сделать заказчику'), readme.indexOf('### Переход на https'));
  assert.match(steps, /UniShop2 - Настройки шаблона[^\n]*Применить \(сохранить\) настройки[^\n]*500/);
  const live = read(join(ROOT, 'experiments/production_live_check.mjs'));
  assert.match(live, /product_id=/);
  assert.match(live, /await check\('product'\)/);
  // Почта магазина в подвале Unishop2 не должна попасть на скриншоты.
  assert.match(live, /почта@скрыта/);
  assert.ok(live.indexOf('почта@скрыта') < live.indexOf('page.screenshot('), 'маска почты — до снимка');
  const step = read(join(ROOT, 'experiments/production_unishop2_step.mjs'));
  assert.match(step, /extension=uni_settings/);
});

test('установка на заглушку Beget: ocStore, адреса http, .htaccess, robots, SQL, без следов паролей', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /готово: http:\/\/natyazhnyye-potolki\.ru\/ .*таблиц potolki_\*: 159/);

  // Заглушка Beget заменена на ocStore, установщик, php.ini и временный каталог удалены.
  assert.equal(read(join(w.home, 'index.php')), '<?php // ocStore\n');
  for (const gone of ['install', 'php.ini', '.np-install', '.htaccess.txt']) {
    assert.ok(!existsSync(join(w.home, gone)), `${gone} должен быть удалён`);
  }
  assert.ok(existsSync(join(w.home, 'cgi-bin')), 'cgi-bin Beget не трогаем');

  // Параметры установщика: префикс, адрес, админ и пароли — из окружения.
  const args = JSON.parse(read(join(w.log, 'cli-args.json')));
  assert.equal(args.db_prefix, 'potolki_');
  assert.equal(args.http_server, 'http://natyazhnyye-potolki.ru/');
  assert.equal(args.db_password, DB_PASSWORD);
  assert.equal(args.password, ADMIN_PASS);
  assert.equal(args.username, 'owner');
  assert.equal(args.email, 'owner@example.com');

  // Схема по умолчанию — http и в HTTP_*, и в HTTPS_*, как у веб-установщика ocStore: пока SSL
  // не выпущен, https в HTTPS_SERVER ломает вход в админку (редирект на https://…/admin/).
  const cfg = read(join(w.home, 'config.php'));
  assert.match(cfg, /define\('HTTP_SERVER', 'http:\/\/natyazhnyye-potolki\.ru\/'\)/);
  assert.match(cfg, /define\('HTTPS_SERVER', 'http:\/\/natyazhnyye-potolki\.ru\/'\)/);
  const admin = read(join(w.home, 'admin/config.php'));
  assert.match(admin, /define\('HTTPS_SERVER', 'http:\/\/natyazhnyye-potolki\.ru\/admin\/'\)/);
  assert.match(admin, /define\('HTTPS_CATALOG', 'http:\/\/natyazhnyye-potolki\.ru\/'\)/);
  assert.doesNotMatch(cfg + admin, /https:/);
  assert.equal(statSync(join(w.home, 'config.php')).mode & 0o777, 0o640);
  assert.equal(statSync(join(w.home, 'admin/config.php')).mode & 0o777, 0o640);

  assert.equal(read(join(w.home, '.htaccess')), 'RewriteEngine On\nRewriteBase /\n');
  assert.match(read(join(w.home, 'robots.txt')), /^User-agent: \*\nDisallow: \/\n$/m);

  // SQL: название магазина и имя админа; пароль MySQL — только через MYSQL_PWD, не в argv.
  const mysqlLog = read(join(w.log, 'mysql.log'));
  assert.match(mysqlLog, /UPDATE `potolki_setting` SET value='Натяжные потолки' WHERE store_id=0 AND `key` IN \('config_name','config_meta_title'\);/);
  assert.match(mysqlLog, /UPDATE `potolki_user` SET firstname='owner', lastname='' WHERE user_id=1;/);
  assert.match(mysqlLog, /UPDATE `potolki_setting` SET value='0' WHERE store_id=0 AND `key`='config_error_display';/);
  assert.match(mysqlLog, /UPDATE `potolki_setting` SET value='1' WHERE store_id=0 AND `key`='config_error_log';/);
  assert.match(mysqlLog, /table_name LIKE 'potolki\\_%'/);
  assert.doesNotMatch(mysqlLog, /PWD:\n/, 'каждый вызов mysql получает MYSQL_PWD');
  assert.ok(!mysqlLog.includes(DB_PASSWORD), 'пароль MySQL не попадает в argv mysql');
  assert.ok(!(r.stdout + r.stderr).includes(DB_PASSWORD) && !(r.stdout + r.stderr).includes(ADMIN_PASS));
});

test('SITE_SCHEME=https (после выпуска SSL): https во всех адресах config.php', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w, { SITE_SCHEME: 'https' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(read(join(w.log, 'cli-args.json'))).http_server, 'https://natyazhnyye-potolki.ru/');
  const admin = read(join(w.home, 'admin/config.php'));
  assert.doesNotMatch(read(join(w.home, 'config.php')) + admin, /http:/);
  assert.match(admin, /define\('HTTPS_SERVER', 'https:\/\/natyazhnyye-potolki\.ru\/admin\/'\)/);
});

test('чужой index.php: установка останавливается, каталог сайта не меняется', { skip }, (t) => {
  const w = makeWorld({ index: '<?php echo "живой сайт";' });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /не заглушка Beget/);
  assert.equal(read(join(w.home, 'index.php')), '<?php echo "живой сайт";');
  assert.deepEqual(readdirSync(w.home).sort(), ['cgi-bin', 'index.php']);
});

test('лишние файлы в каталоге сайта: установка останавливается', { skip }, (t) => {
  const w = makeWorld({ extra: { 'old.html': 'x' } });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /есть old\.html/);
  assert.equal(read(join(w.home, 'index.php')), BEGET_STUB);
  assert.ok(!existsSync(join(w.home, '.np-install')));
});

test('повторный запуск: config.php уже есть — выходит, ничего не трогает', { skip }, (t) => {
  const w = makeWorld({ index: '<?php // ocStore\n', extra: { 'config.php': '<?php // live' } });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /config\.php уже есть/);
  assert.equal(read(join(w.home, 'config.php')), '<?php // live');
});

test('в базе уже есть таблицы с префиксом: установка останавливается до копирования файлов', { skip }, (t) => {
  const w = makeWorld({ count: '159' });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /уже есть таблицы potolki_\* \(159 шт\.\)/);
  assert.equal(read(join(w.home, 'index.php')), BEGET_STUB);
  assert.ok(!existsSync(join(w.home, 'config.php')));
});

test('локальные проверки: занятый префикс, схема, кавычка в названии, нет vendor', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  let r = run(w, { DB_PREFIX: 'oc_' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /префикс oc_ занят/);
  r = run(w, { SITE_SCHEME: 'ftp' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /SITE_SCHEME/);
  r = run(w, { STORE_NAME: "O'Neil" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /STORE_NAME/);
  rmSync(join(w.src, 'system/storage/vendor'), { recursive: true });
  r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /vendor-пакетов/);
  assert.equal(read(join(w.home, 'index.php')), BEGET_STUB, 'сервер не тронут');
});
