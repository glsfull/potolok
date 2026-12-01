<?php
$legal = (string) np_cfg('company.legal_name');
$inn = (string) np_cfg('company.inn');
$ogrn = (string) np_cfg('company.ogrn');
$email = (string) np_cfg('company.email');
$phone = np_phone();
?>
<?php if ($legal === ''): ?>
<p class="notice">Черновик документа. Наименование, ИНН и ОГРН оператора будут добавлены после подписания договора и до запуска рекламы.</p>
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
