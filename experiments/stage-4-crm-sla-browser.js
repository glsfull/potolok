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
    const board = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    board.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token,
      section: 'board', pipeline_id: String(fixture.pipeline) });
    step = 'synthetic board';
    await tab.goto(board.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('heading', { name: 'Канбан' }).waitFor();
    const notification = tab.getByRole('link', { name: 'Есть просроченные первые звонки.' });
    if ((await notification.count()) !== Number(!fixture.before)) throw new Error('Unexpected call alert state');
    await tab.screenshot({ path: `docs/screenshots/issue-29-crm-sla-${fixture.before ? 'before' : 'after'}.jpg`,
      clip: { x: 0, y: 58, width: 390, height: 385 }, type: 'jpeg', quality: 82 });
    if (fixture.before) return { alertPresent: false };

    step = 'open first-call alert';
    await notification.click();
    await tab.getByRole('heading', { name: 'Просроченные первые звонки' }).waitFor();
    const alerts = tab.url();
    const deal = tab.getByRole('link', { name: `Сделка №${fixture.deal}`, exact: true });
    await deal.click();
    step = 'record call';
    await tab.getByRole('button', { name: 'Записать первый звонок' }).click();
    if (!(await tab.locator('[data-crm-first-call]').textContent()).includes('МСК')) throw new Error('No recorded call');
    step = 'confirm overdue alert cleared';
    await tab.goto(alerts, { waitUntil: 'domcontentloaded' });
    if (await deal.count()) throw new Error('Recorded call still listed');
    return { alertPresent: true, firstCallRecorded: true, cleared: true, width: 390 };
  } catch {
    throw new Error(`First-call SLA check failed at ${step}`);
  } finally {
    await context.close();
  }
}
