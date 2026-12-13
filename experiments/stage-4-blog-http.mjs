import assert from 'node:assert/strict';

const base = new URL(process.env.NP_PREVIEW_URL || 'http://127.0.0.1:8188/');
assert.equal(base.hostname, '127.0.0.1', 'Run against a disposable loopback ocStore installation');
const token = process.env.NP_PREVIEW_BLOG_TOKEN;
assert.ok(token);

const endpoint = (suffix) => new URL(`index.php?route=api/np/autoblog/${suffix}`, base);
async function request(path, status, { method = 'GET', body, authenticated = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (authenticated) headers['X-Np-Autoblog-Token'] = token;
  const response = await fetch(endpoint(path), { method, headers, body: body && JSON.stringify(body) });
  const raw = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${raw}`);
  return JSON.parse(raw);
}

const tag = Date.now().toString(36);
const html = `<h2>Проверка</h2><p>Запись для тестового магазина ${'пример '.repeat(1100)}</p>`;
const draft = {
  job_id: `BLOG-500-test-${tag}`, status: 'review', category_slug: 'materials', slug: `preview-blog-${tag}`,
  h1: 'Проверочный черновик', meta_title: 'Проверочный черновик', meta_description: 'Описание проверки',
  lead: 'Содержимое одноразовой базы', main_keyword: 'проверка', html,
  faq: ['а', 'б', 'в'].map((letter) => ({ q: `Вопрос ${letter}?`, a: `Ответ ${letter}` })),
  image_hints: ['Общий план', 'Схема узла', 'Размещение отверстий', 'Установка полотна', 'Итог монтажа'],
};

await request('links', 401, { authenticated: false });
assert.ok((await request('links', 200)).links.some(({ url }) => url === '/'));
assert.ok((await request('prices', 200)).placeholders.length > 10);
await request('article', 400, { method: 'POST', body: { ...draft, status: 'published' } });
await request('article', 400, { method: 'POST', body: { ...draft, html: '<p>Короткий текст</p>' } });
await request('article', 400, { method: 'POST', body: { ...draft, image_hints: Array(5).fill('Общий план') } });
const created = await request('article', 201, { method: 'POST', body: draft });
const { article_id: id } = created;
assert.ok(Number.isInteger(id));
assert.equal(created.status, 'review');
assert.equal((await request('article', 200, { method: 'POST', body: draft })).article_id, id);
await request('article', 409, { method: 'POST', body: { ...draft, job_id: `BLOG-499-test-${tag}` } });
const route = `article&article_id=${id}`;
assert.equal((await request(route, 200, { method: 'PATCH', body: { ...draft, h1: 'Обновлённый черновик' } })).article_id, id);
assert.equal((await request(route, 200)).status, 'review');
console.log(`Confirmed authenticated draft creation, retry, slug collision, edit and review status for local article ${id}`);
