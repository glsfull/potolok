<?php
/**
 * Необязательные секретные настройки заглушки — образец.
 *
 * Скопируйте в private/config.php, если нужно подключить MySQL, Telegram-бота
 * или задать секрет вручную. config.php в Git не попадает (см. .gitignore).
 * Всё, что не указано здесь, берётся из private/settings.php.
 * Пустой config.php не нужен: без него заглушка тоже работает.
 */
return [
    // Секрет формы (64 hex-символа). Если не задан — создаётся storage/secret.key.
    // 'secret' => 'REPLACE_WITH_RANDOM_64_HEX',

    // MySQL на Beget: Панель → MySQL → создать базу, затем импортировать schema.sql.
    'db' => [
        'dsn'      => '',                  // mysql:host=localhost;dbname=LOGIN_np;charset=utf8mb4
        'user'     => '',
        'password' => '',
    ],

    // Telegram-бот для заявок (Q27): токен от @BotFather и id чатов менеджеров.
    'telegram' => [
        'enabled'   => false,
        'bot_token' => '',
        'chat_ids'  => [],                 // например ['-1001234567890']
    ],
];
