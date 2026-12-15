// Run in Playwright MCP after starting stage-4-browser-auth.py.
async (page) => {
  const response = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  const credentials = await response.json();
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const slugs = [
    'kakoy-natyazhnoy-potolok-luchshe-matovyy-ili-glyancevyy',
    'svetovye-linii-v-natyazhnom-potolke',
  ];
  const results = [];
  for (const width of [360, 1440]) {
    const context = await page.context().browser().newContext({
      httpCredentials: { ...credentials, origin }, viewport: { width, height: 800 },
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
      const browser = await context.newPage();
      const listing = await browser.goto(`${base}blog/`, { waitUntil: 'domcontentloaded' });
      if (listing.status() !== 200) throw new Error('Blog listing is unavailable');
      await browser.getByRole('heading', { name: 'Блог о натяжных потолках', exact: true }).waitFor();
      const consent = browser.getByRole('button', { name: 'Только необходимые', exact: true });
      await consent.click();
      await consent.waitFor({ state: 'hidden' });
      for (const slug of slugs) {
        await browser.locator(`a[href="${base}blog/${slug}/"]`).first().waitFor({ state: 'attached' });
      }
      for (const cover of ['lines-2.webp', 'matte-2.webp']) {
        await browser.waitForFunction(name => [...document.images].some(image =>
          image.src.endsWith(`/image/catalog/blog/issue-29/${name}`) && image.complete && image.naturalWidth), cover);
      }

      const field = browser.getByRole('searchbox', { name: 'Поиск по сайту' });
      await field.fill('световые линии');
      const suggestions = browser.getByRole('list', { name: 'Подсказки поиска' });
      await suggestions.waitFor({ state: 'visible' });
      const count = await suggestions.getByRole('link').count();
      if (count < 2 || count > 5) throw new Error('Expected two to five suggestions');
      if (width === 360) await browser.screenshot({ path: 'docs/screenshots/issue-29-search-after.jpg', type: 'jpeg', quality: 84 });
      await field.press('Escape');
      await suggestions.waitFor({ state: 'hidden' });
      await field.press('Enter');
      await browser.waitForURL(/\/staging\/search\/\?q=/, { waitUntil: 'domcontentloaded' });
      await browser.getByRole('heading', { name: 'Поиск по сайту', exact: true }).waitFor();
      const fullResults = await browser.locator('.np-search__results li').count();
      if (fullResults < count) throw new Error('Search results omitted suggestions');

      for (const slug of slugs) {
        const target = `${base}blog/${slug}/`;
        const article = await browser.goto(target, { waitUntil: 'domcontentloaded' });
        if (article.status() !== 200) throw new Error('Article is unavailable');
        const images = browser.locator('.np-blog-copy figure img');
        if (await images.count() !== 5) throw new Error('Expected five photographs in the article');
        await images.evaluateAll(nodes => nodes.forEach(image => { image.loading = 'eager'; }));
        await browser.waitForFunction(() => [...document.querySelectorAll('.np-blog-copy figure img')].every(image =>
          image.complete && image.naturalWidth && image.alt.trim() && image.getBoundingClientRect().right <= innerWidth));
      }
      results.push({ width, articles: slugs.length, photos: slugs.length * 5, suggestions: count, fullResults });
    } finally {
      await context.close();
    }
  }
  return results;
}
