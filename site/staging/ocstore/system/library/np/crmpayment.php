<?php

namespace Np;

use InvalidArgumentException;

final class CrmPayment {
	const KINDS = array('prepay' => 'Предоплата', 'surcharge' => 'Доплата',
		'installment' => 'Рассрочка', 'refund' => 'Возврат');
	const METHODS = array('cash' => 'Наличные', 'card' => 'Карта', 'bank' => 'Перевод',
		'installment' => 'Рассрочка');
	const STATUSES = array('planned' => 'Запланирован', 'paid' => 'Проведён', 'canceled' => 'Отменён');

	public static function cents(string $decimal): int {
		$parts = explode('.', $decimal, 2);
		return (int)$parts[0] * 100 + (int)str_pad($parts[1] ?? '', 2, '0', STR_PAD_RIGHT);
	}

	public static function amount(int $cents): string {
		return intdiv($cents, 100) . '.' . str_pad((string)($cents % 100), 2, '0', STR_PAD_LEFT);
	}

	public static function input(array $input): array {
		$key = $input['request_key'] ?? null;
		$amount = $input['amount'] ?? null;
		$kind = $input['kind'] ?? null;
		$method = $input['method'] ?? null;
		$status = $input['status'] ?? null;
		if (!is_string($key) || !preg_match('/\A[a-f0-9]{32}\z/', $key)
			|| !is_string($kind) || !isset(self::KINDS[$kind])
			|| !is_string($method) || !isset(self::METHODS[$method])
			|| !in_array($status, array('paid', 'planned'), true)
			|| !is_string($amount) || !preg_match('/\A[0-9]{1,10}(?:[.,][0-9]{1,2})?\z/', trim($amount))) {
			throw new InvalidArgumentException('Проверьте вид, способ, статус и сумму оплаты.');
		}
		$amount = self::cents(str_replace(',', '.', trim($amount)));
		if (!$amount) {
			throw new InvalidArgumentException('Сумма должна быть больше нуля.');
		}
		$due = null;
		if ($status === 'planned') {
			$date = $input['due_at'] ?? null;
			if (!is_string($date) || !preg_match('/\A([0-9]{4})-([0-9]{2})-([0-9]{2})\z/', $date, $parts)
				|| (int)$parts[1] < 1000 || !checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1])) {
				throw new InvalidArgumentException('Укажите дату планового платежа.');
			}
			$due = $date;
		}
		return array('key' => $key, 'kind' => $kind, 'method' => $method, 'status' => $status,
			'due' => $due, 'amount' => self::amount($amount));
	}
}
