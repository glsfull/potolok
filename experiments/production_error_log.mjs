// Последние строки журнала ошибок боевого ocStore через админку («Система → Обслуживание → Журнал ошибок»).
// Журнал лежит в storage вне веб-корня, а он закрыт от FTP-пользователя Beget (Permission denied) —
// читать его может только PHP сайта, то есть админка (задача #9).
//
//   ADMIN_USER=… ADMIN_PASS=… NODE_PATH=$(npm root -g) node experiments/production_error_log.mjs [строк=40] [фильтр]
//
// Пароль берётся только из окружения. Адреса почты в выводе маскируются.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const { ADMIN_USER, ADMIN_PASS } = process.env;
const LINES = Number(process.argv[2] || 40);
const FILTER = process.argv[3] ? new RegExp(process.argv[3]) : null;
if (!ADMIN_USER || !ADMIN_PASS) { console.error('нужны ADMIN_USER и ADMIN_PASS'); process.exit(2); }

const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
await page.goto(`https://${HOST}/admin/`, { waitUntil: 'load' });
await page.waitForSelector('input[name=username]', { timeout: 30_000 });
await page.fill('input[name=username]', ADMIN_USER);
await page.fill('input[name=password]', ADMIN_PASS);
await Promise.all([page.waitForURL(/user_token=/, { timeout: 30_000 }), page.click('button[type=submit]')]);
const token = new URL(page.url()).searchParams.get('user_token');
await page.goto(`https://${HOST}/admin/index.php?route=tool/log&user_token=${token}`, { waitUntil: 'load' });
const text = await page.evaluate(() => document.querySelector('textarea')?.value || '');
let lines = text.split('\n').filter(Boolean);
if (FILTER) lines = lines.filter((l) => FILTER.test(l));
console.log(lines.slice(-LINES).join('\n').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, 'почта@скрыта') || '(журнал пуст)');
await page.goto(`https://${HOST}/admin/index.php?route=common/logout&user_token=${token}`, { waitUntil: 'load' });
await browser.close();
