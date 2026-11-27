// =====================================================================
// capture.js - the black box of a session.
//
// A capture build (capacitor/build-capacitor.ps1 -Capture) keeps
// everything the rower said, as it said it, so a session can be rowed
// again at a desk. Three kinds of record, all stamped with the number of
// milliseconds since the capture opened, read off the same Date.now() the
// app reads (ftms_integration.js stamps every packet with it, and the
// session clock, the pace window and the inactivity watchdog all run on
// it - a replay without these instants is not a replay):
//
//   frame  [dt, csv]          what reached the app
//          [dt, csv, 'first'] what the bridge dropped: the stale push that
//          [dt, null, 'dup']  follows a connect, and a frame identical to
//                             the last one (its content is the last one's)
//   event  [dt, name, data]   what the app did with them: session start,
//                             pause, the koi appearing and being landed,
//                             an error thrown
//   meta   once per capture   the build, the screen, the clock's zone, the
//                             mode - what a replay has to reproduce
//
// Records leave in chunks, in order, one request at a time. A chunk is
// identified by (capture id, seq), so the server takes a retry for what
// it is: the same chunk again. A chunk that cannot go out stays in a
// queue kept in storage, and goes out on the next launch.
//
// Pure module: no DOM, no network, no global but the ones it is given.
// The controller supplies the upload, the meta and the clock (see
// controller.js's startCapture). See tests/capture.test.js.
// =====================================================================

var Capture = (function () {
  'use strict';

  // A chunk goes out when it holds this many records, or this long after
  // its first one - whichever comes first.
  var FLUSH_RECORDS = 200;
  var FLUSH_MS      = 5000;
  // How long to wait before trying a chunk again after it failed, and how
  // long to wait for a server that has not answered.
  var RETRY_MS      = 10000;
  var UPLOAD_TIMEOUT_MS = 30000;
  // What the queue may hold, in characters of JSON. Past it the oldest
  // chunks are dropped: a debug capture is not worth filling the phone.
  var MAX_QUEUE_CHARS = 3000000;
  var STORAGE_KEY = 'xesync.capture.queue';
  // How often the status callback hears about plain frames.
  var STATUS_EVERY = 25;

  var cfg = null;            // set by init(); null = capture is off
  var current = null;        // the capture being written: { id, t0, seq, records... }
  var queue = [];            // chunks cut and not yet taken by the server
  var sending = false;
  var timer = null;          // the cut timer
  var retryTimer = null;
  var probeTimer = null;
  // `server` is what the rower can read on the badge before the first frame:
  // 'checking' (not heard yet), 'ok' (the server answered), 'down' (it did not).
  var stats = { frames: 0, sent: 0, dropped: 0, lastError: null, server: 'checking' };

  function now() { return cfg.now ? cfg.now() : Date.now(); }

  function newId(t) {
    var stamp = new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    var rnd = Math.random().toString(36).slice(2, 6);
    return 'cap_' + stamp + '_' + rnd;
  }

  // -- storage: the queue survives the app ------------------------------
  function store() { return cfg.storage || null; }

  function persist() {
    var s = store();
    if (!s) return;
    // Quota: drop the oldest chunk until what is left fits, rather than
    // keeping nothing.
    for (;;) {
      try { s.setItem(STORAGE_KEY, JSON.stringify(queue)); return; }
      catch (e) {
        if (queue.length <= 1) return;
        queue.splice(sending ? 1 : 0, 1);     // never the one in flight
        stats.dropped++;
      }
    }
  }

  function restore() {
    var s = store();
    if (!s) return;
    try {
      var raw = s.getItem(STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list)) queue = list.concat(queue);
    } catch (e) { /* an unreadable queue is an empty one */ }
  }

  function queueChars() {
    var n = 0;
    for (var i = 0; i < queue.length; i++) n += queue[i].chars;
    return n;
  }

  // -- status ------------------------------------------------------------
  function status() {
    return {
      on: !!cfg,
      id: current ? current.id : null,
      frames: stats.frames,
      sent: stats.sent,
      queued: queue.length,
      dropped: stats.dropped,
      lastError: stats.lastError,
      server: stats.server
    };
  }

  // Asks the server whether it is there, now and - while it is not - every
  // RETRY_MS. An upload's own outcome says the same thing and keeps it fresh
  // (see drain); this is for the time before there is anything to upload.
  function check() {
    if (!cfg || !cfg.probe) return;
    if (probeTimer) { cfg.clearTimer(probeTimer); probeTimer = null; }
    var p;
    try { p = cfg.probe(); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(function () {
      stats.server = 'ok';
      if (!queue.length) stats.lastError = null;
      notify();
    }, function (e) {
      stats.server = 'down';
      stats.lastError = (e && e.message) || 'server unreachable';
      notify();
      probeTimer = cfg.setTimer(function () { probeTimer = null; check(); }, RETRY_MS);
    });
  }

  function notify() {
    if (cfg && cfg.onStatus) { try { cfg.onStatus(status()); } catch (e) {} }
  }

  // -- the chunks ----------------------------------------------------------
  function open(t) {
    current = { id: newId(t), t0: t, seq: 0, frames: [], events: [], meta: null };
    try { current.meta = cfg.meta ? cfg.meta() : null; } catch (e) { current.meta = null; }
  }

  function holds() {
    return current && (current.frames.length + current.events.length) > 0;
  }

  // Closes the chunk being written and queues it.
  function cut() {
    if (timer) { cfg.clearTimer(timer); timer = null; }
    if (!holds()) return;
    var body = { v: 1, capture: current.id, seq: current.seq, t0: current.t0,
                 frames: current.frames, events: current.events };
    // The meta rides with the first chunk only - one copy per capture.
    if (current.seq === 0 && current.meta) body.meta = current.meta;
    var item = { id: current.id, seq: current.seq, body: body, frames: body.frames.length };
    item.chars = JSON.stringify(body).length;
    queue.push(item);
    current.seq++;
    current.frames = [];
    current.events = [];
    // Over the budget: the oldest chunk goes - but never the one in flight,
    // which is the head of the queue while it is being sent.
    while (queue.length > 1 && queueChars() > MAX_QUEUE_CHARS) {
      queue.splice(sending ? 1 : 0, 1);
      stats.dropped++;
    }
    persist();
    notify();
    drain();
  }

  function armCut() {
    if (timer || !cfg) return;
    timer = cfg.setTimer(function () { timer = null; cut(); }, FLUSH_MS);
  }

  function scheduleRetry() {
    if (retryTimer || !cfg) return;
    retryTimer = cfg.setTimer(function () { retryTimer = null; drain(); }, RETRY_MS);
  }

  function remove(item) {
    var i = queue.indexOf(item);
    if (i >= 0) queue.splice(i, 1);
  }

  // Sends the oldest chunk, then the next, one at a time.
  function drain() {
    if (!cfg || sending || !queue.length) return;
    var item = queue[0];
    sending = true;
    var settled = false;

    // One outcome per attempt: the answer, or the clock giving up on it. A
    // request that hangs (a WiFi that accepts the connection and then says
    // nothing) must not hold every chunk behind it - and if its answer comes
    // late, the chunk is sent again and the server takes it as the same one.
    var guard = cfg.setTimer(function () { if (!settled) failed(new Error('upload timed out')); }, UPLOAD_TIMEOUT_MS);
    function settle() {
      if (settled) return false;
      settled = true;
      cfg.clearTimer(guard);
      sending = false;
      return true;
    }
    function failed(e) {
      // The network, or no session yet: the chunk stays.
      if (!settle()) return;
      stats.lastError = (e && e.message) || 'upload failed';
      // "Not logged in" is the app, not the server: the server was not asked.
      if (!(e && e.notLoggedIn)) stats.server = 'down';
      scheduleRetry();
      notify();
    }
    function answered(res) {
      if (!settle()) return;
      stats.server = 'ok';          // it answered, whatever it answered
      if (res && res.status === 'success') {
        remove(item);
        stats.sent += item.frames;
        stats.lastError = null;
        persist();
        notify();
        drain();
        return;
      }
      var why = (res && res.error) || 'rejected';
      stats.lastError = why;
      // A session that has expired is a reason to wait for the next login,
      // not to throw the capture away. Any other answer is the server
      // refusing this very chunk, which no retry will change: drop it, or
      // it blocks every chunk behind it for good.
      if (why === 'Invalid or expired token') {
        scheduleRetry();
      } else {
        remove(item);
        stats.dropped++;
        persist();
        drain();
      }
      notify();
    }

    var p;
    try { p = cfg.upload(item.id, item.seq, item.body); }
    catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(answered, failed);
  }

  // -- the public side -----------------------------------------------------
  // opts: {
  //   upload(id, seq, body) -> Promise<{status, error}>   required
  //   probe() -> Promise    resolves if the server is there; run at init and
  //                         again while it is not, so the badge can say so
  //                         before the first frame
  //   meta() -> object      what a replay has to reproduce, read when a capture opens
  //   now() -> ms           default Date.now
  //   storage               { getItem, setItem }, default none
  //   setTimer, clearTimer  default setTimeout / clearTimeout
  //   onStatus(status)      told when something worth showing changed
  // }
  function init(opts) {
    cfg = {
      upload: opts.upload,
      probe: opts.probe,
      meta: opts.meta,
      now: opts.now,
      storage: opts.storage || null,
      onStatus: opts.onStatus,
      setTimer: opts.setTimer || function (fn, ms) { return setTimeout(fn, ms); },
      clearTimer: opts.clearTimer || function (id) { clearTimeout(id); }
    };
    current = null;
    queue = [];
    sending = false;
    timer = null;
    retryTimer = null;
    probeTimer = null;
    stats = { frames: 0, sent: 0, dropped: 0, lastError: null, server: 'checking' };
    restore();
    notify();
    check();
    drain();
  }

  // `which` is 'frames' or 'events': the list is looked up once the capture
  // is open, so the record that opens it is not lost.
  function push(which, record) {
    var t = now();
    if (!current) open(t);
    record[0] = t - current.t0;
    current[which].push(record);
    if (current.frames.length + current.events.length >= FLUSH_RECORDS) cut();
    else armCut();
  }

  // One frame, as the rower sent it. `kind` is absent for a frame the app
  // got, 'first' or 'dup' for one the bridge dropped.
  function frame(csv, kind) {
    if (!cfg) return;
    try {
      var rec = [0, csv == null ? null : csv];
      if (kind) rec.push(kind);
      push('frames', rec);
    } catch (e) { return; }
    stats.frames++;
    if (stats.frames % STATUS_EVERY === 0) notify();
  }

  // Something the app did. Never throws: a capture must not be what breaks
  // the session it is watching.
  function mark(name, data) {
    if (!cfg) return;
    try {
      var rec = [0, name];
      // A copy, taken now: the object may change before the chunk goes
      // out, and one that cannot be written would otherwise fail later,
      // in cut(), with every record behind it.
      if (data !== undefined) {
        try { rec.push(JSON.parse(JSON.stringify(data))); }
        catch (e) { rec.push('[unserializable]'); }
      }
      push('events', rec);
    } catch (e) { /* see above */ }
  }

  // Closes the capture: what follows opens a new one. Called when the
  // rower connects or leaves - a capture is one stay at the rower.
  function end() {
    if (!cfg) return;
    cut();
    current = null;
  }

  // Sends what is held now, and what is waiting. Called when the app goes
  // to the background and when a login makes the queue sendable.
  function flush() {
    if (!cfg) return;
    cut();
    if (retryTimer) { cfg.clearTimer(retryTimer); retryTimer = null; }
    if (stats.server === 'down') check();
    drain();
  }

  return { init: init, frame: frame, mark: mark, end: end, flush: flush, status: status };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Capture;
}
