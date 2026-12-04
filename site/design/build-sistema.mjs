// Генерируемые куски страниц дизайн-системы этапа 3 (F3, задача #19) из site/design/tokens.json:
// общая шапка-навигация всех страниц, таблицы цветов, контрастов и шрифтовой шкалы, набор иконок
// (он же пишется спрайтом assets/ikonki.svg для темы), список видео-превью motion из video/video.json.
// Куски стоят между метками <!-- gen:имя --> … <!-- /gen:имя -->, остальной текст страниц пишется руками.
//   node site/design/build-sistema.mjs          # перегенерировать
//   node site/design/build-sistema.mjs --check  # проверить, что страницы не отстали от tokens.json (npm test)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
    return `    <tr><td><span class="ds-pair" data-contrast-min="${min}" style="color:${TOKENS.colors[fg].value};background:${TOKENS.colors[bg].value}">Аа 17</span></td><td><code>${fg}</code> на <code>${bg}</code></td><td>${use}</td><td class="num" data-ratio="${r.toFixed(2)}"><b>${fmt(r)}</b> : 1</td><td>${min === 3 ? '≥ 3 (не текст)' : '≥ 4,5'}</td><td>${ok ? `✅ AA${aaa}` : '❌'}</td></tr>`;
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

// Страницы дизайн-системы и пункты навигации (порядок = порядок в шапке)
export const NAV = [
  ['index.html', 'Этап 3'], ['brendbuk.html', 'Брендбук'], ['mudbord.html', 'Мудборд'], ['koncept.html', 'Концепт главной'],
  ['ui-kit.html', 'UI-кит'], ['maketi/index.html', 'Макеты'], ['sostoyaniya.html', 'Состояния'], ['motion.html', 'Motion'],
  ['3d-stil.html', '3D-стиль']
];
export const PAGES_WITH_GEN = NAV.map(([f]) => f).filter((f) => !f.includes('/'));

export function navHtml(file) {
  return `<header class="ds-top">
  <div class="container">
    <a class="ds-brand" href="index.html"><img src="logo/logo-mark.svg" width="32" height="32" alt=""><span>Дизайн-система<small>этап 3 · F3</small></span></a>
    <nav class="ds-nav" aria-label="Материалы этапа 3">
      ${NAV.map(([f, t]) => `<a href="${f}"${f === file ? ' aria-current="page"' : ''}>${t}</a>`).join('')}
    </nav>
  </div>
</header>`;
}

// Иконки: 24×24, обводка 1.75, currentColor, скруглённые концы — в тон знаку (линии со скруглением)
export const ICONS = {
  phone: ['Телефон', '<path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4Z"/>'],
  chat: ['Написать', '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h0A2.5 2.5 0 0 1 4 14.5Z"/><path d="M8.5 9.5h7M8.5 12.5h4"/>'],
  ruler: ['Замер', '<rect x="2.5" y="8" width="19" height="8" rx="1.5"/><path d="M6.5 8v3M10 8v4.5M13.5 8v3M17 8v4.5"/>'],
  calc: ['Калькулятор', '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7h7M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15v2.5M8.5 17.5h.01M12 17.5h.01"/>'],
  ceiling: ['Потолок', '<path d="M3 5h18"/><path d="M5.5 9h13" stroke-width="2.5"/><path d="M8 13h8" opacity=".5"/><path d="M4 19h16"/>'],
  light: ['Световая линия', '<path d="M3 9h18"/><path d="M6 13h12" stroke-width="2.5"/><path d="M8 17l-1 2M12 17v2.5M16 17l1 2"/>'],
  spot: ['Светильник', '<path d="M3 6h18"/><path d="M8 6v2a4 4 0 0 0 8 0V6"/><path d="M12 15v2M7 14l-1.5 1.5M17 14l1.5 1.5"/>'],
  drop: ['Слив воды', '<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5Z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/>'],
  shield: ['Гарантия', '<path d="M12 3 5 6v5.5c0 4.3 3 7.8 7 9.5 4-1.7 7-5.2 7-9.5V6Z"/><path d="m9 12 2 2 4-4"/>'],
  doc: ['Договор', '<path d="M7 3h7l4 4v12.5A1.5 1.5 0 0 1 16.5 21h-9A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3Z"/><path d="M14 3v4h4M9 12h6M9 15.5h4"/>'],
  clock: ['За 1 день', '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'],
  ruble: ['Цена', '<path d="M8 20V4h5a4 4 0 0 1 0 8H6M6 16h9"/>'],
  pin: ['Адрес', '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.5"/>'],
  metro: ['Метро', '<path d="M4 18 8 6l4 8 4-8 4 12"/><path d="M3 18h4M17 18h4"/>'],
  camera: ['Портфолио', '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z"/><circle cx="12" cy="13" r="3.5"/>'],
  cube: ['3D-примерка', '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>'],
  star: ['Отзывы', '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z"/>'],
  check: ['Готово', '<path d="m5 12.5 4.5 4.5L19 7.5"/>'],
  close: ['Закрыть', '<path d="M6 6l12 12M18 6 6 18"/>'],
  arrow: ['Далее', '<path d="M4 12h15M13.5 6.5 19 12l-5.5 5.5"/>'],
  menu: ['Меню', '<path d="M4 7h16M4 12h16M4 17h10"/>'],
  filter: ['Фильтры', '<path d="M4 6h16M7 12h10M10 18h4"/>']
};
const svgIcon = (name, attrs = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"${attrs}>${ICONS[name][1]}</svg>`;

export function iconsHtml() {
  const li = Object.entries(ICONS).map(([n, [t]]) => `  <li>${svgIcon(n, ' aria-hidden="true" focusable="false"')}<span>${t}<br><code>${n}</code></span></li>`).join('\n');
  return `<ul class="ds-icons">\n${li}\n</ul>\n<ul class="ds-icons on-dark">\n${li}\n</ul>`;
}
export function spriteSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n<!-- Иконки дизайн-системы этапа 3: <svg class="ico"><use href="ikonki.svg#i-phone"/></svg>. Собирает site/design/build-sistema.mjs -->\n${
    Object.entries(ICONS).map(([n, [t, body]]) => `<symbol id="i-${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><title>${t}</title>${body}</symbol>`).join('\n')}\n</svg>\n`;
}

// Видео-превью motion-спецификации: список из video/video.json (его пишет experiments/record_motion.mjs)
export function videosHtml() {
  const p = join(HERE, 'video/video.json');
  const list = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : [];
  return `<div class="ds-videos">
${list.map((v) => `  <figure id="v-${v.id}">
    <video class="mo-video" src="video/${v.id}.webm" poster="video/${v.id}.webp" width="${v.width}" height="${v.height}" controls muted loop playsinline preload="metadata"></video>
    <figcaption><b>${v.title}</b>${v.note}. Макет: <a href="maketi/${v.page}">${v.page}</a>, ${v.width}×${v.height}, ${v.kb} КБ.</figcaption>
  </figure>`).join('\n')}
</div>`;
}

// Стиль 3D-сцены: таблицы страницы 3d-stil.html из 3d-stil.json (его значения сверяет с прототипом design.test.mjs)
export const STYLE3D = JSON.parse(readFileSync(join(HERE, '3d-stil.json'), 'utf8'));
const num = (x) => String(x).replace('.', ',');
const chip = (hex, text = '') => `<span class="ds-chip ds-chip-sm${luminance(hex) < 0.18 ? ' is-dark' : ''}" style="background:${hex}">${text}</span>`;

export function finishesHtml() {
  const F = STYLE3D.film.finishes;
  return `<div class="ds-grid ds-grid-3">
${Object.entries(F).map(([id, f]) => `  <figure class="ds-tile" style="margin:0">
    <img src="../../examples/ceiling-3d/photos/${id}.webp" alt="${f.label} натяжной потолок — пример в комнате" loading="lazy" width="400" height="300" style="width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:10px">
    <figcaption><b>${f.label}</b> · <code>roughness ${num(f.roughness)}</code>, <code>clearcoat ${num(f.clearcoat)}</code><br><span class="small muted">${f.look}</span></figcaption>
  </figure>`).join('\n')}
</div>`;
}

export function materialsHtml() {
  return `<div class="ds-scroll"><table class="ds-table">
  <thead><tr><th>Цвет</th><th>Материал</th><th>Цвет (hex)</th><th class="num">Шероховатость</th><th class="num">Металл</th></tr></thead>
  <tbody>
    <tr><td>${chip(STYLE3D.film.color)}</td><td><b>Полотно ${STYLE3D.film.brand}</b> — фактура по выбору выше</td><td><code>${STYLE3D.film.color}</code></td><td class="num">${Object.values(STYLE3D.film.finishes).map((f) => num(f.roughness)).join(' / ')}</td><td class="num">0</td></tr>
${STYLE3D.materials.map((m) => `    <tr><td>${chip(m.color)}</td><td>${m.label}</td><td><code>${m.color}</code></td><td class="num">${num(m.roughness)}</td><td class="num">${num(m.metalness)}</td></tr>`).join('\n')}
  </tbody>
</table></div>`;
}

export function lightsHtml() {
  return `<div class="ds-scroll"><table class="ds-table">
  <thead><tr><th>Цвет</th><th>Источник</th><th>Роль</th><th>Цвет (hex)</th><th>Температура</th></tr></thead>
  <tbody>
${STYLE3D.lights.map((l) => `    <tr><td>${chip(l.color)}</td><td><code>${l.type}</code>${l.intensity != null ? ` · ${num(l.intensity)}` : ''}</td><td>${l.role}</td><td><code>${l.color}</code></td><td>${l.kelvin || (l.id === 'dusk' ? 'холодный' : '—')}</td></tr>`).join('\n')}
  </tbody>
</table></div>`;
}

export function hotspotsHtml() {
  const H = STYLE3D.hotspots;
  const kinds = Object.entries(H).filter(([, v]) => typeof v === 'object');
  return `<ul class="ds-hs-list">
${kinds.map(([id, k]) => `  <li><span class="ds-hs ds-hs--${id}" style="--fill:${k.fill};--mark:${k.markColor}" aria-hidden="true">${k.mark === '+' ? '+' : '<i></i>'}</span><b>${k.label}</b><code>${k.fill}</code><span class="small muted">знак «${k.mark}» цвета <code>${k.markColor}</code></span></li>`).join('\n')}
</ul>
<p class="small muted">${H.size}; фокус с клавиатуры — обводка <code>${H.focus}</code> 3 px.</p>`;
}

export const GEN = { finishes: finishesHtml, materials: materialsHtml, lights: lightsHtml, hotspots: hotspotsHtml, colors: colorsHtml, contrast: contrastHtml, type: typeHtml, nav: navHtml, icons: iconsHtml, videos: videosHtml };

export function fill(html, file) {
  return html.replace(/(<!-- gen:([a-z]+) -->)[\s\S]*?(<!-- \/gen:\2 -->)/g, (m, open, name, close) => {
    if (!GEN[name]) throw new Error(`Нет генератора gen:${name}`);
    return `${open}\n${GEN[name](file)}\n${close}`;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = [];
  const outputs = PAGES_WITH_GEN.map((f) => [f, (src) => fill(src, f)]);
  outputs.push(['assets/ikonki.svg', () => spriteSvg()]);
  for (const [f, make] of outputs) {
    const p = join(HERE, f);
    const src = existsSync(p) ? readFileSync(p, 'utf8') : '';
    const out = make(src);
    if (out !== src) { if (check) stale.push(f); else writeFileSync(p, out); }
  }
  if (check && stale.length) { console.error(`Отстали от генератора: ${stale.join(', ')}. Запустите: node site/design/build-sistema.mjs`); process.exit(1); }
  console.log(check ? 'Страницы дизайн-системы совпадают с генератором' : 'Готово');
}
