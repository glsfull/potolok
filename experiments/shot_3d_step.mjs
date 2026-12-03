// Снимок 3D-страницы на шаге N (прокрутка к N-му .step): node experiments/shot_3d_step.mjs URL OUT.png [width] [height] [step=1]
// NODE_PATH=$(npm root -g) — playwright из глобальных пакетов. Печатает ошибки JS и наложения карточки шага на фото.
// OLD_CSS=файл — подменить style.css (так страницу видит браузер с прежним style.css в кэше: замечание 12, 03.12.2026).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, out, w = '1920', h = '1008', step = '1'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, locale: 'ru-RU' });
if (process.env.OLD_CSS) await page.route(/ceiling-3d\/style\.css/, (r) => r.fulfill({ contentType: 'text/css', body: readFileSync(process.env.OLD_CSS, 'utf8') }));
page.on('pageerror', (e) => console.log('JS', e.message));
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
const info = await page.evaluate(async (n) => {
  const steps = [...document.querySelectorAll('article.step')];
  const el = steps[n - 1];
  if (el) el.scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 1200));
  const r = (x) => x && x.getBoundingClientRect();
  const card = el && (el.querySelector('.step__card') || el);
  const stage = document.querySelector('.c3d__stage');
  const a = r(card); const b = r(stage);
  const overlap = a && b ? Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) : null;
  const css = [...document.styleSheets].map((s) => s.href).filter(Boolean);
  return { steps: steps.length, card: a && [a.left, a.top, a.width, a.height].map(Math.round), stage: b && [b.left, b.top, b.width, b.height].map(Math.round), overlap, css };
}, +step);
console.log(JSON.stringify(info));
await page.waitForTimeout(600);
await page.screenshot({ path: out });
await browser.close();
