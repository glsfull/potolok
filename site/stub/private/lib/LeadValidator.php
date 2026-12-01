<?php
declare(strict_types=1);

namespace Np\Stub;

/** Серверная валидация формы «Бесплатный замер» по таблице 2.6.2. */
final class LeadValidator
{
    public const NAME_MIN = 2;
    public const NAME_MAX = 50;
    public const COMMENT_MAX = 1000;

    /**
     * @param array<string, mixed> $input данные POST
     * @return array{ok: bool, errors: array<string, string>, lead: array<string, mixed>, spam: list<string>}
     */
    public static function validate(array $input): array
    {
        $errors = [];
        $spam = [];

        $name = self::clean((string) ($input['name'] ?? ''));
        $len = mb_strlen($name);
        if ($len < self::NAME_MIN || $len > self::NAME_MAX || !preg_match('/^[\p{L}][\p{L}\s\-]*$/u', $name)) {
            $errors['name'] = 'Напишите имя: от 2 до 50 букв.';
        }

        $phone = Phone::normalize((string) ($input['phone'] ?? ''));
        if ($phone === null) {
            $errors['phone'] = 'Проверьте номер: нужен российский телефон из 10 цифр после +7.';
        }

        $comment = self::clean((string) ($input['comment'] ?? ''));
        if (mb_strlen($comment) > self::COMMENT_MAX) {
            $errors['comment'] = 'Комментарий длиннее 1000 символов.';
        }
        if (preg_match_all('~(https?://|www\.)~iu', $comment) > 2) {
            $spam[] = 'links';
        }

        $consent = ($input['consent'] ?? '') === '1';
        if (!$consent) {
            $errors['consent'] = 'Без согласия на обработку данных мы не сможем перезвонить.';
        }

        if (trim((string) ($input['website'] ?? '')) !== '') {
            $spam[] = 'honeypot';
        }

        $meta = [];
        foreach (['page_url', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'yclid', 'ym_client_id'] as $key) {
            $value = self::clean((string) ($input[$key] ?? ''));
            if ($value !== '') {
                $meta[$key] = mb_substr($value, 0, 500);
            }
        }

        return [
            'ok' => $errors === [],
            'errors' => $errors,
            'spam' => $spam,
            'lead' => [
                'form_id' => 'zamer_stub',
                'name' => $name,
                'phone' => $phone,
                'comment' => $comment,
                'consent' => $consent,
                'meta' => $meta,
            ],
        ];
    }

    /** Обрезка, удаление HTML и управляющих символов. */
    public static function clean(string $value): string
    {
        $value = strip_tags($value);
        $value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value) ?? '';
        return trim(preg_replace('/[ \t]+/u', ' ', $value) ?? '');
    }
}
