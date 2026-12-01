// Карта форм и целей Метрики (этап 2): docs/stage-2/formy-i-celi.json → docs/stage-2/karta-form-i-celey.md.
// Запуск: node experiments/render_forms_map.mjs        — перезаписать md;
//         node experiments/render_forms_map.mjs --check — код 1, если md устарел (так же проверяет scripts/check-docs.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const JSON_PATH = 'docs/stage-2/formy-i-celi.json';
export const MD_PATH = 'docs/stage-2/karta-form-i-celey.md';

const HIDDEN_NOTE = {
  page_url: 'адрес страницы, с которой отправлена форма',
  referrer: 'источник перехода (`document.referrer`)',
  utm_source: 'UTM-метки визита',
  utm_medium: 'то же',
  utm_campaign: 'то же',
  utm_content: 'то же',
  utm_term: 'то же',
  yclid: 'идентификатор клика Яндекс Директа (для офлайн-конверсий)',
  ym_client_id: 'ClientID Метрики — только после согласия на аналитику',
  form_id: 'код формы (столбец «Код» ниже)',
  csrf_token: 'подписанный токен формы (HMAC и время выдачи)',
  ts_start: 'время открытия формы: заполнение быстрее 3 с — спам-флаг (ТЗ 2.6.2)',
  website: 'поле-ловушка для ботов, скрыто от людей, должно быть пустым',
};

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const code = (s) => '`' + s + '`';
const mark = (yes) => (yes ? '●' : '');

export function renderFormsMap(data) {
  const formIds = data.forms.map((f) => f.id);
  const goalIds = data.goals.map((g) => g.id);
  const goalForms = new Map(goalIds.map((g) => [g, data.forms.filter((f) => f.goals.includes(g)).map((f) => f.id)]));
  const goalPages = new Map(goalIds.map((g) => [g, data.pages.filter((p) => p.goals.includes(g) || p.forms.some((f) => goalForms.get(g).includes(f))).map((p) => p.id)]));
  const out = [];
  out.push('# Карта форм и событий Яндекс Метрики');
  out.push('');
  out.push('<!-- Файл генерируется: node experiments/render_forms_map.mjs (источник — formy-i-celi.json). Руками не править. -->');
  out.push('');
  out.push('Документ этапа 2 (ТЗ 2.7.1, «карта форм и событий Метрики»). Он фиксирует:');
  out.push('');
  out.push('- какие формы есть на сайте и какие поля в них заполняет пользователь;');
  out.push('- какие поля добавляются скрыто;');
  out.push('- какая цель Метрики срабатывает на каждое действие;');
  out.push('- на каких шаблонах стоят формы и цели.');
  out.push('');
  out.push(`Источник правды — [formy-i-celi.json](formy-i-celi.json), версия ${data.version}. Серые прототипы [site/prototypes/](../../site/prototypes/) размечены по нему:`);
  out.push('');
  out.push('- `<form data-form="…" data-goal="…">` — форма и её цель;');
  out.push('- `data-goal` на кнопках и ссылках — цель клика.');
  out.push('');
  out.push('Тест `site/prototypes/tests/prototypes.test.mjs` сверяет разметку прототипов с JSON.');
  out.push('');
  out.push('## Как отправляются заявки и цели');
  out.push('');
  out.push('1. Форма отправляется через `fetch` на `POST /index.php?route=api/np/lead`. Контракт — в [api.openapi.json](api.openapi.json). Без JS работает обычный POST с редиректом 303 на `/spasibo/`.');
  out.push('2. Цель `lead_*` отправляется только после ответа сервера 200, не по клику на кнопку. Поэтому число целей в Метрике совпадает с числом заявок в CRM. Ответы 422 (ошибка полей), 429 (лимит) и 5xx цель не отправляют.');
  out.push('3. Цели отправляются вызовом `ym(COUNTER_ID, \'reachGoal\', id, params)`, только если пользователь согласился на аналитические куки (`np_cookie`, ТЗ 2.6.1). До согласия счётчик не загружается, и цели не копятся.');
  out.push('4. Цели одного визита, которые ставятся один раз (`calc_start`, `ceiling3d_engaged`, `ceiling3d_fallback`), повторно не отправляются.');
  out.push('5. Заявка сохраняется в `oc_np_lead` с кодом формы, UTM, `yclid` и ClientID. Затем она попадает в очередь доставки: сделка в CRM, Telegram и e-mail (ТЗ 2.6.2, 2.6.10).');
  out.push('');
  out.push('## Скрытые поля всех форм');
  out.push('');
  out.push('| Поле | Что это |');
  out.push('|---|---|');
  for (const h of data.hidden_fields) out.push(`| ${code(h)} | ${cell(HIDDEN_NOTE[h] || '')} |`);
  out.push('');
  out.push('## Формы');
  out.push('');
  out.push('Обязательные поля отмечены `*`. Во всех формах есть обязательная галочка согласия на обработку ПДн (`consent`) со ссылкой на политику, и по умолчанию она не отмечена (152-ФЗ).');
  out.push('');
  out.push('| Код | Форма | Тип заявки | Поля | Доп. скрытые поля | Цель | Где стоит | Источник |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const f of data.forms) {
    const fields = f.fields.map((x) => code(x.name) + (x.required ? '*' : '')).join(', ');
    out.push(`| ${code(f.id)} | ${cell(f.title)} | ${code(f.lead_type)} | ${fields} | ${(f.hidden || []).map(code).join(', ') || '—'} | ${f.goals.map(code).join(', ')} | ${cell(f.placements)} | ${cell(f.source)} |`);
  }
  out.push('');
  out.push('## Цели Метрики');
  out.push('');
  out.push(`Всего целей: ${data.goals.length}. Все они — JavaScript-события (тип цели «JavaScript-событие» в Метрике, идентификатор — код цели).`);
  out.push('');
  out.push('| Код цели | Когда срабатывает | Формы | Шаблоны | Источник |');
  out.push('|---|---|---|---|---|');
  for (const g of data.goals) {
    const forms = goalForms.get(g.id).map(code).join(', ') || '—';
    const pages = goalPages.get(g.id);
    const title = new Map(data.pages.map((p) => [p.id, p.title]));
    const where = pages.length === data.pages.length ? 'все'
      : pages.length ? pages.map((id) => title.get(id)).join(', ') : '— (вне 11 шаблонов)';
    out.push(`| ${code(g.id)} | ${cell(g.trigger)} | ${forms} | ${where} | ${cell(g.source)} |`);
  }
  out.push('');
  out.push('## Шаблоны × формы');
  out.push('');
  out.push(`| Шаблон | Прототип | Пример URL | ${formIds.map(code).join(' | ')} |`);
  out.push(`|---|---|---|${formIds.map(() => '---').join('|')}|`);
  for (const p of data.pages) {
    out.push(`| ${cell(p.title)} | [${p.file}](../../site/prototypes/${p.file}) | ${code(p.url)} | ${formIds.map((f) => mark(p.forms.includes(f))).join(' | ')} |`);
  }
  out.push('');
  out.push('## Шаблоны × цели без форм');
  out.push('');
  const free = goalIds.filter((g) => !goalForms.get(g).length);
  out.push(`| Шаблон | ${free.map(code).join(' | ')} |`);
  out.push(`|---|${free.map(() => '---').join('|')}|`);
  for (const p of data.pages) out.push(`| ${cell(p.title)} | ${free.map((g) => mark(p.goals.includes(g))).join(' | ')} |`);
  out.push('');
  out.push('## Что настроить в Метрике (этап 7)');
  out.push('');
  out.push('1. Создать цели «JavaScript-событие» с идентификаторами из таблицы «Цели Метрики».');
  out.push('2. Собрать составную цель «Заявка» из всех `lead_*` и `metro_zamer`. Это основная конверсия для отчётов и Директа.');
  out.push('3. Включить передачу ClientID в заявку (`ym_client_id`). Это нужно для офлайн-конверсий из CRM: стадии «Договор» и «Оплачено» (ТЗ 2.6.10).');
  out.push('4. Проверить все цели тестовыми заявками на staging (ТЗ 2.11.2, S12). На staging счётчик работает с отдельным ID, чтобы не портить статистику.');
  out.push('');
  return out.join('\n');
}

export function loadAndRender(root = ROOT) {
  return renderFormsMap(JSON.parse(readFileSync(resolve(root, JSON_PATH), 'utf8')));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const md = loadAndRender();
  const target = resolve(ROOT, MD_PATH);
  if (process.argv.includes('--check')) {
    let current = '';
    try { current = readFileSync(target, 'utf8'); } catch { /* нет файла */ }
    if (current !== md) { console.error(`${MD_PATH} устарел: node experiments/render_forms_map.mjs`); process.exit(1); }
    console.log(`${MD_PATH}: актуален`);
  } else {
    writeFileSync(target, md);
    console.log(`записан ${MD_PATH}`);
  }
}
