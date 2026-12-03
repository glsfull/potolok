// Генерируемые куски страниц дизайн-системы этапа 3 (F3, задача #19) из site/design/tokens.json:
// таблицы цветов, контрастов и шрифтовой шкалы в brendbuk.html и ui-kit.html.
// Куски стоят между метками <!-- gen:имя --> … <!-- /gen:имя -->, остальной текст страниц пишется руками.
//   node site/design/build-sistema.mjs          # перегенерировать
//   node site/design/build-sistema.mjs --check  # проверить, что страницы не отстали от tokens.json (npm test)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const TOKENS = JSON.parse(readFileSync(join(HERE, 'tokens.json'), 'utf8'));

// WCAG 2.x: относительная яркость и коэффициент контраста
export function luminance(hex) {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
export const ratio = (fg, bg) => contrast(TOKENS.colors[fg].value, TOKENS.colors[bg].value);
const fmt = (x) => x.toFixed(2).replace('.', ',');

const GROUPS = [
  ['Графит — фон и глубина', ['graphite-950', 'graphite-900', 'graphite-800', 'graphite-700']],
  ['Бумага — светлые фоны', ['paper', 'paper-2', 'white', 'border']],
  ['Текст', ['ink', 'muted', 'muted-dark', 'field-border', 'link']],
  ['Свет — янтарь и LED', ['cta', 'cta-hover', 'led', 'led-soft']],
  ['Состояния и мессенджеры', ['ok', 'ok-dark', 'err', 'err-dark', 'wa', 'tg']]
];

export function colorsHtml() {
  const all = GROUPS.flatMap(([, names]) => names);
  const missing = Object.keys(TOKENS.colors).filter((k) => !all.includes(k));
  if (missing.length) throw new Error(`Цвета без группы: ${missing.join(', ')}`);
  return GROUPS.map(([title, names]) => `<h3>${title}</h3>
<ul class="ds-swatches">
${names.map((n) => {
    const { value, role } = TOKENS.colors[n];
    const onDark = luminance(value) < 0.18;
    return `  <li><span class="ds-chip${onDark ? ' is-dark' : ''}" style="background:${value}">Аа</span><b>${n}</b><code>${value}</code><span class="small muted">${role}</span><code class="small">var(--${n})</code></li>`;
  }).join('\n')}
</ul>`).join('\n');
}

export function contrastHtml() {
  const rows = TOKENS.contrast.map(({ fg, bg, min, use }) => {
    const r = ratio(fg, bg);
    const ok = r >= min;
    const aaa = min === 4.5 && r >= 7 ? ' · AAA' : '';
    return `    <tr><td><span class="ds-pair" style="color:${TOKENS.colors[fg].value};background:${TOKENS.colors[bg].value}">Аа 17</span></td><td><code>${fg}</code> на <code>${bg}</code></td><td>${use}</td><td class="num" data-ratio="${r.toFixed(2)}"><b>${fmt(r)}</b> : 1</td><td>${min === 3 ? '≥ 3 (не текст)' : '≥ 4,5'}</td><td>${ok ? `✅ AA${aaa}` : '❌'}</td></tr>`;
  });
  return `<div class="table-wrap"><table class="ds-table">
  <thead><tr><th>Образец</th><th>Пара</th><th>Где</th><th>Контраст</th><th>Норма</th><th>Итог</th></tr></thead>
  <tbody>
${rows.join('\n')}
  </tbody>
</table></div>`;
}

export function typeHtml() {
  const rows = TOKENS.type.map((t) => `    <tr><td><span class="ds-type" style="font-size:${Math.min(t.size1440, 48)}px;font-weight:${t.weight};line-height:${t.lineHeight};letter-spacing:${t.tracking}">${t.name === 'price' ? '12 480 ₽' : t.name === 'eyebrow' ? 'ЭТАП 2 ИЗ 5' : 'Свет на графите'}</span></td><td><code>${t.name}</code></td><td>${t.size360} / ${t.size1440} px</td><td>${t.weight}</td><td>${String(t.lineHeight).replace('.', ',')}</td><td>${t.tracking}</td><td>${t.use}</td></tr>`);
  return `<div class="table-wrap"><table class="ds-table">
  <thead><tr><th>Образец (1440)</th><th>Стиль</th><th>360 / 1440</th><th>Начертание</th><th>Интерлиньяж</th><th>Трекинг</th><th>Где</th></tr></thead>
  <tbody>
${rows.join('\n')}
  </tbody>
</table></div>`;
}

export const GEN = { colors: colorsHtml, contrast: contrastHtml, type: typeHtml };
export const PAGES_WITH_GEN = ['brendbuk.html', 'ui-kit.html'];

export function fill(html) {
  return html.replace(/(<!-- gen:([a-z]+) -->)[\s\S]*?(<!-- \/gen:\2 -->)/g, (m, open, name, close) => {
    if (!GEN[name]) throw new Error(`Нет генератора gen:${name}`);
    return `${open}\n${GEN[name]()}\n${close}`;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = [];
  for (const f of PAGES_WITH_GEN) {
    const p = join(HERE, f);
    const src = readFileSync(p, 'utf8');
    const out = fill(src);
    if (out !== src) { if (check) stale.push(f); else writeFileSync(p, out); }
  }
  if (check && stale.length) { console.error(`Отстали от tokens.json: ${stale.join(', ')}. Запустите: node site/design/build-sistema.mjs`); process.exit(1); }
  console.log(check ? 'Страницы дизайн-системы совпадают с tokens.json' : 'Готово');
}
