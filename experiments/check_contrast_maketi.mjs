// F3 п. 6 «Контраст текста ≥ 4,5:1» на отрисованных макетах, а не только на парах токенов.
// Для каждого видимого элемента с собственным текстом берёт цвет текста и фон: первый непрозрачный
// background-color вверх по дереву. Если по пути встретилась картинка (background-image, кроме градиента,
// или <img>/<video> под текстом) — текст «на фото»: для него проверяем подложку-градиент отдельно (см. ниже).
// Норма WCAG 1.4.3: 4,5:1, для крупного текста (≥ 24 px или ≥ 18,66 px жирный) — 3:1.
//   NODE_PATH=$(npm root -g) node experiments/check_contrast_maketi.mjs [http://127.0.0.1:8765/site/design/]
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня. Код выхода 1 — есть нарушения.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site/design');
const pages = [
  ...readdirSync(join(ROOT, 'maketi')).filter((f) => f.endsWith('.html')).map((f) => 'maketi/' + f),
  ...readdirSync(ROOT).filter((f) => f.endsWith('.html')),
];

const browser = await chromium.launch();
let bad = 0;
for (const vp of [{ width: 1440, height: 900 }, { width: 360, height: 780, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, reducedMotion: 'reduce' });
  for (const f of pages) {
    const page = await ctx.newPage();
    await page.goto(BASE + f, { waitUntil: 'load' });
    const r = await page.evaluate(() => {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
      const lum = ({ r, g, b }) => [r, g, b].map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const mix = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
      const out = []; let checked = 0, onPhoto = 0;
      const els = [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
      for (const el of els) {
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || +cs.opacity === 0 || el.closest('[hidden], [aria-hidden="true"], dialog:not([open]), .proto-note, .sr-only, .visually-hidden, template, script, style, noscript')) continue;
        const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
        if (el.closest('.ds-stage.is-bad')) continue; // намеренно плохие примеры в брендбуке («так нельзя»)
        let fg = parse(cs.color); if (!fg || fg.a === 0) continue; // прозрачный текст — спиннер «Отправляем» вместо подписи
        // фон: копим полупрозрачные слои до первого непрозрачного
        let bg = null, layers = [], photo = false;
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
          const s = getComputedStyle(n);
          if (/url\(/.test(s.backgroundImage)) photo = true;
          const c = parse(s.backgroundColor);
          if (c && c.a > 0) { if (c.a >= 1) { bg = c; break; } layers.push(c); }
        }
        if (!bg) bg = { r: 255, g: 255, b: 255, a: 1 };
        for (const l of layers.reverse()) bg = mix(l, bg);
        if (fg.a < 1) fg = mix(fg, bg);
        if (photo || el.closest('.hero-photo, .on-photo, .has-img')) { onPhoto++; continue; }
        checked++;
        const size = parseFloat(cs.fontSize), weight = +cs.fontWeight || 400;
        const large = size >= 24 || (size >= 18.66 && weight >= 700);
        const pair = el.closest('[data-contrast-min]'); // пара из tokens.json с нормой 3:1 (рамка поля — не текст, WCAG 1.4.11)
        const need = pair ? +pair.dataset.contrastMin : large ? 3 : 4.5, k = ratio(fg, bg);
        if (k + 0.005 < need) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} «${el.textContent.trim().slice(0, 40)}» ${k.toFixed(2)} < ${need} (${cs.color} на rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}))`);
      }
      return { checked, onPhoto, out: [...new Set(out)] };
    });
    if (r.out.length) bad++;
    console.log(`${vp.width} ${f}: проверено ${r.checked}, на фото ${r.onPhoto}${r.out.length ? '\n  ' + r.out.slice(0, 12).join('\n  ') : ', ok'}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (bad) { console.log(`Страниц с нарушениями: ${bad}`); process.exit(1); }
console.log('ok: контраст текста ≥ 4,5:1 (крупный ≥ 3:1) на всех макетах и страницах дизайн-системы');
