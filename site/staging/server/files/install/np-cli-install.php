<?php
// Обёртка штатного install/cli_install.php ocStore: параметры берутся из окружения и из
// ~/.np-my.cnf (секция [client]), чтобы пароли MySQL и админа не попадали в командную строку
// (её видно в списке процессов). Запускается из site/staging/server/install-remote.sh
// и site/production/server/install-remote.sh.

$env = static function (string $name): string {
    $value = getenv($name);
    if ($value === false || $value === '') {
        fwrite(STDERR, "не задана переменная окружения $name\n");
        exit(1);
    }
    return $value;
};

// Доступ к MySQL: либо файл MY_CNF (секция [client], так ставится staging), либо переменные
// DB_USER и DB_PASSWORD (и необязательная DB_HOST) — так ставится боевой сайт
// (site/production/install.sh): FTP-аккаунт сайта не может писать за пределы веб-корня,
// и файл с паролем там не создаётся.
if (getenv('MY_CNF')) {
    $cnf = parse_ini_file($env('MY_CNF'), true, INI_SCANNER_RAW);
    if (!isset($cnf['client']['user'], $cnf['client']['password'])) {
        fwrite(STDERR, "в {$env('MY_CNF')} нет секции [client] с user и password\n");
        exit(1);
    }
    $client = $cnf['client'];
    $client['password'] = trim($client['password'], "\"'");
} else {
    $client = ['user' => $env('DB_USER'), 'password' => $env('DB_PASSWORD'), 'host' => getenv('DB_HOST') ?: 'localhost'];
}

$_SERVER['argv'] = [
    'cli_install.php', 'install',
    '--db_hostname', $client['host'] ?? 'localhost',
    '--db_username', $client['user'],
    '--db_password', $client['password'],
    '--db_database', $env('DB_NAME'),
    '--db_prefix', $env('DB_PREFIX'),
    '--db_driver', 'mysqli',
    '--db_port', '3306',
    '--username', $env('ADMIN_USER'),
    '--password', $env('ADMIN_PASS'),
    '--email', $env('ADMIN_EMAIL'),
    '--http_server', $env('HTTP_SERVER'),
];
$_SERVER['argc'] = count($_SERVER['argv']);

chdir(__DIR__);
require __DIR__ . '/cli_install.php';
