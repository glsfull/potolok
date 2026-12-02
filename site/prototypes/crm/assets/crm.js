/* Прототип CRM np_crm: меню, вкладки, выбор этапа. Без фреймворков и сетевых запросов. */
(function () {
  'use strict';

  // Боковое меню: на экранах < 1200 px сворачивается в кнопку «Меню».
  document.querySelectorAll('[data-sidebar-toggle]').forEach(function (btn) {
    var sidebar = btn.closest('.sidebar');
    btn.addEventListener('click', function () {
      var open = sidebar.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });

  // Вкладки (role="tablist" / "tab" / "tabpanel").
  document.querySelectorAll('[role="tablist"]').forEach(function (list) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    function select(tab) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      });
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t); });
      t.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        var next = tabs[(i + d + tabs.length) % tabs.length];
        select(next);
        next.focus();
      });
    });
  });

  // Выпадающий выбор этапа сделки (демо: меняет подпись и подсветку полосы этапов).
  document.querySelectorAll('[data-dropdown]').forEach(function (dd) {
    var btn = dd.querySelector('[aria-haspopup]');
    var menu = dd.querySelector('.dropdown-menu');
    var label = dd.querySelector('[data-stage-label]');
    btn.addEventListener('click', function () {
      var open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    menu.querySelectorAll('[data-stage]').forEach(function (item) {
      item.addEventListener('click', function () {
        menu.querySelectorAll('[data-stage]').forEach(function (x) { x.setAttribute('aria-checked', 'false'); });
        item.setAttribute('aria-checked', 'true');
        if (label) label.textContent = item.getAttribute('data-stage');
        var idx = Number(item.getAttribute('data-index'));
        document.querySelectorAll('.stagebar > li').forEach(function (li, i) {
          li.classList.toggle('is-done', i < idx);
          li.classList.toggle('is-current', i === idx);
        });
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
      });
    });
    document.addEventListener('click', function (e) {
      if (!dd.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    });
  });

  // Переключатели «канбан / список», «неделя / день» — только визуальное состояние.
  document.querySelectorAll('.seg').forEach(function (seg) {
    seg.querySelectorAll('button[aria-pressed]').forEach(function (b) {
      b.addEventListener('click', function () {
        seg.querySelectorAll('button[aria-pressed]').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
      });
    });
  });
})();
