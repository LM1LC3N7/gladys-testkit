import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { blackhole, loadWs, refusePort, wsServer } from '../index.mjs';

test('blackhole: accepts, reads, never answers', async () => {
  const hole = await blackhole();
  const socket = connect(hole.port, '127.0.0.1');
  let got = 0;
  socket.on('data', (d) => (got += d.length));
  await once(socket, 'connect');
  socket.write('ping');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(got, 0);
  assert.equal(hole.received, 4);
  assert.equal(hole.open, 1);
  await hole.close();
  await once(socket, 'close');
});

test('refusePort: ECONNREFUSED', async () => {
  const socket = connect(await refusePort(), '127.0.0.1');
  const [err] = await once(socket, 'error');
  assert.equal(err.code, 'ECONNREFUSED');
});

// ws comes from a repo that has it (the kit depends on nothing).
const WS_FROM = process.env.TESTKIT_WS_FROM ?? '/home/claude/code/integrations/gladys-atag';
const hasWs = existsSync(`${WS_FROM}/node_modules/ws`);

test('wsServer: greeting, answers, broadcast, close', { skip: !hasWs && `no ws in ${WS_FROM}` }, async () => {
  const { WebSocket } = loadWs(WS_FROM);
  const srv = await wsServer({
    from: WS_FROM,
    onConnection: () => ({ hello: 1 }),
    onMessage: (text) => (text === 'ping' ? 'pong' : undefined),
  });
  const ws = new WebSocket(srv.url);
  const got = [];
  ws.on('message', (m) => got.push(m.toString()));
  await once(ws, 'open');
  ws.send('ping');
  ws.send('other');
  while (got.length < 2) await new Promise((r) => setTimeout(r, 5));
  srv.broadcast({ push: true });
  while (got.length < 3) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(got, ['{"hello":1}', 'pong', '{"push":true}']);
  assert.equal(srv.messages.length, 2);
  await srv.close();
  await once(ws, 'close');
});

test('loadWs: a clear error when ws is missing', () => {
  assert.throws(() => loadWs('/'), /ws not found from \//);
});
