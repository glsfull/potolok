import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const library = fileURLToPath(new URL('../ocstore/system/library/np/blogcontent.php', import.meta.url));
const photos = fileURLToPath(new URL('../../../examples/ceiling-3d/photos/', import.meta.url));
const images = ['float', 'glossy', 'install', 'living', 'matte'].map((name) =>
  `<img src="/staging/image/${name}.webp" alt="Фотография ${name}">`);

function inspect(html, imageDirectory = photos) {
  const result = spawnSync('php', ['-r', String.raw`
    require $argv[1];
    $body = Np\BlogContent::body(stream_get_contents(STDIN));
    echo json_encode(array(
      'words' => Np\BlogContent::words($body),
      'images' => Np\BlogContent::images($body, $argv[2], 'https://store.example/staging/'),
      'clean' => Np\BlogContent::sanitize($body, array('/ceny/' => 'Цены'))
    ));
  `, library, imageDirectory], { input: html, encoding: 'utf8' });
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

test('первые материалы блога проходят проверку объёма, фотографий и основных ключей', () => {
  const blog = new URL('../../../docs/stage-4/blog/', import.meta.url);
  const articles = JSON.parse(readFileSync(new URL('articles.json', blog), 'utf8'));
  const workPhotos = fileURLToPath(new URL('../theme/potolki/image/works/', import.meta.url));

  assert.ok(articles.length >= 2);
  for (const article of articles) {
    const body = readFileSync(new URL(article.file, blog), 'utf8');
    const sources = [...body.matchAll(/<img\b[^>]+src="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(sources.length >= 5, article.topic);
    assert.ok(sources.every((src) => /^image\/catalog\/blog\/issue-29\/[a-z\d-]+\.webp$/.test(src)));
    assert.ok(sources.includes('image/catalog/blog/issue-29/' + article.cover));
    assert.ok(body.toLowerCase().includes(article.keyword.toLowerCase()), article.topic);

    // The CMS uploads these existing photos under the article directory.
    const { words, images } = inspect(body.replaceAll('image/catalog/blog/issue-29/', 'image/'), workPhotos);
    assert.ok(words >= 1100, `${article.topic}: ${words} слов`);
    assert.equal(images, 5, article.topic);
  }
});
