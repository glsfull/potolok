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
}

function verify($condition, $message) {
	if (!$condition) {
		throw new RuntimeException($message);
	}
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
	foreach (array('np-schema.sql', 'np-seed.sql', 'np-calc-prices.sql', 'np-calc-prices.sql') as $file) {
		$db->connection->multi_query(file_get_contents(__DIR__ . '/../sql/' . $file));
		while ($db->connection->more_results()) {
			$db->connection->next_result();
		}
	}
	require DIR_SYSTEM . 'library/np/calculator.php';
	require DIR_SYSTEM . 'library/np/leadqueue.php';
	require DIR_SYSTEM . '../catalog/controller/api/np/lead.php';

	$pricing = Np\Calculator::pricing($db, DB_PREFIX);
	$cases = json_decode(stream_get_contents(STDIN), true, 16, JSON_THROW_ON_ERROR);
	$estimates = array_map(static function ($input) use ($pricing) {
		return Np\Calculator::calculate($input, $pricing);
	}, $cases);

	$db->query("UPDATE oc_np_calc_price SET price = 999 WHERE code = 'canvas.matte' AND tier_min_area = 100");
	$db->connection->multi_query(file_get_contents(__DIR__ . '/../sql/np-calc-prices.sql'));
	while ($db->connection->more_results()) {
		$db->connection->next_result();
	}
	verify(Np\Calculator::pricing($db, DB_PREFIX)['canvas']['matte']['tiers'][0] === 999.0, 'Deploy must preserve an edited price');

	$config = new class {
		public function get($key) {
			return array('np_lead_queue_status' => 1, 'np_lead_telegram_status' => 1,
				'np_lead_email_to' => 'staging@example.test', 'np_lead_salt' => str_repeat('a', 64))[$key] ?? null;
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
			'calc_estimate' => '1', 'calc_perimeter' => '394', 'calc_perimeter_estimated' => '1', 'ts' => (string)(time() - 10)),
		'server' => array('REQUEST_METHOD' => 'POST', 'HTTP_ACCEPT' => 'application/json',
			'HTTP_HOST' => 'staging.example.test', 'HTTP_ORIGIN' => 'https://staging.example.test', 'REMOTE_ADDR' => '192.0.2.5'),
	);
	$form->response = new class {
		public $body;
		public function addHeader($header) {}
		public function setOutput($body) { $this->body = json_decode($body, true, 16, JSON_THROW_ON_ERROR); }
	};
	$form->index();
	verify($form->response->body['ok'], 'Submit calculator lead');
	$id = (int)$form->response->body['id'];
	$lead = $db->query("SELECT * FROM oc_np_lead WHERE lead_id = $id")->row;
	$estimate = json_decode($lead['calc_payload'], true)['estimate'];
	verify($estimate['total'] > 99900 && $estimate['perimeter'] === 40 && $estimate['perimeterEstimated'], 'Server quote uses the edited price and computed perimeter');
	verify((int)$lead['calc_total'] === $estimate['total'] && !$lead['deal_id'], 'Quote persisted before the worker runs');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND status = 'pending'")->num_rows === 3, 'Three jobs saved with the lead');

	$counts = array('email' => 0, 'telegram' => 0);
	$delivery = new Np\LeadQueue($db, DB_PREFIX, $config, static function ($channel, $row) use (&$counts, $id) {
		verify($row['deal_id'] && (int)$row['lead_id'] === $id, 'Notifications carry the saved deal');
		if (++$counts[$channel] === 1 && $channel === 'telegram') {
			throw new RuntimeException('Simulated transport outage');
		}
		return $channel === 'telegram' ? '51' : null;
	});
	verify($delivery->run() === 3, 'First pass handles all due channels');
	$deal = $db->query("SELECT d.deal_id, d.amount, p.code pipeline, s.code stage FROM oc_np_crm_deal d JOIN oc_np_crm_pipeline p USING (pipeline_id)
		JOIN oc_np_crm_stage s USING (stage_id) WHERE d.lead_id = $id")->row;
	verify($deal['pipeline'] === 'b2c' && $deal['stage'] === 'new' && (int)$deal['amount'] === $estimate['total'], 'B2C starts with the saved quote');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND status = 'retry' AND channel = 'telegram' AND next_try_at > NOW()")->num_rows === 1, 'Failed channel enters backoff');
	verify($delivery->run() === 0, 'Retry is delayed');
	$db->query("UPDATE oc_np_lead_queue SET next_try_at = NOW() WHERE lead_id = $id AND channel = 'telegram'");
	verify($delivery->run() === 1 && $counts === array('email' => 1, 'telegram' => 2), 'Retry only delivers to the failed channel');
	verify($db->query("SELECT * FROM oc_np_lead_queue WHERE lead_id = $id AND status = 'sent'")->num_rows === 3, 'All three jobs completed');

	$db->query("UPDATE oc_np_lead_queue SET status = 'retry', next_try_at = NOW() WHERE lead_id = $id AND channel = 'crm'");
	verify($delivery->run() === 1, 'CRM job can be retried after committing a deal');
	$form->index();
	$repeat = (int)$form->response->body['id'];
	verify($repeat !== $id && $delivery->run(1) === 1, 'Second form submission runs its CRM job');
	verify($db->query("SELECT deal_id FROM oc_np_lead WHERE lead_id = $repeat")->row['deal_id'] === $deal['deal_id'], 'Repeat lead attaches to the same B2C deal');
	verify($db->query("SELECT deal_id FROM oc_np_crm_deal")->num_rows === 1, 'There is exactly one deal');
	verify($db->query("SELECT * FROM oc_np_lead_event WHERE lead_id = $id AND type = 'delivery_failed'")->num_rows === 1, 'Failure is recorded');

	$db->query("INSERT INTO oc_np_metro_station SET station_id = 29, line_no = 'test', line_name = 'Тест', name = 'Тестовая'");
	$forms = array('callback' => 'b2c', 'zamer' => 'b2c', 'contact' => 'b2c', 'b2b' => 'b2b', 'service' => 'service');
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
	}
	verify($db->query("SELECT deal_id FROM oc_np_crm_deal")->num_rows === 6, 'Six distinct leads and one repeat create six deals');

	echo json_encode($estimates, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} finally {
	$db->query('DROP DATABASE ' . DB_DATABASE);
}
