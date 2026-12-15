<?php
// Cron стенда. Файл лежит вне веб-корня, параметры подключения берутся из config.php ocStore.
if (PHP_SAPI !== 'cli' || $argc < 2 || $argc > 3 || !is_file($argv[1] . '/config.php')
	|| ($argc === 3 && (!ctype_digit($argv[2]) || (int)$argv[2] < 1))) {
	exit(2);
}
$leadId = $argc === 3 ? (int)$argv[2] : null;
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
require DIR_SYSTEM . 'library/np/crmprivacy.php';

try {
	$db = new DB(DB_DRIVER, DB_HOSTNAME, DB_USERNAME, DB_PASSWORD, DB_DATABASE, DB_PORT);
	$db->query("SET NAMES utf8mb4");
	// Match the web application for persisted lead, queue and deal timestamps.
	$db->query("SET time_zone = '+00:00'");
	$config = new Config();
	$config->set('config_url', HTTP_SERVER);
	foreach ($db->query("SELECT `key`, value, serialized FROM `" . DB_PREFIX . "setting` WHERE store_id = 0
		AND (LEFT(`key`, 8) = 'np_lead_' OR (serialized = 0 AND (LEFT(`key`, 12) = 'config_mail_'
			OR `key` = 'module_np_crm_first_call_email')) OR `key` = 'module_np_crm_groups')
		ORDER BY setting_id")->rows as $setting) {
		$config->set($setting['key'], $setting['serialized'] ? json_decode($setting['value'], true) : $setting['value']);
	}
	if ($config->get('np_lead_queue_status')) {
		(new \Np\LeadQueue($db, DB_PREFIX, $config))->run($leadId === null ? 12 : 24, $leadId);
	}
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось обработать очередь заявок staging. Проверьте конфигурацию ocStore и соединение с БД.\n");
	exit(1);
}

if ($leadId !== null) {
	exit(0);
}

$reminderFailed = false;
try {
	\Np\CrmReminder::sendDue($db, $config);
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось отправить напоминание о задаче CRM. Повтор при следующем запуске.\n");
	$reminderFailed = true;
}
try {
	\Np\CrmReminder::sendFirstCalls($db, $config);
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось отправить уведомление о первом звонке CRM. Повтор при следующем запуске.\n");
	$reminderFailed = true;
}
$retentionFailed = false;
try {
	\Np\CrmPrivacy::expireLeads($db);
} catch (Throwable $e) {
	fwrite(STDERR, "Не удалось обезличить заявки с истёкшим сроком хранения. Повтор при следующем запуске.\n");
	$retentionFailed = true;
}
$fileError = false;
try {
	$fileError = \Np\CrmPrivacy::purgeFiles($db) > 0;
} catch (Throwable $e) {
	$fileError = true;
}
if ($fileError) {
	fwrite(STDERR, "Часть закрытых вложений ожидает удаления. Повтор при следующем запуске.\n");
}
exit($reminderFailed || $retentionFailed || $fileError ? 1 : 0);
