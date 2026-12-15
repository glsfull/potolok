"""Serve private Basic-auth JSON once to the local Playwright staging fixture."""

import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


class OneUseCredentials(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != endpoint or self.headers.get('Origin'):
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(credentials)

    def log_message(self, *_):
        pass


def read_private(path):
    if path.stat().st_mode & 0o077:
        raise SystemExit('Set each private JSON file to permissions 600 before running this fixture')
    return json.loads(path.read_text())


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('basic', type=Path)
parser.add_argument('--admin', type=Path)
parser.add_argument('--fixture', type=Path)
arguments = parser.parse_args()
if bool(arguments.admin) != bool(arguments.fixture):
    parser.error('--admin and --fixture must be provided together')
try:
    fields = read_private(arguments.basic)
    basic = {key: fields[key] for key in ('username', 'password')}
    endpoint = '/basic-auth'
    payload = basic
    if arguments.admin:
        admin = read_private(arguments.admin)
        payload = {'basic': basic, 'admin': {key: admin[key] for key in ('url', 'username', 'password')},
                   'fixture': read_private(arguments.fixture)}
        endpoint = '/staging-fixture'
    credentials = json.dumps(payload).encode()
except (ValueError, KeyError, TypeError):
    raise SystemExit('Provide a Basic-auth JSON object with username and password and an admin JSON object with url, username and password when using --admin') from None

with HTTPServer(('127.0.0.1', 25291), OneUseCredentials) as server:
    server.handle_request()
