import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:https';
import { connect } from 'node:tls';
import { once } from 'node:events';
import { certs, httpServer, httpsServer, reply } from '../index.mjs';

test('routes, 404, reply(), 5xx on demand, recorded requests', async (t) => {
  const srv = await httpServer({
    routes: {
      '/info': { name: 'hub' },
      'POST /set': (req) => reply(201, { got: req.json.v }, { 'x-id': '7' }),
    },
    status5xx: 1,
  });
  t.after(() => srv.close());
  assert.equal((await fetch(`${srv.url}/info`)).status, 503);
  assert.deepEqual(await (await fetch(`${srv.url}/info`)).json(), { name: 'hub' });
  const res = await fetch(`${srv.url}/set?x=1`, { method: 'POST', body: '{"v":3}' });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('x-id'), '7');
  assert.deepEqual(await res.json(), { got: 3 });
  assert.equal((await fetch(`${srv.url}/nope`)).status, 404);
  assert.equal(srv.count('/info'), 2);
  assert.equal(srv.count('POST /set'), 1);
  assert.deepEqual(srv.requests[2].query, { x: '1' });
});

test('latency, a write applied after its ack, big body', async (t) => {
  const state = { mode: 'off' };
  const srv = await httpServer({
    latencyMs: 30,
    applyDelayMs: 80,
    routes: {
      'GET /state': () => state,
      'PATCH /state': (req, s) => {
        s.apply(() => Object.assign(state, req.json));
        return { ok: true };
      },
    },
  });
  t.after(() => srv.close());
  const t0 = performance.now();
  await fetch(`${srv.url}/state`, { method: 'PATCH', body: '{"mode":"heat"}' });
  assert.ok(performance.now() - t0 >= 25);
  assert.equal((await (await fetch(`${srv.url}/state`)).json()).mode, 'off');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await (await fetch(`${srv.url}/state`)).json()).mode, 'heat');
  srv.bigBody = 100_000;
  const text = await (await fetch(`${srv.url}/state`)).text();
  assert.equal(text.length, 100_000 + JSON.stringify(state).length);
});

test('silent and drop answers; close() does not wait for a hung request', async () => {
  const srv = await httpServer({ routes: { '/hang': 'silent', '/drop': 'drop' } });
  await assert.rejects(fetch(`${srv.url}/drop`));
  const hung = fetch(`${srv.url}/hang`).catch((e) => e);
  await new Promise((r) => setTimeout(r, 30));
  await srv.close();
  assert.ok((await hung) instanceof Error);
});

const peer = (port) =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/', rejectUnauthorized: false }, (res) => {
      res.resume();
      resolve(req.socket.getPeerX509Certificate().fingerprint256);
    });
    req.on('error', reject);
    req.end();
  });

test('https: the bundled device certificate', async (t) => {
  const srv = await httpsServer({ routes: { '/': {} } });
  t.after(() => srv.close());
  assert.equal(await peer(srv.port), certs.device.fingerprint256);
  assert.equal(srv.cert.fingerprint256, certs.device.fingerprint256);
});

test('https impostor: another certificate, an answer before any request', async (t) => {
  const imp = await httpsServer({ impostor: { body: { forged: 1 } } });
  t.after(() => imp.close());
  const socket = connect({ host: '127.0.0.1', port: imp.port, rejectUnauthorized: false });
  await once(socket, 'secureConnect');
  assert.equal(socket.getPeerX509Certificate().fingerprint256, certs.impostor.fingerprint256);
  const [chunk] = await once(socket, 'data');
  assert.match(chunk.toString(), /^HTTP\/1.1 200 OK[\s\S]*\{"forged":1\}$/);
  assert.equal(imp.received, 0);
  socket.destroy();
});
