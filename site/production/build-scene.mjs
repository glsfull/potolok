#!/usr/bin/env node
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, pageHref } from './pages/pages.mjs';
import { stampDir } from './stamp-assets.mjs';

const examples = fileURLToPath(new URL('../../examples/', import.meta.url));
const source = join(examples, 'ceiling-3d');
const destination = process.argv[2];
if (!destination) throw new Error('Укажите каталог выкладки 3D-сцены.');
const assets = join(destination, 'scene');

mkdirSync(join(destination, 'calculator'), { recursive: true });
mkdirSync(assets, { recursive: true });
for (const name of ['app.mjs', 'scene.mjs', 'room3d.mjs', 'room-worker.mjs', 'style.css']) {
  copyFileSync(join(source, name), join(assets, name));
}
for (const name of ['photos', 'posters', 'vendor']) {
  cpSync(join(source, name), join(assets, name), { recursive: true });
}
copyFileSync(join(examples, 'calculator/calculator.mjs'), join(destination, 'calculator/calculator.mjs'));

// Пока ЧПУ не включены, используем рабочие страницы «Информации».
const landing = {
  'ustanovka-svetilnikov': 'osveshchenie',
  'skrytyy-karniz': 'dopolnitelnye-raboty',
  ustanovka: 'zamer',
  'pvh-ili-tkanevye': 'vidy',
  demontazh: 'dopolnitelnye-raboty',
};
const config = JSON.parse(readFileSync(join(source, 'scene-config.json'), 'utf8'));
for (const hotspot of config.hotspots) {
  const slug = hotspot.url.split('/').filter(Boolean).at(-1);
  const page = PAGES.find((p) => p.slug === (landing[slug] ?? slug));
  if (!page) throw new Error(`У точки ${hotspot.code} нет страницы на сайте: ${hotspot.url}`);
  hotspot.storefrontUrl = `../${pageHref(page.id)}`;
}
writeFileSync(join(assets, 'scene-config.json'), JSON.stringify(config, null, 2));

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const fallback = config.steps.map((step) => {
  const links = config.hotspots.filter((item) => item.steps.includes(step.id)).map((item) =>
    `<li><a href="${escape(item.storefrontUrl)}">${escape(item.title)}</a> — ${escape(item.text)}</li>`);
  return `<section><h2>${escape(step.title)}</h2><p>${escape(step.text)}</p><ul>${links.join('')}</ul></section>`;
}).join('\n');

const staging = process.argv.includes('--staging');
const home = staging ? '../' : 'https://natyazhnyye-potolki.ru/';
const canonical = staging ? './' : home + 'potolok-v-razreze/';
const breadcrumbs = {
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Главная', item: home },
    { '@type': 'ListItem', position: 2, name: 'Потолок в разрезе', item: canonical },
  ],
};
const html = readFileSync(join(source, 'index.html'), 'utf8')
  .replace('<body>', '<body data-storefront>')
  .replace('<head>', `<head>
  <script>if (new URLSearchParams(location.search).get('embedded') === '1') document.documentElement.classList.add('is-embedded');</script>
  <style>.is-embedded .hero { display: none; }</style>
  <style>
    .is-embedded body { margin: 0; }
    .is-embedded .c3d__stage { position: sticky; top: 0; height: 100vh; overflow: hidden; background: linear-gradient(#2a2f38, #151920 70%); }
    .is-embedded .c3d__textures:not(.is-visible) { opacity: 0; }
  </style>`)
  .replace('<meta name="robots" content="noindex, nofollow">', `<link rel="canonical" href="${canonical}">
  <script type="application/ld+json">${JSON.stringify(breadcrumbs)}</script>`)
  .replace('<header class="hero">', `<header class="hero">
    <nav aria-label="Хлебные крошки"><a href="../">Главная</a> / <span aria-current="page">Потолок в разрезе</span></nav>`)
  .replace(/ — прототип np_ceiling3d(?=<\/title>)/, '')
  .replace('Прототип сцены «Потолок в разрезе» (ТЗ 2.6.11):', 'Интерактивная сцена «Потолок в разрезе»:')
  .replace('href="style.css"', 'href="scene/style.css"')
  .replace('src="app.mjs"', 'src="scene/app.mjs"')
  .replaceAll('"./vendor/', '"./scene/vendor/')
  .replaceAll('"/catalog/view/', '"../catalog/view/')
  .replace('<footer class="after">', `<noscript>${fallback}</noscript>\n  <footer class="after">`)
  .replace(/    <p>Прототип сценария[\s\S]*?<\/p>/, [
    '    <p><a href="../">На главную</a> · Режимы: <a href="?">фото</a>',
    '      · <a href="?mode=3d">3D-схема</a> · <a href="?mode=2d">2D-вариант</a>.</p>',
  ].join('\n'));
writeFileSync(join(destination, 'index.html'), html);
writeFileSync(join(destination, '.htaccess'), `DirectoryIndex index.html
Options -Indexes
AddType text/javascript .mjs
<IfModule mod_headers.c>
<FilesMatch "\\.html$">
Header set Cache-Control "no-cache"
</FilesMatch>
</IfModule>
`);
stampDir(destination);

// Module workers do not inherit import maps. Use the same unversioned vendor URLs as the page.
const room = join(assets, 'room3d.mjs');
writeFileSync(room, readFileSync(room, 'utf8')
  .replace("from 'three'", "from './vendor/three/build/three.module.min.js'")
  .replaceAll("from 'three/addons/", "from './vendor/three/examples/jsm/"));
for (const name of ['environments/RoomEnvironment', 'geometries/RoundedBoxGeometry', 'objects/Reflector']) {
  const addon = join(assets, 'vendor/three/examples/jsm', name + '.js');
  writeFileSync(addon, readFileSync(addon, 'utf8').replace("from 'three'", "from '../../../build/three.module.min.js'"));
}
