// Проверка переключения темы боевого сайта (site/production/theme.sh + server/theme-remote.sh).
// Запуск: node --test site/production/tests/theme.test.mjs
//
// Задача #9 (02.12.2026): заказчик спрашивает, можно ли не покупать ключ Unishop2. Вариант без
// покупки — тема default с дочерней темой potolki. Тест воспроизводит состояние боевой базы:
// тема default переустановлена при установке Unishop2, поэтому настроек theme_default_* нет совсем
// (с config_theme=default витрина ответила бы «Error: A theme has not been assigned to this store!»).
// Регрессия «ловушки удаления»: модуль «Настройки шаблона» удалён (таблицы uni_setting нет), а
// модификация «Юнишоп2» включена — 500 на всех страницах; скрипт обязан остановиться и подсказать порядок.
// Регрессия сбоя 02.12.2026: модификация «Юнишоп2» добавляет на главную модуль uni_home_banner, шаблон
// которого есть только в теме unishop2, — с темой default главная отдаёт 500. Поэтому potolki — только
// при выключенной модификации, unishop2 — только при включённой (переключает админка, не скрипт).
//
// «Сервер» — временный каталог: SSH_CMD передаёт команды локальному Bash. mysql — подделка на node,
// которая хранит таблицы setting и modification в JSON и понимает ровно те запросы, что шлёт скрипт;
// curl — подделка, отдающая главную с заданной темой. PHP настоящий: он читает доступ к базе из config.php.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const THEME = join(ROOT, 'site/production/theme.sh');
const REMOTE = join(ROOT, 'site/production/server/theme-remote.sh');
const POTOLKI = join(ROOT, 'site/staging/theme/potolki');
const PHP = spawnSync('php', ['-v']).status === 0 ? 'php' : null;
const skip = PHP ? false : 'нет PHP';
const DB_PASSWORD = 'db-Secret-42';
const LICENSE_KEY = 'uni-KEY-encoded-123';

const config = (host = 'natyazhnyye-potolki.ru') => `<?php
define('HTTP_SERVER', 'https://${host}/');
define('HTTPS_SERVER', 'https://${host}/');
define('DB_DRIVER', 'mysqli');
define('DB_HOSTNAME', 'localhost');
define('DB_USERNAME', 'dmzacksc_db');
define('DB_PASSWORD', '${DB_PASSWORD}');
define('DB_DATABASE', 'dmzacksc_db');
define('DB_PORT', '3306');
define('DB_PREFIX', 'potolki_');
`;

// Подделка mysql: состояние — $NP_TEST_DB (JSON), каждый вызов — в $NP_TEST_LOG/mysql.log.
const FAKE_MYSQL = `#!/usr/bin/env node
const fs = require('fs');
const log = process.env.NP_TEST_LOG + '/mysql.log';
const db = JSON.parse(fs.readFileSync(process.env.NP_TEST_DB, 'utf8'));
const input = fs.readFileSync(0, 'utf8');
fs.appendFileSync(log, 'ARGS: ' + process.argv.slice(2).map((a) => '[' + a + ']').join(' ') + '\\n'
  + (process.env.MYSQL_PWD === process.env.NP_TEST_DB_PASSWORD ? '' : 'PWD-MISMATCH\\n') + 'STDIN:\\n' + input);
const P = 'potolki_';
const out = [];
for (const raw of input.split(/;\\s*\\n/)) {
  const q = raw.trim();
  if (!q) continue;
  let m;
  if (q.startsWith('SELECT \`code\`, \`key\`, value FROM \`' + P + 'setting\`')) {
    db.setting.filter((s) => s[1] === 'config_theme' || ['theme_default', 'theme_unishop2'].includes(s[0]))
      .filter((s) => s[1] !== 'theme_unishop2_key')
      .sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1])).forEach((s) => out.push(s.join('\\t')));
  } else if (q.startsWith('SELECT \`code\`, status FROM \`' + P + 'modification\`')) {
    db.modification.forEach((s) => out.push(s.join('\\t')));
  } else if (q.startsWith('SELECT COUNT(*) FROM information_schema.tables')) {
    out.push(db.tables.includes(P + 'uni_setting') ? '1' : '0');
  } else if ((m = q.match(/^UPDATE \`potolki_setting\` SET value='([^']*)' WHERE store_id=0 AND \`code\`='config' AND \`key\`='config_theme'$/))) {
    db.setting.find((s) => s[1] === 'config_theme')[2] = m[1];
  } else if ((m = q.match(/^DELETE FROM \`potolki_setting\` WHERE store_id=0 AND \`code\`='theme_default' AND \`key\`='([a-z_]+)'$/))) {
    db.setting = db.setting.filter((s) => s[1] !== m[1]);
  } else if ((m = q.match(/^INSERT INTO \`potolki_setting\` \\(store_id, \`code\`, \`key\`, value, serialized\\) VALUES \\(0, 'theme_default', '([a-z_]+)', '([a-z0-9]*)', 0\\)$/))) {
    if (db.setting.some((s) => s[1] === m[1])) { console.error('duplicate key ' + m[1]); process.exit(1); }
    db.setting.push(['theme_default', m[1], m[2]]);
  } else {
    console.error('fake mysql: unknown query: ' + q); process.exit(1);
  }
}
fs.writeFileSync(process.env.NP_TEST_DB, JSON.stringify(db));
if (out.length) console.log(out.join('\\n'));
`;
// curl: отдаёт главную с темой из базы ($NP_TEST_DB), NP_TEST_HTTP — код ответа.
const FAKE_CURL = `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.NP_TEST_LOG + '/curl.log', args.join(' ') + '\\n');
const db = JSON.parse(fs.readFileSync(process.env.NP_TEST_DB, 'utf8'));
const get = (k) => (db.setting.find((s) => s[1] === k) || [])[2];
const dir = get('config_theme') === 'default' ? get('theme_default_directory') : get('config_theme');
fs.writeFileSync(args[args.indexOf('-o') + 1], '<link href="catalog/view/theme/' + dir + '/stylesheet/' + dir + '.css">');
process.stdout.write(process.env.NP_TEST_HTTP || '200');
`;

// Боевое состояние на 02.12.2026: тема unishop2, настроек theme_default_* нет, модификации включены.
const prodDb = () => ({
  setting: [
    ['config', 'config_theme', 'unishop2'],
    ['config', 'config_name', 'Натяжные потолки'],
    ['theme_unishop2', 'theme_unishop2_status', '1'],
    ['theme_unishop2', 'theme_unishop2_directory', 'unishop2'],
    ['theme_unishop2', 'theme_unishop2_product_limit', '24'],
    ['theme_unishop2', 'theme_unishop2_key', LICENSE_KEY],
  ],
  modification: [['UniShop2 fix', '1'], ['UniShop2 template', '1']],
  tables: ['potolki_setting', 'potolki_modification', 'potolki_uni_setting'],
});

function makeWorld({ host = 'natyazhnyye-potolki.ru', db = prodDb(), installed = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'np-theme-'));
  const home = join(dir, 'home');
  const bin = join(dir, 'bin');
  const log = join(dir, 'log');
  for (const t of ['default', 'unishop2']) mkdirSync(join(home, `catalog/view/theme/${t}/template/common`), { recursive: true });
  for (const d of [join(home, 'system/storage'), bin, log]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, 'catalog/view/theme/default/template/common/header.twig'), 'default header');
  writeFileSync(join(home, 'catalog/view/theme/unishop2/template/common/header.twig'), 'unishop2 header');
  if (installed) writeFileSync(join(home, 'config.php'), config(host), { mode: 0o640 });
  writeFileSync(join(dir, 'db.json'), JSON.stringify(db));
  writeFileSync(join(bin, 'mysql'), FAKE_MYSQL);
  writeFileSync(join(bin, 'curl'), FAKE_CURL);
  // Beget тратит минуты на разбор присваивания с целым архивом темы в одной строке.
  writeFileSync(join(bin, 'ssh'), `#!/usr/bin/env bash
if [ "$1" = 'bash -s' ]; then
  set -o pipefail
  awk 'length > 4096 { print "Слишком длинная строка в потоке SSH" > "/dev/stderr"; exit 1 } { print }' | bash -c "$1"
else
  exec bash -c "$1"
fi
`, { mode: 0o755 });
  chmodSync(join(bin, 'mysql'), 0o755);
  chmodSync(join(bin, 'curl'), 0o755);
  return { dir, home, bin, log, dbFile: join(dir, 'db.json') };
}

function run(w, overrides = {}) {
  const env = {
    PATH: [w.bin, process.env.PATH].join(delimiter),
    NP_TEST_LOG: w.log,
    NP_TEST_DB: w.dbFile,
    NP_TEST_DB_PASSWORD: DB_PASSWORD,
    SSH_CMD: `env HOME=${w.home} ${w.bin}/ssh`,
    PHP_BIN: PHP,
    ...overrides,
  };
  return spawnSync('bash', [THEME], { env, cwd: w.dir, encoding: 'utf8', timeout: 60_000 });
}

const read = (p) => readFileSync(p, 'utf8');
const db = (w) => JSON.parse(read(w.dbFile));
const setting = (w, k) => (db(w).setting.find((s) => s[1] === k) || [])[2];
const mysqlLog = (w) => (existsSync(join(w.log, 'mysql.log')) ? read(join(w.log, 'mysql.log')) : '');
// То, что заказчик делает в админке: «Модификаторы» → «Юнишоп2» → «Отключить»/«Включить» → «Обновить».
function setMod(w, status) {
  const d = db(w);
  d.modification.find((m) => m[0] === 'UniShop2 template')[1] = status;
  writeFileSync(w.dbFile, JSON.stringify(d));
}
const filesOf = (d) => readdirSync(d, { recursive: true }).filter((f) => !f.endsWith('/')).sort();

test('theme.sh и theme-remote.sh: синтаксис bash, паролей в файлах нет', () => {
  for (const f of [THEME, REMOTE]) {
    const r = spawnSync('bash', ['-n', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    assert.doesNotMatch(read(f), /(PASS(WORD)?|PWD)=(?!["']?\$|…|\s|$)/m, `${f}: значение пароля вписано в файл`);
  }
});

// Критерий 6 ТЗ 2.2.2: без зарубежных CDN. Шаблоны default ocStore грузят Google Fonts (шапка) и AddThis
// (карточка товара и статья блога) — на боевом сайте 02.12.2026 AddThis нашла проверка в браузере.
test('тема potolki: шаблоны не подключают скрипты, стили и шрифты со сторонних хостов (AddThis, Google Fonts)', () => {
  const twigs = filesOf(join(POTOLKI, 'template')).filter((f) => f.endsWith('.twig'));
  assert.ok(twigs.includes('product/product.twig') && twigs.includes('blog/article.twig'), 'AddThis убран из карточки и статьи');
  for (const f of twigs) {
    const html = read(join(POTOLKI, 'template', f)).replace(/{#[\s\S]*?#}/g, '');
    assert.doesNotMatch(html, /<(script|link|img|iframe)\b[^>]*\b(src|href)="(https?:)?\/\//i, f);
    assert.doesNotMatch(html, /addthis|googleapis|gstatic/i, f);
  }
});

test('MODE=status (по умолчанию): показывает тему и модификации, ничего не меняет, ключ лицензии не выводит', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const before = read(w.dbFile);
  const r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /тема витрины \(config_theme\): unishop2/);
  assert.match(r.stdout, /default: status= directory=/);
  assert.match(r.stdout, /модификации Unishop2 \(code status\): UniShop2 fix 1;UniShop2 template 1/);
  assert.match(r.stdout, /таблица potolki_uni_setting: есть/);
  assert.equal(read(w.dbFile), before);
  assert.ok(!existsSync(join(w.home, 'catalog/view/theme/potolki')));
  assert.ok(!existsSync(join(w.log, 'curl.log')), 'в режиме status витрина не проверяется');
  assert.ok(!(r.stdout + r.stderr).includes(LICENSE_KEY), 'ключ Unishop2 не попадает в вывод');
  assert.ok(!(r.stdout + r.stderr + mysqlLog(w)).includes(DB_PASSWORD), 'пароль MySQL не попадает в вывод и argv');
  assert.doesNotMatch(mysqlLog(w), /PWD-MISMATCH/);
  assert.doesNotMatch(mysqlLog(w), /UPDATE|INSERT|DELETE/);
});

test('MODE=potolki на боевом состоянии #9: файлы темы, все настройки default, config_theme=default, витрина проверена', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  setMod(w, '0');
  const r = run(w, { MODE: 'potolki' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /файлы potolki выложены/);
  assert.match(r.stdout, /готово: тема витрины — default, каталог potolki/);
  assert.match(r.stdout, /витрина https:\/\/natyazhnyye-potolki\.ru\/: 200, тема potolki/);

  // Файлы — те же, что в репозитории; временный каталог убран.
  const dest = join(w.home, 'catalog/view/theme/potolki');
  assert.deepEqual(filesOf(dest), filesOf(POTOLKI));
  assert.equal(read(join(dest, 'stylesheet/potolki.css')), read(join(POTOLKI, 'stylesheet/potolki.css')));
  // Ссылки на статику в шаблонах — с версией «?v=ХЕШ» (stamp-assets.mjs): nginx Beget кэширует .css/.js
  // на неделю, и без версии браузер после выкладки показывал новую разметку со старым potolki.css.
  const header = read(join(dest, 'template/common/header.twig'));
  assert.equal(header.replace(/\?v=[0-9a-f]{10}/g, ''), read(join(POTOLKI, 'template/common/header.twig')));
  const v = header.match(/href="catalog\/view\/theme\/potolki\/stylesheet\/potolki\.css\?v=([0-9a-f]{10})"/)?.[1];
  assert.ok(v, 'potolki.css — с версией');
  assert.match(header, new RegExp(`src="catalog/view/theme/potolki/javascript/potolki\\.js\\?v=${v}"`));
  assert.match(header, new RegExp(`href="catalog/view/theme/potolki/image/favicon\\.svg\\?v=${v}"`));
  assert.match(read(join(dest, 'javascript/potolki.js')), new RegExp(`from '\\./calculator\\.js\\?v=${v}'`), 'импорт калькулятора — с той же версией');
  // /favicon.ico в корне — та же иконка, что в <head> (было 404).
  assert.ok(readFileSync(join(w.home, 'favicon.ico')).equals(readFileSync(join(POTOLKI, 'image/favicon.ico'))));
  assert.match(r.stdout, /favicon\.ico в корне сайта обновлён/);
  assert.ok(!readdirSync(join(w.home, 'system/storage')).some((name) => name.startsWith('.theme-deploy.')));

  // Без theme_default_status витрина ocStore останавливается — все 26 настроек должны появиться.
  assert.equal(setting(w, 'config_theme'), 'default');
  assert.equal(setting(w, 'theme_default_status'), '1');
  assert.equal(setting(w, 'theme_default_directory'), 'potolki');
  assert.equal(setting(w, 'theme_default_product_limit'), '15');
  assert.equal(setting(w, 'theme_default_image_thumb_width'), '228');
  assert.equal(setting(w, 'theme_default_image_location_height'), '50');
  assert.equal(db(w).setting.filter((s) => s[0] === 'theme_default').length, 26);
  // Unishop2 не тронут: можно вернуться одной командой.
  assert.equal(setting(w, 'theme_unishop2_status'), '1');
  assert.equal(setting(w, 'theme_unishop2_key'), LICENSE_KEY);
  assert.deepEqual(db(w).modification, [['UniShop2 fix', '1'], ['UniShop2 template', '0']], 'модификации скрипт не трогает');
  assert.ok(existsSync(join(w.home, 'catalog/view/theme/unishop2/template/common/header.twig')));
  assert.doesNotMatch(mysqlLog(w), /uni_setting`|DROP|modification` SET/);

  // Витрина проверяется по https с проверкой сертификата.
  const curl = read(join(w.log, 'curl.log'));
  assert.match(curl, /https:\/\/natyazhnyye-potolki\.ru\//);
  assert.doesNotMatch(curl, /(^|\s)(-k|--insecure)(\s|$)/);
});

test('MODE=potolki повторно: файлы актуальны, копий нет; свои значения настроек default не затираются', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  setMod(w, '0');
  assert.equal(run(w, { MODE: 'potolki' }).status, 0);
  // Заказчик поменял в админке число товаров на странице.
  const d = db(w);
  d.setting.find((s) => s[1] === 'theme_default_product_limit')[2] = '30';
  writeFileSync(w.dbFile, JSON.stringify(d));
  const r = run(w, { MODE: 'potolki' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /файлы potolki уже актуальны/);
  assert.ok(!existsSync(join(w.home, 'system/storage/backup-theme')));
  assert.equal(setting(w, 'theme_default_product_limit'), '30');
  assert.equal(db(w).setting.filter((s) => s[0] === 'theme_default').length, 26);

  // Изменённая на сервере тема уходит в копию, на место встаёт версия из репозитория.
  writeFileSync(join(w.home, 'catalog/view/theme/potolki/stylesheet/potolki.css'), '/* правка на сервере */');
  const r2 = run(w, { MODE: 'potolki' });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  const backups = readdirSync(join(w.home, 'system/storage/backup-theme'));
  assert.equal(backups.length, 1);
  assert.match(backups[0], /^potolki\.\d{8}-\d{6}$/);
  assert.equal(read(join(w.home, 'system/storage/backup-theme', backups[0], 'stylesheet/potolki.css')), '/* правка на сервере */');
  assert.equal(read(join(w.home, 'catalog/view/theme/potolki/stylesheet/potolki.css')), read(join(POTOLKI, 'stylesheet/potolki.css')));
});

test('MODE=potolki: PHP-файлы приёма заявок (site/staging/ocstore) выложены, заменённые — в копии; прежний каталог naketano — в резерве', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  setMod(w, '0');
  // Прежнее рабочее название темы (до решения заказчика 02.12.2026) и старая версия контроллера.
  mkdirSync(join(w.home, 'catalog/view/theme/naketano/template/common'), { recursive: true });
  writeFileSync(join(w.home, 'catalog/view/theme/naketano/template/common/header.twig'), 'old header');
  mkdirSync(join(w.home, 'catalog/controller/api/np'), { recursive: true });
  writeFileSync(join(w.home, 'catalog/controller/api/np/lead.php'), '<?php // old');
  const r = run(w, { MODE: 'potolki' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['catalog/controller/api/np/lead.php', 'system/library/np/leadform.php']) {
    assert.equal(read(join(w.home, f)), read(join(ROOT, 'site/staging/ocstore', f)), f);
    assert.match(r.stdout, new RegExp(`PHP: выложен ${f.replace(/[./]/g, '\\$&')}`));
  }
  const [bk] = readdirSync(join(w.home, 'system/storage/backup-ocstore'));
  assert.equal(read(join(w.home, 'system/storage/backup-ocstore', bk, 'catalog/controller/api/np/lead.php')), '<?php // old');
  assert.ok(!existsSync(join(w.home, 'catalog/view/theme/naketano')), 'каталог naketano убран с витрины');
  const legacy = readdirSync(join(w.home, 'system/storage/backup-theme')).filter((d) => d.startsWith('naketano.legacy.'));
  assert.equal(legacy.length, 1);
  assert.equal(read(join(w.home, 'system/storage/backup-theme', legacy[0], 'template/common/header.twig')), 'old header');
  assert.ok(!existsSync(join(w.home, 'system/storage/.ocstore-new')));

  // Повторно: файлы совпадают — ничего не копируется.
  const r2 = run(w, { MODE: 'potolki' });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.doesNotMatch(r2.stdout, /PHP: выложен/);
  assert.equal(readdirSync(join(w.home, 'system/storage/backup-ocstore')).length, 1);
});

test('MODE=unishop2: возврат после potolki — config_theme=unishop2, файлы и настройки default остаются', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  setMod(w, '0');
  assert.equal(run(w, { MODE: 'potolki' }).status, 0);
  setMod(w, '1');
  const r = run(w, { MODE: 'unishop2' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /готово: тема витрины — unishop2/);
  assert.match(r.stdout, /витрина https:\/\/natyazhnyye-potolki\.ru\/: 200, тема unishop2/);
  assert.equal(setting(w, 'config_theme'), 'unishop2');
  assert.equal(setting(w, 'theme_default_directory'), 'potolki');
  assert.ok(existsSync(join(w.home, 'catalog/view/theme/potolki/template/common/header.twig')));
});

test('регрессия #9 (ловушка удаления): модуль «Настройки шаблона» удалён при включённой модификации — стоп с подсказкой', { skip }, (t) => {
  const broken = prodDb();
  broken.tables = broken.tables.filter((x) => x !== 'potolki_uni_setting');
  const w = makeWorld({ db: broken });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  for (const mode of ['status', 'potolki', 'unishop2']) {
    const r = run(w, { MODE: mode });
    assert.notEqual(r.status, 0, mode);
    assert.match(r.stderr, /модификация «Юнишоп2» включена, а таблицы potolki_uni_setting нет — витрина отдаёт 500/);
    assert.match(r.stderr, /shablon-bez-pokupki\.md/);
  }
  assert.equal(setting(w, 'config_theme'), 'unishop2');
  assert.ok(!existsSync(join(w.home, 'catalog/view/theme/potolki')));
  // Модификации выключены (Unishop2 удалён по порядку) — таблица не нужна, переключение проходит.
  const d = db(w);
  d.modification = d.modification.map(([c]) => [c, '0']);
  writeFileSync(w.dbFile, JSON.stringify(d));
  const r = run(w, { MODE: 'potolki' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(setting(w, 'config_theme'), 'default');
});

test('витрина без стилей выбранной темы или не 200 — ошибка, подсказка про «Обновить» и откат', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  setMod(w, '0');
  const r = run(w, { MODE: 'potolki', NP_TEST_HTTP: '500' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /код 500/);
  assert.match(r.stderr, /нажмите «Обновить» в «Модификаторах»/);
  assert.match(r.stderr, /Откат: см\. docs\/stage-2\/shablon-bez-pokupki\.md/);
  // CHECK=0 — витрина сознательно не проверяется.
  setMod(w, '1');
  const r2 = run(w, { MODE: 'unishop2', CHECK: '0', NP_TEST_HTTP: '500' });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(read(join(w.log, 'curl.log')).trim().split('\n').length, 1);
});

test('регрессия сбоя 02.12.2026: potolki при включённой модификации «Юнишоп2», unishop2 при выключенной — стоп до изменений', { skip }, (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const before = read(w.dbFile);
  let r = run(w, { MODE: 'potolki' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /модификация «Юнишоп2» включена — с темой default главная отдаёт 500 \(модуль uni_home_banner без шаблона\)/);
  assert.match(r.stderr, /Модификаторы → «Юнишоп2» → «Отключить», затем «Обновить»/);
  assert.equal(read(w.dbFile), before);
  assert.ok(!existsSync(join(w.home, 'catalog/view/theme/potolki')));
  assert.ok(!existsSync(join(w.log, 'curl.log')));
  assert.doesNotMatch(mysqlLog(w), /UPDATE|INSERT|DELETE/);

  // После отключения — переход; вернуться на Unishop2, не включив модификацию, нельзя.
  setMod(w, '0');
  assert.equal(run(w, { MODE: 'potolki' }).status, 0);
  r = run(w, { MODE: 'unishop2' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /модификация «Юнишоп2» выключена или удалена — тема Unishop2 без неё не работает/);
  assert.match(r.stderr, /«Включить», затем «Обновить»/);
  assert.equal(setting(w, 'config_theme'), 'default');
  // Модификация удалена совсем — тоже стоп.
  const d = db(w);
  d.modification = d.modification.filter((m) => m[0] !== 'UniShop2 template');
  writeFileSync(w.dbFile, JSON.stringify(d));
  r = run(w, { MODE: 'unishop2' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /выключена или удалена/);
  assert.equal(setting(w, 'config_theme'), 'default');
});

test('нет Unishop2 или он выключен — на unishop2 не переключаемся', { skip }, (t) => {
  const off = prodDb();
  off.setting.find((s) => s[1] === 'theme_unishop2_status')[2] = '0';
  off.setting.find((s) => s[1] === 'config_theme')[2] = 'default';
  const w = makeWorld({ db: off });
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  let r = run(w, { MODE: 'unishop2' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /тема unishop2 выключена/);
  rmSync(join(w.home, 'catalog/view/theme/unishop2'), { recursive: true });
  r = run(w, { MODE: 'unishop2' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Unishop2 не установлен/);
  assert.equal(setting(w, 'config_theme'), 'default');
});

test('ocStore не установлен, другой домен, неверные MODE/SITE_HOST/PHP_BIN — ничего не меняется', { skip }, (t) => {
  const empty = makeWorld({ installed: false });
  const other = makeWorld({ host: 'naketano.ru' });
  t.after(() => { rmSync(empty.dir, { recursive: true, force: true }); rmSync(other.dir, { recursive: true, force: true }); });
  let r = run(empty, { MODE: 'potolki' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /ocStore не установлен/);
  r = run(other, { MODE: 'potolki' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /это другой сайт/);
  const before = read(other.dbFile);
  for (const [k, v, msg] of [['MODE', 'remove', /MODE/], ['SITE_HOST', 'https://x.ru/', /SITE_HOST/], ['PHP_BIN', 'php; rm -rf ~', /PHP_BIN/], ['CHECK', 'yes', /CHECK/]]) {
    r = run(other, { MODE: 'potolki', [k]: v });
    assert.notEqual(r.status, 0, k);
    assert.match(r.stderr, msg);
  }
  assert.equal(read(other.dbFile), before);
  assert.ok(!existsSync(join(other.home, 'catalog/view/theme/potolki')));
});
