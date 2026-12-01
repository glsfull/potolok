<?php
declare(strict_types=1);

require __DIR__ . '/../../private/bootstrap.php';

np_render('consent', [
    'title' => 'Согласие на обработку персональных данных — Натяжные потолки',
    'description' => 'Текст согласия на обработку персональных данных при отправке заявки на сайте natyazhnyye-potolki.ru.',
    'path' => '/soglasie-na-obrabotku-personalnyh-dannyh/',
]);
