// Предпросмотр правок темы potolki без выкладки: открывает боевую главную, подменяет potolki.css
// локальным файлом и секции (по id) — разметкой из локального home.twig ({{ ph }}/{{ info }} — как на сайте).
// NODE_PATH=$(npm root -g) node experiments/preview_home_sections.mjs OUT_PREFIX WIDTH "lighting,demo3d" [URL]
// Печатает размеры фото и соседнего блока: у «пары» (np-split--pair) верх и низ должны совпадать.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const ROOT = new URL('../site/staging/theme/potolki/', import.meta.url);
const [prefix, w = '1920', ids = 'lighting,demo3d', url = 'https://natyazhnyye-potolki.ru/'] = process.argv.slice(2);
const css = readFileSync(new URL('stylesheet/potolki.css', ROOT), 'utf8');
const twig = readFileSync(new URL('template/common/home.twig', ROOT), 'utf8');
const section = (id) => {
  const start = twig.indexOf(`id="${id}"`);
  const from = twig.lastIndexOf('<section', start);
  const to = twig.indexOf('</section>', start) + '</section>'.length;
  return twig.slice(from, to).replace(/\{#[\s\S]*?#\}/g, '');
};
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: 900 }, locale: 'ru-RU' });
await page.route(/potolki\.css/, (r) => r.fulfill({ contentType: 'text/css', body: css }));
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
const list = ids.split(',').filter(Boolean);
await page.evaluate((secs) => {
  const ph = (document.querySelector('img[src*="/image/photo/"]')?.getAttribute('src') || '').replace(/[^/]+$/, '');
  const info = (document.querySelector('a[href*="information_id="]')?.getAttribute('href') || '').replace(/\d+$/, '');
  for (const [id, html] of secs) {
    const el = document.getElementById(id);
    if (el) el.outerHTML = html.replaceAll('{{ ph }}', ph).replaceAll('{{ info }}', info);
  }
  document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
}, list.map((id) => [id, section(id)]));
await page.addStyleTag({ content: '.np-header{position:static!important}' });
await page.waitForLoadState('networkidle');
for (const [n, id] of list.entries()) {
  const el = page.locator(`#${id}`);
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await el.screenshot({ path: `${prefix}-${id}.png` });
  const box = await page.evaluate((sid) => {
    const r = (e) => e && (({ top, bottom, height }) => ({ top: Math.round(top), bottom: Math.round(bottom), height: Math.round(height) }))(e.getBoundingClientRect());
    const pair = document.querySelector(`#${sid} .np-split--pair`);
    if (!pair) return null;
    const img = pair.querySelector('img');
    const other = [...pair.children].find((c) => !c.contains(img));
    return { photo: r(img), block: r(other.matches('table') ? other.querySelector('thead') && other : other) };
  }, id);
  console.log(`${prefix}-${id}.png`, JSON.stringify(box));
}
await browser.close();
