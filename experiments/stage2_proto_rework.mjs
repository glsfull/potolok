// Правка прототипов этапа 2 по замечаниям заказчика 02.12.2026 (issue #9):
// единые шапка (логотип «Натяжные потолки», значки WhatsApp/Telegram) и «богатый» подвал на всех 11 шаблонах,
// поля форм по docs/stage-2/formy-i-celi.json (имя, телефон, комментарий; без обязательного e-mail).
// Скрипт идемпотентный: повторный запуск ничего не меняет.
// Запуск: node experiments/stage2_proto_rework.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROTO = resolve(ROOT, 'site', 'prototypes');
const C = JSON.parse(readFileSync(resolve(ROOT, 'docs', 'stage-2', 'formy-i-celi.json'), 'utf8'));

// Значки мессенджеров: фирменные цвета, текстовое имя для экранных дикторов — в .sr-only.
export const ICON_TG = '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="12" fill="#229ED9"/><path fill="#fff" d="M5.4 11.8l11.6-4.5c.5-.2 1 .1.8.9l-2 9.3c-.1.6-.5.8-1 .5l-3-2.2-1.5 1.4c-.2.2-.3.3-.6.3l.2-3.1 5.6-5.1c.2-.2 0-.3-.4-.1l-6.9 4.4-3-.9c-.6-.2-.6-.6.2-.9z"/></svg>';
export const ICON_WA = '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="12" fill="#25D366"/><path fill="none" stroke="#fff" stroke-width="1.4" d="M12 5.4a6.6 6.6 0 0 0-5.7 9.9l-.9 3.3 3.4-.9A6.6 6.6 0 1 0 12 5.4z"/><path fill="#fff" d="M9.7 8.9c.2-.4.4-.4.6-.4h.4c.1 0 .3 0 .4.3l.6 1.4c0 .1.1.3 0 .4l-.4.5c-.1.1-.2.3 0 .5.3.5.7 1 1.1 1.4.5.4 1 .7 1.5.9.2.1.3 0 .4-.1l.5-.6c.1-.2.3-.2.4-.1l1.4.7c.2.1.3.2.3.3 0 .4-.1.9-.5 1.2-.4.3-1 .6-1.6.5-.8-.1-1.9-.5-3-1.5-1-.9-1.7-2-1.9-2.7-.2-.8 0-1.4.3-1.8z"/></svg>';
const msgLinks = (size) => [
  `<a class="msg-link msg-wa" href="#" data-goal="click_wa">${ICON_WA.replace(/width="20" height="20"/, `width="${size}" height="${size}"`)}<span class="sr-only">WhatsApp</span></a>`,
  `<a class="msg-link msg-tg" href="#" data-goal="click_tg">${ICON_TG.replace(/width="20" height="20"/, `width="${size}" height="${size}"`)}<span class="sr-only">Telegram</span></a>`,
  '<a class="msg-link msg-max" href="#" data-goal="click_max">MAX</a>',
].join('');

const LOGO = '<a class="logo" href="glavnaya.html"><span class="logo-mark" aria-hidden="true"></span><span class="logo-text"><b>Натяжные потолки</b><small>natyazhnyye-potolki.ru · Москва</small></span><span class="sr-only"> — на главную</span></a>';

const li = (items) => items.map(([t, h]) => `<li><a href="${h}">${t}</a></li>`).join('');
const FOOTER = `<footer class="site-footer">
  <div class="container">
    <span class="proto-note">подвал · одинаковый на всех шаблонах · ТЗ 2.4.3 (хабы, юридические, карта сайта) · LocalBusiness по @id</span>
    <div class="footer-top">
      <a class="logo logo-footer" href="glavnaya.html"><span class="logo-mark" aria-hidden="true"></span><span class="logo-text"><b>Натяжные потолки</b><small>natyazhnyye-potolki.ru · Москва</small></span><span class="sr-only"> — на главную</span></a>
      <p class="footer-claim">Монтаж за 1 день · цена в договоре · бесплатный замер по Москве и ближнему Подмосковью</p>
      <p class="footer-price"><b>от 319 ₽/м²</b> · минимальный заказ (выезд мастера или бригады) — 15 000 ₽</p>
    </div>
    <div class="footer-cols">
      <div class="fc fc-1"><h3>Виды потолков</h3><ul>${li([['Матовые', 'vid-potolka.html'], ['Глянцевые', '#'], ['Сатиновые', '#'], ['Тканевые', '#'], ['Парящие', '#'], ['Теневые', '#'], ['Со световыми линиями', '#'], ['Звёздное небо', '#'], ['Все виды и цены', 'vid-potolka.html']])}</ul></div>
      <div class="fc fc-2"><h3>Помещения</h3><ul>${li([['На кухню', 'pomeshchenie.html'], ['В зал и гостиную', '#'], ['В спальню', '#'], ['В ванную', '#'], ['В детскую', '#'], ['В коридор', '#'], ['В офис и магазин', 'dlya-biznesa.html'], ['Все помещения', 'pomeshchenie.html']])}</ul></div>
      <div class="fc fc-3"><h3>Услуги</h3><ul>${li([['Слив воды', 'usluga.html'], ['Бесплатный замер', '#'], ['Монтаж светильников', '#'], ['Световые линии', '#'], ['Ремонт потолков', '#'], ['Демонтаж', '#'], ['Калькулятор цены', 'kalkulyator.html'], ['Цены', '#']])}</ul></div>
      <div class="fc fc-4"><h3>Клиентам</h3><ul>${li([['О компании', '#'], ['Портфолио', 'portfolio.html'], ['Пример проекта', 'proekt.html'], ['Отзывы', '#'], ['Акции', '#'], ['Блог', 'statya.html'], ['Для бизнеса', 'dlya-biznesa.html'], ['Замер у метро', 'metro.html'], ['Вопросы и ответы', '#'], ['Карта сайта', '#']])}</ul></div>
      <div class="fc fc-5 footer-contacts">
        <h3>Контакты</h3>
        <p class="footer-phone"><a href="tel:+79969771843" data-goal="click_phone">+7 (996) 977-18-43</a></p>
        <div class="footer-msg">${msgLinks(28)}</div>
        <p>Москва, ул. Люблинская, д. 141<br>шоурум у м. Люблино</p>
        <p>Пн–Пт 9:00–18:00<br>сб и вс — выходные, заявки с сайта принимаем круглосуточно</p>
        <p><a href="kontakty.html">Все контакты и схема проезда</a></p>
        <button class="btn btn-accent btn-sm" type="button" data-open="dlg-callback">Заказать звонок</button>
      </div>
    </div>
    <div class="footer-legal">
      <span>© Натяжные потолки, 2026 · natyazhnyye-potolki.ru</span>
      <a href="/politika-konfidencialnosti/">Политика обработки ПДн</a>
      <a href="/soglasie-na-obrabotku-personalnyh-dannyh/">Согласие на обработку ПДн</a>
      <a href="/politika-cookie/">Политика cookie</a>
      <a href="#">Пользовательское соглашение</a>
      <a href="#">Реквизиты</a>
      <a href="index.html">Все прототипы</a>
    </div>
  </div>
</footer>`;

const comment = (form, rows = 2, ph = '') => `<div class="field"><label for="f-${form}-comment">Комментарий</label><textarea id="f-${form}-comment" name="comment" maxlength="1000" rows="${rows}"${ph ? ` placeholder="${ph}"` : ''}></textarea></div>`;
const phone = (form) => `<div class="field"><label for="f-${form}-phone">Телефон <span class="req">*</span></label><input type="tel" id="f-${form}-phone" name="phone" inputmode="tel" autocomplete="tel" placeholder="+7 (___) ___-__-__" required aria-describedby="f-${form}-phone-err"><p class="field-error" id="f-${form}-phone-err" aria-live="polite"></p></div>`;

function fixForms(src) {
  // убрать повторы поля «Комментарий» (защита от двойного запуска)
  let s = src.replace(/(\n\s*<div class="field"><label for="f-([\w-]+)-comment">[^\n]*)(?:\n\s*<div class="field"><label for="f-\2-comment">[^\n]*)+/g, '$1');
  // callback: комментарий после имени
  s = s.replace(/(<div class="field"><label for="f-callback-name">(?:(?!<\/div>)[\s\S])*<\/div>)(?!\s*<div class="field"><label for="f-callback-comment")/g,
    (m, a) => `${a}\n      ${comment('callback', 2, 'Например, удобное время звонка')}`);
  // calc: комментарий после способа связи
  s = s.replace(/(<fieldset class="field radio-row"><legend>Как связаться<\/legend>(?:(?!<\/fieldset>)[\s\S])*<\/fieldset>)(?!\s*<div class="field"><label for="f-calc-comment")/g,
    (m, a) => `${a}\n      ${comment('calc', 2, 'Например, этаж, высота потолков, сроки')}`);
  // question: «Телефон или e-mail» → телефон
  s = s.replace(/<div class="field"><label for="f-question-contact">(?:(?!<\/div>)[\s\S])*<\/div>/g, phone('question'));
  // metro_zamer: комментарий после времени
  s = s.replace(/(<div class="field"><label for="f-metro_zamer-time">(?:(?!<\/div>)[\s\S])*<\/div>)(?!\s*<div class="field"><label for="f-metro_zamer-comment")/g,
    (m, a) => `${a}\n      ${comment('metro_zamer', 2, 'Например, подъезд, этаж, высота потолков')}`);
  // b2b: e-mail необязателен, комментарий после файла
  s = s.replace(/<div class="field"><label for="f-b2b-email">E-mail <span class="req">\*<\/span><\/label>(<input[^>]*?) required>/g, '<div class="field"><label for="f-b2b-email">E-mail</label>$1>');
  s = s.replace(/(<div class="field"><label for="f-b2b-file">(?:(?!<\/div>)[\s\S])*<\/div>)(?!\s*<div class="field"><label for="f-b2b-comment")/g,
    (m, a) => `${a}\n      ${comment('b2b', 3, 'Объект, этажность, особые условия')}`);
  return s;
}

function fixHeader(src) {
  return src.replace(/<header class="site-header">[\s\S]*?<\/header>/, (h) => h
    .replace(/<a class="logo"[\s\S]*?<\/a>(?=\s*<div class="header-meta">)/, LOGO)
    .replace(/<div class="header-msg">[\s\S]*?<\/div>(?=\s*<a class="header-phone")/, `<div class="header-msg">${msgLinks(22)}</div>`));
}

function fixFab(src) {
  return src
    .replace(/<a href="#" data-goal="click_tg">Telegram<\/a>/g, `<a href="#" data-goal="click_tg">${ICON_TG}Telegram</a>`)
    .replace(/<a href="#" data-goal="click_wa">WhatsApp<\/a>/g, `<a href="#" data-goal="click_wa">${ICON_WA}WhatsApp</a>`);
}

const pages = C.pages.map((p) => p.file);
for (const file of pages) {
  const path = resolve(PROTO, file);
  const before = readFileSync(path, 'utf8');
  let s = fixHeader(before);
  s = s.replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, FOOTER);
  s = fixFab(s);
  s = fixForms(s);
  if (s !== before) {
    writeFileSync(path, s);
    console.log(`обновлён ${file}`);
  }
}
