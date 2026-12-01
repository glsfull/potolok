<?php
/**
 * Настройки заглушки natyazhnyye-potolki.ru.
 *
 * Скопируйте файл в private/config.php и заполните значения.
 * config.php в Git не попадает (см. .gitignore): там пароли и токены.
 * Каталог private/ лежит рядом с public_html/, то есть вне веб-корня.
 */
return [
    // Канонический адрес сайта (без www, со слешем в конце).
    'base_url' => 'https://natyazhnyye-potolki.ru/',

    // Секрет для подписи токена формы: 32+ случайных символа.
    // Сгенерировать: php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
    'secret' => 'REPLACE_WITH_RANDOM_64_HEX',

    // Контакты. Пустое значение — блок не показывается.
    'company' => [
        'name'        => 'Натяжные потолки',
        'domain'      => 'Natyazhnyye-potolki.ru',
        'phone'       => '',               // E.164, например +74951234567
        'email'       => '',               // например info@natyazhnyye-potolki.ru
        'address'     => 'Москва, ул. Люблинская, д. 141',
        'street'      => 'ул. Люблинская, д. 141',
        'postal_code' => '',
        'hours'       => 'Ежедневно с 9:00 до 21:00',
        'opens'       => '09:00',
        'closes'      => '21:00',
        'telegram'    => '',               // https://t.me/…
        'whatsapp'    => '',               // https://wa.me/7…
        'max'         => '',               // https://max.ru/…
        'yandex_maps' => '',               // карточка в Яндекс Бизнесе, когда появится
        // Цена «от» на первом экране (утверждает заказчик). Пусто — не показывать.
        'price_from'  => '337',
        'price_note'  => 'матовое полотно MSD; итог — после замера, в договоре',
        // Реквизиты оператора ПДн для политики (заполняет заказчик, Q16).
        'legal_name'  => '',               // ООО «…» / ИП …
        'inn'         => '',
        'ogrn'        => '',
    ],

    // Яндекс Метрика и Вебмастер (аккаунты — на заказчика, Q25).
    'yandex' => [
        'metrika_id'   => '',              // номер счётчика, только цифры
        'verification' => '',              // код из meta-тега Вебмастера
    ],

    // Приём заявок.
    'leads' => [
        'enabled'         => true,
        'consent_version' => '2026-12-01',
        'rate_limit'      => ['per_10_min' => 3, 'per_day' => 20],
        'min_fill_seconds' => 3,
    ],

    // Хранение заявок: MySQL на Beget. Если DSN пустой или база недоступна,
    // заявка пишется в private/storage/leads/*.jsonl, чтобы не потеряться.
    'db' => [
        'dsn'      => '',                  // mysql:host=localhost;dbname=LOGIN_np;charset=utf8mb4
        'user'     => '',
        'password' => '',
    ],

    // Telegram. Полные данные клиента (Q14) уходят только после того, как
    // заказчик подал в РКН уведомление о трансграничной передаче (2.2.6).
    // До этого телефон в сообщении маскируется.
    'telegram' => [
        'enabled'                   => false,
        'bot_token'                 => '',  // от @BotFather
        'chat_ids'                  => [],  // например ['-1001234567890']
        'full_data'                 => true,
        'rkn_cross_border_notified' => false,
        'api_base'                  => 'https://api.telegram.org',
    ],

    // E-mail менеджерам (функция mail() хостинга Beget).
    'mail' => [
        'enabled' => false,
        'to'      => [],                   // ['manager@…']
        'from'    => 'no-reply@natyazhnyye-potolki.ru',
    ],

    // Каталог для файлов заявок и лимитов (вне веб-корня).
    'storage_dir' => __DIR__ . '/storage',
];
