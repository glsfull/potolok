// Проверка site/production/prototypes.sh: серые прототипы этапа 2 — на боевой домен в /prototip/.
// Запуск: node --test site/production/tests/prototypes.test.mjs
//
// «Сервер» — временный каталог: SSH_CMD заменён на «env HOME=… bash -c», curl — подделка (сеть не нужна).
// Главное: на открытом домене прототипы не индексируются и не ходят на внешние хосты.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = join(ROOT, 'site/production/prototypes.sh');
const PROTO = join(ROOT, 'site/prototypes');
const SCENE = join(ROOT, 'examples/ceiling-3d');
const SCENE_FILES = ['index.html', 'style.css', 'app.mjs', 'scene.mjs', 'room3d.mjs', 'scene-config.json'];
const VENDOR = join(SCENE, 'vendor/three');
const vendorFiles = () => readdirSync(VENDOR, { recursive: true }).filter((f) => /\.js$/.test(f)).map((f) => join(VENDOR, f));
// Комментарии в JS (лицензии, ссылки на статьи) — не запросы; строки и шаблоны не трогаем.
const stripComments = (src) => src.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/[^\n]*/g, (m, str, pre) => str ?? pre ?? '');

function makeWorld(host = 'natyazhnyye-potolki.ru') {
  const dir = mkdtempSync(join(tmpdir(), 'np-proto-'));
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
  cwd: ROOT, encoding: 'utf8', timeout: 60_000,
});
const htmlFiles = (d) => readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.html') && !f.startsWith('tests'));

test('prototypes.sh: синтаксис bash', () => {
  const r = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('каждая страница прототипа — noindex, без внешних хостов и без отправки форм', () => {
  const files = htmlFiles(PROTO);
  assert.equal(files.length, 17, '1 оглавление + 11 страниц + оглавление CRM + 4 экрана CRM');
  for (const f of files) {
    const html = readFileSync(join(PROTO, f), 'utf8');
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/, `${f}: noindex`);
    assert.doesNotMatch(html, /(src|href|action)="(https?:)?\/\//i, `${f}: внешний адрес`);
    // Формы заявок (action — будущий api/np/lead этапа 4) перехватывает proto.js, служебные — onsubmit.
    for (const [form] of html.matchAll(/<form\b[^>]*>/gi)) {
      assert.match(form, /\bdata-form="|onsubmit="return false"/, `${f}: форма без перехвата отправки — ${form}`);
    }
  }
  const js = readFileSync(join(PROTO, 'assets/proto.js'), 'utf8');
  assert.match(js, /\$\$\('form\[data-form\]'\)\.forEach\(function \(form\) \{[\s\S]*?form\.addEventListener\('submit', function \(e\) \{\s*e\.preventDefault\(\);/,
    'proto.js отменяет отправку каждой формы заявки');
  for (const f of readdirSync(PROTO, { recursive: true }).filter((x) => /\.(js|css)$/.test(x))) {
    // Знак логотипа в proto.css и crm.css — SVG в data: URI; xmlns="http://www.w3.org/2000/svg" — имя
    // пространства имён, а не запрос (как XHTML в Three.js ниже). Других адресов быть не должно.
    const src = readFileSync(join(PROTO, f), 'utf8').replaceAll("xmlns='http://www.w3.org/2000/svg'", '');
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon|https?:\/\//, `${f}: запросы наружу`);
  }
});

test('3D-сцена для /prototip/3d/: noindex, импорты только свои, без внешних хостов', () => {
  const html = readFileSync(join(SCENE, 'index.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  const files = [...SCENE_FILES.map((f) => join(SCENE, f)), join(ROOT, 'examples/calculator/calculator.mjs'), ...vendorFiles()];
  // import map: «three» и «three/addons/» — своя копия Three.js в vendor/three/, не CDN.
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  assert.deepEqual(Object.keys(map).sort(), ['three', 'three/addons/']);
  const resolveDep = (from, dep) => {
    const hit = Object.keys(map).find((k) => dep === k || (k.endsWith('/') && dep.startsWith(k)));
    return hit ? join(SCENE, map[hit] + dep.slice(hit.length)) : resolve(dirname(from), dep);
  };
  assert.ok(existsSync(resolveDep(join(SCENE, 'x'), 'three')), 'three.module.min.js на месте');
  assert.match(readFileSync(join(VENDOR, 'LICENSE'), 'utf8'), /MIT License/, 'лицензия Three.js рядом с кодом');
  for (const f of files) {
    const raw = readFileSync(f, 'utf8');
    // В Three.js единственный адрес вне комментариев — пространство имён XHTML (не запрос).
    const src = f.startsWith(VENDOR) ? stripComments(raw).replaceAll('http://www.w3.org/1999/xhtml', '') : raw;
    assert.doesNotMatch(src, /(src|href|action)="(https?:)?\/\/|https?:\/\/|XMLHttpRequest|sendBeacon/i, `${f}: запросы наружу`);
    // Всё, что импортирует сцена, выкладывается (prototypes.sh копирует ровно эти файлы).
    for (const [, dep] of src.matchAll(/(?:from |import\()\s*['"]((?:\.{1,2}\/|three)[^'"]*)['"]/g)) {
      assert.ok(files.includes(resolveDep(f, dep)), `${f}: импорт ${dep} не выкладывается`);
    }
  }
});

test('выкладка: /prototip/ c index.html, X-Robots-Tag, без тестов; повтор — прошлая версия в system/storage', (t) => {
  const w = makeWorld();
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  let r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /прототипы выложены: https:\/\/natyazhnyye-potolki\.ru\/prototip\/ \(18 страниц\)/);
  assert.match(r.stdout, /https:\/\/natyazhnyye-potolki\.ru\/prototip\/crm\/: 200/);
  const dest = join(w.home, 'prototip');
  assert.deepEqual(htmlFiles(dest).sort(), [...htmlFiles(PROTO), '3d/ceiling-3d/index.html'].sort());
  // Файлы — те же, что в репозитории, но ссылки на статику — с версией «?v=ХЕШ» (stamp-assets.mjs):
  // nginx Beget кэширует .css/.mjs на неделю, без версии браузер брал новый app.mjs со старым style.css.
  const unstamp = (s) => s.replace(/\?v=[0-9a-f]{10}/g, '');
  for (const f of SCENE_FILES) assert.equal(unstamp(readFileSync(join(dest, '3d/ceiling-3d', f), 'utf8')), readFileSync(join(SCENE, f), 'utf8'), f);
  const sceneHtml = readFileSync(join(dest, '3d/ceiling-3d/index.html'), 'utf8');
  const v = sceneHtml.match(/href="style\.css\?v=([0-9a-f]{10})"/)?.[1];
  assert.ok(v, 'style.css 3D-страницы — с версией');
  assert.match(sceneHtml, new RegExp(`src="app\\.mjs\\?v=${v}"`));
  assert.match(sceneHtml, /"three": "\.\/vendor\/three\/build\/three\.module\.min\.js"/, 'import map и vendor/ не трогаются');
  const app = readFileSync(join(dest, '3d/ceiling-3d/app.mjs'), 'utf8');
  assert.match(app, new RegExp(`from '\\./scene\\.mjs\\?v=${v}'`), 'импорты модулей — с той же версией');
  assert.match(app, new RegExp(`import\\('\\./room3d\\.mjs\\?v=${v}'\\)`));
  assert.match(readFileSync(join(dest, 'index.html'), 'utf8'), new RegExp(`href="assets/proto\\.css\\?v=${v}"`), 'одна версия на всю выкладку');
  for (const f of htmlFiles(dest)) {
    assert.match(readFileSync(join(dest, f), 'utf8'), new RegExp(`<link rel="icon" href="/catalog/view/theme/potolki/image/favicon\\.svg\\?v=${v}"`), `фавикон главной: ${f}`);
  }
  for (const f of [...vendorFiles().map((p) => p.slice(SCENE.length + 1)), 'vendor/three/LICENSE']) {
    assert.ok(existsSync(join(dest, '3d/ceiling-3d', f)), `не выложен ${f}`);
  }
  for (const id of ['room', 'canvas', 'baguette', 'floating', 'niche']) {
    assert.ok(existsSync(join(dest, `3d/ceiling-3d/posters/${id}.webp`)), `не выложен постер ${id}`);
  }
  // фото-режим: каждое фото шага и фактуры из scene-config.json — на сервере, байт в байт
  const cfg = JSON.parse(readFileSync(join(SCENE, 'scene-config.json'), 'utf8'));
  const photos = cfg.steps.flatMap((st) => (st.photo ? [st.photo.src, ...Object.values(st.photo.textures || {})] : []));
  assert.ok(photos.length >= 6, 'у шагов есть фото');
  for (const src of new Set(photos)) {
    assert.ok(readFileSync(join(dest, '3d/ceiling-3d', src)).equals(readFileSync(join(SCENE, src))), `не выложено фото ${src}`);
  }
  assert.ok(!existsSync(join(dest, '3d/ceiling-3d/sections.mjs')), 'старый CSS-разрез не выкладывается');
  assert.ok(existsSync(join(dest, '3d/calculator/calculator.mjs')));
  assert.ok(!existsSync(join(dest, '3d/ceiling-3d/scene.test.mjs')), 'тесты сцены не выкладываются');
  assert.ok(!existsSync(join(dest, 'tests')), 'тесты не выкладываются');
  const ht = readFileSync(join(dest, '.htaccess'), 'utf8');
  assert.match(ht, /^DirectoryIndex index\.html$/m);
  assert.match(ht, /^Options -Indexes$/m);
  assert.match(ht, /^AddType text\/javascript \.mjs$/m, 'модули сцены — с JS-типом');
  assert.match(ht, /Header set X-Robots-Tag "noindex, nofollow"/);
  assert.match(ht, /<FilesMatch "\\\.html\$">\s*Header set Cache-Control "no-cache"\s*<\/FilesMatch>/, 'страницы — без кэша на неделю');
  assert.ok(!existsSync(join(w.home, 'system/storage/.prototip-new')));

  r = run(w);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /прошлая версия: system\/storage\/backup-prototip\/prototip\.\d{8}-\d{6}/);
  assert.equal(readdirSync(join(w.home, 'system/storage/backup-prototip')).length, 1);

  r = run(w, { REMOVE: '1' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /прототипы убраны/);
  assert.ok(!existsSync(dest));
});

test('config.php другого сайта или кривые параметры — стоп, файлы не трогаются', (t) => {
  const w = makeWorld('naketano.ru');
  t.after(() => rmSync(w.dir, { recursive: true, force: true }));
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /в config\.php нет адресов natyazhnyye-potolki\.ru — это другой сайт/);
  assert.ok(!existsSync(join(w.home, 'prototip')));
  for (const env of [{ REMOVE: 'yes' }, { SITE_HOST: 'https://x.ru' }, { WEB_DIR: 'a b' }]) {
    assert.notEqual(run(w, { ...env, SSH_CMD: 'false' }).status, 0, JSON.stringify(env));
  }
});
