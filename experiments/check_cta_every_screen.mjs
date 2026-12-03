// ТЗ 2.6.12, принцип 6, и проверка V8: «CTA „Рассчитать“ и „Вызвать замерщика“ видны на каждом экране».
// Листает каждый макет экранами (шаг = высота окна) и на каждом экране ищет видимые и ничем не закрытые
// кнопку/ссылку «Рассчитать…» и «…замерщик…». Плюс: шапка не вылезает за ширину, окно замерщика открывается.
//   NODE_PATH=$(npm root -g) node experiments/check_cta_every_screen.mjs [http://127.0.0.1:8765/site/design/maketi/]
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня репозитория. Код выхода 1 — есть нарушения.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/maketi/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'site/design/maketi');
const pages = readdirSync(DIR).filter((f) => f.endsWith('.html') && f !== 'index.html');
const VIEWPORTS = [
  { width: 1440, height: 900 }, { width: 1200, height: 800 }, { width: 1024, height: 768 },
  { width: 768, height: 1024, mobile: true }, { width: 360, height: 780, mobile: true },
];

const browser = await chromium.launch();
let bad = 0;
for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, reducedMotion: 'reduce' });
  for (const f of pages) {
    const page = await ctx.newPage();
    await page.goto(BASE + f, { waitUntil: 'load' });
    const r = await page.evaluate(async () => {
      const vis = (re) => [...document.querySelectorAll('a, button')].some((el) => {
        if (!re.test(el.textContent.trim())) return false;
        const b = el.getBoundingClientRect();
        if (b.width < 8 || b.height < 8 || b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth) return false;
        const cx = Math.min(Math.max(b.left + b.width / 2, 1), innerWidth - 1), cy = Math.min(Math.max(b.top + b.height / 2, 1), innerHeight - 1);
        const hit = document.elementFromPoint(cx, cy);
        return !!hit && (hit === el || el.contains(hit));
      });
      const H = document.documentElement.scrollHeight, miss = [];
      for (let y = 0; y < H; y += innerHeight) {
        scrollTo(0, y); await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        const calc = vis(/^Рассчитать/), zamer = vis(/замерщик/i);
        if (!calc || !zamer) miss.push(`y=${scrollY}${calc ? '' : ' нет «Рассчитать»'}${zamer ? '' : ' нет «Замерщик»'}`);
      }
      scrollTo(0, 0);
      const ht = document.querySelector('.header-top');
      const overflow = ht && ht.scrollWidth > ht.clientWidth + 1 ? `шапка шире на ${ht.scrollWidth - ht.clientWidth}px` : '';
      return { screens: Math.ceil(H / innerHeight), miss, overflow };
    });
    // окно замерщика: первая видимая кнопка-открывашка
    const opener = page.locator('[data-open="dlg-zamer"]:visible').first();
    let dlg = 'нет открывашки';
    if (await opener.count()) {
      await opener.click();
      dlg = await page.evaluate(() => document.getElementById('dlg-zamer')?.open ? 'ok' : 'не открылось');
    }
    const fails = [...r.miss, r.overflow, dlg === 'ok' ? '' : `окно замерщика: ${dlg}`].filter(Boolean);
    if (fails.length) bad++;
    console.log(`${vp.width} ${f}: экранов ${r.screens}, ${fails.length ? 'НАРУШЕНИЯ: ' + fails.join('; ') : 'ok'}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (bad) { console.log(`Нарушений: ${bad}`); process.exit(1); }
console.log('ok: «Рассчитать» и «Вызвать замерщика» видны на каждом экране всех макетов');
