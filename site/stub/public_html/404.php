<?php
declare(strict_types=1);

require_once __DIR__ . '/../private/bootstrap.php';

np_render('not-found', [
    'title' => 'Страница не найдена — Натяжные потолки',
    'description' => 'Страница не найдена. Закажите бесплатный замер натяжного потолка в Москве.',
    'path' => '/404/',
    'robots' => 'noindex, follow',
    'status' => 404,
]);
