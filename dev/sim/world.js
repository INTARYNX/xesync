'use strict';
// =====================================================================
// dev/sim/world.js - the world around a page.
//
// A page - the app, the dashboard in its iframe, a page of the site - is
// loaded here the way a browser loads it: its own HTML parsed into a DOM,
// its own scripts run in document order (external files and inline blocks
// alike), then DOMContentLoaded and load. What is replaced is everything
// around it: the clock, WebGL and the 2D canvas, the native plugins, the
// network, and the browser APIs a page may reach for.
//
// Nothing in the page is stubbed. An id that is not in the page is a null,
// an exception in a timer is recorded and told to the page (as a window
// 'error' event, which the capture build listens to), and a promise nobody
// catches is recorded too.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeClock } = require('./clock');
const { makeDocument, listScripts } = require('./dom');
const { makeGL, make2D } = require('./gl');
const { makeNative } = require('./native');
const { makeServer } = require('./server');

const ROOT = path.join(__dirname, '..', '..');
const JS_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module']);

// A repeatable Math.random. The koi's margin is drawn at random, so a
// scenario that does not fix the draw cannot be replayed; the same goes
// for the ids capture.js makes.
function makeRng(seed) {
  let s = (Number(seed) >>> 0) || 1;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStorage() {
  const data = new Map();
  return {
    getItem(k) { return data.has(String(k)) ? data.get(String(k)) : null; },
    setItem(k, v) { data.set(String(k), String(v)); },
    removeItem(k) { data.delete(String(k)); },
    clear() { data.clear(); },
    key(i) { const keys = [...data.keys()]; return keys[i] === undefined ? null : keys[i]; },
    get length() { return data.size; },
    _data: data
  };
}

function safeJson(a) {
  // An error from the page is not an object of the host realm: what it
  // says is in its stack, which JSON would turn into {}.
  if (a && typeof a === 'object' && (typeof a.message === 'string' || typeof a.stack === 'string')) {
    return String(a.stack || a.message);
  }
  try {
    const s = JSON.stringify(a);
    return s === undefined ? String(a) : s;
  } catch (e) { return String(a); }
}

// A short name for a text: an inline block is identified by what it holds.
function tagOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

// One process-level hook for the promises nobody catches, shared by every
// world alive in the process (a runner boots hundreds of them).
const live = new Set();
let hooked = false;
function hookRejections() {
  if (hooked) return;
  hooked = true;
  process.on('unhandledRejection', (reason) => { for (const w of [...live]) w._rejection(reason); });
}

class FakeImage {
  constructor(w, h) {
    this.width = w || 0; this.height = h || 0; this.complete = false;
    this.onload = null; this.onerror = null; this._src = '';
  }
  get src() { return this._src; }
  set src(v) { this._src = String(v); }
  addEventListener() {}
  removeEventListener() {}
}

class FakeObserver {
  constructor(cb) { this.cb = cb; }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

function computedStyle() {
  return new Proxy({ getPropertyValue: (name) => (name === 'display' ? 'block' : '') }, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'display') return 'block';
      if (p === 'visibility') return 'visible';
      if (p === 'opacity') return '1';
      if (p === 'length') return 0;
      return '';
    },
    set() { return true; }
  });
}

function makeWorld(opts) {
  opts = opts || {};
  const errors = [];
  const navigations = [];
  let ctx = null;
  let clock = null;

  function record(e, where) {
    const entry = {
      at: clock ? clock.now() : 0,
      message: String((e && e.message) || e),
      stack: String((e && e.stack) || ''),
      // A timer is an object with an instant; a label is a string (and a
      // string has an .at method, which is not what is meant here).
      where: where && typeof where === 'object' && where.at !== undefined ? 'timer' : String(where || 'script')
    };
    errors.push(entry);
    // A browser tells the page about it: the capture build listens for both.
    if (ctx && !entry.told) {
      entry.told = true;
      try {
        if (where === 'promise') ctx.dispatchEvent({ type: 'unhandledrejection', reason: e });
        else ctx.dispatchEvent({ type: 'error', message: entry.message, filename: entry.where, lineno: 0, colno: 0, error: e });
      } catch (err) { /* the page's own listener threw: nothing more to do */ }
    }
  }

  clock = makeClock(opts.startMs === undefined ? 1700000000000 : opts.startMs, { onError: (e, t) => record(e, t) });

  // The observers a page builds are kept, so a scenario can tell one
  // what it saw (an element entering the screen, a mutation).
  const observers = [];
  class FakeObserver {
    constructor(cb, options) { this.cb = cb; this.options = options; this.targets = []; observers.push(this); }
    observe(el) { this.targets.push(el); }
    unobserve(el) { this.targets = this.targets.filter((t) => t !== el); }
    disconnect() { this.targets = []; }
    takeRecords() { return []; }
  }

  const gl = makeGL(null);
  const contexts2d = new Map();
  const document = makeDocument({
    shell: opts.shell,
    inject: opts.inject,
    full: opts.full,
    width: opts.width || 904,
    height: opts.height || 406,
    getContext: (kind, el) => {
      if (kind === 'webgl' || kind === 'experimental-webgl') { gl.canvas = el; return gl; }
      if (kind === '2d') {
        if (!contexts2d.has(el)) contexts2d.set(el, make2D(el));
        return contexts2d.get(el);
      }
      return null;
    },
    evalInline: (code) => vm.runInContext('(function (event) { ' + code + ' })', ctx),
    // A script the page adds itself: it is fetched, run, and the element
    // hears load (or error) as in a browser.
    onScript: (el) => {
      const src = el.getAttribute('src') || el.src;
      clock.setTimeout(() => {
        if (!el.parentNode) return;   // taken out again before it loaded
        if (/^https?:\/\//i.test(src)) {
          // Not fetched, as at boot: the element hears that it failed.
          try {
            if (typeof el.onerror === 'function') el.onerror({ type: 'error', target: el });
            el.dispatchEvent({ type: 'error' });
          } catch (e) { record(e, 'script error'); }
          return;
        }
        let file = path.resolve(opts.dir || ROOT, src);
        if (!fs.existsSync(file)) {
          const alt = path.join(ROOT, src);
          if (fs.existsSync(alt)) file = alt;
          else {
            try {
              if (typeof el.onerror === 'function') el.onerror({ type: 'error', target: el });
              el.dispatchEvent({ type: 'error' });
            } catch (e) { record(e, 'script error'); }
            return;
          }
        }
        let source = '';
        try { source = fs.readFileSync(file, 'utf8'); }
        catch (e) { record(new Error('script not found: ' + src), 'script'); return; }
        source = source.replace(/^import .*;\r?\n/gm, '');
        try { vm.runInContext(source, ctx, { filename: file }); }
        catch (e) { record(e, 'script ' + path.basename(file)); }
        try { world.loaded.push(src); } catch (e) { /* the list is not there yet */ }
        try {
          if (typeof el.onload === 'function') el.onload({ type: 'load', target: el });
          el.dispatchEvent({ type: 'load' });
        } catch (e) { record(e, 'script load'); }
      }, 0);
    },
    // A frame whose src is set loads its page, then fires load - as a
    // browser does. The simulation does not fetch the frame's page by
    // itself: a scenario puts a page in it (see page.js) or reads the
    // messages the app sent it.
    onFrameSrc: (el, src) => {
      if (!src || src === 'about:blank') return;
      clock.setTimeout(() => {
        try {
          if (typeof el.onload === 'function') el.onload({ type: 'load', target: el });
          el.dispatchEvent({ type: 'load' });
        } catch (e) { record(e, 'frame load'); }
      }, 0);
    }
  });

  const native = makeNative(opts.native);
  const server = opts.server || makeServer({ clock: clock, latencyMs: opts.latencyMs });
  const localStorage = makeStorage();
  const sessionStorage = makeStorage();
  const rng = makeRng(opts.seed === undefined ? 1 : opts.seed);

  const consoleRec = { log: [], warn: [], error: [], info: [] };
  const say = (bucket) => (...args) => {
    const line = args.map((a) => (typeof a === 'string' ? a : safeJson(a))).join(' ');
    consoleRec[bucket].push(line);
    if (opts.verbose) process.stdout.write('[' + bucket + '] ' + line + '\n');
  };
  const recordingConsole = {
    log: say('log'), warn: say('warn'), error: say('error'), info: say('info'),
    debug: say('log'), trace: say('log'),
    group: () => {}, groupEnd: () => {}, table: () => {}, time: () => {}, timeEnd: () => {},
    assert: () => {}, count: () => {}, dir: () => {}
  };

  const W = opts.width || 904;
  const H = opts.height || 406;
  const pageName = opts.shell ? path.basename(opts.shell) : 'page.html';
  const loc = {
    protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '', origin: 'https://localhost',
    pathname: '/' + pageName, search: opts.search || '',
    assign(v) { loc.href = v; },
    replace(v) { loc.href = v; },
    reload() { navigations.push({ at: clock.now(), to: 'reload' }); }
  };
  let hash = opts.hash || '';
  Object.defineProperty(loc, 'hash', {
    get() { return hash; },
    set(v) {
      const next = String(v);
      if (next === hash) return;
      hash = next;
      if (ctx) clock.setTimeout(() => ctx.dispatchEvent({ type: 'hashchange', newURL: loc.href, oldURL: '' }), 0);
    }
  });
  Object.defineProperty(loc, 'href', {
    get() { return loc.origin + loc.pathname + loc.search + hash; },
    set(v) { navigations.push({ at: clock.now(), to: String(v) }); }
  });

  const winListeners = new Map();
  // The window as the page itself sees it: inside the vm, window is the
  // context's own global object, not the host object the world holds.
  let selfWindow = null;
  const world = { _rejection: (reason) => record(reason, 'promise'), fallbacks: [], external: [] };

  ctx = {
    console: recordingConsole,
    document: document,
    navigator: {
      onLine: opts.online !== false, userAgent: 'xesync-sim', language: 'en', languages: ['en'],
      platform: 'Android', maxTouchPoints: 5, vibrate() {}, sendBeacon() { return true; }
    },
    location: loc,
    history: { length: 1, state: null, pushState() {}, replaceState() {}, back() {}, forward() {}, go() {} },
    screen: { width: W, height: H, availWidth: W, availHeight: H, orientation: { type: W > H ? 'landscape-primary' : 'portrait-primary', angle: 0 } },
    performance: clock.performance,
    Date: clock.Date,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame, cancelAnimationFrame: clock.cancelAnimationFrame,
    requestIdleCallback: (fn) => clock.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 1),
    cancelIdleCallback: (id) => clock.clearTimeout(id),
    localStorage: localStorage,
    sessionStorage: sessionStorage,
    fetch: server.fetch,
    AbortController: AbortController,
    AbortSignal: AbortSignal,
    URL: URL,
    URLSearchParams: URLSearchParams,
    Blob: Blob,
    TextEncoder: TextEncoder,
    TextDecoder: TextDecoder,
    structuredClone: structuredClone,
    queueMicrotask: queueMicrotask,
    Event: Event,
    EventTarget: EventTarget,
    CustomEvent: typeof CustomEvent !== 'undefined' ? CustomEvent : Event,
    // A page checks for it before it builds a <dialog> viewer.
    HTMLDialogElement: function HTMLDialogElement() {},
    crypto: crypto,
    // The phone's native plugins, as doubles the simulation drives.
    BleClient: native.BleClient,
    Preferences: native.Preferences,
    KeepAwake: native.KeepAwake,
    StatusBar: native.StatusBar,
    Style: native.Style,
    App: native.App,
    AppInventor: opts.appInventor || null,
    devicePixelRatio: opts.devicePixelRatio || 1,
    innerWidth: W, innerHeight: H, outerWidth: W, outerHeight: H,
    scrollX: 0, scrollY: 0,
    matchMedia: (q) => ({
      matches: opts.reducedMotion ? /prefers-reduced-motion/.test(String(q)) : false,
      media: String(q), onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent() { return false; }
    }),
    getComputedStyle: computedStyle,
    MutationObserver: FakeObserver,
    ResizeObserver: FakeObserver,
    IntersectionObserver: FakeObserver,
    Image: FakeImage,
    Audio: FakeImage,
    alert: () => {},
    confirm: () => opts.confirm !== false,
    prompt: () => null,
    open: () => null,
    close: () => {},
    focus: () => {},
    blur: () => {},
    print: () => {},
    scrollTo: () => {},
    scrollBy: () => {},
    getSelection: () => ({ toString: () => '', removeAllRanges() {}, addRange() {} }),
    isSecureContext: true,
    origin: 'https://localhost',
    name: '',
    addEventListener: (type, fn, options) => {
      const capture = typeof options === 'object' && options ? !!options.capture : !!options;
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push({ fn: fn, capture: capture });
    },
    removeEventListener: (type, fn) => {
      const list = winListeners.get(type);
      if (list) winListeners.set(type, list.filter((l) => l.fn !== fn));
    },
    dispatchEvent: (ev) => {
      for (const l of (winListeners.get(ev.type) || []).slice()) l.fn.call(ctx, ev);
      return true;
    },
    postMessage: (data, origin) => {
      const target = opts.parent || ctx;
      // A message event carries the sender's own origin and window, not the
      // targetOrigin the caller asked for. A framed page is the window the
      // app's frame refers to.
      const source = ctx._windowProxy || selfWindow || ctx;
      clock.setTimeout(() => target.dispatchEvent({ type: 'message', data: data, origin: ctx.origin, source: source }), 0);
    }
  };
  // A repeatable Math for the page: the same object, with a seeded random.
  const seededMath = Object.create(Math);
  seededMath.random = rng;
  ctx.Math = seededMath;

  ctx.window = ctx;
  ctx.self = ctx;
  if (opts.parent) {
    const targetParent = opts.parent;
    // window.parent as the framed page sees it: it can post to its parent,
    // and the event the parent receives says this page is the sender.
    const parentProxy = {
      origin: targetParent.origin,
      postMessage: (data, origin) => {
        const source = ctx._windowProxy || selfWindow || ctx;
        clock.setTimeout(() => targetParent.dispatchEvent({
          type: 'message', data: data, origin: ctx.origin, source: source
        }), 0);
      }
    };
    ctx.parent = parentProxy;
    ctx.top = targetParent.top || targetParent;
  } else {
    ctx.parent = ctx;
    ctx.top = ctx;
  }
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  selfWindow = vm.runInContext('window', ctx);

  document.defaultView = ctx;
  document.location = loc;
  document.URL = loc.href;

  world.ctx = ctx;
  world.clock = clock;
  world.document = document;
  world.native = native;
  world.server = server;
  world.gl = gl;
  world.contexts2d = contexts2d;
  world.errors = errors;
  world.console = consoleRec;
  world.localStorage = localStorage;
  world.sessionStorage = sessionStorage;
  world.navigations = navigations;
  world.rng = rng;

  // What the phone already knew when the page opened: a stored token,
  // an account on the server, a queue of workouts to re-upload...
  if (typeof opts.setup === 'function') {
    try { opts.setup(world); } catch (e) { record(e, 'setup'); }
  }

  // document.fonts and FontFace, when a scenario wants the page to see them:
  // 'ok' (the font loads and the page can check it), 'unchecked' (the page
  // never hears about it) or 'failed' (it does not load). The page reads
  // it while its scripts run, so it has to be there before them.
  if (opts.fonts) {
    ctx.FontFace = class {
      load() {
        if (opts.fonts === 'failed') return Promise.reject(new Error('font not found'));
        return opts.fonts === 'unchecked' ? new Promise(() => {}) : Promise.resolve(this);
      }
    };
    document.fonts = {
      add() {},
      ready: Promise.resolve(),
      load: () => (opts.fonts === 'failed' ? Promise.reject(new Error('font not found')) : Promise.resolve([])),
      check: () => opts.fonts !== 'unchecked'
    };
  }

  // A scenario that wants the page to see a browser without observers.
  if (opts.noObservers) {
    try {
      vm.runInContext('delete globalThis.IntersectionObserver; delete globalThis.MutationObserver; delete globalThis.ResizeObserver;', ctx);
    } catch (e) { record(e, 'setup'); }
  }

  // The page's own scripts, in document order.
  const loaded = [];
  for (const s of listScripts(document)) {
    const type = s.type === null ? '' : String(s.type).trim().toLowerCase();
    if (!JS_TYPES.has(type)) continue;      // a shader source, a template...
    let source = s.text;
    // An inline block is named after the file it comes from - the blocks
    // of the scene come from rowing_display.html even in the built app -
    // and after its text, so one block is one entry whatever the boot.
    const from = (s.el && s.el.__from) || opts.shell || 'page';
    let filename = from + '#inline-' + tagOf(source);
    if (s.src) {
      // What follows a ? names a version, not another file: logo.js?v=2.
      s.src = s.src.replace(/[?#].*$/, '');
      // A script that lives on another site is not fetched: the simulation
      // has no network for it. It is remembered, so a scenario can see what
      // the page asked for.
      if (/^https?:\/\//i.test(s.src)) { world.external.push(s.src); continue; }
      let file = path.resolve(opts.dir || ROOT, s.src);
      // The phone runs the Capacitor bridge, not the AppInventor one the
      // page names; opts.bridge === 'appinventor' keeps the page's own.
      if (path.basename(s.src) === 'bridge.js' && opts.bridge !== 'appinventor') {
        file = path.join(ROOT, 'capacitor', 'bridge.src.js');
      }
      try { source = fs.readFileSync(file, 'utf8'); }
      catch (e) {
        // deploy.ps1 copies site/ and the root assets (config.js among
        // them) into one flat directory: a page of the site finds its
        // config.js at the root, not next to itself.
        const alt = path.join(ROOT, 'app', s.src);
        if (!opts.noRootFallback && opts.dir && path.resolve(opts.dir) !== path.resolve(ROOT) && fs.existsSync(alt)) {
          try { source = fs.readFileSync(alt, 'utf8'); file = alt; world.fallbacks.push(s.src); }
          catch (e2) { record(new Error('script not found: ' + s.src), 'script'); continue; }
        } else {
          record(new Error('script not found: ' + s.src), 'script');
          continue;
        }
      }
      // The Capacitor bridge is an ES module in the repository and a bundle
      // in the APK; its imports are stripped here, as esbuild does.
      source = source.replace(/^import .*;\r?\n/gm, '');
      if (path.basename(file) === 'config.js' && opts.config) {
        source += '\nObject.assign(XESYNC_CONFIG, ' + JSON.stringify(opts.config) + ');\n';
      }
      filename = file;
    }
    try { vm.runInContext(source, ctx, { filename: filename }); }
    catch (e) { record(e, 'script ' + path.basename(filename)); }
    loaded.push(s.src || path.basename(filename));
  }

  // The page is parsed and its scripts have run: what a browser fires next.
  try { document.dispatchEvent({ type: 'DOMContentLoaded' }); }
  catch (e) { record(e, 'DOMContentLoaded'); }
  try { ctx.dispatchEvent({ type: 'load' }); }
  catch (e) { record(e, 'load'); }

  hookRejections();
  live.add(world);

  world.ctx = ctx;
  world.clock = clock;
  world.document = document;
  world.native = native;
  world.server = server;
  world.gl = gl;
  world.contexts2d = contexts2d;
  world.errors = errors;
  world.console = consoleRec;
  world.localStorage = localStorage;
  world.sessionStorage = sessionStorage;
  world.navigations = navigations;
  world.observers = observers;
  world.loaded = loaded;
  world.rng = rng;
  // A promise of the page that nobody catches: a real rejected promise of
  // the page's own realm, and the page is told the way a browser tells it.
  // The host is given a handler at once, so the process is not left with a
  // rejection of its own - a test runner would take it for a failure of
  // the scenario that asked for it.
  world.unhandledRejection = (reason) => {
    try {
      const make = vm.runInContext('(function (r) { return Promise.reject(r); })', ctx);
      const p = make(reason);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) { /* the page has no Promise: only the telling is left */ }
    record(reason, 'promise');
  };
  world.close = () => { live.delete(world); };
  return world;
}

module.exports = { makeWorld, makeRng, makeStorage, ROOT };
