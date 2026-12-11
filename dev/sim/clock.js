'use strict';
// =====================================================================
// dev/sim/clock.js - a virtual clock. Time only moves when the
// simulation says so, so a scenario of ten minutes runs in milliseconds
// and always gives the same answer.
//
// Everything the app uses to wait is here: setTimeout, setInterval,
// requestAnimationFrame, Date and performance.now. A promise that has to
// settle is not a timer: the simulation lets the real microtask queue
// drain between two steps (see flush()).
// =====================================================================

function makeClock(startMs, opts) {
  opts = opts || {};
  let now = startMs;
  let seq = 0;
  const timers = new Map();   // id -> { id, at, fn, args, every, seq }
  const frames = new Map();   // id -> { id, at, fn, seq }

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(now);
      else super(...args);
    }
    static now() { return now; }
  }

  function setTimeout(fn, ms, ...args) {
    const id = ++seq;
    timers.set(id, { id, at: now + Math.max(0, Number(ms) || 0), fn, args, seq: id });
    return id;
  }
  function clearTimeout(id) { timers.delete(id); }
  function setInterval(fn, ms, ...args) {
    const id = ++seq;
    const every = Math.max(1, Number(ms) || 0);
    timers.set(id, { id, at: now + every, fn, args, every, seq: id });
    return id;
  }
  function clearInterval(id) { timers.delete(id); }
  function requestAnimationFrame(fn) {
    const id = ++seq;
    frames.set(id, { id, at: now + 1000 / 60, fn, seq: id });
    return id;
  }
  function cancelAnimationFrame(id) { frames.delete(id); }

  // The earliest thing due at or before the limit, or null.
  function nextDue(limit) {
    let best = null;
    for (const t of timers.values()) {
      if (t.at > limit) continue;
      if (!best || t.at < best.at || (t.at === best.at && t.seq < best.seq)) best = t;
    }
    for (const f of frames.values()) {
      if (f.at > limit) continue;
      if (!best || f.at < best.at || (f.at === best.at && f.seq < best.seq)) best = f;
    }
    return best;
  }

  // Run everything due at or before the given instant, in order, without
  // letting promise continuations run in between (advance() does that).
  function runDue(until) {
    let guard = 0;
    for (;;) {
      const due = nextDue(until);
      if (!due) break;
      if (++guard > 200000) throw new Error('clock: 200000 timers fired without reaching the target - a loop is spinning');
      now = Math.max(now, due.at);
      if (due.every !== undefined) due.at += due.every;
      else if (timers.has(due.id)) timers.delete(due.id);
      else frames.delete(due.id);
      try {
        due.fn(...(due.args || []));
      } catch (e) {
        if (!opts.onError) throw e;
        opts.onError(e, due);
      }
    }
  }

  // Let the real microtask queue (and the macrotask queue once, for
  // promise chains that hop through it) settle.
  function flush(times) {
    let p = Promise.resolve();
    for (let i = 0; i < (times || 4); i++) p = p.then(() => new Promise((r) => setImmediate(r)));
    return p;
  }

  // Move time forward, firing what is due in order and letting the
  // promises settle between two firings.
  async function advance(ms) {
    const target = now + Math.max(0, ms);
    let guard = 0;
    for (;;) {
      const due = nextDue(target);
      if (!due) break;
      if (++guard > 200000) throw new Error('clock: too many steps - a loop is spinning');
      runDue(Math.max(now, due.at));
      await flush(2);
    }
    now = target;
    await flush(3);
  }

  async function advanceTo(ms) { return advance(Math.max(0, ms - now)); }

  return {
    Date: FakeDate,
    performance: { now: () => now },
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame, cancelAnimationFrame,
    now: () => now,
    advance, advanceTo, flush,
    pending: () => ({ timers: timers.size, frames: frames.size }),
    timers: () => [...timers.values()].map((t) => ({ at: t.at, every: t.every })),
    set(ms) { now = ms; }
  };
}

module.exports = { makeClock };
