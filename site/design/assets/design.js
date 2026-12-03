/* Движение и интерактив макетов этапа 3 (F3, задача #19; ТЗ 2.6.12, motion-спека site/design/motion.html).
   Работает поверх site/prototypes/assets/proto.js: формы, цели, калькулятор и метро — оттуда.
   Правила: только transform и opacity, ≤ 400 мс, параллакс ≤ 10 %, при prefers-reduced-motion — без движения.
   Без зависимостей и внешних запросов. */
(function () {
  'use strict';
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var reduced = function () { return mq.matches || document.documentElement.hasAttribute('data-static'); };
  var MAX_MS = 400;

  // M2. Появление при прокрутке: opacity + translateY(16px), 320 мс, один раз.
  var REVEAL = '.sec-head, .sec .grid > *, .steps > li, .facts > *, .faq details, .split > *, .tryon, .texture-demo, .before-after';
  if (!reduced() && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('js-reveal');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add('is-in');
        io.unobserve(en.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    $$(REVEAL).forEach(function (el, i) {
      if (el.closest('.hero, dialog, .calc-result')) return;
      el.classList.add('reveal');
      // ступенька 40 мс внутри сетки, не больше 2 шагов: 320 + 80 = 400 мс (было % 4 — 320 + 120 = 440 мс > 400,
      // нашла experiments/check_motion_props.mjs)
      var idx = Array.prototype.indexOf.call(el.parentNode.children, el) % 3;
      el.style.transitionDelay = (idx * 40) + 'ms';
      io.observe(el);
    });
  }

  // M5. Счётчик цены: proto.js пишет «≈ N ₽» в [data-calc-total], здесь число «докручивается» за 400 мс.
  var fmt = function (n) { return '≈ ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽'; };
  var num = function (s) { var d = String(s).replace(/[^\d]/g, ''); return d ? parseInt(d, 10) : NaN; };
  $$('[data-calc-total]').forEach(function (el) {
    var shown = num(el.textContent);
    var written = el.textContent;
    var raf = 0;
    var live = el.closest('[aria-live]'); // пока число бежит, диктор молчит: итог прочитается один раз
    var mo = new MutationObserver(function () {
      if (el.textContent === written) return;
      var target = num(el.textContent);
      if (isNaN(target) || isNaN(shown) || reduced()) { shown = target; written = el.textContent; return; }
      var from = shown;
      var t0 = performance.now();
      cancelAnimationFrame(raf);
      el.classList.remove('is-counting');
      void el.offsetWidth;
      el.classList.add('is-counting');
      if (live) live.setAttribute('aria-busy', 'true');
      var step = function (t) {
        var k = Math.min(1, (t - t0) / MAX_MS);
        var e = 1 - Math.pow(1 - k, 3);
        shown = from + (target - from) * e;
        written = fmt(k < 1 ? shown : target);
        el.textContent = written;
        if (k < 1) raf = requestAnimationFrame(step);
        else { shown = target; if (live) live.removeAttribute('aria-busy'); }
      };
      written = fmt(from);
      el.textContent = written;
      raf = requestAnimationFrame(step);
    });
    mo.observe(el, { childList: true, characterData: true, subtree: true });
  });

  // M7. До/после: ползунок двигается за пальцем или мышью, без анимации; клавиатура — стрелки (input range).
  $$('.before-after').forEach(function (ba) {
    var range = ba.querySelector('input[type="range"]');
    if (!range) return;
    var set = function (v) { ba.style.setProperty('--ba', v + '%'); };
    range.addEventListener('input', function () { set(range.value); });
    set(range.value);
  });

  // M6. Фактура: мат / сатин / глянец, блик следует за курсором (transform).
  $$('.texture-switch').forEach(function (group) {
    var demo = group.previousElementSibling && group.previousElementSibling.classList.contains('texture-demo')
      ? group.previousElementSibling : document.querySelector('.texture-demo');
    var map = { 'Мат': 'matte', 'Сатин': 'satin', 'Глянец': 'glossy' };
    $$('.chip', group).forEach(function (chip) {
      chip.addEventListener('click', function () {
        $$('.chip', group).forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
        var t = chip.getAttribute('data-texture') || map[chip.textContent.trim()] || 'matte';
        if (demo) {
          demo.setAttribute('data-texture', t);
          var label = demo.querySelector('.td-label');
          if (label) label.textContent = chip.textContent.trim();
        }
      });
    });
  });
  $$('.texture-demo').forEach(function (demo) {
    var glare = demo.querySelector('.td-glare');
    if (!glare) return;
    var place = function (x, y) { glare.style.setProperty('--gx', x + 'px'); glare.style.setProperty('--gy', y + 'px'); };
    var center = function () { var r = demo.getBoundingClientRect(); place(r.width * 0.5, r.height * 0.35); };
    center();
    demo.addEventListener('pointermove', function (e) {
      if (reduced()) return;
      var r = demo.getBoundingClientRect();
      place(e.clientX - r.left, e.clientY - r.top);
    });
    demo.addEventListener('pointerleave', center);
    window.addEventListener('resize', center);
  });

  // Примерка цвета полотна на интерьерах: комната, цвет, фактура.
  $$('[data-tryon]').forEach(function (box) {
    var stage = box.querySelector('.tryon-stage');
    var caption = box.querySelector('[data-tryon-caption]');
    var state = { room: 'living', color: 'Белый', texture: 'matte' };
    var update = function () {
      if (caption) caption.textContent = state.color + ' · ' + ({ matte: 'мат', satin: 'сатин', glossy: 'глянец' })[state.texture];
    };
    $$('[data-room]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        state.room = b.getAttribute('data-room');
        $$('[data-room]', box).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        $$('.tr-room', stage).forEach(function (r) { r.classList.toggle('is-active', r.getAttribute('data-room-id') === state.room); });
        update();
      });
    });
    $$('.swatch', box).forEach(function (s) {
      s.addEventListener('click', function () {
        state.color = s.getAttribute('aria-label');
        $$('.swatch', box).forEach(function (x) { x.setAttribute('aria-pressed', x === s ? 'true' : 'false'); });
        stage.style.setProperty('--tc', s.getAttribute('data-color'));
        update();
      });
    });
    $$('[data-tryon-texture]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        state.texture = b.getAttribute('data-tryon-texture');
        $$('[data-tryon-texture]', box).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        stage.setAttribute('data-texture', state.texture);
        update();
      });
    });
    update();
  });

  // M9. Параллакс фото первого экрана: слой фото (::before) сдвигается внутри рамки на ≤ 10 % её высоты,
  // только transform (через --par). Рамка обрезает слой, края не видны: слой выше рамки на 10 % сверху и снизу.
  var par = $$('.parallax, .hero .ph-hero.has-img');
  if (par.length && !reduced()) {
    var ticking = false;
    var run = function () {
      ticking = false;
      par.forEach(function (el) {
        var r = el.getBoundingClientRect();
        var vh = window.innerHeight || 1;
        if (r.bottom < 0 || r.top > vh) return;
        var p = (r.top + r.height / 2 - vh / 2) / vh; // −1…1
        var max = r.height * 0.1;
        var y = Math.max(-max, Math.min(max, -p * max)).toFixed(1) + 'px';
        if (el.classList.contains('parallax')) el.style.transform = 'translate3d(0,' + y + ',0)';
        else el.style.setProperty('--par', y);
      });
    };
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(run); } }, { passive: true });
    run();
  }

  // Повтор анимации на странице motion-спеки: data-replay="#id".
  $$('[data-replay]').forEach(function (b) {
    b.addEventListener('click', function () {
      var el = document.querySelector(b.getAttribute('data-replay'));
      if (!el) return;
      el.classList.remove('play');
      void el.offsetWidth;
      el.classList.add('play');
    });
  });

  // Состояние кнопки «Отправляем…» на 1,2 с после отправки (в макете заявка не уходит, см. proto.js).
  $$('form[data-form]').forEach(function (form) {
    form.addEventListener('submit', function () {
      var btn = form.querySelector('[type="submit"]');
      if (!btn || reduced()) return;
      btn.classList.add('is-loading');
      setTimeout(function () { btn.classList.remove('is-loading'); }, 1200);
    });
  });

  // Экспорт для тестов
  window.npDesign = { MAX_MS: MAX_MS, fmt: fmt, num: num };
})();
