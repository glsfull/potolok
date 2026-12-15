// Use the local staging broker with an isolated fixture. Run #before, #enable and #after with fresh grants.
async page => {
  const phase = new URL(page.url()).hash.slice(1);
  if (!['before', 'enable', 'after'].includes(phase)) throw new Error('Choose a staging retention check');
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin },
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
    const url = params => {
      const target = new URL('index.php', admin.url.replace(/\/?$/, '/'));
      target.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token, ...params });
      return target.href;
    };
    const privacy = url({ section: 'privacy' });
    step = 'open privacy settings';
    await tab.goto(privacy, { waitUntil: 'domcontentloaded' });
    const status = tab.getByLabel('Автоматическое обезличивание');
    if (phase === 'before') {
      if (await status.count()) throw new Error('Retention setting already present');
      await tab.locator('form').filter({ has: tab.getByLabel('Телефон контакта') }).screenshot({
        path: 'docs/screenshots/issue-29-lead-retention-before.jpg', type: 'jpeg', quality: 81,
      });
      return { retention: false };
    }

    if (phase === 'enable') {
      step = 'enable policy with confirmation';
      if (await status.inputValue() !== '0') throw new Error('Retention was already enabled');
      await tab.getByText('Заявки с истёкшим сроком хранения — 2.', { exact: true }).waitFor();
      const unconfirmed = await context.request.post(privacy, { form: { action: 'retention', retention_status: '1' } });
      if (unconfirmed.status() !== 422) throw new Error('Confirmation was bypassed');
      await status.selectOption('1');
      await tab.getByRole('checkbox', { name: /Подтверждаю включение обезличивания/ }).check();
      await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await tab.getByRole('status').filter({ hasText: 'Настройка срока хранения сохранена.' }).waitFor();
      if (await status.inputValue() !== '1') throw new Error('Policy was not activated');
      return { retention: true, confirmation: 422 };
    }

    step = 'confirm expired inquiry was anonymized';
    await tab.getByText('Заявки с истёкшим сроком хранения — 1.', { exact: true }).waitFor();
    await status.locator('xpath=ancestor::form').screenshot({
      path: 'docs/screenshots/issue-29-lead-retention-after.jpg', type: 'jpeg', quality: 81,
    });
    await tab.goto(url({ section: 'lead', lead_id: String(fixture.expired) }), { waitUntil: 'domcontentloaded' });
    await tab.getByText('Данные клиента обезличены.', { exact: true }).waitFor();
    await tab.goto(url({ section: 'lead', lead_id: String(fixture.current) }), { waitUntil: 'domcontentloaded' });
    await tab.getByText(fixture.marker, { exact: true }).waitFor();

    step = 'restore inactive policy';
    await tab.goto(privacy, { waitUntil: 'domcontentloaded' });
    await status.selectOption('0');
    await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await tab.getByRole('status').filter({ hasText: 'Настройка срока хранения сохранена.' }).waitFor();
    if (await status.inputValue() !== '0') throw new Error('Policy was not restored');
    return { anonymized: true, current: true, legacyFile: true, enabledAfterTest: false, mobileWidth: 390 };
  } catch {
    throw new Error('CRM retention check failed at ' + step);
  } finally {
    await context.close();
  }
}
