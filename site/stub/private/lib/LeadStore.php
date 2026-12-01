<?php
declare(strict_types=1);

namespace Np\Stub;

/**
 * Хранение заявок. Основное хранилище — MySQL (таблица np_stub_lead, schema.sql).
 * Если база не настроена или недоступна, заявка дописывается в JSONL-файл
 * вне веб-корня: заявка не теряется ни при каком сбое (2.6.2).
 * На этапе 4 заявки из np_stub_lead импортируются в np_leads / np_crm.
 */
final class LeadStore
{
    private ?\PDO $pdo = null;

    /** @var array{dsn?: string, user?: string, password?: string} */
    private $db;
    /** @var string */
    private $fallbackDir;

    /** @param array{dsn?: string, user?: string, password?: string} $db */
    public function __construct(array $db, string $fallbackDir)
    {
        $this->db = $db;
        $this->fallbackDir = $fallbackDir;
    }

    /**
     * @param array<string, mixed> $lead
     * @return array{id: string, storage: string}
     */
    public function save(array $lead): array
    {
        $row = [
            'created_at' => gmdate('Y-m-d H:i:s'),
            'form_id' => (string) $lead['form_id'],
            'name' => (string) $lead['name'],
            'phone' => (string) $lead['phone'],
            'comment' => (string) ($lead['comment'] ?? ''),
            'consent_version' => (string) $lead['consent_version'],
            'consent_at' => (string) $lead['consent_at'],
            'is_spam' => !empty($lead['spam']) ? 1 : 0,
            'spam_reasons' => implode(',', $lead['spam'] ?? []),
            'meta' => json_encode((object) ($lead['meta'] ?? []), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'ip_hash' => (string) ($lead['ip_hash'] ?? ''),
        ];

        if (($this->db['dsn'] ?? '') !== '') {
            try {
                $pdo = $this->pdo();
                $cols = array_keys($row);
                $sql = sprintf(
                    'INSERT INTO np_stub_lead (%s) VALUES (%s)',
                    implode(', ', $cols),
                    implode(', ', array_map(static fn ($c) => ':' . $c, $cols)),
                );
                $pdo->prepare($sql)->execute($row);
                return ['id' => 'db-' . $pdo->lastInsertId(), 'storage' => 'db'];
            } catch (\Throwable $e) {
                error_log('[np-stub] DB save failed, using file fallback: ' . $e->getMessage());
            }
        }

        $id = 'file-' . gmdate('YmdHis') . '-' . bin2hex(random_bytes(3));
        $row['id'] = $id;
        if (!is_dir($this->fallbackDir) && !mkdir($this->fallbackDir, 0700, true) && !is_dir($this->fallbackDir)) {
            throw new \RuntimeException('Cannot create lead storage dir');
        }
        $file = $this->fallbackDir . '/leads-' . gmdate('Y-m') . '.jsonl';
        $ok = file_put_contents($file, json_encode($row, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX);
        if ($ok === false) {
            throw new \RuntimeException('Cannot write lead file');
        }
        @chmod($file, 0600);
        return ['id' => $id, 'storage' => 'file'];
    }

    private function pdo(): \PDO
    {
        return $this->pdo ??= new \PDO(
            (string) $this->db['dsn'],
            (string) ($this->db['user'] ?? ''),
            (string) ($this->db['password'] ?? ''),
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_TIMEOUT => 5],
        );
    }
}
