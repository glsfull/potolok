<?php
$phone = np_phone();
$messengers = array_filter([
    'Telegram' => ['url' => (string) np_cfg('company.telegram'), 'goal' => 'click_tg'],
    'WhatsApp' => ['url' => (string) np_cfg('company.whatsapp'), 'goal' => 'click_wa'],
    'MAX' => ['url' => (string) np_cfg('company.max'), 'goal' => 'click_max'],
], static fn (array $m): bool => $m['url'] !== '');
$email = (string) np_cfg('company.email');
$maps = (string) np_cfg('company.yandex_maps');
$price = (string) np_cfg('company.price_from');
?>
<section class="hero">
  <div class="hero__light" aria-hidden="true"></div>
  <div class="container hero__grid">
    <div class="hero__text">
      <p class="eyebrow">Москва · собственная бригада</p>
      <h1>Натяжные потолки в&nbsp;Москве под ключ за&nbsp;1&nbsp;день</h1>
      <p class="lead">Монтирует наша бригада, без субподряда. Полотна MSD, бесплатный замер с&nbsp;образцами, цена фиксируется в&nbsp;договоре, гарантия на&nbsp;монтаж и&nbsp;полотно.</p>
<?php if ($price !== ''): ?>
      <p class="price-badge"><span class="price-badge__value">от&nbsp;<?= e($price) ?>&nbsp;₽/м²</span><span class="price-badge__note"><?= e(np_cfg('company.price_note')) ?></span></p>
<?php endif ?>
      <ul class="hero__facts">
        <li><b>1 день</b><span>монтаж в&nbsp;квартире</span></li>
        <li><b>0 ₽</b><span>замер и&nbsp;образцы</span></li>
        <li><b>Договор</b><span>цена не&nbsp;меняется</span></li>
      </ul>
    </div>
    <div class="hero__form card card--light" id="zamer">
      <h2 class="h3">Бесплатный замер</h2>
      <p class="muted">Замерщик приедет с&nbsp;образцами и&nbsp;рассчитает стоимость на&nbsp;месте.</p>
      <?= np_partial('lead-form') ?>
    </div>
  </div>
</section>

<section class="section">
  <div class="container">
    <h2>Почему с&nbsp;нами спокойно</h2>
    <ul class="features">
      <li class="feature"><span class="feature__icon" aria-hidden="true">01</span><h3>Своя бригада</h3><p>Монтируют наши мастера, без субподряда. За&nbsp;результат отвечает одна команда.</p></li>
      <li class="feature"><span class="feature__icon" aria-hidden="true">02</span><h3>Полотна MSD</h3><p>Матовые, сатиновые и&nbsp;глянцевые полотна с&nbsp;сертификатами. Образцы привезём на&nbsp;замер.</p></li>
      <li class="feature"><span class="feature__icon" aria-hidden="true">03</span><h3>Цена в&nbsp;договоре</h3><p>Считаем на&nbsp;замере, фиксируем в&nbsp;договоре. Доплат «по&nbsp;факту» не&nbsp;будет.</p></li>
      <li class="feature"><span class="feature__icon" aria-hidden="true">04</span><h3>Гарантия</h3><p>Письменная гарантия на&nbsp;монтаж и&nbsp;на&nbsp;полотно.</p></li>
    </ul>
  </div>
</section>

<section class="section section--dark">
  <div class="container launch">
    <div>
      <p class="eyebrow">Сайт в&nbsp;разработке</p>
      <h2>Натягиваем потолки, а&nbsp;не&nbsp;сроки</h2>
      <p class="lead">Полная версия сайта откроется весной 2027&nbsp;года: каталог потолков, онлайн-калькулятор, портфолио по&nbsp;ЖК и&nbsp;3D-разрез потолка. А&nbsp;замер можно заказать уже сейчас.</p>
    </div>
    <ol class="steps">
      <li><b>Заявка</b><span>оставляете телефон или звоните</span></li>
      <li><b>Замер</b><span>бесплатно, с&nbsp;образцами полотен</span></li>
      <li><b>Договор</b><span>фиксируем цену и&nbsp;дату</span></li>
      <li><b>Монтаж</b><span>за&nbsp;1&nbsp;день, чисто</span></li>
    </ol>
  </div>
</section>

<section class="section" id="kontakty">
  <div class="container contacts">
    <div>
      <h2>Контакты</h2>
      <dl class="contacts__list">
        <div><dt>Адрес</dt><dd><?= e(np_cfg('company.address')) ?><?php if ($maps !== ''): ?> · <a href="<?= e($maps) ?>" rel="noopener" target="_blank">на карте</a><?php endif ?></dd></div>
        <div><dt>Режим работы</dt><dd><?= e(np_cfg('company.hours')) ?></dd></div>
<?php if ($phone): ?>
        <div><dt>Телефон</dt><dd><a class="contacts__phone" href="<?= e($phone['href']) ?>" data-goal="click_phone"><?= e($phone['text']) ?></a></dd></div>
<?php endif ?>
<?php if ($email !== ''): ?>
        <div><dt>E-mail</dt><dd><a href="mailto:<?= e($email) ?>" data-goal="click_email"><?= e($email) ?></a></dd></div>
<?php endif ?>
      </dl>
<?php if ($messengers): ?>
      <div class="messengers">
<?php foreach ($messengers as $label => $m): ?>
        <a class="btn btn--ghost btn--sm" href="<?= e($m['url']) ?>" rel="noopener" target="_blank" data-goal="<?= e($m['goal']) ?>"><?= e($label) ?></a>
<?php endforeach ?>
      </div>
<?php endif ?>
    </div>
    <div class="card contacts__cta">
      <h3>Выезд на&nbsp;замер — бесплатно</h3>
      <p>Москва и&nbsp;ближнее Подмосковье. Замерщик приезжает в&nbsp;удобное время, привозит образцы и&nbsp;считает стоимость на&nbsp;месте.</p>
      <a class="btn btn--cta" href="#zamer">Оставить заявку</a>
    </div>
  </div>
</section>
