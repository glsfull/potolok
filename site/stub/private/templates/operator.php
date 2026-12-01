<?php
['legal' => $legal, 'inn' => $inn, 'ogrn' => $ogrn, 'complete' => $complete] = np_requisites();
$email = (string) np_cfg('company.email');
$phone = np_phone();
?>
<?php if (!$complete): ?>
<p class="notice">Черновик документа. Реквизиты оператора (наименование, ИНН и ОГРН) уточняются и будут добавлены до запуска рекламы.</p>
<?php endif ?>
<ul>
  <li>Оператор: <?= e($legal !== '' ? $legal : 'наименование оператора уточняется') ?><?= $inn !== '' ? ', ИНН ' . e($inn) : '' ?><?= $ogrn !== '' ? ', ОГРН ' . e($ogrn) : '' ?>.</li>
  <li>Адрес: <?= e(np_cfg('company.address')) ?>.</li>
<?php if ($email !== ''): ?>
  <li>E-mail для обращений по персональным данным: <a href="mailto:<?= e($email) ?>"><?= e($email) ?></a>.</li>
<?php endif ?>
<?php if ($phone): ?>
  <li>Телефон: <a href="<?= e($phone['href']) ?>"><?= e($phone['text']) ?></a>.</li>
<?php endif ?>
</ul>
