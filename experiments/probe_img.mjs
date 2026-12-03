// Проверка картинок на странице: node experiments/probe_img.mjs URL SELECTOR [width]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, sel, w = '1440'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: 900 } });
await page.goto(url, { waitUntil: 'networkidle' });
await page.locator(sel).first().scrollIntoViewIfNeeded();
await page.waitForTimeout(1500);
console.log(await page.$$eval(sel, (els) => els.map((e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return { src: e.currentSrc, complete: e.complete, nw: e.naturalWidth, w: r.width, h: r.height, op: cs.opacity, vis: cs.visibility, disp: cs.display }; })));
await page.locator(sel).first().screenshot({ path: '/tmp/shots/probe.png' }).catch((e) => console.log(e.message));
await browser.close();
