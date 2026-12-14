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
    const timeline = tab.getByRole('region', { name: 'Лента сделки' });
    if (fixture.before) {
      if (await timeline.count()) throw new Error('Timeline was already available');
      await tab.getByRole('region', { name: 'Лента смены этапов' }).screenshot({
        path: 'docs/screenshots/issue-29-crm-timeline-before.jpg', type: 'jpeg', quality: 81,
      });
      return { timeline: false };
    }

    step = 'view a call and a stage transition and add a comment';
    await timeline.locator('[data-crm-event="call"]').getByText('Входящий звонок').waitFor();
    await timeline.locator('[data-crm-event="stage"]').waitFor();
    const text = 'Проверили <размер> помещения.';
    await timeline.getByLabel('Комментарий').fill(text);
    const key = await timeline.locator('input[name="note_key"]').inputValue();
    await timeline.getByRole('button', { name: 'Добавить комментарий' }).click();
    const events = timeline.locator('[data-crm-event="note"]');
    await events.getByText(text, { exact: true }).waitFor();
    if (await events.locator('размер').count()) throw new Error('Comment is not literal text');
    const replay = await tab.request.post(deal.href, { form: { action: 'note', note: text, note_key: key }, maxRedirects: 0 });
    if (replay.status() !== 302) throw new Error('Expected idempotent retry to redirect');
    await tab.reload({ waitUntil: 'domcontentloaded' });
    if (await events.count() !== 1) throw new Error('Duplicate comment');
    await timeline.screenshot({ path: 'docs/screenshots/issue-29-crm-timeline-after.jpg', type: 'jpeg', quality: 81 });
    return { timeline: true, events: await timeline.locator('[data-crm-event]').count(), repeatedNote: 1, mobileWidth: 390 };
  } catch {
    throw new Error(`CRM timeline check failed at ${step}`);
  } finally {
    await context.close();
  }
}
