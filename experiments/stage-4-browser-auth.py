"""Serve private Basic-auth JSON once to the local Playwright staging fixture."""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import sys


class OneUseCredentials(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/basic-auth' or self.headers.get('Origin'):
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(credentials)

    def log_message(self, *_):
        pass


source = Path(sys.argv[1])
if source.stat().st_mode & 0o077:
    raise SystemExit('Set the credential file permissions to 600 before running this fixture')
try:
    fields = json.loads(source.read_text())
    credentials = json.dumps({key: fields[key] for key in ('username', 'password')}).encode()
except (ValueError, KeyError, TypeError):
    raise SystemExit('Provide a JSON object with username and password') from None

with HTTPServer(('127.0.0.1', 25291), OneUseCredentials) as server:
    server.handle_request()
