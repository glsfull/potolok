// Verify the closed staging CRM using a synthetic lead and failed e-mail delivery.
async (page) => {
  const credentials = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!credentials.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await credentials.json();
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
    const url = params => {
      const target = new URL('index.php', admin.url.replace(/\/?$/, '/'));
      target.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token, ...params });
      return target.href;
    };
    const screenshot = (locator, suffix) => locator.screenshot({
      path: 'docs/screenshots/issue-29-lead-registry-' + suffix + '.jpg', type: 'jpeg', quality: 81,
    });

    step = 'navigation';
    await tab.goto(url({}), { waitUntil: 'domcontentloaded' });
    const registry = tab.getByRole('link', { name: 'Реестр заявок', exact: true });
    if (fixture.before) {
      if (await registry.count()) throw new Error('Registry is already deployed');
      await screenshot(tab.locator('#content .page-header'), 'before');
      return { registry: false };
    }

    step = 'registry filters';
    await registry.click();
    await tab.getByLabel('Источник (utm_source)').fill('f4-registry-291214');
    await tab.getByLabel('Тип заявки', { exact: true }).selectOption('callback');
    await tab.getByLabel('Статус доставки').selectOption('failed');
    await tab.getByLabel('Канал доставки').selectOption('email');
    await tab.getByLabel('Спам', { exact: true }).selectOption('0');
    await tab.getByRole('button', { name: 'Найти заявки' }).click();
    const row = tab.locator('[data-lead-registry] tbody tr');
    await row.first().waitFor();
    if (await row.count() !== 1 || !(await row.textContent()).includes('Ошибка доставки')) throw new Error('Unexpected filter result');

    step = 'filtered exports';
    const exportUrl = new URL(await tab.getByRole('button', { name: 'Скачать CSV' }).locator('..').getAttribute('action'), tab.url());
    const csv = await context.request.post(exportUrl.href, { form: { format: 'csv' } });
    const csvText = await csv.text();
    if (!csv.ok() || !csv.headers()['cache-control'].includes('no-store') || !csvText.includes('f4-registry-291214')
        || csvText.includes('F4 Registry Fixture') || csvText.split('\r\n').length !== 3) throw new Error('Incorrect CSV');
    const xlsx = await context.request.post(exportUrl.href, { form: { format: 'xlsx' } });
    if (!xlsx.ok() || (await xlsx.body()).subarray(0, 2).toString() !== 'PK') throw new Error('Incorrect XLSX');
    if ((await context.request.get(exportUrl.href)).status() !== 405) throw new Error('GET export accepted');

    step = 'detail and selective recovery';
    await row.getByRole('link', { name: '№' + fixture.lead, exact: true }).click();
    await tab.getByRole('link', { name: 'Сделка №' + fixture.deal, exact: true }).waitFor();
    await tab.getByText('F4 Registry comment', { exact: true }).waitFor();
    const table = tab.locator('[data-lead-delivery]');
    const email = table.getByRole('row').filter({ has: tab.getByRole('rowheader', { name: 'E-mail', exact: true }) });
    const telegram = table.getByRole('row').filter({ has: tab.getByRole('rowheader', { name: 'Telegram', exact: true }) });
    await telegram.getByText('Доставлено', { exact: true }).waitFor();
    await screenshot(table, 'failed');
    await email.getByRole('button', { name: 'Повторить отправку' }).click();
    await tab.getByRole('status').filter({ hasText: 'Канал снова в очереди.' }).waitFor();
    await email.getByText('В очереди', { exact: true }).waitFor();
    await telegram.getByText('Доставлено', { exact: true }).waitFor();
    await tab.locator('[data-lead-events]').getByText(/Возвращена в очередь · E-mail/).waitFor();
    await screenshot(table, 'after');
    const stale = await context.request.post(url({ section: 'lead', lead_id: fixture.lead }), { form: { queue_id: String(fixture.queue) } });
    if (stale.status() !== 409) throw new Error('Retry was accepted twice');
    return { registry: true, matches: 1, formats: ['csv', 'xlsx'], repeatedRetry: 409, mobileWidth: 390 };
  } catch {
    throw new Error('Lead registry check failed at ' + step);
  } finally {
    await context.close();
  }
}
