<?php
// Cron стенда. Файл лежит вне веб-корня, параметры подключения берутся из config.php ocStore.
if (PHP_SAPI !== 'cli' || $argc !== 2 || !is_file($argv[1] . '/config.php')) {
	exit(2);
}
require $argv[1] . '/config.php';
if (!defined('DB_PREFIX') || !preg_match('/^[a-z][a-z0-9_]*_$/D', DB_PREFIX)
	|| in_array(DB_PREFIX, array('oc_', 'potolki_'), true)) {
	fwrite(STDERR, "Ожидается отдельная база или префикс staging.\n");
	exit(2);
}

require DIR_SYSTEM . 'library/config.php';
require DIR_SYSTEM . 'library/db.php';
require DIR_SYSTEM . 'library/db/' . DB_DRIVER . '.php';
require DIR_SYSTEM . 'library/mail.php';
require DIR_SYSTEM . 'library/mail/smtp.php';
require DIR_SYSTEM . 'library/np/leadqueue.php';
require DIR_SYSTEM . 'library/np/crmreminder.php';

try {
	$db = new DB(DB_DRIVER, DB_HOSTNAME, DB_USERNAME, DB_PASSWORD, DB_DATABASE, DB_PORT);
	$db->query("SET NAMES utf8mb4");
	$config = new Config();
	$config->set('config_url', HTTP_SERVER);
	foreach ($db->query("SELECT `key`, value FROM `" . DB_PREFIX . "setting` WHERE store_id = 0 AND serialized = 0
		AND (LEFT(`key`, 8) = 'np_lead_' OR LEFT(`key`, 12) = 'config_mail_' OR `key` = 'module_np_crm_first_call_email')
		ORDER BY setting_id")->rows as $setting) {
		$config->set($setting['key'], $setting['value']);
	}
	if ($config->get('np_lead_queue_status')) {
		(new \Np\LeadQueue($db, DB_PREFIX, $config))->run();
	}
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось обработать очередь заявок staging. Проверьте конфигурацию ocStore и соединение с БД.\n");
	exit(1);
}

$reminderFailed = false;
try {
	\Np\CrmReminder::sendDue($db, $config);
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось отправить напоминание о выезде CRM. Повтор при следующем запуске.\n");
	$reminderFailed = true;
}
try {
	// SQL дат создания сделок использует UTC, как веб-приложение ocStore на стенде.
	$db->query("SET time_zone = '+00:00'");
	\Np\CrmReminder::sendFirstCalls($db, $config);
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось отправить уведомление о первом звонке CRM. Повтор при следующем запуске.\n");
	$reminderFailed = true;
}
exit($reminderFailed ? 1 : 0);
