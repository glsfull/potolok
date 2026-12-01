<?php
declare(strict_types=1);

namespace Np\Stub;

/**
 * Лимит заявок по IP и телефону (2.2.6): ≤ 3 за 10 минут, ≤ 20 в сутки.
 * Хранилище — файлы в private/storage/ratelimit, ключи хэшируются.
 */
final class RateLimiter
{
    /** @var string */
    private $dir;
    /** @var int */
    private $per10Min;
    /** @var int */
    private $perDay;

    public function __construct(string $dir, int $per10Min = 3, int $perDay = 20)
    {
        $this->dir = $dir;
        $this->per10Min = $per10Min;
        $this->perDay = $perDay;
    }

    /** Проверяет лимит и, если он не превышен, засчитывает попытку. */
    public function hit(string $key, ?int $now = null): bool
    {
        $now ??= time();
        if (!is_dir($this->dir) && !mkdir($this->dir, 0700, true) && !is_dir($this->dir)) {
            return true; // не можем вести учёт — не блокируем клиента
        }
        $file = $this->dir . '/' . hash('sha256', $key) . '.json';
        $fh = fopen($file, 'c+');
        if ($fh === false) {
            return true;
        }
        try {
            flock($fh, LOCK_EX);
            $raw = stream_get_contents($fh);
            $hits = json_decode($raw !== false && $raw !== '' ? $raw : '[]', true);
            $hits = array_values(array_filter(is_array($hits) ? $hits : [], static fn ($t) => is_int($t) && $t > $now - 86400));
            $recent = count(array_filter($hits, static fn ($t) => $t > $now - 600));
            if ($recent >= $this->per10Min || count($hits) >= $this->perDay) {
                return false;
            }
            $hits[] = $now;
            ftruncate($fh, 0);
            rewind($fh);
            fwrite($fh, json_encode($hits));
            return true;
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }
}
