// Начертания Manrope на отрисованных страницах (ТЗ 2.6.12 принцип 2: «1 гарнитура в 2–3 начертаниях»;
// брендбук: 400, 700, 800). Обходит все макеты и страницы дизайн-системы на 1440 и 360, собирает
// computed font-weight каждого текстового элемента и падает, если встретилось что-то кроме 400/700/800.
//   python3 -m http.server 8765 --bind 127.0.0.1 &      # из корня репозитория
//   NODE_PATH=$(npm root -g) node experiments/check_font_weights.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/';
const ALLOWED = new Set(['400', '700', '800']);
const pages = [
  ...['glavnaya', 'vid-potolka', 'pomeshchenie', 'usluga', 'dlya-biznesa', 'metro', 'kalkulyator', 'portfolio', 'proekt', 'statya', 'kontakty', '404', 'spasibo'].map((p) => `maketi/${p}.html`),
  ...['index', 'brendbuk', 'mudbord', 'koncept', 'ui-kit', 'sostoyaniya', 'motion', '3d-stil'].map((p) => `${p}.html`),
];
const browser = await chromium.launch();
const bad = [];
const seen = new Map();
for (const w of [1440, 360]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const url of pages) {
    await page.goto(BASE + url, { waitUntil: 'load' });
    const found = await page.evaluate(() => {
      const out = {};
      for (const el of document.querySelectorAll('body *')) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const cs = getComputedStyle(el);
        if (!/Manrope/i.test(cs.fontFamily)) continue;
        const k = cs.fontWeight;
        (out[k] ||= []).length < 3 && out[k].push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} «${el.textContent.trim().slice(0, 30)}»`);
      }
      return out;
    });
    for (const [k, ex] of Object.entries(found)) {
      seen.set(k, (seen.get(k) || 0) + 1);
      if (!ALLOWED.has(k)) bad.push(`${url}@${w}: ${k} — ${ex.join('; ')}`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log('Начертания на страницах:', [...seen.keys()].sort().join(', '));
if (bad.length) { console.log('Вне брендбука (400/700/800):\n' + bad.join('\n')); process.exitCode = 1; } else console.log('OK: только 400, 700, 800');
