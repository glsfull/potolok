// Use the local staging credentials broker with a before or synthetic callback fixture.
async page => {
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
    const login = async target => {
      await tab.goto(target, { waitUntil: 'domcontentloaded' });
      await tab.locator('input[name="username"]').fill(admin.username);
      await tab.locator('input[name="password"]').fill(admin.password);
      await tab.locator('button[type="submit"]').click();
      return new URL(tab.url());
    };
    const target = await login(admin.url);
    if (!target.searchParams.has('user_token')) throw new Error('No ocStore session');
    target.searchParams.set('route', 'extension/module/np_telegram');
    await tab.goto(target.href, { waitUntil: 'domcontentloaded' });
    const panel = tab.locator('#lead-telegram-bot');
    if (!fixture.perform) {
      if (await panel.count()) throw new Error('Bot actions already present');
      await tab.locator('#form-np-telegram').screenshot({
        path: 'docs/screenshots/issue-29-telegram-before.jpg', type: 'jpeg', quality: 81,
      });
      return { botCommands: false };
    }

    step = 'verify bindings panel';
    await panel.getByText('Команды Telegram и сотрудники CRM', { exact: true }).waitFor();
    await panel.locator('[name^="telegram_staff"]').evaluateAll(fields => {
      fields.forEach(field => { field.labels[0].textContent = 'Тестовый сотрудник CRM'; field.value = ''; });
    });
    await panel.screenshot({ path: 'docs/screenshots/issue-29-telegram-after.jpg', type: 'jpeg', quality: 81 });

    step = 'verify webhook boundaries';
    const endpoint = base + 'index.php?route=api/np/telegram';
    const authorization = { 'X-Telegram-Bot-Api-Secret-Token': fixture.secret };
    const user = { id: 51000200, is_bot: false };
    const update = { message: { text: '/start', chat: { id: user.id, type: 'private' }, from: user } };
    const [method, denied, start, malformed, tooLarge, disabled] = await Promise.all([
      context.request.get(endpoint),
      context.request.post(endpoint, { data: update }),
      context.request.post(endpoint, { data: update, headers: authorization }),
      context.request.post(endpoint, { data: '{', headers: authorization }),
      context.request.post(endpoint, { data: 'x'.repeat(65537), headers: authorization }),
      context.request.post(endpoint, { headers: authorization, data: { callback_query: {
        id: 'test-1', data: `np-claim:${fixture.lead}`, from: user,
        message: { message_id: fixture.message, chat: { id: fixture.chat } },
      } } }),
    ]);
    const reply = await start.json();
    const callback = await disabled.json();
    if (method.status() !== 405 || denied.status() !== 403 || start.status() !== 200 || malformed.status() !== 400
      || tooLarge.status() !== 413 || disabled.status() !== 200 || !start.headers()['cache-control'].includes('no-store')
      || reply.method !== 'sendMessage' || reply.chat_id !== String(user.id) || !reply.text.includes('Ваш Telegram ID')
      || callback.method !== 'answerCallbackQuery' || callback.text !== 'Действие недоступно.') {
      throw new Error('Webhook contract failed');
    }

    step = 'follow the CRM link through authentication';
    const dealUrl = new URL(target);
    dealUrl.search = new URLSearchParams({
      route: 'extension/module/np_crm', section: 'deal', deal_id: String(fixture.deal),
    });
    await context.clearCookies();
    const deal = await login(dealUrl.href);
    if (deal.searchParams.get('deal_id') !== String(fixture.deal)
      || deal.searchParams.get('section') !== 'deal'
      || !deal.searchParams.has('user_token')) throw new Error('CRM link lost after login');
    return { botCommands: true, start: 200, method: 405, noSecret: 403, malformed: 400,
      oversized: 413, disabledDelivery: true, deepLink: true, mobileWidth: 390 };
  } catch {
    throw new Error('Telegram staging check failed at ' + step);
  } finally {
    await context.close();
  }
}
