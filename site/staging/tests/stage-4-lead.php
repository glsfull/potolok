<?php
// Одноразовая база на тестовом MariaDB. Заявки вымышленные, транспорт подменён.
define('DB_PREFIX', 'oc_');
define('DB_DATABASE', 'np_stage4_' . bin2hex(random_bytes(6)));
define('DIR_SYSTEM', __DIR__ . '/../ocstore/system/');

class Controller {
	public $config;
	public $db;
	public $request;
	public $response;
	public $log;
}

class Model {
	public $db;
	public $config;
	public $user;
}

class TestDb {
	public $connection;
	public function query($sql) {
		$result = $this->connection->query($sql);
		if ($result === true) {
			return;
		}
		$rows = $result->fetch_all(MYSQLI_ASSOC);
		return (object)array('row' => $rows[0] ?? array(), 'rows' => $rows, 'num_rows' => count($rows));
	}
	public function escape($text) {
		return $this->connection->real_escape_string($text);
	}
	public function getLastId() {
		return $this->connection->insert_id;
	}
	public function countAffected() {
		return $this->connection->affected_rows;
	}
}

function verify($condition, $message) {
	if (!$condition) {
		throw new RuntimeException($message);
	}
}

function refusesMove(callable $move, string $message): bool {
	try {
		$move();
	} catch (InvalidArgumentException $exception) {
		return strpos($exception->getMessage(), $message) !== false;
	}
	return false;
}

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$db = new TestDb();
$db->connection = new mysqli(getenv('NP_TEST_DB_HOST') ?: 'localhost', getenv('NP_TEST_DB_USER') ?: 'root',
	getenv('NP_TEST_DB_PASSWORD') ?: '', null, (int)(getenv('NP_TEST_DB_PORT') ?: 3306), getenv('NP_TEST_DB_SOCKET') ?: null);
$db->connection->set_charset('utf8mb4');
$db->query('CREATE DATABASE ' . DB_DATABASE . ' CHARACTER SET utf8mb4');
try {
	$db->connection->select_db(DB_DATABASE);
	$db->query('CREATE TABLE oc_setting (store_id INT, code VARCHAR(128), `key` VARCHAR(128), value TEXT, serialized TINYINT)');
	foreach (array('np-schema.sql', 'np-seed.sql', 'np-crm-stages.sql', 'np-crm-stages.sql', 'np-calc-prices.sql', 'np-calc-prices.sql') as $file) {
		$db->connection->multi_query(file_get_contents(__DIR__ . '/../sql/' . $file));
		while ($db->connection->more_results()) {
			$db->connection->next_result();
		}
		// Имитируем уже установленную версию настроек без временных меток.
		if ($file === 'np-schema.sql') {
			$db->query('ALTER TABLE oc_np_telegram_inbound DROP COLUMN created_at, DROP COLUMN updated_at');
		}
	}
	$db->query('SELECT created_at, updated_at FROM oc_np_telegram_inbound LIMIT 0');
	$keywords = shell_exec('node ' . escapeshellarg(__DIR__ . '/../sql/build-keywords.mjs'));
	verify($keywords && substr(trim($keywords), -7) === 'COMMIT;', 'Complete semantic core import');
	for ($pass = 0; $pass < 2; $pass++) {
		$db->connection->multi_query($keywords);
		while ($db->connection->more_results()) {
			$db->connection->next_result();
		}
		verify($db->query('SELECT cluster_id FROM oc_np_keyword_cluster JOIN oc_np_keyword USING (cluster_id)
			GROUP BY cluster_id, demand_exact HAVING SUM(is_main) = 1 AND SUM(frequency_exact) = demand_exact
			AND COUNT(DISTINCT oc_np_keyword.target_url) = 1')->num_rows === 57, 'Keyword clusters and demand');
		verify((int)$db->query('SELECT COUNT(*) AS n FROM oc_np_keyword')->row['n'] === 1756, 'Keyword count');
		if (!$pass) {
			$db->query("UPDATE oc_np_keyword_cluster SET h1 = 'Edited' WHERE target_url = '/'");
		}
	}
	verify($db->query("SELECT h1 FROM oc_np_keyword_cluster WHERE target_url = '/'")->row['h1'] === 'Edited',
		'Repeat import preserves editor changes');
	require DIR_SYSTEM . 'library/np/calculator.php';
	require DIR_SYSTEM . 'library/np/leadqueue.php';
	require DIR_SYSTEM . 'library/np/crmreminder.php';
	require DIR_SYSTEM . '../catalog/controller/api/np/lead.php';

	$pricing = Np\Calculator::pricing($db, DB_PREFIX);
	$cases = json_decode(stream_get_contents(STDIN), true, 16, JSON_THROW_ON_ERROR);
	$estimates = array_map(static function ($input) use ($pricing) {
		return Np\Calculator::calculate($input, $pricing);
	}, $cases);

	$db->query("INSERT INTO oc_np_promo (slug, title, discount_percent, date_start, date_end, applies_to, status) VALUES
		('matte-promo','Matte',30,'2099-12-01','2099-12-20','{\"landings\":[11]}',1),
		('light-promo','Lights',25,'2099-12-20','2099-12-21','{\"landings\":[27,18]}',1),
		('future-promo','Future',21,'2099-12-21','2099-12-24',NULL,1),
		('expired-promo','Expired',21,'2099-12-01','2099-12-19',NULL,1),
		('draft-promo','Draft',21,'2099-12-01','2099-12-20',NULL,0),
		('bad-target-promo','Invalid',21,'2099-12-01','2099-12-20','{\"landings\":\"everyone\"}',1),
		('legacy-promo','Legacy',10,'2099-12-01','2099-12-20','{\"ceiling_types\":[91]}',1)");
	$active = Np\Promo::active($db, DB_PREFIX, new DateTimeImmutable('2099-12-20T20:59:59Z'));
	verify(array_keys($active) === array('matte-promo', 'light-promo', 'legacy-promo'), 'Moscow end date and invalid scope');
	verify($active['matte-promo']['validThrough'] === '2099-12-20T23:59:59+03:00', 'Offer expiry is inclusive in Moscow');
	$tomorrow = Np\Promo::active($db, DB_PREFIX, new DateTimeImmutable('2099-12-20T21:00:00Z'));
	verify(array_keys($tomorrow) === array('light-promo', 'future-promo'), 'Automatic expiry at midnight in Moscow');
	verify(array_keys(Np\Promo::forLanding($active, 11)) === array('matte-promo'), 'Badge matches selected landing');
	$rules = Np\Promo::forPricing($active, array(91 => array('canvas.satin')));
	$promoPricing = $pricing + array('promotions' => $rules);
	$promoCases = array(
		array('area' => 100, 'canvas' => 'matte', 'items' => array('spotLight' => 2)),
		array('area' => 100, 'canvas' => 'matte', 'items' => array('spotLight' => 0)),
		array('area' => 100, 'canvas' => 'satin', 'items' => array('lightLineM' => 2.5)),
		array('area' => 1, 'canvas' => 'glossy', 'items' => array('lightLineM' => 1)),
		array('area' => 100, 'canvas' => 'glossy')
	);
	$promoEstimates = array_map(static function ($input) use ($promoPricing) {
		return Np\Calculator::calculate($input, $promoPricing);
	}, $promoCases);
	verify($promoEstimates[0]['discount'] === (int)round($promoEstimates[0]['subtotal'] / 2), 'Stacking is capped at 50%');
	verify(count($promoEstimates[1]['promotions']) === 1 && count($promoEstimates[2]['promotions']) === 2, 'Only selected work qualifies');
	verify($promoEstimates[3]['total'] == 15000 && !isset($promoEstimates[4]['promotions']), 'Minimum and unrelated estimates');

	$db->query("UPDATE oc_np_calc_price SET price = 999 WHERE code = 'canvas.matte' AND tier_min_area = 100");
	$db->connection->multi_query(file_get_contents(__DIR__ . '/../sql/np-calc-prices.sql'));
	while ($db->connection->more_results()) {
		$db->connection->next_result();
	}
	verify(Np\Calculator::pricing($db, DB_PREFIX)['canvas']['matte']['tiers'][0] === 999.0, 'Deploy must preserve an edited price');

	$config = new class {
		public $groups = array();
		public $delivery = array();
		public function get($key) {
			return ($this->delivery + array('np_lead_queue_status' => 1, 'np_lead_telegram_status' => 1,
				'np_lead_email_to' => 'staging@example.test', 'np_lead_salt' => str_repeat('a', 64),
				'module_np_crm_groups' => $this->groups))[$key] ?? null;
		}
	};
	$form = new ControllerApiNpLead();
	$form->config = $config;
	$form->db = $db;
	$form->log = new class {
		public function write($entry) { throw new RuntimeException($entry); }
	};
	$form->request = (object)array(
		'post' => array('form_id' => 'calc', 'phone' => '+7 900 000 00 51', 'name' => 'Тест', 'consent' => '1',
			'calc_type' => 'matte', 'calc_area' => '100', 'calc_profile' => 'standard', 'calc_wall' => 'tile',
			'calc_estimate' => '1', 'calc_perimeter' => '394', 'calc_perimeter_estimated' => '1', 'promo_id' => '999',
			'ts' => (string)(time() - 10)),
		'server' => array('REQUEST_METHOD' => 'POST', 'HTTP_ACCEPT' => 'application/json',
			'HTTP_HOST' => 'staging.example.test', 'HTTP_ORIGIN' => 'https://staging.example.test', 'REMOTE_ADDR' => '192.0.2.5'),
	);
	$form->response = new class {
		public $body;
		public function addHeader($header) {}
		public function setOutput($body) { $this->body = json_decode($body, true, 16, JSON_THROW_ON_ERROR); }
	};
	$today = Np\Promo::today();
	$db->query("UPDATE oc_np_promo SET date_start = '$today', date_end = '$today' WHERE slug = 'matte-promo'");
	$promoId = $db->query("SELECT promo_id FROM oc_np_promo WHERE slug = 'matte-promo'")->row['promo_id'];
	$form->index();
	verify($form->response->body['ok'], 'Submit calculator lead');
	$id = (int)$form->response->body['id'];
	$lead = $db->query("SELECT * FROM oc_np_lead WHERE lead_id = $id")->row;
	$estimate = json_decode($lead['calc_payload'], true)['estimate'];
	verify($estimate['subtotal'] > 99900 && $estimate['perimeter'] === 40 && $estimate['perimeterEstimated'], 'Server quote uses the edited price and computed perimeter');
	verify($estimate['discount'] === (int)round($estimate['subtotal'] * 0.3) && $lead['promo_id'] === $promoId,
		'Quote and lead use the confirmed campaign even with a client-supplied promo ID');
	verify((int)$lead['calc_total'] === $estimate['total'] && $lead['deal_id'],
		'Quote and CRM deal are saved before acknowledging the submission');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND status = 'pending'")->num_rows === 2,
		'Only external notifications are pending');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND channel = 'crm' AND status = 'sent'
		AND external_id = '" . (int)$lead['deal_id'] . "'")->num_rows === 1, 'CRM status is committed with the deal');

	$counts = array('email' => 0, 'telegram' => 0);
	$delivery = new Np\LeadQueue($db, DB_PREFIX, $config, static function ($channel, $row) use (&$counts, $id) {
		verify($row['deal_id'] && (int)$row['lead_id'] === $id, 'Notifications carry the saved deal');
		if (++$counts[$channel] === 1 && $channel === 'telegram') {
			throw new RuntimeException('Simulated transport outage');
		}
		return $channel === 'telegram' ? '51' : null;
	});
	verify($delivery->run() === 2, 'First pass handles both external channels');
	$deal = $db->query("SELECT d.deal_id, d.amount, d.promo_id, p.code pipeline, s.code stage FROM oc_np_crm_deal d JOIN oc_np_crm_pipeline p USING (pipeline_id)
		JOIN oc_np_crm_stage s USING (stage_id) WHERE d.lead_id = $id")->row;
	verify($deal['pipeline'] === 'b2c' && $deal['stage'] === 'new' && (int)$deal['amount'] === $estimate['total'], 'B2C starts with the saved quote');
	verify($deal['promo_id'] === $promoId, 'B2C deal preserves the applied campaign');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND status = 'retry' AND channel = 'telegram' AND next_try_at > NOW()")->num_rows === 1, 'Failed channel enters backoff');
	verify($delivery->run() === 0, 'Retry is delayed');
	$db->query("UPDATE oc_np_lead_queue SET next_try_at = NOW() WHERE lead_id = $id AND channel = 'telegram'");
	verify($delivery->run() === 1 && $counts === array('email' => 1, 'telegram' => 2), 'Retry only delivers to the failed channel');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND status = 'sent'")->num_rows === 3, 'All three jobs completed');

	$db->query("UPDATE oc_np_lead_queue SET status = 'retry', next_try_at = NOW() WHERE lead_id = $id AND channel = 'crm'");
	verify($delivery->run() === 1, 'CRM job can be retried after committing a deal');
	$form->index();
	$repeat = (int)$form->response->body['id'];
	verify($repeat !== $id, 'Second form submission creates a separate lead');
	verify($db->query("SELECT deal_id FROM oc_np_lead WHERE lead_id = $repeat")->row['deal_id'] === $deal['deal_id'], 'Repeat lead attaches to the same B2C deal');
	$db->query("DELETE FROM oc_np_crm_activity WHERE lead_id = $repeat");
	$db->query("UPDATE oc_np_lead SET deal_id = NULL, contact_id = NULL WHERE lead_id = $repeat");
	$db->query("UPDATE oc_np_lead_queue SET status = 'retry', next_try_at = DATE_ADD(NOW(), INTERVAL 1 MINUTE)
		WHERE lead_id = $repeat AND channel = 'crm'");
	verify($delivery->run() === 0, 'Legacy external jobs wait for the deal');
	$db->query("UPDATE oc_np_lead_queue SET next_try_at = NOW() WHERE lead_id = $repeat AND channel = 'crm'");
	verify($delivery->run(1) === 1, 'Legacy CRM job can complete normally');
	verify($db->query("SELECT deal_id FROM oc_np_lead WHERE lead_id = $repeat")->row['deal_id'] === $deal['deal_id'],
		'Backfilled lead remains attached to the same deal');
	verify($db->query("SELECT deal_id FROM oc_np_crm_deal")->num_rows === 1, 'There is exactly one deal');
	verify($db->query("SELECT * FROM oc_np_lead_event WHERE lead_id = $id AND type = 'delivery_failed'")->num_rows === 1, 'Failure is recorded');

	$db->query("INSERT INTO oc_np_metro_station SET station_id = 29, line_no = 'test', line_name = 'Тест', name = 'Тестовая'");
	$forms = array('callback' => 'b2c', 'zamer' => 'b2c', 'contact' => 'b2c', 'b2b' => 'b2b', 'service' => 'service', 'metro_zamer' => 'b2c');
	$index = 0;
	foreach ($forms as $formId => $pipeline) {
		++$index;
		$form->request->post = array(
			'form_id' => $formId, 'phone' => '+7900000007' . $index, 'consent' => '1',
			'address' => 'Тестовая улица, 9', 'metro_station_id' => '29',
			'utm_source' => 'fixture', 'utm_medium' => 'cpc', 'yclid' => 'test-29',
		);
		$form->request->server['REMOTE_ADDR'] = '192.0.2.' . (10 + $index);
		$form->index();
		verify($form->response->body['ok'], "Submit $formId lead");
		$submitted = (int)$form->response->body['id'];
		$delivery = new Np\LeadQueue($db, DB_PREFIX, $config, static function () {});
		$delivery->run();
		$created = $db->query("SELECT d.*, p.code AS pipeline, s.code AS stage
			FROM oc_np_crm_deal d JOIN oc_np_crm_pipeline p USING (pipeline_id)
			JOIN oc_np_crm_stage s USING (stage_id) WHERE d.lead_id = $submitted")->row;
		verify($created['pipeline'] === $pipeline && $created['stage'] === ($pipeline === 'service' ? 'request' : 'new'),
			"Initial pipeline and stage for $formId");
		verify($created['address'] === 'Тестовая улица, 9' && (int)$created['metro_station_id'] === 29,
			"Address and metro station from $formId");
		verify($created['source'] === 'fixture' && $created['yclid'] === 'test-29'
			&& json_decode($created['utm'], true)['utm_medium'] === 'cpc', "Attribution from $formId");
		if ($formId === 'b2b') {
			$companyDeal = (int)$created['deal_id'];
		}
	}
	verify($db->query("SELECT deal_id FROM oc_np_crm_deal")->num_rows === 7, 'Seven distinct leads and one repeat create seven deals');
	$db->query("UPDATE oc_np_metro_station SET active = 0 WHERE station_id = 29");
	$form->index();
	verify(!$form->response->body['ok'] && isset($form->response->body['errors']['metro_station_id']), 'Metro form rejects inactive stations');
	verify($db->query("SELECT lead_id FROM oc_np_lead")->num_rows === 8, 'Rejected metro form does not create a lead');

	require DIR_SYSTEM . '../admin/model/extension/module/np_crm.php';
	require DIR_SYSTEM . 'library/np/dealexport.php';
	$db->query("CREATE TABLE oc_user (user_id INT PRIMARY KEY, user_group_id INT, status INT, firstname VARCHAR(32), lastname VARCHAR(32))");
	$db->query("INSERT INTO oc_user VALUES (2, 20, 1, 'Test', 'Manager'), (3, 20, 1, 'Other', 'Manager'),
		(4, 30, 1, 'Test', 'Field'), (5, 30, 1, 'Other', 'Field')");
	$db->query("CREATE TABLE oc_user_group (user_group_id INT PRIMARY KEY, permission TEXT)");
	$db->query("INSERT INTO oc_user_group VALUES (20, '{\"access\":[\"extension/module/np_crm\"]}'),
		(30, '{\"access\":[\"extension/module/np_crm\"]}'), (40, '{}')");
	$crm = new ModelExtensionModuleNpCrm();
	$crm->db = $db;
	$crm->config = new class {
		public $hours;
		public function get($key) {
			return $key === 'np_lead_hours_week' ? $this->hours : array('leader' => 10, 'manager' => 20, 'field' => 30, 'accountant' => 40);
		}
	};
	$crm->user = new class {
		public $id = 1;
		public $group = 10;
		public function getId() { return $this->id; }
		public function getGroupId() { return $this->group; }
		public function hasPermission($type, $route) { return false; }
	};
	$dealId = (int)$deal['deal_id'];
	$otherDeal = (int)$created['deal_id'];
	$queueId = (int)$db->query("SELECT queue_id FROM oc_np_lead_queue WHERE lead_id = $id AND channel = 'telegram'")->row['queue_id'];
	$db->query("UPDATE oc_np_lead_queue SET status = 'retry', attempts = 7, next_try_at = NOW() WHERE queue_id = $queueId");
	$db->query("UPDATE oc_np_lead SET utm_source = '=SUM(1,2)' WHERE lead_id = $id");
	$recovery = new Np\LeadQueue($db, DB_PREFIX, $config, static function ($channel, $row) use ($id, $dealId, &$counts) {
		verify($channel === 'telegram' && (int)$row['lead_id'] === $id && (int)$row['deal_id'] === $dealId,
			'Manual recovery sends exactly the selected channel and the existing deal');
		if (++$counts[$channel] === 3) {
			throw new RuntimeException('Last automatic retry failed');
		}
		return '52';
	});
	verify($recovery->run() === 1 && $db->query("SELECT status FROM oc_np_lead_queue WHERE queue_id = $queueId")->row['status'] === 'failed',
		'The worker stops after eight unsuccessful attempts');
	$now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
	$leadFilters = array('start' => $now->modify('-1 day'), 'end' => $now->modify('+1 day'),
		'type' => 'calc', 'source' => '=SUM(1,2)', 'manager' => 0, 'spam' => '0', 'delivery' => 'failed', 'channel' => 'telegram');
	$leadRows = $crm->leadRows('leader', $leadFilters, 50);
	verify(count($leadRows) === 1 && (int)$leadRows[0]['lead_id'] === $id && $leadRows[0]['email_label'] === 'Доставлено',
		'The registry filters by date, type, source, spam, delivery status and channel');
	verify(!$crm->leadRows('leader', array_replace($leadFilters, array('channel' => 'email')), 50)
		&& !$crm->leadRows('leader', array_replace($leadFilters, array('spam' => '1')), 50)
		&& !$crm->leadRows('leader', array_replace($leadFilters, array('manager' => 2)), 50)
		&& !$crm->leadDetail('manager', $id) && !$crm->leadDetail('accountant', $id) && !$crm->leadDetail('field', $id)
		&& (int)$crm->leadDetail('leader', $id)['deal_id'] === $dealId, 'Registry details follow sales scopes and delivery filters');
	$leadCsv = Np\DealExport::csv($leadRows, Np\LeadRegistry::EXPORT_COLUMNS, Np\LeadRegistry::EXPORT_NUMERIC);
	verify(strpos($leadCsv, "\"'=SUM(1,2)\"") !== false && strpos($leadCsv, $lead['phone']) === false, 'Registry export protects spreadsheet cells and omits the phone');
	verify(!$crm->retryLeadDelivery('leader', $id, $queueId)
		&& !$recovery->retryFailed($repeat, $queueId, 1)
		&& $recovery->retryFailed($id, $queueId, 1) && !$recovery->retryFailed($id, $queueId, 1)
		&& $recovery->run() === 1 && !$recovery->retryFailed($id, $queueId, 1) && $recovery->run() === 0,
		'Only a failed channel on that lead can be requeued, once per failure');
	verify($counts === array('email' => 1, 'telegram' => 4)
		&& $db->query("SELECT 1 FROM oc_np_crm_deal WHERE lead_id=$id")->num_rows === 1
		&& $db->query("SELECT 1 FROM oc_np_lead_event WHERE lead_id=$id AND type='delivery_requeued'")->num_rows === 1
		&& $db->query("SELECT 1 FROM oc_np_audit_log WHERE module='np_leads' AND entity_id=$id AND action='retry_delivery'")->num_rows === 1,
		'Registry recovery leaves the CRM deal and previous delivery intact and records one audit');
	require_once DIR_SYSTEM . 'library/np/crmapi.php';
	$apiGroups = $crm->config->get('module_np_crm_groups');
	$apiToken = Np\CrmApi::rotate($db, 2, 1);
	$apiManager = Np\CrmApi::authenticate($db, $apiGroups, $apiToken);
	verify($apiManager['role'] === 'manager' && $apiManager['user_id'] === 2, 'CRM API resolves a token to the current native role');
	$db->query("UPDATE oc_np_crm_deal SET responsible_id = 2 WHERE deal_id = $dealId");
	verify(Np\CrmApi::deals($db, $apiManager, $dealId)[0]['deal_id'] == $dealId
		&& !Np\CrmApi::deals($db, $apiManager, $otherDeal), 'CRM API restricts deal details to assigned deals');
	verify(!array_key_exists('phone', Np\CrmApi::deals($db, $apiManager, 0)[0])
		&& $db->query("SELECT audit_id FROM oc_np_audit_log WHERE action = 'view_pd' AND actor = 'api' AND entity_id = $dealId")->num_rows === 1,
		'CRM API omits personal fields from lists and audits successful detail views');
	$apiReplacement = Np\CrmApi::rotate($db, 2, 1);
	verify(!Np\CrmApi::authenticate($db, $apiGroups, $apiToken) && Np\CrmApi::authenticate($db, $apiGroups, $apiReplacement),
		'Rotating a token removes the previous credential');
	$db->query("UPDATE oc_user SET user_group_id = 40 WHERE user_id = 2");
	verify(!Np\CrmApi::authenticate($db, $apiGroups, $apiReplacement), 'Unassigned access permission invalidates the token immediately');
	$db->query("UPDATE oc_user SET user_group_id = 20 WHERE user_id = 2");
	Np\CrmApi::revoke($db, $apiManager['token_id'], 1);
	verify(!Np\CrmApi::authenticate($db, $apiGroups, $apiReplacement), 'Revoked token cannot access CRM');
	$headers = "phone,name,email,consent_version,consent_at_utc\r\n";
	$csvContacts = "\xEF\xBB\xBF" . $headers
		. "8 (999) 000-29-40,\"Петров, Иван\",test@example.invalid,2026-01-01,2026-01-01 10:00:00\r\n"
		. "+79990002941,Тест,,,\r\n";
	verify($crm->importContacts('leader', $csvContacts) === array('created' => 2, 'existing' => 0)
		&& $crm->importContacts('leader', $csvContacts) === array('created' => 0, 'existing' => 2),
		'Import parses quoted UTF-8 fields, normalizes numbers and is safe to retry');
	verify($crm->importContacts('leader', $headers . "+79990002940,Не менять,,,\r\n") === array('created' => 0, 'existing' => 1),
		'Import does not overwrite existing contacts');
	$importedContact = $db->query("SELECT contact_id, name, consent_pd, consent_pd_version, consent_pd_at
		FROM oc_np_crm_contact WHERE phone = '+79990002940'")->row;
	verify($importedContact['name'] === 'Петров, Иван' && (int)$importedContact['consent_pd'] === 1
		&& $importedContact['consent_pd_version'] === '2026-01-01' && $importedContact['consent_pd_at'] === '2026-01-01 10:00:00',
		'Imported consent and original name are preserved');
	verify((int)$db->query("SELECT consent_pd FROM oc_np_crm_contact WHERE phone = '+79990002941'")->row['consent_pd'] === 0,
		'Blank consent fields do not fabricate consent');
	foreach (array(
		array('leader', $headers . "+79990002942,Проверка,,,\r\n+79990002943,Проверка,invalid-email,,\r\n"),
		array('leader', $headers . "+79990002942,Проверка,,,\r\n89990002942,Повтор,,,\r\n"),
		array('manager', $headers . "+79990002942,Проверка,,,\r\n"),
	) as list($importRole, $badCsv)) {
		try {
			$crm->importContacts($importRole, $badCsv);
			throw new RuntimeException('Invalid contact import succeeded');
		} catch (InvalidArgumentException $expected) {
			verify(!$db->query("SELECT contact_id FROM oc_np_crm_contact WHERE phone = '+79990002942'")->num_rows,
				'Rejection leaves earlier CSV rows unimported');
		}
	}
	verify($db->query("SELECT audit_id FROM oc_np_audit_log WHERE action = 'create' AND entity_type = 'contact'
		AND entity_id = " . (int)$importedContact['contact_id'])->num_rows === 1, 'Contact import logs each new contact once');
	$pipeline = (int)$db->query("SELECT pipeline_id FROM oc_np_crm_deal WHERE deal_id = $dealId")->row['pipeline_id'];
	$exportRows = $crm->exportRows($crm->role(), $pipeline);
	verify(count($exportRows) > 1 && in_array($dealId, array_map('intval', array_column($exportRows, 'deal_id')), true),
		'Leader can export all deals in a selected pipeline');
	verify(!in_array($companyDeal, array_map('intval', array_column($exportRows, 'deal_id')), true), 'Export is scoped to the selected pipeline');
	$crm->auditExport($crm->role(), $pipeline, 'csv');
	verify($db->query("SELECT entity_id FROM oc_np_audit_log WHERE action = 'export' AND entity_type = 'pipeline' AND user_id = 1")->num_rows === 1,
		'Export logs actor and scope');
	$exportRows[0]['title'] = '=4+4, "проверка"';
	$csv = Np\DealExport::csv($exportRows);
	verify(strpos($csv, '"\'=4+4, ""проверка"""') !== false && substr_count($csv, "\r\n") === count($exportRows) + 1,
		'CSV escapes quotes and formula-like text');
	$archive = tempnam(sys_get_temp_dir(), 'np-test-export-');
	try {
		file_put_contents($archive, Np\DealExport::xlsx($exportRows));
		$zip = new ZipArchive();
		verify($zip->open($archive) === true, 'XLSX opens as an archive');
		$sheet = $zip->getFromName('xl/worksheets/deals.xml');
		$document = new DOMDocument();
		verify($document->loadXML($sheet), 'XLSX contains a valid worksheet');
		verify($document->getElementsByTagName('row')->length === count($exportRows) + 1
			&& $document->getElementsByTagName('f')->length === 0 && strpos($document->textContent, $exportRows[0]['title']) !== false,
			'XLSX includes all rows and renders formula-like text literally');
		$zip->close();
	} finally {
		unlink($archive);
	}
	$customer = $crm->getDeal($crm->role(), $dealId);
	verify(preg_match('/\A\+7[0-9]{10}\z/', $customer['phone']) && $customer['consent_pd_version'] && $customer['consent_pd_at'],
		'Customer has an E.164 phone and recorded consent version and date');
	$company = array('name' => 'Проверочная компания', 'inn' => '0000000000', 'kpp' => '000000000',
		'ogrn' => '0000000000000', 'address' => 'Тестовый адрес', 'segment' => 'office');
	verify(!$crm->saveCompany($crm->role(), $dealId, $company), 'Company editor only accepts B2B deals');
	verify($crm->saveCompany($crm->role(), $companyDeal, $company), 'Leader saves company data on a B2B deal');
	$account = $crm->getDeal($crm->role(), $companyDeal);
	verify($account['inn'] === $company['inn'] && $account['company_name'] === $company['name'], 'Company linked to the B2B deal');
	$companyContact = (int)$account['contact_id'];
	verify($db->query("SELECT company_id FROM oc_np_crm_contact WHERE contact_id = $companyContact")->row['company_id'] === $account['company_id'],
		'B2B contact is associated with its company');
	$company['segment'] = 'retail';
	verify($crm->saveCompany($crm->role(), $companyDeal, $company), 'Company details can be edited');
	$changed = $crm->getDeal($crm->role(), $companyDeal);
	verify($changed['company_id'] === $account['company_id'] && $changed['segment'] === 'retail', 'Edit preserves the linked company');
	$contactId = (int)$customer['contact_id'];
	$db->query("UPDATE oc_np_crm_deal SET contact_id = $contactId WHERE deal_id = $companyDeal");
	$history = $crm->contactHistory($crm->role(), $dealId, 1);
	verify(count($history) === 1 && (int)$history[0]['deal_id'] === $companyDeal, 'Customer history spans pipelines');
	verify($crm->role() === 'leader' && $crm->assignManager($crm->role(), $dealId, 2), 'Lead assigns deal to manager');
	$crm->user->id = 2;
	$crm->user->group = 20;
	verify($crm->role() === 'manager' && count($crm->listDeals($crm->role(), $pipeline, 1)) === 1, 'Manager only sees one owned deal');
	foreach (array('manager', 'field', 'accountant', '') as $denied) {
		verify(!$crm->exportRows($denied, $pipeline), 'Other roles cannot export CRM deals');
	}
	verify(!$crm->getDeal($crm->role(), $otherDeal) && $crm->getDeal($crm->role(), $dealId), 'Deal access filters direct lookup');
	verify(!$crm->contactHistory($crm->role(), $dealId, 1) && !$crm->contactHistory($crm->role(), $companyDeal, 1),
		'Manager cannot view unassigned deals through either side of customer history');
	verify(!$crm->saveCompany($crm->role(), $companyDeal, $company), 'Manager cannot change company data');
	verify(!$crm->assignManager($crm->role(), $dealId, 3), 'Manager cannot reassign deals');
	verify(!$crm->recordFirstCall('accountant', $dealId) && !$crm->recordFirstCall($crm->role(), $otherDeal),
		'Accountants and unassigned managers cannot record a first call');
	$db->query("UPDATE oc_np_crm_deal SET created_at = CURRENT_TIMESTAMP - INTERVAL 10 MINUTE WHERE deal_id = $dealId");
	verify($crm->recordFirstCall($crm->role(), $dealId), 'Assigned manager records the first call');
	$firstCall = $crm->getDeal($crm->role(), $dealId)['first_call_at'];
	verify($firstCall && !$crm->recordFirstCall($crm->role(), $dealId), 'A repeated submission preserves the first call');
	$calls = $db->query("SELECT type, call_direction, user_id, created_at FROM oc_np_crm_activity WHERE deal_id = $dealId AND type = 'call'")->rows;
	verify(count($calls) === 1 && (int)$calls[0]['user_id'] === 2 && $calls[0]['created_at'] === $firstCall
		&& $calls[0]['call_direction'] === 'out', 'First call and its activity are added exactly once');
	$stages = array_column($crm->pipelineStages($pipeline), 'stage_id', 'code');
	$new = (int)$stages['new'];
	$contacted = (int)$stages['contacted'];
	$scheduled = (int)$stages['measure_scheduled'];
	$lost = (int)$stages['lost'];
	$reason = (int)$crm->lostReasons($pipeline)[0]['lost_reason_id'];
	$otherPipelineStage = (int)$crm->getDeal('leader', $companyDeal)['stage_id'];
	verify(count($crm->board('manager', $pipeline)[$new]['deals']) === 1, 'Manager board uses deal ownership scope');
	verify(refusesMove(static function () use ($crm, $pipeline, $dealId, $new, $contacted) {
		$crm->moveStage('accountant', $pipeline, $dealId, $new, $contacted, 0);
	}, 'нет прав'), 'Read-only role cannot move a deal');
	verify(refusesMove(static function () use ($crm, $pipeline, $otherDeal, $new, $contacted) {
		$crm->moveStage('manager', $pipeline, $otherDeal, $new, $contacted, 0);
	}, 'недоступна'), 'Manager cannot move another deal');
	verify(refusesMove(static function () use ($crm, $pipeline, $dealId, $new, $otherPipelineStage) {
		$crm->moveStage('manager', $pipeline, $dealId, $new, $otherPipelineStage, 0);
	}, 'этой воронки'), 'Deals cannot move between pipelines');
	$crm->moveStage('manager', $pipeline, $dealId, $new, $contacted, 0);
	verify(refusesMove(static function () use ($crm, $pipeline, $dealId, $new, $contacted) {
		$crm->moveStage('manager', $pipeline, $dealId, $new, $contacted, 0);
	}, 'недоступна'), 'A stale board post does not duplicate the move');
	verify(refusesMove(static function () use ($crm, $pipeline, $dealId, $contacted, $scheduled) {
		$crm->moveStage('manager', $pipeline, $dealId, $contacted, $scheduled, 0);
	}, 'удобные даты замера'), 'Leaving a stage requires configured fields');
	verify(count($crm->stageChanges('manager', $dealId)) === 1, 'Rejected moves preserve the activity history');
	$crm->saveStageDetails('manager', $dealId, array('address' => 'Проверочный адрес', 'area_m2' => '21.50',
		'amount' => '30000', 'measure_dates' => 'В рабочие дни'));
	$crm->moveStage('manager', $pipeline, $dealId, $contacted, $scheduled, 0);
	$changes = $crm->stageChanges('manager', $dealId);
	verify(count($changes) === 2 && $changes[0]['next_stage'] === 'Замер назначен', 'Moves append ordered changes in the timeline');
	verify(count($crm->listDeals('manager', $pipeline, 1, $scheduled, 'open')) === 1
		&& !$crm->listDeals('manager', $pipeline, 1, $contacted, 'open'), 'List filters scope by stage and state');
	verify(refusesMove(static function () use ($crm, $pipeline, $dealId, $scheduled, $lost) {
		$crm->moveStage('manager', $pipeline, $dealId, $scheduled, $lost, 0);
	}, 'причину провала'), 'Loss requires a valid reason');
	$time = new DateTimeImmutable('2027-01-19 10:00:00', new DateTimeZone('Europe/Moscow'));
	$crm->saveCrew('leader', 0, 'Проверочная бригада', true);
	$crew = (int)$crm->activeCrews()[0]['crew_id'];
	verify(refusesMove(static function () use ($crm) {
		$crm->saveCrew('manager', 0, 'Лишняя бригада', true);
	}, 'руководителю продаж'), 'Manager cannot change installation crews');
	verify($crm->book($crm->role(), $dealId, 4, 'measure', $time, 60), 'Manager books a site visit');
	verify(!$crm->book($crm->role(), $dealId, 4, 'install', $time->modify('+30 minutes'), 60), 'Overlapping time rejected');
	verify(!$crm->book($crm->role(), $otherDeal, 4, 'measure', $time, 60), 'Manager cannot schedule another deal');
	verify($crm->book($crm->role(), $dealId, 4, 'install', $time->modify('+60 minutes'), 60, $crew), 'Adjacent interval accepted with a crew');
	verify(!$crm->book('leader', $otherDeal, 5, 'install', $time->modify('+90 minutes'), 60, $crew), 'A different assignee cannot double-book the same crew');
	verify(count($crm->visits('leader', $time, 4, $crew)) === 1 && !$crm->visits('leader', $time, 5, $crew),
		'The calendar filters by staff and crew');
	$install = (int)$crm->visits('leader', $time, 4, $crew)[0]['task_id'];
	verify($db->query("SELECT remind_at FROM oc_np_crm_task WHERE task_id = $install")->row['remind_at'] === '2027-01-19 10:30:00',
		'Visits schedule a reminder 30 minutes ahead');
	$crm->user->group = 30;
	$crm->user->id = 5;
	verify($crm->role() === 'field' && !$crm->visits($crm->role(), $time), 'Unassigned field staff does not see visits');
	$crm->user->id = 4;
	$visits = $crm->visits($crm->role(), $time);
	verify(count($visits) === 2, 'Field staff sees their two visits');
	$task = (int)$visits[0]['task_id'];
	verify(!$crm->getDeal($crm->role(), $dealId) && $crm->getVisit($crm->role(), $task), 'Field staff sees visit, no direct deal access');
	$crm->user->id = 5;
	verify(!$crm->getVisit($crm->role(), $task) && !$crm->completeVisit($crm->role(), $task, 'fixture.jpg', ''), 'No direct view or completion of unassigned visit');
	$crm->user->id = 4;
	verify($crm->completeVisit($crm->role(), $task, 'fixture.jpg', 'Размер 4 на 5 м'), 'Assigned field staff completes visit');
	$finished = $crm->getVisit($crm->role(), $task);
	verify($finished['status'] === 'done' && $crm->visitEvidence($finished)['photo'] === 'fixture.jpg', 'Completion and evidence stored together');
	verify(!$crm->completeVisit($crm->role(), $task, 'retry.jpg', ''), 'Repeated completion does not duplicate evidence');
	verify($db->query("SELECT audit_id FROM oc_np_audit_log WHERE entity_type = 'task' AND entity_id = $task AND action IN ('create', 'view_pd', 'update')")->num_rows === 4,
		'Creation, personal-data views and completion logged');
	$apiFieldToken = Np\CrmApi::rotate($db, 4, 1);
	$apiField = Np\CrmApi::authenticate($db, $apiGroups, $apiFieldToken);
	$apiOtherField = array('user_id' => 5, 'role' => 'field');
	verify($apiField['role'] === 'field' && !Np\CrmApi::deals($db, $apiField, $dealId)
		&& Np\CrmApi::visits($db, $apiField, $task)[0]['task_id'] == $task
		&& !Np\CrmApi::visits($db, $apiOtherField, $task), 'Field API token only reads assigned visits');
	$db->query("UPDATE oc_user SET status = 0 WHERE user_id = 4");
	verify(!Np\CrmApi::authenticate($db, $apiGroups, $apiFieldToken), 'Disabled staff cannot authenticate with an API token');
	$db->query("UPDATE oc_user SET status = 1 WHERE user_id = 4");
	$apiAccounting = array('user_id' => 6, 'role' => 'accountant');
	verify(!array_key_exists('phone', Np\CrmApi::deals($db, $apiAccounting, $dealId)[0])
		&& !Np\CrmApi::visits($db, $apiAccounting, $task), 'Accounting API omits personal contact fields and visits');

	$db->query("UPDATE oc_np_crm_task SET remind_at = UTC_TIMESTAMP() + INTERVAL 2 HOUR,
		due_at = UTC_TIMESTAMP() + INTERVAL 190 MINUTE WHERE task_id IN ($task, $install)");
	try {
		Np\CrmReminder::sendDue($db, $config, static function () {
			throw new RuntimeException('Telegram unavailable');
		});
		throw new LogicException('Failed delivery should be reported by the worker');
	} catch (RuntimeException $exception) {
		verify($exception->getMessage() === 'Telegram unavailable', 'Telegram transport error is recoverable');
	}
	$send = static function ($settings, $text) use ($install, $dealId) {
		verify(strpos($text, "Монтаж №$install по сделке №$dealId") === 0, 'Only the open visit is sent, using its IDs');
	};
	verify(Np\CrmReminder::sendDue($db, $config, $send) === 1
		&& Np\CrmReminder::sendDue($db, $config, $send) === 0, 'A delivered reminder is excluded from subsequent runs');

	$crm->user->group = 20;
	$crm->user->id = 2;
	$crm->moveStage('leader', $pipeline, $dealId, $scheduled, $lost, $reason);
	$closed = $db->query("SELECT is_closed, closed_at, lost_reason_id FROM oc_np_crm_deal WHERE deal_id = $dealId")->row;
	verify((int)$closed['is_closed'] === 1 && $closed['closed_at'] && (int)$closed['lost_reason_id'] === $reason
		&& empty($crm->board('manager', $pipeline)[$lost]['deals']), 'Closing a lost deal records its reason and removes it from the board');
	verify(count($crm->listDeals('manager', $pipeline, 1, $lost, 'closed')) === 1, 'Closed deals remain on the list');

	$db->query("INSERT INTO oc_np_crm_pipeline SET code = 'report_fixture', name = 'Test reports'");
	$reportPipeline = $db->getLastId();
	$db->query("INSERT INTO oc_np_crm_stage (pipeline_id, code, name, sort, sla_hours, is_won, is_lost) VALUES
		($reportPipeline, 'new', 'Новая', 10, 0.25, 0, 0),
		($reportPipeline, 'paid', 'Оплачено', 20, NULL, 1, 0),
		($reportPipeline, 'lost', 'Провал', 30, NULL, 0, 1)");
	$reportStages = array_column($db->query("SELECT code, stage_id FROM oc_np_crm_stage WHERE pipeline_id = $reportPipeline")->rows, 'stage_id', 'code');
	$crm->saveStage('leader', (int)$reportPipeline, (int)$reportStages['new'], array(
		'name' => 'Входящая', 'color' => '#6955AA', 'sort' => '11', 'sla_hours' => '0.25', 'required' => array('address')));
	$incoming = $crm->pipelineStages((int)$reportPipeline)[0];
	verify($incoming['name'] === 'Входящая' && $incoming['color'] === '#6955AA' && (int)$incoming['sort'] === 11
		&& $incoming['sla_hours'] == 0.25 && json_decode($incoming['required_fields'], true) === array('address'),
		'Leader configures stage label, color, order, SLA and mandatory data');
	$db->query("INSERT INTO oc_np_crm_lost_reason SET pipeline_id = $reportPipeline, code = 'cost', name = 'Бюджет'");
	$reason = $db->getLastId();
	$openOffice = $time->setTime(9, 0)->getTimestamp();
	$earlyCall = $time->setTime(9, 10)->getTimestamp();
	$midday = $time->setTime(12, 0)->getTimestamp();
	$lateCall = $time->setTime(12, 20)->getTimestamp();
	$db->query("INSERT INTO oc_np_crm_deal (pipeline_id, stage_id, title, source, lost_reason_id, created_at, first_call_at) VALUES
		($reportPipeline, {$reportStages['paid']}, 'Report paid', 'organic_yandex', NULL, FROM_UNIXTIME($openOffice), FROM_UNIXTIME($earlyCall)),
		($reportPipeline, {$reportStages['lost']}, 'Report lost', 'organic_yandex', $reason, FROM_UNIXTIME($midday), FROM_UNIXTIME($lateCall)),
		($reportPipeline, {$reportStages['new']}, 'Report open', NULL, NULL, '2027-01-19 23:59:59', NULL),
		($reportPipeline, {$reportStages['new']}, 'Report before', '', NULL, '2027-01-18 23:59:59', NULL),
		($reportPipeline, {$reportStages['new']}, 'Report after', '', NULL, '2027-01-20 00:00:00', NULL)");
	$reportDeals = array_column($db->query("SELECT deal_id, title FROM oc_np_crm_deal WHERE pipeline_id = $reportPipeline")->rows, 'deal_id', 'title');
	$db->query("INSERT INTO oc_np_crm_payment (deal_id, kind, amount, status, paid_at) VALUES
		({$reportDeals['Report paid']}, 'prepay', 850, 'paid', '2027-01-19 12:00:00'),
		({$reportDeals['Report paid']}, 'refund', 50, 'paid', '2027-01-19 12:30:00'),
		({$reportDeals['Report before']}, 'surcharge', 200, 'paid', '2027-01-19 13:15:00'),
		({$reportDeals['Report paid']}, 'installment', 300, 'planned', '2027-01-19 14:00:00'),
		({$reportDeals['Report paid']}, 'prepay', 450, 'paid', '2027-01-20 11:00:00'),
		({$reportDeals['Report paid']}, 'refund', 50, 'paid', '2027-02-01 11:00:00')");
	$db->query("INSERT INTO oc_np_crm_task (deal_id, type, title, due_at, status, duration_min) VALUES
		({$reportDeals['Report open']}, 'measure', 'Report visit', '2027-01-19 12:00:00', 'done', 30),
		({$reportDeals['Report open']}, 'measure', 'Report visit', '2027-01-19 13:00:00', 'open', 60),
		({$reportDeals['Report open']}, 'measure', 'Report visit', '2027-01-19 14:00:00', 'canceled', 90)");
	$report = $crm->report('leader', $reportPipeline, $time, $time);
	verify($report['total'] === 3 && $report['won'] === 1 && $report['conversion'] === 33.3, 'Report conversion uses the selected cohort');
	verify($report['sources'][0]['source'] === 'organic_yandex' && (int)$report['sources'][0]['deals'] === 2
		&& $report['reasons'][0]['name'] === 'Бюджет', 'Report groups deals by source and loss reason');
	verify((int)$report['revenue'] === 1000, 'Revenue is by payment date, excluding plans and subtracting refunds');
	$monthly = $crm->report('leader', $reportPipeline, $time, $time->modify('+1 month'));
	verify(array_map('intval', array_column($monthly['revenue_by_month'], 'total', 'month')) === array('2027-01' => 1450, '2027-02' => -50)
		&& (int)$monthly['revenue'] === 1400, 'Revenue includes the net sum for each month of the period');
	verify((int)$report['calls']['recorded'] === 2 && (float)$report['calls']['average_minutes'] === 15.0
		&& (int)$report['calls']['on_time'] === 1 && $report['sla_minutes'] == 15, 'First call average and SLA use recorded calls');
	$friday = $time->modify('last friday')->setTime(17, 55);
	$mondayCall = $time->modify('last monday')->setTime(9, 5);
	$db->query("UPDATE oc_np_crm_deal SET created_at = FROM_UNIXTIME({$friday->getTimestamp()}),
		first_call_at = FROM_UNIXTIME({$mondayCall->getTimestamp()}) WHERE deal_id = {$reportDeals['Report paid']}");
	$weekend = $crm->report('leader', $reportPipeline, $friday, $time);
	verify((int)$weekend['calls']['recorded'] === 2 && (float)$weekend['calls']['average_minutes'] === 15.0
		&& (int)$weekend['calls']['on_time'] === 1, 'First call SLA excludes Friday evening and the weekend');
	$hours = array_fill(0, 7, array('', ''));
	$hours[1] = array('11:00', '14:00');
	$hours[4] = array('09:00', '17:56');
	$crm->config->hours = $hours;
	$adjusted = $crm->report('leader', $reportPipeline, $friday, $time);
	verify((int)$adjusted['calls']['recorded'] === 2 && (float)$adjusted['calls']['average_minutes'] === 10.5
		&& (int)$adjusted['calls']['on_time'] === 1, 'First call reports use the same custom hours as the website');
	$crm->config->hours = null;
	verify(count($report['visits']) === 1 && (int)$report['visits'][0]['minutes'] === 90 && (int)$report['visits'][0]['visits'] === 2,
		'The crew report excludes canceled visits');
	foreach (array('manager', 'field', 'accountant', '') as $denied) {
		verify(!$crm->report($denied, $reportPipeline, $time, $time), 'Other roles cannot read CRM reports');
	}
	$unpaid = (int)$reportDeals['Report open'];
	$crm->saveStageDetails('leader', $unpaid, array('address' => 'Проверочный адрес', 'area_m2' => '', 'amount' => '2000.10'));
	$db->query("UPDATE oc_np_crm_deal SET paid_amount = 2000.09 WHERE deal_id = $unpaid");
	verify(refusesMove(static function () use ($crm, $reportPipeline, $unpaid, $reportStages) {
		$crm->moveStage('leader', $reportPipeline, $unpaid, (int)$reportStages['new'], (int)$reportStages['paid'], 0);
	}, 'полная оплата'), 'The Paid stage refuses an underpaid deal to the kopek');
	$db->query("UPDATE oc_np_crm_deal SET paid_amount = 2000.10 WHERE deal_id = $unpaid");
	$crm->moveStage('leader', $reportPipeline, $unpaid, (int)$reportStages['new'], (int)$reportStages['paid'], 0);
	verify((int)$crm->getDeal('leader', $unpaid)['is_closed'] === 1, 'Full payment closes the deal');
	$db->query("UPDATE oc_np_crm_deal SET ym_client_id = '133591247640966458', yclid = '1919', amount = 9999
		WHERE deal_id = $unpaid");
	$db->query("UPDATE oc_np_crm_activity SET created_at = FROM_UNIXTIME($midday)
		WHERE deal_id = $unpaid AND type = 'stage'");
	$db->query("UPDATE oc_np_crm_deal SET yclid = '2929' WHERE deal_id = {$reportDeals['Report paid']}");
	$paidStage = (int)$reportStages['paid'];
	$afternoon = $time->setTime(16, 0)->getTimestamp();
	$tomorrow = $time->modify('+1 day');
	$db->query("INSERT INTO oc_np_crm_activity (deal_id, type, payload, created_at) VALUES
		($unpaid, 'stage', JSON_OBJECT('to', $paidStage, 'amount', '9999.00'), FROM_UNIXTIME($afternoon)),
		({$reportDeals['Report paid']}, 'stage', JSON_OBJECT('to', $paidStage), FROM_UNIXTIME($earlyCall)),
		($unpaid, 'stage', JSON_OBJECT('to', $paidStage, 'amount', '999.00'), FROM_UNIXTIME({$tomorrow->getTimestamp()}))");
	$clientRows = $crm->offlineConversions('leader', $reportPipeline, 'client_id', $time, $time);
	$clickRows = $crm->offlineConversions('admin', $reportPipeline, 'yclid', $time, $time);
	verify(Np\CrmConversions::csv('client_id', $clientRows) === "ClientId,Target,DateTime,Price,Currency\r\n133591247640966458,crm_paid,$midday,2000.10,RUB\r\n",
		'The CSV uses the first stage transition, time zone and amount snapshot without rounding the identifier');
	verify(Np\CrmConversions::csv('yclid', $clickRows) === "yclid,Target,DateTime,Price,Currency\r\n2929,crm_paid,$earlyCall,,\r\n",
		'Fallback click export excludes ClientId matches and omits unavailable historical amounts');
	verify(!$crm->offlineConversions('manager', $reportPipeline, 'client_id', $time, $time)
		&& !$crm->offlineConversions('leader', $reportPipeline, 'client_id', $tomorrow, $tomorrow),
		'Conversion exports are scoped to supervisors and subsequent periods omit repeated transitions');

	$moscow = new DateTimeZone('Europe/Moscow');
	$slaStart = (new DateTimeImmutable('2025-03-07 17:55:00', $moscow))->getTimestamp();
	$slaBoundary = (new DateTimeImmutable('2025-03-10 09:10:00', $moscow))->getTimestamp();
	$db->query("INSERT INTO oc_np_crm_pipeline SET code = 'sla_fixture', name = 'Test first call alerts'");
	$slaPipeline = $db->getLastId();
	$db->query("INSERT INTO oc_np_crm_stage (pipeline_id, code, name, sort) VALUES ($slaPipeline, 'new', 'Новая', 10)");
	$slaStage = $db->getLastId();
	$db->query("INSERT INTO oc_np_crm_deal (pipeline_id, stage_id, title, created_at, first_call_at, is_closed) VALUES
		($slaPipeline, $slaStage, 'SLA fixture uncalled', FROM_UNIXTIME($slaStart), NULL, 0),
		($slaPipeline, $slaStage, 'SLA fixture called', FROM_UNIXTIME($slaStart), FROM_UNIXTIME($slaBoundary), 0),
		($slaPipeline, $slaStage, 'SLA fixture closed', FROM_UNIXTIME($slaStart), NULL, 1)");
	$slaDeal = (int)$db->query("SELECT deal_id FROM oc_np_crm_deal WHERE pipeline_id = $slaPipeline AND title = 'SLA fixture uncalled'")->row['deal_id'];
	$overdueAt = $slaBoundary + 1;
	$overdue = Np\CrmSchedule::overdueFirstCalls($db, $overdueAt, 10);
	verify(!Np\CrmSchedule::overdueFirstCalls($db, $slaBoundary, 10) && count($overdue) === 1
		&& (int)$overdue[0]['deal_id'] === $slaDeal && (float)$overdue[0]['sla_minutes'] === 15.0,
		'First call falls overdue after 15 working minutes spanning the weekend, only when open and uncalled');
	$customBoundary = (new DateTimeImmutable('2025-03-11 11:14:00', $moscow))->getTimestamp();
	$customOverdue = Np\CrmSchedule::overdueFirstCalls($db, $customBoundary + 1, 10, 0, false, $hours);
	verify(!Np\CrmSchedule::overdueFirstCalls($db, $customBoundary, 10, 0, false, $hours)
		&& count($customOverdue) === 1 && (int)$customOverdue[0]['deal_id'] === $slaDeal,
		'Configured Friday and Tuesday hours determine the first-call deadline across closed days');
	verify(!$crm->overdueFirstCalls('manager', 10) && Np\CrmReminder::sendFirstCalls($db, $config, null, $overdueAt) === 0,
		'First-call alerts are supervisor-only, with email disabled unless a recipient is configured');
	$leaderEmail = new class {
		public function get($key) { return $key === 'module_np_crm_first_call_email' ? 'leader@example.test' : null; }
	};
	try {
		Np\CrmReminder::sendFirstCalls($db, $leaderEmail, static function () {
			throw new RuntimeException('SLA transport failure fixture');
		}, $overdueAt);
		throw new LogicException('Failed transport should leave the alert pending');
	} catch (RuntimeException $exception) {
		verify($exception->getMessage() === 'SLA transport failure fixture', 'SLA transport failure reported');
	}
	$sendSlaAlert = static function ($config, $letter, $recipient) use ($slaDeal) {
		verify($recipient === 'leader@example.test' && strpos($letter['text'], "№$slaDeal") !== false
			&& strpos($letter['text'], 'fixture') === false, 'SLA email sends only the deal ID to the configured leader');
	};
	verify(Np\CrmReminder::sendFirstCalls($db, $leaderEmail, $sendSlaAlert, $overdueAt) === 1
		&& Np\CrmReminder::sendFirstCalls($db, $leaderEmail, $sendSlaAlert, $overdueAt) === 0,
		'An undelivered alert is retried and a delivered alert is skipped on future runs');

	$db->query("INSERT INTO oc_np_crm_deal (pipeline_id, stage_id, title, amount, address) VALUES
		($reportPipeline, {$reportStages['new']}, 'Payment fixture one', 100.10, 'Проверочный адрес'),
		($reportPipeline, {$reportStages['new']}, 'Payment fixture two', 210.20, 'Проверочный адрес'),
		($reportPipeline, {$reportStages['new']}, 'Payment fixture three', 400.30, 'Проверочный адрес'),
		($reportPipeline, {$reportStages['new']}, 'Payment fixture no contract', 50.00, 'Проверочный адрес')");
	$paymentDeals = $db->query("SELECT deal_id, amount FROM oc_np_crm_deal
		WHERE pipeline_id = $reportPipeline AND title LIKE 'Payment fixture %' ORDER BY deal_id")->rows;
	$paymentInput = static function ($amount, $kind = 'prepay', $status = 'paid') {
		return array('request_key' => bin2hex(random_bytes(16)), 'amount' => $amount,
			'kind' => $kind, 'method' => 'bank', 'status' => $status, 'due_at' => '2027-01-19');
	};
	$noContract = (int)$paymentDeals[3]['deal_id'];
	$crm->savePayment('accountant', $reportPipeline, $noContract, $paymentInput('50'));
	verify(!(int)$crm->getDeal('accountant', $noContract)['is_closed'], 'Full payment does not close a deal before the contract is signed');
	foreach (array_slice($paymentDeals, 0, 3) as $index => $fixture) {
		$fixtureId = (int)$fixture['deal_id'];
		$amount = $fixture['amount'];
		$db->query("INSERT INTO oc_np_crm_document SET deal_id = $fixtureId, type = 'contract',
			number = 'F4-TEST-$index', issued_on = CURRENT_DATE, file = 'fixture.pdf', total = $amount, status = 'signed'");
		$prepay = $paymentInput('0,10');
		verify(refusesMove(static function () use ($crm, $reportPipeline, $fixtureId, $prepay) {
			$crm->savePayment('manager', $reportPipeline, $fixtureId, $prepay);
		}, 'бухгалтер'), 'A manager cannot post a payment');
		$crm->savePayment('accountant', $reportPipeline, $fixtureId, $prepay);
		$crm->savePayment('accountant', $reportPipeline, $fixtureId, $prepay);
		$deal = $crm->getDeal('accountant', $fixtureId);
		verify($deal['paid_amount'] === '0.10' && !(int)$deal['is_closed'], 'A duplicate request does not record a second partial payment');
		$remainder = Np\CrmPayment::amount(Np\CrmPayment::cents($amount) - 10);
		$crm->savePayment('accountant', $reportPipeline, $fixtureId, $paymentInput($remainder, 'installment', 'planned'));
		$planned = (int)$crm->payments('accountant', $fixtureId, 1)[0]['payment_id'];
		verify($crm->getDeal('accountant', $fixtureId)['paid_amount'] === '0.10', 'A planned installment does not count until paid');
		$crm->savePayment('accountant', $reportPipeline, $fixtureId, array('payment_id' => $planned, 'status' => 'paid'));
		$crm->savePayment('accountant', $reportPipeline, $fixtureId, array('payment_id' => $planned, 'status' => 'paid'));
		$deal = $crm->getDeal('accountant', $fixtureId);
		verify($deal['paid_amount'] === $amount && (int)$deal['is_closed'], 'Exactly paid signed contract automatically closes the deal');
		verify(count($crm->stageChanges('accountant', $fixtureId)) === 1, 'Payment closes the deal only once');
	}
	$refund = $paymentInput('0.01', 'refund');
	verify(refusesMove(static function () use ($crm, $reportPipeline, $fixtureId, $paymentInput) {
		$crm->savePayment('accountant', $reportPipeline, $fixtureId, $paymentInput('1000', 'refund'));
	}, 'Итоговая'), 'Refund above net receipts is rolled back');
	$crm->savePayment('accountant', $reportPipeline, $fixtureId, $refund);
	$deal = $crm->getDeal('accountant', $fixtureId);
	verify($deal['paid_amount'] === '400.29' && !(int)$deal['is_closed'], 'Refund returns deal to its last active stage');
	verify(count($crm->payments('accountant', $fixtureId, 1)) === 3 && count($crm->stageChanges('accountant', $fixtureId)) === 2,
		'The payment ledger and stage history record a single refund');

	require DIR_SYSTEM . 'library/np/crmdocument.php';
	$seller = Np\CrmDocument::seller(array('name' => 'Проверочный исполнитель', 'inn' => '0000000000',
		'ogrn' => '0000000000000', 'address' => 'Проверочный адрес', 'bank' => 'Проверочный банк',
		'contract_terms' => 'Синтетические условия договора'));
	$customer = array('name' => 'Проверочный заказчик');
	$items = array(array('title' => 'Монтаж и материалы', 'qty' => '6,25', 'unitPrice' => '7.13'),
		array('title' => '', 'qty' => '', 'unitPrice' => ''));
	foreach (array('estimate', 'contract', 'invoice') as $type) {
		$document = Np\CrmDocument::details($type, $seller, $customer, $items);
		verify($document['total'] === '44.56' && count($document['lines']) === 1,
			'PDF estimate uses rounded line totals and skips empty rows');
	}
	verify(refusesMove(static function () use ($seller, $customer, $items) {
		Np\CrmDocument::details('act', $seller, $customer, $items);
	}, 'согласованный'), 'Act requires configured terms');
	verify(array_keys(Np\CrmDocument::typesForRole('accountant')) === array('act', 'invoice'),
		'Accounting document access is scoped to acts and invoices');

	$pdfVendor = getenv('NP_TEST_CRM_PDF_VENDOR');
	if ($pdfVendor !== false) {
		verify(is_file($pdfVendor . '/autoload.php'), 'PDF integration requires installed Composer dependencies');
		$storage = sys_get_temp_dir() . '/' . DB_DATABASE . '-pdf/';
		define('DIR_STORAGE', $storage);
		define('DIR_APPLICATION', DIR_SYSTEM . '../admin/');
		mkdir($storage . 'np-crm-pdf', 0700, true);
		symlink(realpath($pdfVendor), $storage . 'np-crm-pdf/vendor');
		try {
			$crm->config = new class($seller) {
				private $seller;
				public function __construct(array $seller) { $this->seller = $seller; }
				public function get($key) {
					return $key === 'module_np_crm_docs_seller' ? array_replace($this->seller, array('act_terms' => 'Проверочный акт')) : null;
				}
			};
			$input = array('customer' => $customer['name'], 'items' => array(
				array('title' => 'Монтаж и материалы', 'qty' => '1', 'unitPrice' => '400.30')));
			foreach (array('estimate', 'contract', 'act', 'invoice') as $type) {
				$input['type'] = $type;
				$input['document_key'] = bin2hex(random_bytes(16));
				$crm->createDocument('leader', $fixtureId, $input);
				$crm->createDocument('leader', $fixtureId, $input);
			}
			$documents = array_filter($crm->documents('leader', $fixtureId), static function ($doc) {
				return preg_match('/\A[a-f0-9]{48}\.pdf\z/', $doc['file']);
			});
			verify(count($documents) === 4 && count($crm->documents('accountant', $fixtureId)) === 2,
				'Four retried PDF requests are stored once each and accountant sees permitted documents');
			foreach ($documents as $document) {
				$path = $storage . 'np-crm-documents/' . $document['file'];
				verify(file_get_contents($path, false, null, 0, 5) === '%PDF-' && (fileperms($path) & 0777) === 0600,
					'Generated PDF is readable in private storage');
			}
			$input['type'] = 'estimate';
			$input['document_key'] = bin2hex(random_bytes(16));
			$crm->createDocument('leader', $noContract, $input);
			verify($crm->documents('leader', $noContract)[0]['number'] === 'SM-000002',
				'Numbering continues across deals with the same document type');
		} finally {
			foreach (glob($storage . 'np-crm-documents/*.pdf') as $file) {
				unlink($file);
			}
			if (is_dir($storage . 'np-crm-documents')) {
				rmdir($storage . 'np-crm-documents');
			}
			unlink($storage . 'np-crm-pdf/vendor');
			rmdir($storage . 'np-crm-pdf');
			rmdir($storage);
		}
	}

	$crm->config = new class {
		public function get($key) { return array('leader' => 10, 'manager' => 20, 'field' => 30, 'accountant' => 40); }
	};
	$crm->user->id = 2;
	$intake = array(
		'phone' => '8 (900) 000-04-56', 'name' => 'Проверочный контакт', 'address' => 'Проверочный адрес',
		'consent' => '1', 'source' => 'phone', 'intake_key' => bin2hex(random_bytes(16)),
	);
	verify(refusesMove(static function () use ($crm, $pipeline, $intake) {
		$crm->createDeal('field', $pipeline, 0, $intake);
	}, 'Создание сделки недоступно.'), 'Visit-only users cannot initiate manual deals');
	verify(refusesMove(static function () use ($crm, $pipeline, $intake) {
		$crm->createDeal('manager', $pipeline, 0, array_replace($intake, array('consent' => '')));
	}, 'Подтвердите'), 'Manual intake requires confirmed consent');
	$manual = $crm->createDeal('manager', $pipeline, 3, $intake);
	$manualId = (int)$manual['deal_id'];
	$record = $crm->getDeal('manager', $manualId);
	verify($manual['created'] && $record['phone'] === '+79000000456' && (int)$record['responsible_id'] === 2
		&& $record['stage_code'] === 'new' && $record['consent_pd_version'] === NpLeadForm::CONSENT_VERSION
		&& !empty($record['first_call_at']), 'Incoming call creates an owned deal and records consent and the call');
	$submittedAgain = $crm->createDeal('manager', $pipeline, 0, array_replace($intake, array('phone' => '+79000000456')));
	verify(!$submittedAgain['created'] && (int)$submittedAgain['deal_id'] === $manualId
		&& $db->query("SELECT activity_id FROM oc_np_crm_activity WHERE deal_id = $manualId AND call_direction = 'in'")->num_rows === 1,
		'Retried call opens the same deal and retains a single call activity');
	$crm->user->id = 3;
	verify(refusesMove(static function () use ($crm, $pipeline, $intake) {
		$crm->createDeal('manager', $pipeline, 0, $intake);
	}, 'Сделка недоступна.'), 'Managers cannot create duplicates or view another manager’s deal');
	$servicePipeline = (int)$db->query("SELECT pipeline_id FROM oc_np_crm_pipeline WHERE code = 'service'")->row['pipeline_id'];
	verify(refusesMove(static function () use ($crm, $servicePipeline, $intake) {
		$crm->createDeal('manager', $servicePipeline, 0, $intake);
	}, 'Сделка недоступна.'), 'Managers cannot acquire another contact through a different pipeline');
	$crm->user->id = 1;
	$manualService = $crm->createDeal('leader', $servicePipeline, 3, array_replace($intake, array('source' => 'manual')));
	verify($manualService['created'] && $crm->getDeal('leader', $manualService['deal_id'])['stage_code'] === 'request',
		'Leader can select a manager and open a service deal');

	$form->request->post = array('form_id' => 'callback', 'phone' => '+79000000456', 'consent' => '1');
	$form->request->server['REMOTE_ADDR'] = '192.0.2.77';
	$form->index();
	verify($form->response->body['ok'], 'Submit a site lead matching the manual contact');
	$followUp = (int)$form->response->body['id'];
	$delivery->run();
	verify((int)$db->query("SELECT deal_id FROM oc_np_lead WHERE lead_id = $followUp")->row['deal_id'] === $manualId,
		'Manual and website intake share the same 30-day deduplication');
	$noteKey = bin2hex(random_bytes(16));
	verify($crm->addNote('leader', $manualId, 'Уточнили <размер>.', $noteKey)
		&& $crm->addNote('leader', $manualId, 'Уточнили <размер>.', $noteKey), 'Retrying a comment is safe');
	$events = $crm->timeline('leader', $manualId);
	$byType = array_count_values(array_column($events, 'type'));
	ksort($byType);
	verify($byType === array('call' => 1, 'email' => 1, 'lead' => 1, 'note' => 1),
		'Timeline includes one call, email, lead and comment');
	verify(array_column($events, 'note', 'type')['note'] === 'Уточнили <размер>.',
		'Timeline returns the literal note text for escaping by Twig');
	$crm->user->id = 3;
	verify(!$crm->timeline('manager', $manualId) && !$crm->addNote('manager', $manualId, 'Чужая сделка', $noteKey)
		&& !$crm->timeline('accountant', $manualId), 'Timeline reads and writes respect the deal scope');
	$moscow = new DateTimeImmutable('now', new DateTimeZone('Europe/Moscow'));
	verify(!$crm->createTask('manager', $manualId, 'payment', $moscow->modify('-15 minutes'), 3), 'Managers cannot book tasks on a foreign deal');
	$crm->user->id = 2;
	$deadline = $moscow->modify('-15 minutes');
	verify($crm->createTask('manager', $manualId, 'payment', $deadline, 3)
		&& $crm->createTask('manager', $manualId, 'payment', $deadline, 3), 'Task retry succeeds for the responsible manager');
	$openTasks = $crm->tasks('manager', $manualId, 10);
	$paymentTask = (int)$openTasks[0]['task_id'];
	verify(count($openTasks) === 1 && (int)$openTasks[0]['assignee_id'] === 2 && (int)$openTasks[0]['overdue'] === 1
		&& count($crm->tasks('manager', 0, 10, 0, true)) === 1, 'A payment task appears once and marks the dashboard overdue');
	verify($crm->finishTask('manager', $manualId, $paymentTask, 'done') && $crm->finishTask('manager', $manualId, $paymentTask, 'done')
		&& !$crm->finishTask('manager', $manualId, $paymentTask, 'canceled') && !$crm->tasks('manager', 0, 10, 0, true),
		'Completion is idempotent and removes the overdue indicator');
	verify($crm->createTask('manager', $manualId, 'call', $moscow->modify('+15 minutes'), 2)
		&& (int)$crm->tasks('manager', $manualId, 10)[0]['due_soon'] === 1, 'An upcoming call is highlighted on the deal');
	$sendTask = static function ($settings, $text) use ($manualId) {
		verify(preg_match('/\AЗвонок №[0-9]+ по сделке №' . $manualId . ' · /u', $text) === 1,
			'Call reminders reuse Telegram with the task and deal IDs');
	};
	verify(Np\CrmReminder::sendDue($db, $config, $sendTask) === 1 && Np\CrmReminder::sendDue($db, $config, $sendTask) === 0,
		'The same ordinary task does not send a second Telegram reminder');
	$crm->user->id = 1;
	$db->query("UPDATE oc_np_crm_deal SET created_at = NOW() - INTERVAL 31 DAY WHERE deal_id = $manualId");
	$outsideWindow = $crm->createDeal('leader', $pipeline, 0, array_replace($intake, array('source' => 'manual')));
	verify($outsideWindow['created'] && (int)$outsideWindow['deal_id'] !== $manualId, 'More than 30 days opens a new deal');

	require DIR_SYSTEM . 'library/np/crmprivacy.php';
	$private = $crm->privacyContact(0, '+79000000456');
	$contactId = (int)$private['contact_id'];
	$photo = str_repeat('a', 48) . '.jpg';
	$pdf = str_repeat('b', 48) . '.pdf';
	if (!defined('DIR_STORAGE')) {
		define('DIR_STORAGE', sys_get_temp_dir() . '/' . DB_DATABASE . '-privacy/');
		define('DIR_APPLICATION', DIR_SYSTEM . '../admin/');
	}
	mkdir(DIR_STORAGE . 'np-crm-visits/' . $photo, 0700, true);
	mkdir(DIR_STORAGE . 'np-crm-documents', 0700);
	file_put_contents(DIR_STORAGE . 'np-crm-documents/' . $pdf, 'Synthetic document');
	try {
		$db->query("UPDATE oc_np_crm_deal SET amount=1500.10, paid_amount=600.11, ym_client_id='1234567890123456',
			stage_data=JSON_OBJECT('contact','Synthetic client'), utm=JSON_OBJECT('utm_term','Synthetic client') WHERE deal_id=$manualId");
		$db->query("INSERT INTO oc_np_crm_activity (deal_id, type, payload) VALUES
			($manualId,'file', JSON_OBJECT('photo','$photo','notes','Synthetic note')),
			($manualId,'stage',JSON_OBJECT('from',1,'to',2,'amount','1500.10','text','Synthetic client'))");
		$db->query("INSERT INTO oc_np_crm_document (deal_id,type,number,issued_on,file,items) VALUES
			($manualId,'estimate','TEST-PRIVATE',CURRENT_DATE,'$pdf',JSON_OBJECT('customer','Synthetic client'))");
		$db->query("INSERT INTO oc_np_crm_payment (deal_id,amount,paid_at,comment) VALUES ($manualId,600.11,NOW(),'Synthetic contact')");
		$db->query("UPDATE oc_np_lead SET file_path='legacy-upload' WHERE lead_id=$followUp");
		verify(refusesMove(static function () use ($db, $contactId) {
			Np\CrmPrivacy::erase($db, $contactId, 1);
		}, 'прежнего формата') && $crm->privacyContact($contactId, null)['phone'] === '+79000000456',
			'An unknown legacy attachment leaves the entire contact untouched');
		$db->query("UPDATE oc_np_lead SET file_path=NULL WHERE lead_id=$followUp");
		$day = $moscow->setTime(0, 0);
		$beforePrivacy = $crm->report('leader', $pipeline, $day->modify('-40 days'), $day->modify('+1 day'));
		Np\CrmPrivacy::erase($db, $contactId, 1);
		Np\CrmPrivacy::erase($db, $contactId, 1);
		$afterPrivacy = $crm->report('leader', $pipeline, $day->modify('-40 days'), $day->modify('+1 day'));
		$archive = $crm->getDeal('leader', $manualId);
		verify($archive['anonymized_at'] && $archive['contact_id'] === null && $archive['address'] === null
			&& $archive['paid_amount'] === '600.11' && $archive['amount'] === '1500.10'
			&& $beforePrivacy === $afterPrivacy && !$crm->privacyContact($contactId, null)
			&& !$crm->addNote('leader', $manualId, 'Новая заметка', $noteKey),
			'Anonymization protects deals from further edits and preserves the report');
		verify(!$db->query("SELECT 1 FROM oc_np_crm_deal WHERE contact_id=$contactId OR (deal_id=$manualId
			AND (ym_client_id IS NOT NULL OR utm IS NOT NULL OR stage_data IS NOT NULL))")->num_rows
			&& !$db->query("SELECT 1 FROM oc_np_lead_queue WHERE lead_id=$followUp")->num_rows
			&& $db->query("SELECT phone, anonymized_at FROM oc_np_lead WHERE lead_id=$followUp")->row['anonymized_at']
			&& $db->query("SELECT COUNT(*) AS n FROM oc_np_audit_log WHERE entity_type='contact' AND entity_id=$contactId
				AND action='anonymize'")->row['n'] == 1, 'All related deals and lead deliveries are scrubbed and the audit is idempotent');
		verify(!$db->query("SELECT 1 FROM oc_np_crm_activity WHERE deal_id=$manualId
			AND (contact_id IS NOT NULL OR JSON_EXTRACT(payload, '$.text') IS NOT NULL OR JSON_EXTRACT(payload, '$.photo') IS NOT NULL)")->num_rows
			&& $db->query("SELECT COUNT(*) AS n FROM oc_np_crm_task WHERE deal_id=$manualId AND status='canceled'")->row['n'] == 1
			&& $db->query("SELECT COUNT(*) AS n FROM oc_np_crm_document WHERE deal_id=$manualId AND file IS NULL AND items IS NULL")->row['n'] == 1,
			'Notes, photos and PDF contents disappear and the upcoming contact task is canceled');
		verify(Np\CrmPrivacy::purgeFiles($db, $contactId) === 1 && !file_exists(DIR_STORAGE . 'np-crm-documents/' . $pdf),
			'The private PDF is purged and a filesystem failure remains queued');
		rmdir(DIR_STORAGE . 'np-crm-visits/' . $photo);
		file_put_contents(DIR_STORAGE . 'np-crm-visits/' . $photo, 'Synthetic photo');
		verify(Np\CrmPrivacy::purgeFiles($db) === 0 && !file_exists(DIR_STORAGE . 'np-crm-visits/' . $photo),
			'The worker retries removal of a private photo');
		$crm->user->id = 2;
		verify(refusesMove(static function () use ($crm, $pipeline, $intake) {
			$crm->createDeal('manager', $pipeline, 0, $intake);
		}, 'Форма уже отправлена'), 'Anonymization preserves the incoming call request key');
		$fresh = $crm->createDeal('manager', $pipeline, 0, array_replace($intake, array('intake_key' => bin2hex(random_bytes(16)))));
		verify($fresh['created'] && (int)$crm->getDeal('manager', $fresh['deal_id'])['contact_id'] !== $contactId,
			'A later consent creates a new contact without relinking to anonymized deals');
	} finally {
		foreach (array('np-crm-documents/' . $pdf, 'np-crm-visits/' . $photo) as $path) {
			if (is_file(DIR_STORAGE . $path)) {
				unlink(DIR_STORAGE . $path);
			} elseif (is_dir(DIR_STORAGE . $path)) {
				rmdir(DIR_STORAGE . $path);
			}
		}
		rmdir(DIR_STORAGE . 'np-crm-documents');
		rmdir(DIR_STORAGE . 'np-crm-visits');
		rmdir(DIR_STORAGE);
	}

	$db->query("START TRANSACTION");
	$db->query("INSERT INTO oc_np_lead (uuid, type, form_id, name, phone, address, calc_total, consent_pd, consent_pd_at, created_at)
		VALUES (UUID(), 'callback', 'callback', 'Archive F4', '+79000000457', 'Old address', 1200.10, 1,
			UTC_TIMESTAMP() - INTERVAL 3 YEAR, UTC_TIMESTAMP() - INTERVAL 3 YEAR)");
	$expired = (int)$db->getLastId();
	$delivery->enqueue($expired, 'callback');
	$db->query("INSERT INTO oc_np_lead (uuid, type, form_id, name, phone, consent_pd, consent_pd_at)
		VALUES (UUID(), 'callback', 'callback', 'Current F4', '+79000000457', 1, UTC_TIMESTAMP())");
	$current = (int)$db->getLastId();
	$delivery->enqueue($current, 'callback');
	$db->query("INSERT INTO oc_np_lead (uuid, type, file_path, created_at)
		VALUES (UUID(), 'b2b', 'legacy-file', UTC_TIMESTAMP() - INTERVAL 4 YEAR)");
	$legacy = (int)$db->getLastId();
	$db->query("COMMIT");
	$deal = (int)$db->query("SELECT deal_id FROM oc_np_lead WHERE lead_id = $expired")->row['deal_id'];
	$counts = Np\CrmPrivacy::retentionCounts($db);
	verify((int)$counts['expired'] === 2 && (int)$counts['with_files'] === 1 && Np\CrmPrivacy::expireLeads($db) === 0,
		'The inactive retention policy reports expired records and does not erase them');
	Np\CrmPrivacy::setRetention($db, true, 1);
	Np\CrmPrivacy::setRetention($db, true, 1);
	$db->query("UPDATE oc_np_lead_queue SET status = 'failed' WHERE lead_id = $expired AND channel = 'email'");
	$expiredJob = (int)$db->query("SELECT queue_id FROM oc_np_lead_queue WHERE lead_id = $expired AND channel = 'email'")->row['queue_id'];
	verify($expiredJob && !$delivery->retryFailed($expired, $expiredJob, 1) && $delivery->run(12, $expired) === 0,
		'Expired leads are not delivered or requeued while they wait for anonymization');
	verify(Np\CrmPrivacy::expireLeads($db) === 1 && Np\CrmPrivacy::expireLeads($db) === 0,
		'The same eligible application is anonymized once');
	$old = $db->query("SELECT * FROM oc_np_lead WHERE lead_id = $expired")->row;
	$preserved = $db->query("SELECT d.lead_id, d.title, d.address, c.phone, c.consent_lead_id, l.deal_id
		FROM oc_np_lead l JOIN oc_np_crm_deal d ON d.deal_id = l.deal_id
		JOIN oc_np_crm_contact c ON c.contact_id = l.contact_id WHERE l.lead_id = $current")->row;
	verify($old['anonymized_at'] && $old['phone'] === null && $old['contact_id'] === null && $old['deal_id'] === null
		&& $old['address'] === null && $old['consent_pd_at'] === null && $old['calc_total'] === '1200.10'
		&& $preserved['lead_id'] === null && $preserved['title'] === 'Сделка №' . $deal
		&& $preserved['address'] === 'Old address' && $preserved['phone'] === '+79000000457'
		&& (int)$preserved['consent_lead_id'] === $current && (int)$preserved['deal_id'] === $deal,
		'Retention detaches the expired request and preserves the current consent, deal and financial totals');
	verify(!$db->query("SELECT queue_id FROM oc_np_lead_queue WHERE lead_id = $expired")->num_rows
		&& !$db->query("SELECT activity_id FROM oc_np_crm_activity WHERE lead_id = $expired")->num_rows
		&& !$db->query("SELECT event_id FROM oc_np_lead_event WHERE lead_id = $expired AND payload IS NOT NULL")->num_rows
		&& $db->query("SELECT event_id FROM oc_np_lead_event WHERE lead_id = $expired AND type = 'anonymized'")->num_rows === 1
		&& $db->query("SELECT audit_id FROM oc_np_audit_log WHERE action = 'anonymize' AND entity_type = 'lead'
			AND entity_id = $expired AND actor = 'cron'")->num_rows === 1
		&& $db->query("SELECT audit_id FROM oc_np_audit_log WHERE action = 'update' AND entity_type = 'retention_policy'")->num_rows === 1
		&& $db->query("SELECT file_path FROM oc_np_lead WHERE lead_id = $legacy AND anonymized_at IS NULL")->row['file_path'] === 'legacy-file',
		'Retention clears delivery data, audits each change once and flags the legacy file for review');
	Np\CrmPrivacy::setRetention($db, false, 1);

	$config->groups = array('manager' => 20);
	$db->query("INSERT INTO oc_np_crm_stage (pipeline_id,code,name) VALUES ($servicePipeline,'routing_test','Очередь F4')");
	$routingStage = $db->getLastId();
	$db->query("INSERT INTO oc_np_region (slug,name,type) VALUES ('f4-test-district','Район F4','district')");
	$district = $db->getLastId();
	$db->query("UPDATE oc_np_metro_station SET active = 1, region_id = $district WHERE station_id = 29");
	$stageChoices = Np\LeadRouting::stageOptions($db, DB_PREFIX);
	$managerChoices = Np\LeadRouting::managers($db, $config->groups);
	$districtChoices = Np\LeadRouting::districts($db, DB_PREFIX);
	$configure = static function (array $input) use ($db, $stageChoices, $managerChoices, $districtChoices) {
		$rules = Np\LeadRouting::validate($input, Np\LeadRegistry::TYPES, $stageChoices, $managerChoices, $districtChoices);
		Np\LeadRouting::save($db, DB_PREFIX, $rules, 1);
	};
	$invalidStage = (int)$db->query("SELECT stage_id FROM oc_np_crm_stage WHERE pipeline_id=$pipeline AND code='paid'")->row['stage_id'];
	verify(refusesMove(static function () use ($configure, $invalidStage) {
		$configure(array('stages' => array('callback' => $invalidStage)));
	}, 'начальный этап'), 'Routing rejects terminal stages');
	verify(refusesMove(static function () use ($configure) {
		$configure(array('mode' => 'round_robin', 'managers' => array(4)));
	}, 'действующих менеджеров'), 'Routing rejects staff outside the sales group');
	$configure(array('stages' => array('callback' => $routingStage), 'mode' => 'round_robin', 'managers' => array(3, 2)));
	$routingSnapshot = static function () use ($db) {
		return $db->query('SELECT (SELECT COUNT(*) FROM oc_np_lead) AS leads,
			(SELECT COUNT(*) FROM oc_np_lead_event) AS events, (SELECT COUNT(*) FROM oc_np_lead_queue) AS jobs,
			(SELECT COUNT(*) FROM oc_np_crm_deal) AS deals, (SELECT COUNT(*) FROM oc_np_crm_contact) AS contacts,
			(SELECT COUNT(*) FROM oc_np_crm_activity) AS activity, (SELECT COUNT(*) FROM oc_np_audit_log) AS audit,
			(SELECT last_user_id FROM oc_np_crm_lead_routing WHERE routing_id = 1) AS last_assigned_user')->row;
	};
	$beforeTest = $routingSnapshot();
	$routingTest = new Np\LeadQueue($db, DB_PREFIX, $config);
	$simulation = $routingTest->testInquiry('callback');
	verify($simulation['stage_name'] === 'Очередь F4' && (int)$simulation['responsible_id'] === 2
		&& array_map('intval', array_column($simulation['jobs'], 'total', 'channel')) === array('crm' => 1, 'email' => 1, 'telegram' => 1)
		&& $beforeTest === $routingSnapshot(), 'Test inquiry exercises saved routing and delivery jobs and rolls back all writes');
	$submitRouted = static function (int $number, int $ip, bool $metro = false) use ($db, $form) {
		$form->request->post = array('form_id' => $metro ? 'metro_zamer' : 'callback', 'phone' => sprintf('+79000001%03d', $number),
			'metro_station_id' => $metro ? '29' : '', 'consent' => '1');
		$form->request->server['REMOTE_ADDR'] = '192.0.2.' . $ip;
		$form->index();
		verify($form->response->body['ok'], 'Submit routed website lead');
		$id = (int)$form->response->body['id'];
		return $db->query("SELECT d.deal_id, d.pipeline_id, d.stage_id, d.responsible_id, d.region_id
			FROM oc_np_lead l JOIN oc_np_crm_deal d ON d.deal_id = l.deal_id WHERE l.lead_id = $id")->row;
	};
	$routed = $submitRouted(101, 81);
	$repeated = $submitRouted(101, 82);
	$next = $submitRouted(102, 83);
	$wrapped = $submitRouted(103, 84);
	verify((int)$routed['stage_id'] === $routingStage && (int)$routed['pipeline_id'] === $servicePipeline
		&& $routed === $repeated && (int)$routed['responsible_id'] === 2 && (int)$next['responsible_id'] === 3
		&& (int)$wrapped['responsible_id'] === 2, 'Configured stage and stable rotation with no turn used by a repeat lead');
	$db->query('UPDATE oc_user SET status = 0 WHERE user_id = 3');
	$available = $submitRouted(104, 85);
	verify((int)$available['responsible_id'] === 2, 'Rotation skips inactive staff');
	$db->query("UPDATE oc_np_crm_stage SET active = 0 WHERE stage_id = $routingStage");
	$fallback = $submitRouted(105, 86);
	verify((int)$fallback['pipeline_id'] === $pipeline, 'Unavailable rule falls back to the original intake pipeline');
	$configure(array('mode' => 'district', 'districts' => array($district => 2)));
	$beforeTest = $routingSnapshot();
	verify((int)$routingTest->testInquiry('zamer', 29)['responsible_id'] === 2 && $beforeTest === $routingSnapshot(),
		'Test inquiry applies the selected station’s district without consuming an assignment');
	$byDistrict = $submitRouted(106, 87, true);
	$noDistrict = $submitRouted(107, 88);
	verify((int)$byDistrict['responsible_id'] === 2 && (int)$byDistrict['region_id'] === $district
		&& $noDistrict['responsible_id'] === null && $noDistrict['region_id'] === null, 'District assignment uses the active station district');
	$configure(array('mode' => 'manual'));
	$config->delivery['np_lead_telegram_chat_id'] = '-100456';
	verify($submitRouted(108, 89)['responsible_id'] === null, 'Manual mode leaves assignment to sales supervisors');
	$otherLead = (int)$form->response->body['id'];
	verify($db->query("SELECT target FROM oc_np_lead_queue WHERE lead_id = $otherLead AND channel = 'telegram'")->row['target']
		=== '-100456', 'Legacy single chat binds the queue entry to the original Telegram destination');

	$db->query("UPDATE oc_np_lead_queue SET next_try_at = DATE_ADD(NOW(), INTERVAL 1 DAY) WHERE status IN ('retry','pending')");
	$db->query("UPDATE oc_np_lead_queue SET next_try_at = NOW() WHERE lead_id = $otherLead AND channel = 'email'");
	$config->delivery = array('np_lead_email_status' => 1,
		'np_lead_email_recipients' => array('first@example.test', 'second@example.test'),
		'np_lead_telegram_chats' => array('-100456' => array('callback'), '-100789' => array(), '-100999' => array('calc')));
	$scheduledDeal = $submitRouted(109, 90)['deal_id'];
	$scheduledLead = (int)$form->response->body['id'];
	$attempts = array();
	$multicast = new Np\LeadQueue($db, DB_PREFIX, $config, static function ($channel, $row, $target) use (&$attempts, $scheduledDeal, $scheduledLead) {
		verify((int)$row['lead_id'] === $scheduledLead && $row['deal_id'] === $scheduledDeal, 'Each destination uses the original deal');
		$attempts[$target] = ($attempts[$target] ?? 0) + 1;
		if ($target === 'second@example.test' && $attempts[$target] === 1) {
			throw new RuntimeException('One destination unavailable');
		}
	});
	verify($multicast->run(24, $scheduledLead) === 4 && $attempts === array('first@example.test' => 1, 'second@example.test' => 1, -100456 => 1, -100789 => 1)
		&& $db->query("SELECT 1 FROM oc_np_lead_queue WHERE lead_id = $otherLead AND channel = 'email' AND attempts = 0")->num_rows === 1,
		'One job per matching destination, regardless of failure, with only the submitted lead selected');
	$db->query("UPDATE oc_np_lead_queue SET next_try_at = NOW() WHERE lead_id = $scheduledLead AND status = 'retry'");
	verify($multicast->run(24, $scheduledLead) === 1 && $attempts['second@example.test'] === 2 && array_sum($attempts) === 5
		&& $db->query("SELECT 1 FROM oc_np_lead_queue WHERE lead_id = $scheduledLead AND status = 'sent'")->num_rows === 5,
		'Failed recipient retries independently and all deliveries use the same deal');
	$config->delivery['np_lead_email_status'] = 0;
	$config->delivery['np_lead_telegram_chats'] = array('-100456' => array('callback'));
	verify($submitRouted(109, 91)['deal_id'] === $scheduledDeal, 'Repeat uses the original deal with the new destination rules');
	$removedLead = (int)$form->response->body['id'];
	$config->delivery['np_lead_telegram_chats'] = array('-100456' => array('calc'));
	verify($multicast->run(24, $removedLead) === 1 && array_sum($attempts) === 5, 'The removed destination was never called');
	$removed = $db->query("SELECT queue_id, status, last_error FROM oc_np_lead_queue WHERE lead_id = $removedLead AND channel = 'telegram'")->row;
	verify($removed['status'] === 'failed' && $removed['last_error'] === 'Destination removed'
		&& !$multicast->retryFailed($removedLead, (int)$removed['queue_id'], 1)
		&& !$db->query("SELECT 1 FROM oc_np_lead_queue WHERE lead_id = $removedLead AND channel = 'email'")->num_rows,
		'Changed filter blocks queued delivery and manual retry, and disabled email creates no new jobs');

	require_once DIR_SYSTEM . 'library/np/leadtelegram.php';
	$managerPermissions = $db->escape(json_encode(array('access' => array(Np\CrmAccess::ROUTE), 'modify' => array(Np\CrmAccess::ROUTE))));
	$db->query("UPDATE oc_user_group SET permission = '$managerPermissions' WHERE user_group_id = 20");
	$config->delivery['np_lead_telegram_bot_token'] = '100:test-telegram-fixture';
	$telegramSecret = 'stage-telegram-fixture';
	$bindings = Np\LeadTelegram::staff($db, $config);
	verify(array_keys($bindings) === array(2), 'Telegram requires active sales staff with CRM modify rights');
	try {
		Np\LeadTelegram::bindings(array(2 => '51000200', 3 => '51000300'), $bindings);
		throw new RuntimeException('Inactive account was bound to Telegram');
	} catch (InvalidArgumentException $exception) {
		verify($exception->getMessage() === 'error_telegram_staff', 'Telegram rejects an inactive staff mapping');
	}
	Np\LeadTelegram::save($db, DB_PREFIX, array(
		'secret_hash' => hash('sha256', $telegramSecret),
		'bot_hash' => hash('sha256', $config->delivery['np_lead_telegram_bot_token']),
		'admin_url' => 'https://staging.example.test/admin/',
		'staff' => Np\LeadTelegram::bindings(array(2 => '51000200'), $bindings),
	), 1);
	$telegram = Np\LeadTelegram::load($db, DB_PREFIX);
	verify(Np\LeadTelegram::authenticate($telegram, $config, $telegramSecret)
		&& !Np\LeadTelegram::authenticate($telegram, $config, $telegramSecret . '-bad'),
		'Only the webhook secret for the configured bot is accepted');
	$announcements = array();
	$receive = static function (array $update) use ($db, $config, $telegram, &$announcements) {
		return Np\LeadTelegram::receive($db, $config, $telegram, $update,
			static function ($chat, $text) use (&$announcements) { $announcements[] = array($chat, $text); });
	};
	$start = $receive(array('message' => array('text' => '/start@ceiling_bot', 'chat' => array('id' => 51000200, 'type' => 'private'),
		'from' => array('id' => 51000200, 'is_bot' => false))));
	verify($start['method'] === 'sendMessage' && isset($start['chat_id'])
		&& strpos($start['text'], 'Ваш Telegram ID: 51000200') !== false, 'Private /start explains IDs for binding');
	$config->delivery['np_lead_telegram_chats'] = array('-100456' => array('callback'));
	$submitRouted(110, 92);
	$claimLead = (int)$form->response->body['id'];
	$original = $db->query("SELECT deal_id FROM oc_np_lead WHERE lead_id = $claimLead")->row['deal_id'];
	$db->query("UPDATE oc_np_lead_queue SET status = 'sent', external_id = '501' WHERE lead_id = $claimLead AND target = '-100456'");
	$keyboard = Np\LeadTelegram::button($telegram, $config, $claimLead, '-100456');
	$payload = $keyboard['inline_keyboard'][0][0]['callback_data'];
	$callback = static function (int $user, int $chat = -100456, int $message = 501) use ($payload) {
		return array('callback_query' => array('id' => 'fixture123', 'data' => $payload, 'from' => array('id' => $user, 'is_bot' => false),
			'message' => array('chat' => array('id' => $chat), 'message_id' => $message)));
	};
	verify(strpos($receive($callback(51000300))['text'], 'не привязан') !== false
		&& $receive($callback(51000200, -100457))['show_alert']
		&& $receive($callback(51000200, -100456, 502))['show_alert'] && !$announcements,
		'Only the original delivered chat and message may be claimed by an eligible staff member');
	$db->query("UPDATE oc_np_crm_deal SET responsible_id = 3 WHERE deal_id = $original");
	verify(strpos($receive($callback(51000200))['text'], 'другой ответственный') !== false && !$announcements,
		'A Telegram claim cannot overwrite the existing owner');
	$db->query("UPDATE oc_np_crm_deal SET responsible_id = NULL WHERE deal_id = $original");
	verify($receive($callback(51000200))['text'] === 'Заявка взята в работу.'
		&& $receive($callback(51000200))['text'] === 'Вы уже взяли заявку.' && count($announcements) === 1,
		'The same Telegram action claims the original deal and announces it once');
	verify($db->query("SELECT 1 FROM oc_np_lead l JOIN oc_np_crm_deal d USING (deal_id) JOIN oc_np_crm_stage s USING (stage_id)
		WHERE l.lead_id = $claimLead AND d.deal_id = $original AND l.status = 'in_work' AND s.code = 'in_work'
		AND d.responsible_id = 2")->num_rows === 1
		&& $db->query("SELECT 1 FROM oc_np_crm_activity WHERE deal_id = $original AND type = 'stage' AND user_id = 2")->num_rows === 1
		&& $db->query("SELECT 1 FROM oc_np_audit_log WHERE entity_id = $original AND actor = 'telegram'")->num_rows === 1,
		'CRM responsibility, stage, lead register and audit are consistent');
	$link = Np\LeadTelegram::dealLink($telegram, (int)$original);
	$masked = Np\NpLeadNotification::telegramLeadText($config, 'Private example name', $claimLead, '+79000001110', $original, $link);
	$config->delivery['np_lead_telegram_pd_confirmed'] = 1;
	$full = Np\NpLeadNotification::telegramLeadText($config, 'Private example name', $claimLead, '+79000001110', $original, $link);
	verify(strpos($masked, 'Private example name') === false && strpos($masked, '***-**-10') !== false
		&& strpos($full, 'Private example name') !== false && strpos($full, $link) !== false && strpos($masked, $link) !== false,
		'Privacy confirmation gates identity information while both modes include the protected CRM link');
	$config->delivery['np_lead_telegram_bot_token'] = '200:another-fixture';
	verify(!Np\LeadTelegram::authenticate($telegram, $config, $telegramSecret)
		&& !Np\LeadTelegram::button($telegram, $config, $claimLead, '-100456'), 'Token replacement invalidates the previous webhook');

	echo json_encode(compact('estimates', 'promoEstimates', 'promoCases', 'promoPricing'), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} finally {
	$db->query('DROP DATABASE ' . DB_DATABASE);
}
