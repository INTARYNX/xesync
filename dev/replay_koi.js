// Replays a real capture through the game and shows what the koi does.
'use strict';
const fs = require('node:fs');
const RunScore = require('../app/run_score.js');

// A seeded Math.random, so a replay is the same every time.
let seed = (process.argv[3] || '12345') >>> 0 || 1;
Math.random = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
};

const FILE = process.argv[2] || 'captures/cap_20261211165339_437f.json';
const cap = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const marks = cap.events || [];
const t0 = marks.find(e => e[1] === 'session_start')[0];

function parse(csv) {
  const b = csv.split(',').map(s => parseInt(s, 10));
  return { spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5], watts: b[11] * 255 + b[10] };
}
const frames = cap.frames
  .filter(f => typeof f[1] === 'string' && f[1].indexOf(',') > 0)
  .map(f => ({ at: f[0], p: parse(f[1]) }))
  .filter(f => f.at >= t0);
const base = frames.length ? frames[0].p.distance : 0;

const state = RunScore.createRun({});
const I = RunScore._internals;
const rows = [];
const gapRows = [];
for (const f of frames) {
  const t = (f.at - t0) / 1000;
  const evt = RunScore.tick(state, {
    activeSeconds: t,
    distance: f.p.distance - base,
    strokes: f.p.strokes,
    spm: f.p.spm,
    watts: f.p.watts
  });
  if (state.fish.present && Math.abs(t % 5) < 0.6) {
    gapRows.push({ t: +t.toFixed(0), gap: +state.fish.gap.toFixed(1),
      koiSpeed: +state.fish.speed.toFixed(2),
      cruiseKoi: (I.rowerCruise(state, t) || 0).toFixed(2),
      cruiseNaive: (I.cruiseSpeed(state.track, t, I.CRUISE_WINDOW_S) || 0).toFixed(2),
      spm: +f.p.spm.toFixed(0) });
  }
}
for (const e of state.events) {
  if (e.type !== 'fish_appeared' && e.type !== 'fish_landed' && e.type !== 'fish_dived') continue;
  rows.push({ t: +e.t.toFixed(1), evt: e.type,
    koiSpeed: e.speed ? +e.speed.toFixed(3) : null,
    cruiseKoi: (I.rowerCruise(state, e.t) || 0).toFixed(3),
    cruiseNaive: (I.cruiseSpeed(state.track, e.t, I.CRUISE_WINDOW_S) || 0).toFixed(3),
    gap: +state.fish.gap.toFixed(1), mode: e.mode || state.fish.mode,
    push: +state.fish.push.toFixed(3), spm: '' });
}
console.table(rows);
console.table(gapRows);
console.log('koi landed:', state.fish.count, ' score:', state.score);
