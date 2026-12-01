<?php /** @var array<string, mixed> $result */ ?>
<section class="section container message">
  <p class="eyebrow">Заявка не отправлена</p>
  <h1><?= e($result['message'] ?? 'Не получилось отправить заявку') ?></h1>
<?php if (!empty($result['errors'])): ?>
  <ul>
<?php foreach ($result['errors'] as $msg): ?>
    <li><?= e($msg) ?></li>
<?php endforeach ?>
  </ul>
<?php endif ?>
  <p><a class="btn btn--cta" href="/#zamer">Вернуться к форме</a></p>
</section>
