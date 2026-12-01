<?php $phone = np_phone(); ?>
<section class="section container message">
  <p class="eyebrow">Заявка принята</p>
  <h1>Спасибо! Перезвоним и&nbsp;договоримся о&nbsp;замере</h1>
  <p class="lead">Смотрите на&nbsp;жизнь выше — там теперь идеально ровно.</p>
  <p>Мы работаем <?= e(mb_strtolower((string) np_cfg('company.hours'))) ?>. Если заявка пришла вечером, позвоним утром.<?php if ($phone): ?> Срочно? Звоните: <a href="<?= e($phone['href']) ?>" data-goal="click_phone"><?= e($phone['text']) ?></a>.<?php endif ?></p>
  <p><a class="btn btn--ghost" href="/">На главную</a></p>
</section>
