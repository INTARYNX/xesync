// The real packets of the 11 December session, through the real app: does
// the payload now carry a pace on every sample?
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeClock, makeDocument } = require('../tests/harness');

const ROOT = path.join(__dirname, '..');

function loadApp() {
  const clock = makeClock(1700000000000);
  const document = makeDocument();
  document.getElementById('home-frame').contentWindow = { postMessage() {} };
  const intervals = [];
  const timers = new Map();
  let nextTimer = 0;
  const localStorageData = new Map();
  const localStorage = {
    getItem: (k) => (localStorageData.has(k) ? localStorageData.get(k) : null),
    setItem: (k, v) => localStorageData.set(k, String(v)),
    removeItem: (k) => localStorageData.delete(k)
  };
  const window = { location: { search: '', hash: '' }, addEventListener() {} };
  const sandbox = {
    window, document, localStorage, URLSearchParams, crypto, console,
    Date: clock.Date, navigator: { onLine: true },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    Bridge: { send: () => Promise.resolve(), setHandlers: () => {} },
    Api: { validateToken: async () => ({ status: 'error' }), saveWorkout: async () => ({ status: 'error' }) },
    Debug: { isOn: () => false, stopSim() {} },
    XESYNC_CONFIG: { apiBaseUrl: 'http://unused.invalid', apexHomeUrl: 'https://example.test/', appVersion: 'test', logRawData: false }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ['app/state.js', 'app/view.js', 'app/coaching_text.js', 'app/coaching.js', 'app/splits.js', 'app/coaching_view.js', 'app/ftms_integration.js', 'app/run_score.js', 'app/run_view.js', 'app/controller.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  }
  return { window, document, clock, sandbox };
}

const cap = JSON.parse(fs.readFileSync(path.join(ROOT, 'captures/cap_20261211165339_437f.json'), 'utf8'));
const t0 = cap.events.find(e => e[1] === 'session_start')[0];
const frames = cap.frames.filter(f => typeof f[1] === 'string' && f[1].indexOf(',') > 0 && f[0] >= t0);

const app = loadApp();
const w = app.window;
let captured = null;
const original = w.onBeforeSave;
w.onBeforeSave = function (payload) { original(payload); captured = payload; };
w.initFtmsTracking();

let last = t0;
for (const f of frames) {
  app.clock.advance(Math.max(0, f[0] - last));
  last = f[0];
  w.ingestData(f[1]);
}
w.saveWorkout();

setImmediate(() => {
  if (!captured) { console.log('no payload'); process.exit(1); }
  const rows = captured.samples;
  const nulls = rows.filter(r => r[6] === null || r[6] === undefined);
  const zero = rows.filter(r => r[6] === 0);
  console.log('samples:', rows.length);
  console.log('first row:', JSON.stringify(rows[0]), '-> pace', rows[0][6]);
  console.log('second row:', JSON.stringify(rows[1]), '-> pace', rows[1][6]);
  console.log('rows with no pace:', nulls.length, ' rows with a pace of zero:', zero.length);
  console.log('last row pace:', rows[rows.length - 1][6]);
  console.log('summary avgPace:', captured.summary.avgPace);
  const paces = rows.map(r => r[6]).filter(v => v != null);
  console.log('pace min/max:', Math.min.apply(null, paces), Math.max.apply(null, paces));
});
