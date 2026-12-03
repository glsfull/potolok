// Лист кадров видео для просмотра глазами: PNG-кадры → одна картинка-сетка.
//   NODE_PATH=$(npm root -g) node experiments/frames_sheet.mjs OUT.png COLS WIDTH кадр1.png кадр2.png …
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [out, cols = '4', width = '1600', ...files] = process.argv.slice(2);
const imgs = files.map((f, i) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${i + 1}</figcaption></figure>`).join('');
const html = `<style>body{margin:0;background:#888;font:12px sans-serif}main{display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;padding:4px}
figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:2px;top:2px;background:#000;color:#fff;padding:0 4px}</style><main>${imgs}</main>`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(width), height: 400 } });
await page.setContent(html);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
