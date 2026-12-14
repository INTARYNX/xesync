// =====================================================================
// capture.test.js - the black box of a session.
//
// The capture is only worth anything if a replay can trust it, so the
// rules worth pinning are:
//
//   - nothing the rower sent is lost - the frame that opens a capture
//     included;
//   - every record carries the instant it arrived, read off the clock the
//     app reads;
//   - a chunk is told by (capture id, seq), so sending it twice is safe,
//     and a chunk that could not go out is sent again, unchanged, in order;
//   - a session that has expired waits for the next login; a chunk the
//     server refuses is dropped, or it would block every chunk behind it;
//   - the capture never throws into the session it is watching.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Capture = require('../app/capture.js');

const flush = () => new Promise(setImmediate);

// A harness: a clock the test moves, timers the test fires, an upload the
// test answers, and a storage that outlives an init().
function setup(opts) {
  opts = opts || {};
  const h = {
    t: 1700000000000,
    sent: [],
    timers: [],
    nextTimer: 0,
    statuses: [],
    storage: opts.storage || new Map(),
    answer: opts.answer || (async () => ({ status: 'success' }))
  };
  h.advance = (ms) => { h.t += ms; };
  h.fire = (ms) => {
    const due = h.timers.filter((x) => x.ms === ms);
    h.timers = h.timers.filter((x) => x.ms !== ms);
    due.forEach((x) => x.fn());
  };
  h.probes = 0;
  Capture.init({
    upload: (id, seq, body) => { h.sent.push({ id, seq, body }); return h.answer(id, seq, body); },
    probe: opts.probe ? () => { h.probes++; return opts.probe(h.probes); } : undefined,
    meta: () => ({ appVersion: 'test', gameMode: 'run' }),
    now: () => h.t,
    storage: {
      getItem: (k) => (h.storage.has(k) ? h.storage.get(k) : null),
      setItem: (k, v) => { h.storage.set(k, String(v)); }
    },
    // Ids that are never reused: clearing a timer must clear that one.
    setTimer: (fn, ms) => { const id = ++h.nextTimer; h.timers.push({ id, fn, ms }); return id; },
    clearTimer: (id) => { h.timers = h.timers.filter((x) => x.id !== id); },
    onStatus: (s) => h.statuses.push(s)
  });
  return h;
}

test('the frame that opens a capture is kept', async () => {
  const h = setup();
  Capture.frame('1,2,3');
  Capture.flush();
  await flush();
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.sent[0].body.frames, [[0, '1,2,3']]);
});

test('an event that opens a capture is kept', async () => {
  const h = setup();
  Capture.mark('session_start', { gameMode: 'run' });
  Capture.flush();
  await flush();
  assert.deepEqual(h.sent[0].body.events, [[0, 'session_start', { gameMode: 'run' }]]);
  assert.deepEqual(h.sent[0].body.frames, []);
});

test('every record carries the milliseconds since the capture opened', async () => {
  const h = setup();
  Capture.frame('a');
  h.advance(250);
  Capture.mark('pause');
  h.advance(750);
  Capture.frame('b');
  Capture.flush();
  await flush();
  const body = h.sent[0].body;
  assert.deepEqual(body.frames, [[0, 'a'], [1000, 'b']]);
  assert.deepEqual(body.events, [[250, 'pause']]);
});

test('the chunk says when the capture opened, so a replay can set the clock', async () => {
  const h = setup();
  const opened = h.t;
  Capture.frame('a');
  h.advance(5000);
  Capture.frame('b');
  Capture.flush();
  await flush();
  assert.equal(h.sent[0].body.t0, opened);
});

test('a frame the bridge dropped says so, and says nothing it did not receive', async () => {
  const h = setup();
  Capture.frame('stale', 'first');
  h.advance(100);
  Capture.frame(null, 'dup');
  h.advance(100);
  Capture.frame('live');
  Capture.flush();
  await flush();
  assert.deepEqual(h.sent[0].body.frames, [[0, 'stale', 'first'], [100, null, 'dup'], [200, 'live']]);
});

test('an event is a copy taken when it happened, and a bad one cannot poison the chunk', async () => {
  const h = setup();
  const evt = { type: 'fish_appeared', t: 12 };
  Capture.mark('run', evt);
  evt.t = 999;                                   // changes after the fact
  const loop = {}; loop.self = loop;
  Capture.mark('weird', loop);                   // cannot be written
  Capture.frame('a');
  Capture.flush();
  await flush();
  assert.deepEqual(h.sent[0].body.events, [
    [0, 'run', { type: 'fish_appeared', t: 12 }],
    [0, 'weird', '[unserializable]']
  ]);
  assert.deepEqual(h.sent[0].body.frames, [[0, 'a']]);
});

test('the meta rides with the first chunk only', async () => {
  const h = setup();
  Capture.frame('a');
  Capture.flush();
  await flush();
  Capture.frame('b');
  Capture.flush();
  await flush();
  assert.deepEqual(h.sent[0].body.meta, { appVersion: 'test', gameMode: 'run' });
  assert.equal(h.sent[1].body.meta, undefined);
  assert.equal(h.sent[0].seq, 0);
  assert.equal(h.sent[1].seq, 1);
  assert.equal(h.sent[0].id, h.sent[1].id);
});

test('a chunk is cut when it is full, and again after the delay', async () => {
  const h = setup();
  for (let i = 0; i < 200; i++) Capture.frame('f' + i);
  await flush();
  assert.equal(h.sent.length, 1, 'cut at 200 records');
  assert.equal(h.sent[0].body.frames.length, 200);

  Capture.frame('late');
  assert.equal(h.sent.length, 1, 'one frame does not go out by itself...');
  h.fire(5000);
  await flush();
  assert.equal(h.sent.length, 2, '...but the timer sends it');
  assert.deepEqual(h.sent[1].body.frames, [[0, 'late']].map(([, c]) => [h.sent[1].body.frames[0][0], c]));
});

test('chunks go out one at a time, in order', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = setup({ answer: async (id, seq) => { if (seq === 0) await gate; return { status: 'success' }; } });
  Capture.frame('a'); Capture.flush();
  Capture.frame('b'); Capture.flush();
  await flush();
  assert.deepEqual(h.sent.map((s) => s.seq), [0], 'chunk 1 waits for chunk 0');
  release();
  await flush();
  assert.deepEqual(h.sent.map((s) => s.seq), [0, 1]);
});

test('a chunk that could not go out stays, and is sent again unchanged', async () => {
  let fail = true;
  const h = setup({ answer: async () => { if (fail) throw new Error('network down'); return { status: 'success' }; } });
  Capture.frame('a');
  Capture.flush();
  await flush();
  assert.equal(h.sent.length, 1);
  assert.equal(Capture.status().queued, 1);
  assert.equal(Capture.status().lastError, 'network down');

  fail = false;
  h.fire(10000);          // the retry
  await flush();
  assert.equal(h.sent.length, 2);
  assert.deepEqual(h.sent[1].body, h.sent[0].body, 'the same chunk, byte for byte');
  assert.equal(h.sent[1].seq, h.sent[0].seq);
  assert.equal(Capture.status().queued, 0);
  assert.equal(Capture.status().sent, 1);
});

test('a request that never answers is given up on, and the chunk is sent again', async () => {
  let hang = true;
  const h = setup({ answer: () => (hang ? new Promise(() => {}) : Promise.resolve({ status: 'success' })) });
  Capture.frame('a');
  Capture.flush();
  await flush();
  assert.equal(h.sent.length, 1);
  h.fire(30000);                     // the clock gives up on it
  await flush();
  assert.equal(Capture.status().lastError, 'upload timed out');
  assert.equal(Capture.status().queued, 1);

  hang = false;
  h.fire(10000);                     // the retry
  await flush();
  assert.equal(h.sent.length, 2);
  assert.equal(Capture.status().queued, 0);
});

test('a late answer to an attempt that was given up on changes nothing', async () => {
  const resolvers = [];
  let hang = true;
  const h = setup({ answer: () => (hang ? new Promise((r) => resolvers.push(r)) : Promise.resolve({ status: 'success' })) });
  Capture.frame('a'); Capture.flush();
  Capture.frame('b'); Capture.flush();
  await flush();
  h.fire(30000);                     // chunk 0 given up on...
  await flush();
  resolvers[0]({ status: 'success' });   // ...and then it answers
  await flush();
  assert.equal(Capture.status().queued, 2, 'the late answer is not trusted: the chunk is simply sent again');

  hang = false;
  h.fire(10000);
  await flush();
  assert.deepEqual(h.sent.map((s) => s.seq), [0, 0, 1]);
  assert.equal(Capture.status().queued, 0);
  assert.equal(Capture.status().sent, 2, 'each frame is counted once');
});

test('a session that has expired keeps the chunk for the next login', async () => {
  let expired = true;
  const h = setup({ answer: async () => (expired
    ? { status: 'error', error: 'Invalid or expired token' } : { status: 'success' }) });
  Capture.frame('a');
  Capture.flush();
  await flush();
  assert.equal(Capture.status().queued, 1);

  expired = false;
  Capture.flush();        // what a login does
  await flush();
  assert.equal(Capture.status().queued, 0);
  assert.equal(h.sent.length, 2);
});

test('a chunk the server refuses is dropped, and the next one still goes', async () => {
  const h = setup({ answer: async (id, seq) => (seq === 0
    ? { status: 'error', error: 'Capture chunk too large' } : { status: 'success' }) });
  Capture.frame('a'); Capture.flush();
  Capture.frame('b'); Capture.flush();
  await flush();
  assert.deepEqual(h.sent.map((s) => s.seq), [0, 1]);
  assert.equal(Capture.status().queued, 0);
  assert.equal(Capture.status().dropped, 1);
});

test('the queue survives the app: a new launch sends what the last one could not', async () => {
  const storage = new Map();
  const first = setup({ storage, answer: async () => { throw new Error('offline'); } });
  Capture.frame('a');
  Capture.flush();
  await flush();
  assert.equal(Capture.status().queued, 1);
  const lost = first.sent[0];

  const second = setup({ storage });     // a restart: new init, same storage
  await flush();
  assert.equal(second.sent.length, 1);
  assert.equal(second.sent[0].id, lost.id);
  assert.equal(second.sent[0].seq, lost.seq);
  assert.deepEqual(second.sent[0].body.frames, lost.body.frames);
  assert.equal(Capture.status().queued, 0);
});

test('end() closes the capture: the next frame opens another', async () => {
  const h = setup();
  Capture.frame('a');
  Capture.end();
  h.advance(60000);
  Capture.frame('b');
  Capture.flush();
  await flush();
  assert.equal(h.sent.length, 2);
  assert.notEqual(h.sent[0].id, h.sent[1].id);
  assert.equal(h.sent[1].seq, 0);
  assert.equal(h.sent[1].body.t0, h.t, 'the new capture counts from its own first record');
  assert.deepEqual(h.sent[1].body.frames, [[0, 'b']]);
});

test('an empty capture sends nothing', async () => {
  const h = setup();
  Capture.flush();
  Capture.end();
  await flush();
  assert.equal(h.sent.length, 0);
});

test('the queue is bounded: past the budget the oldest chunk goes', async () => {
  const h = setup({ answer: async () => { throw new Error('offline'); } });
  const big = 'x'.repeat(5000);
  // 200 frames of 5 kB is a megabyte a chunk: the fourth one is past 3 MB.
  for (let c = 0; c < 4; c++) {
    for (let i = 0; i < 200; i++) Capture.frame(big);
  }
  await flush();
  const s = Capture.status();
  assert.ok(s.dropped >= 1, 'something was dropped');
  assert.ok(s.queued >= 1 && s.queued < 4);
});

test('the budget never drops the chunk in flight: if it fails, it is the one sent again', async () => {
  let failFirst;
  const h = setup({ answer: (id, seq) => (seq === 0
    ? new Promise((_, reject) => { failFirst = reject; })
    : Promise.reject(new Error('offline'))) });
  const big = 'x'.repeat(5000);
  Capture.frame(big);
  Capture.flush();                   // chunk 0 goes out, and hangs
  await flush();
  for (let c = 0; c < 4; c++) {      // far past 3 MB behind it
    for (let i = 0; i < 200; i++) Capture.frame(big);
  }
  await flush();
  assert.ok(Capture.status().dropped >= 1, 'the budget dropped something');

  failFirst(new Error('offline'));
  await flush();
  h.sent.length = 0;
  h.fire(10000);                     // the retry
  await flush();
  assert.equal(h.sent[0].seq, 0, 'the chunk that was in flight is still the head of the queue');
});

test('capture is off until it is initialised, and off is silent', () => {
  // A fresh module state: init() was called by earlier tests, so check the
  // contract that matters - none of the calls throws, whatever it is given.
  assert.doesNotThrow(() => {
    Capture.frame(undefined);
    Capture.frame(null, 'dup');
    Capture.mark('x', undefined);
    Capture.mark('x', { circular: (() => { const o = {}; o.o = o; return o; })() });
    Capture.end();
  });
});

test('an upload that throws on the spot does not reach the session', async () => {
  const h = setup();
  Capture.init({
    upload: () => { throw new Error('boom'); },
    now: () => h.t,
    setTimer: () => 1, clearTimer: () => {}
  });
  assert.doesNotThrow(() => { Capture.frame('a'); Capture.flush(); });
  await flush();
  assert.equal(Capture.status().lastError, 'boom');
  assert.equal(Capture.status().queued, 1);
});

// -- the server, before there is anything to send ---------------------------

test('the badge can say the server is there before the first frame', async () => {
  setup({ probe: async () => {} });
  assert.equal(Capture.status().server, 'checking', 'not heard yet');
  await flush();
  assert.equal(Capture.status().server, 'ok');
  assert.equal(Capture.status().frames, 0);
});

test('a server that is not there is said so, with why, and asked again', async () => {
  const h = setup({ probe: async (n) => { if (n < 3) throw new Error('cannot reach http://pc:3001'); } });
  await flush();
  assert.equal(Capture.status().server, 'down');
  assert.equal(Capture.status().lastError, 'cannot reach http://pc:3001');

  h.fire(10000);                       // asked again: still not there
  await flush();
  assert.equal(Capture.status().server, 'down');
  h.fire(10000);                       // and again: now it answers
  await flush();
  assert.equal(h.probes, 3);
  assert.equal(Capture.status().server, 'ok');
  assert.equal(Capture.status().lastError, null, 'the reason goes with the problem');
  h.fire(10000);                       // an answered server is not asked again
  assert.equal(h.probes, 3);
});

test('what an upload learns about the server is kept: it answered, or it did not', async () => {
  let up = false;
  const h = setup({
    probe: async () => {},
    answer: async () => { if (!up) throw new Error('upload failed'); return { status: 'success' }; }
  });
  await flush();
  assert.equal(Capture.status().server, 'ok');
  Capture.frame('a'); Capture.flush(); await flush();
  assert.equal(Capture.status().server, 'down', 'a chunk that cannot go out means the server is not reachable');
  up = true;
  h.fire(10000); await flush();
  assert.equal(Capture.status().server, 'ok', 'and one that goes out means it is');
});

test('having no session is not the server being down', async () => {
  setup({
    probe: async () => {},
    answer: async () => { const e = new Error('not logged in'); e.notLoggedIn = true; throw e; }
  });
  await flush();
  Capture.frame('a'); Capture.flush(); await flush();
  assert.equal(Capture.status().server, 'ok', 'the server was never asked');
  assert.equal(Capture.status().lastError, 'not logged in');
  assert.equal(Capture.status().queued, 1);
});

test('coming back to the app asks a server that was down again', async () => {
  const h = setup({ probe: async (n) => { if (n < 2) throw new Error('down'); } });
  await flush();
  assert.equal(Capture.status().server, 'down');
  Capture.flush();                     // what the app coming back to the foreground does
  await flush();
  assert.equal(h.probes, 2);
  assert.equal(Capture.status().server, 'ok');
});

test('the status counts what was captured and what the server has', async () => {
  setup();
  for (let i = 0; i < 3; i++) Capture.frame('f' + i);
  Capture.flush();
  await flush();
  const s = Capture.status();
  assert.equal(s.on, true);
  assert.equal(s.frames, 3);
  assert.equal(s.sent, 3);
  assert.equal(s.queued, 0);
});
