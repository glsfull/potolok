// Run in Playwright MCP after starting stage-4-browser-auth.py.
async (page) => {
  const credentials = await (await page.context().request.post('http://127.0.0.1:25291/basic-auth')).json();
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const results = [];
  let script;
  for (const width of [360, 1440]) {
    const context = await page.context().browser().newContext({
      httpCredentials: { ...credentials, origin }, viewport: { width, height: 800 },
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
      const browser = await context.newPage();
      await browser.goto(`${base}kontakty/?utm_source=stage4`, { waitUntil: 'domcontentloaded' });
      const consent = browser.getByRole('button', { name: 'Только необходимые', exact: true });
      await consent.click();
      await consent.waitFor({ state: 'hidden' });
      const bar = browser.getByRole('navigation', { name: 'Быстрые действия' });
      const menu = bar.getByText('Написать', { exact: true });
      await menu.click();
      const links = await bar.locator('.np-contact-link').allTextContents();
      if (links.join(',') !== 'Telegram,WhatsApp,Позвонить') throw new Error('Invalid contact options');
      const href = await bar.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
      if (!new URL(href).searchParams.get('text').endsWith(`${base}kontakty/`)) {
        throw new Error('Expected the current page address in WhatsApp');
      }
      if (width === 360) {
        const calculator = bar.getByRole('link', { name: 'Рассчитать' });
        if (await calculator.getAttribute('href') !== `${base}#calc`) throw new Error('Calculator link unavailable');
        await browser.screenshot({
          path: 'docs/screenshots/issue-29-contacts-after.jpg', type: 'jpeg', quality: 78, animations: 'disabled',
        });
      }
      await menu.press('Escape');
      if (await bar.locator('details[open]').count()) throw new Error('Escape did not close the menu');
      await browser.evaluate(() => {
        window.np_ym_id = 1;
        window.testGoals = [];
        window.ym = (id, method, name) => window.testGoals.push(name);
        document.addEventListener('click', event => {
          if (event.target.closest('a')) event.preventDefault();
        });
      });
      await menu.click();
      await bar.getByRole('link', { name: 'Telegram' }).click();
      if (!(await browser.evaluate(() => window.testGoals.includes('click_tg')))) throw new Error('Missing messenger goal');
      await browser.goto(base, { waitUntil: 'domcontentloaded' });
      if (await browser.getByRole('navigation', { name: 'Быстрые действия' }).count() !== 1) {
        throw new Error('Expected one quick-action bar on the home page');
      }
      script ||= await (await context.request.get(`${base}catalog/view/theme/potolki/javascript/contacts.js`)).text();
      results.push(width);
    } finally {
      await context.close();
    }
  }

  const mock = await page.context().browser().newContext();
  try {
    let loads = 0;
    await mock.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'code.jivosite.com') {
        loads++;
        return route.fulfill({
          contentType: 'text/javascript',
          body: 'window.jivo_api = { open() { document.title = "chat opened"; } }; window.jivo_onLoadCallback();',
        });
      }
      if (url.hostname !== 'example.test') return route.abort();
      if (url.pathname === '/contacts.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      const accepted = url.pathname === '/accepted';
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
        <!doctype html>
        <meta charset="utf-8">
        <details class="np-home-actions__contact" open>
          <summary>Написать</summary>
          <button data-np-chat${accepted ? ' data-widget="Test123456"' : ''}>Онлайн-чат</button>
          <p data-np-chat-status hidden role="status"></p>
        </details>
        <footer><button data-np-cookie-settings onclick="document.title = 'settings'">Настройки</button></footer>
        <script type="module" src="/contacts.js"></script>` });
    });
    const browser = await mock.newPage();
    await browser.clock.install();
    await browser.goto('https://example.test/denied');
    await browser.getByRole('button', { name: 'Онлайн-чат' }).click();
    await browser.clock.fastForward(16000);
    if (loads || await browser.title() !== 'settings') throw new Error('Denied chat loaded a script');
    await browser.goto('https://example.test/accepted');
    await browser.clock.fastForward(14000);
    if (loads) throw new Error('Chat loaded before the idle delay');
    await browser.clock.fastForward(1500);
    await browser.waitForFunction(() => window.jivo_api);
    await browser.getByRole('button', { name: 'Онлайн-чат' }).click();
    if (loads !== 1 || await browser.title() !== 'chat opened') throw new Error('Expected one load and an opened chat');
  } finally {
    await mock.close();
  }
  return { widths: results, chat: 'no request before consent, one mocked request after idle delay' };
}
