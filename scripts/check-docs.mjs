#!/usr/bin/env node
// Проверка согласованности ТЗ и приложений: структура разделов, допущения ↔ открытые вопросы,
// CSV-шаблоны (ядро, темы блога), воркфлоу n8n, локальные ссылки. Без зависимостей.
// Запуск: node scripts/check-docs.mjs  (код выхода 1 при ошибках)
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, parseRows } from '../examples/n8n-autoblog/csv.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const errors = [];
const fail = (msg) => errors.push(msg);
let checks = 0;
const check = (cond, msg) => { checks += 1; if (!cond) fail(msg); };

// ---------- ТЗ: обязательные разделы ----------
const tz = read('docs/TZ.md');
const lines = tz.split('\n');
const headings = lines.filter((l) => /^#{1,6} /.test(l)).map((l) => l.replace(/^#+ /, '').trim());
const required = [
  '2.1. Резюме проекта', '2.2. Архитектура решения', '2.3. Структура сайта и карта страниц',
  '2.4. Семантическое ядро и SEO-стратегия', '2.5. Контент и блог', '2.6. Функциональные требования',
  '2.7. Дорожная карта проекта (Roadmap) с «флажками»', '2.8. Роли и команда', '2.9. Оценка сроков и бюджета',
  '2.10. Риски и способы их снижения', '2.11. Критерии приёмки (Acceptance criteria)', '2.12. Приложения',
  '2.12.1. Шаблон семантического ядра', '2.12.2. Шаблон таблицы тем для блога', '2.12.3. Пример воркфлоу n8n',
  '2.12.4. Глоссарий', 'Открытые вопросы к заказчику',
];
for (const h of required) check(headings.includes(h), `ТЗ: нет раздела «${h}»`);

// Оглавление: каждая якорная ссылка ведёт на существующий заголовок (правила якорей GitHub).
const slug = (h) => h.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
const anchors = new Set(headings.map(slug));
for (const [, a] of tz.matchAll(/\]\(#([^)]+)\)/g)) check(anchors.has(decodeURIComponent(a)), `ТЗ: якорь #${a} не найден`);

// Раздел по заголовку: текст от заголовка до следующего заголовка того же или более высокого уровня.
function section(title) {
  const start = lines.findIndex((l) => /^#+ /.test(l) && l.replace(/^#+ /, '').startsWith(title));
  if (start < 0) return '';
  const level = lines[start].match(/^#+/)[0].length;
  let end = lines.findIndex((l, i) => i > start && /^#+ /.test(l) && l.match(/^#+/)[0].length <= level);
  if (end < 0) end = lines.length;
  return lines.slice(start, end).join('\n');
}

// ---------- Допущения ↔ открытые вопросы ----------
const questions = section('Открытые вопросы к заказчику');
const qIds = [...questions.matchAll(/^\| (Q\d+) \|/gm)].map((m) => m[1]);
check(qIds.length >= 20, `Открытые вопросы: ожидалось ≥ 20, найдено ${qIds.length}`);
qIds.forEach((q, i) => check(q === `Q${i + 1}`, `Открытые вопросы: нарушена нумерация на ${q} (ожидался Q${i + 1})`));
const qSet = new Set(qIds);
const qStart = lines.findIndex((l) => l === '## Открытые вопросы к заказчику');
const assumptionLines = lines
  .map((l, i) => ({ l, n: i + 1 }))
  .filter(({ l, n }) => n - 1 < qStart && /\*\*Допущени|\(Допущени|\*\*Решение заказчика/.test(l) && !l.startsWith('> '));
// С версии 2.0 часть допущений заменена решениями заказчика («Решение заказчика (Qn)»): считаем оба вида.
check(assumptionLines.length >= 10, `Допущения и решения заказчика: найдено только ${assumptionLines.length}`);
const referenced = new Set();
for (const { l, n } of assumptionLines) {
  const refs = l.match(/Q\d+/g) || [];
  check(refs.length > 0, `ТЗ:${n}: допущение не продублировано в открытых вопросах (нет ссылки Qn)`);
  for (const q of refs) { referenced.add(q); check(qSet.has(q), `ТЗ:${n}: ссылка на несуществующий вопрос ${q}`); }
}

// ---------- Карта страниц 2.3.3 ----------
const siteMap = section('2.3.3. Список страниц с URL');
const mapUrls = new Set([...siteMap.matchAll(/`(\/[^`\s]*)`/g)].map((m) => m[1]).filter((u) => !u.includes('{')));
mapUrls.add('/');
check(mapUrls.size >= 60, `Карта страниц: найдено только ${mapUrls.size} URL`);

// ---------- Семантическое ядро ----------
const CORE_HEADER = ['cluster', 'query', 'query_type', 'freq_class_estimate', 'freq_exact_ws', 'intent', 'url', 'title', 'h1', 'description', 'is_main'];
const coreText = read('docs/appendix/semantic-core.csv');
check(parseRows(coreText)[0].join() === CORE_HEADER.join(), 'semantic-core.csv: заголовок не совпадает с 2.12.1');
const core = parseCsv(coreText);
const coreUrls = new Set();
const byCluster = new Map();
const queries = new Set();
core.forEach((r, i) => {
  const at = `semantic-core.csv:${i + 2}`;
  check(['ВЧ', 'СЧ', 'НЧ'].includes(r.query_type), `${at}: query_type «${r.query_type}»`);
  check(['коммерческий', 'коммерческо-информационный', 'информационный', 'навигационный'].includes(r.intent.split(', ')[0]), `${at}: intent «${r.intent}»`);
  check(['0', '1'].includes(r.is_main), `${at}: is_main «${r.is_main}»`);
  check(r.freq_exact_ws === '' || /^\d+$/.test(r.freq_exact_ws), `${at}: freq_exact_ws должно быть числом`);
  check(!queries.has(r.query), `${at}: запрос «${r.query}» повторяется`);
  queries.add(r.query);
  check(mapUrls.has(r.url), `${at}: URL ${r.url} нет в карте 2.3.3`);
  coreUrls.add(r.url);
  if (!byCluster.has(r.cluster)) byCluster.set(r.cluster, []);
  byCluster.get(r.cluster).push(r);
  if (r.is_main === '1') {
    check(r.title.length >= 50 && r.title.length <= 70, `${at}: title ${r.title.length} символов (нужно 50–70)`);
    check(r.description.length >= 120 && r.description.length <= 160, `${at}: description ${r.description.length} символов (нужно 120–160)`);
    check(r.h1 && r.h1 !== r.title, `${at}: H1 пустой или совпадает с title`);
  } else {
    check(!r.title && !r.h1 && !r.description, `${at}: метатеги заполняются только в строке is_main=1`);
  }
});
const urlOwner = new Map();
for (const [cluster, rows] of byCluster) {
  check(rows.filter((r) => r.is_main === '1').length === 1, `Ядро: в кластере «${cluster}» должна быть ровно одна строка is_main=1`);
  const urls = new Set(rows.map((r) => r.url));
  check(urls.size === 1, `Ядро: у кластера «${cluster}» несколько URL`);
  const [u] = urls;
  check(!urlOwner.has(u), `Ядро: URL ${u} у двух кластеров — «${urlOwner.get(u)}» и «${cluster}»`);
  urlOwner.set(u, cluster);
}
const titles = core.filter((r) => r.is_main === '1').map((r) => r.title);
check(new Set(titles).size === titles.length, 'Ядро: title повторяются');
check(tz.includes(`${core.length} запросов`) && tz.includes(`${byCluster.size} кластер`),
  `ТЗ: числа ядра в тексте не совпадают с файлом (${core.length} запросов, ${byCluster.size} кластеров)`);

// ---------- Таблица тем блога ----------
const BLOG_HEADER = ['id', 'status', 'publish_week', 'category', 'title', 'main_keyword', 'secondary_keywords', 'intent', 'target_url',
  'extra_links', 'target_chars', 'notes', 'article_id', 'admin_url', 'uniqueness', 'published_url', 'published_at', 'last_error'];
const blogText = read('docs/appendix/blog-topics.csv');
check(parseRows(blogText)[0].join() === BLOG_HEADER.join(), 'blog-topics.csv: заголовок не совпадает с 2.12.2');
const blog = parseCsv(blogText);
const STATUSES = ['planned', 'ready', 'generating', 'review', 'published', 'rejected', 'error'];
const blogCategories = new Set([...siteMap.matchAll(/`\/blog\/([a-z0-9-]+)\/`/g)].map((m) => m[1]));
const ids = new Set();
const keys = new Set();
blog.forEach((r, i) => {
  const at = `blog-topics.csv:${i + 2}`;
  check(/^BLOG-\d{3}$/.test(r.id) && !ids.has(r.id), `${at}: id «${r.id}» неверный или повторяется`);
  ids.add(r.id);
  check(STATUSES.includes(r.status), `${at}: статус «${r.status}»`);
  check(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(r.publish_week), `${at}: publish_week «${r.publish_week}»`);
  check(blogCategories.has(r.category), `${at}: категории /blog/${r.category}/ нет в карте 2.3.3`);
  check(r.title && r.main_keyword, `${at}: пустой title или main_keyword`);
  check(!keys.has(r.main_keyword), `${at}: main_keyword «${r.main_keyword}» повторяется (каннибализация)`);
  keys.add(r.main_keyword);
  check(!queries.has(r.main_keyword), `${at}: main_keyword «${r.main_keyword}» уже закреплён за коммерческой страницей ядра`);
  check(['informational', 'commercial-informational'].includes(r.intent), `${at}: intent «${r.intent}»`);
  check(coreUrls.has(r.target_url), `${at}: target_url ${r.target_url} нет в семантическом ядре`);
  for (const u of r.extra_links.split(';').map((s) => s.trim()).filter(Boolean)) {
    check(mapUrls.has(u), `${at}: extra_links ${u} нет в карте 2.3.3`);
  }
  check(/^\d+$/.test(r.target_chars) && +r.target_chars >= 3000 && +r.target_chars <= 12000, `${at}: target_chars «${r.target_chars}»`);
});
const sortedWeeks = blog.map((r) => r.publish_week);
check(sortedWeeks.join() === [...sortedWeeks].sort().join(), 'blog-topics.csv: темы должны идти по publish_week');
check(tz.includes(`${blog.length} статей`) || tz.includes(`${blog.length} тем`), `ТЗ: число тем блога (${blog.length}) не упоминается в тексте`);

// ---------- Воркфлоу n8n ----------
const wf = JSON.parse(read('docs/appendix/n8n-autoblog-workflow.json'));
const names = wf.nodes.map((n) => n.name);
check(new Set(names).size === names.length, 'Воркфлоу: имена узлов повторяются');
check(wf.active === false, 'Воркфлоу: должен импортироваться выключенным (active: false)');
for (const [from, outs] of Object.entries(wf.connections)) {
  check(names.includes(from), `Воркфлоу: связь из несуществующего узла «${from}»`);
  for (const branch of outs.main || []) for (const c of branch || []) check(names.includes(c.node), `Воркфлоу: связь в несуществующий узел «${c.node}»`);
}
for (const n of wf.nodes) {
  for (const c of Object.values(n.credentials || {})) check(/^REPLACE_/.test(c.id), `Воркфлоу: у узла «${n.name}» не заглушка в credentials`);
}
const wfText = JSON.stringify(wf);
check(!/sk-[A-Za-z0-9]{20,}|\b\d{8,10}:[A-Za-z0-9_-]{30,}/.test(wfText), 'Воркфлоу: похоже на секрет (API-ключ или токен бота)');
// Узлы, упомянутые в 2.12.3, должны существовать (защита от рассинхронизации таблицы и JSON).
const wfSection = section('2.12.3. Пример воркфлоу n8n');
for (const [, ref] of wfSection.matchAll(/«([^»]+)»/g)) {
  if (/^(Ежедневно|Настройки|Таблица тем|Темы на|Сайт:|Сопоставить)/.test(ref)) check(names.includes(ref), `2.12.3: узла «${ref}» нет в JSON`);
}

// ---------- Локальные ссылки в Markdown ----------
for (const file of ['README.md', 'docs/TZ.md']) {
  const text = read(file);
  for (const [, href] of text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z]+:/i.test(href)) continue;
    check(existsSync(resolve(root, dirname(file), decodeURIComponent(href))), `${file}: битая ссылка ${href}`);
  }
}

if (errors.length) {
  console.error(`check-docs: ${errors.length} ошибок из ${checks} проверок`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log(`check-docs: OK — ${checks} проверок (запросов ядра: ${core.length}, кластеров: ${byCluster.size}, тем блога: ${blog.length}, узлов n8n: ${names.length}, открытых вопросов: ${qIds.length}, допущений: ${assumptionLines.length})`);
