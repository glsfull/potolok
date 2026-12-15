// Use a synthetic contact with two deals and private attachments on the closed staging server.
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
    const url = params => {
      const target = new URL('index.php', admin.url.replace(/\/?$/, '/'));
      target.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token, ...params });
      return target.href;
    };
    const deal = { section: 'deal', deal_id: fixture.deal };
    const pdf = url({ ...deal, document_id: fixture.document });
    const photo = url({ section: 'visit', task_id: fixture.visit, photo: '1' });
    const open = params => tab.goto(url(params), { waitUntil: 'domcontentloaded' });
    const capture = suffix => tab.locator('#content dl').first().screenshot({
      path: 'docs/screenshots/issue-29-crm-privacy-' + suffix + '.jpg', type: 'jpeg', quality: 81,
    });

    step = 'fixture before erasure';
    await open(deal);
    await tab.getByText('F4 Privacy Fixture 291214', { exact: true }).waitFor();
    if ((await context.request.get(pdf)).status() !== 200 || (await context.request.get(photo)).status() !== 200) {
      throw new Error('Attachments were already inaccessible');
    }
    const erase = tab.getByRole('link', { name: 'Обезличивание контакта', exact: true });
    if (fixture.before) {
      if (await erase.count()) throw new Error('Erasure already deployed');
      await capture('before');
      return { anonymization: false };
    }

    step = 'explicit confirmation';
    await erase.click();
    await tab.getByRole('button', { name: 'Обезличить контакт' }).waitFor();
    const unconfirmed = await context.request.post(url({ section: 'privacy' }), {
      form: { action: 'erase', contact_id: String(fixture.contact) },
    });
    if (unconfirmed.status() !== 422) throw new Error('Confirmation was bypassed');
    await tab.getByRole('checkbox', { name: 'Подтверждаю запрос субъекта на обезличивание' }).check();
    await tab.getByRole('button', { name: 'Обезличить контакт' }).click();
    await tab.getByRole('status').filter({ hasText: /^Контакт обезличен\.$/ }).waitFor();

    step = 'archive, payments and attachments';
    await open(deal);
    await tab.getByText('Данные клиента обезличены.', { exact: true }).waitFor();
    if (await tab.getByText(/F4 Priv|f4-privacy@/).count() || !(await tab.locator('[data-crm-paid]').textContent()).includes('654.32')) {
      throw new Error('Personal data or changed payment balance');
    }
    await capture('after');
    await open({ ...deal, deal_id: fixture.otherDeal });
    await tab.getByText('Данные клиента обезличены.', { exact: true }).waitFor();
    const archivedWrite = await context.request.post(url(deal), { form: { action: 'first_call' } });
    const pdfStatus = (await context.request.get(pdf)).status();
    const photoStatus = (await context.request.get(photo)).status();
    if (archivedWrite.status() !== 409 || pdfStatus !== 404 || photoStatus !== 404) throw new Error('Archived data is still mutable or accessible');

    step = 'contact search after removal';
    await open({ section: 'privacy' });
    await tab.getByLabel('Телефон контакта').fill('+79990002945');
    await tab.getByRole('button', { name: 'Найти контакт' }).click();
    await tab.getByRole('alert').filter({ hasText: 'Активный контакт не найден.' }).waitFor();
    return { anonymization: true, deals: 2, archivedWrite: 409, confirmation: 422, pdfStatus, photoStatus, mobileWidth: 390 };
  } catch {
    throw new Error('CRM anonymization check failed at ' + step);
  } finally {
    await context.close();
  }
}
