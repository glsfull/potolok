<?php
declare(strict_types=1);

namespace Np\Stub;

/** Нормализация и проверка телефонов РФ по 2.6.2: E.164 +7XXXXXXXXXX. */
final class Phone
{
    /** Возвращает +7XXXXXXXXXX или null, если номер не похож на номер РФ. */
    public static function normalize(string $raw): ?string
    {
        $digits = preg_replace('/\D+/', '', $raw) ?? '';
        if (strlen($digits) === 11 && ($digits[0] === '7' || $digits[0] === '8')) {
            $digits = substr($digits, 1);
        }
        if (strlen($digits) !== 10) {
            return null;
        }
        // Код оператора/города: 3xx, 4xx, 8xx, 9xx.
        if (!in_array($digits[0], ['3', '4', '8', '9'], true)) {
            return null;
        }
        // Номер из одинаковых цифр — мусор.
        if (preg_match('/^(\d)\1{9}$/', $digits)) {
            return null;
        }
        return '+7' . $digits;
    }

    /** +79161234567 → +7 (916) 123-45-67 */
    public static function format(string $e164): string
    {
        $d = substr($e164, 2);
        return sprintf('+7 (%s) %s-%s-%s', substr($d, 0, 3), substr($d, 3, 3), substr($d, 6, 2), substr($d, 8, 2));
    }

    /** +79161234567 → +7 (916) ***-**-67 */
    public static function mask(string $e164): string
    {
        $d = substr($e164, 2);
        return sprintf('+7 (%s) ***-**-%s', substr($d, 0, 3), substr($d, 8, 2));
    }
}
