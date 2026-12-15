<?php
namespace Np;

require_once __DIR__ . '/leadform.php';

final class CrmContactImport {
	public const MAX_BYTES = 262144;
	private const MAX_ROWS = 500;
	private const COLUMNS = array('phone', 'name', 'email', 'consent_version', 'consent_at_utc');

	public static function parse(string $csv): array {
		if ($csv === '' || strlen($csv) > self::MAX_BYTES || !mb_check_encoding($csv, 'UTF-8')) {
			throw new \InvalidArgumentException('Загрузите файл CSV в UTF-8 размером до 256 КБ.');
		}
		$file = fopen('php://temp', 'w+b');
		if (!$file) {
			throw new \RuntimeException('Cannot open contact import buffer');
		}
		fwrite($file, preg_replace('/^\xEF\xBB\xBF/', '', $csv));
		rewind($file);
		try {
			if (fgetcsv($file, 0, ',', '"', '') !== self::COLUMNS) {
				throw new \InvalidArgumentException('Проверьте заголовок файла и используйте запятые как разделители.');
			}
			$contacts = array();
			$line = 1;
			while (($values = fgetcsv($file, 0, ',', '"', '')) !== false) {
				$line++;
				if ($values === array(null)) {
					continue;
				}
				if (count($values) !== count(self::COLUMNS) || count($contacts) >= self::MAX_ROWS) {
					throw new \InvalidArgumentException("Строка $line. Ожидается пять полей в строке и до 500 контактов в файле.");
				}
				$contact = self::validate(array_map('trim', $values), $line);
				if (isset($contacts[$contact['phone']])) {
					throw new \InvalidArgumentException("Строка $line. Телефон уже встречался в этом файле.");
				}
				$contacts[$contact['phone']] = $contact;
			}
		} finally {
			fclose($file);
		}
		if (!$contacts) {
			throw new \InvalidArgumentException('Добавьте в CSV хотя бы один контакт.');
		}
		ksort($contacts, SORT_STRING);
		return array_values($contacts);
	}

	private static function validate(array $values, int $line): array {
		list($raw, $name, $email, $version, $timestamp) = $values;
		$phone = preg_match('/\A[0-9+()\p{Zs}.\-]{10,40}\z/u', $raw) ? \NpLeadForm::normalizePhone($raw) : null;
		if (!$phone || mb_strlen($name, 'UTF-8') > 100 || !preg_match('/\A[^\p{C}<>]*\z/u', $name)
				|| ($email !== '' && (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)))) {
			throw new \InvalidArgumentException("Строка $line. Проверьте телефон, имя и адрес почты.");
		}
		if ($version !== '' || $timestamp !== '') {
			$at = \DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $timestamp, new \DateTimeZone('UTC'));
			if (!preg_match('/\A[\w.-]{1,32}\z/', $version) || !$at || $at->format('Y-m-d H:i:s') !== $timestamp
					|| $at->format('Y') < '2000' || $at->getTimestamp() > time()) {
				throw new \InvalidArgumentException("Строка $line. Укажите версию согласия и дату в UTC (ГГГГ-ММ-ДД ЧЧ:ММ:СС).");
			}
		}
		return array('phone' => $phone, 'name' => $name, 'email' => $email, 'consent_pd_version' => $version, 'consent_pd_at' => $timestamp);
	}
}
