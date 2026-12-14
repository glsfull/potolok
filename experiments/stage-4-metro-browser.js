// Playwright MCP, after starting stage-4-browser-auth.py.
async (page) => {
  const credentials = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  if (!credentials.ok()) throw new Error('Provide staging credentials with the local broker');
  const auth = await credentials.json();
  const site = 'https://naketano.ru/staging/';
  const browser = page.context().browser();
  const results = [];

  for (const { width, javaScriptEnabled } of [
    { width: 1440, javaScriptEnabled: false }, { width: 1440, javaScriptEnabled: true }, { width: 360, javaScriptEnabled: true },
  ]) {
    const context = await browser.newContext({ viewport: { width, height: 840 }, javaScriptEnabled,
      httpCredentials: { ...auth, origin: 'https://naketano.ru' } });
    try {
      let payload = null;
      await context.route('**/*', route => {
        const request = route.request();
        if (!request.url().startsWith(site)) return route.abort();
        if (request.method() === 'POST' && request.url() === site + 'index.php?route=api/np/lead') {
          payload = request.postData();
          return route.fulfill({ json: { ok: true, message: 'Тестовая заявка принята' } });
        }
        return route.continue();
      });
      const tab = await context.newPage();
      tab.setDefaultTimeout(10000);
      const ready = await tab.goto(site + 'metro/', { waitUntil: 'domcontentloaded' });
      if (!ready.ok()) throw new Error(`Metro: ${ready.status()}`);
      const stations = tab.locator('a[data-metro-station]');
      if (await stations.count() !== 450 || await tab.locator('section[id^="line-"]').count() !== 21) {
        throw new Error('Incomplete metro list');
      }
      const marino = stations.filter({ hasText: /^Марьино$/ });
      const stationId = await marino.getAttribute('data-metro-station');
      const form = tab.locator('#metro-zamer');
      const field = form.locator('[name=metro_station_id]');
      if (javaScriptEnabled) {
        const input = tab.getByLabel('Станция метро, МЦК или МЦД');
        await input.fill('Марьино · Люблинско-Дмитровская');
        if (await field.inputValue() !== stationId) throw new Error('Search did not pass the station to the form');
      } else {
        await marino.click();
        if (!tab.url().startsWith(site + 'metro/') || new URL(tab.url()).searchParams.get('station') !== stationId) {
          throw new Error('Station link failed without JavaScript');
        }
      }
      await tab.getByText('Время в пути от шоурума', { exact: false }).waitFor();
      await form.getByRole('heading', { name: 'Замер у станции метро' }).waitFor();
      if (await field.inputValue() !== stationId) throw new Error('Metro station ID was not populated');
      if (width === 1440 && javaScriptEnabled) {
        await tab.screenshot({ path: 'docs/screenshots/issue-29-metro-after.jpg', type: 'jpeg', quality: 78 });
      }
      await form.getByLabel('Телефон').fill('+7 900 000 0029');
      await form.getByRole('checkbox').check();
      await form.getByRole('button', { name: 'Вызвать замерщика' }).click();
      if (javaScriptEnabled) {
        await form.getByRole('status').getByText('Тестовая заявка принята').waitFor();
        if (!payload?.includes('name="metro_station_id"\r\n\r\n' + stationId)) throw new Error('Station missing from POST');
      } else {
        const request = new URLSearchParams(payload);
        if (request.get('metro_station_id') !== stationId || request.get('form_id') !== 'metro_zamer') {
          throw new Error('Station missing from native form POST');
        }
      }
      if (javaScriptEnabled) {
        const overflow = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 0) {
          const names = await tab.evaluate(() => [...document.querySelectorAll('body *')]
            .filter(node => node.getBoundingClientRect().right > innerWidth + 1)
            .map(node => node.tagName + '.' + node.className).slice(0, 8));
          throw new Error(`Horizontal overflow at ${width}px by ${overflow}px (${names.join(', ')})`);
        }
      }
      results.push({ width, javaScriptEnabled, lines: 21, stations: 450, stationPassed: true });
    } finally {
      await context.close();
    }
  }
  return results;
}
