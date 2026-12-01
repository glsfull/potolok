<?php
declare(strict_types=1);

require __DIR__ . '/../private/bootstrap.php';

// Любой неизвестный путь, попавший сюда (например, встроенный сервер PHP), — 404.
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
if ($path !== '/' && $path !== '/index.php') {
    require __DIR__ . '/404.php';
    return;
}

$phone = np_phone();
$org = array_filter([
    '@context' => 'https://schema.org',
    '@type' => 'HomeAndConstructionBusiness',
    '@id' => np_url('/#org'),
    'name' => 'Натяжные потолки',
    'alternateName' => np_cfg('company.domain'),
    'url' => np_url('/'),
    'logo' => np_url('/assets/img/logo.png'),
    'image' => np_url('/assets/img/og-image.png'),
    'description' => 'Натяжные потолки в Москве под ключ: собственная бригада, полотна MSD, бесплатный замер, цена фиксируется в договоре.',
    'telephone' => $phone ? substr($phone['href'], 4) : null,
    'email' => np_cfg('company.email') ?: null,
    'priceRange' => np_cfg('company.price_from') !== '' ? 'от ' . np_cfg('company.price_from') . ' ₽/м²' : null,
    'address' => array_filter([
        '@type' => 'PostalAddress',
        'streetAddress' => np_cfg('company.street'),
        'addressLocality' => 'Москва',
        'postalCode' => np_cfg('company.postal_code') ?: null,
        'addressCountry' => 'RU',
    ]),
    'areaServed' => [
        ['@type' => 'City', 'name' => 'Москва'],
        ['@type' => 'AdministrativeArea', 'name' => 'Московская область'],
    ],
    'openingHoursSpecification' => [[
        '@type' => 'OpeningHoursSpecification',
        'dayOfWeek' => array_values((array) np_cfg('company.days', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])),
        'opens' => np_cfg('company.opens'),
        'closes' => np_cfg('company.closes'),
    ]],
    'sameAs' => array_values(array_filter([
        np_cfg('company.yandex_maps'), np_cfg('company.telegram'), np_cfg('company.whatsapp'), np_cfg('company.max'),
    ])) ?: null,
], static fn ($v) => $v !== null && $v !== '');

np_render('home', [
    'title' => 'Натяжные потолки в Москве под ключ за 1 день — бесплатный замер',
    'description' => 'Натяжные потолки в Москве под ключ: своя бригада без субподряда, полотна MSD, бесплатный замер с образцами, цена в договоре, гарантия. Люблинская, 141.',
    'path' => '/',
    'body_class' => 'page-home',
    'json_ld' => $org,
]);
