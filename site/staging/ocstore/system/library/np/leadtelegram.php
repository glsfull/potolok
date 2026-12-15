<?php
namespace Np;

use InvalidArgumentException;
use RuntimeException;
use Throwable;

require_once __DIR__ . '/crmapi.php';
require_once __DIR__ . '/crmstage.php';
require_once __DIR__ . '/leadqueue.php';

final class LeadTelegram {
	public static function load($db, string $prefix): array {
		$row = $db->query("SELECT secret_hash, bot_hash, admin_url, staff
			FROM `{$prefix}np_telegram_inbound` WHERE config_id = 1")->row;
		$row['staff'] = (array)json_decode($row['staff'] ?? '{}', true);
		return $row + array('secret_hash' => null, 'bot_hash' => null, 'admin_url' => '');
	}

	public static function enabled(array $settings, $config): bool {
		$token = (string)$config->get('np_lead_telegram_bot_token');
		return $settings['secret_hash'] && $token !== '' && hash_equals($settings['bot_hash'] ?? '', hash('sha256', $token));
	}

	public static function authenticate(array $settings, $config, string $secret): bool {
		return (bool)preg_match('/\A[A-Za-z0-9_-]{1,256}\z/', $secret)
			&& self::enabled($settings, $config) && hash_equals($settings['secret_hash'], hash('sha256', $secret));
	}

	public static function staff($db, $config): array {
		return array_filter(CrmApi::staff($db, (array)$config->get('module_np_crm_groups'), true),
			static function (array $user) { return in_array($user['role'], array('admin', 'leader', 'manager'), true); });
	}

	public static function bindings($input, array $staff): array {
		if (!is_array($input) || count($input) > 500) {
			throw new InvalidArgumentException('error_telegram_staff');
		}
		$bindings = array();
		foreach ($input as $user => $value) {
			$value = is_string($value) ? trim($value) : null;
			if ($value === '') {
				continue;
			}
			if (!$value || !isset($staff[$user]) || !self::id($value) || in_array($value, $bindings, true)) {
				throw new InvalidArgumentException('error_telegram_staff');
			}
			$bindings[$user] = $value;
		}
		return $bindings;
	}

	public static function save($db, string $prefix, array $settings, int $actor): void {
		$secret = $settings['secret_hash'] ? "'" . $db->escape($settings['secret_hash']) . "'" : 'NULL';
		$bot = $settings['bot_hash'] ? "'" . $db->escape($settings['bot_hash']) . "'" : 'NULL';
		$url = $db->escape($settings['admin_url']);
		$staff = $db->escape(json_encode($settings['staff'], JSON_THROW_ON_ERROR));
		$staffCount = count($settings['staff']);
		$enabled = (int)($settings['secret_hash'] !== null);
		$db->query('START TRANSACTION');
		try {
			$db->query("INSERT INTO `{$prefix}np_telegram_inbound`
				(config_id, secret_hash, bot_hash, admin_url, staff) VALUES (1, $secret, $bot, '$url', '$staff')
				ON DUPLICATE KEY UPDATE secret_hash = VALUES(secret_hash), bot_hash = VALUES(bot_hash),
				admin_url = VALUES(admin_url), staff = VALUES(staff)");
			$db->query("INSERT INTO `{$prefix}np_audit_log` SET user_id = $actor, actor = 'admin', module = 'np_leads',
				entity_type = 'telegram', entity_id = 1, action = 'update',
				changes = JSON_OBJECT('enabled', $enabled, 'staff_count', $staffCount)");
			$db->query('COMMIT');
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		}
	}

	public static function dealLink(array $settings, int $id): string {
		return $settings['admin_url'] === '' || $id < 1 ? ''
			: $settings['admin_url'] . 'index.php?route=extension/module/np_crm&section=deal&deal_id=' . $id;
	}

	public static function button(array $settings, $config, int $lead, string $target): array {
		if (!self::enabled($settings, $config) || !$settings['staff'] || !self::id($target, true)) {
			return array();
		}
		return array('inline_keyboard' => array(array(array('text' => 'Взял в работу', 'callback_data' => 'np-claim:' . $lead))));
	}

	public static function receive($db, $config, array $settings, array $update, callable $announce): array {
		$callback = $update['callback_query'] ?? null;
		if (!is_array($callback)) {
			return self::start((array)($update['message'] ?? array()));
		}
		$queryId = $callback['id'] ?? null;
		if (!is_string($queryId) || !preg_match('/\A[A-Za-z0-9_-]{1,128}\z/', $queryId)) {
			return array('ok' => true);
		}
		$answer = array('method' => 'answerCallbackQuery', 'callback_query_id' => $queryId);
		$data = $callback['data'] ?? null;
		$chat = self::id($callback['message']['chat']['id'] ?? null, true);
		$message = self::id($callback['message']['message_id'] ?? null);
		$telegramUser = self::id($callback['from']['id'] ?? null);
		if (!is_string($data) || !preg_match('/\Anp-claim:([1-9][0-9]{0,9})\z/', $data, $match)
			|| (float)$match[1] > 4294967295 || !$chat || !$message || !$telegramUser
			|| ($callback['from']['is_bot'] ?? true) !== false || !(int)$config->get('np_lead_telegram_status')) {
			return $answer + array('text' => 'Действие недоступно.');
		}
		$user = array_search($telegramUser, $settings['staff'], true);
		$staff = $user === false ? array() : (self::staff($db, $config)[$user] ?? array());
		if (!$staff) {
			return $answer + array('text' => 'Ваш Telegram не привязан к действующему сотруднику CRM.', 'show_alert' => true);
		}
		$result = self::claim($db, $config, $staff['user_id'], (int)$match[1], $chat, $message);
		if ($result === 'claimed') {
			$name = $staff['name'] ?: 'Сотрудник №' . $staff['user_id'];
			$announce($chat, $name . ' взял(а) в работу заявку №' . $match[1] . '.');
		}
		$messages = array('claimed' => 'Заявка взята в работу.', 'repeat' => 'Вы уже взяли заявку.',
			'assigned' => 'У сделки уже есть другой ответственный.',
			'requirements' => 'Заполните обязательные поля сделки в CRM.',
			'unavailable' => 'Сделка недоступна на этапе приёма заявки.');
		return $answer + array('text' => $messages[$result], 'show_alert' => !in_array($result, array('claimed', 'repeat'), true));
	}

	private static function start(array $message): array {
		$text = $message['text'] ?? null;
		$chat = self::id($message['chat']['id'] ?? null, true);
		if (!$chat || !is_string($text) || !preg_match('/\A\/start(?:@[A-Za-z0-9_]{5,64})?(?:\s|\z)/', $text)
			|| !in_array($message['chat']['type'] ?? '', array('private', 'group', 'supergroup'), true)
			|| ($message['from']['is_bot'] ?? true) !== false) {
			return array('ok' => true);
		}
		$reply = 'Chat ID: ' . $chat;
		$user = self::id($message['from']['id'] ?? null);
		if (($message['chat']['type'] ?? '') === 'private' && $chat === $user) {
			$reply .= "\nВаш Telegram ID: " . $user;
		}
		return array('method' => 'sendMessage', 'chat_id' => $chat, 'text' => $reply);
	}

	private static function id($value, bool $chat = false): string {
		if (!is_int($value) && !is_string($value)) {
			return '';
		}
		$value = (string)$value;
		$pattern = $chat ? '/\A-?[1-9][0-9]{0,15}\z/' : '/\A[1-9][0-9]{0,15}\z/';
		return preg_match($pattern, $value) && abs((float)$value) <= 4503599627370495 ? $value : '';
	}

	private static function claim($db, $config, int $user, int $id, string $chat, string $message): string {
		$prefix = DB_PREFIX;
		$lock = LeadQueue::lockName($prefix);
		if ((int)$db->query("SELECT GET_LOCK('$lock', 1) AS acquired")->row['acquired'] !== 1) {
			throw new RuntimeException('Lead queue busy');
		}
		try {
			$db->query('START TRANSACTION');
			$result = self::claimUnderLock($db, $config, $user, $id, $chat, $message);
			$db->query('COMMIT');
			return $result;
		} catch (Throwable $e) {
			$db->query('ROLLBACK');
			throw $e;
		} finally {
			$db->query("DO RELEASE_LOCK('$lock')");
		}
	}

	private static function claimUnderLock($db, $config, int $user, int $id, string $chat, string $message): string {
		$prefix = DB_PREFIX;
		$retention = LeadQueue::retentionEnabled($db, $prefix) ? 'AND l.created_at > ' . LeadQueue::RETENTION_CUTOFF : '';
		$lead = $db->query("SELECT l.deal_id, l.type FROM `{$prefix}np_lead` l JOIN `{$prefix}np_lead_queue` q USING (lead_id)
			WHERE l.lead_id = $id AND l.is_spam = 0 AND l.anonymized_at IS NULL AND l.status IN ('new', 'in_work')
			AND q.channel = 'telegram' AND q.status = 'sent' AND q.external_id = '$message' AND q.target = '$chat'
			$retention FOR UPDATE")->row;
		if (!$lead || !(int)$lead['deal_id'] || !in_array($chat, NpLeadNotification::telegramRecipients($config, $lead['type']), true)) {
			return 'unavailable';
		}
		$idDeal = (int)$lead['deal_id'];
		$pipeline = (int)($db->query("SELECT pipeline_id FROM `{$prefix}np_crm_deal` WHERE deal_id = $idDeal")->row['pipeline_id'] ?? 0);
		if (!$pipeline || !$db->query("SELECT 1 FROM `{$prefix}np_crm_pipeline`
			WHERE pipeline_id = $pipeline AND active = 1 FOR UPDATE")->num_rows) {
			return 'unavailable';
		}
		$deal = $db->query("SELECT stage_id, stage_data, responsible_id, amount FROM `{$prefix}np_crm_deal`
			WHERE deal_id = $idDeal AND pipeline_id = $pipeline AND is_closed = 0 AND anonymized_at IS NULL FOR UPDATE")->row;
		if (!$deal) {
			return 'unavailable';
		}
		$owner = (int)$deal['responsible_id'];
		if ($owner && $owner !== $user) {
			return 'assigned';
		}
		$stages = $db->query("SELECT stage_id, code, required_fields, is_lost, is_won FROM `{$prefix}np_crm_stage`
			WHERE pipeline_id = $pipeline AND active = 1 ORDER BY sort, stage_id")->rows;
		$from = (int)$deal['stage_id'];
		foreach ($stages as $index => $stage) {
			if ((int)$stage['stage_id'] === $from) {
				break;
			}
		}
		if (!isset($stage) || (int)$stage['stage_id'] !== $from || $stage['is_lost'] || $stage['is_won']) {
			return 'unavailable';
		}
		if ($stage['code'] === 'in_work' && $owner === $user) {
			return 'repeat';
		}
		$target = $stages[$index + 1] ?? array();
		if (!in_array($stage['code'], array('new', 'request'), true) || ($target['code'] ?? '') !== 'in_work'
			|| $target['is_lost'] || $target['is_won']) {
			return 'unavailable';
		}
		$required = json_decode($stage['required_fields'] ?: '[]', true) ?? array();
		$details = (array)json_decode($deal['stage_data'] ?? '{}', true);
		if ($required && (array_diff($required, array('service_type')) || empty($details['service_type']))) {
			return 'requirements';
		}
		$db->query("UPDATE `{$prefix}np_crm_deal` SET responsible_id = $user WHERE deal_id = $idDeal");
		CrmStage::apply($db, $idDeal, $from, $target, $user, 'telegram', null, $deal['amount'],
			array('responsible_id' => array($owner ?: null, $user)));
		$db->query("UPDATE `{$prefix}np_lead` SET status = 'in_work' WHERE lead_id = $id");
		$db->query("INSERT INTO `{$prefix}np_lead_event` (lead_id, type, user_id, payload)
			VALUES ($id, 'telegram_claimed', $user, JSON_OBJECT('deal_id', $idDeal))");
		return 'claimed';
	}
}
