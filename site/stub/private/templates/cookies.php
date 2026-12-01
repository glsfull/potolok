<article class="section container prose">
  <h1>Политика cookie</h1>
  <p class="muted">Редакция от <?= e(date('d.m.Y', strtotime((string) np_cfg('leads.consent_version')))) ?>.</p>
  <p>Cookie — небольшие файлы, которые сайт сохраняет в браузере. Мы делим их на категории и включаем необязательные только с вашего согласия.</p>
  <div class="table-wrap">
  <table>
    <thead><tr><th>Категория</th><th>Что это</th><th>Срок</th></tr></thead>
    <tbody>
      <tr><td>Необходимые</td><td><code>np_consent</code> — ваш выбор по cookie (версия политики, категории, дата). Без него баннер показывался бы на каждой странице</td><td>12 месяцев; при отказе от необязательных — 6 месяцев</td></tr>
      <tr><td>Аналитические</td><td>Яндекс Метрика и Вебвизор (<code>_ym_uid</code>, <code>_ym_d</code>, <code>_ym_isad</code> и др.): какие страницы полезны и откуда приходят посетители. Данные обезличены</td><td>до 1 года</td></tr>
      <tr><td>Маркетинговые и функциональные</td><td>Онлайн-чат, коллтрекинг, пиксели рекламы. Сейчас на сайте не используются</td><td>—</td></tr>
    </tbody>
  </table>
  </div>
  <p>Метрика не загружается, пока вы не разрешите аналитические cookie. Изменить выбор можно в любой момент: <button type="button" class="link-button" data-cookie-settings>Настройки cookie</button>. Удалить сохранённые cookie можно в настройках браузера.</p>
  <p>Подробнее об обработке данных — в <a href="/politika-konfidencialnosti/">Политике обработки персональных данных</a>.</p>
</article>
