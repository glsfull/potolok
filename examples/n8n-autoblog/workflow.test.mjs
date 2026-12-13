// Проверка логики Code-узлов воркфлоу docs/appendix/n8n-autoblog-workflow.json без запуска n8n:
// код узла исполняется как тело функции с подменёнными глобалами n8n ($, $input, $json, $getWorkflowStaticData).
// Данные тем — реальный docs/appendix/blog-topics.csv. Запуск: node --test examples/
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from './csv.mjs';

const root = new URL('../../docs/appendix/', import.meta.url);
const workflow = JSON.parse(readFileSync(new URL('n8n-autoblog-workflow.json', root), 'utf8'));
const topics = parseCsv(readFileSync(new URL('blog-topics.csv', root), 'utf8'));
const nodes = Object.fromEntries(workflow.nodes.map((n) => [n.name, n]));

const settings = Object.fromEntries(
  nodes['Настройки'].parameters.assignments.assignments.map((a) => [a.name, a.value]),
);

/** Выполнить Code-узел. outputs — выходы ранее выполненных узлов: { 'Имя узла': [json, ...] }. */
function runCode(name, { input = [], outputs = {}, store = {} } = {}) {
  const { jsCode } = nodes[name].parameters;
  const items = (list) => list.map((json) => ({ json }));
  const all = { 'Настройки': [settings], ...outputs };
  const $ = (node) => {
    if (!all[node]) throw new Error(`Узел «${node}» не выполнялся в тесте`);
    return { first: () => ({ json: all[node][0] }), all: () => items(all[node]) };
  };
  const $input = { all: () => items(input), first: () => ({ json: input[0] }) };
  const fn = new Function('$', '$input', '$json', '$getWorkflowStaticData', jsCode);
  return fn($, $input, input[0], () => store).map((i) => i.json);
}

const realNow = Date.now;
const setNow = (iso) => { Date.now = () => Date.parse(iso); };
afterEach(() => { Date.now = realNow; });

const select = (rows, store) => runCode('Выбрать тему и проверить бюджет', { input: rows, store });

test('выбор темы: самая ранняя ready-тема в горизонте LOOKAHEAD_WEEKS', () => {
  setNow('2027-04-12T03:00:00Z'); // 2027-W15, горизонт — W17
  const [r] = select(topics);
  assert.equal(r.topic.id, 'BLOG-001');
  assert.equal(r.topic.publish_slot, 0);
  assert.equal(r.job_id, `BLOG-001-${settings.PROMPT_VERSION}`);
});

test('выбор темы: вторая тема недели получает слот 1, взятые темы пропускаются', () => {
  setNow('2027-04-12T03:00:00Z');
  const rows = topics.map((t) => (t.id === 'BLOG-001' ? { ...t, status: 'review' } : t));
  const [r] = select(rows);
  assert.equal(r.topic.id, 'BLOG-002');
  assert.equal(r.topic.publish_slot, 1);
});

test('выбор темы: дубль по main_keyword с опубликованной статьёй пропускается', () => {
  setNow('2027-04-12T03:00:00Z');
  const first = topics.find((t) => t.id === 'BLOG-001');
  const rows = [...topics, { ...first, id: 'OLD-001', status: 'published', publish_week: '2027-W01' }];
  assert.equal(select(rows)[0].topic.id, 'BLOG-002');
});

test('выбор темы: ничего не генерируем раньше горизонта и для тем planned', () => {
  setNow('2027-01-11T03:00:00Z'); // за 3 месяца до запуска блога
  assert.deepEqual(select(topics), []);
  setNow('2027-07-19T03:00:00Z'); // месяц 4: темы ещё planned — ждут утверждения SEO-специалистом
  assert.deepEqual(select(topics.filter((t) => t.status === 'planned')), []);
});

test('выбор темы: ISO-неделя на границе года (2027-01-01 — это 2026-W53)', () => {
  setNow('2027-01-01T03:00:00Z');
  const base = { status: 'ready', main_keyword: 'k', target_chars: 6000 };
  const rows = [
    { ...base, id: 'T-2', main_keyword: 'k2', publish_week: '2027-W01' },
    { ...base, id: 'T-1', main_keyword: 'k1', publish_week: '2026-W53' },
  ];
  const saved = settings.LOOKAHEAD_WEEKS;
  settings.LOOKAHEAD_WEEKS = 0;
  try {
    const out = select(rows);
    assert.equal(out.length, 1);
    assert.equal(out[0].topic.id, 'T-1');
  } finally {
    settings.LOOKAHEAD_WEEKS = saved;
  }
});

test('выбор темы: исчерпанный месячный бюджет токенов останавливает генерацию', () => {
  setNow('2027-04-12T03:00:00Z');
  const month = new Date().toISOString().slice(0, 7);
  const store = { tokens: { [month]: settings.MONTHLY_TOKEN_BUDGET } };
  assert.throws(() => select(topics, store), /Бюджет токенов/);
});

test('выбор темы: очередь модерации заполнена (MAX_IN_REVIEW) — новые черновики не генерируем', () => {
  setNow('2027-04-12T03:00:00Z');
  const ids = new Set(topics.slice(0, settings.MAX_IN_REVIEW).map((t) => t.id));
  const full = topics.map((t) => (ids.has(t.id) ? { ...t, status: 'review' } : t));
  assert.deepEqual(select(full), []);
  const almost = topics.map((t) => (t.id === topics[0].id ? { ...t, status: 'review' } : t));
  assert.equal(select(almost).length, 1);
});

// ---------- QC-1 ----------
const lightingTopic = { ...topics.find((t) => t.id === 'BLOG-032'), publish_slot: 0 };
const allowedLinks = [lightingTopic.target_url, ...lightingTopic.extra_links.split(';').map((s) => s.trim())];
const ctx = { topic: lightingTopic, job_id: `BLOG-032-${settings.PROMPT_VERSION}`, allowedLinks, placeholders: ['{{price:spot}}'], attempt: 1, remarks: [] };

function article(overrides = {}) {
  const sections = ['гостиная', 'коридор', 'кухня', 'спальня', 'ванная'].map((room, i) => {
    const para = `Проверяем схему для зоны «${room}». ` +
      'Сначала по плану помещения отмечаем мебель и делим комнату на зоны. '.repeat(20);
    const title = i === 0 ? 'Сколько светильников нужно на натяжной потолок' : room;
    return `<h2>${title}</h2><p>${para}</p>`;
  }).join('');
  const html = [
    '<p>Сколько светильников нужно на натяжной потолок, зависит от площади: ориентир — один светильник на 1,5–2 м².</p>',
    sections,
    '<table><tr><th>Площадь</th><th>Светильников</th></tr><tr><td>10 м²</td><td>5–6</td></tr></table>',
    '<ul><li>Яркость</li><li>Угол рассеивания</li></ul>',
    `<p>Стоимость закладной — {{price:spot}}. <a href="${allowedLinks[0]}">подбор светильников</a>,`,
    ` <a href="${allowedLinks[1]}">калькулятор</a>.</p>`,
  ].join('');
  return {
    h1: 'Сколько светильников нужно на натяжной потолок: расчёт по площади',
    meta_title: 'Сколько светильников нужно на натяжной потолок — расчёт',
    meta_description: 'Считаем количество точечных светильников для натяжного потолка по площади комнаты: таблица, схемы и советы монтажника.',
    lead: 'Сколько светильников нужно на натяжной потолок — считаем по площади.',
    html,
    faq: [{ q: '1', a: '1' }, { q: '2', a: '2' }, { q: '3', a: '3' }],
    image_hints: ['Общий вид гостиной', 'План зон света', 'Отступы в коридоре', 'Крепление закладной', 'Светильник в ванной'],
    ...overrides,
  };
}

const qc1 = (a, store = {}) => runCode('QC-1: автопроверки', {
  input: [{ choices: [{ message: { content: JSON.stringify(a) } }], usage: { total_tokens: 9000, prompt_tokens: 3000, completion_tokens: 6000 } }],
  outputs: { 'Промпт: текст статьи': [{ ctx }] },
  store,
})[0];

test('QC-1: корректная статья проходит и учитывает токены в бюджете', () => {
  const a = article();
  // подгоняем объём под target_chars ±20%
  const plain = a.html.replace(/<[^>]+>/g, ' ').replace(/\s/g, '');
  const target = Number(lightingTopic.target_chars);
  assert.ok(plain.length >= target * 0.8 && plain.length <= target * 1.2, `объём тестовой статьи ${plain.length}`);
  const store = {};
  const r = qc1(a, store);
  assert.deepEqual(r.remarks, []);
  assert.equal(r.ok, true);
  assert.equal(Object.values(store.tokens)[0], 9000);
  assert.equal(r.ctx.tokens_out, 6000);
});

test('QC-1: подписи и FAQ не заменяют основной текст, одинаковые изображения не засчитываются', () => {
  const a = article();
  const short = qc1({
    ...a,
    html: `<p>Короткий текст.</p><figure><figcaption>${a.html.replace(/<[^>]+>/g, ' ')}</figcaption></figure>`,
    image_hints: ['Общий вид гостиной', 'общий вид гостиной!', ...a.image_hints.slice(1, 4)],
  });
  assert.ok(short.remarks.some((item) => item.includes('минимум 1 100')));
  assert.ok(short.remarks.some((item) => item.includes('5 разных заданий')));
  const repeated = qc1({ ...a, html: a.html + a.html.match(/<p>[^<]+<\/p>/)[0] });
  assert.ok(repeated.remarks.includes('Повторяются абзацы'));
});

test('QC-1: нарушения возвращаются списком замечаний', () => {
  const bad = article({
    meta_title: 'Светильники',
    html: `<h1>Заголовок</h1>${article().html}<p>Цена от 390 ₽ за штуку, <a href="https://example.com/">источник</a>, <a href="/osveshchenie/">ещё</a></p>`,
    faq: [],
  });
  const r = qc1(bad);
  assert.equal(r.ok, false);
  const text = r.remarks.join('\n');
  for (const part of ['тега H1', 'meta_title', 'цены числом', 'Внешняя ссылка', 'whitelist: /osveshchenie/', 'FAQ']) {
    assert.ok(text.includes(part), `нет замечания «${part}» в:\n${text}`);
  }
});

test('QC-1: невалидный JSON от модели', () => {
  const r = runCode('QC-1: автопроверки', {
    input: [{ choices: [{ message: { content: '{не json' } }] }],
    outputs: { 'Промпт: текст статьи': [{ ctx }] },
  })[0];
  assert.equal(r.ok, false);
  assert.match(r.remarks[0], /валидным JSON/);
});

test('QC-2: порог уникальности и пропуск при незавершённой проверке', () => {
  const outputs = { 'QC-1: автопроверки': [{ ctx }] };
  assert.equal(runCode('QC-2: уникальность', { input: [{ text_unique: '91.5' }], outputs })[0].ok, true);
  const low = runCode('QC-2: уникальность', { input: [{ text_unique: '70' }], outputs })[0];
  assert.equal(low.ok, false);
  assert.match(low.remarks[0], /70%/);
  const pending = runCode('QC-2: уникальность', { input: [{ error_code: 181, error_desc: 'Текст ещё не проверен' }], outputs })[0];
  assert.equal(pending.ok, true);
  assert.match(pending.ctx.uniqueness_note, /вручную/);
});

test('черновик: slug по транслитерации 2.2.4 и дата публикации по слоту недели', () => {
  const draft = (slot) => runCode('Собрать черновик для сайта', {
    input: [{ ctx: { ...ctx, topic: { ...lightingTopic, publish_slot: slot }, article: article(), uniqueness: 91.5 } }],
  })[0].body;
  const d = draft(0);
  assert.equal(d.slug, 'skolko-svetilnikov-nuzhno-na-natyazhnoy-potolok');
  assert.equal(lightingTopic.publish_week, '2027-W29');
  assert.equal(d.publish_at, '2027-07-19T09:00:00+03:00'); // понедельник
  assert.equal(draft(1).publish_at, '2027-07-21T09:00:00+03:00'); // среда
  assert.equal(draft(2).publish_at, '2027-07-23T09:00:00+03:00'); // пятница
  assert.equal(d.status, 'review');
  assert.equal(d.job_id, `BLOG-032-${settings.PROMPT_VERSION}`);
  assert.deepEqual(d.related_urls, ['/osveshchenie/svetilniki/', '/kalkulyator/', '/uslugi/ustanovka-svetilnikov/']);
  assert.equal(d.category_slug, 'osveshchenie');
});

test('повторы: не больше MAX_ATTEMPTS попыток', () => {
  const retry = (attempt) => runCode('Попытки остались?', { input: [{ ctx: { ...ctx, attempt }, remarks: ['x'] }] })[0];
  assert.equal(retry(1).retry, true);
  assert.equal(retry(settings.MAX_ATTEMPTS).retry, false);
  const next = runCode('Добавить замечания к промпту', { input: [retry(1)] })[0];
  assert.equal(next.ctx.attempt, 2);
  assert.deepEqual(next.ctx.remarks, ['x']);
});

test('синхронизация статусов: published и rejected попадают в таблицу, остальные — нет', () => {
  const review = runCode('Темы на модерации', {
    input: [
      { id: 'BLOG-001', status: 'review', article_id: 11 },
      { id: 'BLOG-002', status: 'review', article_id: 12 },
      { id: 'BLOG-003', status: 'review', article_id: 13 },
      { id: 'BLOG-004', status: 'ready', article_id: '' },
    ],
  });
  assert.equal(review.length, 3);
  const out = runCode('Сопоставить статусы', {
    input: [
      { article_id: 11, status: 'published', url: '/blog/osveshchenie/x/', published_at: '2027-04-19T09:00:00+03:00' },
      { article_id: 12, status: 'review' },
      { article_id: 13, status: 'rejected', reject_reason: 'мало примеров' },
    ],
    outputs: { 'Темы на модерации': review },
  });
  assert.deepEqual(out, [
    { id: 'BLOG-001', status: 'published', published_url: '/blog/osveshchenie/x/', published_at: '2027-04-19T09:00:00+03:00', last_error: '' },
    { id: 'BLOG-003', status: 'rejected', last_error: 'Отклонено редактором: мало примеров' },
  ]);
});

test('структура воркфлоу: связи валидны, воркфлоу выключен, секретов нет', () => {
  assert.equal(workflow.active, false);
  for (const [src, outs] of Object.entries(workflow.connections)) {
    assert.ok(nodes[src], `нет узла-источника ${src}`);
    for (const branch of outs.main) for (const c of branch) assert.ok(nodes[c.node], `нет узла ${c.node}`);
  }
  for (const n of workflow.nodes) {
    for (const cred of Object.values(n.credentials || {})) assert.match(cred.id, /^REPLACE_/, n.name);
  }
  const raw = JSON.stringify(workflow);
  assert.doesNotMatch(raw, /sk-[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(raw, /\d{8,10}:[A-Za-z0-9_-]{30,}/); // токен Telegram-бота
});
