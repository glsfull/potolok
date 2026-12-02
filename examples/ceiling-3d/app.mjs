// Слой отображения прототипа np_ceiling3d: 3D-комната на Three.js (room3d.mjs, подгружается только в 3D-режиме)
// + 2D-вариант на постерах. Логика — в scene.mjs, цены — из калькулятора (те же коды, что в oc_np_calc_price).
// Точки привязаны к 3D-координатам: в каждом кадре проецируются на экран той же формулой, что у камеры Three.js.
import {
  validateConfig, scrollProgress, stepIndex, cameraAt, stepCamera, cameraPose, projectPoint, hotspotPoints,
  hotspotsForStep, priceLabel, fallbackReason, createTracker, KIND_LABELS, POSTER_ASPECT,
} from './scene.mjs';
import { DEFAULT_PRICING } from '../calculator/calculator.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, attrs = {}) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Цели Метрики: в продакшене ym(COUNTER, 'reachGoal', goal, params); в прототипе — ещё и журнал для тестов.
window.__ceiling3dEvents = [];
const tracker = createTracker((goal, params) => {
  window.__ceiling3dEvents.push({ goal, params });
  if (typeof window.ym === 'function') window.ym(window.YM_COUNTER, 'reachGoal', goal, params);
});

const cfg = await (await fetch(new URL('./scene-config.json', import.meta.url))).json();
const errors = validateConfig(cfg, DEFAULT_PRICING);
if (errors.length) {
  document.body.insertAdjacentHTML('afterbegin', `<pre role="alert">Ошибки конфигурации:\n${errors.join('\n')}</pre>`);
  throw new Error(errors.join('; '));
}

const params = new URLSearchParams(location.search);
const posterStep = cfg.steps.find((s) => s.id === params.get('poster'));
const posterUrl = (id) => new URL(`./posters/${id}.webp`, import.meta.url).href;
const hasWebgl = () => {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
};
const reason = params.get('mode') === '3d' || posterStep ? null : fallbackReason({
  forced2d: params.get('mode') === '2d',
  supports3d: hasWebgl(),
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  deviceMemory: navigator.deviceMemory,
});

let lastFocused = null;
let texture = 'matte';
let room = null;

// ---------- Точки ----------
/** Кнопки точки — по одной на каждое положение (основное + копии). */
function hotspotButtons(h) {
  return [[h.left, h.top], ...(h.copies || [])].map((_, i) => {
    const b = el('button', `hs hs--${h.kind}`, { type: 'button', 'aria-label': h.title, 'data-code': h.code, 'data-i': String(i) });
    const label = el('span', 'hs__label', { 'aria-hidden': 'true' });
    label.textContent = h.title;
    b.append(el('span', 'ring'), label);
    b.addEventListener('click', () => openCard(h, b));
    return b;
  });
}
function placeButton(b, pt) {
  const on = pt && pt.visible;
  b.classList.toggle('is-off', !on);
  b.tabIndex = on ? 0 : -1;
  b.setAttribute('aria-hidden', on ? 'false' : 'true');
  if (!on) return;
  b.style.left = `${pt.left}%`;
  b.style.top = `${pt.top}%`;
  b.style.zIndex = String(1000 - Math.round(pt.depth * 100));
  b.classList.toggle('is-left', pt.left > 70); // подпись не уходит за правый край
}

// ---------- Карточка ----------
function openCard(h, from) {
  lastFocused = from;
  $('cardKind').textContent = KIND_LABELS[h.kind];
  $('cardTitle').textContent = h.title;
  $('cardText').textContent = h.text;
  $('cardPrice').textContent = priceLabel(DEFAULT_PRICING, h.priceCode);
  $('cardMore').href = h.url;
  $('cardCalc').href = `/kalkulyator/?node=${encodeURIComponent(h.code)}`;
  $('card').hidden = false;
  $('card').dataset.code = h.code;
  $('cardClose').focus({ preventScroll: true });
  tracker.hotspot(h.code);
}
function closeCard() {
  $('card').hidden = true;
  if (lastFocused) lastFocused.focus({ preventScroll: true });
}
$('cardClose').addEventListener('click', closeCard);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('card').hidden) closeCard(); });

// ---------- Тексты шагов (обычный HTML — индексируется) ----------
const stepsBox = $('steps');
const stepNodes = cfg.steps.map((s, i) => {
  const art = el('article', 'step', { 'data-step': s.id, id: `step-${s.id}` });
  const last = i === cfg.steps.length - 1;
  art.innerHTML = `<div class="step__card">
      <p class="step__no">${i + 1} / ${cfg.steps.length}</p>
      <h2></h2><p></p>
      ${last ? '<div class="step__cta"><a class="btn" href="/kalkulyator/">Рассчитать мой потолок</a><a class="btn btn--ghost" href="#zamer">Вызвать замерщика</a></div>' : ''}
    </div><div class="step__flat"></div>`;
  art.querySelector('h2').textContent = s.title;
  art.querySelector('.step__card > p:not(.step__no)').textContent = s.text;
  stepsBox.append(art);
  return art;
});
const dots = cfg.steps.map((s) => {
  const li = el('li', '', { title: s.title });
  $('dots').append(li);
  return li;
});

// ---------- Фактуры ----------
function setTexture(t) {
  texture = t;
  for (const b of $('textures').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.texture === t));
  $('texturePrice').textContent = `${cfg.film}, ${priceLabel(DEFAULT_PRICING, `canvas.${t}`)}`;
  room?.setTexture(t);
}
$('textures').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTexture(b.dataset.texture); });
setTexture('matte');

// ---------- 2D-вариант: постер шага (снят с той же 3D-сцены) и те же точки поверх ----------
function start2d(why) {
  document.documentElement.classList.add('is-2d');
  tracker.fallback(why);
  const section = $('ceiling3d');
  section.style.height = '';
  stepsBox.style.paddingTop = '';
  cfg.steps.forEach((s, i) => {
    const node = stepNodes[i];
    node.style.height = '';
    node.classList.add('is-active');
    const fig = el('figure', 'flat');
    const img = el('img', 'flat__img', { src: posterUrl(s.id), width: '1280', height: '800', alt: `${s.title}: иллюстрация шага`, loading: i ? 'lazy' : 'eager', decoding: 'async' });
    const layer = el('div', 'hs-layer');
    const cam = stepCamera(s);
    const view = { fov: cam.fov, aspect: POSTER_ASPECT, shiftX: 0, shiftY: 0 };
    const pose = cameraPose(cam);
    for (const h of hotspotsForStep(cfg, s.id)) {
      const pts = hotspotPoints(cfg.room, h, cam.explode);
      hotspotButtons(h).forEach((b, k) => {
        placeButton(b, projectPoint(pose, view, pts[k]));
        layer.append(b);
      });
    }
    fig.append(img, layer);
    node.querySelector('.step__flat').replaceChildren(fig);
  });
}

// ---------- 3D-вариант ----------
async function start3d() {
  const section = $('ceiling3d');
  const viewport = $('viewport');
  const layer = $('hotspots');
  const n = cfg.steps.length;
  const poster = $('poster');
  poster.src = posterUrl(cfg.steps[0].id);
  poster.hidden = false;

  // Высота секции: по экрану на шаг; карточка шага k по центру экрана в середине его отрезка ((k + 0,5) / n).
  section.style.height = `${n * 100}vh`;
  stepsBox.style.paddingTop = '50vh';
  for (const node of stepNodes) node.style.height = `${((n - 1) * 100) / n}vh`;

  const buttons = new Map(); // code → { h, list }
  for (const h of cfg.hotspots) {
    const list = hotspotButtons(h);
    layer.append(...list);
    buttons.set(h.code, { h, list });
  }
  let current = -1;
  let active = new Set();
  const onFrame = (view) => {
    for (const { h, list } of buttons.values()) {
      const on = active.has(h.code);
      const pts = on ? hotspotPoints(cfg.room, h, view.explode) : [];
      list.forEach((b, k) => placeButton(b, on ? projectPoint(view.pose, view, pts[k]) : null));
    }
  };

  let mod;
  try {
    mod = await import('./room3d.mjs');
    room = mod.createRoom3d(viewport, cfg, {
      onFrame,
      onMoving: (m) => { document.documentElement.dataset.moving = String(m); }, // для автотестов и скриншотов
      maxPixelRatio: innerWidth <= 760 ? 1.5 : 1.75,
    });
  } catch (err) {
    console.warn('3D-сцена недоступна, показываем 2D:', err);
    room = null;
    viewport.querySelector('canvas')?.remove();
    layer.replaceChildren();
    poster.hidden = true;
    start2d('load-error');
    return;
  }
  room.setTexture(texture);

  // Сдвиг кадра: на компьютере сцена смещается вправо от карточки шага, на телефоне — вверх над ней.
  const layout = () => {
    const mobile = innerWidth <= 760;
    if (mobile) {
      const hs = stepNodes.map((s) => s.querySelector('.step__card').offsetHeight);
      room.setLayout({ shiftX: 0, shiftY: -clamp((Math.max(...hs) / innerHeight) * 0.5, 0, 0.22) });
    } else {
      const card = stepNodes[0].querySelector('.step__card').getBoundingClientRect();
      room.setLayout({ shiftX: clamp((card.right / innerWidth) * 0.45, 0, 0.18), shiftY: 0 });
    }
  };

  const update = (immediate = false) => {
    const rect = section.getBoundingClientRect();
    const p = scrollProgress(rect.top, rect.height, innerHeight);
    room.setTarget(cameraAt(cfg.steps, p), immediate);
    const i = stepIndex(p, n);
    if (i === current) return;
    current = i;
    const s = cfg.steps[i];
    document.documentElement.dataset.step = s.id; // для автотестов и скриншотов
    active = new Set(hotspotsForStep(cfg, s.id).map((h) => h.code));
    stepNodes.forEach((node, k) => node.classList.toggle('is-active', k === i));
    dots.forEach((d, k) => d.classList.toggle('is-active', k === i));
    $('textures').classList.toggle('is-visible', s.id === 'canvas');
    if (room.view) onFrame(room.view);
    tracker.step(i, n);
  };
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  };
  // Рендер только когда секция на экране и камера движется: в покое requestAnimationFrame не крутится.
  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) onScroll(); }).observe(section);
  addEventListener('scroll', () => { if (visible) onScroll(); }, { passive: true });
  addEventListener('resize', () => { room.resize(); layout(); onScroll(); });
  layout();
  update(true);
  viewport.classList.add('is-ready');
  poster.hidden = true;
}

// ---------- Постер шага для 2D-варианта (?poster=<id>): тот же кадр, что и в 2D, — 1280×800 без сдвига ----------
async function makePoster(step) {
  document.documentElement.classList.add('is-poster');
  const { createRoom3d } = await import('./room3d.mjs');
  const r = createRoom3d($('viewport'), cfg, { size: [1280, 800] });
  r.setTexture(params.get('texture') || 'matte');
  r.setTarget(stepCamera(step), true);
  window.__poster = r.snapshot('image/webp', 0.82);
}

if (posterStep) await makePoster(posterStep);
else if (reason) start2d(reason);
else await start3d();
document.documentElement.dataset.ready = 'true';
