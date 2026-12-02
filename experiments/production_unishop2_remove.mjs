// Полное удаление Unishop2 с боевого natyazhnyye-potolki.ru после перехода на default + naketano
// (задача #9, docs/stage-2/shablon-bez-pokupki.md, раздел 7). Шаги делаются по одному, после каждого —
// проверка главной и карточки товара (код ответа и отсутствие ошибок PHP в HTML).
//
//   ADMIN_USER=… ADMIN_PASS=… STEP=status|mods-off|modules|theme|mods-delete|files \
//     NODE_PATH=$(npm root -g) node experiments/production_unishop2_remove.mjs
//
//   STEP=status      — показать модификации, установленные модули uni_*, тему unishop2, историю установщика;
//   STEP=mods-off    — выключить обе модификации («Юнишоп2», «Юнишоп2 fix») и нажать «Обновить»;
//   STEP=modules     — удалить установленные модули uni_*, последним «UniShop2 - Настройки шаблона»
//                      (uni_settings удаляет таблицу uni_setting);
//   STEP=theme       — «Расширения → Шаблоны» → Unishop2 → «Удалить» (стирает настройки theme_unishop2_*);
//   STEP=mods-delete — удалить обе модификации Unishop2 и нажать «Обновить»;
//   STEP=files       — «Установка расширений» → история → «Удалить» у архивов Unishop2 (файлы шаблона).
//                      Внимание: архив Unishop2 перезаписал файл ядра catalog/language/en-gb/en-gb.png
//                      (флаг языка) — установщик удалит и его. Перед шагом сохраните копию и верните её
//                      после (site/production/README.md, раздел про удаление Unishop2).
// Пароль только из окружения. Ничего не делает с темой витрины: перед шагами она должна быть default.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const PRODUCT = process.env.PRODUCT_ID || '40';
const { ADMIN_USER, ADMIN_PASS } = process.env;
const STEP = process.env.STEP || 'status';
const STEPS = ['status', 'mods-off', 'modules', 'theme', 'mods-delete', 'files'];
if (!ADMIN_USER || !ADMIN_PASS) { console.error('нужны ADMIN_USER и ADMIN_PASS'); process.exit(2); }
if (!STEPS.includes(STEP)) { console.error(`STEP: ${STEPS.join(', ')}`); process.exit(2); }

const browser = await chromium.launch();
const page = await (await browser.newContext({ locale: 'ru-RU' })).newPage();
await page.goto(`https://${HOST}/admin/`, { waitUntil: 'load' });
await page.waitForSelector('input[name=username]', { timeout: 30_000 });
await page.fill('input[name=username]', ADMIN_USER);
await page.fill('input[name=password]', ADMIN_PASS);
await Promise.all([page.waitForURL(/user_token=/, { timeout: 30_000 }), page.click('button[type=submit]')]);
const token = new URL(page.url()).searchParams.get('user_token');
const A = (route) => `https://${HOST}/admin/index.php?route=${route}&user_token=${token}`;
const isUni = (s) => /юнишоп|unishop|^uni_/i.test(s);

async function modifications() {
  await page.goto(A('marketplace/modification'), { waitUntil: 'load' });
  return page.locator('#form-modification tbody tr').evaluateAll((trs) => trs.map((tr) => ({
    id: tr.querySelector('input[name="selected[]"]')?.value,
    name: tr.cells[1]?.innerText.trim(),
    enabled: !!tr.querySelector('a[href*="modification/disable"]'),
  })).filter((r) => r.id));
}
// Список расширений типа type приходит ajax-ом: extension/extension/<type>. Установленный — есть ссылка uninstall.
async function extensions(type) {
  const html = await (await page.request.get(A(`extension/extension/${type}`))).text();
  const out = [];
  for (const m of html.matchAll(/extension\/extension\/[a-z]+\/uninstall&amp;user_token=\w+&amp;extension=([a-z0-9_]+)/g)) out.push(m[1]);
  return [...new Set(out)];
}
async function installs() {
  const html = await (await page.request.get(A('marketplace/installer/history'))).text();
  return [...html.matchAll(/<td>([^<]+\.ocmod\.zip)<\/td>[\s\S]*?<button[^>]*value="(\d+)"/g)].map((m) => ({ file: m[1].trim(), id: m[2] }));
}
async function refresh() {
  await page.goto(A('marketplace/modification/refresh'), { waitUntil: 'load' });
  const alert = (await page.locator('.alert').allInnerTexts()).join(' | ').replace(/\s+/g, ' ').replace(/×/g, '').trim();
  console.log('«Обновить»:', alert.split('|')[0].trim() || '(нет сообщения)');
}
async function status() {
  const mods = (await modifications()).filter((r) => isUni(r.name));
  console.log('модификации Unishop2:', mods.map((r) => `${r.id} «${r.name}» ${r.enabled ? 'включена' : 'выключена'}`).join('; ') || 'нет');
  console.log('установленные модули uni_*:', (await extensions('module')).filter(isUni).join(', ') || 'нет');
  console.log('установленные темы:', (await extensions('theme')).join(', ') || 'нет');
  console.log('история установщика:', (await installs()).map((r) => `${r.id} ${r.file}`).join('; ') || 'пусто');
}
// Главная и карточка товара: 200 и нет текста ошибок PHP.
async function storefront() {
  let ok = true;
  for (const path of ['/', `/index.php?route=product/product&product_id=${PRODUCT}`]) {
    const r = await page.request.get(`https://${HOST}${path}`, { maxRedirects: 5 });
    const body = await r.text();
    const bad = /(Fatal error|Warning:|Notice:|Exception|uni_setting)/.exec(body);
    console.log(`витрина ${path}: ${r.status()}${bad ? `, в HTML «${bad[1]}»` : ''}`);
    if (r.status() !== 200 || bad) ok = false;
  }
  if (!ok) process.exitCode = 1;
}

if (STEP === 'mods-off') {
  for (const mod of (await modifications()).filter((r) => isUni(r.name) && r.enabled)) {
    await page.goto(A(`marketplace/modification/disable&modification_id=${mod.id}`), { waitUntil: 'load' });
    console.log(`выключена «${mod.name}»`);
  }
  await refresh();
} else if (STEP === 'modules') {
  const list = (await extensions('module')).filter(isUni).sort((a, b) => (a === 'uni_settings') - (b === 'uni_settings'));
  for (const code of list) {
    await page.request.get(A(`extension/extension/module/uninstall&extension=${code}`));
    console.log(`удалён модуль ${code}`);
  }
} else if (STEP === 'theme') {
  if ((await extensions('theme')).includes('unishop2')) {
    await page.request.get(A('extension/extension/theme/uninstall&extension=unishop2'));
    console.log('удалена тема unishop2');
  }
} else if (STEP === 'mods-delete') {
  const ids = (await modifications()).filter((r) => isUni(r.name)).map((r) => r.id);
  if (ids.length) {
    await page.goto(A('marketplace/modification'), { waitUntil: 'load' });
    for (const id of ids) await page.check(`#form-modification input[name="selected[]"][value="${id}"]`);
    page.once('dialog', (d) => d.accept());
    await Promise.all([page.waitForLoadState('load'), page.click('button[form="form-modification"][data-original-title], button[onclick*="form-modification"]')]);
    console.log(`удалены модификации: ${ids.join(', ')}`);
  }
  await refresh();
} else if (STEP === 'files') {
  for (const r of (await installs()).filter((x) => isUni(x.file))) {
    const json = await (await page.request.get(A(`marketplace/install/uninstall&extension_install_id=${r.id}`))).json();
    console.log(`установщик, ${r.file}:`, json.success || json.error);
  }
}
await status();
await storefront();
await page.goto(A('common/logout'), { waitUntil: 'load' });
await browser.close();
