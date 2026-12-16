<?php
// Run with php experiments/production-seo.php. No credentials required.
$base = 'https://natyazhnyye-potolki.ru/';
function fetchPublic($url) {
    global $base;
    if (strpos($url, $base) !== 0) throw new Exception('Unexpected sitemap origin');
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HEADER, true);
    $response = curl_exec($ch);
    if (curl_getinfo($ch, CURLINFO_HTTP_CODE) !== 200) throw new Exception("HTTP error $url");
    $size = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    if (preg_match('/^X-Robots-Tag:.*noindex/im', substr($response, 0, $size))) throw new Exception("noindex $url");
    return substr($response, $size);
}
function locations($url) {
    $xml = simplexml_load_string(fetchPublic($url));
    $links = $xml->xpath('//*[local-name()="loc"]');
    if (!$links) throw new Exception("Empty map $url");
    return array_map('strval', $links);
}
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
    if ($xpath->query('//meta[@name="robots" and contains(@content,"noindex")]')->length) $issues[] = 'noindex';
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
exit($errors ? 1 : 0);
