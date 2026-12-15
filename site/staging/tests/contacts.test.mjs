import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const library = fileURLToPath(new URL('../ocstore/system/library/np/contacts.php', import.meta.url));

function contactLinks(settings) {
  const script = `
    require $argv[1];
    $values = json_decode(stream_get_contents(STDIN), true) + Np\\Contacts::DEFAULTS;
    echo json_encode(Np\\Contacts::links($values, 'https://example.test/blog/'));
  `;
  return JSON.parse(execFileSync('php', ['-r', script, library], {
    input: JSON.stringify(settings), encoding: 'utf8',
  }));
}

test('enables only configured contact channels and preserves their order', () => {
  const result = contactLinks({
    order: 'max,phone,wa,tg,chat', tg: '', max: 'https://max.ru/company',
  });
  assert.deepEqual(Object.keys(result), ['max', 'phone', 'wa']);
  assert.equal(result.max.href, 'https://max.ru/company');
  assert.match(new URL(result.wa.href).searchParams.get('text'), /https:\/\/example\.test\/blog\/$/);
});

test('rejects invalid endpoints and repeated channel codes', () => {
  assert.deepEqual(contactLinks({ max: 'https://max.ru.example.test/company' }), []);
  assert.deepEqual(contactLinks({ tg: 'example.test/channel' }), []);
  assert.deepEqual(contactLinks({ chat: 'example.test' }), []);
  assert.deepEqual(contactLinks({ order: 'phone,phone,max,wa,chat' }), []);
});
