#!/usr/bin/env node
// Версии статики при выкладке: «?v=ХЕШ» в ссылках на CSS, JS, модули и иконки.
//
//   node site/production/stamp-assets.mjs КАТАЛОГ            # переписать файлы в КАТАЛОГЕ (копии для выкладки)
//   node site/production/stamp-assets.mjs КАТАЛОГ --dry-run  # только показать версию и число замен
//
// Зачем (замечание заказчика 03.12.2026: «блоки разъехались», «3D … всё накладывается»): nginx Beget отдаёт
// .css/.js/.mjs сам, мимо .htaccess, с «Cache-Control: max-age=604800» — неделю браузер не спрашивает
// сервер. Ссылки без версии после выкладки ведут на старые файлы из кэша: новая разметка главной
// со старым potolki.css даёт пустую первую колонку сетки (форма уезжает под текст), 3D-страница —
// новый app.mjs со старым style.css (подписи точек без стилей). С «?v=ХЕШ» адрес меняется при каждом
// изменении файлов, и браузер берёт свежую версию; пока файлы те же — кэш работает как раньше.
//
// Версия — первые 10 знаков SHA-256 по всем файлам каталога (пути и содержимое): изменился любой
// файл — новая версия у всех ссылок. Так модуль, который сам не менялся, не держит в кэше старый
// импорт (import './scene.mjs?v=старая'). Переписываются:
//   *.html, *.twig — значения href="…" и src="…" с локальным путём к .css/.js/.mjs/.json/.svg/.png/.ico;
//   *.js, *.mjs     — относительные пути './…' и '../…' к .js/.mjs/.json/.css в кавычках (import,
//                     import(), new URL(…)).
// Не трогает: внешние адреса (https://, //), ссылки с ? или # и выражения Twig {{ … }}, «голые»
// спецификаторы импорта ('three' — их разрешает importmap), каталоги vendor/ (Three.js не меняется)
// и tests/. Повторный запуск ничего не меняет: ссылки с «?» пропускаются.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['vendor', 'tests', 'node_modules', '.git']);
const ATTR = /\b(href|src)="(?![a-z][a-z0-9+.-]*:|\/\/)([^"?#{}\s]+\.(?:css|m?js|json|svg|png|ico))"/gi;
const SPEC = /(['"])(\.{1,2}\/[^'"?#{}\s]+\.(?:m?js|json|css))\1/g;

/** Все файлы каталога (рекурсивно), отсортированные по пути. */
export function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(p);
    }
  };
  walk(dir);
  return out;
}

/** Версия каталога: SHA-256 по относительным путям и содержимому всех файлов, 10 знаков. */
export function assetVersion(dir) {
  const h = createHash('sha256');
  for (const f of listFiles(dir)) {
    h.update(relative(dir, f).split(sep).join('/'));
    h.update('\0');
    h.update(readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex').slice(0, 10);
}

/** Переписать ссылки в тексте файла; kind — 'markup' (html, twig) или 'module' (js, mjs). */
export function stampText(text, kind, version) {
  let n = 0;
  const v = encodeURIComponent(version);
  const out = kind === 'markup'
    ? text.replace(ATTR, (_, attr, url) => { n++; return `${attr}="${url}?v=${v}"`; })
    : text.replace(SPEC, (_, q, url) => { n++; return `${q}${url}?v=${v}${q}`; });
  return { text: out, count: n };
}

function kindOf(file) {
  if (/\.(html|twig)$/i.test(file)) return 'markup';
  if (/\.m?js$/i.test(file)) return 'module';
  return null;
}

/** Проставить версию во всех файлах каталога, кроме vendor/ и tests/. */
export function stampDir(dir, { version = assetVersion(dir), dryRun = false } = {}) {
  const changed = [];
  for (const f of listFiles(dir)) {
    const rel = relative(dir, f).split(sep);
    if (rel.slice(0, -1).some((d) => SKIP_DIRS.has(d))) continue;
    if (/\.test\.m?js$/i.test(f)) continue;
    const kind = kindOf(f);
    if (!kind) continue;
    const src = readFileSync(f, 'utf8');
    const { text, count } = stampText(src, kind, version);
    if (count && text !== src) {
      if (!dryRun) writeFileSync(f, text);
      changed.push({ file: rel.join('/'), count });
    }
  }
  return { version, changed };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) {
    console.error('usage: node site/production/stamp-assets.mjs DIR [--dry-run]');
    process.exit(2);
  }
  const { version, changed } = stampDir(dir, { dryRun: args.includes('--dry-run') });
  const total = changed.reduce((s, c) => s + c.count, 0);
  console.log(`версия статики ${version}: ${total} ссылок в ${changed.length} файлах (${dir})`);
}
