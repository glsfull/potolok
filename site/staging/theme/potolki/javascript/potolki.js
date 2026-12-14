// potolki: скрипт темы (задача #9, этап 2). Подключается в шапке как <script type="module">: старые
// браузеры его просто не выполнят — меню, формы и ссылки работают и без него (форма уходит обычным
// POST на api/np/lead и ведёт на «Спасибо»). Внешних запросов нет: только POST формы на свой домен.
//  - меню-бургер на телефоне;
//  - модальное окно заявки для кнопок .np-lead-open (data-form = zamer | callback | question);
//  - формы [data-np-lead]: маска телефона, время заполнения (ts), страница и utm-метки, отправка
//    без перезагрузки с ответом в самой форме;
//  - калькулятор на главной (#calc, [data-np-calc]) — тот же расчёт, что examples/calculator
//    (javascript/calculator.js — его копия, совпадение проверяет тест темы).
import { calculate, DEFAULT_PRICING } from './calculator.js';
import './search.js';
import './contacts.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const rub = (n) => `${Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ')} ₽`;

for (const scene of $$('[data-np-scene]')) {
  const mount = $('[data-np-scene-frame]', scene);
  scene.addEventListener('toggle', () => {
    if (!scene.open) {
      mount.replaceChildren();
    } else if (!mount.firstChild) {
      const frame = document.createElement('iframe');
      frame.title = 'Потолок в разрезе';
      const source = new URL('potolok-v-razreze/', document.baseURI);
      source.search = new URLSearchParams({ mode: '3d', embedded: '1' });
      for (const key of ['step', 'point', 'texture']) {
        if (scene.dataset[key]) source.searchParams.set(key, scene.dataset[key]);
      }
      if (!scene.dataset.step) source.hash = 'ceiling3d';
      frame.src = source.href;
      frame.loading = 'lazy';
      mount.append(frame);
    }
  });
}

// ---------- меню ----------
const burger = $('.np-burger');
const nav = $('#np-nav');
if (burger && nav) {
  burger.addEventListener('click', () => {
    const open = burger.getAttribute('aria-expanded') !== 'true';
    burger.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      burger.setAttribute('aria-expanded', 'false');
      nav.classList.remove('is-open');
      burger.focus();
    }
  });
}

// ---------- телефон ----------
// +7 (XXX) XXX-XX-XX; 8XXXXXXXXXX и 9XXXXXXXXX тоже понимаем. Окончательная проверка — на сервере.
export function formatPhone(raw) {
  let d = String(raw).replace(/\D/g, '');
  if (d === '') return '';
  if (d[0] === '8') d = `7${d.slice(1)}`;
  else if (d[0] === '9') d = `7${d}`;
  else if (d[0] !== '7') d = `7${d}`;
  d = d.slice(0, 11);
  const p = d.slice(1);
  let out = '+7';
  if (p.length) out += ` (${p.slice(0, 3)}`;
  if (p.length >= 3) out += ')';
  if (p.length > 3) out += ` ${p.slice(3, 6)}`;
  if (p.length > 6) out += `-${p.slice(6, 8)}`;
  if (p.length > 8) out += `-${p.slice(8, 10)}`;
  return out;
}
export const phoneOk = (v) => String(v).replace(/\D/g, '').length === 11;

// ---------- метки визита (страница, источник, utm) ----------
const params = new URLSearchParams(location.search);
const meta = { page_url: location.href.slice(0, 500), referrer: document.referrer.slice(0, 500) };
for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'yclid']) {
  if (params.get(k)) meta[k] = params.get(k).slice(0, 200);
}

function setHidden(form, name, value) {
  let input = form.elements.namedItem(name);
  if (!input) {
    input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    form.append(input);
  }
  input.value = value;
}

function showErrors(form, errors) {
  let first = null;
  for (const el of $$('[data-err]', form)) {
    const name = el.dataset.err;
    const msg = errors[name] || '';
    el.textContent = msg;
    const field = form.elements.namedItem(name);
    if (field && field.setAttribute) {
      if (msg) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
    if (msg && !first && field && field.focus) first = field;
  }
  if (first) first.focus();
}

function localCheck(form) {
  const errors = {};
  const phone = form.elements.namedItem('phone');
  if (!phone.value.trim()) errors.phone = 'Укажите телефон — перезвоним.';
  else if (!phoneOk(phone.value)) errors.phone = 'Проверьте номер: +7 и 10 цифр.';
  const consent = form.elements.namedItem('consent');
  if (consent && !consent.checked) errors.consent = 'Нужно согласие на обработку данных.';
  return errors;
}

function initForm(form) {
  const phone = form.elements.namedItem('phone');
  const status = $('.np-form__status', form);
  const button = $('button[type="submit"]', form);
  const stamp = () => {
    if (!form.elements.namedItem('ts').value) form.elements.namedItem('ts').value = String(Math.floor(Date.now() / 1000));
  };
  form.addEventListener('input', stamp, { once: true });
  form.addEventListener('focusin', stamp, { once: true });
  phone.addEventListener('focus', () => { if (!phone.value) phone.value = '+7 ('; });
  phone.addEventListener('blur', () => { if (phone.value.replace(/\D/g, '').length <= 1) phone.value = ''; });
  phone.addEventListener('input', () => {
    const atEnd = phone.selectionStart === phone.value.length;
    phone.value = formatPhone(phone.value);
    if (atEnd) phone.setSelectionRange(phone.value.length, phone.value.length);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    stamp();
    for (const [k, v] of Object.entries(meta)) setHidden(form, k, v);
    if (form.elements.namedItem('form_id').value === 'calc') fillCalcFields(form);
    status.textContent = '';
    status.className = 'np-form__status';
    const errors = localCheck(form);
    showErrors(form, errors);
    if (Object.keys(errors).length) return;

    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({ ok: false, message: 'Сервер не ответил. Позвоните нам, пожалуйста.' }));
      if (data.ok) {
        form.classList.add('is-sent');
        status.classList.add('is-ok');
        status.textContent = data.message || 'Спасибо! Перезвоним в рабочее время.';
        if (window.ym && window.np_ym_id) {
          const formId = form.elements.namedItem('form_id').value;
          if (formId === 'metro_zamer') {
            window.ym(window.np_ym_id, 'reachGoal', 'lead_zamer');
            window.ym(window.np_ym_id, 'reachGoal', 'metro_zamer');
          } else {
            window.ym(window.np_ym_id, 'reachGoal', `lead_${formId}`);
          }
        }
      } else {
        showErrors(form, data.errors || {});
        status.classList.add('is-err');
        status.textContent = data.message || 'Не получилось отправить заявку.';
      }
    } catch {
      status.classList.add('is-err');
      status.textContent = 'Нет связи с сервером. Позвоните нам: +7 (996) 977-18-43.';
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}
$$('form[data-np-lead]').forEach(initForm);

// ---------- модальное окно ----------
const dialog = $('#np-lead-dialog');
const DIALOG_TEXT = {
  zamer: ['Вызвать замерщика', 'Оставьте телефон — перезвоним, ответим на вопросы и договоримся о бесплатном замере.', 'Жду звонка'],
  callback: ['Перезвоните мне', 'Оставьте телефон — перезвоним в рабочее время: Пн–Пт 9:00–18:00.', 'Перезвоните мне'],
  question: ['Задать вопрос', 'Напишите вопрос в комментарии и оставьте телефон — ответим в рабочее время.', 'Отправить вопрос'],
};
if (dialog && typeof dialog.showModal === 'function') {
  const form = $('form[data-np-lead]', dialog);
  let opener = null;
  for (const link of $$('.np-lead-open')) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      opener = link;
      const kind = DIALOG_TEXT[link.dataset.form] ? link.dataset.form : 'zamer';
      const [title, text, submit] = DIALOG_TEXT[kind];
      $('.np-dialog__title', dialog).textContent = title;
      $('.np-dialog__text', dialog).textContent = text;
      $('button[type="submit"] span', form).textContent = submit;
      form.elements.namedItem('form_id').value = kind;
      dialog.showModal();
      form.elements.namedItem('phone').focus();
    });
  }
  const close = () => dialog.close();
  $$('[data-np-close]', dialog).forEach((b) => b.addEventListener('click', close));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => { if (opener) opener.focus(); });
}

// ---------- калькулятор ----------
const calcForm = $('[data-np-calc]');
let lastCalc = null;
let calcPricing = DEFAULT_PRICING;

function readCalc() {
  const f = calcForm.elements;
  const num = (name, def = 0) => {
    const v = parseFloat(String(f.namedItem(name).value).replace(',', '.'));
    return Number.isFinite(v) && v >= 0 ? v : def;
  };
  const input = {
    area: num('area'),
    canvas: f.namedItem('canvas').value,
    profile: f.namedItem('profile').value,
    wall: f.namedItem('wall').value,
    heightOver3m: f.namedItem('heightOver3m').checked,
    corners: Math.max(3, Math.round(num('corners', 4))),
    items: {
      spotLight: Math.round(num('spotLight')),
      chandelier: Math.round(num('chandelier')),
      pipe: Math.round(num('pipe')),
      lightLineM: num('lightLineM'),
      secondLevelM: num('secondLevelM'),
    },
  };
  const perimeter = num('perimeter', 0);
  if (perimeter > 0) input.perimeter = perimeter;
  return input;
}

function renderCalc() {
  const total = $('[data-np-calc-total]');
  const metaEl = $('[data-np-calc-meta]');
  const lines = $('[data-np-calc-lines]');
  const promo = $('[data-np-calc-promo]');
  const input = readCalc();
  lines.replaceChildren();
  promo.replaceChildren();
  promo.hidden = true;
  if (input.area < 1 || input.area > 500) {
    lastCalc = null;
    total.textContent = '—';
    metaEl.textContent = input.area > 500 ? 'Больше 500 м² — посчитаем индивидуально.' : 'Укажите площадь помещения';
    return;
  }
  let result;
  try {
    if (input.corners > 40 || input.perimeter > 400 || input.items.spotLight > 100 || input.items.chandelier > 20 ||
        input.items.pipe > 40 || input.items.lightLineM > 500 || input.items.secondLevelM > 500) {
      throw new RangeError();
    }
    result = calculate(input, calcPricing);
  } catch {
    lastCalc = null;
    total.textContent = '—';
    metaEl.textContent = 'Проверьте числа в полях.';
    return;
  }
  lastCalc = { input, result };
  total.textContent = `от ${rub(result.total)}`;
  const per = result.perimeterEstimated ? `периметр ≈ ${result.perimeter} м (для квадратной комнаты)` : `периметр ${result.perimeter} м`;
  metaEl.textContent = result.minOrderApplied
    ? `${input.area} м², ${per}. Смета меньше минимального заказа — ${rub(calcPricing.minOrder)}.`
    : `${input.area} м², ${per}. Точную смету посчитает замерщик.`;
  if (result.promotions?.length) {
    promo.hidden = false;
    const saving = Math.max(0, result.subtotal - result.total);
    const label = document.createElement('span');
    label.textContent = saving ? `Скидка ${rub(saving)} по акциям` : 'Действующие акции для расчёта';
    const list = document.createElement('ul');
    for (const record of result.promotions) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `akcii/${encodeURIComponent(record.slug)}/`;
      link.textContent = record.title;
      item.append(link);
      list.append(item);
    }
    promo.append(label, list);
  }
  for (const line of result.lines) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = `${line.title}${line.qty !== 1 ? ` × ${line.qty}` : ''}`;
    const sum = document.createElement('b');
    sum.textContent = rub(line.sum);
    li.append(name, sum);
    lines.append(li);
  }
}

function fillCalcFields(form) {
  if (!lastCalc) {
    for (const field of $$('input[type="hidden"][name^="calc_"]', form)) field.value = '';
    return;
  }
  const { input, result } = lastCalc;
  const values = {
    calc_type: input.canvas.toLowerCase(),
    calc_profile: input.profile.toLowerCase(),
    calc_wall: input.wall,
    calc_height_over_3m: input.heightOver3m ? '1' : '0',
    calc_area: input.area,
    calc_perimeter: result.perimeter,
    calc_perimeter_estimated: result.perimeterEstimated ? '1' : '0',
    calc_corners: input.corners,
    calc_lights: input.items.spotLight,
    calc_chandeliers: input.items.chandelier,
    calc_pipes: input.items.pipe,
    calc_light_line_m: input.items.lightLineM,
    calc_second_level_m: input.items.secondLevelM,
    calc_estimate: result.total,
  };
  for (const [k, v] of Object.entries(values)) setHidden(form, k, String(v));
}

if (calcForm) {
  const area = calcForm.elements.namedItem('area');
  const slider = $('.np-calc__range', calcForm);
  for (const name of ['canvas', 'profile', 'wall']) {
    const option = params.get(name);
    if (option && [...calcForm.querySelectorAll(`input[name="${name}"], select[name="${name}"] option`)].some(field => field.value === option)) {
      calcForm.elements.namedItem(name).value = option;
    }
  }
  const item = params.get('item');
  if (['spotLight', 'chandelier', 'pipe'].includes(item)) calcForm.elements.namedItem(item).value = '1';
  for (const name of ['area', 'perimeter', 'corners', 'spotLight', 'chandelier', 'pipe', 'lightLineM', 'secondLevelM']) {
    const field = calcForm.elements.namedItem(name);
    const value = params.get(name);
    if (value !== null && /^\d+(?:\.\d+)?$/.test(value) && Number(value) >= Number(field.min) && Number(value) <= Number(field.max)) {
      field.value = value;
    }
  }
  const high = params.get('heightOver3m');
  if (high === '0' || high === '1') calcForm.elements.namedItem('heightOver3m').checked = high === '1';
  if (area.value !== '') slider.value = area.value;
  slider.hidden = false;
  function updateCalc(event) {
    if (event.target === slider) area.value = slider.value;
    else if (event.target === area && area.value !== '') slider.value = area.value;
    renderCalc();
  }
  calcForm.addEventListener('input', updateCalc);
  calcForm.addEventListener('change', updateCalc);
  calcForm.addEventListener('submit', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && calcPricing.promotions?.length) renderCalc();
  });
  renderCalc();
  fetch('index.php?route=api/np/calculator', { headers: { Accept: 'application/json' } })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (data?.pricing) {
        calcPricing = data.pricing;
        for (const badge of $$('[data-np-canvas-price]', calcForm)) {
          const entry = calcPricing.canvas?.[badge.dataset.npCanvasPrice];
          if (entry?.tiers?.length) badge.textContent = `от ${rub(Math.min(...entry.tiers))}/м²`;
        }
        for (const option of $$('[data-np-profile-price]', calcForm)) {
          const price = calcPricing.profile?.[option.value]?.pricePerM;
          if (Number.isFinite(price)) option.textContent = `${option.dataset.npProfilePrice} — от ${rub(price)}/пог. м`;
        }
        const minimum = $('[data-np-min-order]');
        if (minimum) minimum.textContent = rub(calcPricing.minOrder);
        renderCalc();
      }
    })
    .catch(() => {});
}
