// Снимок любой страницы целиком (fullPage) для проверки глазами; печатает ошибки страницы и ответы ≥ 400.
//   NODE_PATH=$(npm root -g) node experiments/page_shot.mjs URL OUT.png [ширина] [высота]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, out, w = '1440', h = '900'] = process.argv.slice(2);
const mobile = +w < 768;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.goto(url, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
const sw = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out, sw > 0 ? `ГОРИЗОНТАЛЬНЫЙ СКРОЛЛ ${sw}px` : 'ширина ok', errors.length ? 'ОШИБКИ: ' + errors.join('; ') : 'без ошибок');
