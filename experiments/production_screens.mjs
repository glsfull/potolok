// Скриншоты боевого ocStore (natyazhnyye-potolki.ru) до привязки домена в Beget (задача #9).
// Домен ещё не делегирован, поэтому сайт открывается через временный «php -S» на сервере
// и SSH-туннель (site/production/README.md, «Как проверить до привязки домена»):
//
//   NP_TUNNEL=http://127.0.0.1:18737 NP_TOKEN=… ADMIN_USER=… ADMIN_PASS=… \
//   NODE_PATH=$(npm root -g) node experiments/production_screens.mjs
//
// Браузер ходит на http://natyazhnyye-potolki.ru/…: Chromium резолвит домен в туннель
// (--host-resolver-rules), токен уходит cookie np_token (без него роутер на сервере отвечает 403).
// Подмена через page.route не годится: редирект после входа в админку мимо неё уходит в DNS.
// Запросы к другим доменам блокируются. Снимает: витрину, вход в админку, рабочий стол
// после входа и страницу «Модули → Установка расширений», куда заказчик загрузит Unishop2.
// Код возврата 1, если вход не удался, есть ошибки JS или ответы 5xx.
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs/screenshots');
mkdirSync(OUT, { recursive: true });
const HOST = 'natyazhnyye-potolki.ru';
const { NP_TUNNEL, NP_TOKEN, ADMIN_USER, ADMIN_PASS } = process.env;
if (!NP_TUNNEL || !NP_TOKEN || !ADMIN_USER || !ADMIN_PASS) {
  console.error('нужны NP_TUNNEL, NP_TOKEN, ADMIN_USER, ADMIN_PASS');
  process.exit(2);
}

let problems = 0;
const blocked = new Set();
const tunnel = new URL(NP_TUNNEL);
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${HOST} ${tunnel.hostname}:${tunnel.port}`] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
await ctx.addCookies([{ name: 'np_token', value: NP_TOKEN, domain: HOST, path: '/', httpOnly: true }]);
await ctx.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === HOST) return route.continue();
  blocked.add(url.hostname);
  return route.abort();
});
const page = await ctx.newPage();
page.on('pageerror', (e) => { problems++; console.log(`  JS error: ${e.message}`); });
page.on('response', (r) => {
  if (r.status() >= 500) { problems++; console.log(`  ${r.status()} ${r.url().replace(/user_token=\w+/, 'user_token=…')}`); }
});

async function shot(name, url) {
  if (url) await page.goto(url, { waitUntil: 'load' });
  const file = resolve(OUT, `stage-2-production-${name}.png`);
  await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y: 0, width: 1440, height: Math.min(await page.evaluate(() => document.documentElement.scrollHeight), 3000) } });
  console.log(`ok   ${name}: ${page.url().replace(/user_token=\w+/, 'user_token=…')} | ${await page.title()}`);
}

await shot('home', `http://${HOST}/`);
await shot('admin-login', `http://${HOST}/admin/`);
await page.fill('input[name=username]', ADMIN_USER);
await page.fill('input[name=password]', ADMIN_PASS);
await Promise.all([page.waitForURL(/route=common\/dashboard/, { timeout: 30_000 }).catch(() => {}), page.click('button[type=submit]')]);
const token = new URL(page.url()).searchParams.get('user_token');
if (!token) {
  problems++;
  console.log(`FAIL вход в админку: ${page.url()}`);
} else {
  await page.waitForLoadState('load');
  await shot('admin-dashboard');
  // Окно с предупреждением о каталоге storage закрываем, чтобы снять саму страницу установщика.
  await page.goto(`http://${HOST}/admin/index.php?route=marketplace/installer&user_token=${token}`, { waitUntil: 'load' });
  await page.locator('#modal-security .close, #modal-security [data-dismiss=modal]').first().click({ timeout: 2_000 }).catch(() => {});
  await page.waitForTimeout(500);
  await shot('admin-installer');
}
if (blocked.size) console.log(`  заблокированы внешние домены: ${[...blocked].join(', ')}`);
await browser.close();
process.exitCode = problems ? 1 : 0;
