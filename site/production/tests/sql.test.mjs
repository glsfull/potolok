// Проверка site/production/sql.sh + server/sql-remote.sh: SQL из репозитория — в базу боевого сайта.
// Запуск: node --test site/production/tests/sql.test.mjs
//
// «Сервер» — временный каталог: SSH_CMD заменён на «env HOME=… bash -c». mysql и mysqldump — подделки
// на node: пишут argv, stdin и совпадение MYSQL_PWD в журнал; mysql отвечает списком таблиц на запрос
// к information_schema и «падает» на SQL со строкой FAIL. PHP настоящий: читает доступ из config.php.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SQL_SH = join(ROOT, 'site/production/sql.sh');
const REMOTE = join(ROOT, 'site/production/server/sql-remote.sh');
const PHP = spawnSync('php', ['-v']).status === 0 ? 'php' : null;
const skip = PHP ? false : 'нет PHP';
const DB_PASSWORD = 'db-Secret-42';

const config = (host, storage) => `<?php
define('HTTP_SERVER', 'https://${host}/');${storage ? `
define('DIR_STORAGE', '${storage}/');
define('DIR_CACHE', DIR_STORAGE . 'cache/');` : ''}
define('DB_HOSTNAME', 'localhost');
define('DB_USERNAME', 'dmzacksc_db');
define('DB_PASSWORD', '${DB_PASSWORD}');
define('DB_DATABASE', 'dmzacksc_db');
define('DB_PREFIX', 'potolki_');
`;
const FAKE = (name) => `#!/usr/bin/env node
const fs = require('fs');
const input = ${name === 'mysql' ? "process.argv.includes('-e') ? '' : fs.readFileSync(0, 'utf8')" : "''"};
fs.appendFileSync(process.env.NP_TEST_LOG + '/${name}.log', 'ARGS: ' + process.argv.slice(2).join(' ') + '\\n'
  + (process.env.MYSQL_PWD === process.env.NP_TEST_DB_PASSWORD ? '' : 'PWD-MISMATCH\\n') + (input ? 'STDIN:\\n' + input + '\\n' : ''));
${name === 'mysqldump' ? "process.stdout.write('-- dump ' + process.argv.slice(-2).join(' ') + '\\n');" : ''}
if (process.argv.includes('-e')) console.log('potolki_layout_module\\npotolki_setting');
if (input.includes('FAIL')) { console.error('ERROR 1064 (42000): syntax'); process.exit(1); }
`;

// Как на боевом сайте: storage вынесен из веб-каталога (DIR_STORAGE в config.php). outside=false —
// config.php без DIR_STORAGE, как у свежей установки: тогда всё в system/storage.
function makeWorld(host = 'natyazhnyye-potolki.ru', outside = true) {
  const dir = mkdtempSync(join(tmpdir(), 'np-sql-'));
  const home = join(dir, 'home');
  const bin = join(dir, 'bin');
  const log = join(dir, 'log');
  const storage = outside ? join(dir, 'storage') : join(home, 'system/storage');
  for (const d of [join(home, 'system/storage'), join(storage, 'cache/template'), bin, log]) mkdirSync(d, { recursive: true });
  for (const f of ['cache.catalog.language.1796228681', 'cache.store.1796229563', 'template/x.php', 'index.html']) writeFileSync(join(storage, 'cache', f), 'x');
  writeFileSync(join(home, 'config.php'), config(host, outside && storage));
  for (const n of ['mysql', 'mysqldump']) {
    writeFileSync(join(bin, n), FAKE(n));
    chmodSync(join(bin, n), 0o755);
  }
  return { dir, home, log, storage };
}
function run(w, files, overrides = {}) {
  const env = {
    PATH: [join(w.dir, 'bin'), process.env.PATH].join(delimiter),
    NP_TEST_LOG: w.log,
    NP_TEST_DB_PASSWORD: DB_PASSWORD,
    SSH_CMD: `env HOME=${w.home} bash -c`,
    PHP_BIN: PHP,
    ...overrides,
  };
  return spawnSync('bash', [SQL_SH, ...files], { env, cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
}
const log = (w, n) => (existsSync(join(w.log, `${n}.log`)) ? readFileSync(join(w.log, `${n}.log`), 'utf8') : '');

test('sql.sh и sql-remote.sh: синтаксис bash, паролей в файлах нет', () => {
  for (const f of [SQL_SH, REMOTE]) {
    const r = spawnSync('bash', ['-n', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    assert.doesNotMatch(readFileSync(f, 'utf8'), /(PASS(WORD)?|PWD)=(?!["']?\$|…|\s|$)/m);
  }
});

test('без файлов, с чужим расширением или несуществующим файлом — отказ до подключения к серверу', () => {
  const w = makeWorld();
  try {
    for (const files of [[], ['README.md'], ['site/production/sql/nope.sql']]) {
      const r = run(w, files, { SSH_CMD: 'false' });
      assert.notEqual(r.status, 0, files.join(' '));
    }
  } finally { rmSync(w.dir, { recursive: true, force: true }); }
});

test('каркас и np_*: копия таблиц potolki_*, `oc_ → `potolki_, файлы по порядку, пароль не в argv', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const files = ['site/production/sql/naketano-frame.sql', 'site/staging/sql/np-schema.sql', 'site/staging/sql/np-seed.sql'];
  const r = run(w, files);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes(`копия базы: ${w.storage}/backup-db/potolki-before-sql-`), r.stdout);
  assert.match(r.stdout, /potolki-before-sql-\d{8}-\d{6}\.sql\.gz \(2 таблиц\)/);
  assert.match(r.stdout, /SQL: 01-naketano-frame\.sql — применён\nSQL: 02-np-schema\.sql — применён\nSQL: 03-np-seed\.sql — применён\nкэш данных ocStore очищен: 2 файлов/);
  // Копия базы — в DIR_STORAGE вне веб-каталога, с правами только для владельца.
  assert.ok(!existsSync(join(w.home, 'system/storage/backup-db')), 'копия базы не в public_html');
  const backups = readdirSync(join(w.storage, 'backup-db')).filter((f) => f.endsWith('.sql.gz'));
  assert.equal(backups.length, 1);
  assert.equal(statSync(join(w.storage, 'backup-db', backups[0])).mode & 0o777, 0o600);
  assert.equal(statSync(join(w.storage, 'backup-db')).mode & 0o777, 0o700);
  assert.match(gunzipSync(readFileSync(join(w.storage, 'backup-db', backups[0]))).toString(), /-- dump potolki_layout_module potolki_setting/);
  // Кэш данных (языки, настройки) сброшен, кэш шаблонов и index.html на месте.
  assert.deepEqual(readdirSync(join(w.storage, 'cache')).sort(), ['index.html', 'template']);
  assert.ok(existsSync(join(w.storage, 'cache/template/x.php')));

  const mysql = log(w, 'mysql');
  assert.doesNotMatch(mysql + log(w, 'mysqldump'), /PWD-MISMATCH/);
  assert.ok(!(r.stdout + r.stderr + mysql + log(w, 'mysqldump')).includes(DB_PASSWORD), 'пароль не в выводе и не в argv');
  // В строке SQL «\\_» — это «\_» для LIKE: подчёркивание префикса — буква, а не «любой символ».
  assert.match(mysql, /table_name LIKE 'potolki\\\\_%'/, 'подчёркивание в LIKE экранировано');
  assert.match(mysql, /UPDATE `potolki_setting` SET `value` = '\+7 \(996\) 977-18-43'/);
  assert.match(mysql, /DELETE FROM `potolki_layout_module`/);
  assert.match(mysql, /CREATE TABLE IF NOT EXISTS `potolki_np_crm_deal`/);
  assert.match(mysql, /INSERT INTO `potolki_np_crm_pipeline`/);
  assert.doesNotMatch(mysql, /`oc_/, 'штатный префикс заменён везде');
  assert.ok(!existsSync(join(w.storage, '.sql-apply')), 'временные файлы убраны');
});

test('storage закрыт для SSH-пользователя (как на боевом) — копия в system/storage/backup-db с .htaccess, кэш не трогаем', { skip: skip || (process.getuid?.() === 0 && 'root видит всё') }, (t) => {
  const w = makeWorld();
  chmodSync(w.storage, 0o000);
  t.after(() => { chmodSync(w.storage, 0o755); rmSync(w.dir, { recursive: true, force: true }); });
  const r = run(w, ['site/production/sql/naketano-frame.sql']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /копия базы: system\/storage\/backup-db\/potolki-before-sql-\d{8}-\d{6}\.sql\.gz/);
  const dir = join(w.home, 'system/storage/backup-db');
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.match(readFileSync(join(dir, '.htaccess'), 'utf8'), /Deny from all/);
  assert.match(r.stdout, /пользователю SSH недоступен: список языков витрина обновит\nсама в течение часа/);
  chmodSync(w.storage, 0o755);
  assert.ok(existsSync(join(w.storage, 'cache/cache.store.1796229563')));
});

test('BACKUP=0 — без копии; ошибка в файле останавливает следующие', { skip }, (t) => {
  const w = makeWorld('natyazhnyye-potolki.ru', false); // config.php без DIR_STORAGE
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const bad = join(w.dir, 'bad.sql');
  writeFileSync(bad, 'SELECT FAIL;\n');
  const r = run(w, [bad, 'site/staging/sql/np-schema.sql'], { BACKUP: '0' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /SQL: 01-bad\.sql — ошибка, следующие файлы не применены/);
  assert.doesNotMatch(r.stdout, /np-schema/);
  assert.equal(log(w, 'mysqldump'), '');
  assert.ok(!existsSync(join(w.home, 'system/storage/backup-db')));
  assert.ok(existsSync(join(w.storage, 'cache/cache.store.1796229563')), 'после ошибки кэш не трогаем');
});

test('config.php другого сайта — стоп, база не трогается', { skip }, (t) => {
  const w = makeWorld('naketano.ru');
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w, ['site/production/sql/naketano-frame.sql']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /в config\.php нет адресов natyazhnyye-potolki\.ru — это другой сайт/);
  assert.equal(log(w, 'mysql'), '');
});
