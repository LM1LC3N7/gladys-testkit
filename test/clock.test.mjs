import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measurePeriod, realClock, spyOn, testClock } from '../index.mjs';

test('testClock: every read moves 1 µs, wall and monotonic', () => {
  const clock = testClock({ start: 1_000_000 });
  const a = clock.monotonic();
  const b = clock.monotonic();
  assert.ok(b > a);
  assert.ok(Math.abs(b - a - 0.001) < 1e-9);
  assert.ok(clock.now() > 1_000_000);
});

test('testClock: advance fires due timers in order, does not await them', async () => {
  const clock = testClock();
  const { timers } = clock;
  const fired = [];
  timers.setTimeout(() => fired.push('b'), 200);
  timers.setTimeout(() => fired.push('a'), 100);
  const gone = timers.setTimeout(() => fired.push('never'), 150);
  timers.clearTimeout(gone);
  // An async callback that never ends: advance must not wait for it.
  timers.setTimeout(async () => {
    fired.push('hung');
    await new Promise(() => {});
  }, 50);
  const every = timers.setInterval(() => fired.push('i'), 120);
  await clock.advance(250);
  assert.deepEqual(fired, ['hung', 'a', 'i', 'b', 'i']);
  timers.clearInterval(every);
  assert.equal(clock.pending, 0);
  assert.ok(clock.elapsed >= 250);
});

test('testClock: a timer set by a timer fires within the same advance', async () => {
  const clock = testClock();
  const at = [];
  const loop = () => {
    at.push(Math.round(clock.monotonic()));
    clock.timers.setTimeout(loop, 1000);
  };
  clock.timers.setTimeout(loop, 0);
  await clock.advance(3001);
  assert.deepEqual(at, [0, 1000, 2000, 3000]);
});

test('realClock + measurePeriod: the period of the decisions, sped up', async () => {
  const clock = realClock({ speed: 100 });
  const app = {
    decide() {
      clock.timers.setTimeout(() => app.decide(), 3000);
    },
  };
  const spy = spyOn(app, 'decide', clock);
  app.decide();
  const gaps = await measurePeriod(spy, { count: 4, period: 3000 });
  clock.close();
  spy.restore();
  assert.equal(gaps.length, 3);
  assert.ok(clock.timersSet >= 4);
});

test('measurePeriod fails on a wrong period, with the gaps', async () => {
  const clock = realClock({ speed: 100 });
  const app = { decide: () => clock.timers.setTimeout(() => app.decide(), 1000) };
  const spy = spyOn(app, 'decide', clock);
  app.decide();
  await assert.rejects(measurePeriod(spy, { count: 3, period: 3000 }), /gaps \d+, \d+ ms, expected 2700..4500/);
  clock.close();
});
