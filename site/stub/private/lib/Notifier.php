<?php
declare(strict_types=1);

namespace Np\Stub;

/** Доставка заявки в Telegram и на e-mail (каналы включаются в config.php). */
final class Notifier
{
    /** @var array<string, mixed> */
    private $config;
    /** @var callable(string, array<string, string>): bool */
    private $httpPost;
    /** @var callable(string, string, string, string): bool */
    private $mailer;

    /**
     * @param array<string, mixed> $config полный конфиг
     */
    public function __construct(array $config, ?callable $httpPost = null, ?callable $mailer = null)
    {
        $this->config = $config;
        $this->httpPost = $httpPost ?? [self::class, 'curlPost'];
        $this->mailer = $mailer ?? static fn (string $to, string $subject, string $body, string $headers): bool => mail($to, $subject, $body, $headers);
    }

    /** Передавать ли телефон без маски (Q14 + уведомление РКН, 2.2.6). */
    public function telegramFullData(): bool
    {
        $tg = $this->config['telegram'] ?? [];
        return !empty($tg['full_data']) && !empty($tg['rkn_cross_border_notified']);
    }

    /** @param array<string, mixed> $lead */
    public function telegramText(array $lead, string $id): string
    {
        $phone = $this->telegramFullData() ? Phone::format($lead['phone']) : Phone::mask($lead['phone']);
        $meta = $lead['meta'] ?? [];
        $lines = [
            '🆕 Заявка ' . $id . ' — Бесплатный замер (заглушка)',
            '👤 ' . $lead['name'] . ' · 📞 ' . $phone,
        ];
        if (($lead['comment'] ?? '') !== '') {
            $lines[] = '💬 ' . $lead['comment'];
        }
        $source = trim(($meta['utm_source'] ?? '') . ' / ' . ($meta['utm_medium'] ?? ''), ' /');
        $lines[] = '📄 Страница: ' . ($meta['page_url'] ?? '/');
        $lines[] = '📊 Источник: ' . ($source !== '' ? $source : ($meta['referrer'] ?? 'прямой заход'));
        if (!$this->telegramFullData()) {
            $lines[] = '🔒 Телефон скрыт до уведомления РКН о трансграничной передаче. Полный номер — в базе заявок.';
        }
        return implode("\n", $lines);
    }

    /**
     * @param array<string, mixed> $lead
     * @return array<string, bool> канал → доставлено
     */
    public function send(array $lead, string $id): array
    {
        $result = [];
        $tg = $this->config['telegram'] ?? [];
        if (!empty($tg['enabled']) && ($tg['bot_token'] ?? '') !== '') {
            $url = rtrim((string) ($tg['api_base'] ?? 'https://api.telegram.org'), '/') . '/bot' . $tg['bot_token'] . '/sendMessage';
            $text = $this->telegramText($lead, $id);
            $ok = true;
            foreach ((array) ($tg['chat_ids'] ?? []) as $chatId) {
                $ok = ($this->httpPost)($url, ['chat_id' => (string) $chatId, 'text' => $text, 'disable_web_page_preview' => 'true']) && $ok;
            }
            $result['telegram'] = $ok && !empty($tg['chat_ids']);
        }

        $mail = $this->config['mail'] ?? [];
        if (!empty($mail['enabled']) && !empty($mail['to'])) {
            // В теме — домен из base_url: заявки с тестового стенда не спутать с боевыми.
            $host = (string) (parse_url((string) ($this->config['base_url'] ?? ''), PHP_URL_HOST) ?: 'natyazhnyye-potolki.ru');
            $subject = '=?UTF-8?B?' . base64_encode('Заявка ' . $id . ' с ' . $host) . '?=';
            $meta = $lead['meta'] ?? [];
            $body = implode("\n", [
                'Новая заявка на бесплатный замер (сайт-заглушка).',
                '',
                'Номер: ' . $id,
                'Имя: ' . $lead['name'],
                'Телефон: ' . Phone::format($lead['phone']),
                'Комментарий: ' . (($lead['comment'] ?? '') !== '' ? $lead['comment'] : '—'),
                'Страница: ' . ($meta['page_url'] ?? '/'),
                'Источник: ' . ($meta['utm_source'] ?? ($meta['referrer'] ?? 'прямой заход')),
                'Согласие на обработку ПДн: версия ' . $lead['consent_version'] . ', ' . $lead['consent_at'] . ' UTC',
            ]);
            $headers = implode("\r\n", [
                'From: ' . $mail['from'],
                'MIME-Version: 1.0',
                'Content-Type: text/plain; charset=UTF-8',
                'Content-Transfer-Encoding: 8bit',
            ]);
            $ok = true;
            foreach ((array) $mail['to'] as $to) {
                $ok = ($this->mailer)((string) $to, $subject, $body, $headers) && $ok;
            }
            $result['mail'] = $ok;
        }
        return $result;
    }

    /** @param array<string, string> $fields */
    public static function curlPost(string $url, array $fields): bool
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => http_build_query($fields),
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_TIMEOUT => 5,
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        if ($body === false || $code !== 200) {
            error_log('[np-stub] Telegram delivery failed: HTTP ' . $code . ' ' . curl_error($ch));
            return false;
        }
        return true;
    }
}
