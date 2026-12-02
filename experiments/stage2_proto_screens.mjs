// Скриншоты прототипов 11 шаблонов сайта (этап 2, F2): desktop 1440 и mobile 360×740.
// Запуск: NODE_PATH=$(npm root -g) node experiments/stage2_proto_screens.mjs [glavnaya metro …]
// Полная страница, но не длиннее MAX_H px (главная — длинный лендинг, для неё больше).
// Дополнительно: stage-2-proto-hover-desktop.png (наведение на карточку) и stage-2-proto-metro-geo-*.png
// (баннер «где вы» при подменённой геолокации Playwright: 55.676, 37.761 — пример у м. Люблино, не реальное место). Проверяет: нет горизонтального переполнения на 360 px,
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
const MAX_H_PAGE = { glavnaya: 18500 };
const LIMIT = 600 * 1024;

async function quantize(page, png, levels, color = false) {
  // Пиксели считает браузер (декодирует PNG через canvas), а PNG кодирует Node через zlib:
  // color — RGB 8 бит с постеризацией до levels уровней на канал, иначе оттенки серого (1 канал).
  const { w, h, b64 } = await page.evaluate(async ({ src, levels, color }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const step = 255 / (levels - 1);
    const q = (v) => (levels >= 256 ? Math.round(v) : Math.round(Math.round(v / step) * step));
    const g = new Uint8Array(c.width * c.height * (color ? 3 : 1));
    for (let i = 0, j = 0; j < g.length; i += 4) {
      if (color) { g[j++] = q(d[i]); g[j++] = q(d[i + 1]); g[j++] = q(d[i + 2]); }
      else g[j++] = q(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    }
    let s = '';
    for (let i = 0; i < g.length; i += 0x8000) s += String.fromCharCode.apply(null, g.subarray(i, i + 0x8000));
    return { w: c.width, h: c.height, b64: btoa(s) };
  }, { src: png.toString('base64'), levels, color });
  const gray = Buffer.from(b64, 'base64');
  // Фильтр строк: Sub или Up — какой даёт меньшую сумму модулей (эвристика libpng).
  const bpp = color ? 3 : 1, rw = w * bpp;
  const raw = Buffer.alloc((rw + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = gray.subarray(y * rw, (y + 1) * rw);
    const prev = y ? gray.subarray((y - 1) * rw, y * rw) : null;
    const sub = Buffer.alloc(rw), up = Buffer.alloc(rw);
    let sSub = 0, sUp = 0;
    for (let x = 0; x < rw; x++) {
      sub[x] = (row[x] - (x >= bpp ? row[x - bpp] : 0)) & 255; sSub += sub[x] < 128 ? sub[x] : 256 - sub[x];
      up[x] = (row[x] - (prev ? prev[x] : 0)) & 255; sUp += up[x] < 128 ? up[x] : 256 - up[x];
    }
    const o = y * (rw + 1);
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
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = color ? 2 : 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// При превышении лимита: постеризация цвета (32, 16, 8 уровней на канал), в крайнем случае — оттенки серого. Без внешних зависимостей.
async function save(page, file, buf) {
  writeFileSync(file, buf);
  for (const [levels, color] of [[32, true], [16, true], [8, true], [32, false], [16, false]]) {
    if (statSync(file).size <= LIMIT) break;
    writeFileSync(file, await quantize(page, buf, levels, color));
  }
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
    const maxH = MAX_H_PAGE[name] || MAX_H;
    const buf = await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: W, height: Math.min(height, maxH) }, animations: 'disabled' });
    await save(page, file, buf);
    const kb = Math.round(statSync(file).size / 1024);
    const bad = [];
    if (overflow.length) bad.push(`переполнение: ${overflow.join('; ')}`);
    if (external.length) bad.push(`внешние запросы: ${external.join(', ')}`);
    if (errors.length) bad.push(`ошибки JS: ${errors.join('; ')}`);
    if (kb > 600) bad.push(`файл ${kb} КБ > 600 КБ`);
    problems += bad.length;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name} ${mode} h=${height}${height > maxH ? ` (обрезано до ${maxH})` : ''} ${kb} КБ${bad.length ? '\n     ' + bad.join('\n     ') : ''}`);
    await ctx.close();
  }
}
// Наведение на карточку (подсветка акцентом, тень, подъём): главная, блок видов потолков.
if (!only.length || only.includes('hover')) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(resolve(PROTO, 'glavnaya.html')).href, { waitUntil: 'load' });
  const sec = page.locator('#types');
  await sec.scrollIntoViewIfNeeded();
  await page.locator('#types .card').nth(1).hover();
  await page.waitForTimeout(400); // переход transform .25s
  const box = await sec.boundingBox();
  const file = resolve(OUT, 'stage-2-proto-hover-desktop.png');
  await save(page, file, await page.screenshot({ clip: { x: 0, y: box.y, width: 1440, height: Math.min(box.height, 900) } }));
  console.log(`ok   hover desktop ${Math.round(statSync(file).size / 1024)} КБ`);
  await ctx.close();
}

// Баннер «где вы» на странице метро: геолокация подменена Playwright (55.676, 37.761 — пример у м. Люблино).
if (!only.length || only.includes('metro-geo')) {
  for (const mode of ['desktop', 'mobile']) {
    const ctx = await browser.newContext({
      ...(mode === 'desktop' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }),
      deviceScaleFactor: 1, geolocation: { latitude: 55.676, longitude: 37.761 }, permissions: ['geolocation'], locale: 'ru-RU', timezoneId: 'Europe/Moscow',
    });
    const page = await ctx.newPage();
    const external = [];
    const errors = [];
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) external.push(r.url()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(pathToFileURL(resolve(PROTO, 'metro.html')).href, { waitUntil: 'load' });
    await page.waitForFunction(() => /Ближайшее метро/.test(document.querySelector('[data-geo-text]').textContent), null, { timeout: 10000 });
    const text = await page.locator('[data-geo-text]').textContent();
    await page.addStyleTag({ content: '.fab, .bottom-bar { display: none !important; }' });
    const hero = await page.locator('#hero').boundingBox();
    const file = resolve(OUT, `stage-2-proto-metro-geo-${mode}.png`);
    await save(page, file, await page.screenshot({ clip: { x: 0, y: 0, width: mode === 'desktop' ? 1440 : 360, height: Math.ceil(hero.y + hero.height) } }));
    const bad = [...external.map((u) => `внешний запрос ${u}`), ...errors.map((e) => `ошибка JS ${e}`)];
    problems += bad.length;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} metro-geo ${mode} «${text.trim()}» ${Math.round(statSync(file).size / 1024)} КБ${bad.length ? '\n     ' + bad.join('\n     ') : ''}`);
    await ctx.close();
  }
}
await browser.close();
if (problems) { console.error(`Проблем: ${problems}`); process.exit(1); }
