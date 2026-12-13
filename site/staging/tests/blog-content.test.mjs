import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const library = fileURLToPath(new URL('../ocstore/system/library/np/blogcontent.php', import.meta.url));
const photos = fileURLToPath(new URL('../../../examples/ceiling-3d/photos/', import.meta.url));
const images = ['float', 'glossy', 'install', 'living', 'matte'].map((name) =>
  `<img src="/staging/image/${name}.webp" alt="Фотография ${name}">`);

function inspect(html) {
  const result = spawnSync('php', ['-r', String.raw`
    require $argv[1];
    $body = Np\BlogContent::body(stream_get_contents(STDIN));
    echo json_encode(array(
      'words' => Np\BlogContent::words($body),
      'images' => Np\BlogContent::images($body, $argv[2], 'https://store.example/staging/'),
      'clean' => Np\BlogContent::sanitize($body, array('/ceny/' => 'Цены'))
    ));
  `, library, photos], { input: html, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return JSON.parse(result.stdout);
}

test('считает 1100 слов основного текста и пять загруженных изображений', () => {
  const body = '<p>' + 'пример '.repeat(1100) + '</p>';
  const { words, images: count } = inspect(body + images.join(''));
  assert.equal(words, 1100);
  assert.equal(count, 5);
});

test('исключает заголовки, скрытый текст, подписи, повторные и внешние изображения', () => {
  const { words, images: count, clean } = inspect(`
    <h2>Заголовок</h2><p onclick="return false">Рабочий пример {{price}}</p>
    <figcaption>Подпись к фото</figcaption><div hidden>Скрытые слова</div>
    <script>ignored text</script><noscript>disabled</noscript>
    ${images[0]}${images[0]}<div hidden>${images[1]}</div>
    <img src="https://elsewhere.example/staging/image/glossy.webp" alt="Внешнее">
    <img src="/staging/image/install.webp"><img src="/staging/image/absent.webp" alt="Нет файла">
    <a href="/ceny/" style="color:red">Цены</a><a href="/unknown/">Ссылка</a>
  `);
  assert.equal(words, 4);
  assert.equal(count, 1);
  assert.match(clean, /<a href="\/ceny\/">Цены<\/a>/);
  assert.doesNotMatch(clean, /onclick|style=|unknown|<script|<img/);
});
