// Картинки для страницы «Концепт главной» (site/design/koncept.html):
// первый экран главной на 1440 и 360 и «карта страницы» — вся главная 1440, уменьшенная до 480 px по ширине.
//   NODE_PATH=$(npm root -g) node experiments/koncept_shots.mjs http://127.0.0.1:8765/site/design/
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня репозитория.
// PNG Playwright → WebP через canvas Chromium (у ffmpeg из Playwright нет кодеров webp/jpeg).
import { createRequire } from 'node:module';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site/design/koncept');
mkdirSync(OUT, { recursive: true });

const SHOTS = [
  { id: 'glavnaya-1440', viewport: { width: 1440, height: 900 }, dpr: 1 },
  { id: 'glavnaya-360', viewport: { width: 360, height: 780 }, dpr: 2, mobile: true, outWidth: 360 * 2 },
  { id: 'glavnaya-karta', viewport: { width: 1440, height: 900 }, dpr: 1, full: true, outWidth: 480 },
];

const browser = await chromium.launch();
async function toWebp(png, outWidth, quality) {
  const page = await browser.newPage();
  const b64 = await page.evaluate(async ({ src, w, q }) => {
    const img = new Image(); img.src = src; await img.decode();
    const k = w ? w / img.naturalWidth : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return [c.toDataURL('image/webp', q).split(',')[1], c.width, c.height];
  }, { src: `data:image/png;base64,${png.toString('base64')}`, w: outWidth, q: quality });
  await page.close();
  return b64;
}

const manifest = {};
for (const s of SHOTS) {
  const ctx = await browser.newContext({ viewport: s.viewport, deviceScaleFactor: s.dpr, isMobile: !!s.mobile, hasTouch: !!s.mobile, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(BASE + 'maketi/glavnaya.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ fullPage: !!s.full });
  await ctx.close();
  const [b64, w, h] = await toWebp(png, s.outWidth, s.full ? 0.7 : 0.8);
  const file = join(OUT, `${s.id}.webp`);
  writeFileSync(file, Buffer.from(b64, 'base64'));
  manifest[s.id] = { width: w, height: h, kb: Math.round(statSync(file).size / 1024) };
  console.log(s.id, `${w}×${h}`, `${manifest[s.id].kb} KB`, errors.length ? `ОШИБКИ: ${errors.join('; ')}` : 'ok');
}
await browser.close();
