// Run against disposable ocStore with np-seo.sql applied, or the closed Beget staging site.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { parseCsv } from '../examples/n8n-autoblog/csv.mjs';

const basicFile = process.env.NP_STAGING_BASIC_FILE;
const base = new URL(basicFile ? 'https://naketano.ru/staging/' : process.env.NP_PREVIEW_URL || 'http://127.0.0.1:8188/');
const headers = {};
if (basicFile) {
  assert.equal(statSync(basicFile).mode & 0o777, 0o600, 'Protect the staging credentials with mode 600');
  const { username, password } = JSON.parse(readFileSync(basicFile, 'utf8'));
  headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
} else {
  assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local disposable installation');
}
const fixtureArticle = Number(process.env.NP_PREVIEW_ARTICLE_ID || (basicFile ? 0 : 126));
function fetchPage(path) {
  const url = new URL(path, base);
  assert.ok(url.origin === base.origin && url.pathname.startsWith(base.pathname), 'Only request the test store');
  return fetch(url, { headers, redirect: 'manual' });
}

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
    ['index.php?route=information/contact&utm_source=stage4', 'kontakty/?utm_source=stage4'],
    ['contact-us/?utm_source=stage4', 'kontakty/?utm_source=stage4'],
    ['Kontakty', 'kontakty/'],
  ];
  for (const [source, target] of variants) {
    const response = await fetchPage(source);
    assert.equal(response.status, 301, source);
    assert.equal(response.headers.get('location'), new URL(target, base).href);
    assert.equal((await fetchPage(target)).status, 200);
  }
  assert.equal((await fetchPage('f4-absent-page/')).status, 404);
});

test('rendered metadata is valid JSON and uses the visible service and contacts', async () => {
  const home = await graph('?utm_source=stage4');
  assert(home.types.has('HomeAndConstructionBusiness'));
  const floating = await graph('paryashchie/?utm_source=stage4');
  const canonical = new URL('paryashchie/', base).href;
  assert(floating.html.includes(`<link href="${canonical}" rel="canonical"`));
  assert.equal(floating.types.get('Service').url, canonical);
  assert.equal(floating.types.get('Service').offers.priceSpecification.priceCurrency, 'RUB');
  assert.deepEqual(floating.types.get('BreadcrumbList').itemListElement.map((item) => item.position), [1, 2]);
  const contact = await graph('kontakty/?utm_source=stage4');
  assert(contact.types.has('HomeAndConstructionBusiness'));
  assert(contact.html.includes(`<link href="${new URL('kontakty/', base).href}" rel="canonical"`));
  assert.equal(contact.types.get('BreadcrumbList').itemListElement.at(-1).item, new URL('kontakty/', base).href);
});

test('service offers use the current calculator prices for second levels and light lines', { skip: !basicFile }, async () => {
  const response = await fetchPage('index.php?route=api/np/calculator');
  assert.equal(response.status, 200);
  const { pricing } = await response.json();
  for (const [path, item] of [['dvuhurovnevye/', 'secondLevelM'], ['so-svetovymi-liniyami/', 'lightLineM']]) {
    const { types } = await graph(path);
    const price = types.get('Service').offers.priceSpecification;
    assert.equal(price.price, pricing.items[item].price);
    assert.equal(price.priceCurrency, 'RUB');
    assert.equal(price.unitText, 'пог. м');
  }
});

test('published article metadata describes the visible article', { skip: !fixtureArticle }, async () => {
  const path = `index.php?route=blog/article&article_id=${fixtureArticle}`;
  const response = await fetchPage(path);
  const article = await graph(response.status === 301 ? response.headers.get('location') : path);
  assert(article.types.get('BlogPosting').headline);
  assert.match(article.types.get('BlogPosting').datePublished, /^\d{4}-\d{2}-\d{2}T/);
  assert(article.types.has('BreadcrumbList'));
});

test('the published editorial articles are discoverable below /blog/', { skip: !basicFile }, async () => {
  const articles = JSON.parse(readFileSync(new URL('../docs/stage-4/blog/articles.json', import.meta.url), 'utf8'));
  const listing = await graph('blog/');
  assert(listing.html.includes(`<link href="${new URL('blog/', base)}" rel="canonical"`));
  assert.match(listing.html, /<h1>Блог о натяжных потолках<\/h1>/);
  for (const [source, target] of [
    ['index.php?route=blog/latest&utm_source=issue29', 'blog/?utm_source=issue29'],
    ['Blog', 'blog/'],
    ['blog/?page=2', 'blog/page/2/'],
    ['blog/page/1/', 'blog/'],
  ]) {
    const response = await fetchPage(source);
    assert.equal(response.status, 301, source);
    assert.equal(response.headers.get('location'), new URL(target, base).href);
  }
  assert.equal((await fetchPage('blog/absent-issue29/')).status, 404);
  for (const { slug, title, category, cover } of articles) {
    const path = `blog/${slug}/`;
    const url = new URL(path, base).href;
    const categoryPage = await graph(`blog/${category.slug}/`);
    assert(categoryPage.html.includes(url));
    assert(listing.html.includes(url));
    const coverUrl = new URL(`image/catalog/blog/issue-29/${cover}`, base).href;
    assert(listing.html.includes(`src="${coverUrl}"`));
    assert(categoryPage.html.includes(`src="${coverUrl}"`));
    const article = await graph(`${path}?utm_source=issue29`);
    assert(article.html.includes(`<link href="${url}" rel="canonical"`));
    assert.doesNotMatch(article.html, /<meta name="robots" content="noindex/);
    assert.equal(article.types.get('BlogPosting').headline, title);
    const body = article.html.match(/<div[^>]+id="tab-description">([\s\S]+?)<\/div>/)?.[1];
    assert.ok(body, 'Visible article body');
    const links = [...body.matchAll(/<a href="([^"]+)"/g)].map((match) => match[1]);
    const related = links.filter((link) => link.startsWith('blog/'));
    assert.equal(related.length, 1);
    assert.ok(articles.some((other) => other.slug !== slug && related[0] === `blog/${other.slug}/`));
    assert.ok(links.length >= 3 && links.length <= 6);
    for (const link of links) {
      const target = await graph(link);
      assert(target.html.includes(`<link href="${new URL(link, base)}" rel="canonical"`));
    }
    const photos = [...article.html.matchAll(/<img src="(image\/catalog\/blog\/issue-29\/[^"]+)"[^>]+alt="[^"]+"/g)]
      .map((match) => match[1]);
    assert.equal(new Set(photos).size, 5);
    for (const photo of photos) {
      const response = await fetchPage(photo);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      await response.body.cancel();
    }
  }
});

test('site search covers published articles and services', { skip: !basicFile }, async () => {
  const query = 'световые линии';
  const params = new URLSearchParams({ q: query });
  const results = await fetchPage(`search/?${params}`);
  assert.equal(results.status, 200);
  assert.match(results.headers.get('x-robots-tag'), /noindex/);
  assert.match(await results.text(), /<meta name="robots" content="noindex,follow"/);
  params.set('suggest', '1');
  const suggestions = await fetchPage(`search/?${params}`);
  assert.equal(suggestions.status, 200);
  const matches = await suggestions.json();
  assert(matches.length > 1 && matches.length <= 5);
  assert(matches.some(({ href }) => href.endsWith('/blog/svetovye-linii-v-natyazhnom-potolke/')));
  assert(matches.some(({ href }) => !href.includes('/blog/')));

  const legacy = await fetchPage(`index.php?route=product/search&search=${encodeURIComponent(query)}`);
  assert.equal(legacy.status, 301);
  assert.equal(new URL(legacy.headers.get('location')).searchParams.get('q'), query);
  const blog = await fetchPage('blog/');
  assert.match(await blog.text(), /data-np-search/);
  const missing = await fetchPage('f4-absent-page/');
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /data-np-search/);
});

test('XML sitemap sections list canonical public routes in the CMS', { skip: !basicFile }, async () => {
  async function locations(path, root) {
    const response = await fetchPage(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/xml/);
    const xml = await response.text();
    assert.match(xml, new RegExp(`<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`));
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    assert.equal(new Set(urls).size, urls.length);
    assert.doesNotMatch(xml, /<(changefreq|priority)>/);
    return urls;
  }

  const index = await locations('sitemap.xml', 'sitemapindex');
  assert.deepEqual(index, ['pages', 'services', 'blog'].map((section) => new URL(`sitemap-${section}.xml`, base).href));
  const sections = await Promise.all(index.map((path) => locations(path, 'urlset')));
  assert(sections[0].includes(base.href));
  assert(sections[0].includes(new URL('karta-sayta/', base).href));
  assert(sections[0].includes(new URL('metro/', base).href));
  assert(sections[1].includes(new URL('paryashchie/', base).href));
  assert(sections[2].includes(new URL('blog/svetovye-linii-v-natyazhnom-potolke/', base).href));
  const urls = sections.flat();
  assert.equal(new Set(urls).size, urls.length);
  for (let offset = 0; offset < urls.length; offset += 4) {
    await Promise.all(urls.slice(offset, offset + 4).map(async (url) => {
      assert.match(url, /\/$/);
      const { html } = await graph(url);
      assert(html.includes(`<link href="${url}" rel="canonical"`), url);
      assert.doesNotMatch(html, /<meta name="robots" content="noindex/, url);
    }));
  }
});

test('HTML sitemap shares the published routes and redirects the old sitemap URL', { skip: !basicFile }, async () => {
  const canonical = new URL('karta-sayta/', base).href;
  for (const source of [
    'index.php?route=information/sitemap&utm_source=issue29',
    'index.php?route=extension/feed/np_sitemap/html&utm_source=issue29',
    'Karta-Sayta?utm_source=issue29',
  ]) {
    const response = await fetchPage(source);
    assert.equal(response.status, 301, source);
    assert.equal(response.headers.get('location'), canonical + '?utm_source=issue29');
  }
  const { html } = await graph('karta-sayta/?utm_source=issue29');
  assert(html.includes(`<link href="${canonical}" rel="canonical"`));
  assert.match(html, /<h1>Карта сайта<\/h1>/);
  const navigation = html.match(/<nav class="np-sitemap"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(navigation, 'Sitemap navigation');
  const linkUrls = [...navigation.matchAll(/<a href="([^"]+)">/g)].map((match) => match[1]);
  const featuredUrls = [];
  for (const section of ['pages', 'services', 'blog']) {
    const response = await fetchPage(`sitemap-${section}.xml`);
    assert.equal(response.status, 200);
    const xml = await response.text();
    featuredUrls.push(...[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]).filter((url) => url !== canonical));
  }
  assert.deepEqual(linkUrls, featuredUrls);
  const home = await graph('');
  assert.match(home.html, /<a href="karta-sayta\/">Карта сайта<\/a>/);
});

test('storefront scene has readable step and hotspot content without JavaScript', { skip: !basicFile }, async () => {
  const scene = 'potolok-v-razreze/?mode=2d';
  const response = await fetchPage(scene);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  const html = await response.text();
  assert.match(html, /<link rel="canonical" href="\.\/"/);
  assert.doesNotMatch(html, /<meta name="robots" content="noindex/);
  const fallback = html.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1];
  assert.ok(fallback, 'The storefront build includes content for browsers without JavaScript');
  const config = JSON.parse(readFileSync(new URL('../examples/ceiling-3d/scene-config.json', import.meta.url), 'utf8'));
  const headings = [...fallback.matchAll(/<h2>([^<]+)<\/h2>/g)].map((match) => match[1]);
  assert.deepEqual(headings, config.steps.map((step) => step.title));
  for (const hotspot of config.hotspots) assert(fallback.includes(hotspot.title), hotspot.code);
  const unauthenticated = await fetch(new URL(scene, base), { redirect: 'manual' });
  assert.equal(unauthenticated.status, 401);
});

test('metro lists every station in its CSV order without JavaScript', { skip: !basicFile }, async () => {
  const rows = parseCsv(readFileSync(new URL('../docs/appendix/metro-stations.csv', import.meta.url), 'utf8'));
  const expected = new Map();
  for (const row of rows) {
    const id = row.line_no.toLowerCase().replace('а', 'a');
    if (!expected.has(id)) expected.set(id, []);
    expected.get(id).push(row.station);
  }
  const metro = new URL('metro/', base).href;
  const { html, types } = await graph('metro/');
  assert(Buffer.byteLength(html) <= 150_000, 'HTML up to 150 kB');
  assert(html.includes(`<link href="${metro}" rel="canonical"`));
  assert.equal(types.get('BreadcrumbList').itemListElement.at(-1).item, metro);
  assert.equal(types.get('FAQPage').mainEntity.length, 3);
  const lines = [...html.matchAll(/<section id="line-([a-z0-9]+)"[^>]*>([\s\S]*?)<\/section>/g)];
  assert.equal(lines.length, expected.size);
  for (const [, id, line] of lines) {
    const stations = [...line.matchAll(/<li><a[^>]*data-metro-station="\d+"[^>]*>([^<]+)<\/a><\/li>/g)];
    assert.deepEqual(stations.map(station => station[1]), expected.get(id), id);
  }
  const chosenPath = html.match(/href="(metro\/\?station=\d+)#metro-search" data-metro-station="\d+"/)[1];
  const selected = await graph(chosenPath);
  assert(selected.html.includes(`<link href="${metro}" rel="canonical"`));
  assert(selected.html.includes(`name="metro_station_id" value="${chosenPath.split('=')[1]}"`));
  const redirect = await fetchPage('Metro?utm_source=issue29');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), metro + '?utm_source=issue29');
  const unauthenticated = await fetch(metro, { redirect: 'manual' });
  assert.equal(unauthenticated.status, 401);
});
