// Проверка боевого ocStore на привязанном домене natyazhnyye-potolki.ru в настоящем Chromium (задача #9).
//
//   ADMIN_USER=… ADMIN_PASS=… NODE_PATH=$(npm root -g) node experiments/production_live_check.mjs
//
// Ловит то, о чём сообщил заказчик 02.12.2026: после «Редирект с HTTP на HTTPS» в Beget витрина
// открывалась без стилей, а вход в админку не проходил. Причина — адреса http:// в config.php:
//   - <base href="http://…"> на странице, открытой по https: браузер блокирует CSS и JS как
//     mixed content, страница голая;
//   - форма входа шлёт POST на http://…/admin/, Beget отвечает 301 на https, браузер повторяет
//     запрос как GET без логина и пароля, и снова показывает форму входа.
// Скрипт падает (код 1), если: <base href> не https, есть запросы к http:// на сайт или
// сообщения mixed content, не применились стили (у body остаётся шрифт браузера по умолчанию),
// вход не дошёл до рабочего стола, есть ошибки JS или ответы 5xx.
// Снимает: витрину, карточку товара, страницу входа, рабочий стол и «Расширения → Установка расширений».
// SHOTS=0 — без скриншотов, SHOT_TAG — часть имени файла (по умолчанию live). Пароль берётся только из окружения.
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs/screenshots');
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const { ADMIN_USER, ADMIN_PASS } = process.env;
const SHOTS = process.env.SHOTS !== '0';
const TAG = process.env.SHOT_TAG || 'live';
if (!ADMIN_USER || !ADMIN_PASS) {
  console.error('нужны ADMIN_USER и ADMIN_PASS');
  process.exit(2);
}
if (SHOTS) mkdirSync(OUT, { recursive: true });

let problems = 0;
const fail = (msg) => { problems++; console.log(`FAIL ${msg}`); };
const hide = (u) => u.replace(/user_token=\w+/, 'user_token=…');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
const page = await ctx.newPage();
page.on('pageerror', (e) => fail(`JS error: ${e.message}`));
page.on('console', (m) => { if (/mixed content/i.test(m.text())) fail(`mixed content: ${hide(m.text()).slice(0, 200)}`); });
page.on('request', (r) => {
  const u = new URL(r.url());
  // Навигация на http:// допустима (её разворачивает 301 Beget), подресурсы и формы — нет.
  if (u.protocol === 'http:' && u.hostname === HOST && !(r.isNavigationRequest() && r.method() === 'GET')) {
    fail(`${r.method()} ${r.resourceType()} по http: ${hide(r.url())}`);
  }
});
page.on('response', (r) => { if (r.status() >= 500) fail(`${r.status()} ${hide(r.url())}`); });

async function check(name) {
  const before = problems;
  const base = await page.evaluate(() => document.querySelector('base')?.href || '');
  if (!base.startsWith(`https://${HOST}/`)) fail(`${name}: <base href="${base}">, нужен https://${HOST}/…`);
  const css = await page.evaluate(() => ({
    sheets: [...document.styleSheets].filter((s) => { try { return s.cssRules.length > 0; } catch { return true; } }).length,
    font: getComputedStyle(document.body).fontFamily,
  }));
  // Без CSS у body остаётся шрифт по умолчанию (Times New Roman / serif), как на скриншоте заказчика.
  if (css.sheets === 0 || /^"?(Times New Roman|serif)"?$/i.test(css.font)) fail(`${name}: стили не применились (листов: ${css.sheets}, шрифт: ${css.font})`);
  console.log(`${problems === before ? 'ok  ' : 'BAD '} ${name}: ${hide(page.url())} | ${await page.title()} | base ${base} | листов CSS ${css.sheets} | шрифт ${css.font.split(',')[0]}`);
  if (SHOTS) {
    // Почта магазина (в подвале Unishop2 и на странице контактов) — личные данные заказчика, в репозиторий не попадает.
    await page.evaluate(() => {
      // replace с /g сам сбрасывает lastIndex, поэтому без предварительного test().
      const re = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
      const mask = (s) => s.replace(re, 'почта@скрыта');
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const v = mask(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
      for (const el of document.querySelectorAll('input')) { const v = mask(el.value); if (v !== el.value) el.value = v; }
    });
    const height = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), 3000);
    await page.screenshot({ path: resolve(OUT, `stage-2-production-${TAG}-${name}.png`), clip: { x: 0, y: 0, width: 1440, height }, fullPage: true });
  }
}

// Заходим по http://, как заказчик из адресной строки: Beget должен увести на https.
await page.goto(`http://${HOST}/`, { waitUntil: 'load' });
if (!page.url().startsWith('https://')) fail(`витрина осталась на ${page.url()}`);
await check('home');

// Карточка товара: тема (Unishop2) меняет шаблоны каталога, 500 на них главная не покажет.
const productUrl = await page.evaluate(() => document.querySelector('a[href*="product_id="], .product-thumb a[href]')?.href || '');
if (!productUrl) fail('на витрине нет ссылки на товар');
else {
  await page.goto(productUrl, { waitUntil: 'load' });
  await check('product');
}

await page.goto(`http://${HOST}/admin/`, { waitUntil: 'load' });
// Beget перед админкой иногда отдаёт JS-заглушку, которая ставит cookie beget=begetok и перезагружает страницу.
await page.waitForSelector('input[name=username]', { timeout: 30_000 });
await check('admin-login');
await page.fill('input[name=username]', ADMIN_USER);
await page.fill('input[name=password]', ADMIN_PASS);
await Promise.all([page.waitForURL(/route=common\/dashboard/, { timeout: 30_000 }).catch(() => {}), page.click('button[type=submit]')]);
const token = new URL(page.url()).searchParams.get('user_token');
if (!token) {
  fail(`вход в админку не дошёл до рабочего стола: ${hide(page.url())}`);
} else {
  await page.waitForLoadState('load');
  await check('admin-dashboard');
  await page.goto(`https://${HOST}/admin/index.php?route=marketplace/installer&user_token=${token}`, { waitUntil: 'load' });
  // Окно о переносе storage закрываем, чтобы снять саму страницу установщика.
  await page.locator('#modal-security .close, #modal-security [data-dismiss=modal]').first().click({ timeout: 2_000 }).catch(() => {});
  await page.waitForTimeout(500);
  await check('admin-installer');
  await page.goto(`https://${HOST}/admin/index.php?route=common/logout&user_token=${token}`, { waitUntil: 'load' });
}
await browser.close();
console.log(problems ? `итог: проблем ${problems}` : 'итог: всё в порядке');
process.exitCode = problems ? 1 : 0;
