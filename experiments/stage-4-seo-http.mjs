// Run against disposable ocStore with np-seo.sql applied and a published fixture article.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const base = new URL(process.env.NP_PREVIEW_URL || 'http://127.0.0.1:8188/');
assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local disposable installation');
const fixtureArticle = Number(process.env.NP_PREVIEW_ARTICLE_ID || 126);
const fetchPage = (path) => fetch(new URL(path, base), { redirect: 'manual' });

async function graph(path) {
  const response = await fetchPage(path);
  assert.equal(response.status, 200);
  const html = await response.text();
  const nodes = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)]
    .flatMap((match) => JSON.parse(match[1])['@graph']);
  return { html, types: new Map(nodes.map((node) => [node['@type'], node])) };
}

test('homepage and information variants use 301 and retain parameters', async () => {
  const variants = [
    ['index.php?route=common/home&profile=floating', '?profile=floating'],
    ['Paryashchie?utm_source=stage4', 'paryashchie/?utm_source=stage4'],
  ];
  for (const [source, target] of variants) {
    const response = await fetchPage(source);
    assert.equal(response.status, 301, source);
    assert.equal(response.headers.get('location'), new URL(target, base).href);
    assert.equal((await fetchPage(target)).status, 200);
  }
  assert.equal((await fetchPage('f4-absent-page/')).status, 404);
});

test('rendered metadata is valid JSON and uses the visible service and article', async () => {
  const home = await graph('?utm_source=stage4');
  assert(home.types.has('HomeAndConstructionBusiness'));
  const floating = await graph('paryashchie/?utm_source=stage4');
  const canonical = new URL('paryashchie/', base).href;
  assert(floating.html.includes(`<link href="${canonical}" rel="canonical"`));
  assert.equal(floating.types.get('Service').url, canonical);
  assert.equal(floating.types.get('Service').offers.priceSpecification.priceCurrency, 'RUB');
  assert.deepEqual(floating.types.get('BreadcrumbList').itemListElement.map((item) => item.position), [1, 2]);
  const article = await graph(`index.php?route=blog/article&article_id=${fixtureArticle}`);
  assert(article.types.get('BlogPosting').headline);
  assert.match(article.types.get('BlogPosting').datePublished, /^\d{4}-\d{2}-\d{2}T/);
  assert(article.types.has('BreadcrumbList'));
});
