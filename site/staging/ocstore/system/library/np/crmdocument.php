<?php

namespace Np;

use Dompdf\Dompdf;
use Dompdf\Options;
use InvalidArgumentException;
use RuntimeException;

require_once __DIR__ . '/crmpayment.php';

final class CrmDocument {
	const TYPES = array('estimate' => 'Смета', 'offer' => 'Коммерческое предложение',
		'contract' => 'Договор', 'act' => 'Акт выполненных работ', 'invoice' => 'Счёт');
	const STATUSES = array('draft' => 'Черновик', 'sent' => 'Отправлен', 'signed' => 'Подписан', 'canceled' => 'Отменён');
	const TRANSITIONS = array('draft' => array('sent', 'signed', 'canceled'), 'sent' => array('signed', 'canceled'));
	const SELLER_FIELDS = array('name' => 'Наименование', 'inn' => 'ИНН', 'kpp' => 'КПП', 'ogrn' => 'ОГРН или ОГРНИП',
		'address' => 'Юридический адрес', 'bank' => 'Банковские реквизиты',
		'contract_terms' => 'Условия договора', 'act_terms' => 'Текст акта');

	public static function typesForRole(string $role): array {
		return $role === 'accountant' ? array_intersect_key(self::TYPES, array('invoice' => true, 'act' => true)) : self::TYPES;
	}

	public static function seller(array $input): array {
		$seller = array();
		$limits = array('name' => 191, 'inn' => 12, 'kpp' => 9, 'ogrn' => 15, 'address' => 500,
			'bank' => 1200, 'contract_terms' => 12000, 'act_terms' => 6000);
		foreach ($limits as $field => $limit) {
			$seller[$field] = self::plainText($input[$field] ?? '', $limit);
		}
		foreach (array('inn' => '/\A(?:[0-9]{10}|[0-9]{12})\z/', 'kpp' => '/\A[0-9]{9}\z/',
			'ogrn' => '/\A(?:[0-9]{13}|[0-9]{15})\z/') as $key => $pattern) {
			if ($seller[$key] !== '' && !preg_match($pattern, $seller[$key])) {
				throw new InvalidArgumentException('Проверьте ИНН, КПП и ОГРН исполнителя.');
			}
		}
		return $seller;
	}

	public static function details(string $type, array $seller, array $customer, array $rows): array {
		if (empty($seller['name']) || empty($seller['inn']) || empty($seller['ogrn']) || empty($seller['address'])) {
			throw new InvalidArgumentException('Заполните реквизиты исполнителя в настройках документов.');
		}
		if ($type === 'invoice' && empty($seller['bank'])) {
			throw new InvalidArgumentException('Для счёта нужны банковские реквизиты исполнителя.');
		}
		$terms = $seller[$type . '_terms'] ?? '';
		if (in_array($type, array('contract', 'act'), true) && $terms === '') {
			throw new InvalidArgumentException('Добавьте согласованный текст документа в настройки.');
		}
		$customer['name'] = self::plainText($customer['name'] ?? '', 191);
		if ($customer['name'] === '') {
			throw new InvalidArgumentException('Укажите заказчика.');
		}
		$lines = array();
		$total = 0;
		if (count($rows) > 40) {
			throw new InvalidArgumentException('В одном документе может быть до 40 позиций.');
		}
		foreach ($rows as $row) {
			if (!is_array($row)) {
				throw new InvalidArgumentException('Проверьте данные сметы.');
			}
			$title = self::plainText($row['title'] ?? '', 191);
			$qty = $row['qty'] ?? '';
			$rate = $row['unitPrice'] ?? '';
			if ($title === '' && $qty === '' && $rate === '') {
				continue;
			}
			if ($title === '' || !is_string($qty) || !preg_match('/\A[0-9]{1,4}(?:[.,][0-9]{1,2})?\z/', $qty)
				|| !is_string($rate) || !preg_match('/\A[0-9]{1,10}(?:[.,][0-9]{1,2})?\z/', $rate)) {
				throw new InvalidArgumentException('У каждой позиции нужны название, количество и цена.');
			}
			$qty = CrmPayment::cents(str_replace(',', '.', $qty));
			$rate = CrmPayment::cents(str_replace(',', '.', $rate));
			if (!$qty) {
				throw new InvalidArgumentException('Количество в позиции должно быть больше нуля.');
			}
			$extension = intdiv($qty * $rate + 50, 100);
			$total += $extension;
			if ($total > 999999999999) {
				throw new InvalidArgumentException('Сумма документа превышает допустимую.');
			}
			$lines[] = array('title' => $title, 'qty' => CrmPayment::amount($qty),
				'unitPrice' => CrmPayment::amount($rate), 'total' => CrmPayment::amount($extension));
		}
		if (!$total) {
			throw new InvalidArgumentException('Сумма документа должна быть больше нуля.');
		}
		unset($seller['contract_terms'], $seller['act_terms']);
		return array('seller' => $seller, 'customer' => $customer, 'terms' => $terms,
			'lines' => $lines, 'total' => CrmPayment::amount($total));
	}

	public static function available(): bool {
		return is_file(DIR_STORAGE . 'np-crm-pdf/vendor/autoload.php');
	}

	public static function render(string $type, string $number, string $date, array $document): string {
		if (!self::available()) {
			throw new InvalidArgumentException('Подключите генератор PDF в хранилище CRM.');
		}
		require_once DIR_STORAGE . 'np-crm-pdf/vendor/autoload.php';
		$options = new Options();
		$options->setDefaultFont('DejaVu Sans');
		$options->setIsRemoteEnabled(false);
		$options->setIsPhpEnabled(false);
		$options->setIsJavascriptEnabled(false);
		$options->setChroot(DIR_STORAGE . 'np-crm-pdf/vendor/dompdf/dompdf');
		$pdf = new Dompdf($options);
		$escaped = static function ($value) { return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); };
		$title = $escaped(self::TYPES[$type] . ' № ' . $number);
		$html = '<!doctype html><meta charset="utf-8"><style>
			body {font: 10pt DejaVu Sans; color: #172033} h1 {font-size: 19pt} h2 {font-size: 12pt}
			table {width: 100%; border-collapse: collapse} th, td {border: 1px solid #c1c6cd; padding: 5px}
			th {text-align: left; background: #e8ebee} .amount {text-align: right; white-space: nowrap}
			th:first-child {width: 49%} .signature {margin-top: 20px}</style><h1>' . $title . '</h1>';
		$html .= '<p>' . $escaped($date) . '</p>';
		foreach (array('seller' => 'Исполнитель', 'customer' => 'Заказчик') as $party => $label) {
			$info = $document[$party];
			$html .= '<h2>' . $label . '</h2><p>' . $escaped($info['name']) . '</p><p>';
			foreach (array('inn' => 'ИНН', 'kpp' => 'КПП', 'ogrn' => 'ОГРН', 'address' => 'Адрес', 'bank' => 'Банк') as $key => $name) {
				if (!empty($info[$key])) {
					$html .= $name . ' ' . nl2br($escaped($info[$key])) . '<br>';
				}
			}
			$html .= '</p>';
		}
		$html .= '<table><thead><tr><th>Работы и материалы</th><th>Кол-во</th><th>Цена, ₽</th><th>Сумма, ₽</th></tr></thead><tbody>';
		foreach ($document['lines'] as $line) {
			$html .= '<tr><td>' . $escaped($line['title']) . '</td><td class="amount">' . $escaped($line['qty'])
				. '</td><td class="amount">' . $escaped($line['unitPrice']) . '</td><td class="amount">'
				. $escaped($line['total']) . '</td></tr>';
		}
		$html .= '</tbody></table><h2 class="amount">Итого ' . $escaped($document['total']) . ' ₽</h2>';
		if ($document['terms'] !== '') {
			$html .= '<p>' . nl2br($escaped($document['terms'])) . '</p>';
		}
		if (in_array($type, array('contract', 'act'), true)) {
			$html .= '<p class="signature">Исполнитель ______________________ Заказчик ______________________</p>';
		}
		$pdf->setPaper('A4');
		$pdf->loadHtml($html, 'UTF-8');
		$pdf->render();
		return $pdf->output();
	}

	public static function directory(): string {
		$storage = realpath(DIR_STORAGE);
		$web = realpath(dirname(DIR_APPLICATION));
		if (!$storage || !$web || strpos($storage . '/', $web . '/') === 0) {
			throw new RuntimeException('Для PDF требуется хранилище вне веб-корня.');
		}
		return $storage . '/np-crm-documents/';
	}

	private static function plainText($value, int $limit): string {
		if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
			throw new InvalidArgumentException('Проверьте текстовые поля документа.');
		}
		$value = trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8'));
		if (mb_strlen($value) > $limit || preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', $value)) {
			throw new InvalidArgumentException('Проверьте длину и символы текстовых полей.');
		}
		return $value;
	}
}
