// Снимок страницы: node experiments/shot_url.mjs URL OUT.png [width] [height] [full=0|1]
// NODE_PATH=$(npm root -g) — playwright из глобальных пакетов.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, out, w = '1920', h = '1008', full = '0'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, locale: 'ru-RU' });
page.on('pageerror', (e) => console.log('JS', e.message));
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(800);
await page.screenshot({ path: out, fullPage: full === '1' });
await browser.close();
