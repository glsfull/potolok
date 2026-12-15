// Use the closed site's credentials broker. Save and restore np_lead_hours_week on staging.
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
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const screen = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    screen.search = new URLSearchParams({ route: 'extension/module/np_telegram', user_token: token });
    await tab.goto(screen.href, { waitUntil: 'domcontentloaded' });
    const schedule = tab.locator('#lead-work-hours');
    const result = await context.newPage();
    if (fixture.before) {
      if (await schedule.count()) throw new Error('The schedule editor is already installed');
      await tab.locator('#content .panel-body').screenshot({
        path: 'docs/screenshots/issue-29-work-hours-before.jpg', type: 'jpeg', quality: 81,
        mask: ['#input-email', '#input-chat', '#input-token'].map(selector => tab.locator(selector)),
      });
      await result.goto(base + 'index.php?route=api/np/lead/thanks', { waitUntil: 'domcontentloaded' });
      return { scheduleEditor: false, timedAcknowledgement: /\b\d{2}\.\d{2} с \d{2}:\d{2}/.test(await result.locator('main').textContent()) };
    }

    step = 'reject empty week';
    const starts = schedule.getByRole('textbox', { name: /, начало$/ });
    const ends = schedule.getByRole('textbox', { name: /, конец$/ });
    await starts.first().waitFor();
    if (await starts.count() !== 7 || await ends.count() !== 7
        || await starts.first().inputValue() !== '09:00' || await ends.last().inputValue() !== '') {
      throw new Error('The workweek defaults have changed');
    }
    const post = async () => {
      const [response] = await Promise.all([
        tab.waitForResponse(item => item.request().method() === 'POST' && item.url().includes('np_telegram')),
        schedule.getByRole('button', { name: 'Сохранить часы', exact: true }).click(),
      ]);
      return response.status();
    };
    const clear = async () => {
      for (let day = 0; day < 7; day++) {
        await starts.nth(day).fill('');
        await ends.nth(day).fill('');
      }
    };
    await clear();
    if (await post() !== 422) throw new Error('Empty workweek was accepted');
    await tab.locator('.alert-danger').filter({ hasText: 'хотя бы один рабочий день' }).waitFor();

    step = 'save a single working day';
    const next = new Date(Date.now() + (48 + 3) * 3600000);
    const weekday = (next.getUTCDay() + 6) % 7;
    const date = String(next.getUTCDate()).padStart(2, '0') + '.' + String(next.getUTCMonth() + 1).padStart(2, '0');
    await clear();
    await starts.nth(weekday).fill('12:34');
    await ends.nth(weekday).fill('12:44');
    if (await post() !== 302) throw new Error('Valid hours were rejected');
    await tab.locator('.alert-success').waitFor();
    if (await starts.nth(weekday).inputValue() !== '12:34' || await ends.nth(weekday).inputValue() !== '12:44') {
      throw new Error('Working hours did not persist');
    }
    const fits = await schedule.locator('.table-responsive').evaluate(el => el.scrollWidth <= el.clientWidth);
    if (!fits) throw new Error('Working hours overflow the mobile screen');
    await schedule.screenshot({ path: 'docs/screenshots/issue-29-work-hours-after.jpg', type: 'jpeg', quality: 81 });

    step = 'check JSON confirmation without delivery';
    const submission = base + 'index.php?route=api/np/lead';
    const expected = 'Перезвоним ' + date + ' с 12:34 мск.';
    // Both branches use the same callback schedule, and the honeypot prevents creating a lead or sending a notification.
    const form = { form_id: 'callback', website: 'synthetic-browser-verification' };
    const json = await result.request.post(submission, {
      headers: { Origin: 'https://naketano.ru', Accept: 'application/json' }, form,
    });
    const payload = await json.json();
    if (!json.ok() || payload.ok !== true || payload.id || !payload.message.endsWith(expected)) {
      throw new Error('JSON acknowledgment does not use the saved workweek');
    }
    step = 'check HTML confirmation without delivery';
    const plain = await result.request.post(submission, { headers: { Origin: 'https://naketano.ru' }, form, maxRedirects: 0 });
    if (plain.status() !== 303) throw new Error('Expected the no-JavaScript redirect');
    const target = new URL(plain.headers().location, base);
    if (!target.href.startsWith(base)) throw new Error('Unexpected redirect');
    const html = await result.goto(target.href, { waitUntil: 'domcontentloaded' });
    if (!html.ok() || !/\bno-(?:cache|store)\b/.test(html.headers()['cache-control'] ?? '')) throw new Error('Unexpected result page');
    await result.locator('.np-result').getByText(expected, { exact: true }).waitFor();
    await result.locator('.np-result').screenshot({ path: 'docs/screenshots/issue-29-work-hours-confirmation.jpg', type: 'jpeg', quality: 81 });
    return { scheduleEditor: true, invalidWeek: 422, json: 200, noScript: 303, callback: '12:34', mobileWidth: 390 };
  } catch {
    throw new Error('Work hours check failed at ' + step);
  } finally {
    await context.close();
  }
}
