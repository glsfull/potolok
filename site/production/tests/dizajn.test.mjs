// Проверка site/production/dizajn.sh: дизайн-система и макеты этапа 3 — на боевой домен в /dizajn/.
// Запуск: node --test site/production/tests/dizajn.test.mjs
//
// «Сервер» — временный каталог: SSH_CMD заменён на «env HOME=… bash -c», curl — подделка (сеть не нужна).
// Главное:
// - выкладка самодостаточна — каждая локальная ссылка страниц, стилей и модулей ведёт на файл внутри /dizajn/;
// - страницы не индексируются;
// - генераторы и тесты не выкладываются.
// Проверка в браузере (все страницы на 1440 и 360, ответы ≥ 400) — experiments/crawl_dizajn.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brokenLinks } from '../../../experiments/check_dizajn_links.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = join(ROOT, 'site/production/dizajn.sh');
const DESIGN = join(ROOT, 'site/design');

function makeWorld(host = 'natyazhnyye-potolki.ru') {
  const dir = mkdtempSync(join(tmpdir(), 'np-dizajn-'));
  const home = join(dir, 'home');
  const bin = join(dir, 'bin');
  for (const d of [join(home, 'system/storage'), bin]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, 'config.php'), `<?php\ndefine('HTTP_SERVER', 'https://${host}/');\n`);
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nprintf 200\n');
  chmodSync(join(bin, 'curl'), 0o755);
  return { dir, home, bin };
}
const run = (w, env = {}) => spawnSync('bash', [SCRIPT], {
  env: { PATH: [w.bin, process.env.PATH].join(delimiter), SSH_CMD: `env HOME=${w.home} bash -c`, ...env },
  cwd: ROOT, encoding: 'utf8', timeout: 120_000,
});
const htmlFiles = (d) => readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.html') && !f.startsWith('tests'));

test('dizajn.sh: синтаксис bash', () => {
  const r = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('выкладка: /dizajn/ самодостаточна, noindex, без генераторов и тестов; повтор — прошлая версия в system/storage', (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  let r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const pages = htmlFiles(DESIGN).length;
  assert.match(r.stdout, new RegExp(`дизайн-система выложена: https://natyazhnyye-potolki\\.ru/dizajn/ \\(${pages} страниц\\)`));
  assert.match(r.stdout, /https:\/\/natyazhnyye-potolki\.ru\/dizajn\/site\/design\/maketi\/glavnaya\.html: 200/);
  const dest = join(w.home, 'dizajn');

  // Все страницы дизайн-системы и макетов на месте
  assert.deepEqual(htmlFiles(join(dest, 'site/design')).sort(), htmlFiles(DESIGN).sort());
  for (const p of ['index.html', 'brendbuk.html', 'ui-kit.html', 'motion.html', '3d-stil.html', 'maketi/glavnaya.html', 'maketi/404.html', 'maketi/spasibo.html']) {
    assert.ok(existsSync(join(dest, 'site/design', p)), `не выложена ${p}`);
  }
  // Видео-превью motion — байт в байт
  for (const f of readdirSync(join(DESIGN, 'video'))) {
    assert.ok(readFileSync(join(dest, 'site/design/video', f)).equals(readFileSync(join(DESIGN, 'video', f))), `видео ${f}`);
  }

  // Каждая локальная ссылка (href, src, poster, srcset, url(), import map, импорты модулей) — внутри /dizajn/
  const { files, bad } = brokenLinks(dest);
  assert.ok(files > 50, `проверено файлов: ${files}`);
  assert.deepEqual(bad, [], 'битые ссылки в выкладке');

  // Входная страница /dizajn/ ведёт на дизайн-систему; всё закрыто от индексации
  const index = readFileSync(join(dest, 'index.html'), 'utf8');
  assert.match(index, /<meta http-equiv="refresh" content="0; url=site\/design\/">/);
  // Страница авторов фото темы (credits.html) — «noindex, follow», как на витрине; остальные — «noindex, nofollow».
  for (const f of htmlFiles(dest)) {
    assert.ok(/<meta name="robots" content="noindex, (no)?follow">/.test(readFileSync(join(dest, f), 'utf8')), `${f}: нет noindex`);
  }
  const ht = readFileSync(join(dest, '.htaccess'), 'utf8');
  assert.match(ht, /^DirectoryIndex index\.html$/m);
  assert.match(ht, /^Options -Indexes$/m);
  assert.match(ht, /^AddType text\/javascript \.mjs$/m, 'модули 3D-сцены — с JS-типом');
  assert.match(ht, /^AddType video\/webm \.webm$/m, 'видео motion открывается, а не скачивается');
  assert.match(ht, /Header set X-Robots-Tag "noindex, nofollow"/);

  // Версии статики «?v=ХЕШ» (как у /prototip/): одна версия на всю выкладку
  const v = readFileSync(join(dest, 'site/design/index.html'), 'utf8').match(/href="assets\/sistema\.css\?v=([0-9a-f]{10})"/)?.[1];
  assert.ok(v, 'sistema.css — с версией');
  assert.match(readFileSync(join(dest, 'site/design/maketi/glavnaya.html'), 'utf8'), new RegExp(`assets/design\\.css\\?v=${v}"`));

  // В выкладке нет генераторов, тестов и того, что не нужно для показа
  assert.ok(!existsSync(join(dest, 'site/design/tests')), 'тесты дизайна не выкладываются');
  assert.ok(!existsSync(join(dest, 'site/prototypes/tests')), 'тесты прототипов не выкладываются');
  for (const f of readdirSync(join(dest, 'site/design'))) assert.doesNotMatch(f, /^build-.*\.mjs$/, `генератор ${f}`);
  assert.ok(!existsSync(join(dest, 'examples/ceiling-3d/scene.test.mjs')), 'тесты сцены не выкладываются');
  assert.ok(!existsSync(join(w.home, 'system/storage/.dizajn-new')));

  r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /прошлая версия: system\/storage\/backup-dizajn\/dizajn\.\d{8}-\d{6}/);
  assert.equal(readdirSync(join(w.home, 'system/storage/backup-dizajn')).length, 1);

  r = run(w, { REMOVE: '1' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /дизайн-система убрана/);
  assert.ok(!existsSync(dest));
});

test('config.php другого сайта или кривые параметры — стоп, файлы не трогаются', (t) => {
  const w = makeWorld('naketano.ru');
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /в config\.php нет адресов natyazhnyye-potolki\.ru — это другой сайт/);
  assert.ok(!existsSync(join(w.home, 'dizajn')));
  for (const env of [{ REMOVE: 'yes' }, { SITE_HOST: 'https://x.ru' }, { WEB_DIR: 'a b' }]) {
    assert.notEqual(run(w, { ...env, SSH_CMD: 'false' }).status, 0, JSON.stringify(env));
  }
});
