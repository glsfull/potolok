<?php
declare(strict_types=1);

namespace Np\Stub;

/**
 * Проверка ИНН и ОГРН по контрольным цифрам (алгоритм ФНС).
 * Нужна, чтобы на сайт и в политику ПДн не попали заглушки вроде «000000000».
 */
final class Requisites
{
    /** ИНН юрлица (10 цифр) или ИП/физлица (12 цифр). */
    public static function isValidInn(string $inn): bool
    {
        if (preg_match('/^(\d{10}|\d{12})$/', $inn) !== 1 || trim($inn, '0') === '') {
            return false;
        }
        $d = array_map('intval', str_split($inn));
        $control = static function (array $weights) use ($d): int {
            $sum = 0;
            foreach ($weights as $i => $w) {
                $sum += $w * $d[$i];
            }
            return $sum % 11 % 10;
        };
        if (count($d) === 10) {
            return $control([2, 4, 10, 3, 5, 9, 4, 6, 8]) === $d[9];
        }
        return $control([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === $d[10]
            && $control([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === $d[11];
    }

    /** ОГРН юрлица (13 цифр) или ОГРНИП (15 цифр). */
    public static function isValidOgrn(string $ogrn): bool
    {
        if (preg_match('/^(\d{13}|\d{15})$/', $ogrn) !== 1 || trim($ogrn, '0') === '') {
            return false;
        }
        $len = strlen($ogrn);
        $body = substr($ogrn, 0, $len - 1);
        $mod = $len === 13 ? 11 : 13;
        // Остаток от деления длинного числа — по цифрам, без переполнения int.
        $rest = 0;
        foreach (str_split($body) as $digit) {
            $rest = ($rest * 10 + (int) $digit) % $mod;
        }
        return $rest % 10 === (int) $ogrn[$len - 1];
    }
}
