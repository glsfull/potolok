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
    const url = id => {
      const target = new URL('index.php', admin.url.replace(/\/?$/, '/'));
      target.search = new URLSearchParams({
        route: 'extension/module/np_crm', user_token: token, section: 'deal', deal_id: id,
      });
      return target.href;
    };
    return { tab, url, context };
  };
  const capture = (element, suffix) => element.screenshot({
    path: 'docs/screenshots/issue-29-crm-payments-' + suffix + '.jpg', type: 'jpeg', quality: 83,
  });
  const submit = (tab, button) => Promise.all([
    tab.waitForNavigation({waitUntil: 'domcontentloaded'}), button.click(),
  ]);
  let step = 'accounting login';
  try {
    const accountant = await login(fixture.roles.accountant, 1440);
    const { tab } = accountant;
    const first = fixture.deals[0].id;
    await tab.goto(accountant.url(first), {waitUntil: 'domcontentloaded'});
    if (fixture.mode === 'before') {
      if (await tab.locator('#np-crm-payments').count()) throw new Error('The payment section already exists');
      await capture(tab.locator('#content .container-fluid').last(), 'before');
      return { paymentSection: false };
    }
    const manager = await login(fixture.roles.manager, 390);
    step = 'manager read only';
    await manager.tab.goto(manager.url(first), {waitUntil: 'domcontentloaded'});
    await manager.tab.locator('#np-crm-payments').waitFor();
    if (await manager.tab.locator('#payment-amount').count()) throw new Error('Manager received a payment form');
    const denied = await manager.context.request.post(manager.url(first), {
      form: {action: 'payment', kind: 'prepay', status: 'paid', method: 'cash', amount: '1.00',
        request_key: '00000000000000000000000000000001'},
    });
    if (denied.status() !== 422) throw new Error('Manager was allowed to post a payment');
    const add = async (amount, kind, status = 'paid') => {
      await tab.locator('#payment-kind').selectOption(kind);
      await tab.locator('#payment-amount').fill(amount);
      await tab.locator('#payment-method').selectOption('bank');
      await tab.locator('#payment-status').selectOption(status);
      if (status === 'planned') await tab.locator('#payment-due').fill('2027-01-19');
      await submit(tab, tab.getByRole('button', {name: 'Добавить платёж'}));
    };
    const displayed = async (selector, expected) => {
      if ((await tab.locator(selector).textContent()).trim() !== expected) throw new Error('Unexpected amount or stage');
    };
    for (const { id, amount } of fixture.deals) {
      step = 'partial payment and installment';
      await tab.goto(accountant.url(id), {waitUntil: 'domcontentloaded'});
      const key = await tab.locator('input[name="request_key"]').inputValue();
      await add('0.10', 'prepay');
      const replay = await accountant.context.request.post(accountant.url(id), {
        form: {action: 'payment', request_key: key, kind: 'prepay', status: 'paid', method: 'bank', amount: '0.10'},
      });
      if (!replay.ok()) throw new Error('A repeated submission failed');
      const installment = ((Math.round(Number(amount) * 100) - 10) / 100).toFixed(2);
      await add(installment, 'installment', 'planned');
      await displayed('[data-crm-paid]', '0.10 ₽');
      await displayed('[data-crm-balance]', installment + ' ₽');
      if (id === first) await capture(tab.locator('#np-crm-payments'), 'planned');
      await submit(tab, tab.getByRole('button', {name: 'Провести', exact: true}));
      await displayed('[data-crm-paid]', amount + ' ₽');
      await displayed('[data-crm-balance]', '0.00 ₽');
      await displayed('#content dt:text-is("Этап") + dd', 'Оплачено');
      if (await tab.locator('[data-crm-payment]').count() !== 2) throw new Error('Duplicate payment');
    }
    step = 'closed deal and refund';
    await capture(tab.locator('#content .container-fluid').last(), 'paid');
    await add('0.01', 'refund');
    await displayed('[data-crm-balance]', '0.01 ₽');
    await displayed('#content dt:text-is("Этап") + dd', 'Итоговая проверка');
    await manager.tab.goto(manager.url(first), {waitUntil: 'domcontentloaded'});
    if (await manager.tab.evaluate(() => document.documentElement.scrollWidth) !== 390) {
      throw new Error('Payments overflow the mobile deal');
    }
    return { dealsClosed: fixture.deals.length, refundReopened: true, managerWrite: denied.status(), mobileWidth: 390 };
  } catch (error) {
    throw new Error('CRM payment check failed at ' + step + ' (' + error.name + ')');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}
