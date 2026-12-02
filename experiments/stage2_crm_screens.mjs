// Скриншоты серых прототипов CRM (этап 2): desktop 1440 и mobile 360×740.
// Запуск: NODE_PATH=$(npm root -g) node experiments/stage2_crm_screens.mjs
// Проверяет и горизонтальное переполнение на 360 px (кроме контейнеров канбана и таблиц с собственной прокруткой).
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CRM = resolve(ROOT, 'site/prototypes/crm');
const OUT = resolve(ROOT, 'docs/screenshots');
mkdirSync(OUT, { recursive: true });

const pages = ['index', 'kanban', 'sdelka', 'kalendar', 'zamershchik'];
const only = process.argv.slice(2);
const browser = await chromium.launch();
let problems = 0;

for (const name of pages.filter((p) => !only.length || only.includes(p))) {
  const url = pathToFileURL(resolve(CRM, `${name}.html`)).href;
  for (const mode of ['desktop', 'mobile']) {
    const ctx = await browser.newContext(mode === 'desktop'
      ? { viewport: { width: 1440, height: 900 } }
      : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const external = [];
    page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) external.push(r.url()); });
    page.on('pageerror', (e) => { problems++; console.log(`  JS error ${name}/${mode}: ${e.message}`); });
    await page.goto(url, { waitUntil: 'load' });
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const maxH = mode === 'desktop' ? 5000 : 7000;
    const width = mode === 'desktop' ? 1440 : 360;
    const file = resolve(OUT, `stage-2-crm-${name}-${mode}.png`);
    await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(height, maxH) } });
    const overflow = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const sw = document.documentElement.scrollWidth;
      const offenders = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.kanban-scroll, .table-wrap, .tabs, .stagebar, .day-strip, [hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.right > vw + 1) offenders.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} right=${Math.round(r.right)}`);
      }
      return { sw, vw, offenders: offenders.slice(0, 8) };
    });
    const bad = mode === 'mobile' && (overflow.sw > 360 || overflow.offenders.length);
    if (bad) problems++;
    if (external.length) { problems++; console.log(`  external requests: ${external.join(', ')}`); }
    console.log(`${bad ? 'FAIL' : 'ok  '} ${name}/${mode}: h=${height} scrollWidth=${overflow.sw}${overflow.offenders.length ? ' offenders: ' + overflow.offenders.join('; ') : ''}`);
    await ctx.close();
  }
}
await browser.close();
process.exitCode = problems ? 1 : 0;
