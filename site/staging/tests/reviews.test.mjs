import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const library = fileURLToPath(new URL('../ocstore/system/library/np/review.php', import.meta.url));

function review(expression, input) {
  const script = `
    require $argv[1];
    $input = json_decode(stream_get_contents(STDIN), true);
    try { echo json_encode(${expression}); } catch (InvalidArgumentException $exception) { echo 'null'; }
  `;
  return JSON.parse(execFileSync('php', ['-r', script, library], { input: JSON.stringify(input), encoding: 'utf8' }));
}

test('validates review content and requires a rating between 1 and 5', () => {
  const expression = 'Np\\Review::content($input)';
  const example = { author_name: 'Тест &amp; пример', text: 'Строка 1\nСтрока 2', rating: '2' };
  assert.deepEqual(review(expression, example), { ...example, author_name: 'Тест & пример', rating: 2 });
  for (const rating of ['0', '6', '1.5', ['5']]) assert.equal(review(expression, { ...example, rating }), null);
  assert.equal(review(expression, { ...example, author_name: 'я'.repeat(101) }), null);
  assert.equal(review(expression, { ...example, text: 'я'.repeat(4001) }), null);
});

test('accepts review sources only on the configured HTTPS host', () => {
  const expression = 'Np\\Review::providerUrl($input[0], $input[1])';
  assert.equal(review(expression, ['https://2gis.ru/moscow/firm/1/tab/reviews', '2gis']), 'https://2gis.ru/moscow/firm/1/tab/reviews');
  assert.equal(review(expression, ['https://rutube.ru/video/example/', 'video']), 'https://rutube.ru/video/example/');
  for (const url of ['https://yandex.ru.example.test/maps/', 'https://ya.ru@example.test/', 'http://ya.ru/maps/',
    'https://ya.ru:8080/maps/', 'https://ya.ru\\@example.test/maps/', 'javascript:example()']) {
    assert.equal(review(expression, [url, 'yandex_maps']), '');
  }
});

test('serves only generated private photo names and at most five per review', () => {
  const expression = 'Np\\Review::photoNames(json_encode($input))';
  const names = ['1', '2', '3', '4', '5', '6'].map((digit) => digit.repeat(32) + '.webp');
  assert.deepEqual(review(expression, ['../example.webp', ['x'], '/x.webp', ...names]), names.slice(0, 5));
  assert.deepEqual(review(expression, { path: 'example.php' }), []);
});
