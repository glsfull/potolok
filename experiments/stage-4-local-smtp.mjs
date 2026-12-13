import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = process.argv[2];
if (!root) throw new Error('Provide the ocStore root of the local test installation');

const messages = [];
const smtp = createServer(socket => {
  socket.setEncoding('utf8');
  socket.write('220 fixture.example.test ESMTP\r\n');
  let input = '';
  let data = null;
  socket.on('data', chunk => {
    input += chunk;
    for (let end; (end = input.indexOf('\r\n')) >= 0;) {
      const line = input.slice(0, end);
      input = input.slice(end + 2);
      if (data !== null) {
        if (line === '.') {
          messages.push(data.join('\n'));
          data = null;
          socket.write('250 Test message received\r\n');
        } else {
          data.push(line);
        }
      } else if (line === 'DATA') {
        data = [];
        socket.write('354 End with a dot\r\n');
      } else if (line === 'QUIT') {
        socket.end('221 Closing\r\n');
      } else if (line === 'RCPT TO: <qa@example.test>' || /^(EHLO |HELO |MAIL FROM: )/.test(line)) {
        socket.write('250 OK\r\n');
      } else {
        socket.write('550 Unexpected request\r\n');
      }
    }
  });
});

smtp.listen(25290, '127.0.0.1');
await once(smtp, 'listening');
try {
  const worker = fileURLToPath(new URL('../site/staging/server/lead-worker.php', import.meta.url));
  const args = [worker, root];
  if (process.env.NP_TEST_DB_SOCKET) {
    args.unshift('-d', `mysqli.default_socket=${process.env.NP_TEST_DB_SOCKET}`);
  }
  for (let pass = 0; pass < 2; pass++) {
    const [exit] = await once(spawn('php', args, { stdio: 'inherit' }), 'close');
    assert.equal(exit, 0, 'ocStore cron exits cleanly');
  }
  assert.equal(messages.length, 1, 'one message across two worker passes');
  assert.match(messages[0], /staging@example\.test/);
  assert.match(messages[0], /qa@example\.test/);
  console.log('Stock ocStore SMTP received one message through the cron worker.');
} finally {
  smtp.close();
}
