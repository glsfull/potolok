import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

function landing(input) {
  const script = String.raw`
    require 'ocstore/system/library/np/landing.php';
    require 'ocstore/system/library/np/review.php';
    $input = json_decode(stream_get_contents(STDIN), true);
    try {
      echo json_encode(is_string($input) ? Np\Landing::type($input)
        : Np\Landing::blocks($input, 'theme/potolki/image/photo/'));
    } catch (InvalidArgumentException $exception) { echo 'null'; }
  `;
  return JSON.parse(execFileSync('php', ['-r', script], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), input: JSON.stringify(input),
  }));
}

test('landing pages use commercial paths and reserve existing sections', () => {
  assert.equal(landing('/dlya-biznesa/ofisy/'), 'b2b');
  assert.equal(landing('/pomeshcheniya/v-dom/'), 'room');
  for (const path of ['/', '/blog/test/', '/rayony/test/', '/vidy/../']) assert.equal(landing(path), '');
});

test('landing blocks are ordered, validate media and reject duplicate controls and off-site links', () => {
  const fields = { order: { gallery: '4', text: '1', calculator: '2', links: '6' },
    gallery: 'living-720.webp | Зал', links: '/ceny/ | Цены', text: 'A &amp; B\nC' };
  const blocks = landing(fields);
  assert.deepEqual(blocks.map(b => b.type), ['text', 'calculator', 'gallery', 'links']);
  assert.deepEqual(blocks[0].rows, [['A & B'], ['C']]);
  for (const changes of [{ order: {} }, { order: { calculator: '2', form: '2' } },
    { links: '//other/ | Тест' }, { links: 'javascript:alert(1) | Тест' },
    { gallery: '../living-720.webp | Зал' }, { gallery: 'missing.webp | Зал' }, { gallery: 'living-720.webp' }]) {
    assert.equal(landing({ ...fields, ...changes }), null);
  }
});
