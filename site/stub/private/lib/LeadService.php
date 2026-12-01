<?php
declare(strict_types=1);

namespace Np\Stub;

/**
 * Приём заявки: токен формы → лимиты → валидация → сохранение → доставка.
 * Порядок проверок — по 2.2.6 и 2.6.2.
 */
final class LeadService
{
    /** @var array<string, mixed> */
    private $config;
    /** @var FormToken */
    private $token;
    /** @var RateLimiter */
    private $limiter;
    /** @var LeadStore */
    private $store;
    /** @var Notifier */
    private $notifier;

    public function __construct(array $config, FormToken $token, RateLimiter $limiter, LeadStore $store, Notifier $notifier)
    {
        $this->config = $config;
        $this->token = $token;
        $this->limiter = $limiter;
        $this->store = $store;
        $this->notifier = $notifier;
    }

    /**
     * @param array<string, mixed> $input POST
     * @return array{status: int, body: array<string, mixed>}
     */
    public function handle(array $input, string $ip, ?int $now = null): array
    {
        $now ??= time();
        $leads = $this->config['leads'] ?? [];
        if (empty($leads['enabled'])) {
            return ['status' => 503, 'body' => ['ok' => false, 'message' => 'Приём заявок временно выключен. Позвоните нам, пожалуйста.']];
        }

        $check = LeadValidator::validate($input);
        $lead = $check['lead'];
        $spam = $check['spam'];

        // Honeypot: молча «успех», ничего не сохраняем и не отправляем.
        if (in_array('honeypot', $spam, true)) {
            return ['status' => 200, 'body' => ['ok' => true, 'message' => 'Спасибо! Перезвоним в рабочее время.']];
        }

        $token = $this->token->verify((string) ($input['token'] ?? ''), (int) ($leads['min_fill_seconds'] ?? 3), 86400, $now);
        if (!$token['ok']) {
            if (($token['reason'] ?? '') === 'too_fast') {
                $spam[] = 'too_fast';
            } else {
                return ['status' => 400, 'body' => ['ok' => false, 'message' => 'Форма устарела. Обновите страницу и отправьте заявку ещё раз.']];
            }
        }

        if (!$check['ok']) {
            return ['status' => 422, 'body' => ['ok' => false, 'errors' => $check['errors'], 'message' => 'Проверьте поля формы.']];
        }

        $limits = $leads['rate_limit'] ?? [];
        if (!$this->limiter->hit('ip:' . $ip, $now) || !$this->limiter->hit('phone:' . $lead['phone'], $now)) {
            return ['status' => 429, 'body' => ['ok' => false, 'message' => 'Заявок с этого номера уже несколько. Мы перезвоним — или позвоните нам сами.']];
        }

        $lead['spam'] = $spam;
        $lead['consent_version'] = (string) ($leads['consent_version'] ?? '');
        $lead['consent_at'] = gmdate('Y-m-d H:i:s', $now);
        $lead['ip_hash'] = hash_hmac('sha256', $ip, (string) $this->config['secret']);

        try {
            $saved = $this->store->save($lead);
        } catch (\Throwable $e) {
            error_log('[np-stub] lead save failed: ' . $e->getMessage());
            $saved = null;
        }

        $delivery = [];
        if ($spam === []) {
            $delivery = $this->notifier->send($lead, $saved['id'] ?? 'без номера');
        }

        if ($saved === null && !in_array(true, $delivery, true)) {
            return ['status' => 500, 'body' => ['ok' => false, 'message' => 'Не получилось отправить заявку. Позвоните нам, пожалуйста.']];
        }

        return ['status' => 200, 'body' => [
            'ok' => true,
            'id' => $saved['id'] ?? null,
            'message' => 'Спасибо! Перезвоним в рабочее время и договоримся о замере.',
        ]];
    }
}
