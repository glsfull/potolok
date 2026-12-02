// Unishop2 на боевом natyazhnyye-potolki.ru: шаг 5.2 инструкции шаблона в админке (задача #9).
//
//   ADMIN_USER=… ADMIN_PASS=… STEP=open|install|save NODE_PATH=$(npm root -g) node experiments/production_unishop2_step.mjs
//
// Шаг 5.2: «Расширения → Расширения → Модули → UniShop2 - Настройки шаблона»: установить (+), открыть,
// сохранить настройки. Пока модуль не установлен, нет таблицы DB_PREFIX.uni_setting, и витрина с темой
// unishop2 падает с 500 («Table '…uni_setting' doesn't exist»).
//   STEP=open    — только открыть список модулей и страницу настроек, снять скриншоты (ничего не меняет);
//   STEP=install — нажать «Установить» у модуля, если он ещё не установлен;
//   STEP=save    — открыть настройки и нажать кнопку сохранения.
// Скриншоты — в OUT (по умолчанию /tmp/unishop2-step). Пароль только из окружения.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const { ADMIN_USER, ADMIN_PASS } = process.env;
const STEP = process.env.STEP || 'open';
const OUT = process.env.OUT || '/tmp/unishop2-step';
if (!ADMIN_USER || !ADMIN_PASS) { console.error('нужны ADMIN_USER и ADMIN_PASS'); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const hide = (u) => u.replace(/user_token=\w+/, 'user_token=…');

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' })).newPage();
page.on('pageerror', (e) => console.log(`JS error: ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400 && new URL(r.url()).hostname === HOST) console.log(`${r.status()} ${hide(r.url())}`); });
page.on('request', (r) => { const h = new URL(r.url()).hostname; if (h !== HOST && r.resourceType() !== 'image' && r.resourceType() !== 'font' && r.resourceType() !== 'stylesheet') console.log(`внешний запрос: ${r.method()} ${r.url().slice(0, 160)}`); });

await page.goto(`https://${HOST}/admin/`, { waitUntil: 'load' });
await page.waitForSelector('input[name=username]', { timeout: 30_000 });
await page.fill('input[name=username]', ADMIN_USER);
await page.fill('input[name=password]', ADMIN_PASS);
await Promise.all([page.waitForURL(/route=common\/dashboard/, { timeout: 30_000 }), page.click('button[type=submit]')]);
const token = new URL(page.url()).searchParams.get('user_token');
const A = (route) => `https://${HOST}/admin/index.php?route=${route}&user_token=${token}`;

await page.goto(A('marketplace/extension&type=module'), { waitUntil: 'load' });
// Список модулей приходит через ajax (extension/extension/module).
await page.waitForSelector('#extension a[href*="extension="]', { timeout: 30_000 });
const names = await page.locator('#extension tr').evaluateAll((trs) => trs.map((t) => t.innerText.replace(/\s+/g, ' ').trim()).filter((t) => /uni|юни/i.test(t)));
console.log('строки Unishop2:', names.join(' || ').slice(0, 800));
const installLink = page.locator('#extension a[href*="module/install"][href*="extension=uni_settings"]');
const editLink = page.locator('#extension a[href*="route=extension/module/uni_settings"]');
console.log('установить:', await installLink.count(), 'изменить:', await editLink.count());
await page.screenshot({ path: `${OUT}/1-modules.png`, fullPage: true });

if (STEP === 'install' && (await installLink.count())) {
  await installLink.first().click();
  await page.waitForSelector('#extension .alert', { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(2000);
  console.log('после установки:', (await page.locator('#extension .alert').allInnerTexts()).join(' | ').replace(/\s+/g, ' ').slice(0, 300));
  console.log('изменить:', await editLink.count());
  await page.screenshot({ path: `${OUT}/2-installed.png`, fullPage: true });
}

if ((STEP === 'open' || STEP === 'save') && (await editLink.count())) {
  await page.goto(A('extension/module/uni_settings'), { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  console.log('страница настроек:', text.slice(0, 1500));
  console.log('кнопки:', (await page.locator('button, a.btn, input[type=submit]').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => (e.innerText || e.title || e.value || e.getAttribute('data-original-title') || '').trim()).filter(Boolean))).slice(0, 60).join(' | '));
  await page.screenshot({ path: `${OUT}/3-settings.png` });
  if (STEP === 'save') {
    const save = page.locator('button, a.btn').filter({ hasText: /примен|сохран/i }).first();
    console.log('кнопка сохранения:', await save.count());
    await save.click();
    await page.waitForTimeout(6000);
    console.log('после сохранения:', (await page.locator('.alert:visible').allInnerTexts()).join(' | ').replace(/\s+/g, ' ').slice(0, 500));
    await page.screenshot({ path: `${OUT}/4-saved.png` });
  }
}
await page.goto(A('common/logout'), { waitUntil: 'load' });
await browser.close();
