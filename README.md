# gladys-testkit

Fake devices and clocks for testing Gladys external integrations: ESM, Node 22/24, no dependency.
Clone it next to your integrations and import it by path from a repo test or a throwaway script
(or copy the files you need into `test/kit`); every server listens on 127.0.0.1 (free port) and
`await x.close()` closes it and its connections. `npm test` tests the kit (set `TESTKIT_SDK_FROM` and
`TESTKIT_WS_FROM` to an integration repo with `node_modules` to run the SDK and WebSocket tests).

```js
import { tcpServer, httpServer, testClock } from '../../gladys-testkit/index.mjs';
```

**Test certificates only**: `certs/*.key` are private keys made for these tests and published on
purpose. Never use them anywhere else.

**`tcpServer({ onConnect, onData, latencyMs, singleClient, silentAfter, closeAfterBytes })`**: a
device read like a firmware loop: everything waiting in one chunk (pipelined requests arrive glued),
`onData(chunk, conn)` returns the answer, sent after `latencyMs`. Counters `connections`, `refused`,
`open`, `peak`; `received`, `text()`, `push(data)`. Options can be changed live (`dev.silent = true`).
`const cube = await tcpServer({ singleClient: true, onConnect: () => 'H:...\r\n', onData: (c) => 'S:00,0,31\r\n' });`

**`httpServer({ routes, latencyMs, applyDelayMs, status5xx, bigBody })`**, **`httpsServer({ cert, ... })`**:
routes `'GET /x'` or `'/x'` -> object (JSON 200), `reply(status, body, headers)`, `'silent'`, `'drop'`,
or `(request, srv) => ...`. `srv.apply(fn)` runs fn `applyDelayMs` later (acked, applied late);
`status5xx: n` gives n 503s; `bigBody` pads each answer. `requests`, `count('PATCH /zone')`, `url`.
`routes: { 'PATCH /zone': (r, s) => (s.apply(() => (zone.mode = r.json.mode)), { ok: true }) }`

**HTTPS and impostor**: the device certificate is `certs.device` (bundled, `fingerprint256` to pin);
`httpsServer({ impostor: true | { body } })` presents `certs.impostor` and writes a forged
`200` right after the handshake, before any request; `received` = bytes the client still sent.
`selfSigned(cn)` makes another certificate (pure Node, no openssl).

**`wsServer({ from, onConnection, onMessage })`**: `ws` comes from the calling repo (`from`: its
directory, default cwd; or pass `WebSocketServer`). `url`, `messages`, `broadcast(data)`.
`const srv = await wsServer({ from: REPO, onMessage: (t) => (t === 'ping' ? 'pong' : undefined) });`

**`blackhole()`**: accepts, reads, never answers (`open`, `received`). **`refusePort()`**: a port
that refuses (ECONNREFUSED). `` const hole = await blackhole(); config.host = `127.0.0.1:${hole.port}`; ``

**`testClock({ start })`**: `now()`, `monotonic()`, `timers` (set/clear Timeout/Interval) for an app
that takes them by injection. Each read moves 1 µs (a decision reading the clock twice sees it move).
`await clock.advance(ms)` fires the due timers in order without awaiting their promise (as Node),
one event-loop turn between two; `settle()` lets pending promises run.

**`realClock({ speed })`** + **`spyOn(obj, 'method', clock)`** + **`measurePeriod(spy, { count, period })`**:
real clock sped up (`timers` divided by speed, `now`/`monotonic` in simulated ms, `timersSet`,
`close()`). Spy the method that decides (not the requests: their latency blurs the period); the gaps
must be within `min`..`max` (default 0.9..1.5 x period: late under load, never early).
```js
const clock = realClock({ speed: 100 });
const app = new App({ gladys, now: clock.now, monotonic: clock.monotonic, timers: clock.timers });
const spy = spyOn(app, 'poll', clock);
await app.start(config);
await measurePeriod(spy, { count: 3, period: 30_000 }); // throws with the gaps
await app.stop(); clock.close();
```

**`withMutation(repo, { file, from, to }, fn)`**, **`caught(repo, mutations, args)`**, **`mutate(file, from, to)`**:
copies the repo to a temp dir (no `.git`, `node_modules` linked), applies the mutations (`from`
found exactly once) and removes the copy; the repo is never touched. `nodeTest(dir, args)`.
`assert.ok(await caught(REPO, { file: 'src/app.js', from: '>= 30', to: '> 30' }, ['test/app.test.js']));`

**Fake Gladys**: the SDK's `createFakeGladys` is enough (`@gladysassistant/integration-sdk/testing`).
From a script: `const { createFakeGladys } = await sdkTesting(REPO)`; `memoryLogger()` keeps `lines`.
