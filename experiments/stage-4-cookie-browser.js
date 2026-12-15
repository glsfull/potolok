// Run with Playwright MCP browser_run_code_unsafe on a disposable ocStore at 127.0.0.1:8188.
// Install np_cookie first. Use counter 999999999 and the two .example.test script URLs below.
// All optional destinations are intercepted, including the Metrika tag.
async (page) => {
  const local = await page.context().browser().newContext({
    viewport: { width: 360, height: 800 }, reducedMotion: 'reduce',
  });
  const site = 'http://127.0.0.1:8188/';
  const metrics = 'https://mc.yandex.ru/metrika/tag.js';
  const analytics = 'https://analytics.example.test/demo.js';
  const marketing = 'https://marketing.example.test/demo.js';
  const requested = [];
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  try {
    await local.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(site)) return route.continue();
      requested.push(url);
      if ([metrics, analytics, marketing].includes(url)) {
        const body = url === metrics
          ? 'window.ym.a.find(item => item[1] === "getClientID")[2]("133591247640966458");'
          : '/* fixture */';
        return route.fulfill({ contentType: 'application/javascript', body });
      }
      return route.abort();
    });
    const tab = await local.newPage();
    await tab.goto(site);
    const banner = tab.getByRole('dialog', { name: 'Cookie на сайте' });
    await banner.waitFor();
    check(await banner.evaluate(node => node === document.activeElement), 'Initial focus missing');
    const bannerBox = await banner.boundingBox();
    const callBox = await tab.getByRole('link', { name: 'Позвонить', exact: true }).last().boundingBox();
    check(bannerBox.height <= 240 && bannerBox.y + bannerBox.height <= callBox.y, 'Banner overlaps mobile call action');
    check(requested.length === 0, 'Optional script requested before consent');
    const clientId = tab.locator('form[data-np-lead] input[name="ym_client_id"]');
    check(await clientId.count() === 0, 'Client ID attached before analytics consent');
    await tab.screenshot({ path: 'docs/screenshots/stage4-cookie-mobile.png' });

    const record = (action) => Promise.all([
      tab.waitForResponse(response => response.url().includes('route=api/np/cookie') && response.status() === 200),
      tab.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      action(),
    ]);
    await record(() => banner.getByRole('button', { name: 'Только необходимые' }).click());
    check(!(await banner.isVisible()) && requested.length === 0, 'Declining optional cookies did not persist');
    const refusal = (await local.cookies()).find(cookie => cookie.name === 'np_consent');
    check(refusal?.httpOnly && refusal.sameSite === 'Lax', 'Expected HttpOnly SameSite=Lax cookie');
    check(Math.abs(refusal.expires - Date.now() / 1000 - 182 * 86400) < 60, 'Expected six-month expiry');
    const settings = tab.getByRole('button', { name: 'Настройки cookie', exact: true });
    const dialog = tab.getByRole('dialog', { name: 'Настройки cookie' });
    await settings.click();
    await dialog.waitFor();
    await tab.screenshot({ path: 'docs/screenshots/stage4-cookie-settings.png' });
    await dialog.getByRole('checkbox', { name: 'Аналитические' }).check();
    await Promise.all([
      tab.waitForRequest(metrics), tab.waitForRequest(analytics),
      record(() => dialog.getByRole('button', { name: 'Сохранить выбор' }).click()),
    ]);
    check(!requested.includes(marketing), 'Marketing script loaded with analytics-only consent');
    await clientId.first().waitFor({ state: 'attached' });
    check(await clientId.first().inputValue() === '133591247640966458', 'Lead form changed the Client ID');
    const acceptance = (await local.cookies()).find(cookie => cookie.name === 'np_consent');
    check(Math.abs(acceptance.expires - Date.now() / 1000 - 365 * 86400) < 60, 'Expected 12-month expiry');

    await tab.locator('[data-np-scene] summary').click();
    const frame = tab.frameLocator('[data-np-scene-frame] iframe');
    const point = frame.locator('.hs:not(.is-off) .ring').first();
    await point.waitFor();
    await point.click();
    await tab.waitForFunction(() => window.ym?.a?.some(item => item[1] === 'reachGoal' && item[2] === 'ceiling3d_hotspot'));

    await settings.click();
    check(await dialog.getByRole('checkbox', { name: 'Аналитические' }).isChecked(), 'Selection was not restored');
    await tab.keyboard.press('Escape');
    check(!(await dialog.isVisible()), 'Escape failed to close settings');
    await settings.click();
    await dialog.getByRole('checkbox', { name: 'Аналитические' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Маркетинговые и функциональные' }).check();
    const before = requested.length;
    await Promise.all([
      tab.waitForRequest(marketing),
      record(() => dialog.getByRole('button', { name: 'Сохранить выбор' }).click()),
    ]);
    check(requested.slice(before).every(url => url === marketing), 'Analytics script loaded after revocation');
    check(await clientId.count() === 0, 'Client ID attached after analytics consent was revoked');
    return { consent: 'refused, analytics only, then marketing only', bannerHeight: bannerBox.height, callButtonClear: true, goal: 'ceiling3d_hotspot' };
  } finally {
    await local.close();
  }
}
