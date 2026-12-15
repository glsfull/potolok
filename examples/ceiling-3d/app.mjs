// Слой отображения прототипа np_ceiling3d. Три режима:
// • фото (по умолчанию, если у шагов есть photo): реальные фото комнаты, точки — на фото, при прокрутке шаги
//   сменяются плавным переходом между фото; без WebGL, поэтому прокрутка не тормозит;
// • 3D-схема (?mode=3d): комната на Three.js (room3d.mjs подгружается только здесь) — потолок в разрезе;
//   точки привязаны к 3D-координатам и в каждом кадре проецируются формулой камеры Three.js;
// • 2D (?mode=2d, а без фото — когда нет WebGL / reduced motion / мало памяти): постеры той же 3D-сцены.
// Логика — в scene.mjs, цены — из калькулятора (те же коды, что в oc_np_calc_price).
import {
  validateConfig, scrollProgress, stepIndex, cameraAt, stepCamera, cameraPose, projectPoint, hotspotPoints,
  hotspotsForStep, priceLabel, fallbackReason, createTracker, sectionOfStep, photoFrame, photoPoint, photoHotspots,
  KIND_LABELS, POSTER_ASPECT,
} from './scene.mjs';
import { DEFAULT_PRICING } from '../calculator/calculator.mjs';

const $ = (id) => document.getElementById(id);
const storefront = document.body.hasAttribute('data-storefront');
const params = new URLSearchParams(location.search);
const embedded = storefront && params.get('embedded') === '1';
document.documentElement.classList.toggle('is-embedded', embedded);
let pricing = DEFAULT_PRICING;
const calculatorHref = storefront ? '../index.php?route=common/home#calc' : '/kalkulyator/';
const measurementHref = storefront ? '../index.php?route=common/home#zamer' : '#zamer';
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
  if (embedded && window.parent !== window) window.parent.postMessage({ goal, params }, location.origin);
  else if (typeof window.ym === 'function') window.ym(window.YM_COUNTER, 'reachGoal', goal, params);
});

const configRequest = fetch(new URL('./scene-config.json', import.meta.url)).then((response) => response.json());
const sceneRequest = storefront ? loadStorefrontScene() : null;
let cfg = await configRequest;
const storefrontScene = await sceneRequest;
if (storefrontScene?.pricing) {
  const overrides = new Map((storefrontScene.hotspots || []).map((point) => [point.code, point]));
  const hotspots = cfg.hotspots.map((point) => {
    const saved = overrides.get(point.code);
    if (!saved) return point;
    return { ...point, title: saved.title || point.title, text: saved.text || point.text,
      left: Number(saved.pos_left), top: Number(saved.pos_top), priceCode: saved.price_code };
  });
  const configured = { ...cfg, hotspots };
  if (!validateConfig(configured, storefrontScene.pricing).length) {
    cfg = configured;
    pricing = storefrontScene.pricing;
  }
}
const errors = validateConfig(cfg, pricing);
if (errors.length) {
  document.body.insertAdjacentHTML('afterbegin', `<pre role="alert">Ошибки конфигурации:\n${errors.join('\n')}</pre>`);
  throw new Error(errors.join('; '));
}

const posterStep = cfg.steps.find((s) => s.id === params.get('poster'));
const entryStep = cfg.steps.find((s) => s.id === params.get('step') || location.hash === `#step-${s.id}`);
const entryPoint = cfg.hotspots.find((h) => h.code === params.get('point') && h.steps.includes(entryStep?.id));
const posterUrl = (id) => new URL(`./posters/${id}.webp`, import.meta.url).href;
async function loadStorefrontScene() {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch('../index.php?route=api/np/calculator&view=scene', {
      headers: { Accept: 'application/json' }, signal: controller.signal,
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(deadline);
  }
}
const getWebgl = () => {
  try {
    return document.createElement('canvas').getContext('webgl2', {
      alpha: false, antialias: false, powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }
};
const mode = params.get('mode');
// Фото-режим — по умолчанию, когда у шагов есть фото (validateConfig требует фото у всех шагов или ни у одного).
const photoMode = !posterStep && !mode && cfg.steps.every((s) => s.photo);
const baseFallback = posterStep || photoMode ? null : fallbackReason({
  forced2d: mode === '2d',
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  deviceMemory: navigator.deviceMemory,
});
const workerMode = storefront && innerWidth <= 760 && typeof Worker !== 'undefined'
  && typeof OffscreenCanvas !== 'undefined' && typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';
let webgl = posterStep || photoMode || baseFallback || workerMode ? null : getWebgl();
const reason = baseFallback || (!posterStep && !photoMode && !workerMode && !webgl ? 'no-3d' : null);

let lastFocused = null;
let selectedPoint = entryPoint;
let texture = 'matte';
let room = null;

function calculatorFor(h) {
  const [group, code] = (h?.priceCode || '').split('.');
  const url = new URL(calculatorHref, location.href);
  if (group === 'canvas') url.searchParams.set('canvas', h.code === 'canvas' ? texture : code);
  if (['profile', 'wall'].includes(group)) url.searchParams.set(group, code);
  if (group === 'items' && ['spotLight', 'chandelier', 'pipe'].includes(code)) url.searchParams.set('item', code);
  return url.href;
}

function updateCalculatorLinks() {
  if (!storefront) return;
  for (const link of document.querySelectorAll('[data-scene-calc]')) link.href = calculatorFor(selectedPoint);
}

function cardPriceCode(h) {
  return h.code === 'canvas' && h.priceCode?.startsWith('canvas.') ? `canvas.${texture}` : h.priceCode;
}

// ---------- Точки ----------
/** Кнопки точки — по одной на каждое положение (по умолчанию — основное + копии в 3D; в фото-режиме — места на фото). */
function hotspotButtons(h, positions = [[h.left, h.top], ...(h.copies || [])]) {
  return positions.map((_, i) => {
    const b = el('button', `hs hs--${h.kind}`, { type: 'button', 'aria-label': h.title, 'data-code': h.code, 'data-i': String(i) });
    b.classList.toggle('is-featured', h === entryPoint);
    const label = el('span', 'hs__label', { 'aria-hidden': 'true' });
    label.textContent = h.title;
    b.append(el('span', 'ring'), label);
    b.addEventListener('click', () => openCard(h, b));
    return b;
  });
}
function placeButton(b, pt, view) {
  const on = Boolean(pt?.visible);
  const hidden = String(!on);
  if (b.getAttribute('aria-hidden') !== hidden) {
    b.classList.toggle('is-off', !on);
    b.tabIndex = on ? 0 : -1;
    b.setAttribute('aria-hidden', hidden);
  }
  if (!on) return;
  if (view) {
    b.style.transform = `translate(${pt.left * view.width / 100}px, ${pt.top * view.height / 100}px)`;
  } else {
    b.style.left = `${pt.left}%`;
    b.style.top = `${pt.top}%`;
  }
  b.style.zIndex = String(1000 - Math.round((pt.depth || 0) * 100));
  b.classList.toggle('is-left', pt.left > 70); // подпись не уходит за правый край
}

// ---------- Карточка ----------
function openCard(h, from) {
  lastFocused = from;
  selectedPoint = h;
  $('cardKind').textContent = KIND_LABELS[h.kind];
  $('cardTitle').textContent = h.title;
  $('cardText').textContent = h.text;
  $('cardPrice').textContent = priceLabel(pricing, cardPriceCode(h));
  $('cardMore').href = h.storefrontUrl ?? h.url;
  if (storefront) {
    updateCalculatorLinks();
    $('cardCalc').textContent = 'Рассчитать потолок';
  } else {
    $('cardCalc').href = `/kalkulyator/?node=${encodeURIComponent(h.code)}`;
  }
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

function addPointList(card) {
  const list = el('details', 'step__more');
  list.append(el('summary'), el('ul', 'step__chips'));
  card.querySelector('.step__card > p:not(.step__no)').after(list);
  return list;
}

function showPointList(list, points, label) {
  list.hidden = !points.length;
  list.querySelector('summary').textContent = `${label} (${points.length})`;
  list.querySelector('ul').replaceChildren(...points.map((point) => {
    const item = el('li');
    const button = el('button', `chip chip--${point.kind}`, { type: 'button', 'data-code': point.code });
    button.textContent = point.title;
    button.addEventListener('click', () => openCard(point, button));
    item.append(button);
    return item;
  }));
}

// ---------- Тексты шагов (обычный HTML — индексируется) ----------
const stepsBox = $('steps');
const stepNodes = cfg.steps.map((s, i) => {
  const art = el('article', 'step', { 'data-step': s.id, id: `step-${s.id}` });
  const last = i === cfg.steps.length - 1;
  art.innerHTML = `<div class="step__card">
      <p class="step__no">${i + 1} / ${cfg.steps.length}</p>
      <h2></h2><p></p>
      ${last ? `<div class="step__cta"><a class="btn" data-scene-calc href="${calculatorHref}">Рассчитать мой потолок</a><a class="btn btn--ghost" href="${measurementHref}">Вызвать замерщика</a></div>` : ''}
    </div><div class="step__flat"></div>`;
  art.querySelector('h2').textContent = s.title;
  art.querySelector('.step__card > p:not(.step__no)').textContent = photoMode && s.photo.text ? s.photo.text : s.text;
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
  $('texturePrice').textContent = `${cfg.film}, ${priceLabel(pricing, `canvas.${t}`)}`;
  room?.setTexture(t);
  onTexture(t);
  updateCalculatorLinks();
  if (selectedPoint?.code === 'canvas' && !$('card').hidden) {
    $('cardPrice').textContent = priceLabel(pricing, cardPriceCode(selectedPoint));
  }
}
let onTexture = () => {};
$('textures').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTexture(b.dataset.texture); });
const initialTexture = params.get('texture');
setTexture(['matte', 'satin', 'glossy'].includes(initialTexture) ? initialTexture : 'matte');

// ---------- Прокрутка по шагам (фото и 3D): по экрану на шаг ----------
/** Высота секции — по экрану на шаг; карточка шага k по центру экрана в середине его отрезка ((k + 0,5) / n). */
function scrollLayout(section) {
  const n = cfg.steps.length;
  section.style.height = `${n * 100}vh`;
  stepsBox.style.paddingTop = '50vh';
  for (const node of stepNodes) node.style.height = `${((n - 1) * 100) / n}vh`;
}
/** Открывает шаг из ссылки посадочной страницы или фото-режима. */
function scrollToEntryStep(section) {
  const k = cfg.steps.indexOf(entryStep);
  if (k < 0) return;
  const run = section.offsetHeight - innerHeight;
  scrollTo({ top: section.offsetTop + (run * (k + 0.5)) / cfg.steps.length, behavior: 'instant' });
}
/** Шаг по прокрутке, только когда секция на экране; onStep(i) — при смене шага, onProgress(p) — при изменении прокрутки. */
function watchScroll(section, { onStep, onProgress = () => {}, onVisibility = () => {} }) {
  const n = cfg.steps.length;
  let current = -1;
  let progress;
  const update = () => {
    const rect = section.getBoundingClientRect();
    const p = scrollProgress(rect.top, rect.height, innerHeight);
    if (p !== progress) {
      progress = p;
      onProgress(p);
    }
    const i = stepIndex(p, n);
    if (i === current) return;
    current = i;
    document.documentElement.dataset.step = cfg.steps[i].id; // для автотестов и скриншотов
    stepNodes.forEach((node, k) => {
      node.classList.toggle('is-active', k === i);
      node.inert = k !== i;
    });
    dots.forEach((d, k) => d.classList.toggle('is-active', k === i));
    const showTextures = cfg.steps[i].id === 'canvas';
    $('textures').classList.toggle('is-visible', showTextures);
    $('textures').inert = !showTextures;
    onStep(i);
    tracker.step(i, n);
  };
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  };
  let visible = false;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    onVisibility(visible);
    if (visible) onScroll();
  }).observe(section);
  addEventListener('scroll', () => { if (visible) onScroll(); }, { passive: true });
  return { update, onScroll, current: () => current };
}

// ---------- Фото-режим: реальные фото комнаты, точки на фото ----------
// Фото шага лежит в рамке (на компьютере — справа от карточки, на телефоне — над ней) по «cover» × zoom с точкой
// focus в центре (photoFrame). Точки, которые на этом экране не попали в кадр, и точки без места на фото — списком
// «Ещё на этом шаге» в карточке. При прокрутке меняются только классы — ни WebGL, ни пересчёта в каждом кадре.
function startPhoto() {
  document.documentElement.classList.add('is-photo');
  document.documentElement.dataset.mode = 'photo';
  const section = $('ceiling3d');
  const stage = section.querySelector('.c3d__stage');
  const box = el('div', 'c3d__photo', { id: 'photo' });
  stage.prepend(box);
  box.append($('textures'));
  scrollLayout(section);

  const photoUrl = (src) => new URL(`./${src}`, import.meta.url).href;
  const layers = cfg.steps.map((s, i) => {
    const layer = el('div', 'ph', { 'data-step': s.id, role: 'group', 'aria-label': `${s.title}: точки на фото` });
    const img = el('img', 'ph__img', {
      src: photoUrl(s.photo.src), alt: s.photo.alt, width: String(s.photo.width), height: String(s.photo.height),
      loading: i < 2 ? 'eager' : 'lazy', decoding: 'async',
    });
    const { placed, rest } = photoHotspots(cfg, s);
    const spots = placed.map(({ h, spots: pos }) => ({ h, pos, buttons: hotspotButtons(h, pos) }));
    layer.append(img, ...spots.flatMap((x) => x.buttons));
    box.append(layer);

    // Карточка шага: список точек вне кадра и — для узлов в разрезе — ссылка на 3D-схему.
    const card = stepNodes[i].querySelector('.step__card');
    const more = addPointList(card);
    if (sectionOfStep(s)) {
      const a = el('a', 'step__scheme', { href: `?mode=3d#step-${s.id}` });
      a.innerHTML = `<img src="${posterUrl(s.id)}" width="96" height="60" alt="" loading="lazy" decoding="async"><span>Узел в разрезе — <b>3D-схема</b></span>`;
      more.after(a);
    }
    return { s, layer, img, spots, rest, more };
  });

  // Пример фактуры на шаге «Полотно»: фото комнаты с матовым, сатиновым или глянцевым потолком.
  const texStep = cfg.steps.findIndex((s) => s.photo.textures);
  if (texStep >= 0) {
    const fig = el('figure', 'c3d__swatch');
    fig.innerHTML = '<img alt="" decoding="async"><figcaption></figcaption>';
    layers[texStep].layer.append(fig);
    const names = { matte: 'матовый', satin: 'сатиновый', glossy: 'глянцевый' };
    onTexture = (t) => {
      const img = fig.querySelector('img');
      img.src = photoUrl(cfg.steps[texStep].photo.textures[t]);
      img.alt = `Пример: ${names[t]} натяжной потолок в комнате`;
      fig.querySelector('figcaption').textContent = `Пример: ${names[t]} потолок`;
    };
    onTexture(texture);
  }

  // Рамка фото и точки — только при изменении размера окна (и один раз при старте).
  const layout = () => {
    const mobile = innerWidth <= 760;
    if (mobile) {
      // Фото — над карточкой шага: высота по самой высокой карточке, но не меньше 38 % экрана.
      const cards = stepNodes.map((node) => node.querySelector('.step__card').offsetHeight);
      const free = innerHeight - Math.max(...cards) - innerHeight * 0.05 - 12;
      box.style.height = `${Math.round(clamp(free, innerHeight * 0.38, innerHeight * 0.6))}px`;
    } else box.style.height = '';
    const r = box.getBoundingClientRect();
    const size = { w: r.width, h: r.height };
    for (const L of layers) {
      const f = photoFrame(size, L.s.photo);
      Object.assign(L.img.style, { left: `${f.left}px`, top: `${f.top}px`, width: `${f.width}px`, height: `${f.height}px` });
      const off = [];
      for (const { h, pos, buttons } of L.spots) {
        const pts = pos.map((pt) => photoPoint(size, f, pt));
        buttons.forEach((b, k) => placeButton(b, pts[k]));
        if (!pts.some((pt) => pt.visible)) off.push(h);
      }
      showPointList(L.more, [...off, ...L.rest], 'Ещё на этом шаге');
    }
  };

  const scroll = watchScroll(section, {
    onStep: (i) => layers.forEach((L, k) => {
      L.layer.classList.toggle('is-active', k === i);
      L.layer.inert = k !== i; // точки неактивных фото не ловят Tab
    }),
  });
  let resizeQueued = false;
  addEventListener('resize', () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; layout(); scroll.onScroll(); });
  });
  layout();
  scrollToEntryStep(section);
  scroll.update();
}

// ---------- 2D-вариант: постер шага (снят с той же 3D-сцены) и те же точки поверх ----------
function start2d(why) {
  document.documentElement.classList.add('is-2d');
  document.documentElement.dataset.mode = '2d';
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
    const points = hotspotsForStep(cfg, s.id);
    showPointList(addPointList(node.querySelector('.step__card')), points, 'Все точки шага');
    for (const h of points) {
      const pts = hotspotPoints(cfg.room, h, cam.explode);
      hotspotButtons(h).forEach((b, k) => {
        placeButton(b, projectPoint(pose, view, pts[k]));
        layer.append(b);
      });
    }
    fig.append(img, layer);
    node.querySelector('.step__flat').replaceChildren(fig);
  });
  if (entryStep) scrollTo({ top: document.getElementById(`step-${entryStep.id}`).offsetTop, behavior: 'instant' });
}

// ---------- 3D-вариант ----------
async function createWorkerRoom(viewport, onFrame, onMoving) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const size = () => [viewport.clientWidth, viewport.clientHeight];
  [canvas.width, canvas.height] = size();
  const surface = canvas.transferControlToOffscreen();
  const worker = new Worker(new URL('./room-worker.mjs', import.meta.url), { type: 'module' });
  let view;
  let painted;
  const firstFrame = new Promise(resolve => { painted = resolve; });
  try {
    await new Promise((resolve, reject) => {
      worker.onerror = reject;
      worker.onmessage = ({ data }) => {
        if (data.unavailable) reject(new Error('Worker unavailable'));
        if (data.ready) resolve();
        if (data.view) {
          view = data.view;
          onFrame(view);
          painted();
        }
        if ('moving' in data) onMoving(data.moving);
      };
      worker.postMessage({ init: true, canvas: surface, cfg, size: size() }, [surface]);
    });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  worker.onerror = () => {
    worker.terminate();
    const fallback = new URL(location.href);
    fallback.searchParams.set('mode', '2d');
    location.replace(fallback);
  };
  canvas.dataset.renderer = 'worker';
  viewport.append(canvas);
  const call = method => (...args) => worker.postMessage({ method, args });
  return {
    firstFrame, get view() { return view; },
    setActive: call('setActive'), setLayout: call('setLayout'), setTarget: call('setTarget'),
    setTexture: call('setTexture'), resize: () => call('resize')(size()),
  };
}

async function start3d() {
  const section = $('ceiling3d');
  const viewport = $('viewport');
  const layer = $('hotspots');
  const poster = $('poster');
  poster.src = posterUrl(entryStep?.id ?? cfg.steps[0].id);
  poster.hidden = false;

  scrollLayout(section);

  const buttons = new Map(); // code → { h, list }
  for (const h of cfg.hotspots) {
    const list = hotspotButtons(h);
    for (const button of list) placeButton(button, null);
    layer.append(...list);
    buttons.set(h.code, { h, list });
  }
  let active = new Set();
  const onFrame = (view) => {
    for (const { h, list } of buttons.values()) {
      const on = active.has(h.code);
      const pts = on ? hotspotPoints(cfg.room, h, view.explode) : [];
      list.forEach((b, k) => placeButton(b, on ? projectPoint(view.pose, view, pts[k]) : null, view));
    }
  };

  const onMoving = moving => { document.documentElement.dataset.moving = String(moving); };
  if (workerMode) {
    try {
      room = await createWorkerRoom(viewport, onFrame, onMoving);
    } catch {
      webgl = getWebgl();
    }
  }
  try {
    if (!room) {
      if (!webgl) throw new Error('WebGL unavailable');
      const { createRoom3d } = await import('./room3d.mjs');
      const mobile = innerWidth <= 760;
      const compact = storefront && mobile;
      room = await createRoom3d(viewport, cfg, {
        context: webgl, compact, onFrame, onMoving,
        maxPixelRatio: compact ? 1 : mobile ? 1.5 : 1.75,
      });
    }
  } catch (err) {
    console.warn('3D-сцена недоступна, показываем 2D:', err);
    room = null;
    webgl?.getExtension('WEBGL_lose_context')?.loseContext();
    viewport.querySelector('canvas')?.remove();
    layer.replaceChildren();
    poster.hidden = true;
    start2d(webgl ? 'load-error' : 'no-3d');
    return;
  }
  room.setTexture(texture);
  cfg.steps.forEach((step, index) => {
    const card = stepNodes[index].querySelector('.step__card');
    showPointList(addPointList(card), hotspotsForStep(cfg, step.id), 'Все точки шага');
  });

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

  // Рендер только когда секция на экране и камера движется: в покое requestAnimationFrame не крутится.
  let immediate = true;
  let visible = true;
  const syncRendering = () => room.setActive(visible && !document.hidden);
  const scroll = watchScroll(section, {
    onProgress: (p) => { room.setTarget(cameraAt(cfg.steps, p), immediate); },
    onVisibility: (onscreen) => {
      visible = onscreen;
      syncRendering();
    },
    onStep: (i) => {
      active = new Set(hotspotsForStep(cfg, cfg.steps[i].id).map((h) => h.code));
      if (room.view) onFrame(room.view);
    },
  });
  document.addEventListener('visibilitychange', syncRendering);
  addEventListener('resize', () => { room.resize(); layout(); scroll.onScroll(); });
  layout();
  scrollToEntryStep(section);
  scroll.update();
  immediate = false;
  if (room.firstFrame) await room.firstFrame;
  viewport.classList.add('is-ready');
  document.documentElement.dataset.mode = '3d';
  poster.hidden = true;
}

// ---------- Постер шага для 2D-варианта (?poster=<id>): тот же кадр, что и в 2D, — 1280×800 без сдвига ----------
async function makePoster(step) {
  document.documentElement.classList.add('is-poster');
  const { createRoom3d } = await import('./room3d.mjs');
  const r = await createRoom3d($('viewport'), cfg, { size: [1280, 800] });
  r.setTexture(params.get('texture') || 'matte');
  r.setTarget(stepCamera(step), true);
  window.__poster = r.snapshot('image/webp', 0.82);
}

if (posterStep) await makePoster(posterStep);
else if (photoMode) startPhoto();
else if (reason) start2d(reason);
else await start3d();
if (embedded) {
  for (const link of document.querySelectorAll('a[href^="../"], [data-scene-calc]')) link.target = '_top';
  $('cardMore').target = '_top';
  $('cardCalc').target = '_top';
}
document.documentElement.dataset.ready = 'true';
