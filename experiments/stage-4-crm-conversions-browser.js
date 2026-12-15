// Run in Playwright MCP with a synthetic pipeline and the staging credential broker.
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
    const report = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    report.search = new URLSearchParams({
      route: 'extension/module/np_crm', user_token: token, section: 'reports',
      pipeline_id: String(fixture.pipeline), from: fixture.day, through: fixture.day,
    });
    step = 'synthetic report';
    await tab.goto(report.href, { waitUntil: 'domcontentloaded' });
    const form = tab.getByRole('form', { name: 'Выгрузка конверсий' });
    if (fixture.before) {
      if (await form.count()) throw new Error('Export already present');
      await tab.locator('#content > .container-fluid').screenshot({
        path: 'docs/screenshots/issue-29-crm-conversions-before.jpg', type: 'jpeg', quality: 82,
      });
      return { exportPresent: false };
    }
    await form.getByLabel('С', { exact: true }).fill(fixture.day);
    await form.getByLabel('По', { exact: true }).fill(fixture.day);
    await form.screenshot({ path: 'docs/screenshots/issue-29-crm-conversions-after.jpg', type: 'jpeg', quality: 82 });
    const action = await form.evaluate(node => node.action);
    const button = form.getByRole('button', { name: 'Скачать CSV для Метрики' });
    const exportRows = async (identifier, expected) => {
      await form.getByLabel('Идентификатор').selectOption(identifier);
      step = `download ${identifier}`;
      const [download] = await Promise.all([
        tab.waitForEvent('download'),
        button.click(),
      ]);
      if (download.suggestedFilename() !== `metrika-${identifier}.csv`) throw new Error('Invalid attachment response');
      step = `verify CSV for ${identifier}`;
      await download.delete();
      const fields = await form.evaluate(node => Object.fromEntries(new FormData(node)));
      const response = await tab.request.post(action, { form: fields });
      const noStore = Boolean(response.headers()['cache-control']?.includes('no-store'));
      const rows = (await response.text()).trim().split(/\r?\n/);
      step = `verify CSV for ${identifier} (${response.status()}, no-store ${noStore}, ${rows.length} lines)`;
      if (!response.ok() || !noStore || rows.join('\n') !== expected.join('\n')) {
        throw new Error('Unexpected CSV response');
      }
    };
    step = 'ClientID export';
    await exportRows('client_id', [
      'ClientId,Target,DateTime,Price,Currency',
      `700000000000000001,crm_contract,${fixture.contract},1500.10,RUB`,
      `700000000000000001,crm_paid,${fixture.paid},1500.10,RUB`,
    ]);
    step = 'yclid fallback export';
    await exportRows('yclid', [
      'yclid,Target,DateTime,Price,Currency',
      `700000000000000003,crm_paid,${fixture.paid},,`,
    ]);
    step = 'reject export via GET';
    if ((await tab.request.get(action)).status() !== 405) throw new Error('Export GET was not rejected');
    return { clientIdRows: 2, clickIdRows: 1, getStatus: 405 };
  } catch {
    throw new Error(`CRM conversion check failed at ${step}`);
  } finally {
    await context.close();
  }
}
