<?php
$phone = np_phone();
$email = (string) np_cfg('company.email');
$legal = (string) np_cfg('company.legal_name');
?>
<footer class="site-footer">
  <div class="container site-footer__grid">
    <div>
      <p class="site-footer__brand">Натяжные потолки · Natyazhnyye-potolki.ru</p>
      <p class="muted"><?= e(np_cfg('company.address')) ?><br><?= e(np_cfg('company.hours')) ?></p>
<?php if ($phone): ?>
      <p><a href="<?= e($phone['href']) ?>" data-goal="click_phone"><?= e($phone['text']) ?></a></p>
<?php endif ?>
<?php if ($email !== ''): ?>
      <p><a href="mailto:<?= e($email) ?>" data-goal="click_email"><?= e($email) ?></a></p>
<?php endif ?>
    </div>
    <nav aria-label="Документы">
      <ul class="footer-links">
        <li><a href="/politika-konfidencialnosti/">Политика обработки персональных данных</a></li>
        <li><a href="/soglasie-na-obrabotku-personalnyh-dannyh/">Согласие на обработку персональных данных</a></li>
        <li><a href="/politika-cookie/">Политика cookie</a></li>
        <li><button type="button" class="link-button" data-cookie-settings>Настройки cookie</button></li>
      </ul>
    </nav>
  </div>
  <div class="container site-footer__bottom">
    <p class="muted">© <?= date('Y') ?> <?= e($legal !== '' ? $legal : 'Натяжные потолки') ?>. Сайт в разработке, полная версия — весной 2027 года. Информация на сайте не является публичной офертой.</p>
  </div>
</footer>
