'use strict';
// =====================================================================
// dev/sim/app.js - the whole application, booted in Node.
//
// Every module the phone runs is loaded here, in the order the built
// app loads them, into one window where window === globalThis, as in a
// browser. What is replaced is the world around it: the clock, the DOM,
// WebGL, the native plugins, the network (see world.js).
//
// Nothing in the app is stubbed. A scenario that reaches an id that is
// not in the page gets a null, an exception in a timer is recorded, and
// a promise that nobody catches is recorded too.
//
// What a scenario drives goes through the app's own functions and its
// own DOM, never around them: sim.login() types in the fields and calls
// doLogin(), sim.pickDevice() clicks the row the scan put on the screen,
// sim.pushFrame() hands the bytes to the bridge as the phone does.
// =====================================================================

const path = require('node:path');
const vm = require('node:vm');
const { makeWorld, ROOT } = require('./world');

async function boot(opts) {
  opts = opts || {};
  const worldOpts = Object.assign({}, opts, {
    shell: path.join(ROOT, 'app', 'app.html'),
    inject: path.join(ROOT, 'app', 'rowing_display.html'),
    dir: path.join(ROOT, 'app'),
    bridge: opts.bridge === 'appinventor' ? 'appinventor' : 'capacitor'
  });
  // The simulated world lives on https://localhost (world.js): its home page
  // is served from there too, as a dev server would.
  worldOpts.config = Object.assign({ apexHomeUrl: 'https://localhost/home.html' }, opts.config || {});
  const w = makeWorld(worldOpts);
  const ctx = w.ctx;
  const clock = w.clock;
  const document = w.document;
  const native = w.native;
  const gl = w.gl;

  const resolve = (target) => {
    if (!target) throw new Error('nothing to act on');
    if (typeof target !== 'string') return target;
    // A bare word is an id first, then a selector.
    const byId = document.getElementById(target.charAt(0) === '#' ? target.slice(1) : target);
    const el = byId || document.querySelector(target);
    if (!el) throw new Error('no element for ' + target);
    return el;
  };

  const sim = Object.assign({}, w, {
    isApp: true,
    track: [],
    framesPushed: [],
    sessionNo: 0,

    // -- what a scenario reads ----------------------------------------
    ui: () => ctx.ui,
    scene: () => ctx.RowingAnimation,
    internals: () => (ctx.RowingAnimation ? ctx.RowingAnimation._internals : null),
    session: () => ctx.FtmsInternals.getSession(),
    phase: () => ctx.FtmsInternals.getPhase(),
    text: (id) => { const el = document.getElementById(id); return el ? el.textContent : null; },
    html: (id) => { const el = document.getElementById(id); return el ? el.innerHTML : null; },
    visible: (id) => {
      const el = typeof id === 'string' ? document.getElementById(id) : id;
      if (!el) return false;
      if (el.style && el.style.display === 'none') return false;
      if (el.hidden) return false;
      return true;
    },
    has: (sel) => !!document.querySelector(sel),
    all: (sel) => document.querySelectorAll(sel),
    call: (name, ...args) => ctx[name](...args),
    evalIn: (code) => vm.runInContext(code, ctx),

    // -- what a rower does --------------------------------------------
    click: (target) => { resolve(target).click(); },
    type: (id, value) => {
      const el = resolve(id);
      el.value = String(value);
      el.dispatchEvent({ type: 'input' });
      el.dispatchEvent({ type: 'change' });
    },
    async login(username, password) {
      document.getElementById('username').value = username;
      document.getElementById('password').value = password;
      ctx.doLogin();
      await clock.advance(300);
    },
    async scan() {
      ctx.startScan();
      await clock.advance(100);
    },
    async pushDevice(id, name) {
      native.pushDevice(id, name);
      await clock.advance(50);
    },
    async pickDevice(index) {
      const items = document.querySelectorAll('#device-list .device-item');
      if (!items[index]) throw new Error('no device at index ' + index + ' (the list has ' + items.length + ')');
      items[index].click();
      await clock.advance(300);
    },
    // One frame, as the phone delivers it.
    pushFrame(frame) {
      sim.framesPushed.push(frame);
      if (opts.bridge === 'appinventor') {
        ctx.handleAppResponse(JSON.stringify({ action: 'ftmsData', data: frame.csv }));
      } else {
        native.pushFrame(frame.bytes);
      }
    },
    // One frame the app really got: straight to the app's own door, the way
    // a replay hands it over (dev/replay_capture.js). The bridge does not get
    // a say here: a capture already holds what the bridge dropped - the rule
    // that drops the first push after a subscribe was applied, and recorded,
    // before the recording.
    pushSeenFrame(frame) {
      sim.framesPushed.push(frame);
      ctx.onFtmsData(frame.csv);
    },
    pushBytes(bytes, offset) { native.pushFrame(bytes, offset); },
    dropConnection() { native.dropConnection(); },
    // The session: frames at their own instants, sixty pictures a second
    // in between, so the scene really draws. `o.seen` says the frames are the
    // ones the app really got (a capture's own frames): they are handed over
    // as they were received, not through the bridge.
    async row(frames, o) {
      o = o || {};
      const start = clock.now();
      const step = o.step || 1000 / 60;
      const last = frames.length ? frames[frames.length - 1].at : 0;
      const end = start + (o.seconds !== undefined ? o.seconds * 1000 : last);
      let i = 0;
      const sample = () => {
        const it = sim.internals();
        if (!it || o.track === false) return;
        // A new session starts the clock again: the pictures of two
        // sessions are not one series.
        const last = sim.track[sim.track.length - 1];
        if (last && it.sessionElapsed() < last.elapsed - 0.001) sim.sessionNo++;
        sim.track.push({
          session: sim.sessionNo,
          at: clock.now(),
          on: it.ghostOn(), offset: it.ghostOffset(), phase: it.ghostPhase(),
          elapsed: it.sessionElapsed(), distance: it.currentDistance(),
          fishOn: it.fishOn ? it.fishOn() : 0,
          chain: it.chainLevel ? it.chainLevel() : 0,
          draws: gl.draws
        });
      };
      while (clock.now() < end) {
        const target = Math.min(end, clock.now() + step);
        await clock.advanceTo(target);
        while (i < frames.length && start + frames[i].at <= clock.now()) {
          if (o.seen) sim.pushSeenFrame(frames[i]); else sim.pushFrame(frames[i]);
          i++;
        }
        sample();
      }
    },
    async advance(ms) { await clock.advance(ms); },
    async save() { ctx.saveWorkout(); await clock.advance(500); },
    async exit() { ctx.exitSession(); await clock.advance(500); },

    snapshot() {
      const it = sim.internals();
      return {
        screen: ctx.ui.screen,
        overlay: ctx.ui.overlay,
        connected: ctx.ui.connected,
        offline: ctx.ui.offline,
        token: ctx.ui.token,
        username: ctx.ui.username,
        ghostOn: it ? it.ghostOn() : null,
        ghostOffset: it ? it.ghostOffset() : null,
        elapsed: it ? it.sessionElapsed() : null,
        distance: it ? it.currentDistance() : null,
        errors: w.errors.length,
        draws: gl.draws
      };
    }
  });

  // The bridge starts Bluetooth and asks for the stored token as soon as
  // it loads; the page finishes booting 1.5 s later.
  await clock.advance(opts.bootMs === undefined ? 2000 : opts.bootMs);
  return sim;
}

module.exports = { boot, ROOT };
