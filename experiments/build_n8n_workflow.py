"""Генератор docs/appendix/n8n-autoblog-workflow.json.

Воркфлоу собирается из Python, чтобы JSON всегда был валидным, а связи узлов
не расходились с названиями. Запуск: python3 experiments/build_n8n_workflow.py
"""
import json
import pathlib
import uuid

NS = uuid.UUID('6f1c3a52-6a0e-4d55-9a43-0d6b5d0c2a11')
nodes, connections = [], {}


def nid(name):
    return str(uuid.uuid5(NS, name))


def node(name, type_, version, params, pos, creds=None, **extra):
    n = {'parameters': params, 'id': nid(name), 'name': name, 'type': type_,
         'typeVersion': version, 'position': pos}
    if creds:
        n['credentials'] = creds
    n.update(extra)
    nodes.append(n)
    return name


def link(src, dst, out=0):
    outs = connections.setdefault(src, {'main': []})['main']
    while len(outs) <= out:
        outs.append([])
    outs[out].append({'node': dst, 'type': 'main', 'index': 0})


CFG = "$('Настройки').first().json"
SYNC_CFG = "$('Настройки синхронизации').first().json"


def sheet_ref(cfg=CFG):
    return ({'__rl': True, 'value': f"={{{{ {cfg}.TOPICS_SHEET_ID }}}}", 'mode': 'id'},
            {'__rl': True, 'value': f"={{{{ {cfg}.TOPICS_SHEET_TAB }}}}", 'mode': 'name'})


SHEET, TAB = sheet_ref()
SITE_AUTH = {'httpHeaderAuth': {'id': 'REPLACE_SITE_TOKEN_CREDENTIAL', 'name': 'Сайт: Bearer-токен np_autoblog_api'}}
LLM_AUTH = {'httpHeaderAuth': {'id': 'REPLACE_DEEPSEEK_CREDENTIAL', 'name': 'DeepSeek API (Authorization: Bearer …)'}}
TEXTRU_AUTH = {'httpCustomAuth': {'id': 'REPLACE_TEXTRU_CREDENTIAL', 'name': 'Text.ru API (userkey в теле)'}}
TG_AUTH = {'telegramApi': {'id': 'REPLACE_TELEGRAM_CREDENTIAL', 'name': 'Telegram-бот уведомлений'}}
SHEETS_AUTH = {'googleSheetsOAuth2Api': {'id': 'REPLACE_GOOGLE_CREDENTIAL', 'name': 'Google Sheets: таблица тем'}}


def sheet_update(name, pos, values, cfg=CFG):
    sheet, tab = sheet_ref(cfg)
    schema = [{'id': k, 'displayName': k, 'required': False, 'defaultMatch': k == 'id',
               'display': True, 'type': 'string', 'canBeUsedToMatch': True} for k in values]
    return node(name, 'n8n-nodes-base.googleSheets', 4.5, {
        'operation': 'update', 'documentId': sheet, 'sheetName': tab,
        'columns': {'mappingMode': 'defineBelow', 'value': values, 'matchingColumns': ['id'], 'schema': schema},
        'options': {}}, pos, SHEETS_AUTH)


def if_true(name, expr, pos):
    return node(name, 'n8n-nodes-base.if', 2, {
        'conditions': {
            'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'loose'},
            'conditions': [{'id': nid(name + ':c'), 'leftValue': expr, 'rightValue': '',
                            'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}],
            'combinator': 'and'},
        'options': {}}, pos)


def http(name, pos, method, url, creds=None, body=None, auth_type='httpHeaderAuth', **opts):
    p = {'method': method, 'url': url, 'options': {'timeout': opts.pop('timeout', 30000)}}
    if creds:
        p.update({'authentication': 'genericCredentialType', 'genericAuthType': auth_type})
    if body is not None:
        p.update({'sendBody': True, 'specifyBody': 'json', 'jsonBody': body})
    p.update(opts)
    return node(name, 'n8n-nodes-base.httpRequest', 4.2, p, pos, creds, retryOnFail=True, maxTries=3, waitBetweenTries=5000)


def code(name, js, pos):
    return node(name, 'n8n-nodes-base.code', 2, {'jsCode': js.strip() + '\n'}, pos)


# ---------- 1. Запуск и настройки ----------
node('Расписание: пн–пт 06:00', 'n8n-nodes-base.scheduleTrigger', 1.2,
     {'rule': {'interval': [{'field': 'cronExpression', 'expression': '0 6 * * 1-5'}]}}, [0, 300])
node('Настройки', 'n8n-nodes-base.set', 3.4, {'assignments': {'assignments': [
    {'id': nid('cfg:' + k), 'name': k, 'value': v, 'type': t} for k, v, t in [
        ('SITE_URL', 'https://natyazhnyye-potolki.ru', 'string'),
        ('API_BASE', '/index.php?route=api/np/autoblog', 'string'),
        ('TOPICS_SHEET_ID', 'REPLACE_WITH_GOOGLE_SHEET_ID', 'string'),
        ('TOPICS_SHEET_TAB', 'topics', 'string'),
        ('LLM_BASE_URL', 'https://api.deepseek.com', 'string'),
        ('LLM_MODEL', 'deepseek-chat', 'string'),
        ('PROMPT_VERSION', 'blog-v4', 'string'),
        ('MIN_UNIQUENESS', 85, 'number'),
        ('MAX_ATTEMPTS', 3, 'number'),
        ('MONTHLY_TOKEN_BUDGET', 2000000, 'number'),
        ('EDITOR_CHAT_ID', 'REPLACE_WITH_TELEGRAM_CHAT_ID', 'string'),
        ('PUBLISH_HOUR_MSK', 9, 'number'),
        ('LOOKAHEAD_WEEKS', 2, 'number'),
        ('MAX_IN_REVIEW', 8, 'number'),
    ]]}, 'options': {}}, [220, 300])
node('Таблица тем: прочитать', 'n8n-nodes-base.googleSheets', 4.5, {
    'operation': 'read', 'documentId': SHEET, 'sheetName': TAB, 'options': {}},
    [440, 300], SHEETS_AUTH, alwaysOutputData=True)

code('Выбрать тему и проверить бюджет', r"""
// Берём одну тему со статусом ready и самой ранней неделей публикации,
// но не дальше LOOKAHEAD_WEEKS недель вперёд: ритм публикаций задаёт таблица, а не cron.
const cfg = $('Настройки').first().json;
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7)); // четверг этой недели
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
const horizon = isoWeek(new Date(Date.now() + Number(cfg.LOOKAHEAD_WEEKS || 0) * 7 * 86400000));
const all = $input.all().map((i) => i.json).filter((r) => r && r.id);
// Шаг 1 из 2.5.3: тема не должна дублировать уже взятую в работу или опубликованную статью.
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();
const taken = new Set(all.filter((r) => ['generating', 'review', 'published'].includes(r.status)).map((r) => norm(r.main_keyword)));
const rows = all.filter((r) => r.status === 'ready' && !taken.has(norm(r.main_keyword))
  && /^\d{4}-W\d{2}$/.test(String(r.publish_week)) && String(r.publish_week) <= horizon);
if (rows.length === 0) return []; // нечего генерировать — воркфлоу тихо завершается
// Риск 23 в 2.10: модерация не успевает — новые черновики не генерируем, пока очередь review не разберут.
const inReview = all.filter((r) => r.status === 'review').length;
if (inReview >= Number(cfg.MAX_IN_REVIEW || Infinity)) return [];

// Месячный бюджет токенов (2.5.3): счётчик хранится в static data активного воркфлоу.
const store = $getWorkflowStaticData('global');
const month = new Date().toISOString().slice(0, 7);
const used = (store.tokens && store.tokens[month]) || 0;
if (used >= cfg.MONTHLY_TOKEN_BUDGET) {
  throw new Error(`Бюджет токенов на ${month} исчерпан: ${used} из ${cfg.MONTHLY_TOKEN_BUDGET}`);
}

rows.sort((a, b) => String(a.publish_week).localeCompare(String(b.publish_week)) || String(a.id).localeCompare(String(b.id)));
const topic = rows[0];
// Порядковый номер темы внутри своей недели: 0 → пн, 1 → ср, 2 → пт, 3 → вт, 4 → чт.
const publish_slot = all.filter((r) => r.publish_week === topic.publish_week && String(r.id) < String(topic.id)).length;
return [{ json: { topic: { ...topic, publish_slot }, job_id: `${topic.id}-${cfg.PROMPT_VERSION}` } }];
""", [660, 300])
sheet_update('Таблица тем: status = generating', [880, 300], {
    'id': "={{ $('Выбрать тему и проверить бюджет').first().json.topic.id }}", 'status': 'generating'})
http('Сайт: GET /links', [1100, 300], 'GET', f"={{{{ {CFG}.SITE_URL + {CFG}.API_BASE + '/links' }}}}", SITE_AUTH)
http('Сайт: GET /prices', [1320, 300], 'GET', f"={{{{ {CFG}.SITE_URL + {CFG}.API_BASE + '/prices' }}}}", SITE_AUTH)

# ---------- 2. Генерация ----------
code('Промпт: план статьи', r"""
const cfg = $('Настройки').first().json;
const { topic, job_id } = $('Выбрать тему и проверить бюджет').first().json;
// Ответы сайта: { links: [{url, anchor}] } и { placeholders: [{key, title}] }
const links = ($('Сайт: GET /links').first().json.links || []).map((l) => l.url);
const placeholders = ($json.placeholders || []).map((p) => `{{price:${p.key}}}`);
const allowed = [topic.target_url, ...String(topic.extra_links || '').split(';')]
  .map((s) => s.trim()).filter(Boolean)
  .concat(links.slice(0, 40));
const allowedLinks = [...new Set(allowed)];

const system = [
  'Ты — технолог компании «Натяжные потолки» (natyazhnyye-potolki.ru, Москва): собственная профессиональная бригада монтирует натяжные потолки на плёнке MSD.',
  'Составь план статьи для блога компании. Верни строго JSON:',
  '{"h1": "...", "sections": [{"h2": "...", "h3": ["..."], "theses": ["..."]}], "faq_questions": ["..."]}.',
  'Разделов H2 — от 4 до 10. Вопросов FAQ — от 3 до 6.',
].join('\n');
const user = [
  `Тема: ${topic.title}`,
  `Основной ключ: ${topic.main_keyword}`,
  `Дополнительные ключи: ${topic.secondary_keywords || '—'}`,
  `Интент: ${topic.intent}`,
  `Целевой объём: ${topic.target_chars} знаков без пробелов`,
  `Заметки редактора: ${topic.notes || '—'}`,
].join('\n');

return [{
  json: {
    ctx: { topic, job_id, allowedLinks, placeholders, attempt: 1, remarks: [] },
    body: {
      model: cfg.LLM_MODEL,
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    },
  },
}];
""", [1540, 300])
http('DeepSeek: план', [1760, 300], 'POST', f"={{{{ {CFG}.LLM_BASE_URL + '/chat/completions' }}}}", LLM_AUTH,
     body='={{ JSON.stringify($json.body) }}', timeout=120000)

code('Промпт: текст статьи', r"""
const cfg = $('Настройки').first().json;
// Первый проход — сюда пришёл ответ DeepSeek с планом; повтор — контекст с замечаниями QC.
let ctx;
if ($json.choices) {
  ctx = { ...$('Промпт: план статьи').first().json.ctx };
  ctx.plan = JSON.parse($json.choices[0].message.content);
  ctx.tokens = ($json.usage && $json.usage.total_tokens) || 0;
} else {
  ctx = $json.ctx;
}
const t = ctx.topic;
const system = [
  'Ты — технолог компании «Натяжные потолки» (natyazhnyye-potolki.ru, Москва): собственная профессиональная бригада монтирует натяжные потолки на плёнке MSD.',
  'Пиши статью на русском для блога компании. Аудитория — владельцы квартир в Москве.',
  'Требования:',
  '- Ответ на главный вопрос — в первых двух предложениях.',
  '- Структура: 4–10 разделов H2, при необходимости H3; минимум 1 таблица и 1 список. H1 в html не пиши.',
  '- Основной текст статьи: от 1 100 слов (5 минут при 220 словах в минуту). Не включай в подсчёт FAQ, подписи и плейсхолдеры.',
  '- Дай сценарий из реального ремонта с исходными условиями, выбором и проверкой результата. Покажи, как читателю применить советы к своей комнате. Убирай повторы, общие вступления и неподтверждённые обещания.',
  `- Основной ключ «${t.main_keyword}» — в H1, первом абзаце и одном H2; дополнительные ключи — по одному разу, в естественной форме.`,
  `- Никаких конкретных цен числом: вместо них используй плейсхолдеры из списка ${ctx.placeholders.join(', ') || '{{price:matte}}'}.`,
  `- Ссылки только из списка ${ctx.allowedLinks.join(', ')}, 2–5 штук, с естественными анкорами, href — относительный путь.`,
  '- Не выдумывай гарантийные сроки, бренды, нормативы и статистику. Если факт неизвестен, пиши общо.',
  '- Тон — экспертный и дружелюбный; допускается максимум одна лёгкая шутка.',
  '- Верни строго JSON по схеме: {"h1","meta_title","meta_description","lead","html","faq":[{"q","a"}],"tags":[],"image_hints":[]}.',
  '- В image_hints дай минимум 5 разных заданий редактору на изображения: объект, ракурс или детали схемы и раздел статьи. Не вставляй непроверенные img и ссылки на картинки в HTML.',
  '- meta_title не длиннее 70 символов, meta_description не длиннее 160 символов.',
].join('\n');
const user = [
  `Тема: ${t.title}`,
  `Интент и заметки редактора: ${t.intent || ''}; ${t.notes || ''}`,
  `Целевой объём: ${t.target_chars} знаков без пробелов (±20%)`,
  `План: ${JSON.stringify(ctx.plan)}`,
  ctx.remarks.length ? `Исправь замечания предыдущей попытки:\n- ${ctx.remarks.join('\n- ')}` : '',
].filter(Boolean).join('\n\n');

return [{
  json: {
    ctx,
    body: {
      model: cfg.LLM_MODEL,
      temperature: 0.7,
      max_tokens: 8000,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    },
  },
}];
""", [1980, 300])
http('DeepSeek: текст', [2200, 300], 'POST', f"={{{{ {CFG}.LLM_BASE_URL + '/chat/completions' }}}}", LLM_AUTH,
     body='={{ JSON.stringify($json.body) }}', timeout=180000)

code('QC-1: автопроверки', r"""
// Автопроверки из 2.5.3 (шаг 5). Результат: ok + список замечаний для перегенерации.
const ctx = { ...$('Промпт: текст статьи').first().json.ctx };
const t = ctx.topic;
const remarks = [];
const usage = $json.usage || {};
ctx.tokens = (ctx.tokens || 0) + (usage.total_tokens || 0);
ctx.tokens_in = (ctx.tokens_in || 0) + (usage.prompt_tokens || 0);
ctx.tokens_out = (ctx.tokens_out || 0) + (usage.completion_tokens || 0);

// учёт месячного бюджета токенов
const store = $getWorkflowStaticData('global');
const month = new Date().toISOString().slice(0, 7);
store.tokens = store.tokens || {};
store.tokens[month] = (store.tokens[month] || 0) + (usage.total_tokens || 0);

let a = null;
try {
  a = JSON.parse($json.choices[0].message.content);
} catch (e) {
  remarks.push('Ответ не является валидным JSON по заданной схеме');
}

if (a) {
  const html = String(a.html || '');
  const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(figure|figcaption|script|style|template|h[1-6])\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>|\{\{[^}]+\}\}|&(?:#\w+|\w+);/g, ' ');
  const words = (body.match(/\p{L}[\p{L}\p{M}]*(?:[-‑]\p{L}[\p{L}\p{M}]*)*/gu) || []).length;
  if (words < 1100) remarks.push(`Основной текст: ${words} слов, нужно минимум 1 100`);
  const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => m[1].replace(/<[^>]*>/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 40);
  if (new Set(paragraphs).size < paragraphs.length) remarks.push('Повторяются абзацы');
  const imageHints = Array.isArray(a.image_hints) ? a.image_hints : [];
  const distinctHints = new Set(imageHints.filter((hint) => typeof hint === 'string')
    .map((hint) => hint.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter(Boolean));
  if (distinctHints.size < 5) remarks.push('Нужно минимум 5 разных заданий на изображения');
  const chars = plain.replace(/\s/g, '').length;
  const target = Number(t.target_chars) || 7000;
  if (chars < target * 0.8 || chars > target * 1.2) {
    remarks.push(`Объём ${chars} знаков без пробелов, нужно ${Math.round(target * 0.8)}–${Math.round(target * 1.2)}`);
  }
  if (!a.h1) remarks.push('Пустое поле h1');
  if (/<h1[\s>]/i.test(html)) remarks.push('В html не должно быть тега H1 — он берётся из поля h1');
  const h2 = (html.match(/<h2[\s>]/gi) || []).length;
  if (h2 < 4 || h2 > 10) remarks.push(`Разделов H2: ${h2}, нужно от 4 до 10`);
  if (!/<table[\s>]/i.test(html)) remarks.push('Нужна минимум одна таблица');
  if (!/<(ul|ol)[\s>]/i.test(html)) remarks.push('Нужен минимум один список');

  // Основной ключ: сравниваем по основам слов (без окончаний), чтобы допускать словоформы.
  const stems = String(t.main_keyword).toLowerCase().replace(/ё/g, 'е').split(/\s+/)
    .filter((w) => w.length > 3).map((w) => w.slice(0, Math.max(4, w.length - 2)));
  const hasKey = (s) => stems.every((w) => String(s || '').toLowerCase().replace(/ё/g, 'е').includes(w));
  const firstP = (html.match(/<p[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || '';
  if (!hasKey(a.h1)) remarks.push('Основной ключ не найден в h1');
  if (!hasKey(a.meta_title)) remarks.push('Основной ключ не найден в meta_title');
  if (!hasKey(`${a.lead || ''} ${firstP}`)) remarks.push('Основной ключ не найден в первом абзаце');
  if (![...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].some((m) => hasKey(m[1]))) {
    remarks.push('Основной ключ не найден в H2');
  }

  if (!a.meta_title || a.meta_title.length > 70) remarks.push('meta_title пустой или длиннее 70 символов');
  if (!a.meta_description || a.meta_description.length > 160) remarks.push('meta_description пустой или длиннее 160 символов');
  if (!Array.isArray(a.faq) || a.faq.length < 3) remarks.push('В FAQ нужно минимум 3 вопроса');

  // Цены числом запрещены — только плейсхолдеры {{price:...}}
  const noPlaceholders = `${plain} ${a.lead || ''}`.replace(/\{\{[^}]+\}\}/g, '');
  if (/\d[\d\s.,]*\s?(₽|руб)/i.test(noPlaceholders)) remarks.push('Найдены цены числом — замени их плейсхолдерами');

  const stop = ['как ии', 'как языковая модель', 'в заключение хочется отметить', 'данная статья', 'в современном мире'];
  for (const s of stop) if (plain.toLowerCase().includes(s)) remarks.push(`Стоп-фраза: «${s}»`);

  const hrefs = [...html.matchAll(/href\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
  for (const h of hrefs) {
    if (!h.startsWith('/')) remarks.push(`Внешняя ссылка запрещена: ${h}`);
    else if (!ctx.allowedLinks.includes(h)) remarks.push(`Ссылки нет в whitelist: ${h}`);
  }
  if (hrefs.length < 2 || hrefs.length > 5) remarks.push(`Внутренних ссылок ${hrefs.length}, нужно 2–5`);
  ctx.plain_text = plain;
}

ctx.article = a;
ctx.remarks = remarks;
return [{ json: { ok: remarks.length === 0, remarks, ctx } }];
""", [2420, 300])
if_true('QC-1 пройден?', '={{ $json.ok }}', [2640, 300])

# ---------- 3. Уникальность (Text.ru) ----------
node('Text.ru: отправить текст', 'n8n-nodes-base.httpRequest', 4.2, {
    'method': 'POST', 'url': 'https://api.text.ru/post',
    'authentication': 'genericCredentialType', 'genericAuthType': 'httpCustomAuth',
    'sendBody': True, 'contentType': 'form-urlencoded',
    'bodyParameters': {'parameters': [{'name': 'text', 'value': '={{ $json.ctx.plain_text }}'}]},
    'options': {'timeout': 30000}}, [2860, 200], TEXTRU_AUTH, retryOnFail=True, maxTries=3, waitBetweenTries=5000)
node('Ждать проверку 120 с', 'n8n-nodes-base.wait', 1.1, {'amount': 120, 'unit': 'seconds'}, [3080, 200],
     webhookId=nid('wait-webhook'))
node('Text.ru: результат', 'n8n-nodes-base.httpRequest', 4.2, {
    'method': 'POST', 'url': 'https://api.text.ru/post',
    'authentication': 'genericCredentialType', 'genericAuthType': 'httpCustomAuth',
    'sendBody': True, 'contentType': 'form-urlencoded',
    'bodyParameters': {'parameters': [{'name': 'uid', 'value': "={{ $('Text.ru: отправить текст').first().json.text_uid }}"}]},
    'options': {'timeout': 30000}}, [3300, 200], TEXTRU_AUTH, retryOnFail=True, maxTries=3, waitBetweenTries=30000)
code('QC-2: уникальность', r"""
const cfg = $('Настройки').first().json;
const ctx = { ...$('QC-1: автопроверки').first().json.ctx };
// Text.ru возвращает text_unique (строка с процентом) или error_code (181 — проверка ещё не завершена).
const unique = $json.text_unique !== undefined ? Number($json.text_unique) : null;
ctx.uniqueness = unique;
if (unique === null) {
  // Проверка не успела завершиться: статья идёт к редактору с пометкой, QC-3 проверит вручную.
  ctx.uniqueness_note = `Text.ru: ${$json.error_desc || 'нет результата'} — проверить уникальность вручную`;
  return [{ json: { ok: true, remarks: [], ctx } }];
}
const ok = unique >= cfg.MIN_UNIQUENESS;
ctx.remarks = ok ? [] : [`Уникальность ${unique}% ниже ${cfg.MIN_UNIQUENESS}% — перепиши своими словами, добавь практические примеры`];
return [{ json: { ok, remarks: ctx.remarks, ctx } }];
""", [3520, 200])
if_true('Уникальность ≥ порога?', '={{ $json.ok }}', [3740, 200])

# ---------- 4. Загрузка черновика на сайт ----------
code('Собрать черновик для сайта', r"""
const cfg = $('Настройки').first().json;
const ctx = $json.ctx;
const a = ctx.article;
const t = ctx.topic;
// Транслитерация по таблице 2.2.4
const map = { а:'a', б:'b', в:'v', г:'g', д:'d', е:'e', ё:'e', ж:'zh', з:'z', и:'i', й:'y', к:'k', л:'l', м:'m',
  н:'n', о:'o', п:'p', р:'r', с:'s', т:'t', у:'u', ф:'f', х:'h', ц:'c', ч:'ch', ш:'sh', щ:'shch', ъ:'',
  ы:'y', ь:'', э:'e', ю:'yu', я:'ya' };
const slug = String(t.main_keyword || a.h1).toLowerCase().split('').map((c) => (c in map ? map[c] : c)).join('')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

// Дата публикации: будний день недели publish_week (ISO, напр. 2027-W29) по publish_slot, в PUBLISH_HOUR_MSK.
function isoWeekMonday(w) {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(w || ''));
  if (!m) return null;
  const jan4 = new Date(Date.UTC(+m[1], 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (+m[2] - 1) * 7);
  return monday;
}
const monday = isoWeekMonday(t.publish_week);
if (monday) monday.setUTCDate(monday.getUTCDate() + [0, 2, 4, 1, 3][(Number(t.publish_slot) || 0) % 5]);
const hh = String(cfg.PUBLISH_HOUR_MSK).padStart(2, '0');
const publish_at = monday ? `${monday.toISOString().slice(0, 10)}T${hh}:00:00+03:00` : null;

const body = {
  job_id: ctx.job_id,
  status: 'review',
  category_slug: t.category,
  slug,
  h1: a.h1,
  meta_title: a.meta_title,
  meta_description: a.meta_description,
  lead: a.lead,
  html: a.html,
  faq: a.faq,
  main_keyword: t.main_keyword,
  tags: a.tags || [],
  image_hints: a.image_hints || [],
  related_urls: [...new Set([t.target_url, ...String(t.extra_links || '').split(';').map((s) => s.trim())].filter(Boolean))],
  ai: {
    model: cfg.LLM_MODEL,
    prompt_version: cfg.PROMPT_VERSION,
    tokens_in: ctx.tokens_in || 0,
    tokens_out: ctx.tokens_out || 0,
    uniqueness: ctx.uniqueness,
  },
  publish_at,
};
return [{ json: { body, ctx } }];
""", [3960, 100])
http('Сайт: POST /article (черновик)', [4180, 100], 'POST', f"={{{{ {CFG}.SITE_URL + {CFG}.API_BASE + '/article' }}}}",
     SITE_AUTH, body='={{ JSON.stringify($json.body) }}')
sheet_update('Таблица тем: status = review', [4400, 100], {
    'id': "={{ $('Собрать черновик для сайта').first().json.ctx.topic.id }}",
    'status': 'review',
    'article_id': '={{ $json.article_id }}',
    'admin_url': '={{ $json.admin_url }}',
    'uniqueness': "={{ $('Собрать черновик для сайта').first().json.ctx.uniqueness }}",
})
node('Telegram: черновик готов', 'n8n-nodes-base.telegram', 1.2, {
    'chatId': f"={{{{ {CFG}.EDITOR_CHAT_ID }}}}",
    'text': ("=📝 Новый черновик статьи на модерацию\n"
             "<b>{{ $('Собрать черновик для сайта').first().json.body.h1 }}</b>\n"
             "Ключ: {{ $('Собрать черновик для сайта').first().json.body.main_keyword }}\n"
             "Уникальность: {{ $('Собрать черновик для сайта').first().json.ctx.uniqueness ?? 'не проверена' }}%\n"
             "{{ $('Собрать черновик для сайта').first().json.ctx.uniqueness_note || '' }}\n"
             "Открыть в админке: {{ $('Сайт: POST /article (черновик)').first().json.admin_url }}"),
    'additionalFields': {'parse_mode': 'HTML', 'appendAttribution': False}}, [4620, 100], TG_AUTH)

# ---------- 5. Повторы и ошибки ----------
code('Попытки остались?', r"""
const cfg = $('Настройки').first().json;
const ctx = { ...$json.ctx, remarks: $json.remarks };
return [{ json: { retry: ctx.attempt < cfg.MAX_ATTEMPTS, ctx } }];
""", [2860, 520])
if_true('Повторить генерацию?', '={{ $json.retry }}', [3080, 520])
code('Добавить замечания к промпту', r"""
// Следующая попытка: замечания QC уходят в промпт «Промпт: текст статьи».
const ctx = { ...$json.ctx, attempt: $json.ctx.attempt + 1 };
return [{ json: { ctx } }];
""", [3300, 620])
sheet_update('Таблица тем: status = error', [3300, 420], {
    'id': '={{ $json.ctx.topic.id }}', 'status': 'error',
    'last_error': "={{ 'QC: ' + $json.ctx.remarks.join('; ') }}"})
node('Telegram: ошибка генерации', 'n8n-nodes-base.telegram', 1.2, {
    'chatId': f"={{{{ {CFG}.EDITOR_CHAT_ID }}}}",
    'text': ("=⚠️ Тема {{ $('Повторить генерацию?').first().json.ctx.topic.id }} не прошла проверки после "
             "{{ $('Повторить генерацию?').first().json.ctx.attempt }} попыток.\n"
             "Замечания: {{ $('Повторить генерацию?').first().json.ctx.remarks.join('; ') }}"),
    'additionalFields': {'appendAttribution': False}}, [3520, 420], TG_AUTH)

# ---------- 6. Ежедневная синхронизация статусов (шаги 10–11 из 2.5.3) ----------
node('Ежедневно 07:00: синхронизация статусов', 'n8n-nodes-base.scheduleTrigger', 1.2,
     {'rule': {'interval': [{'field': 'cronExpression', 'expression': '0 7 * * *'}]}}, [0, 900])
node('Настройки синхронизации', 'n8n-nodes-base.set', 3.4, {'assignments': {'assignments': [
    {'id': nid('sync:' + k), 'name': k, 'value': v, 'type': 'string'} for k, v in [
        ('SITE_URL', 'https://natyazhnyye-potolki.ru'),
        ('API_BASE', '/index.php?route=api/np/autoblog'),
        ('TOPICS_SHEET_ID', 'REPLACE_WITH_GOOGLE_SHEET_ID'),
        ('TOPICS_SHEET_TAB', 'topics'),
    ]]}, 'options': {}}, [220, 900])
s_sheet, s_tab = sheet_ref(SYNC_CFG)
node('Таблица тем: прочитать (синхронизация)', 'n8n-nodes-base.googleSheets', 4.5, {
    'operation': 'read', 'documentId': s_sheet, 'sheetName': s_tab, 'options': {}},
    [440, 900], SHEETS_AUTH, alwaysOutputData=True)
code('Темы на модерации', r"""
// Статьи, которые ждут модерации или публикации на сайте.
return $input.all().map((i) => i.json)
  .filter((r) => r && r.id && r.status === 'review' && r.article_id)
  .map((r) => ({ json: { id: r.id, article_id: r.article_id } }));
""", [660, 900])
http('Сайт: GET /article/{id}', [880, 900], 'GET',
     f"={{{{ {SYNC_CFG}.SITE_URL + {SYNC_CFG}.API_BASE + '/article&article_id=' + $json.article_id }}}}", SITE_AUTH)
code('Сопоставить статусы', r"""
// Ответ сайта: { article_id, status: draft|review|published|rejected, url, published_at, reject_reason }.
// Возвращаем только строки, статус которых изменился.
const topics = $('Темы на модерации').all();
const out = [];
$input.all().forEach((item, i) => {
  const a = item.json;
  const id = topics[i].json.id;
  if (a.status === 'published') {
    out.push({ json: { id, status: 'published', published_url: a.url, published_at: a.published_at, last_error: '' } });
  } else if (a.status === 'rejected') {
    out.push({ json: { id, status: 'rejected', last_error: `Отклонено редактором: ${a.reject_reason || 'без комментария'}` } });
  }
});
return out;
""", [1100, 900])
sheet_update('Таблица тем: итоговый статус', [1320, 900], {
    'id': '={{ $json.id }}', 'status': '={{ $json.status }}',
    'published_url': '={{ $json.published_url }}', 'published_at': '={{ $json.published_at }}',
    'last_error': '={{ $json.last_error }}'}, cfg=SYNC_CFG)

# ---------- связи ----------
chain = ['Расписание: пн–пт 06:00', 'Настройки', 'Таблица тем: прочитать', 'Выбрать тему и проверить бюджет',
         'Таблица тем: status = generating', 'Сайт: GET /links', 'Сайт: GET /prices', 'Промпт: план статьи',
         'DeepSeek: план', 'Промпт: текст статьи', 'DeepSeek: текст', 'QC-1: автопроверки', 'QC-1 пройден?']
for a, b in zip(chain, chain[1:]):
    link(a, b)
link('QC-1 пройден?', 'Text.ru: отправить текст', 0)
link('QC-1 пройден?', 'Попытки остались?', 1)
for a, b in zip(['Text.ru: отправить текст', 'Ждать проверку 120 с', 'Text.ru: результат', 'QC-2: уникальность'],
                ['Ждать проверку 120 с', 'Text.ru: результат', 'QC-2: уникальность', 'Уникальность ≥ порога?']):
    link(a, b)
link('Уникальность ≥ порога?', 'Собрать черновик для сайта', 0)
link('Уникальность ≥ порога?', 'Попытки остались?', 1)
for a, b in zip(['Собрать черновик для сайта', 'Сайт: POST /article (черновик)', 'Таблица тем: status = review'],
                ['Сайт: POST /article (черновик)', 'Таблица тем: status = review', 'Telegram: черновик готов']):
    link(a, b)
link('Попытки остались?', 'Повторить генерацию?')
link('Повторить генерацию?', 'Добавить замечания к промпту', 0)
link('Повторить генерацию?', 'Таблица тем: status = error', 1)
link('Добавить замечания к промпту', 'Промпт: текст статьи')
link('Таблица тем: status = error', 'Telegram: ошибка генерации')
sync = ['Ежедневно 07:00: синхронизация статусов', 'Настройки синхронизации', 'Таблица тем: прочитать (синхронизация)',
        'Темы на модерации', 'Сайт: GET /article/{id}', 'Сопоставить статусы', 'Таблица тем: итоговый статус']
for a, b in zip(sync, sync[1:]):
    link(a, b)

workflow = {
    'name': 'Натяжные потолки — автоблог (таблица тем → DeepSeek → черновик на сайте)',
    'nodes': nodes,
    'connections': connections,
    'pinData': {},
    'active': False,
    'settings': {'executionOrder': 'v1', 'saveManualExecutions': True, 'timezone': 'Europe/Moscow'},
    'meta': {'templateCredsSetupCompleted': False},
    'tags': [],
}
out = pathlib.Path(__file__).resolve().parent.parent / 'docs' / 'appendix' / 'n8n-autoblog-workflow.json'
out.write_text(json.dumps(workflow, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'{out}: {len(nodes)} nodes')
