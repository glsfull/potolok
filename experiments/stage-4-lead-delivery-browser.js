// Run on the closed staging site using the local credentials broker.
// Back up the staging mail and Telegram settings before running and restore them afterward.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const base = 'https://naketano.ru/staging/';
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const tab = await context.newPage();
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const screen = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    screen.search = new URLSearchParams({ route: 'extension/module/np_telegram', user_token: token });
    await tab.goto(screen.href, { waitUntil: 'domcontentloaded' });
    const panel = tab.locator('#content .panel-body');
    const mail = tab.locator('#input-email');
    const chats = tab.locator('#input-chat');
    await mail.waitFor();
    if (fixture.before) {
      if (await tab.locator('textarea#input-email').count()) throw new Error('Multiple recipients already supported');
      await panel.screenshot({ path: 'docs/screenshots/issue-29-lead-delivery-before.jpg', type: 'jpeg', quality: 81,
        mask: [mail, chats, tab.locator('#input-token')] });
      return { multipleRecipients: false };
    }

    step = 'registry link';
    const registry = new URL(screen);
    registry.searchParams.set('route', 'extension/module/np_crm');
    registry.searchParams.set('section', 'leads');
    await tab.goto(registry.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('link', { name: 'Настройки доставки', exact: true }).click();

    const save = tab.getByRole('button', { name: 'Сохранить', exact: true });
    const post = async (control) => {
      const [response] = await Promise.all([
        tab.waitForResponse(item => item.request().method() === 'POST' && item.url().includes('np_telegram')),
        control.click(),
      ]);
      return response.status();
    };

    step = 'reject unrecognized type';
    const addresses = 'f4-first@example.invalid\nf4-second@example.invalid';
    await tab.locator('#input-email-status').uncheck();
    await tab.locator('#input-status').uncheck();
    await mail.fill(addresses);
    await chats.fill('-100456 | unexpected');
    if (await post(save) !== 422) throw new Error('Invalid chat filter was accepted');
    await tab.locator('.alert-danger').filter({ hasText: 'идентификаторов чатов' }).waitFor();

    step = 'save isolated settings';
    const destinations = '-100456 | calc, zamer\n-100789';
    await tab.locator('#input-email-status').uncheck();
    await tab.locator('#input-status').uncheck();
    await mail.fill(addresses);
    await chats.fill(destinations);
    await tab.locator('#input-email-subject').fill('Стенд F4 · {{subject}}');
    await tab.locator('#input-email-template').fill('Синтетическое уведомление\n{{message}}');
    if (await post(save) !== 302) throw new Error('Valid recipients were rejected');
    await tab.locator('.alert-success').waitFor();
    if (await mail.inputValue() !== addresses || await chats.inputValue() !== destinations
        || await tab.locator('#input-email-subject').inputValue() !== 'Стенд F4 · {{subject}}'
        || await tab.locator('#input-email-status').isChecked() || await tab.locator('#input-status').isChecked()
        || await tab.locator('#input-token').inputValue()) throw new Error('Settings changed on reload');
    await panel.screenshot({ path: 'docs/screenshots/issue-29-lead-delivery-after.jpg', type: 'jpeg', quality: 81 });

    step = 'disabled test controls';
    const statuses = [];
    for (const name of ['Отправить тестовое письмо', 'Отправить тест в Telegram']) {
      statuses.push(await post(tab.getByRole('button', { name, exact: true })));
      await tab.locator('.alert-danger').filter({ hasText: 'перед тестом' }).waitFor();
    }
    if (statuses.some(status => status !== 422)) throw new Error('Disabled channel accepted a test');
    return { multipleRecipients: true, emailAddresses: 2, chatIds: 2, invalidFilter: 422, disabledTests: statuses, mobileWidth: 390 };
  } catch {
    throw new Error('Lead delivery check failed at ' + step);
  } finally {
    await context.close();
  }
}
