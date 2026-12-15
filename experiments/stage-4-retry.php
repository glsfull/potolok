<?php
// CLI only. The Python harness provides a loopback SMTP sink. No Telegram requests leave PHP.
namespace Np {
	function curl_init($url) { return $url; }
	function curl_setopt_array($url, $options) {
		$GLOBALS['messages'][] = json_decode($options[CURLOPT_POSTFIELDS], true, 16, JSON_THROW_ON_ERROR);
		return true;
	}
	function curl_exec($url) {
		return count($GLOBALS['messages']) === 1 ? '{"ok":false}' : '{"ok":true,"result":{"message_id":731}}';
	}
	function curl_getinfo($url, $key) { return count($GLOBALS['messages']) === 1 ? 503 : 200; }
}

namespace {
	if (PHP_SAPI !== 'cli' || !getenv('NP_SMTP_PORT')) exit(2);
	require 'config.php';
	if (DB_PREFIX !== 'stg_') exit(2);
	foreach (['config', 'db', 'db/' . DB_DRIVER, 'mail', 'mail/smtp', 'np/leadqueue'] as $lib) {
		require_once DIR_SYSTEM . 'library/' . $lib . '.php';
	}
	class Controller {}
	require DIR_APPLICATION . 'controller/api/np/lead.php';

	function check($ok, $step) {
		if (!$ok) {
			file_put_contents('php://stderr', "Failed check: $step\n");
			exit(1);
		}
	}
	$db = new DB(DB_DRIVER, DB_HOSTNAME, DB_USERNAME, DB_PASSWORD, DB_DATABASE, DB_PORT);
	$db->query("SET NAMES utf8mb4");
	$db->query("SET time_zone = '+00:00'");
	// Shadow every writable table on this connection, retaining live prices and pipeline definitions.
	foreach (['lead', 'lead_event', 'lead_queue', 'crm_contact', 'crm_deal', 'crm_activity',
		'audit_log', 'ratelimit', 'crm_lead_routing', 'telegram_inbound'] as $name) {
		$db->query("CREATE TEMPORARY TABLE np_probe LIKE stg_np_$name");
		$db->query("ALTER TABLE np_probe RENAME TO stg_np_$name");
	}
	$config = new Config();
	foreach (['np_lead_queue_status' => 1, 'np_lead_salt' => bin2hex(random_bytes(32)),
		'np_lead_email_to' => 'qa@example.test', 'np_lead_email_from' => 'staging@example.test',
		'config_mail_engine' => 'smtp', 'config_mail_smtp_hostname' => '127.0.0.1',
		'config_mail_smtp_port' => (int)getenv('NP_SMTP_PORT'), 'config_mail_smtp_timeout' => 5,
		'np_lead_telegram_status' => 1, 'np_lead_telegram_chat_id' => '-100123',
		'np_lead_telegram_bot_token' => '123:fake_test'] as $key => $value) {
		$config->set($key, $value);
	}
	$form = new ControllerApiNpLead();
	$form->config = $config;
	$form->db = $db;
	$form->log = new class {
		public function write($entry) { throw new RuntimeException('Controller failed'); }
	};
	$form->request = (object)[
		'post' => ['form_id' => 'calc', 'phone' => '+7 900 000 00 51', 'name' => 'Тест', 'consent' => '1',
			'calc_type' => 'matte', 'calc_area' => '100', 'calc_profile' => 'standard', 'calc_wall' => 'tile',
			'calc_estimate' => '1', 'ts' => (string)(time() - 10)],
		'server' => ['REQUEST_METHOD' => 'POST', 'HTTP_ACCEPT' => 'application/json',
			'HTTP_HOST' => 'staging.example.test', 'HTTP_ORIGIN' => 'https://staging.example.test', 'REMOTE_ADDR' => '192.0.2.5']
	];
	$form->response = new class {
		public $body;
		public function addHeader($header) {}
		public function setOutput($body) { $this->body = json_decode($body, true, 16, JSON_THROW_ON_ERROR); }
	};
	$form->index();
	check($form->response->body['ok'], 'Submission');
	$id = (int)$form->response->body['id'];
	$lead = $db->query("SELECT deal_id, calc_total, calc_payload FROM stg_np_lead WHERE lead_id = $id")->row;
	$total = (int)$lead['calc_total'];
	check($total > 1 && $total === json_decode($lead['calc_payload'], true)['estimate']['total'], 'Quote');
	check($db->query("SELECT target FROM stg_np_lead_queue WHERE lead_id = $id AND channel = 'telegram'")->row['target']
		=== $config->get('np_lead_telegram_chat_id'), 'Telegram target');
	$queue = new Np\LeadQueue($db, DB_PREFIX, $config);
	check($queue->run(3, $id) === 2, 'Initial delivery');
	$retry = "FROM stg_np_lead_queue WHERE lead_id = $id AND channel = 'telegram' AND status = 'retry'";
	check($db->query("SELECT 1 $retry AND next_try_at > NOW()")->num_rows === 1, 'Backoff');
	check($queue->run(3, $id) === 0, 'Premature retry');
	$db->query("UPDATE stg_np_lead_queue SET next_try_at = NOW() WHERE lead_id = $id AND channel = 'telegram'");
	check($queue->run(3, $id) === 1 && $queue->run(3, $id) === 0, 'Retry');
	$jobs = $db->query("SELECT channel, attempts FROM stg_np_lead_queue WHERE lead_id = $id AND status = 'sent'")->rows;
	$attempts = array_map('intval', array_column($jobs, 'attempts', 'channel'));
	check($attempts == ['crm' => 1, 'email' => 1, 'telegram' => 2], 'Delivery counts');
	check(count($messages) === 2 && $messages[0] === $messages[1] && strpos($messages[0]['text'], 'Сделка CRM: ' . $lead['deal_id']) !== false, 'Telegram payload');
	$deals = $db->query("SELECT d.deal_id, d.amount, p.code FROM stg_np_crm_deal d JOIN stg_np_crm_pipeline p USING(pipeline_id)");
	check($deals->num_rows === 1 && $deals->row['code'] === 'b2c' && $deals->row['deal_id'] === $lead['deal_id']
		&& (int)$deals->row['amount'] === $total, 'Single B2C deal');
	echo json_encode(compact('total', 'attempts'), JSON_THROW_ON_ERROR);
}
