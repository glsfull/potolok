// Run in Playwright MCP with a synthetic phone and the staging credential broker.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith('https://naketano.ru/staging/')
      ? route.continue() : route.abort());
    const tab = await context.newPage();
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const board = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    board.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token,
      section: 'board', pipeline_id: String(fixture.pipeline) });
    step = 'synthetic board';
    await tab.goto(board.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('heading', { name: 'Канбан' }).waitFor();
    const create = tab.getByRole('link', { name: 'Новая сделка', exact: true });
    if (fixture.before) {
      if (await create.count()) throw new Error('Manual deal was already available');
      await tab.locator('#content .page-header').screenshot({
        path: 'docs/screenshots/issue-29-crm-intake-before.jpg', type: 'jpeg', quality: 81,
      });
      return { manualIntake: false };
    }

    step = 'create from an incoming call';
    await create.click();
    await tab.getByRole('heading', { name: 'Новая сделка' }).waitFor();
    const form = tab.locator('[data-crm-intake]');
    await form.getByLabel('Телефон клиента').fill(fixture.phone);
    await form.getByLabel('Имя клиента').fill('Тестовый контакт');
    await form.getByLabel('Источник').selectOption('phone');
    await form.getByLabel('Клиент подтвердил согласие', { exact: false }).check();
    await form.screenshot({ path: 'docs/screenshots/issue-29-crm-intake-after.jpg', type: 'jpeg', quality: 81 });
    const createURL = tab.url();
    await form.getByRole('button', { name: 'Сохранить сделку' }).click();
    await tab.getByRole('status').filter({ hasText: 'Сделка создана.' }).waitFor();
    const dealId = new URL(tab.url()).searchParams.get('deal_id');
    if (!dealId) throw new Error('No deal saved');

    step = 'match an open deal by normalized phone';
    await tab.goto(createURL, { waitUntil: 'domcontentloaded' });
    await form.getByLabel('Телефон клиента').fill(fixture.phone.replace('+7', '8 '));
    await form.getByLabel('Клиент подтвердил согласие', { exact: false }).check();
    await form.getByRole('button', { name: 'Сохранить сделку' }).click();
    await tab.getByRole('status').filter({ hasText: 'Открыта существующая сделка.' }).waitFor();
    if (new URL(tab.url()).searchParams.get('deal_id') !== dealId) throw new Error('Duplicate deal');
    return { manualIntake: true, repeatMatched: true, mobileWidth: 390 };
  } catch {
    throw new Error(`CRM intake check failed at ${step}`);
  } finally {
    await context.close();
  }
}
