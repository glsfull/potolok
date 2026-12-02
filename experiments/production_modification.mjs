// Модификация «Юнишоп2» на боевом natyazhnyye-potolki.ru: включить или выключить и пересобрать кэш
// модификаций (задача #9, переход между Unishop2 и default + naketano).
//
//   ADMIN_USER=… ADMIN_PASS=… STATE=off|on|status NODE_PATH=$(npm root -g) node experiments/production_modification.mjs
//
// То же, что заказчик делает руками: «Дополнения → Модификаторы» → строка «Юнишоп2» → «Отключить» или
// «Включить» → «Обновить» (синяя кнопка). Без «Обновить» статус меняется только в базе: ocStore берёт
// изменённые файлы из storage/modification, а пересобрать их может только PHP сайта (каталог storage
// закрыт от FTP-пользователя Beget). «Юнишоп2 fix» не трогается: он правит только Twig и MySQL ядра.
//   STATE=status — только показать строки Unishop2 в списке модификаций;
//   STATE=off    — выключить «Юнишоп2» и обновить (перед site/production/theme.sh MODE=naketano);
//   STATE=on     — включить «Юнишоп2» и обновить (перед MODE=unishop2).
// NAME — имя модификации в списке (по умолчанию «Юнишоп2»). Пароль только из окружения.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const { ADMIN_USER, ADMIN_PASS } = process.env;
const STATE = process.env.STATE || 'status';
const NAME = process.env.NAME || 'Юнишоп2';
if (!ADMIN_USER || !ADMIN_PASS) { console.error('нужны ADMIN_USER и ADMIN_PASS'); process.exit(2); }
if (!['status', 'off', 'on'].includes(STATE)) { console.error('STATE: status, off или on'); process.exit(2); }

const browser = await chromium.launch();
const page = await (await browser.newContext({ locale: 'ru-RU' })).newPage();
await page.goto(`https://${HOST}/admin/`, { waitUntil: 'load' });
await page.waitForSelector('input[name=username]', { timeout: 30_000 });
await page.fill('input[name=username]', ADMIN_USER);
await page.fill('input[name=password]', ADMIN_PASS);
await Promise.all([page.waitForURL(/user_token=/, { timeout: 30_000 }), page.click('button[type=submit]')]);
const token = new URL(page.url()).searchParams.get('user_token');
const A = (route) => `https://${HOST}/admin/index.php?route=${route}&user_token=${token}`;

// Строки списка: id (value у флажка), имя, ссылки «Включить»/«Отключить».
async function rows() {
  await page.goto(A('marketplace/modification'), { waitUntil: 'load' });
  return page.locator('#form-modification tbody tr').evaluateAll((trs) => trs.map((tr) => ({
    id: tr.querySelector('input[name="selected[]"]')?.value,
    name: tr.cells[1]?.innerText.trim(),
    text: tr.innerText.replace(/\s+/g, ' ').trim(),
    enabled: !!tr.querySelector('a[href*="modification/disable"]'),
  })).filter((r) => r.id));
}
const show = (list) => list.filter((r) => /юнишоп|unishop/i.test(r.text)).map((r) => `${r.id} «${r.name}» ${r.enabled ? 'включена' : 'выключена'}`).join('; ');

let list = await rows();
console.log('модификации Unishop2:', show(list) || 'нет');
const mod = list.find((r) => r.name === NAME);
if (STATE !== 'status') {
  if (!mod) { console.error(`нет модификации «${NAME}»`); process.exitCode = 1; }
  else {
    const want = STATE === 'on';
    if (mod.enabled !== want) await page.goto(A(`marketplace/modification/${want ? 'enable' : 'disable'}&modification_id=${mod.id}`), { waitUntil: 'load' });
    // «Обновить» пересобирает storage/modification из включённых модификаций (и после выключения тоже).
    await page.goto(A('marketplace/modification/refresh'), { waitUntil: 'load' });
    const alert = (await page.locator('.alert').allInnerTexts()).join(' | ').replace(/\s+/g, ' ').replace(/×/g, '').trim();
    console.log('«Обновить»:', alert || '(нет сообщения)');
    list = await rows();
    const after = list.find((r) => r.id === mod.id);
    console.log('после:', show(list));
    if (!after || after.enabled !== want) { console.error('статус не изменился'); process.exitCode = 1; }
  }
}
await page.goto(A('common/logout'), { waitUntil: 'load' });
await browser.close();
