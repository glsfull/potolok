// Run with Playwright MCP against a disposable ocStore installation at 127.0.0.1:8188.
async (page) => {
  const browser = page.context().browser();
  const site = 'http://127.0.0.1:8188/';
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mobile = await browser.newContext({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' });
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const openScene = async (context, slug) => {
    await context.route('**/*', route => route.request().url().startsWith(site) ? route.continue() : route.abort());
    const tab = await context.newPage();
    check((await tab.goto(site + slug)).ok(), 'Landing page failed');
    const decline = tab.getByRole('button', { name: 'Только необходимые' });
    if (await decline.isVisible()) await Promise.all([tab.waitForEvent('load'), decline.click()]);
    const scene = tab.locator('[data-np-scene]');
    check(await scene.locator('iframe').count() === 0, 'Scene loaded before opening');
    const openingHeight = await scene.evaluate(node => {
      node.scrollIntoView({ block: 'center', behavior: 'instant' });
      node.open = true;
      return node.querySelector('[data-np-scene-frame]').getBoundingClientRect().height;
    });
    const iframe = scene.locator('iframe');
    const frame = iframe.contentFrame();
    await frame.locator('html[data-ready=true]').waitFor();
    check(openingHeight === (await iframe.boundingBox()).height && openingHeight > 0,
      'Opening the scene shifted content after the iframe loaded');
    await iframe.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    return { tab, frame };
  };
  try {
    const { tab, frame } = await openScene(desktop, 'paryashchie/');
    await frame.locator('html[data-mode="3d"][data-step=floating]').waitFor();
    const profile = frame.locator('.hs.is-featured[data-code=floatingProfile]:not(.is-off)').first();
    await profile.focus();
    await tab.keyboard.press('Enter');
    const card = frame.getByRole('dialog');
    await card.getByRole('heading', { name: /профиль парящего/i }).waitFor();
    await tab.screenshot({ path: 'docs/screenshots/stage4-3d-floating-profile.png' });
    const estimate = card.getByRole('link', { name: 'Рассчитать потолок' });
    await Promise.all([tab.waitForURL(/profile=floating#calc$/), estimate.click()]);
    check(await tab.locator('#np-calc-profile').inputValue() === 'floating', 'Floating profile was not selected in calculator');
    check(/парящий/i.test(await tab.locator('[data-np-calc-lines]').textContent()), 'Estimate omitted the selected profile');

    const fallback = await openScene(mobile, 'satinovye/');
    await fallback.frame.locator('html[data-mode="2d"]').waitFor();
    const surface = fallback.frame.locator('.hs.is-featured[data-code=canvas]:not(.is-off)').first();
    await surface.focus();
    await fallback.tab.keyboard.press('Enter');
    const link = fallback.frame.getByRole('dialog').getByRole('link', { name: 'Рассчитать потолок' });
    check(new URL(await link.getAttribute('href')).searchParams.get('canvas') === 'satin', '2D estimate discarded satin finish');
    await fallback.tab.keyboard.press('Escape');
    check(await surface.evaluate(node => node === document.activeElement), 'Escape did not restore focus');
    return { webgl: 'floating profile → calculator', mobile2d: 'satin selection retained' };
  } finally {
    await Promise.all([desktop.close(), mobile.close()]);
  }
}
