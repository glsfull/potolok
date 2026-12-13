// Playwright MCP. The local credential broker serves only to the loopback interface.
async (page) => {
  const credentials = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  if (!credentials.ok()) throw new Error('Provide the staging credentials with the local broker');
  const auth = await credentials.json();
  const site = 'https://naketano.ru/staging/';
  const api = site + 'index.php?route=api/np/calculator';
  const scenarios = [
    ...[1, 4.99, 5, 14.99, 15, 24.99, 25, 39.99, 40, 99.99, 100, 500].map(area => ({ area })),
    ...['satin', 'glossy', 'coldStretch', 'descor', 'clipso'].map(canvas => ({ area: 27.5, canvas, perimeter: 24.875, corners: 6 })),
    ...['standard', 'shadow', 'floating', 'seamless'].map(profile => ({ area: 40, canvas: 'satin', profile, wall: 'tile', heightOver3m: true })),
    { area: 35, canvas: 'descor', corners: 3, wall: 'drywall' },
    { area: 4, wall: 'porcelain' },
    { area: 40, items: { spotLight: 13, chandelier: 2 } },
    { area: 100, canvas: 'clipso', corners: 30, items: { spotLight: 100, chandelier: 20 } },
    { area: 12, canvas: 'glossy', items: { pipe: 2 } },
  ];
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const results = [];
  for (const width of [1440, 360]) {
    const context = await page.context().browser().newContext({
      httpCredentials: { ...auth, origin: 'https://naketano.ru' },
      viewport: { width, height: 900 },
      reducedMotion: width === 360 ? 'reduce' : 'no-preference',
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(site) ? route.continue() : route.abort());
      const tab = await context.newPage();
      for (const route of ['paryashchie/', 'ceny/']) {
        check((await tab.goto(site + route)).ok(), route + ' returned an HTTP error');
        check(await tab.locator('[data-np-scene]').count() === 1, route + ' is missing the scene');
      }
      await tab.goto(site + 'paryashchie/');
      const scene = tab.locator('[data-np-scene]');
      await scene.evaluate(node => {
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        node.open = true;
      });
      const iframe = scene.locator('iframe');
      const frame = iframe.contentFrame();
      const mode = width === 360 ? '2d' : '3d';
      await frame.locator(`html[data-ready=true][data-mode="${mode}"]`).waitFor();
      await frame.locator('.hs.is-featured[data-code=floatingProfile]:not(.is-off) .ring').first().waitFor();
      const priceLoaded = tab.waitForResponse(response => response.url() === api && response.request().method() === 'GET');
      check((await tab.goto(site)).ok(), 'Home returned an HTTP error');
      check((await priceLoaded).ok(), 'The homepage did not load the current price list');
      const matches = await tab.evaluate(async ({ scenarios, api }) => {
        const numeric = (value) => Number(value.replace(/[^\d.-]/g, ''));
        const form = document.querySelector('[data-np-calc]');
        const total = document.querySelector('[data-np-calc-total]');
        const details = document.querySelector('[data-np-calc-lines]');
        const estimate = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
        for (const scenario of scenarios) {
          const input = {
            area: 18, canvas: 'matte', corners: 4, profile: 'standard', wall: 'concrete', heightOver3m: false,
            ...scenario, items: { spotLight: 0, chandelier: 0, pipe: 0, ...scenario.items },
          };
          for (const name of ['area', 'canvas', 'corners', 'profile', 'wall']) form.elements.namedItem(name).value = String(input[name]);
          form.elements.namedItem('heightOver3m').checked = input.heightOver3m;
          form.elements.namedItem('perimeter').value = input.perimeter ?? '';
          for (const [name, value] of Object.entries(input.items)) form.elements.namedItem(name).value = String(value);
          form.elements.namedItem('area').dispatchEvent(new Event('input', { bubbles: true }));
          const response = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
          if (!response.ok) throw new Error('Estimate HTTP ' + response.status + ' for ' + JSON.stringify(input));
          const { estimate: server } = await response.json();
          const rendered = [...details.querySelectorAll('li')].map(entry => [
            entry.querySelector('span').textContent, numeric(entry.querySelector('b').textContent),
          ]);
          const expected = server.lines.map(line => [
            line.title + (line.qty === 1 ? '' : ' × ' + line.qty), numeric(estimate.format(line.sum)),
          ]);
          if (numeric(total.textContent) !== server.total || JSON.stringify(rendered) !== JSON.stringify(expected)) {
            throw new Error('The rendered estimate differs for ' + JSON.stringify({ input, rendered, expected }));
          }
        }
        const certificates = [...document.querySelectorAll('a[href]')]
          .filter(link => /(?:\.pdf|\/msd\/)/i.test(link.getAttribute('href')))
          .map(link => link.href);
        const accessibleCertificates = [];
        for (const url of new Set(certificates)) {
          if (!url.startsWith(location.origin + '/staging/')) continue;
          const documentResponse = await fetch(url, { method: 'HEAD' });
          if (documentResponse.ok) accessibleCertificates.push(url);
        }
        return { count: scenarios.length, certificates: accessibleCertificates.length };
      }, { scenarios, api });
      check(matches.certificates >= 5, 'Fewer than five MSD documents were accessible');
      results.push({ width, mode, ...matches });
    } finally {
      await context.close();
    }
  }
  return results;
}
