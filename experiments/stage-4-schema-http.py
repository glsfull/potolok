"""Validate the JSON-LD used by canonical staging pages against the Schema.org vocabulary."""

import argparse
import base64
from collections import Counter
from datetime import datetime
from html.parser import HTMLParser
import json
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree


BASE = 'https://naketano.ru/staging/'
PUBLIC = 'https://natyazhnyye-potolki.ru/'
SITEMAP = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class StructuredData(HTMLParser):
    def __init__(self):
        super().__init__()
        self.payload = None
        self.documents = []

    def handle_starttag(self, tag, attributes):
        if tag == 'script' and dict(attributes).get('type') == 'application/ld+json':
            self.payload = []

    def handle_data(self, data):
        if self.payload is not None:
            self.payload.append(data)

    def handle_endtag(self, tag):
        if tag == 'script' and self.payload is not None:
            self.documents.append(json.loads(''.join(self.payload)))
            self.payload = None


def terms(value):
    if not value:
        return set()
    return {entry['@id'] for entry in (value if isinstance(value, list) else [value])}


def vocabulary_types(vocabulary, name):
    """Return the declared class and its Schema.org ancestors."""
    pending = ['schema:' + name]
    ancestors = set()
    while pending:
        term = pending.pop()
        if term in ancestors or vocabulary.get(term, {}).get('@type') != 'rdfs:Class':
            continue
        ancestors.add(term)
        pending.extend(terms(vocabulary[term].get('rdfs:subClassOf')))
    return ancestors


def check_node(node, vocabulary, counts, ids, url):
    if set(node) == {'@id'}:
        assert node['@id'] in ids, f'{url} has unresolved JSON-LD reference {node["@id"]}'
        return
    name = node.get('@type', '')
    ancestors = vocabulary_types(vocabulary, name)
    assert ancestors, f'{url} has unknown JSON-LD type {name}'
    counts[name] += 1
    for key, value in node.items():
        if key in ('@type', '@id'):
            continue
        term = vocabulary.get('schema:' + key)
        assert term and term['@type'] == 'rdf:Property', f'{url} has unknown property {name}.{key}'
        domains = terms(term.get('schema:domainIncludes'))
        assert not domains or domains & ancestors, f'{url} has unexpected {name}.{key}'
        ranges = terms(term.get('schema:rangeIncludes'))
        for item in value if isinstance(value, list) else [value]:
            if isinstance(item, dict):
                check_node(item, vocabulary, counts, ids, url)
                actual = vocabulary_types(vocabulary, item.get('@type', ids.get(item.get('@id'), '')))
                assert not ranges or ranges & actual, f'{url} has unexpected type for {name}.{key}'
            elif isinstance(item, str):
                if 'schema:Text' in ranges:
                    assert item.strip(), f'{url} has empty {name}.{key}'
                elif ranges & {'schema:URL', 'schema:Thing', 'schema:CreativeWork', 'schema:ImageObject'} and item.startswith(('http://', 'https://')):
                    assert urlsplit(item).netloc, f'{url} has invalid URL in {name}.{key}'
                elif ranges & {'schema:Date', 'schema:DateTime'}:
                    datetime.fromisoformat(item)
                else:
                    raise AssertionError(f'{url} has unexpected text value for {name}.{key}')
            else:
                assert type(item) in (float, int) and ranges & {'schema:Number', 'schema:Integer', 'schema:Float'}, (
                    f'{url} has unexpected value for {name}.{key}'
                )


def validator_snippets(pages, output):
    """Export JSON-LD only, with public URLs, for the external validator's code input."""
    for kind in ('HomeAndConstructionBusiness', 'Service', 'FAQPage', 'BreadcrumbList', 'BlogPosting'):
        nodes = next(nodes for nodes in pages.values() if kind in {node['@type'] for node in nodes})
        references = {node['@id'] for node in nodes if '@id' in node}
        if kind != 'HomeAndConstructionBusiness':
            nodes = nodes + [
                node for node in pages[BASE]
                if node['@type'] == 'HomeAndConstructionBusiness' and node['@id'] not in references
            ]
        document = json.dumps({'@context': 'https://schema.org', '@graph': nodes}, ensure_ascii=False, indent=2)
        document = document.replace(BASE, PUBLIC).replace('<', '\\u003c')
        assert 'naketano.ru' not in document and '/admin/' not in document
        snippet = '<script type="application/ld+json">\n' + document + '\n</script>\n'
        (output / (kind + '.html')).write_text(snippet)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('basic_file', type=Path)
    parser.add_argument('schema_file', type=Path)
    parser.add_argument('--validator-snippets', type=Path, help='Existing directory for redacted JSON-LD samples')
    args = parser.parse_args()
    if args.basic_file.stat().st_mode & 0o077:
        raise SystemExit('Protect the staging credentials with mode 600')
    basic = json.loads(args.basic_file.read_text())
    authorization = 'Basic ' + base64.b64encode(f'{basic["username"]}:{basic["password"]}'.encode()).decode()
    opener = build_opener(NoRedirect())
    vocabulary = {node['@id']: node for node in json.loads(args.schema_file.read_text())['@graph']}

    def read(url):
        if not url.startswith(BASE):
            raise ValueError('Only request pages under the closed staging storefront')
        with opener.open(Request(url, headers={'Authorization': authorization})) as response:
            return response.read().decode()

    def locations(url):
        return [loc.text for loc in ElementTree.fromstring(read(url)).findall('.//s:loc', SITEMAP)]

    urls = [page for section in locations(BASE + 'sitemap.xml') for page in locations(section)]
    counts = Counter()
    pages = {}
    for url in urls:
        html = StructuredData()
        html.feed(read(url))
        assert html.documents, f'{url} needs JSON-LD'
        nodes = []
        for document in html.documents:
            assert document['@context'] == 'https://schema.org', url
            nodes.extend(document['@graph'])
        pages[url] = nodes
    ids = {node['@id']: node['@type'] for nodes in pages.values() for node in nodes if '@id' in node}
    for url, nodes in pages.items():
        if url != BASE:
            lists = [node for node in nodes if node['@type'] == 'BreadcrumbList']
            assert len(lists) == 1, f'{url} needs one BreadcrumbList'
            crumbs = lists[0]['itemListElement']
            assert len(crumbs) >= 2 and crumbs[0]['item'] == BASE and crumbs[-1]['item'] == url, url
            assert [crumb['position'] for crumb in crumbs] == list(range(1, len(crumbs) + 1)), url
        for node in nodes:
            check_node(node, vocabulary, counts, ids, url)
    if args.validator_snippets:
        validator_snippets(pages, args.validator_snippets)
    print(f'{len(urls)} canonical pages, {sum(counts.values())} nodes: {dict(sorted(counts.items()))}')


if __name__ == '__main__':
    main()
