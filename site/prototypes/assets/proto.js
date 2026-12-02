/* Прототипы этапа 2: только демонстрация поведения. Без фреймворков и без счётчиков.
   Цели Метрики не отправляются — пишутся в консоль как reachGoal(<id>). */
(function () {
  'use strict';
  var logged = {};
  function goal(ids, once) {
    String(ids || '').split(/\s+/).filter(Boolean).forEach(function (id) {
      if (once && logged[id]) return;
      logged[id] = true;
      console.log('reachGoal(' + id + ')');
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // Клики по элементам с data-goal (кроме форм и элементов с особым триггером data-goal-on).
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-goal]');
    if (!el || el.tagName === 'FORM' || el.hasAttribute('data-goal-on')) return;
    goal(el.getAttribute('data-goal'));
    if (el.getAttribute('href') === '#') e.preventDefault();
  });

  // Меню-бургер.
  var burger = $('.burger');
  if (burger) burger.addEventListener('click', function () {
    var nav = document.getElementById(burger.getAttribute('aria-controls'));
    var open = nav.classList.toggle('is-open');
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  // Модальные окна: data-open="id диалога", data-close внутри диалога.
  document.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-open]');
    if (opener) {
      var dlg = document.getElementById(opener.getAttribute('data-open'));
      if (dlg && dlg.showModal) { e.preventDefault(); dlg.showModal(); }
    }
    var closer = e.target.closest('[data-close]');
    if (closer) { var d = closer.closest('dialog'); if (d) d.close(); }
  });

  // Плавающая кнопка «Написать» и кнопка «Написать» нижней панели.
  $$('[data-fab-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var panel = document.getElementById('fab-panel');
      panel.hidden = !panel.hidden;
      $$('[data-fab-toggle]').forEach(function (b) { b.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true'); });
    });
  });

  // Формы: кнопка неактивна до отметки согласия; отправка в прототипе не выполняется.
  $$('form[data-form]').forEach(function (form) {
    var consent = form.querySelector('input[name="consent"]');
    var submit = form.querySelector('[type="submit"]');
    var ts = form.querySelector('input[name="ts_start"]');
    if (ts) ts.value = String(Date.now());
    var page = form.querySelector('input[name="page_url"]');
    if (consent && submit) {
      submit.disabled = !consent.checked;
      consent.addEventListener('change', function () { submit.disabled = !consent.checked; });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var status = form.querySelector('.form-status');
      if (status) status.textContent = 'Прототип: заявка не отправляется. На сайте после ответа 200 сработает цель ' + form.getAttribute('data-goal') + ' и откроется «Спасибо».';
      goal(form.getAttribute('data-goal'));
      if (page && !page.value) page.value = location.pathname;
    });
  });

  // Цели, которые срабатывают не по клику.
  $$('[data-goal-on="input"]').forEach(function (el) {
    var h = function () { goal(el.getAttribute('data-goal'), true); };
    el.addEventListener('input', h); el.addEventListener('change', h);
  });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { goal(en.target.getAttribute('data-goal'), true); io.unobserve(en.target); }
      });
    }, { threshold: 0.6 });
    $$('[data-goal-on="view"]').forEach(function (el) { io.observe(el); });
  }
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $$('[data-goal-on="fallback"]').forEach(function (el) { goal(el.getAttribute('data-goal'), true); });
  }

  // 3D-сцена: точки и шаги (в прототипе — заглушка постера).
  $$('.hotspot').forEach(function (h) {
    h.addEventListener('click', function () {
      var card = document.getElementById('hotspot-card');
      if (!card) return;
      card.hidden = false;
      card.querySelector('[data-card-title]').textContent = h.getAttribute('aria-label');
      card.querySelector('[data-card-text]').textContent = h.getAttribute('data-card');
    });
  });
  $$('.scene3d-steps li').forEach(function (li) {
    li.addEventListener('click', function () {
      $$('.scene3d-steps li').forEach(function (x) { x.classList.remove('is-active'); });
      li.classList.add('is-active');
    });
  });

  // Фильтры портфолио: мультивыбор (в прототипе только переключение кнопок).
  $$('.chip[aria-pressed]').forEach(function (c) {
    c.addEventListener('click', function () { c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); });
  });

  // Калькулятор: шаги на мобайле и пересчёт по формуле ТЗ 2.6.3 (упрощённо, для демонстрации).
  var calc = $('[data-calc]');
  if (calc) {
    $$('.calc-tabs button', calc).forEach(function (tab) {
      tab.addEventListener('click', function () {
        $$('.calc-tabs button', calc).forEach(function (t) { t.setAttribute('aria-selected', t === tab ? 'true' : 'false'); });
        $$('.calc-step', calc).forEach(function (s) { s.hidden = s.getAttribute('data-step') !== tab.getAttribute('data-step'); });
      });
    });
    var CANVAS = {
      matte: [319, 365, 398, 438, 487], satin: [360, 390, 425, 468, 520], glossy: [397, 430, 469, 516, 573],
      coldStretch: [435, 495, 545, 595, 650], descor: [502, 557, 587, 682, 686], clipso: [1075, 1151, 1240, 1343, 1465]
    };
    var PROFILE = { standard: 244, shadow: 900, floating: 1600, seamless: 1300 };
    var WALL = { concrete: 0, drywall: 120, tile: 313, porcelain: 1200 };
    var ITEMS = {
      spots: [520, 'Светильники'], chandHook: [372, 'Люстра на крюк'], chand: [592, 'Люстра потолочная'],
      wiring: [158, 'Разводка проводки'], lightLine: [2500, 'Световые линии'], track: [3500, 'Трек / магнитная система'],
      secondLevel: [2100, 'Второй уровень'], ledStrip: [400, 'Светодиодная лента'], separator: [1408, 'Разделительный профиль'],
      hiddenCornice: [450, 'Скрытый карниз'], curtainNiche: [276, 'Ниша под шторы'], pipes: [353, 'Обвод труб'],
      cond: [1128, 'Обвод кондиционера'], reinforcement: [230, 'Усиление стены'], dismantling: [150, 'Демонтаж'],
      photo: [2200, 'Фотопечать']
    };
    var fmt = function (n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽'; };
    var num = function (name, def) {
      var el = calc.querySelector('[data-calc-field="' + name + '"]');
      if (!el) return def || 0;
      var v = parseFloat(String(el.value).replace(',', '.'));
      return isNaN(v) ? (def || 0) : v;
    };
    var pick = function (name, def) {
      var el = calc.querySelector('[data-calc-field="' + name + '"]:checked') || calc.querySelector('select[data-calc-field="' + name + '"]');
      return el ? el.value : def;
    };
    var recalc = function () {
      var S = Math.max(1, num('area', 20));
      var tier = [100, 40, 25, 15, 5].findIndex(function (t) { return S >= t; });
      if (tier < 0) tier = 4;
      var canvas = pick('canvas', 'glossy');
      var fabric = canvas === 'descor' || canvas === 'clipso';
      var P = num('perimeter', 0) || 4 * Math.sqrt(S);
      var profile = pick('profile', 'standard');
      var rows = [
        ['Полотно', S, CANVAS[canvas][tier]],
        [fabric ? 'Монтаж ткани' : 'Натяжка полотна', S, fabric ? 871 : 150],
        ['Профиль', P, PROFILE[profile]]
      ];
      if (profile === 'standard') rows.push(['Вставка', P, pick('insert', 'white') === 'color' ? 160 : 60]);
      var wall = WALL[pick('wall', 'concrete')] || 0;
      if (wall) rows.push(['Монтаж профиля в стену', P, wall]);
      var corners = Math.max(0, num('corners', 4) - 4);
      if (corners) rows.push(['Углы сверх 4', corners, 150]);
      Object.keys(ITEMS).forEach(function (k) { var q = num(k, 0); if (q) rows.push([ITEMS[k][1], q, ITEMS[k][0]]); });
      var base = rows.reduce(function (s, r) { return s + Math.round(r[1] * r[2]); }, 0);
      var high = calc.querySelector('[data-calc-field="height"]');
      // Минимальный заказ = минимальный выезд мастера или бригады (решение заказчика 02.12.2026; было 6 000 ₽).
      var MIN_ORDER = 15000;
      var raw = Math.round(base * (high && high.checked ? 1.15 : 1));
      var total = Math.max(MIN_ORDER, raw);
      $$('[data-calc-min]').forEach(function (el) {
        el.classList.toggle('is-applied', raw < MIN_ORDER);
        el.textContent = raw < MIN_ORDER
          ? 'Расчёт ' + fmt(raw) + ' меньше минимального заказа. Минимальный заказ (выезд мастера или бригады) — 15 000 ₽'
          : 'Минимальный заказ (выезд мастера или бригады) — 15 000 ₽';
      });
      $$('[data-calc-total]').forEach(function (el) { el.textContent = '≈ ' + fmt(total); });
      $$('[data-calc-month]').forEach(function (el) { el.textContent = fmt(Math.ceil(total / 8)); });
      var tbody = calc.querySelector('[data-calc-rows]');
      if (tbody) tbody.innerHTML = rows.map(function (r) {
        return '<tr><td>' + r[0] + '</td><td>' + (Math.round(r[1] * 10) / 10) + '</td><td>' + r[2] + '</td><td>' + fmt(Math.round(r[1] * r[2])) + '</td></tr>';
      }).join('');
      var payload = document.querySelector('input[name="calc_payload"]');
      if (payload) payload.value = JSON.stringify({ v: 1, input: { S: S, canvas: canvas, profile: profile }, total: total, minOrderApplied: raw < MIN_ORDER });
    };
    calc.addEventListener('input', recalc);
    calc.addEventListener('change', recalc);
  }

  // Метро: фильтр списка станций и выбор станции.
  var search = $('#metro-q');
  if (search) {
    var items = $$('.metro-line li');
    var result = $('#metro-result');
    var byName = function (name) {
      return items.filter(function (li) { return li.textContent.trim().toLowerCase() === name.toLowerCase(); });
    };
    // Оценка времени выезда от шоурума у м. Люблино: по прямой, 2,5 мин на км + 15 мин, шаг 5 мин.
    var minutesTo = function (li) {
      var geo = li.getAttribute('data-geo').split(',').map(Number);
      var dy = (geo[0] - 55.6765) * 111, dx = (geo[1] - 37.7617) * 63;
      return Math.max(20, Math.round((15 + 2.5 * Math.sqrt(dx * dx + dy * dy)) / 5) * 5);
    };
    var choose = function (name) {
      var hits = byName(name);
      if (!hits.length) return;
      var lines = hits.map(function (li) { return li.closest('.metro-line').getAttribute('data-line-name'); });
      var mins = minutesTo(hits[0]);
      result.hidden = false;
      result.querySelector('[data-st-name]').textContent = hits[0].textContent.trim();
      result.querySelector('[data-st-lines]').textContent = lines.join(', ');
      result.querySelector('[data-st-time]').textContent = '≈ ' + mins + ' мин';
      $$('[data-st-btn]').forEach(function (b) { b.textContent = 'Вызвать замерщика к м. ' + hits[0].textContent.trim(); });
      var f = document.querySelector('input[name="metro_station_id"]');
      if (f) f.value = hits[0].textContent.trim();
      goal(search.getAttribute('data-goal'));
    };
    search.addEventListener('input', function () {
      var q = search.value.trim().toLowerCase();
      items.forEach(function (li) { li.classList.toggle('is-hit', q.length > 1 && li.textContent.toLowerCase().indexOf(q) !== -1); });
      $$('.metro-line').forEach(function (sec) {
        sec.hidden = q.length > 1 && !sec.querySelector('li.is-hit');
      });
    });
    search.addEventListener('change', function () { choose(search.value.trim()); });
    var form = search.closest('form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); choose(search.value.trim()); });

    // Наведение и фокус переключают линию и станцию (превью без цели); клик и Enter — выбор станции.
    var preview = $('#line-preview');
    var activate = function (sec) {
      $$('.metro-line.is-active').forEach(function (s) { if (s !== sec) s.classList.remove('is-active'); });
      $$('.line-nav a.is-active').forEach(function (a) { if (!sec || a.getAttribute('data-line') !== sec.id) a.classList.remove('is-active'); });
      if (!sec) return;
      sec.classList.add('is-active');
      var tag = $('.line-nav a[data-line="' + sec.id + '"]');
      if (tag) tag.classList.add('is-active');
      if (preview) preview.setAttribute('data-line', sec.id);
    };
    var showLine = function (sec) {
      activate(sec);
      var st = $$('li', sec);
      if (preview && st.length) {
        preview.textContent = sec.getAttribute('data-line-name') + ': ' + st.length + ' ' + (st.length % 10 === 1 && st.length % 100 !== 11 ? 'станция' : (st.length % 10 >= 2 && st.length % 10 <= 4 && (st.length % 100 < 10 || st.length % 100 >= 20) ? 'станции' : 'станций')) +
          ', ' + st[0].textContent.trim() + ' — ' + st[st.length - 1].textContent.trim() + '. Выезд замерщика к любой — бесплатно.';
      }
    };
    var showStation = function (li) {
      var sec = li.closest('.metro-line');
      activate(sec);
      $$('.metro-line li.is-preview').forEach(function (x) { if (x !== li) x.classList.remove('is-preview'); });
      li.classList.add('is-preview');
      if (preview) {
        preview.textContent = 'м. ' + li.textContent.trim() + ' · ' + sec.getAttribute('data-line-name') +
          ' · выезд от шоурума ≈ ' + minutesTo(li) + ' мин. Нажмите, чтобы подставить станцию в заявку.';
      }
    };
    $$('.line-nav a[data-line]').forEach(function (a) {
      var sec = document.getElementById(a.getAttribute('data-line'));
      if (!sec) return;
      a.addEventListener('mouseenter', function () { showLine(sec); });
      a.addEventListener('focus', function () { showLine(sec); });
    });
    // Станции: «плавающий» tabindex — в каждую линию заходим одним Tab, по станциям — стрелками.
    $$('.metro-line ul').forEach(function (ul) {
      var lis = $$('li', ul);
      lis.forEach(function (li, i) {
        li.tabIndex = i === 0 ? 0 : -1;
        li.addEventListener('mouseenter', function () { showStation(li); });
        li.addEventListener('focus', function () {
          lis.forEach(function (x) { x.tabIndex = -1; });
          li.tabIndex = 0;
          showStation(li);
        });
        li.addEventListener('click', function () {
          search.value = li.textContent.trim();
          choose(li.textContent.trim());
        });
        li.addEventListener('keydown', function (e) {
          var k = e.key, j = -1;
          if (k === 'Enter' || k === ' ') { e.preventDefault(); li.click(); return; }
          if (k === 'ArrowDown' || k === 'ArrowRight') j = Math.min(lis.length - 1, i + 1);
          else if (k === 'ArrowUp' || k === 'ArrowLeft') j = Math.max(0, i - 1);
          else if (k === 'Home') j = 0;
          else if (k === 'End') j = lis.length - 1;
          if (j < 0) return;
          e.preventDefault();
          lis[j].focus();
        });
      });
    });

    // Баннер «где вы»: Geolocation API → часовой пояс → нейтральный текст. Всё считается в браузере
    // (assets/geo.js), координаты никуда не отправляются и не сохраняются; в localStorage — только флаг отказа.
    var banner = $('[data-geo-banner]');
    var G = window.NPGeo;
    if (banner && G) {
      var gText = $('[data-geo-text]', banner), gLocate = $('[data-geo-locate]', banner), gChoose = $('[data-geo-choose]', banner);
      var stations = items.map(function (li) {
        var g = G.parseGeo(li.getAttribute('data-geo'));
        return g && { name: li.textContent.trim(), lat: g[0], lng: g[1], lines: [li.closest('.metro-line').getAttribute('data-line-name')] };
      }).filter(Boolean);
      var tz = '';
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* нет Intl */ }
      var store = null;
      try { store = window.localStorage; } catch (e) { /* хранилище закрыто */ }
      var nearest = '';
      var show = function (coords, note) {
        var d = G.describe({ coords: coords, tz: tz, stations: stations });
        gText.textContent = d.text + (note ? ' ' + note : '');
        nearest = d.station && d.level !== 'far' ? d.station.name : '';
        gChoose.hidden = !nearest;
        if (nearest) gChoose.textContent = 'Выбрать м. ' + nearest;
        gLocate.hidden = !!nearest;
      };
      var run = function (manual) {
        // По кнопке спрашиваем даже после прошлого отказа (пользователь сам попросил), но отказ запоминаем.
        var storage = manual ? {
          getItem: function () { return null; },
          setItem: function (k, v) { try { if (store) store.setItem(k, v); } catch (e) { /* закрыто */ } }
        } : store;
        gLocate.disabled = true;
        gText.textContent = 'Определяем, где вы…';
        G.locate({ navigator: navigator, storage: storage }, function (coords, status) {
          gLocate.disabled = false;
          if (coords) return show(coords);
          show(null, status === 'denied' || status === 'refused-before'
            ? 'Доступ к геолокации не дан — выберите станцию в поиске ниже.'
            : 'Не удалось определить местоположение — выберите станцию в поиске ниже.');
        });
      };
      show(null);
      gLocate.addEventListener('click', function () { run(true); });
      gChoose.addEventListener('click', function () {
        if (!nearest) return;
        search.value = nearest;
        choose(nearest);
        result.scrollIntoView({ block: 'center' });
      });
      // Без вопроса браузера — только если доступ уже разрешён раньше.
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
          if (p.state === 'granted') run(false);
        }).catch(function () { /* нет Permissions API */ });
      }
    }
  }
})();
