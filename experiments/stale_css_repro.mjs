// Воспроизведение «блоки разъехались» (задача #9, 03.12.2026): живая страница с подменённым potolki.css —
// так её видит браузер, который держит в кэше прежнюю версию стилей (Beget отдаёт CSS с max-age=604800,
// а адрес файла не менялся). NODE_PATH=$(npm root -g) node experiments/stale_css_repro.mjs URL OLD.css OUT.png [width] [height]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, css, out, w = '1920', h = '1000'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, locale: 'ru-RU' });
await page.route(/potolki\.css/, (r) => r.fulfill({ contentType: 'text/css', body: readFileSync(css, 'utf8') }));
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(500);
await page.screenshot({ path: out });
await browser.close();
