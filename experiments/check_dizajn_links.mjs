// Все локальные ссылки внутри выкладки /dizajn/ ведут на файлы этой же выкладки (нет 404 на сервере).
// Запуск: node experiments/check_dizajn_links.mjs КАТАЛОГ_dizajn
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
export function brokenLinks(root) {
  const bad = [];
  const files = readdirSync(root, { recursive: true }).filter((f) => /\.(html|css|mjs|js)$/.test(f) && !f.includes('vendor/'));
  for (const f of files) {
    const src = readFileSync(join(root, f), 'utf8');
    const refs = [];
    if (f.endsWith('.html')) {
      // url() в пользовательском свойстве (style="--img:url(…)") браузер считает от таблицы стилей,
      // где стоит var(--img), — это первая подключённая таблица страницы (assets/*.css).
      const css = src.match(/<link rel="stylesheet" href="([^"?]+)/)?.[1];
      for (const m of src.matchAll(/--[\w-]+:\s*url\((['"]?)([^'")]+)\1\)/g)) refs.push({ ref: m[2], base: css ? dirname(join(dirname(f), css)) : dirname(f) });
      const html = src.replace(/<code>[\s\S]*?<\/code>/g, '').replace(/--[\w-]+:\s*url\([^)]*\)/g, '');
      for (const m of html.matchAll(/\s(?:href|src|poster|data-src)="([^"]+)"/g)) refs.push(m[1]);
      for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) refs.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
      for (const m of html.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) refs.push(m[2]);
      for (const m of src.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)) refs.push(...Object.values(JSON.parse(m[1]).imports).filter((v) => !v.endsWith('/')));
    } else if (f.endsWith('.css')) {
      for (const m of src.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) refs.push(m[2]);
    } else {
      for (const m of src.matchAll(/(?:from |import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) refs.push(m[1]);
    }
    for (const item of refs) {
      const { ref, base } = typeof item === 'string' ? { ref: item, base: dirname(f) } : item;
      if (/^(?:[a-z]+:|#|\/|\$\{|\{)/i.test(ref) || ref.includes('${')) continue; // внешние, якоря, корень боевого сайта, шаблоны
      const path = decodeURIComponent(ref.split(/[?#]/)[0]);
      if (!path) continue;
      let target = resolve(root, base, path);
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
      if (!existsSync(target)) bad.push(`${f}: ${ref}`);
      else if (!resolve(target).startsWith(resolve(root) + '/')) bad.push(`${f}: ${ref} — вне выкладки (${relative(root, target)})`);
    }
  }
  return { files: files.length, bad };
}
if (process.argv[2]) {
  const { files, bad } = brokenLinks(process.argv[2]);
  for (const b of bad) console.log('✗', b);
  console.log(bad.length ? `БИТЫХ ССЫЛОК: ${bad.length}` : `OK: ${files} файлов, битых ссылок нет`);
  process.exit(bad.length ? 1 : 0);
}
