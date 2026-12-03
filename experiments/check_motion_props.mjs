// ТЗ 2.6.12 / motion-спецификация: в отрисованных макетах анимируются только transform и opacity, ≤ 400 мс.
// Берёт вычисленные transition-* и animation-* у всех элементов (включая ::before/::after) на всех макетах:
// стили прототипа proto.css (box-shadow, background-color) не должны «просочиться» в дизайн.
//   NODE_PATH=$(npm root -g) node experiments/check_motion_props.mjs [http://127.0.0.1:8765/site/design/maketi/]
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня. Код выхода 1 — есть нарушения.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/maketi/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'site/design/maketi');
const pages = readdirSync(DIR).filter((f) => f.endsWith('.html'));
const LOOPS = new Set(['np-spin', 'np-ping']); // по кругу: спиннер «Отправляем» и пульс точек 3D — не переход, норма 400 мс к ним не относится

const browser = await chromium.launch();
let bad = 0;
for (const vp of [{ width: 1440, height: 900 }, { width: 360, height: 780 }]) {
  const ctx = await browser.newContext({ viewport: vp });
  for (const f of pages) {
    const page = await ctx.newPage();
    await page.goto(BASE + f, { waitUntil: 'load' });
    const out = await page.evaluate((loops) => {
      const ms = (s) => s.split(',').map((x) => parseFloat(x) * (x.trim().endsWith('ms') ? 1 : 1000));
      const res = new Set();
      for (const el of document.querySelectorAll('*')) {
        for (const pseudo of [null, '::before', '::after']) {
          const cs = getComputedStyle(el, pseudo);
          const props = cs.transitionProperty.split(',').map((s) => s.trim());
          const durs = ms(cs.transitionDuration), dels = ms(cs.transitionDelay);
          props.forEach((p, i) => {
            const d = durs[i % durs.length], dl = dels[i % dels.length];
            if (d === 0) return;
            const name = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${pseudo || ''}`;
            if (!['transform', 'opacity'].includes(p)) res.add(`${name}: transition ${p} ${d} мс`);
            if (d + dl > 400) res.add(`${name}: transition ${p} ${d}+${dl} мс > 400`);
          });
          if (cs.animationName !== 'none') cs.animationName.split(',').forEach((n, i) => {
            const d = ms(cs.animationDuration)[i] ?? 0;
            if (!loops.includes(n.trim()) && d > 400) res.add(`${el.tagName.toLowerCase()}${pseudo || ''}: animation ${n} ${d} мс > 400`);
          });
        }
      }
      return [...res];
    }, [...LOOPS]);
    if (out.length) bad++;
    console.log(`${vp.width} ${f}: ${out.length ? '\n  ' + out.slice(0, 15).join('\n  ') : 'ok'}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (bad) { console.log(`Страниц с нарушениями: ${bad}`); process.exit(1); }
console.log('ok: в макетах анимируются только transform и opacity, переходы ≤ 400 мс');
