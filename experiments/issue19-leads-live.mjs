// Отправляет до трёх помеченных тестовых заявок. Используйте телефон, согласованный с владельцем сайта.
// SITE_URL=https://... LEAD_TEST_PHONE=... NODE_PATH=$(npm root -g) node experiments/issue19-leads-live.mjs hero calc question
// Для остальных форм запустите после окончания 10-минутного окна лимита: contact dialog aside.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { SITE_URL, LEAD_TEST_PHONE } = process.env;
const cases = {
  hero: { type: 'zamer' },
  calc: { type: 'calc' },
  question: { type: 'question' },
  contact: { type: 'contact', route: 'index.php?route=information/contact' },
  dialog: { type: 'zamer', uid: 'dlg' },
  aside: { type: 'zamer', route: 'index.php?route=information/information&information_id=11', noJavaScript: true },
};
const selected = process.argv.slice(2);
const origin = new URL(SITE_URL);
assert.equal(origin.protocol, 'https:');
assert.ok(LEAD_TEST_PHONE, 'Укажите согласованный тестовый телефон в LEAD_TEST_PHONE.');
assert.ok(selected.length > 0 && selected.length <= 3 && new Set(selected).size === selected.length &&
  selected.every(name => Object.hasOwn(cases, name)), 'Укажите от одной до трёх разных форм.');

const browser = await chromium.launch();
try {
  for (const name of selected) {
    const { type, route, uid = name, noJavaScript = false } = cases[name];
    const context = await browser.newContext({ javaScriptEnabled: !noJavaScript, viewport: { width: 1440, height: 900 } });
    try {
      const page = await context.newPage();
      const url = new URL(route || '/', origin);
      url.searchParams.set('utm_source', 'qa_issue19');
      await page.goto(url.href, { waitUntil: 'load' });
      if (name === 'dialog') {
        await page.locator('header .np-lead-open:visible').first().click();
      }
      const phone = page.locator(`#np-${uid}-phone`);
      const form = page.locator('form[data-np-lead]').filter({ has: phone });
      assert.equal(await form.locator('input[name=form_id]').inputValue(), type);
      if (name === 'calc') await page.locator('#np-calc-area').fill('24');
      const submit = form.locator('button[type=submit]');
      if (!noJavaScript) {
        await submit.click();
        assert.match(await form.locator('[data-err=phone]').innerText(), /номер|телефон/i);
      }
      await phone.fill(LEAD_TEST_PHONE);
      await form.locator('textarea[name=comment]').fill(`ТЕСТ #19 (${name}). Не перезванивать.`);
      await form.locator('input[name=consent]').check();
      // Время заполнения менее трёх секунд помечается как спам.
      if (!noJavaScript) await new Promise(resolve => setTimeout(resolve, 4000));

      const [response] = await Promise.all([
        page.waitForResponse(response => response.request().method() === 'POST' &&
          new URL(response.url()).searchParams.get('route') === 'api/np/lead'),
        submit.click(),
      ]);
      if (noJavaScript) {
        assert.equal(response.status(), 303, name);
        await page.waitForURL(/route=api\/np\/lead\/thanks/);
        console.log(`${name}: HTTP 303, страница «Спасибо»`);
      } else {
        assert.equal(response.status(), 200, name);
        const body = await response.json();
        assert.ok(body.ok && Number.isInteger(body.id) && body.id > 0, name);
        if (name === 'calc') {
          assert.match(response.request().postData(), /name="calc_area"\r\n\r\n24\r\n/);
        }
        await form.locator('.np-form__status.is-ok').waitFor();
        console.log(`${name}: HTTP 200, заявка №${body.id}`);
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
