// Use the staging credential broker. Clear the synthetic contacts and audit rows after the run.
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
    const session = new URL(tab.url()).searchParams.get('user_token');
    if (!session) throw new Error('No ocStore session');
    const crm = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    crm.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: session });
    await tab.goto(crm.href, { waitUntil: 'domcontentloaded' });
    const entry = tab.getByRole('link', { name: 'Импорт контактов', exact: true });
    if (fixture.before) {
      if (await entry.count()) throw new Error('Import already available');
      await tab.locator('#content .page-header').screenshot({
        path: 'docs/screenshots/issue-29-crm-contacts-before.jpg', type: 'jpeg', quality: 81,
      });
      return { contactImport: false };
    }

    await entry.click();
    const upload = tab.getByLabel('CSV с контактами');
    const heading = 'phone,name,email,consent_version,consent_at_utc\r\n';
    const valid = '8 (999) 000-29-40,"F4 CSV, 291214",f4-csv@example.invalid,2026-12-01,2026-12-01 10:00:00\r\n'
      + '+79990002941,F4 CSV 291214,,,\r\n';
    const extra = '+79990002942,F4 CSV rollback,,,\r\n+79990002943,F4 CSV malformed,no-email,,\r\n';
    async function importCsv(rows) {
      await upload.setInputFiles({ name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFF' + heading + rows) });
      const [response] = await Promise.all([
        tab.waitForResponse(item => item.request().method() === 'POST' && item.url().includes('section=contacts_import')),
        tab.getByRole('button', { name: 'Импортировать', exact: true }).click(),
      ]);
      return response.status();
    }

    step = 'validate before writing';
    const invalidStatus = await importCsv(extra);
    step = 'validate before writing, HTTP ' + invalidStatus;
    if (invalidStatus !== 422) throw new Error('Malformed row accepted');
    await tab.getByRole('alert').waitFor({ timeout: 5000 });
    const alert = await tab.getByRole('alert').textContent();
    if (!alert.includes('Строка 3.')) {
      step = 'CSV error: ' + (alert.includes('Загрузите файл') ? 'upload' : alert.includes('заголовок') ? 'header' : 'row');
      throw new Error('Wrong validation error');
    }

    step = 'import and repeat';
    if (await importCsv(valid) !== 302) throw new Error('Valid contacts rejected');
    await tab.getByRole('status').filter({ hasText: 'Добавлено контактов — 2. Уже было в CRM — 0.' }).waitFor();
    await tab.locator('#content .container-fluid').last().screenshot({
      path: 'docs/screenshots/issue-29-crm-contacts-after.jpg', type: 'jpeg', quality: 81,
    });
    if (await importCsv(valid) !== 302) throw new Error('Valid repeat rejected');
    await tab.getByRole('status').filter({ hasText: 'Добавлено контактов — 0. Уже было в CRM — 2.' }).waitFor();
    return { contactImport: true, added: 2, priorOnRetry: 2, validation: 422, mobileWidth: 390 };
  } catch {
    throw new Error('CRM contacts check failed at ' + step);
  } finally {
    await context.close();
  }
}
