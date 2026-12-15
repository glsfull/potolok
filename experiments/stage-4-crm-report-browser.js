async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/report-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const context = await page.context().browser().newContext({
    viewport: { width: 1440, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  const tab = await context.newPage();
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith('https://naketano.ru/staging/')
      ? route.continue() : route.abort());
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    step = 'test deal';
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const crm = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    crm.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token });
    const deal = new URL(crm);
    deal.searchParams.set('section', 'deal');
    deal.searchParams.set('deal_id', String(fixture.open_deal));
    await tab.goto(deal.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('heading', { name: `Сделка №${fixture.open_deal}` }).waitFor();
    const card = tab.locator('#content dl').first();
    const call = tab.getByRole('button', { name: 'Записать первый звонок' });
    if (fixture.before) {
      if (await call.count()) throw new Error('First call action already available');
      await card.screenshot({path: 'docs/screenshots/issue-29-crm-first-call-before.jpg', type: 'jpeg', quality: 83});
      return 'Confirmed that the test deal had no first-call action';
    }
    const report = new URL(crm);
    report.searchParams.set('section', 'reports');
    report.searchParams.set('pipeline_id', String(fixture.pipeline));
    report.searchParams.set('from', '2026-11-30');
    report.searchParams.set('through', fixture.day);
    step = 'monthly revenues on a real report';
    await tab.goto(report.href, { waitUntil: 'domcontentloaded' });
    const months = tab.getByRole('table', { name: 'Оплаты по месяцам' });
    const rows = await months.locator('tbody tr').allTextContents();
    if (rows.length !== 2 || !rows[0].includes('11.2026-50,00 ₽') || !rows[1].includes('12.20261 000,00 ₽')) {
      throw new Error('Unexpected monthly revenues');
    }
    if (await tab.locator('[data-crm-revenue]').textContent() !== '950,00 ₽') throw new Error('Incorrect net revenue');
    await months.screenshot({path: 'docs/screenshots/issue-29-crm-revenue-months.jpg', type: 'jpeg', quality: 83});
    report.searchParams.set('from', fixture.day);
    await tab.goto(report.href, { waitUntil: 'domcontentloaded' });
    const body = tab.locator('#content > .container-fluid');
    if (!(await body.textContent()).includes('в среднем 15,0 рабочих мин')) throw new Error('Incorrect working time');
    await body.screenshot({path: 'docs/screenshots/issue-29-crm-report.jpg', type: 'jpeg', quality: 83});
    await tab.setViewportSize({width: 360, height: 900});
    const visits = body.getByRole('table').last();
    const fullyVisible = await visits.evaluate(table => {
      const {left, right} = table.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && table.scrollWidth <= table.clientWidth;
    });
    if (!fullyVisible) throw new Error('The visit report is clipped');
    await body.screenshot({path: 'docs/screenshots/issue-29-crm-report-mobile-after.jpg', type: 'jpeg', quality: 83});
    await tab.setViewportSize({width: 1440, height: 900});
    step = 'record first call once';
    await tab.goto(deal.href, { waitUntil: 'domcontentloaded' });
    await call.click();
    const value = tab.locator('[data-crm-first-call]');
    await value.waitFor();
    const firstCall = await value.textContent();
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} МСК$/.test(firstCall) || await call.count()) {
      throw new Error('The first call was not recorded');
    }
    await tab.reload({ waitUntil: 'domcontentloaded' });
    if (await value.textContent() !== firstCall) throw new Error('Time changed after reload');
    await card.screenshot({path: 'docs/screenshots/issue-29-crm-first-call-after.jpg', type: 'jpeg', quality: 83});
    return 'Verified two months of net revenue and one persisted first call on the synthetic deal';
  } catch {
    throw new Error(`CRM report browser check failed at ${step}`);
  } finally {
    await context.close();
  }
}
