// Run in Playwright MCP with a synthetic open deal and the staging credential broker.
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
    const deal = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    deal.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token,
      section: 'deal', deal_id: String(fixture.deal) });
    step = 'synthetic deal';
    await tab.goto(deal.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('heading', { name: `Сделка №${fixture.deal}` }).waitFor();
    const tasksLink = tab.getByRole('link', { name: 'Задачи', exact: true });
    if (fixture.before) {
      if (await tasksLink.count()) throw new Error('Tasks were already available');
      await tab.locator('#content .page-header').screenshot({
        path: 'docs/screenshots/issue-29-crm-tasks-before.jpg', type: 'jpeg', quality: 81,
      });
      return { tasks: false };
    }

    step = 'create payment task';
    const tasks = tab.getByRole('region', { name: 'Задачи сделки' });
    const report = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    const overdue = report.format(new Date(Date.now() - 600000)).replace(' ', 'T');
    await tasks.getByLabel('Тип задачи').selectOption('payment');
    await tasks.getByLabel('Срок, МСК').fill(overdue);
    await tasks.getByRole('button', { name: 'Создать задачу' }).click();
    await tab.getByRole('status').filter({ hasText: 'Задача сохранена.' }).waitFor();
    const payment = tasks.locator('[data-crm-task="payment"]');
    await payment.getByText('Просрочено', { exact: true }).waitFor();
    if (!(await payment.getAttribute('class')).includes('list-group-item-danger')) throw new Error('No overdue styling');
    await tasks.screenshot({ path: 'docs/screenshots/issue-29-crm-tasks-after.jpg', type: 'jpeg', quality: 81 });

    step = 'check dashboard and complete the task';
    await tasksLink.click();
    await tab.getByRole('heading', { name: 'Задачи CRM' }).waitFor();
    const result = tab.locator('[data-crm-task="payment"]').filter({ hasText: `Сделка №${fixture.deal}` });
    await result.getByText('Просрочено', { exact: true }).waitFor();
    await result.getByRole('link', { name: `Сделка №${fixture.deal}`, exact: true }).click();
    await payment.getByRole('button', { name: 'Выполнено', exact: true }).click();
    await payment.getByText('Выполнено', { exact: true }).waitFor();
    const paymentClass = await payment.getAttribute('class');
    if (paymentClass.includes('list-group-item-danger')) throw new Error('Completed task remains overdue');
    return { tasks: true, overdue: true, completed: true, mobileWidth: 390 };
  } catch {
    throw new Error(`CRM tasks check failed at ${step}`);
  } finally {
    await context.close();
  }
}
