<?php
declare(strict_types=1);

require __DIR__ . '/../../private/bootstrap.php';

np_render('thanks', [
    'title' => 'Спасибо за заявку — Натяжные потолки',
    'description' => 'Заявка на бесплатный замер принята. Перезвоним в рабочее время.',
    'path' => '/spasibo/',
    'robots' => 'noindex, nofollow',
    'body_class' => 'page-thanks',
]);
