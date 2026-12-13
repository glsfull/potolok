#!/usr/bin/env node
// Проверка согласованности ТЗ и приложений: структура разделов, допущения ↔ открытые вопросы,
// CSV-шаблоны (ядро, темы блога), воркфлоу n8n, локальные ссылки. Без зависимостей.
// Запуск: node scripts/check-docs.mjs  (код выхода 1 при ошибках)
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, parseRows } from '../examples/n8n-autoblog/csv.mjs';
import { loadAndRender, JSON_PATH as FORMS_JSON, MD_PATH as FORMS_MD } from '../experiments/render_forms_map.mjs';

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
  '2.12.4. Глоссарий', '2.12.5. Список станций метро, МЦК и МЦД Москвы', 'Открытые вопросы к заказчику',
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
check(blog.length === 500, `blog-topics.csv: нужно 500 тем, найдено ${blog.length}`);
const STATUSES = ['planned', 'ready', 'generating', 'review', 'published', 'rejected', 'error'];
const blogCategories = new Set([...siteMap.matchAll(/`\/blog\/([a-z0-9-]+)\/`/g)].map((m) => m[1]));
const ids = new Set();
const keys = new Set();
const blogTitles = new Set();
const normalizeKeyword = (value) => value.toLowerCase().replace(/ё/g, 'е').trim().replace(/\s+/g, ' ');
blog.forEach((r, i) => {
  const at = `blog-topics.csv:${i + 2}`;
  check(/^BLOG-\d{3}$/.test(r.id) && !ids.has(r.id), `${at}: id «${r.id}» неверный или повторяется`);
  ids.add(r.id);
  check(STATUSES.includes(r.status), `${at}: статус «${r.status}»`);
  check(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(r.publish_week), `${at}: publish_week «${r.publish_week}»`);
  check(blogCategories.has(r.category), `${at}: категории /blog/${r.category}/ нет в карте 2.3.3`);
  check(r.title && r.main_keyword && r.secondary_keywords, `${at}: нужны заголовок, основной и сопутствующие ключи`);
  const title = normalizeKeyword(r.title);
  const keyword = normalizeKeyword(r.main_keyword);
  check(!blogTitles.has(title), `${at}: заголовок «${r.title}» повторяется`);
  check(!keys.has(keyword), `${at}: main_keyword «${r.main_keyword}» повторяется (каннибализация)`);
  blogTitles.add(title);
  keys.add(keyword);
  check(!queries.has(r.main_keyword), `${at}: main_keyword «${r.main_keyword}» уже закреплён за коммерческой страницей ядра`);
  check(['informational', 'commercial-informational'].includes(r.intent), `${at}: intent «${r.intent}»`);
  check(coreUrls.has(r.target_url), `${at}: target_url ${r.target_url} нет в семантическом ядре`);
  for (const u of r.extra_links.split(';').map((s) => s.trim()).filter(Boolean)) {
    check(mapUrls.has(u), `${at}: extra_links ${u} нет в карте 2.3.3`);
  }
  check(/^\d+$/.test(r.target_chars) && +r.target_chars >= 7000 && +r.target_chars <= 12000, `${at}: target_chars «${r.target_chars}»`);
});
const sortedWeeks = blog.map((r) => r.publish_week);
check(sortedWeeks.join() === [...sortedWeeks].sort().join(), 'blog-topics.csv: темы должны идти по publish_week');
check(tz.includes(`${blog.length} статей`) || tz.includes(`${blog.length} тем`), `ТЗ: число тем блога (${blog.length}) не упоминается в тексте`);

// ---------- Полное ядро этапа 1 (критерии 2–3 флажка F1) ----------
// Собирается experiments/build_semantic_core.py: формат 2.12.1 + частотности и источник.
const FULL_HEADER = [...CORE_HEADER, 'freq_exact_ru', 'freq_base_ru', 'freq_region1_est', 'source'];
const SERVICE_URLS = /^\/(blog|politika-|soglasie-|polzovatelskoe-|rekvizity|spasibo|karta-sayta)/;
const CLASS_OF = (f) => (f >= 1000 ? 'ВЧ' : f >= 100 ? 'СЧ' : 'НЧ');
const FREQ_CLASS = { 'ВЧ': '>=1000', 'СЧ': '100-999', 'НЧ': '<100' };
const fullText = read('docs/appendix/semantic-core-full.csv');
check(parseRows(fullText)[0].join() === FULL_HEADER.join(), 'semantic-core-full.csv: заголовок не совпадает с 2.12.1 + доп. столбцы');
const full = parseCsv(fullText);
check(full.length >= 1500, `semantic-core-full.csv: ${full.length} фраз, для F1 нужно ≥ 1 500`);
const fullQueries = new Set();
const fullClusters = new Map();
full.forEach((r, i) => {
  const at = `semantic-core-full.csv:${i + 2}`;
  check(r.intent === 'коммерческий', `${at}: в коммерческом ядре intent «${r.intent}»`);
  check(mapUrls.has(r.url) && !SERVICE_URLS.test(r.url), `${at}: URL ${r.url} нет в карте 2.3.3 или это блог/служебная страница`);
  check(!fullQueries.has(r.query), `${at}: запрос «${r.query}» повторяется`);
  fullQueries.add(r.query);
  // Класс — по реальной частотности Wordstat, а пока её нет — по оценке для региона 1.
  const f = r.freq_exact_ws === '' ? Number(r.freq_region1_est) : Number(r.freq_exact_ws);
  check(/^\d+$/.test(r.freq_region1_est) && (r.freq_exact_ws === '' || /^\d+$/.test(r.freq_exact_ws)), `${at}: частотности должны быть целыми числами`);
  check(f >= 5, `${at}: частотность ${f} < 5 — фраза должна быть вычищена (2.4.1, шаг 3)`);
  check(r.query_type === CLASS_OF(f) && r.freq_class_estimate === FREQ_CLASS[r.query_type], `${at}: класс ${r.query_type} не соответствует частотности ${f}`);
  check(['0', '1'].includes(r.is_main), `${at}: is_main «${r.is_main}»`);
  if (r.is_main === '1') {
    check(r.title.length >= 50 && r.title.length <= 70, `${at}: title ${r.title.length} символов (нужно 50–70)`);
    check(r.description.length >= 120 && r.description.length <= 160, `${at}: description ${r.description.length} символов (нужно 120–160)`);
    check(r.h1 && r.h1 !== r.title, `${at}: H1 пустой или совпадает с title`);
  } else {
    check(!r.title && !r.h1 && !r.description, `${at}: метатеги заполняются только в строке is_main=1`);
  }
  if (!fullClusters.has(r.cluster)) fullClusters.set(r.cluster, []);
  fullClusters.get(r.cluster).push(r);
});
const fullUrlOwner = new Map();
for (const [cluster, rows] of fullClusters) {
  check(rows.filter((r) => r.is_main === '1').length === 1, `Полное ядро: в кластере «${cluster}» должна быть ровно одна строка is_main=1`);
  const urls = new Set(rows.map((r) => r.url));
  check(urls.size === 1, `Полное ядро: у кластера «${cluster}» несколько URL`);
  const [u] = urls;
  check(!fullUrlOwner.has(u), `Полное ядро: URL ${u} у двух кластеров`);
  fullUrlOwner.set(u, cluster);
  // Название кластера и URL — те же, что в черновике 2.12.1 (метатеги берутся оттуда).
  check(urlOwner.get(u) === cluster, `Полное ядро: кластер «${cluster}» ↔ ${u} не совпадает с semantic-core.csv`);
}
for (const t of blog) check(!fullQueries.has(t.main_keyword), `blog-topics.csv: main_keyword «${t.main_keyword}» есть в коммерческом ядре (каннибализация)`);
const blogPhrases = parseCsv(read('docs/appendix/semantic-core-blog.csv'));
for (const [i, r] of blogPhrases.entries()) {
  const at = `semantic-core-blog.csv:${i + 2}`;
  check(!fullQueries.has(r.query), `${at}: «${r.query}» одновременно в коммерческом ядре`);
  check(blogCategories.has(r.category), `${at}: категории /blog/${r.category}/ нет в карте 2.3.3`);
  check(r.blog_topic === '' || ids.has(r.blog_topic), `${at}: темы ${r.blog_topic} нет в blog-topics.csv`);
}
const coreReport = JSON.parse(read('docs/stage-1/yadro-otchet.json'));
check(coreReport.core_total === full.length && coreReport.core_clusters === fullClusters.size && coreReport.info_total === blogPhrases.length,
  'yadro-otchet.json: цифры не совпадают с CSV — перезапустите experiments/build_semantic_core.py');
// «2 645» в тексте = 2645: пробелы между разрядами не мешают сверке.
const digits = (text) => text.replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, '$1');
const tzDigits = digits(tz);
check(tzDigits.includes(`${full.length} фраз`) && tzDigits.includes(`${fullClusters.size} коммерческ`),
  `ТЗ: числа полного ядра в тексте не совпадают с файлом (${full.length} фраз, ${fullClusters.size} коммерческих кластеров)`);
const coreDoc = digits(read('docs/stage-1/semanticheskoe-yadro.md'));
check(coreDoc.includes(`${full.length} фраз`) && coreDoc.includes(`${fullClusters.size} кластер`) && coreDoc.includes(`${blogPhrases.length} информационн`),
  'semanticheskoe-yadro.md: числа не совпадают с CSV — перезапустите experiments/render_core_report.py');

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

// ---------- Бюджет 2.9.2 и 2.9.3: арифметика таблиц ----------
const num = (c) => { const v = c.replace(/\*\*/g, '').replace(/\s/g, ''); return v === '—' ? 0 : Number(v); };
const tableRows = (text) => text.split('\n').filter((l) => l.startsWith('| ') && !/^\|[-|]+\|$/.test(l))
  .map((l) => l.slice(2, -2).split(' | ').map((c) => c.trim()));
const budRows = tableRows(section('2.9.3. Бюджет разработки')).slice(1);
const roleRows = budRows.filter((r) => /^\d[\d\s]*$/.test(r[1]));
const rates = roleRows.map((r) => num(r[1]));
check(roleRows.length >= 10, `2.9.3: найдено только ${roleRows.length} ролей`);
const sums = [0, 0, 0];
const days = [0, 0, 0];
for (const r of roleRows) {
  for (let v = 0; v < 3; v += 1) {
    const d = num(r[2 + v * 2]);
    const rub = num(r[3 + v * 2]);
    check(d * num(r[1]) === rub, `2.9.3: «${r[0]}», вариант ${v + 1}: ${d} × ${r[1]} ≠ ${r[3 + v * 2]}`);
    sums[v] += rub;
    days[v] += d;
  }
}
const workRow = budRows.find((r) => r[0] === '**Итого работы**');
const reserveRow = budRows.find((r) => r[0].startsWith('Резерв на риски'));
const grandRow = budRows.find((r) => r[0] === '**Итого с резервом**');
check(workRow && reserveRow && grandRow, '2.9.3: нет строк «Итого работы», «Резерв», «Итого с резервом»');
const fixedRows = budRows.slice(budRows.indexOf(workRow) + 1, budRows.indexOf(reserveRow));
for (let v = 0; v < 3; v += 1) {
  check(num(workRow[2 + v * 2]) === days[v] && num(workRow[3 + v * 2]) === sums[v], `2.9.3: «Итого работы», вариант ${v + 1} не равно сумме строк`);
  const subtotal = sums[v] + fixedRows.reduce((a, r) => a + num(r[3 + v * 2]), 0);
  const reserve = num(reserveRow[3 + v * 2]);
  check(reserve === Math.round(subtotal * 0.15 / 1000) * 1000, `2.9.3: резерв варианта ${v + 1} не равен 15%`);
  check(num(grandRow[3 + v * 2]) === subtotal + reserve, `2.9.3: «Итого с резервом», вариант ${v + 1} не сходится`);
}
const stageRows = tableRows(section('2.9.2. Сроки и трудозатраты')).slice(1);
const stageTotal = stageRows.find((r) => r[0] === '**Итого**');
const stages = stageRows.filter((r) => r !== stageTotal);
check(stages.length >= 9 && stageTotal, `2.9.2: найдено ${stages.length} этапов, строка «Итого» ${stageTotal ? 'есть' : 'не найдена'}`);
const colSum = rates.map(() => 0);
let stageDays = 0;
let stageRub = 0;
for (const r of stages) {
  const d = r.slice(2, 2 + rates.length).map(num);
  check(d.length === rates.length && r.length === rates.length + 4, `2.9.2: «${r[0]}» — неверное число столбцов`);
  d.forEach((x, i) => { colSum[i] += x; });
  const total = d.reduce((a, x) => a + x, 0);
  const rub = d.reduce((a, x, i) => a + x * rates[i], 0);
  check(num(r[rates.length + 2]) === total, `2.9.2: «${r[0]}» — сумма чел.-дней ${total}, в таблице ${r[rates.length + 2]}`);
  check(num(r[rates.length + 3]) === rub, `2.9.2: «${r[0]}» — стоимость ${rub}, в таблице ${r[rates.length + 3]}`);
  stageDays += total;
  stageRub += rub;
}
if (stageTotal) {
  colSum.forEach((x, i) => {
    check(num(stageTotal[2 + i]) === x, `2.9.2: «Итого» по столбцу ${i + 1}: ${x}, в таблице ${stageTotal[2 + i]}`);
    check(num(roleRows[i][4]) === x, `2.9.3: «${roleRows[i][0]}», оптимальный — ${roleRows[i][4]} чел.-дн., а в 2.9.2 ${x}`);
  });
  check(num(stageTotal[rates.length + 2]) === stageDays && stageDays === days[1], '2.9.2: итог чел.-дней не совпадает с 2.9.3');
  check(num(stageTotal[rates.length + 3]) === stageRub && stageRub === sums[1], '2.9.2: итог стоимости не совпадает с 2.9.3');
}

// ---------- Этап 2: карта форм и целей Метрики ----------
const formsData = JSON.parse(read(FORMS_JSON));
check(read(FORMS_MD) === loadAndRender(root), `${FORMS_MD} не совпадает с ${FORMS_JSON}: node experiments/render_forms_map.mjs`);
const formIdSet = new Set(formsData.forms.map((f) => f.id));
const goalIdSet = new Set(formsData.goals.map((g) => g.id));
check(formIdSet.size === formsData.forms.length && goalIdSet.size === formsData.goals.length, `${FORMS_JSON}: повторяются коды форм или целей`);
for (const f of formsData.forms) {
  for (const g of f.goals) check(goalIdSet.has(g), `${FORMS_JSON}: форма ${f.id} ссылается на неизвестную цель ${g}`);
}
for (const p of formsData.pages) {
  for (const f of p.forms) check(formIdSet.has(f), `${FORMS_JSON}: шаблон ${p.id} — неизвестная форма ${f}`);
  for (const g of p.goals) check(goalIdSet.has(g), `${FORMS_JSON}: шаблон ${p.id} — неизвестная цель ${g}`);
}
const usedGoals = new Set([...formsData.forms.flatMap((f) => f.goals), ...formsData.pages.flatMap((p) => p.goals)]);
for (const g of goalIdSet) check(usedGoals.has(g), `${FORMS_JSON}: цель ${g} не привязана ни к форме, ни к шаблону`);

// ---------- Локальные ссылки в Markdown ----------
const mdIn = (dir) => (existsSync(resolve(root, dir)) ? readdirSync(resolve(root, dir)).filter((f) => f.endsWith('.md')).map((f) => `${dir}/${f}`) : []);
const stageDocs = [...mdIn('docs/stage-1'), ...mdIn('docs/stage-2'), ...mdIn('docs/stage-3')];
for (const file of ['README.md', 'docs/TZ.md', 'site/stub/README.md', 'site/staging/README.md', 'site/production/README.md', ...stageDocs]) {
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
console.log(`check-docs: OK — ${checks} проверок (запросов черновика ядра: ${core.length}, кластеров: ${byCluster.size}, полное ядро: ${full.length} фраз в ${fullClusters.size} кластерах, тем блога: ${blog.length}, узлов n8n: ${names.length}, открытых вопросов: ${qIds.length}, допущений: ${assumptionLines.length})`);
