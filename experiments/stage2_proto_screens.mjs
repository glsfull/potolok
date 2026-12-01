// Скриншоты серых прототипов 11 шаблонов сайта (этап 2, F2): desktop 1440 и mobile 360×740.
// Запуск: NODE_PATH=$(npm root -g) node experiments/stage2_proto_screens.mjs [glavnaya metro …]
// Полная страница, но не длиннее 7000 px. Проверяет: нет горизонтального переполнения на 360 px,
// нет сетевых запросов наружу, нет ошибок JS. Код возврата 1, если есть проблемы.
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { mkdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROTO = resolve(ROOT, 'site/prototypes');
const OUT = resolve(ROOT, 'docs/screenshots');
mkdirSync(OUT, { recursive: true });

const PAGES = ['glavnaya', 'vid-potolka', 'pomeshchenie', 'usluga', 'kalkulyator', 'portfolio', 'proekt', 'statya', 'kontakty', 'dlya-biznesa', 'metro'];
const MAX_H = 7000;
const LIMIT = 600 * 1024;

async function quantize(page, png, levels) {
  // Яркость считает браузер (декодирует PNG через canvas), а PNG в оттенках серого (8 бит, 1 канал) кодирует Node через zlib.
  const { w, h, b64 } = await page.evaluate(async ({ src, levels }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const g = new Uint8Array(c.width * c.height);
    const step = 255 / (levels - 1);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) {
      const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      g[j] = levels >= 256 ? Math.round(y) : Math.round(Math.round(y / step) * step);
    }
    let s = '';
    for (let i = 0; i < g.length; i += 0x8000) s += String.fromCharCode.apply(null, g.subarray(i, i + 0x8000));
    return { w: c.width, h: c.height, b64: btoa(s) };
  }, { src: png.toString('base64'), levels });
  const gray = Buffer.from(b64, 'base64');
  // Фильтр строк: Sub или Up — какой даёт меньшую сумму модулей (эвристика libpng).
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = gray.subarray(y * w, (y + 1) * w);
    const prev = y ? gray.subarray((y - 1) * w, y * w) : null;
    const sub = Buffer.alloc(w), up = Buffer.alloc(w);
    let sSub = 0, sUp = 0;
    for (let x = 0; x < w; x++) {
      sub[x] = (row[x] - (x ? row[x - 1] : 0)) & 255; sSub += sub[x] < 128 ? sub[x] : 256 - sub[x];
      up[x] = (row[x] - (prev ? prev[x] : 0)) & 255; sUp += up[x] < 128 ? up[x] : 256 - up[x];
    }
    const o = y * (w + 1);
    raw[o] = sUp < sSub ? 2 : 1;
    (sUp < sSub ? up : sub).copy(raw, o + 1);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const only = process.argv.slice(2);
const browser = await chromium.launch();
let problems = 0;

for (const name of PAGES.filter((p) => !only.length || only.includes(p))) {
  const url = pathToFileURL(resolve(PROTO, `${name}.html`)).href;
  for (const mode of ['desktop', 'mobile']) {
    const ctx = await browser.newContext(mode === 'desktop'
      ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }
      : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const external = [];
    const errors = [];
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) external.push(r.url()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: 'load', timeout: 15000 });
    // Плавающие элементы (кнопка «Написать», нижняя панель, липкий итог калькулятора) на полноразмерном снимке
    // легли бы поверх контента первого экрана — для снимка выводим их в поток после подвала.
    // Переполнение по ширине проверяется до этого, на странице как есть.
    let height = await page.evaluate(() => document.documentElement.scrollHeight);
    let overflow = [];
    if (mode === 'mobile') {
      overflow = await page.evaluate(() => {
        const W = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth <= 360) return [];
        return [...document.querySelectorAll('body *')]
          .filter((el) => { const r = el.getBoundingClientRect(); return r.right > W + 1 && r.width > 0; })
          .filter((el) => !el.closest('.table-wrap'))
          .slice(0, 8)
          .map((el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')} right=${Math.round(el.getBoundingClientRect().right)}`)
          .concat([`scrollWidth=${document.documentElement.scrollWidth}`]);
      });
    }
    await page.addStyleTag({ content: '.fab, .bottom-bar, .calc-sticky { position: static !important; margin: 8px 0 !important; } body { padding-bottom: 0 !important; }' });
    height = await page.evaluate(() => document.documentElement.scrollHeight);
    const file = resolve(OUT, `stage-2-proto-${name}-${mode}.png`);
    const W = mode === 'desktop' ? 1440 : 360;
    const buf = await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: W, height: Math.min(height, MAX_H) }, animations: 'disabled' });
    writeFileSync(file, buf);
    // Прототипы серые, поэтому при превышении лимита перекодируем в PNG оттенков серого (256, затем 32/16 уровней), без внешних зависимостей.
    for (const levels of [256, 32, 16]) {
      if (statSync(file).size <= LIMIT) break;
      writeFileSync(file, await quantize(page, readFileSync(file), levels));
    }
    const kb = Math.round(statSync(file).size / 1024);
    const bad = [];
    if (overflow.length) bad.push(`переполнение: ${overflow.join('; ')}`);
    if (external.length) bad.push(`внешние запросы: ${external.join(', ')}`);
    if (errors.length) bad.push(`ошибки JS: ${errors.join('; ')}`);
    if (kb > 600) bad.push(`файл ${kb} КБ > 600 КБ`);
    problems += bad.length;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name} ${mode} h=${height}${height > MAX_H ? ` (обрезано до ${MAX_H})` : ''} ${kb} КБ${bad.length ? '\n     ' + bad.join('\n     ') : ''}`);
    await ctx.close();
  }
}
await browser.close();
if (problems) { console.error(`Проблем: ${problems}`); process.exit(1); }
