/* natyazhnyye-potolki.ru — заглушка: cookie-согласие, Метрика после согласия, цели, форма замера. */
(function () {
  'use strict';

  var body = document.body;
  var metrikaId = body.getAttribute('data-metrika') || '';
  var policyVersion = body.getAttribute('data-consent-version') || '1';
  var COOKIE = 'np_consent';
  var metrikaLoaded = false;

  /* ---------- Cookie-согласие (2.6.1) ---------- */

  function readConsent() {
    var m = document.cookie.match(/(?:^|;\s*)np_consent=([^;]+)/);
    if (!m) return null;
    try {
      var c = JSON.parse(decodeURIComponent(m[1]));
      return c && c.v === policyVersion ? c : null;
    } catch (e) {
      return null;
    }
  }

  function saveConsent(analytics, marketing) {
    var c = { v: policyVersion, a: analytics ? 1 : 0, m: marketing ? 1 : 0, d: new Date().toISOString().slice(0, 10) };
    // Согласие — 12 месяцев, отказ от необязательных — 6 месяцев (повторный показ).
    var days = analytics || marketing ? 365 : 182;
    document.cookie = COOKIE + '=' + encodeURIComponent(JSON.stringify(c)) + '; Max-Age=' + days * 86400 +
      '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    return c;
  }

  function applyConsent(c) {
    if (c && c.a) loadMetrika();
  }

  var banner = document.getElementById('cookie-banner');
  var settings = document.getElementById('cookie-settings');
  var settingsBtn = banner && banner.querySelector('[data-cookie="settings"]');

  function openBanner(withSettings, focus) {
    if (!banner) return;
    banner.hidden = false;
    if (withSettings) toggleSettings(true);
    if (focus) {
      banner.setAttribute('tabindex', '-1');
      banner.focus({ preventScroll: true });
    }
  }

  function closeBanner() {
    banner.hidden = true;
    toggleSettings(false);
  }

  function toggleSettings(open) {
    var c = readConsent();
    settings.hidden = !open;
    banner.classList.toggle('cookie--expanded', open);
    settingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    settingsBtn.textContent = open ? 'Сохранить выбор' : 'Настроить';
    if (open) {
      settings.elements.analytics.checked = !!(c && c.a);
      settings.elements.marketing.checked = !!(c && c.m);
    }
  }

  if (banner) {
    banner.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-cookie]');
      if (!btn) return;
      var action = btn.getAttribute('data-cookie');
      if (action === 'all') {
        applyConsent(saveConsent(true, true));
        closeBanner();
      } else if (action === 'necessary') {
        saveConsent(false, false);
        closeBanner();
      } else if (settings.hidden) {
        toggleSettings(true);
      } else {
        applyConsent(saveConsent(settings.elements.analytics.checked, settings.elements.marketing.checked));
        closeBanner();
      }
    });
    banner.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && readConsent()) closeBanner();
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-cookie-settings]')) openBanner(true, true);
    });

    var current = readConsent();
    if (current) {
      applyConsent(current);
    } else {
      openBanner(false, true);
    }
  }

  /* ---------- Яндекс Метрика: только после согласия на аналитику ---------- */

  function loadMetrika() {
    if (metrikaLoaded || !/^\d+$/.test(metrikaId)) return;
    metrikaLoaded = true;
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://mc.yandex.ru/metrika/tag.js';
    document.head.appendChild(s);
    window.ym(Number(metrikaId), 'init', { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: true });
    window.ym(Number(metrikaId), 'getClientID', function (id) {
      document.querySelectorAll('input[name="ym_client_id"]').forEach(function (i) { i.value = id; });
    });
  }

  function goal(name) {
    if (metrikaLoaded && window.ym) window.ym(Number(metrikaId), 'reachGoal', name);
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-goal]');
    if (el) goal(el.getAttribute('data-goal'));
  });

  /* ---------- Метки источника (первое касание в сессии) ---------- */

  var SOURCE_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'yclid'];
  var source = {};
  try {
    var params = new URLSearchParams(location.search);
    var hasTags = SOURCE_KEYS.some(function (k) { return params.has(k); });
    if (hasTags) {
      SOURCE_KEYS.forEach(function (k) { source[k] = params.get(k) || ''; });
      source.referrer = document.referrer;
      sessionStorage.setItem('np_source', JSON.stringify(source));
    } else {
      source = JSON.parse(sessionStorage.getItem('np_source') || 'null') || { referrer: document.referrer };
      if (!sessionStorage.getItem('np_source')) sessionStorage.setItem('np_source', JSON.stringify(source));
    }
  } catch (e) {
    source = { referrer: document.referrer };
  }

  /* ---------- Телефон: маска +7 (___) ___-__-__ ---------- */

  // 10 цифр номера после +7. Понимает ввод и вставку в любом формате:
  // «8 916…», «+7 916…», «916…», а также вставку поверх префикса «+7 (».
  function phoneDigits(value) {
    var v = String(value).trim();
    var d;
    if (v.slice(0, 2) === '+7') {
      d = v.slice(2).replace(/\D/g, '');
      if (d.length > 10 && (d.charAt(0) === '7' || d.charAt(0) === '8')) d = d.slice(1);
    } else {
      d = v.replace(/\D/g, '');
      if (d.charAt(0) === '7' || d.charAt(0) === '8') d = d.slice(1);
    }
    return d.slice(0, 10);
  }

  function formatPhone(d) {
    if (!d) return '';
    var out = '+7 (' + d.slice(0, 3);
    if (d.length >= 3) out += ') ' + d.slice(3, 6);
    if (d.length >= 6) out += '-' + d.slice(6, 8);
    if (d.length >= 8) out += '-' + d.slice(8, 10);
    return out;
  }

  /* ---------- Форма замера ---------- */

  var CHECKS = {
    name: function (v) {
      v = v.trim();
      return /^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё\s-]{1,49}$/.test(v) ? '' : 'Напишите имя: от 2 до 50 букв.';
    },
    phone: function (v) {
      var d = phoneDigits(v);
      if (d.length !== 10 || !/^[3489]/.test(d) || /^(\d)\1{9}$/.test(d)) {
        return 'Проверьте номер: нужен российский телефон из 10 цифр после +7.';
      }
      return '';
    },
    comment: function (v) { return v.length > 1000 ? 'Комментарий длиннее 1000 символов.' : ''; },
    consent: function (v, el) { return el.checked ? '' : 'Без согласия на обработку данных мы не сможем перезвонить.'; }
  };

  function showError(form, name, message) {
    var el = form.elements[name];
    var box = form.querySelector('#lead-' + name + '-error');
    if (box) box.textContent = message || '';
    var field = el && el.closest('.field');
    if (field) field.classList.toggle('field--error', !!message);
    if (el) el.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function validate(form, name) {
    var el = form.elements[name];
    var message = CHECKS[name](el.value, el);
    showError(form, name, message);
    return message;
  }

  document.querySelectorAll('[data-lead-form]').forEach(function (form) {
    var status = form.querySelector('.form-status');
    var submit = form.querySelector('[type="submit"]');
    var phone = form.elements.phone;
    form.noValidate = true; // без JS работает встроенная проверка браузера

    form.elements.page_url.value = location.pathname + location.search;
    form.elements.referrer.value = source.referrer || '';
    SOURCE_KEYS.forEach(function (k) { if (form.elements[k]) form.elements[k].value = source[k] || ''; });

    phone.addEventListener('input', function () { phone.value = formatPhone(phoneDigits(phone.value)); });
    phone.addEventListener('focus', function () { if (!phone.value) phone.value = '+7 ('; });
    phone.addEventListener('blur', function () { if (phone.value === '+7 (' || phone.value === '+7') phone.value = ''; });

    // Нажатие на кнопку снимает фокус с поля (blur) раньше, чем случится click.
    // Если в этот момент показать ошибку, кнопка съедет вниз, отпускание мыши
    // придётся мимо неё и первый клик потеряется. Поэтому пока кнопка нажата,
    // проверку на blur пропускаем: submit всё равно проверит все поля.
    var pressingSubmit = false;
    submit.addEventListener('pointerdown', function () { pressingSubmit = true; });
    ['pointerup', 'pointercancel'].forEach(function (type) {
      document.addEventListener(type, function () { setTimeout(function () { pressingSubmit = false; }, 0); }, true);
    });

    Object.keys(CHECKS).forEach(function (name) {
      var el = form.elements[name];
      el.addEventListener(name === 'consent' ? 'change' : 'blur', function () {
        if (name !== 'consent' && pressingSubmit) return;
        if (name === 'comment' || el.value || name === 'consent') validate(form, name);
      });
      // Ошибка исчезает, как только поле исправлено, а не на blur: иначе форма
      // «прыгает» в момент клика по следующему полю и клик промахивается.
      el.addEventListener('input', function () {
        if (el.getAttribute('aria-invalid') === 'true') validate(form, name);
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (submit.disabled) return;
      var errors = Object.keys(CHECKS).filter(function (name) { return validate(form, name); });
      if (errors.length) {
        form.elements[errors[0]].focus();
        return;
      }
      submit.disabled = true;
      status.className = 'form-status';
      status.textContent = 'Отправляем…';
      fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
        credentials: 'same-origin'
      })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        .then(function (res) {
          if (res.ok) {
            goal(form.getAttribute('data-goal-submit'));
            status.className = 'form-status form-status--ok';
            status.textContent = res.message || 'Спасибо! Заявка принята.';
            setTimeout(function () { location.href = '/spasibo/'; }, 600);
            return;
          }
          Object.keys(res.errors || {}).forEach(function (name) { showError(form, name, res.errors[name]); });
          status.className = 'form-status form-status--error';
          status.textContent = res.message || 'Не получилось отправить заявку. Позвоните нам, пожалуйста.';
          submit.disabled = false;
        })
        .catch(function () {
          status.className = 'form-status form-status--error';
          status.textContent = 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
          submit.disabled = false;
        });
    });
  });
})();
