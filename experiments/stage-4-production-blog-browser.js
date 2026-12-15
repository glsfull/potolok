// Run in Playwright MCP after publishing both articles.
async (page) => {
  const origin = 'https://natyazhnyye-potolki.ru';
  const articles = [
    'kakoy-natyazhnoy-potolok-luchshe-matovyy-ili-glyancevyy',
    'svetovye-linii-v-natyazhnom-potolke',
  ];
  const results = [];

  for (const width of [390, 1440]) {
    const context = await page.context().browser().newContext({ viewport: { width, height: 844 } });
    try {
      await context.route('**/*', route =>
        route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort());
      const browser = await context.newPage();
      await browser.goto(origin, { waitUntil: 'domcontentloaded' });
      await browser.locator('footer').getByRole('link', { name: 'Блог', exact: true }).click();
      await browser.waitForURL(`${origin}/blog/`);
      await browser.getByRole('heading', { name: 'Блог о натяжных потолках', exact: true }).waitFor();

      const imageSelector = 'main img[src*="/image/catalog/blog/issue-29/"], #content img[src*="/image/catalog/blog/issue-29/"]';
      await browser.locator(imageSelector).evaluateAll(images => images.forEach(image => { image.loading = 'eager'; }));
      await browser.waitForFunction(selector => {
        const images = [...document.querySelectorAll(selector)];
        return images.length >= 2 && images.every(image => image.complete && image.naturalWidth);
      }, imageSelector);
      if (width === 390) {
        await browser.screenshot({
          path: 'docs/screenshots/issue-29-production-blog-after.jpg',
          type: 'jpeg', quality: 78, animations: 'disabled',
        });
      }

      for (const slug of articles) {
        const link = browser.locator(`#content a[href="${origin}/blog/${slug}/"]`).first();
        await link.click();
        const articleUrl = `${origin}/blog/${slug}/`;
        await browser.waitForURL(articleUrl);
        const article = browser.locator('.np-blog-copy');
        const photographs = article.locator('figure img');
        if (await photographs.count() !== 5) throw new Error(`Expected five images in ${slug}`);
        await photographs.evaluateAll(images => images.forEach(image => { image.loading = 'eager'; }));
        await browser.waitForFunction(() => [...document.querySelectorAll('.np-blog-copy figure img')].every(image =>
          image.complete && image.naturalWidth && image.alt.trim() && image.getBoundingClientRect().right <= innerWidth));
        if (await browser.locator('link[rel="canonical"]').getAttribute('href') !== articleUrl) {
          throw new Error(`Invalid canonical URL for ${slug}`);
        }
        for (const href of await article.getByRole('link').evaluateAll(links => links.map(link => link.href))) {
          const response = await context.request.get(href, { maxRedirects: 0 });
          if (response.status() !== 200) throw new Error(`Broken article link ${href}`);
        }
        await browser.goBack({ waitUntil: 'domcontentloaded' });
      }
      results.push({ width, articles: articles.length, bodyPhotos: articles.length * 5 });
    } finally {
      await context.close();
    }
  }
  return results;
}
