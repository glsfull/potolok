<?php
// php experiments/production-seo.php [production-host] [YandexBot|Googlebot]
$base = 'https://natyazhnyye-potolki.ru/';

function checkRobots($body) {
    if (preg_match('~^\s*Disallow:\s*/\**\s*(?:#.*)?$~im', $body)) {
        throw new Exception('Site-wide Disallow in robots.txt');
    }
    $expected = file_get_contents(__DIR__.'/../site/production/robots.txt');
    $normalize = static fn($text) => trim(str_replace("\r\n", "\n", $text));
    if ($expected === false || $normalize($body) !== $normalize($expected)) {
        throw new Exception('Public robots.txt differs from site/production/robots.txt');
    }
}

function checkDirectives($value, $source, $url) {
    if (preg_match('/(?:^|[,\s])(noindex|none|nosnippet|max-snippet\s*:\s*0)(?=$|[,\s])/i', $value, $match)) {
        throw new Exception("$source: $match[1] $url");
    }
}

function checkHeaders($headers, $url) {
    preg_match_all('/^X-Robots-Tag:[ \t]*(.*)$/im', $headers, $matches);
    foreach ($matches[1] as $value) {
        if (preg_match('/^([\w-]+)\s*:\s*/', $value, $prefix)) {
            $name = strtolower($prefix[1]);
            if (in_array($name, ['googlebot', 'yandex', 'yandexbot'], true)) {
                $value = substr($value, strlen($prefix[0]));
            } elseif (!in_array($name, ['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after'], true)) {
                continue;
            }
        }
        checkDirectives($value, 'X-Robots-Tag', $url);
    }
}

function checkMeta($xpath, $url) {
    foreach ($xpath->query('//meta[@name]') as $meta) {
        $name = strtolower(trim($meta->getAttribute('name')));
        if (in_array($name, ['robots', 'googlebot', 'yandex', 'yandexbot'], true)) {
            checkDirectives($meta->getAttribute('content'), "meta $name", $url);
        }
    }
}

function fetchPublic($url) {
    global $base, $agent;
    if (strpos($url, $base) !== 0) throw new Exception('Unexpected sitemap origin');
    $ch = curl_init($url);
    if ($agent) curl_setopt($ch, CURLOPT_USERAGENT, $agent);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HEADER, true);
    $response = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    if (getenv('NP_SEO_TRACE')) fwrite(STDERR, "HTTP $status $url\n");
    if ($response === false || $status !== 200) throw new Exception("HTTP $status $url ".curl_error($ch));
    $size = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    checkHeaders(substr($response, 0, $size), $url);
    return substr($response, $size);
}
function locations($url) {
    $xml = simplexml_load_string(fetchPublic($url));
    $links = $xml->xpath('//*[local-name()="loc"]');
    if (!$links) throw new Exception("Empty map $url");
    return array_map('strval', $links);
}
if (realpath($_SERVER['SCRIPT_FILENAME']) !== __FILE__) return;

$host = parse_url($base, PHP_URL_HOST);
$beforeLaunch = $argc === 2 && $argv[1] === '--before-launch';
$agent = $argv[2] ?? '';
if (!$beforeLaunch && (strtolower($argv[1] ?? $host) !== $host
    || !in_array($agent, ['', 'Googlebot', 'YandexBot'], true) || $argc > 3)) {
    fwrite(STDERR, "Usage: php experiments/production-seo.php [$host [YandexBot|Googlebot] | --before-launch]\nSearch: site:$host\n");
    exit(1);
}
echo "Checking $base ", $agent ?: 'default', " — site:$host\n";
$urls = [];
foreach (locations($base.'sitemap.xml') as $map) $urls = array_merge($urls, locations($map));
if (!in_array($base, $urls) || count(array_unique($urls)) !== count($urls)) throw new Exception('Invalid inventory');
$errors = 0;
foreach (['karta-sayta/', 'potolok-v-razreze/'] as $path) {
    if (!in_array($base.$path, $urls, true)) {
        echo "$path missing from sitemap\n";
        $errors++;
        $urls[] = $base.$path;
    }
}
foreach ($urls as $url) {
    $html = fetchPublic($url);
    $doc = new DOMDocument();
    @$doc->loadHTML('<?xml encoding="UTF-8">'.$html, LIBXML_NONET);
    $xpath = new DOMXPath($doc);
    $issues = [];
    foreach (['title'=>'//title', 'description'=>'//meta[@name="description"]/@content', 'h1'=>'//h1',
              'canonical'=>'//link[@rel="canonical"]/@href'] as $name=>$query) {
        $items = $xpath->query($query);
        $value = trim($items->item(0)->nodeValue ?? '');
        if ($items->length !== 1 || !$value || ($name === 'canonical' && $value !== $url)
            || isset($seen[$name][$value])) $issues[] = $name;
        $seen[$name][$value] = true;
    }
    try {
        checkMeta($xpath, $url);
    } catch (Exception $e) {
        $issues[] = $e->getMessage();
    }
    $types = [];
    foreach ($xpath->query('//script[@type="application/ld+json"]') as $script) {
        $data = json_decode($script->textContent, true, 512, JSON_THROW_ON_ERROR);
        foreach ($data['@graph'] ?? [$data] as $node) $types[] = $node['@type'];
    }
    if (!$types || ($url !== $base && !in_array('BreadcrumbList', $types))) $issues[] = 'schema';
    if (in_array('BlogPosting', $types) && !$xpath->query('//aside//a[contains(@href,"#calc")]')->length) $issues[] = 'CTA';
    if ($issues) { echo "$url ", implode(',', $issues), "\n"; $errors++; }
}
echo count($urls), " pages, $errors failed\n";
if ($beforeLaunch) {
    echo "Before launch: public robots.txt not checked\n";
} else {
    checkRobots(fetchPublic($base.'robots.txt'));
    echo "robots.txt OK\n";
}
exit($errors ? 1 : 0);
