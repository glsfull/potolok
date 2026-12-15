"""Run from the staging ocStore root, with the PHP probe on stdin."""
import json
import os
import shutil
import socketserver
import subprocess
import sys
import threading

messages = []


class Sink(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(10)
        self.wfile.write(b'220 fixture.example.test ESMTP\r\n')
        for line in self.rfile:
            if line == b'DATA\r\n':
                self.wfile.write(b'354 Send message\r\n')
                data = []
                for part in self.rfile:
                    if part == b'.\r\n':
                        messages.append(b''.join(data))
                        break
                    data.append(part)
            elif line == b'QUIT\r\n':
                self.wfile.write(b'221 Closing\r\n')
                return
            elif not line.startswith((b'EHLO ', b'HELO ', b'MAIL FROM:', b'RCPT TO: <qa@example.test>')):
                self.wfile.write(b'550 Unexpected command\r\n')
                continue
            self.wfile.write(b'250 OK\r\n')


with socketserver.TCPServer(('127.0.0.1', 0), Sink) as server:
    thread = threading.Thread(target=server.serve_forever)
    thread.start()
    try:
        env = dict(os.environ, NP_SMTP_PORT=str(server.server_address[1]))
        output = subprocess.check_output([shutil.which('php7.4') or 'php'], env=env, stdin=sys.stdin)
        result = json.loads(output)
        if len(messages) != 1 or b'qa@example.test' not in messages[0]:
            raise RuntimeError('Expected exactly one SMTP delivery')
        print(json.dumps(result))
    finally:
        server.shutdown()
        thread.join()
