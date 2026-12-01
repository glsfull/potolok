<?php
declare(strict_types=1);

namespace Np\Stub;

/**
 * Подписанный токен формы: время открытия формы + HMAC.
 *
 * Заменяет сессионный CSRF-токен на заглушке, чтобы страница не ставила
 * cookie до согласия и кэшировалась. Даёт сразу две проверки из 2.2.6:
 * форма открыта с нашего сайта и заполнялась не быстрее min_fill_seconds.
 */
final class FormToken
{
    /** @var string */
    private $secret;

    public function __construct(string $secret)
    {
        $this->secret = $secret;
        if (strlen($secret) < 32) {
            throw new \InvalidArgumentException('secret must be at least 32 characters');
        }
    }

    public function issue(?int $now = null): string
    {
        $ts = (string) ($now ?? time());
        return $ts . '.' . $this->sign($ts);
    }

    /**
     * @return array{ok: bool, reason?: string, age?: int}
     */
    public function verify(string $token, int $minSeconds, int $maxSeconds = 86400, ?int $now = null): array
    {
        $now ??= time();
        if (!preg_match('/^(\d{9,11})\.([a-f0-9]{64})$/', $token, $m)) {
            return ['ok' => false, 'reason' => 'malformed'];
        }
        if (!hash_equals($this->sign($m[1]), $m[2])) {
            return ['ok' => false, 'reason' => 'signature'];
        }
        $age = $now - (int) $m[1];
        if ($age < 0 || $age > $maxSeconds) {
            return ['ok' => false, 'reason' => 'expired', 'age' => $age];
        }
        if ($age < $minSeconds) {
            return ['ok' => false, 'reason' => 'too_fast', 'age' => $age];
        }
        return ['ok' => true, 'age' => $age];
    }

    private function sign(string $ts): string
    {
        return hash_hmac('sha256', 'np-form|' . $ts, $this->secret);
    }
}
