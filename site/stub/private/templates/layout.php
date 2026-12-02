<?php
/** @var array<string, mixed> $page */
$title = (string) $page['title'];
$canonical = np_url($page['path']);
$robots = $page['robots'] ?? 'index, follow';
$verification = (string) np_cfg('yandex.verification');
$metrika = preg_replace('/\D/', '', (string) np_cfg('yandex.metrika_id'));
$phone = np_phone();
?><!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= e($title) ?></title>
<meta name="description" content="<?= e($page['description']) ?>">
<meta name="robots" content="<?= e($robots) ?>">
<link rel="canonical" href="<?= e($canonical) ?>">
<?php if ($verification !== ''): ?>
<meta name="yandex-verification" content="<?= e($verification) ?>">
<?php endif ?>
<meta property="og:type" content="website">
<meta property="og:locale" content="ru_RU">
<meta property="og:site_name" content="Натяжные потолки · Natyazhnyye-potolki.ru">
<meta property="og:title" content="<?= e($page['og_title'] ?? $title) ?>">
<meta property="og:description" content="<?= e($page['description']) ?>">
<meta property="og:url" content="<?= e($canonical) ?>">
<meta property="og:image" content="<?= e(np_url('/assets/img/og-image.png')) ?>">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="theme-color" content="#111418">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/assets/img/favicon-120.png" sizes="120x120" type="image/png">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/manrope-cyrillic-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="<?= e(np_asset('assets/css/site.css')) ?>">
<?php if (!empty($page['json_ld'])): ?>
<script type="application/ld+json"><?= json_encode($page['json_ld'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?></script>
<?php endif ?>
<script src="<?= e(np_asset('assets/js/site.js')) ?>" defer></script>
</head>
<body class="<?= e($page['body_class'] ?? '') ?>"<?= $metrika !== '' ? ' data-metrika="' . e($metrika) . '"' : '' ?> data-consent-version="<?= e(np_cfg('leads.consent_version')) ?>">
<a class="skip-link" href="#main">Перейти к содержимому</a>
<header class="site-header">
  <div class="container site-header__inner">
    <a class="logo" href="/" aria-label="Натяжные потолки — на главную">
      <?= np_partial('logo-mark') ?>
      <span class="logo__text"><span class="logo__name">Натяжные потолки</span><span class="logo__domain">Natyazhnyye-potolki.ru</span></span>
    </a>
    <div class="site-header__actions">
<?php if ($phone): ?>
      <a class="header-phone" href="<?= e($phone['href']) ?>" data-goal="click_phone"><?= e($phone['text']) ?></a>
<?php endif ?>
      <a class="btn btn--cta btn--sm" href="/#zamer">Бесплатный замер</a>
    </div>
  </div>
</header>
<main id="main">
<?= $page['content'] ?>
</main>
<?= np_partial('footer') ?>
<?= np_partial('cookie-banner') ?>
</body>
</html>
