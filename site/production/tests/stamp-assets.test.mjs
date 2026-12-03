// Версии статики «?v=ХЕШ» при выкладке (site/production/stamp-assets.mjs).
// Регрессия замечания заказчика 03.12.2026 («блоки разъехались», «3D … всё накладывается»): nginx Beget
// отдаёт .css/.js/.mjs с max-age неделю, ссылки без версии после выкладки вели на старые файлы из кэша.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampText, stampDir, assetVersion } from '../stamp-assets.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = join(ROOT, 'site/production/stamp-assets.mjs');

function tree(files) {
  const dir = mkdtempSync(join(tmpdir(), 'np-stamp-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
}

test('разметка: локальные CSS/JS/иконки — с версией; внешние, Twig, якоря и уже версионные — как были', () => {
  const src = [
    '<link href="catalog/view/theme/potolki/stylesheet/potolki.css" rel="stylesheet">',
    '<script type="module" src="catalog/view/theme/potolki/javascript/potolki.js"></script>',
    '<link rel="icon" href="/catalog/view/theme/potolki/image/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="catalog/view/theme/potolki/image/apple-touch-icon.png">',
    '<link rel="stylesheet" href="style.css">',
    '<link href="https://example.org/a.css" rel="stylesheet">',
    '<script src="//cdn.example.org/a.js"></script>',
    '<link href="{{ style.href }}" rel="stylesheet">',
    '<link href="{{ base }}a.css" rel="stylesheet">',
    '<a href="kontakty.html">Контакты</a>',
    '<img src="photo/room.webp" alt="">',
    '<link href="a.css?v=old" rel="stylesheet">',
    '<link rel="preload" href="fonts/manrope.woff2" as="font">',
  ].join('\n');
  const { text, count } = stampText(src, 'markup', 'abc1234567');
  assert.equal(count, 5);
  const lines = text.split('\n');
  assert.equal(lines[0], '<link href="catalog/view/theme/potolki/stylesheet/potolki.css?v=abc1234567" rel="stylesheet">');
  assert.equal(lines[1], '<script type="module" src="catalog/view/theme/potolki/javascript/potolki.js?v=abc1234567"></script>');
  assert.match(lines[2], /favicon\.svg\?v=abc1234567"/);
  assert.match(lines[3], /apple-touch-icon\.png\?v=abc1234567"/);
  assert.equal(lines[4], '<link rel="stylesheet" href="style.css?v=abc1234567">');
  assert.deepEqual(lines.slice(5), src.split('\n').slice(5), 'остальное не трогается');
});

test('модули: относительные импорты, import() и new URL — с версией; голые спецификаторы (importmap) — нет', () => {
  const src = [
    "import { a } from './scene.mjs';",
    "import { DEFAULT_PRICING } from '../calculator/calculator.mjs';",
    "import * as THREE from 'three';",
    "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';",
    "const m = await import('./room3d.mjs');",
    "fetch(new URL('./scene-config.json', import.meta.url));",
    "const s = './photos/room.webp';",
    "import x from './done.mjs?v=1';",
  ].join('\n');
  const { text, count } = stampText(src, 'module', 'v1');
  assert.equal(count, 4);
  assert.equal(text, [
    "import { a } from './scene.mjs?v=v1';",
    "import { DEFAULT_PRICING } from '../calculator/calculator.mjs?v=v1';",
    "import * as THREE from 'three';",
    "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';",
    "const m = await import('./room3d.mjs?v=v1');",
    "fetch(new URL('./scene-config.json?v=v1', import.meta.url));",
    "const s = './photos/room.webp';",
    "import x from './done.mjs?v=1';",
  ].join('\n'));
});

test('каталог: одна версия на все файлы, vendor/ и тесты не трогаются, повторный запуск ничего не меняет', (t) => {
  const dir = tree({
    'index.html': '<link rel="stylesheet" href="style.css"><script type="module" src="app.mjs"></script>',
    'style.css': 'body{}',
    'app.mjs': "import './scene.mjs';",
    'scene.mjs': 'export {};',
    'scene.test.mjs': "import './scene.mjs';",
    'vendor/three/build/three.module.js': "import './three.core.js';",
    'tests/a.html': '<script src="x.js"></script>',
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const before = assetVersion(dir);
  const { version, changed } = stampDir(dir);
  assert.equal(version, before);
  assert.match(version, /^[0-9a-f]{10}$/);
  assert.deepEqual(changed.map((c) => c.file).sort(), ['app.mjs', 'index.html']);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'),
    `<link rel="stylesheet" href="style.css?v=${version}"><script type="module" src="app.mjs?v=${version}"></script>`);
  assert.equal(readFileSync(join(dir, 'app.mjs'), 'utf8'), `import './scene.mjs?v=${version}';`);
  assert.equal(readFileSync(join(dir, 'vendor/three/build/three.module.js'), 'utf8'), "import './three.core.js';");
  assert.equal(readFileSync(join(dir, 'scene.test.mjs'), 'utf8'), "import './scene.mjs';");
  assert.equal(readFileSync(join(dir, 'tests/a.html'), 'utf8'), '<script src="x.js"></script>');
  const again = stampDir(dir);
  assert.deepEqual(again.changed, [], 'повторный запуск ничего не меняет');
});

test('версия меняется при изменении любого файла (и стиля, и картинки), иначе — та же', (t) => {
  const files = { 'index.html': '<link href="a.css" rel="stylesheet">', 'a.css': 'a{}', 'img/x.svg': '<svg/>' };
  const a = tree(files);
  const b = tree(files);
  const c = tree({ ...files, 'a.css': 'a{color:red}' });
  const d = tree({ ...files, 'img/x.svg': '<svg></svg>' });
  t.after(() => { for (const x of [a, b, c, d]) rmSync(x, { recursive: true, force: true }); });
  assert.equal(assetVersion(a), assetVersion(b));
  assert.notEqual(assetVersion(a), assetVersion(c));
  assert.notEqual(assetVersion(a), assetVersion(d));
});

test('тема potolki и 3D-страница: все ссылки на свои стили и скрипты получают версию', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'np-stamp-real-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(ROOT, 'site/staging/theme/potolki'), join(dir, 'potolki'), { recursive: true });
  for (const f of ['index.html', 'app.mjs', 'scene.mjs', 'room3d.mjs']) {
    cpSync(join(ROOT, 'examples/ceiling-3d', f), join(dir, '3d', f));
  }
  for (const d of ['potolki', '3d']) {
    const r = spawnSync(process.execPath, [SCRIPT, join(dir, d)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^версия статики [0-9a-f]{10}: \d+ ссылок/);
  }
  const header = readFileSync(join(dir, 'potolki/template/common/header.twig'), 'utf8');
  for (const p of ['stylesheet/potolki.css', 'javascript/potolki.js', 'image/favicon.svg', 'image/favicon-120.png', 'image/apple-touch-icon.png']) {
    assert.match(header, new RegExp(`"catalog/view/theme/potolki/${p.replace(/\./g, '\\.')}\\?v=[0-9a-f]{10}"`), p);
  }
  assert.doesNotMatch(header, /(href|src)="[^"{]*\.(css|m?js)"/, 'в шапке не осталось ссылок на CSS/JS без версии');
  const html = readFileSync(join(dir, '3d/index.html'), 'utf8');
  assert.match(html, /href="style\.css\?v=[0-9a-f]{10}"/);
  assert.match(html, /src="app\.mjs\?v=[0-9a-f]{10}"/);
  for (const f of ['app.mjs', 'room3d.mjs']) {
    assert.doesNotMatch(readFileSync(join(dir, '3d', f), 'utf8'), /(['"])\.{1,2}\/[^'"?]+\.m?js\1/, `${f}: относительные импорты — с версией`);
  }
});

test('без каталога — подсказка и код 2', () => {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});
