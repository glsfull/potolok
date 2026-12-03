// Предпроверка юзабилити-теста F3 п. 5 (ТЗ 2.6.12, шаг 4): три задачи теста проходятся на макетах
// с главной за несколько действий — до того, как звать 5 живых респондентов. Это НЕ замена тесту с людьми:
// скрипт знает, куда нажимать, а человек — нет. Он ловит только «тупики»: кнопки нет, окно не открылось, цены не видно.
//   Задача 1. Найти цену своего потолка.
//   Задача 2. Вызвать замерщика (оставить телефон).
//   Задача 3. Понять, чем парящий потолок отличается от обычного (3D-сцена, шаги 3–4).
// Ищем элементы по видимому тексту и роли, как их ищет человек, а не по классам. Считаем действия (клики, ввод)
// и экраны прокрутки до цели. Окна: 1440×900 и 360×780.
//   NODE_PATH=$(npm root -g) node experiments/usability_paths.mjs [http://127.0.0.1:8765/site/design/maketi/]
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня репозитория. Код выхода 1 — задача не пройдена.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/maketi/';
const LIMIT = { actions: 5, screens: 6 }; // больше — задача слишком «спрятана», даже если проходится

// Первый видимый (и не закрытый другим элементом) элемент из списка
async function firstVisible(locator) {
  for (const el of await locator.all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (!box || box.width < 1) continue;
    return el;
  }
  return null;
}

// Сколько экранов прокрутить от текущего места (после клика по якорю страница уже прокручена), чтобы увидеть элемент
async function screensTo(page, el) {
  const y = await el.evaluate((n) => n.getBoundingClientRect().bottom);
  const h = page.viewportSize().height;
  return Math.max(0, Math.ceil(y / h) - 1);
}

const tasks = {
  async price(page) {
    const log = [];
    const calc = await firstVisible(page.getByRole('link', { name: /^Рассчитать/ }));
    if (!calc) throw new Error('на первом экране нет ссылки «Рассчитать»');
    log.push(`клик «${(await calc.innerText()).trim()}»`);
    await calc.click();
    await page.waitForLoadState('load');
    let total = await firstVisible(page.locator('[data-calc-total]'));
    if (!total) throw new Error('после «Рассчитать» не видно итоговой цены');
    const before = (await total.innerText()).trim();
    if (!/\d[\d\s ]*₽/.test(before)) throw new Error(`итог без цены: «${before}»`);
    // человек вводит свою площадь — цена должна пересчитаться
    const area = await firstVisible(page.getByLabel(/Площадь/i));
    if (!area) throw new Error('нет поля «Площадь»');
    await area.fill('24');
    await area.dispatchEvent('change');
    log.push('ввод площади 24');
    total = await firstVisible(page.locator('[data-calc-total]'));
    const after = (await total.innerText()).trim();
    if (after === before) throw new Error(`цена не пересчиталась после ввода площади (${after})`);
    return { actions: log.length, screens: await screensTo(page, total), note: `${log.join(' → ')}: ${before} → ${after} (${page.url().split('/').pop()})` };
  },
  async zamer(page) {
    const log = [];
    const btn = await firstVisible(page.locator('a, button').filter({ hasText: /замерщик/i }));
    if (!btn) throw new Error('на первом экране нет кнопки «…замерщик…»');
    log.push(`клик «${(await btn.innerText()).trim()}»`);
    await btn.click();
    const dlg = page.locator('dialog[open]');
    let scope = dlg;
    if (!(await dlg.count())) {
      // ссылка-якорь на форму внизу страницы — тоже путь, но длиннее
      scope = page.locator('#zamer');
      if (!(await scope.count())) throw new Error('не открылось окно и нет формы #zamer');
    }
    const phone = await firstVisible(scope.getByLabel(/Телефон/));
    if (!phone) throw new Error('в форме замерщика не видно поля «Телефон»');
    await phone.fill('+7 (999) 123-45-67'); log.push('ввод телефона');
    // остальные обязательные поля (в форме внизу главной — ещё «Имя»)
    for (const f of await scope.locator('input[required]:not([type="checkbox"]):not([type="tel"]), textarea[required]').all()) {
      if (!(await f.isVisible()) || (await f.inputValue())) continue;
      await f.fill('Анна'); log.push(`ввод «${await f.evaluate((n) => n.labels?.[0]?.textContent.replace('*', '').trim())}»`);
    }
    const consent = await firstVisible(scope.locator('label.consent'));
    if (consent) { await consent.click({ position: { x: 8, y: 8 } }); log.push('согласие'); }
    const send = await firstVisible(scope.locator('[type="submit"]'));
    if (!send || !(await send.isEnabled())) throw new Error('кнопка отправки неактивна после согласия');
    await send.click(); log.push('отправить');
    const status = (await scope.locator('.form-status').first().innerText()).trim();
    if (!status) throw new Error('после отправки нет ответа формы');
    return { actions: log.length, screens: await screensTo(page, send), note: `${(await dlg.count()) ? 'окно' : 'форма #zamer'}: ` + `${log.join(' → ')}: «${status.slice(0, 60)}…»` };
  },
  async floating(page) {
    // человек листает главную до 3D-сцены и читает шаги 3–4
    const step3 = await firstVisible(page.getByText(/Шаг 3\.\s*Пластиковый багет/));
    const step4 = await firstVisible(page.getByText(/Шаг 4\.\s*Парящий потолок/));
    if (!step3 || !step4) throw new Error('на главной нет шагов 3–4 сцены «Потолок в разрезе»');
    const text = await step4.evaluate((n) => n.closest('li').textContent);
    if (!/профил/i.test(text) || !/(висит|в воздухе|подсвет|LED|светодиод)/i.test(text)) throw new Error(`шаг 4 не объясняет отличие: «${text}»`);
    const screens = await screensTo(page, step4); // от верха главной: человек листает сам
    await step4.scrollIntoViewIfNeeded();
    const hot = await firstVisible(page.getByRole('button', { name: /Парящий профиль/ }));
    let actions = 0, card = '';
    if (hot) {
      await hot.click(); actions++;
      card = (await page.locator('#hotspot-card').innerText()).replace(/\s+/g, ' ').trim();
      if (!/₽/.test(card)) throw new Error('карточка точки «Парящий профиль» без цены');
    }
    return { actions, screens, note: `шаги 3–4 на экране ${screens + 1}${hot ? `, точка «Парящий профиль»: «${card.slice(0, 70)}»` : ''}` };
  },
};

const NAMES = { price: 'Найти цену', zamer: 'Вызвать замерщика', floating: 'Парящий ≠ обычный' };
const browser = await chromium.launch();
let bad = 0;
for (const vp of [{ width: 1440, height: 900 }, { width: 360, height: 780, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, reducedMotion: 'reduce' });
  for (const [id, run] of Object.entries(tasks)) {
    const page = await ctx.newPage();
    await page.goto(BASE + 'glavnaya.html', { waitUntil: 'load' });
    try {
      const r = await run(page);
      const slow = r.actions > LIMIT.actions || r.screens > LIMIT.screens;
      if (slow) bad++;
      console.log(`${slow ? 'ДОЛГО' : 'ok'}  ${vp.width} ${NAMES[id]}: действий ${r.actions}, экранов прокрутки ${r.screens} — ${r.note}`);
    } catch (e) {
      bad++;
      console.log(`СТОП ${vp.width} ${NAMES[id]}: ${e.message.split('\n')[0]}`);
    }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (bad) { console.log(`Не пройдено или слишком долго: ${bad}`); process.exit(1); }
console.log(`ok: 3 задачи юзабилити-теста проходятся с главной на 1440 и 360 (≤ ${LIMIT.actions} действий, ≤ ${LIMIT.screens} экранов). Тест с 5 людьми всё равно нужен (F3 п. 5).`);
