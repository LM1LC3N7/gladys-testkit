import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { once } from 'node:events';
import { tcpServer } from '../index.mjs';

const client = async (port) => {
  const socket = connect(port, '127.0.0.1');
  socket.setEncoding('latin1');
  socket.text = '';
  socket.on('data', (d) => (socket.text += d));
  socket.on('error', () => {});
  await once(socket, 'connect');
  return socket;
};
const until = async (cond, ms = 2000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

test('greets, answers after its latency, reads everything waiting at once', async (t) => {
  const reads = [];
  const dev = await tcpServer({
    onConnect: () => 'HELLO\n',
    onData: (chunk) => {
      reads.push(chunk.toString());
      return `ok ${chunk}\n`;
    },
    latencyMs: 80,
  });
  t.after(() => dev.close());
  const c = await client(dev.port);
  t.after(() => c.destroy());
  c.write('one;');
  await until(() => reads.length === 1);
  c.write('two;');
  c.write('three;');
  await until(() => reads.length === 2);
  assert.deepEqual(reads, ['one;', 'two;three;']);
  await until(() => c.text.includes('two;three;'));
  assert.equal(c.text, 'HELLO\nok one;\nok two;three;\n');
  assert.equal(dev.text(), 'one;two;three;');
});

test('single client: a second one is closed at once; open connections counted', async (t) => {
  const dev = await tcpServer({ singleClient: true });
  t.after(() => dev.close());
  const first = await client(dev.port);
  await until(() => dev.open === 1);
  const second = await client(dev.port);
  await once(second, 'close');
  assert.equal(dev.refused, 1);
  assert.equal(dev.open, 1);
  first.destroy();
  await until(() => dev.open === 0);
  const third = await client(dev.port);
  await until(() => dev.open === 1);
  third.destroy();
  assert.equal(dev.connections, 2);
  assert.equal(dev.peak, 1);
});

test('silentAfter: reads on, answers no more; closeAfterBytes cuts the connection', async (t) => {
  const dev = await tcpServer({ onData: () => 'A', silentAfter: 1 });
  t.after(() => dev.close());
  const c = await client(dev.port);
  c.write('x');
  await until(() => c.text === 'A');
  c.write('y');
  await until(() => dev.received.length === 2);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.text, 'A');
  c.destroy();

  dev.closeAfterBytes = 4;
  const d = await client(dev.port);
  d.write('12345');
  await once(d, 'close');
  assert.equal(d.text, '');
});

test('close() waits while a client is still connected and an answer pending', async () => {
  const dev = await tcpServer({ onData: () => 'late', latencyMs: 60_000 });
  const c = await client(dev.port);
  c.write('x');
  await until(() => dev.received.length === 1);
  await dev.close();
  await once(c, 'close');
});
