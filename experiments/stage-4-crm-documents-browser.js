async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const browser = page.context().browser();
  const contexts = [];
  const login = async (account, width) => {
    const context = await browser.newContext({
      viewport: { width, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
    });
    contexts.push(context);
    await context.route('**/*', entry => entry.request().url().startsWith('https://naketano.ru/staging/')
      ? entry.continue() : entry.abort());
    const tab = await context.newPage();
    await tab.goto(admin.url, {waitUntil: 'domcontentloaded'});
    await tab.locator('input[name="username"]').fill(account.username);
    await tab.locator('input[name="password"]').fill(account.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const url = parameters => {
      const target = new URL('index.php', admin.url.replace(/\/?$/, '/'));
      target.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token, ...parameters });
      return target.href;
    };
    const open = parameters => tab.goto(url(parameters), {waitUntil: 'domcontentloaded'});
    return { tab, url, open, context };
  };
  const capture = (element, suffix) => element.screenshot({
    path: 'docs/screenshots/issue-29-crm-documents-' + suffix + '.jpg', type: 'jpeg', quality: 83,
  });
  const submit = (tab, button) => Promise.all([
    tab.waitForNavigation({waitUntil: 'domcontentloaded'}), button.click(),
  ]);
  let step = 'admin login';
  try {
    const operator = await login(admin, 1440);
    const [first, second] = fixture.deals;
    const deal = id => ({section: 'deal', deal_id: id});
    if (fixture.mode === 'before') {
      await operator.open(deal(first));
      if (await operator.tab.locator('#np-crm-documents').count()) throw new Error('The document section already exists');
      await capture(operator.tab.locator('#np-crm-payments'), 'before');
      return { documentSection: false };
    }
    const settings = {section: 'document_settings'};
    await operator.open(settings);
    step = 'synthetic company setting';
    const fields = {
      name: 'Синтетический исполнитель F4', inn: '0000000000', kpp: '000000000', ogrn: '0000000000000',
      address: 'Синтетический юридический адрес F4', bank: 'Синтетические банковские реквизиты F4',
      contract_terms: 'Синтетические условия договора F4. Для проверки печатной формы.',
      act_terms: 'Синтетический акт F4. Для проверки печатной формы.',
    };
    if (await operator.tab.locator('#seller-name').inputValue()) throw new Error('Document settings are occupied');
    for (const [field, value] of Object.entries(fields)) await operator.tab.locator('#seller-' + field).fill(value);
    await submit(operator.tab, operator.tab.getByRole('button', {name: 'Сохранить реквизиты'}));
    await operator.tab.getByText('Настройки документов сохранены.').waitFor();
    const manager = await login(fixture.roles.manager, 1440);
    const accountant = await login(fixture.roles.accountant, 390);
    const customer = 'Синтетический заказчик F4';
    const create = async (actor, id, type, editLine = false) => {
      const { tab } = actor;
      await actor.open(deal(id));
      await tab.getByText('Создать PDF', {exact: true}).click();
      await tab.locator('#document-type').selectOption(type);
      await tab.locator('#document-customer').fill(customer);
      if (editLine) {
        await tab.getByRole('button', {name: 'Добавить позицию'}).click();
        await tab.locator('[name="items[0][unitPrice]"]').fill('45.05');
        await tab.locator('[name="items[2][title]"]').fill('Дополнительные работы');
        await tab.locator('[name="items[2][qty]"]').fill('1');
        await tab.locator('[name="items[2][unitPrice]"]').fill('10');
      }
      const form = tab.locator('[data-crm-document-form]');
      const inputs = await form.evaluate(element => Object.fromEntries(new FormData(element)));
      const [response] = await submit(tab, tab.getByRole('button', {name: 'Создать документ'}));
      if (!response.ok()) throw new Error('Document form returned ' + response.status());
      await tab.getByText('PDF создан.').waitFor();
      const row = tab.locator('[data-crm-document]').first();
      const link = row.getByRole('link');
      const docId = new URL(await link.getAttribute('href'), tab.url()).searchParams.get('document_id');
      const number = (await link.textContent()).trim().split(' № ').at(-1);
      const file = await actor.context.request.get(actor.url({...deal(id), document_id: docId}));
      if (file.status() !== 200 || file.headers()['content-type'] !== 'application/pdf'
        || !file.headers()['cache-control']?.includes('no-store') || (await file.body()).subarray(0, 5).toString() !== '%PDF-') {
        throw new Error('Expected private download of a valid PDF');
      }
      return { docId, number, inputs };
    };
    step = 'estimate';
    const estimate = await create(manager, first, 'estimate', true);
    const repeat = await manager.context.request.post(manager.url(deal(first)), {form: estimate.inputs});
    if (!repeat.ok()) throw new Error('Document retry failed');
    await manager.open(deal(first));
    if (await manager.tab.locator('[data-crm-document]').count() !== 1) throw new Error('PDF generation was duplicated');
    step = 'contract';
    const contract = await create(manager, first, 'contract');
    await submit(manager.tab, manager.tab.locator('[data-crm-document]').first().getByRole('button', {name: 'Подписан'}));
    if (!(await manager.tab.locator('[data-crm-document]').first().textContent()).includes('Подписан')) throw new Error('Contract status did not change');
    step = 'act and invoice';
    await create(accountant, first, 'act');
    await create(accountant, first, 'invoice');
    const restricted = await accountant.context.request.get(accountant.url({...deal(first), document_id: contract.docId}));
    if (restricted.status() !== 404) throw new Error('Accounting received a restricted contract');
    step = 'separate deal and sequence';
    const next = await create(operator, second, 'estimate');
    const sequence = value => Number(value.split('-').at(-1));
    if (sequence(next.number) !== sequence(estimate.number) + 1) throw new Error('Document number was not consecutive across deals');
    const foreign = await manager.context.request.get(manager.url({...deal(second), document_id: next.docId}));
    if (foreign.status() !== 404) throw new Error('Manager received a PDF for another deal');
    await manager.open(deal(first));
    await capture(manager.tab.locator('#np-crm-documents'), 'after');
    await accountant.open(deal(first));
    if (await accountant.tab.evaluate(() => document.documentElement.scrollWidth) !== 390) {
      throw new Error('Document list overflows on mobile');
    }
    await capture(accountant.tab.locator('#np-crm-documents'), 'accountant');
    return { pdfs: 5, consecutiveEstimateNumbers: true, restricted: restricted.status(), foreign: foreign.status(), mobileWidth: 390 };
  } catch (error) {
    throw new Error('CRM document check failed at ' + step + ' (' + error.name + ')');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}
