#!/usr/bin/env node
// Цветные макеты этапа 3 (F3, задача #19) из серых прототипов этапа 2 (F2).
//
//   node site/design/build-maketi.mjs           # пересобрать site/design/maketi/*.html
//   node site/design/build-maketi.mjs --check   # только проверить, что макеты не устарели (для тестов и CI)
//
// Почему так: состав и порядок блоков, тексты, формы и цели метрики утверждаются на этапе 2 в прототипах
// (site/prototypes). Макет — те же страницы «в коже» дизайн-системы: поверх proto.css подключается
// site/design/assets/design.css (токены — site/design/tokens.json), поверх proto.js — design.js
// (движение и «вау»). Так макет не расходится с прототипом: правка блока в прототипе + пересборка.
// Отличия макета от прототипа (всё — здесь, в одном месте):
//   1) вместо серых заглушек — фото (открытые лицензии, источники — site/staging/theme/potolki/image/photo/
//      credits.html) и постеры 3D-сцены; заглушки остаются там, где нужны только настоящие материалы
//      компании: рейтинг Яндекс Карт, логотипы клиентов, сканы, карта, фото автора, фото шоурума;
//   2) убраны служебные метки прототипа («proto-note»), баннер прототипа заменён баннером макета;
//   3) «вау»-блоки ТЗ 2.6.12: слайдер до/после (проект), переключатель фактуры с бликом (тип потолка),
//      примерка цвета полотна на 6 интерьерах (главная), счётчик цены (калькулятор — design.js);
//   4) шутки ТЗ 2.1.3 — не больше одной на экран, помечены data-joke="N" (проверяет тест).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { certificates, gallery, worksPreview } from '../production/materials.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PROTO = join(ROOT, 'site/prototypes');
const OUT = join(HERE, 'maketi');

// Пути от site/design/maketi/. На боевом домене их подменяет site/production/prototypes.sh.
export const PATHS = {
  protoAssets: '../../prototypes/assets/',
  designAssets: '../assets/',
  photo: '../../staging/theme/potolki/image/photo/',
  themeImages: '../../staging/theme/potolki/image/',
  poster: '../../../examples/ceiling-3d/posters/',
  proto: '../../prototypes/'
};

export const PAGES = [
  'glavnaya', 'vid-potolka', 'pomeshchenie', 'usluga', 'dlya-biznesa', 'metro',
  'kalkulyator', 'portfolio', 'proekt', 'statya', 'kontakty'
];

// Шутки ТЗ 2.1.3 (номера — как в ТЗ). Тест сверяет тексты с docs/TZ.md.
export const JOKES = {
  1: 'Натянем так, что жена будет довольна',
  2: 'Натягиваем потолки, а не сроки',
  3: 'Цены не натягиваем — только потолки',
  4: 'Пылесос можно не доставать: монтаж без пыли и грязи',
  5: 'Соседи сверху решили устроить аквапарк? Потолок примет удар на себя',
  6: 'Смотрите на жизнь выше — там теперь идеально ровно',
  7: 'Потолок — не предел. Предел — наш гарантийный срок'
};

// Фото по смыслу: слово из подписи заглушки или заголовка карточки рядом → id фото.
const KEYWORDS = [
  [/кухн/i, 'kitchen'], [/спальн/i, 'bedroom'], [/детск/i, 'kids'], [/ванн|сануз/i, 'bath'],
  [/гостин/i, 'living'], [/коридор|прихож/i, 'corridor'], [/\bзал|ресторан|кафе|торгов/i, 'hall'],
  [/матов/i, 'matte'], [/глянц/i, 'glossy'], [/сатин/i, 'satin'], [/ткан|descor|clipso/i, 'fabric'],
  [/парящ/i, 'float'], [/тенев/i, 'shadow'], [/многоуров|двухуров|уровн/i, 'level'],
  [/светов|линии|офис/i, 'lines'], [/бесшов|cold stretch/i, 'seamless'],
  [/освещ|светил|люстр|подсвет|свет\b/i, 'lighting'], [/слив|вод|протеч|затоп/i, 'install'],
  [/монтаж|замер|узел|\bдо\b/i, 'install'], [/датчик|пожар/i, 'detector'], [/после|ночью|видео/i, 'float']
];
const ROTATION = ['living', 'kitchen', 'bedroom', 'glossy', 'float', 'satin', 'shadow', 'lines', 'fabric', 'level',
  'seamless', 'hall', 'kids', 'corridor', 'lighting', 'matte', 'bath', 'spare'];
const HERO = { glavnaya: 'hero', 'vid-potolka': 'matte', pomeshchenie: 'kitchen', usluga: 'install', 'dlya-biznesa': 'lines' };
const POSTERS = ['room', 'canvas', 'baguette', 'floating', 'niche'];
// Только настоящие материалы компании — заглушка остаётся (честность, ТЗ 2.1.3 и решение по фото Q22).
const KEEP = /виджет|логотип|скан|карт[аы]|автор|сертификат|шоурум|фасад|вход/i;

const photoUrl = (id, size = '720') => id === 'hero' ? `${PATHS.photo}hero-900.webp` : `${PATHS.photo}${id}-${size}.webp`;

function placePhotos(html, page) {
  let n = 0;
  const used = new Set();
  return html.replace(/<div class="ph( [^"]*)?"( style="[^"]*")? role="img" aria-label="([^"]*)"><span>([^<]*)<\/span><\/div>(?=([\s\S]{0,260}))/g,
    (m, cls = '', style = '', label, text, after) => {
      cls = cls.trim();
      if (KEEP.test(label)) return m;
      const step = /2D · шаг (\d)/.exec(label);
      let url; let poster = false;
      if (/3D-сцена/.test(label)) { url = `${PATHS.poster}room.webp`; poster = true; }
      else if (step) { url = `${PATHS.poster}${POSTERS[+step[1] - 1]}.webp`; poster = true; }
      else if (/ph-hero/.test(cls)) url = photoUrl(HERO[page] || 'living');
      else {
        const hint = label + ' ' + (/<h3>([^<]*)<\/h3>|<b>([^<]*)<\/b>|value="[^"]*"> ([^<]*)<\/span>/.exec(after) || []).slice(1).join(' ');
        let id = (KEYWORDS.find(([re]) => re.test(hint)) || [])[1];
        if (!id || (used.has(id) && /\d$/.test(label))) {
          // галерея «кухня 1…8» и т. п.: разные фото подряд
          do { id = ROTATION[n++ % ROTATION.length]; } while (used.has(id) && used.size < ROTATION.length);
        }
        used.add(id);
        url = photoUrl(id);
      }
      const style2 = style ? style.slice(0, -1) + `;--img:url(${url})"` : ` style="--img:url(${url})"`;
      // ТЗ 2.6.12, принцип 1: фото первого экрана — на весь экран, заголовок и CTA поверх (а не карточка 4:3 сбоку)
      if (/ph-hero/.test(cls)) { label = label.replace('Фото/видео 4:3', 'Фото/видео на весь первый экран'); text = text.replace('Фото/видео 4:3', 'Фото/видео на весь первый экран'); }
      return `<div class="ph ${cls ? cls + ' ' : ''}has-img${poster ? ' is-poster' : ''}"${style2} role="img" aria-label="${label}"><span>${text}</span></div>`;
    });
}

const BEFORE_AFTER = `<div class="before-after" data-ba>
          <div class="ph ph-169 has-img" style="--img:url(${photoUrl('install')})" role="img" aria-label="До: гостиная на монтаже, профиль по периметру"><span>До</span></div>
          <div class="ba-after"><div class="ph ph-169 has-img" style="--img:url(${photoUrl('float')})" role="img" aria-label="После: парящий потолок с подсветкой"><span>После</span></div></div>
          <span class="ba-tag ba-tag-before">До</span><span class="ba-tag ba-tag-after">После</span>
          <div class="ba-handle" aria-hidden="true"></div>
          <input type="range" min="0" max="100" value="50" aria-label="Сравнить до и после: сдвиньте ползунок">
        </div>`;

const TEXTURE_DEMO = `<div class="texture-demo" data-texture="matte" role="img" aria-label="Как свет ложится на полотно: мат, сатин, глянец. Наведите курсор — блик идёт за ним">
          <div class="td-surface"></div><div class="td-reflect"></div><div class="td-glare"></div><span class="td-label">Мат</span>
        </div>`;

// Контуры потолка в процентах от размера каждого фото 4:3. Источники фотографий — photo/credits.html.
const ROOMS = [
  ['living', 'Гостиная', 'living', '0 0, 100% 0, 50% 29%, 0 22%'],
  ['kitchen', 'Кухня', 'seamless', '0 0, 63% 0, 66% 6%, 45% 21%, 42% 25%, 32% 26%, 27% 30%, 21% 28%, 0 21%'],
  ['bedroom', 'Спальня', 'bedroom', '0 0, 100% 0, 89% 13%, 11% 13%, 0 5%'],
  ['dining', 'Столовая', 'float', '0 0, 100% 0, 100% 8%, 81% 16%, 76% 18%, 76% 16%, 0 10%'],
  ['bath', 'Ванная', 'bath', '18% 0, 91% 0, 77% 24%, 53% 29%'],
  ['corridor', 'Коридор', 'corridor', '39% 0, 62% 0, 81% 11%, 52% 12%, 51% 2%, 49% 2%, 47% 12%, 19% 12%']
];
export const TRYON_COLORS = [
  ['Белый', '#F5F5F2'], ['Слоновая кость', '#EFE6D2'], ['Бежевый', '#D9C7A7'], ['Капучино', '#B59A7E'],
  ['Серый', '#A7ABB0'], ['Голубой', '#BFD6E6'], ['Графит', '#3A3F47'], ['Чёрный', '#16181C']
];

export function tryonSection() {
  const rooms = ROOMS.map(([id, name, photo, ceiling], i) => `
        <div class="tr-room${i === 0 ? ' is-active' : ''}" data-room-id="${id}" style="--ceiling:polygon(${ceiling})">
          <img src="${photoUrl(photo)}" width="720" height="540" alt="${name} с потолком выбранного цвета" loading="lazy" decoding="async">
        </div>`).join('');
  const tabs = ROOMS.map(([id, name], i) => `<button class="chip" type="button" data-room="${id}" aria-pressed="${i === 0}">${name}</button>`).join('');
  const sw = TRYON_COLORS.map(([name, hex], i) => `<li><button class="swatch" type="button" style="--sw:${hex}" data-color="${hex}" aria-label="${name}" aria-pressed="${i === 0}"></button></li>`).join('');
  return `<section class="sec" id="tryon">
  <div class="container">
    <p class="eyebrow">Примерка</p>
    <h2>Примерьте цвет потолка в своей комнате</h2>
    <p class="muted">Выберите комнату, цвет и фактуру — потолок перекрасится сразу. Образцы всех цветов привезёт замерщик.</p>
    <div class="tryon" data-tryon>
      <div class="tryon-stage" data-texture="matte">${rooms}
      </div>
      <div class="tryon-panel">
        <div><p class="small muted">Комната</p><div class="room-tabs" role="group" aria-label="Комната">${tabs}</div></div>
        <div><p class="small muted">Цвет полотна</p><ul class="swatches" role="group" aria-label="Цвет полотна">${sw}</ul></div>
        <div><p class="small muted">Фактура</p><div class="room-tabs" role="group" aria-label="Фактура"><button class="chip" type="button" data-tryon-texture="matte" aria-pressed="true">Мат</button><button class="chip" type="button" data-tryon-texture="satin" aria-pressed="false">Сатин</button><button class="chip" type="button" data-tryon-texture="glossy" aria-pressed="false">Глянец</button></div></div>
        <p><b data-tryon-caption>Белый · мат</b></p>
        <div class="btn-row"><a class="btn btn-accent" href="#zamer" data-goal="tryon_cta">Привезти образцы на замер</a></div>
      </div>
    </div>
  </div>
</section>
`;
}

const joke = (n, tag = 'p', cls = 'joke') => `<${tag} class="${cls}" data-joke="${n}">${JOKES[n]}.</${tag}>`;

// ТЗ 2.6.12, принцип 5 «Доверие»: «видео монтажа за 1 день в таймлапсе» и «отзывы с фото». В прототипе этапа 2
// их не было: таймлапс — в «Как мы работаем» на главной (кадр-заглушка до съёмки бригадой, Q22),
// в формате карточки отзыва — фото потолка из проекта.
const TIMELAPSE = `<figure class="timelapse">
      <div class="ph ph-169 has-img is-video" style="--img:url(${PATHS.photo}install-720.webp)" role="img" aria-label="Таймлапс монтажа за 1 день — кадр-заглушка до съёмки на объекте"><span>таймлапс монтажа</span><i class="tl-play" aria-hidden="true"></i><i class="tl-time" aria-hidden="true">9:00 → 17:00 · 0:40</i></div>
      <figcaption><b>Монтаж за 1 день — таймлапс на 40 секунд.</b> Восемь часов работы бригады: укрыли мебель, поставили профиль, натянули полотно, вставили светильники, убрали за собой.<span class="small muted">В макете — кадр-заглушка. Видео снимает бригада на реальном объекте (вопрос 22): без звука, с постером и подписями шагов, загружается только по нажатию.</span></figcaption>
    </figure>`;

function addJokes(html, page) {
  // Уже есть в прототипах: 2, 3, 5 — помечаем.
  html = html.replace(/<p class="muted">Натягиваем потолки, а не сроки\.<\/p>/g, `<p class="muted joke" data-joke="2">${JOKES[2]}.</p>`);
  html = html.replace(/<p class="small"><i>Цены не натягиваем — только потолки\.<\/i><\/p>/g, `<p class="small joke" data-joke="3"><i>${JOKES[3]}.</i></p>`);
  html = html.replace(/Соседи сверху решили устроить аквапарк\? Потолок примет удар на себя\./, `<span class="joke" data-joke="5">${JOKES[5]}.</span>`);
  if (page === 'glavnaya') {
    // 1 — подзаголовок первого экрана (A/B с вариантом без шутки, ТЗ 2.1.3)
    html = html.replace('<h1>Натяжные потолки в Москве</h1>', `<h1>Натяжные потолки в Москве</h1>\n        ${joke(1, 'p', 'hero-joke joke')}`);
  }
  if (page === 'glavnaya' || page === 'vid-potolka' || page === 'pomeshchenie') {
    // 4 — блок преимуществ (ТЗ 2.1.3), в конце блока: на главной он сразу под первым экраном с шуткой 1,
    // и подпись под заголовком попадала на один экран с ней (Q20; experiments/check_jokes_per_screen.mjs)
    html = html.replace(/(<section class="sec sec-gray" id="advantages">[\s\S]*?)(\n  <\/div>\n<\/section>)/, `$1\n    ${joke(4, 'p', 'muted joke adv-joke')}$2`);
  }
  if (page === 'glavnaya') {
    // 7 — у блока гарантий.
    html = html.replace(/(<section class="sec sec-gray" id="guarantees">\s*<div class="container">(?:\s*<span class="proto-note">[^<]*<\/span>)?\s*<h2>[^<]*<\/h2>)/, `$1\n    ${joke(7, 'p', 'muted joke')}`);
  }
  return html;
}

function addCustomerMaterials(html, page) {
  const documents = certificates(PATHS.themeImages);
  html = html.replace('<div class="ph ph-169"><span>Скан сертификата</span></div>', documents);
  if (page === 'glavnaya') {
    html = html.replace(/(<div class="sec-head"><h2>Наши работы<\/h2>[^\n]*\n)[^\n]*/, `$1    ${worksPreview(PATHS.themeImages)}`);
    html = html.replace('Подписи — пример формата: помещение, площадь, решение, район. На сайте — карточки из np_portfolio.',
      '<a href="proekt.html">Пример карточки проекта</a> с площадью, решением и районом.');
    html = html.replace(/(<h2>Материалы: плёнка MSD<\/h2>[\s\S]*?<\/ul>)/, `$1\n    <h3>Сертификаты и протоколы испытаний MSD</h3>\n    ${documents}`);
  }
  if (page === 'portfolio') {
    html = html.replace('<section class="sec" id="list">', `<section class="sec" id="works">
  <div class="container">
    <h2>Фото с объектов</h2>
    ${gallery(PATHS.themeImages)}
  </div>
</section>
<section class="sec" id="list">`);
    html = html.replace('Только наши объекты: фото снимает бригада после монтажа. Адрес — с точностью до района или ЖК.',
      'Фото с объектов предоставлены компанией. Фильтры и карточки проектов ниже показывают структуру портфолио.');
    html = html.replace('Найдено 37 проектов', 'Примеры карточек для макета');
  }
  return html;
}

// ТЗ 2.6.12, принцип 6, и проверка V8: «CTA „Рассчитать“ и „Вызвать замерщика“ видны на каждом экране;
// на мобайле — нижняя панель с телефоном и мессенджерами». В прототипе этапа 2 в липкой шапке была только
// «Заказать звонок», а в нижней панели не было замерщика. В макете:
//   ≥ 1200 — в липкой шапке «Рассчитать» и «Вызвать замерщика» (янтарная);
//   < 1200 — нижняя панель «Позвонить · Написать · Рассчитать · Замерщик»;
//   «Заказать звонок» — в панели «Написать» (FAB), в меню и в подвале.
// Замерщик открывает окно dlg-zamer (без JS — ссылка на форму замера на странице или в «Контактах»).
function zamerDialog(html) {
  const cb = /<dialog class="dialog" id="dlg-callback"[\s\S]*?<\/dialog>/.exec(html);
  if (!cb) return '';
  return cb[0]
    .replaceAll('dlg-callback', 'dlg-zamer').replaceAll('f-callback-', 'f-dlgzamer-')
    .replace('data-form="callback"', 'data-form="zamer"').replace('data-goal="lead_callback"', 'data-goal="lead_zamer"')
    .replace(/(<h2 id="dlg-zamer-title">)[^<]*/, '$1Вызвать замерщика бесплатно')
    .replace(/(<p class="muted small">)[^<]*/, '$1Замерщик приедет с образцами полотен и посчитает смету на месте. Перезвоним за 15 минут и договоримся о дне.')
    .replace(/placeholder="Например, удобное время звонка"/, 'placeholder="Адрес или район, удобный день"')
    .replace(/(<button class="btn btn-block" type="submit">)[^<]*/, '$1Вызвать замерщика бесплатно');
}
export function ctaEverywhere(html, zamerHref) {
  html = html.replace(/<button class="btn btn-sm header-cb" type="button" data-open="dlg-callback">Заказать звонок<\/button>/,
    `<a class="btn btn-sm header-calc" href="kalkulyator.html" data-goal="click_calc">Рассчитать</a>` +
    `<a class="btn btn-sm header-cb" href="${zamerHref}" data-open="dlg-zamer" data-goal="click_zamer">Вызвать замерщика</a>`);
  html = html.replace(/(<nav class="bottom-bar"[^>]*>[\s\S]*?)(\n<\/nav>)/,
    `$1\n  <a href="${zamerHref}" data-open="dlg-zamer" data-goal="click_zamer">Замерщик</a>$2`);
  html = html.replace(/(<div class="fab-panel"[^>]*>[\s\S]*?)(\n  <\/div>)/,
    `$1\n    <button type="button" data-open="dlg-callback">Заказать звонок</button>$2`);
  if (!html.includes('id="dlg-zamer"')) html = html.replace(/(<dialog class="dialog" id="dlg-callback"[\s\S]*?<\/dialog>)/, (m) => `${m}\n${zamerDialog(html)}`);
  return html;
}

export function buildPage(page) {
  let html = readFileSync(join(PROTO, `${page}.html`), 'utf8');
  const banner = /<div class="proto-banner">Прототип · шаблон (\d+) из 11 · «([^»]+)» · URL на сайте <b>([^<]*)<\/b>/.exec(html);
  if (!banner) throw new Error(`${page}: нет баннера прототипа`);
  const [, num, name, url] = banner;
  html = html.replace(/<!-- Прототип этапа 2 \(F2\)\./, '<!-- Макет этапа 3 (F3), собран site/design/build-maketi.mjs из прототипа этапа 2 (F2).');
  html = html.replace('<link rel="stylesheet" href="assets/proto.css">',
    `<link rel="preload" href="../../staging/theme/potolki/fonts/manrope-cyrillic-wght-normal.woff2" as="font" type="font/woff2" crossorigin>\n` +
    `<link rel="stylesheet" href="${PATHS.protoAssets}proto.css">\n<link rel="stylesheet" href="${PATHS.designAssets}design.css">`);
  html = html.replace(/<div class="proto-banner">[\s\S]*?<\/div>/,
    `<div class="mk-banner">Макет · этап 3 · «Свет на графите» · шаблон ${num} из 11 · <b>${name}</b> · URL на сайте <b>${url}</b> · <a href="index.html">все макеты</a> · <a href="${PATHS.proto}${page}.html">серый прототип</a></div>`);
  // служебные метки прототипа без вложенных тегов — убрать (остальные скрывает design.css)
  html = html.replace(/\n?[ \t]*<span class="proto-note">[^<]*<\/span>/g, '');
  html = html.replace(/<script src="assets\/(proto|geo)\.js"><\/script>/g, `<script src="${PATHS.protoAssets}$1.js"></script>`);
  html = html.replace(/(<script src="[^"]*proto\.js"><\/script>)/, `$1\n<script src="${PATHS.designAssets}design.js"></script>`);
  if (page === 'proekt') {
    html = html.replace(/<div class="before-after">[\s\S]*?<div class="ba-handle" aria-hidden="true"><\/div><\/div>/, BEFORE_AFTER);
  }
  html = placePhotos(html, page);
  html = addCustomerMaterials(html, page);
  if (page === 'vid-potolka') {
    html = html.replace(/(\n\s*)(<div class="texture-switch")/, `$1${TEXTURE_DEMO}$1$2`);
  }
  if (page === 'glavnaya') {
    html = html.replace('href="#zamer">Вызвать замерщика</a>', 'href="#zamer" data-open="dlg-zamer" data-goal="click_zamer">Вызвать замерщика</a>');
    html = html.replace(/(<section class="sec sec-gray" id="rooms">)/, `${tryonSection()}$1`);
    html = html.replace(/(<section class="sec " id="process">[\s\S]*?<\/ol>)/, `$1\n    ${TIMELAPSE}`);
  }
  html = html.replace('Формат карточки: имя, помещение и площадь,', 'Формат карточки: фото потолка из проекта, имя, помещение и площадь,');
  // Первый экран тёмный: главная кнопка в нём — янтарная CTA (B1). В прототипе это серая .btn,
  // на графите она сливается с фоном («Рассчитать стоимость», «Позвонить», «Получить КП»)
  html = html.replace(/<section class="hero"[\s\S]*?<\/section>/, (sec) =>
    sec.replace(/(<div class="btn-row">\s*<(?:a|button)) class="btn"/, '$1 class="btn btn-accent"'));
  // первая секция с H1 без героя — «шапка страницы»
  if (!/<section class="hero"/.test(html)) {
    html = html.replace(/<section class="sec( [^"]*)?"( id="[^"]*")?>(\s*<div class="container">\s*(?:<nav[\s\S]*?<\/nav>\s*)?<h1)/,
      (m, c = '', id = '', rest) => `<section class="sec${c} page-head"${id}>${rest}`);
  }
  html = addJokes(html, page);
  html = ctaEverywhere(html, html.includes('id="zamer"') ? '#zamer' : html.includes('id="metro-zamer"') ? '#metro-zamer' : 'kontakty.html#zamer');
  return html;
}

// Состояния-страницы (ТЗ 2.7.1: «404, „спасибо“»): шапка, подвал, нижняя панель и диалоги — с главной,
// содержимое <main> — своё. Шутка 6 — только здесь (ТЗ 2.1.3: «Спасибо за заявку», 404).
const LIGHT = '<div class="state-ceiling" aria-hidden="true"><span class="state-line"></span></div>';
export const STATE_PAGES = {
  404: {
    title: 'Страница не найдена — 404',
    banner: 'Состояние · <b>404 «Страница не найдена»</b> · ответ сервера 404, noindex',
    main: `<section class="hero state-hero" id="hero">
  ${LIGHT}
  <div class="container">
    <p class="state-code" aria-hidden="true">404</p>
    <h1>Такой страницы нет</h1>
    ${joke(6, 'p', 'hero-joke joke')}
    <p class="lead">Ссылка устарела или в адресе опечатка. Цены, расчёт и замер — на месте, по ссылкам ниже.</p>
    <div class="btn-row"><a class="btn btn-accent" href="kalkulyator.html" data-goal="click_calc">Рассчитать стоимость</a><a class="btn btn-ghost" href="kontakty.html#zamer" data-open="dlg-zamer" data-goal="click_zamer">Вызвать замерщика</a></div>
  </div>
</section>
<section class="sec">
  <div class="container">
    <h2>Куда перейти</h2>
    <ul class="state-links grid grid-4">
      <li><a class="card" href="vid-potolka.html"><b>Виды потолков</b><span class="small muted">17 видов, цены от 319 ₽/м²</span></a></li>
      <li><a class="card" href="kalkulyator.html"><b>Калькулятор</b><span class="small muted">Цена за 1 минуту</span></a></li>
      <li><a class="card" href="portfolio.html"><b>Наши работы</b><span class="small muted">Фото, площадь, цена</span></a></li>
      <li><a class="card" href="kontakty.html"><b>Контакты</b><span class="small muted">Шоурум у м. Люблино</span></a></li>
    </ul>
    <p class="small muted">Если вы попали сюда по ссылке с нашего сайта — напишите, поправим: <a href="tel:+79969771843" data-goal="click_phone">+7 (996) 977-18-43</a>.</p>
  </div>
</section>`
  },
  spasibo: {
    title: 'Спасибо, заявка принята',
    banner: 'Состояние · <b>«Спасибо за заявку»</b> · открывается после ответа 200 от формы, noindex',
    main: `<section class="hero state-hero" id="hero">
  ${LIGHT}
  <div class="container">
    <p class="state-check" aria-hidden="true">✓</p>
    <h1>Спасибо, заявка принята</h1>
    ${joke(6, 'p', 'hero-joke joke')}
    <p class="lead">Перезвоним в течение 15 минут в рабочее время (Пн–Пт 9:00–18:00). Если заявка пришла вечером или в выходные — утром следующего рабочего дня.</p>
    <p class="small muted">Номер заявки: <b>№ 000123</b> — назовите его, если позвоните сами.</p>
  </div>
</section>
<section class="sec">
  <div class="container">
    <h2>Что будет дальше</h2>
    <ol class="steps">
      <li><b>Звонок</b><span class="small">Уточним площадь, адрес и удобное время замера.</span></li>
      <li><b>Замер с образцами</b><span class="small">Замерщик привезёт полотна MSD и посчитает смету на месте.</span></li>
      <li><b>Договор</b><span class="small">Цена из сметы записывается в договор и не меняется при монтаже.</span></li>
    </ol>
    <h2 style="margin-top:40px">Пока ждёте звонка</h2>
    <ul class="state-links grid grid-3">
      <li><a class="card" href="portfolio.html"><b>Посмотрите наши работы</b><span class="small muted">Фото до и после, цена каждого проекта</span></a></li>
      <li><a class="card" href="statya.html"><b>Матовый или глянцевый?</b><span class="small muted">Короткая статья, 5 минут</span></a></li>
      <li><a class="card" href="kalkulyator.html"><b>Посчитайте другие комнаты</b><span class="small muted">Калькулятор сохранит расчёт</span></a></li>
    </ul>
    <p>Срочно? Позвоните: <a href="tel:+79969771843" data-goal="click_phone"><b>+7 (996) 977-18-43</b></a> или напишите в мессенджер.</p>
  </div>
</section>`
  }
};

export function buildState(kind) {
  const s = STATE_PAGES[kind];
  let html = buildPage('glavnaya');
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${s.title}</title>`);
  html = html.replace(/<meta name="description"[^>]*>\n/, '');
  html = html.replace(/<!-- Макет этапа 3 \(F3\)[^\n]*-->/, `<!-- Макет этапа 3 (F3), собран site/design/build-maketi.mjs: шапка и подвал — с главной, содержимое — STATE_PAGES.${kind}. -->`);
  html = html.replace(/<div class="mk-banner">[\s\S]*?<\/div>/, `<div class="mk-banner">Макет · этап 3 · «Свет на графите» · ${s.banner} · <a href="index.html">все макеты</a></div>`);
  html = html.replace(/<main id="main">[\s\S]*<\/main>/, `<main id="main">\n${s.main}\n</main>`);
  html = html.replace(/ aria-current="page"/g, '');
  html = html.replaceAll('href="#zamer" data-open="dlg-zamer"', 'href="kontakty.html#zamer" data-open="dlg-zamer"');
  return html;
}

export function buildIndex() {
  const proto = readFileSync(join(PROTO, 'index.html'), 'utf8');
  const items = [...proto.matchAll(/<li><a href="([a-z-]+)\.html"><b>([^<]*)<\/b><code>([^<]*)<\/code>/g)]
    .map(([, href, title, url]) => `    <li><a href="${href}.html"><b>${title}</b><code>${url}</code></a></li>`).join('\n');
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Дизайн-макеты сайта «Натяжные потолки» — этап 3 (11 шаблонов)</title>
<link rel="icon" href="/catalog/view/theme/potolki/image/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${PATHS.protoAssets}proto.css">
<link rel="stylesheet" href="${PATHS.designAssets}design.css">
</head>
<body>
<div class="mk-banner">Макеты этапа 3 · критерий F3 «дизайн и бренд» · ТЗ 2.7.1 · <a href="../index.html">все материалы этапа 3</a></div>
<main class="container" style="padding-top:32px;padding-bottom:48px">
  <h1>Дизайн-макеты 11 шаблонов</h1>
  <p class="lead">Те же страницы, что в прототипах этапа 2, — в стиле «Свет на графите»: шрифт Manrope, графит и янтарный свет, фото, движение и «вау»-блоки. Состав блоков и тексты — из прототипов; что изменилось — в <a href="../index.html">описании этапа</a>.</p>
  <ul>
    <li><b>Две ширины:</b> 1440 px (компьютер) и 360 px (телефон) — тот же файл, сузьте окно или откройте на телефоне. Снимки обеих ширин — в docs/stage-3.</li>
    <li><b>Фото</b> — иллюстрации из открытых фотобанков (авторы и лицензии — в <a href="${PATHS.photo}credits.html">источниках фото</a>). На сайте их заменят фото объектов бригады. Где нужны только настоящие материалы (рейтинг, логотипы клиентов, сканы, карта, шоурум), оставлены заглушки.</li>
    <li><b>Где «вау»:</b> главная — свет на первом экране и примерка цвета на 6 интерьерах; «Тип потолка» — фактура с бликом за курсором; «Калькулятор» — счётчик цены; «Проект» — слайдер до/после. При настройке «уменьшить движение» анимации выключены.</li>
  </ul>
  <h2>Шаблоны</h2>
  <ol class="tpl-list">
${items}
  </ol>
  <h2>Состояния</h2>
  <ul class="tpl-list">
    <li><a href="404.html"><b>Страница не найдена (404)</b><code>любой неверный адрес</code></a></li>
    <li><a href="spasibo.html"><b>Спасибо за заявку</b><code>после отправки формы</code></a></li>
    <li><a href="../sostoyaniya.html"><b>Ошибки форм, загрузка, пустые фильтры, калькулятор</b><code>sostoyaniya.html</code></a></li>
  </ul>
</main>
</body>
</html>
`;
}

export function buildAll() {
  const out = { 'index.html': buildIndex() };
  for (const p of PAGES) out[`${p}.html`] = buildPage(p);
  for (const k of Object.keys(STATE_PAGES)) out[`${k}.html`] = buildState(k);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = buildAll();
  if (process.argv.includes('--check')) {
    const stale = Object.entries(files).filter(([f, s]) => !existsSync(join(OUT, f)) || readFileSync(join(OUT, f), 'utf8') !== s).map(([f]) => f);
    const extra = existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith('.html') && !(f in files)) : [];
    if (stale.length || extra.length) {
      console.error(`Макеты устарели: ${[...stale, ...extra].join(', ')}. Запустите: node site/design/build-maketi.mjs`);
      process.exit(1);
    }
    console.log(`Макеты актуальны: ${Object.keys(files).length} файлов`);
  } else {
    mkdirSync(OUT, { recursive: true });
    for (const [f, s] of Object.entries(files)) writeFileSync(join(OUT, f), s);
    console.log(`Собрано: ${Object.keys(files).length} файлов в ${OUT}`);
  }
}
