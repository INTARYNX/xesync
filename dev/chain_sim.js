'use strict';
// =====================================================================
// dev/chain_sim.js - la chaine complete, simulee de bout en bout :
//
//   les trames de l erg  ->  l app (ftms_integration.js, le vrai code)
//   ->  ce qui est enregistre (buildPayload)  ->  le profil du fantome
//   (ghost.js)  ->  la scene (rowing_display.js, le vrai code)  ->  la
//   position du fantome a l ecran, image par image.
//
// Deux facons de construire le profil du meme run sont comparees :
//   - par la sauvegarde de l app (ce que le serveur renvoie ensuite),
//   - directement depuis les trames de l erg.
// Si les deux profils different, c est la sauvegarde qui est en cause.
//
//   node dev/chain_sim.js <capture du run A> <capture du run B>
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Ghost = require('../app/ghost.js');
const { makeDocument } = require('../tests/harness');

const ROOT = path.join(__dirname, '..');
const H_PX = 406;

// -- l app : la scene et le module FTMS dans le meme bac a sable ------
function makeApp() {
  let nowMs = 0;
  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(nowMs); else super(...a); }
    static now() { return nowMs; }
  }
  const document = makeDocument();
  const window = {
    location: { search: '', hash: '' },
    parent: { postMessage() {} },
    addEventListener() {},
    devicePixelRatio: 1,
    innerWidth: 904,
    innerHeight: 406
  };
  const sandbox = {
    window, document, URLSearchParams, crypto, console,
    Date: FakeDate,
    performance: { now: () => nowMs },
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame() {}, cancelAnimationFrame() {},
    Ghost: Ghost
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ['app/rowing_display.js', 'app/ftms_integration.js']) {
    const p = path.join(ROOT, f);
    vm.runInContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: p });
  }
  return {
    sandbox, window,
    setNow(ms) { nowMs = ms; },
    now() { return nowMs; },
    init: () => window.initFtmsTracking(),
    ingest: (csv) => window.ingestData(csv),
    payload: () => window.FtmsInternals.buildPayload(),
    scene: sandbox.RowingAnimation,
    internals: sandbox.RowingAnimation._internals
  };
}

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5],
           pace: b[9] * 255 + b[8], watts: b[11] * 255 + b[10], elapsed: b[19] * 255 + b[18] };
}

function loadCapture(file) {
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  const startAt = (cap.events.find((e) => e[1] === 'session_start') || [null])[0];
  const endEvt = cap.events.find((e) => e[1] === 'pause' || e[1] === 'leave' || e[1] === 'save');
  const endAt = endEvt ? endEvt[0] : Infinity;
  const frames = [];
  for (const f of cap.frames) {
    if (!f[1]) continue;
    const p = parse(f[1]);
    if (p) frames.push({ at: f[0], p, csv: f[1] });
  }
  const before = frames.filter((f) => f.at < startAt);
  const first = frames.filter((f) => f.at >= startAt && f.at <= endAt);
  return { cap, startAt, endAt, frames, before, first };
}

// Les trames telles que l erg les a envoyees, ramenees au debut de seance
// de l app : le temps est l horloge de l app, la distance celle du compteur
// moins la base prise au premier paquet actif.
function rawSeries(run) {
  const startFrame = run.first[0];
  const base = run.before.length ? run.before[run.before.length - 1].p.distance : startFrame.p.distance;
  const startedAt = startFrame.at;
  return run.first.map((f) => ({
    t: (f.at - startedAt) / 1000,
    d: f.p.distance - base,
    spm: f.p.spm, watts: f.p.watts
  }));
}

const fileA = process.argv[2];
const fileB = process.argv[3];
if (!fileA || !fileB) { console.error('usage : node dev/chain_sim.js <capture A> <capture B>'); process.exit(1); }
const runA = loadCapture(fileA);
const runB = loadCapture(fileB);

// -- 1. le run A dans l app, puis la sauvegarde ------------------------
const appA = makeApp();
appA.init();
const T0 = 1700000000000;
for (const f of runA.before.slice(-1).concat(runA.first)) {
  appA.setNow(T0 + f.at);
  appA.ingest(f.csv);
}
const payload = appA.payload();
const saved = payload.samples;
console.log('== run A (' + runA.cap.capture + ') dans l app');
console.log('   ' + saved.length + ' echantillons enregistres, distance finale ' +
            payload.summary.distance + ' m, duree ' + payload.summary.duration + ' s');

// Ce que le serveur renvoie : six champs (le septieme, les coups, est retire).
const serverSamples = saved.map((s) => [s[0], s[1], s[3], s[4], s[5], s[6]]);
const profileSaved = Ghost.buildProfile(serverSamples);

// Le meme run, droit depuis l erg.
const raw = rawSeries(runA);
const rawSamples = raw.map((r) => [r.t, r.d, r.spm, r.watts, null, null]);
const profileRaw = Ghost.buildProfile(rawSamples);

console.log('');
console.log('== les deux profils du meme run');
console.log('   par la sauvegarde : ' + profileSaved.points.length + ' points, ' + profileSaved.distance + ' m en ' + profileSaved.duration + ' s');
console.log('   par l erg         : ' + profileRaw.points.length + ' points, ' + profileRaw.distance + ' m en ' + profileRaw.duration + ' s');

let worst = 0, worstAt = 0;
for (let t = 0; t <= Math.min(profileSaved.duration, profileRaw.duration); t += 0.5) {
  const a = Ghost.distanceAt(profileSaved, t);
  const b = Ghost.distanceAt(profileRaw, t);
  if (Math.abs(a - b) > Math.abs(worst)) { worst = a - b; worstAt = t; }
}
console.log('   plus gros ecart entre les deux, a t=' + worstAt.toFixed(1) + ' s : ' + (worst >= 0 ? '+' : '') + worst.toFixed(1) + ' m');

// -- 2. le run B contre chacun des deux profils -----------------------
function race(profile, label) {
  const app = makeApp();
  app.init();
  app.scene.setGhostProfile(profile);
  const track = [];
  const feed = runB.before.slice(-1).concat(runB.first);
  for (let i = 0; i < feed.length; i++) {
    const f = feed[i];
    const nextAt = i + 1 < feed.length ? feed[i + 1].at : f.at + 1000;
    app.setNow(T0 + f.at);
    app.ingest(f.csv);
    for (let ms = f.at; ms < nextAt; ms += 1000 / 60) {
      app.setNow(T0 + ms);
      app.internals.updateGhost();
      track.push({ t: ms / 1000, px: app.internals.ghostOffset() * H_PX, on: app.internals.ghostOn() });
    }
  }
  const steps = [];
  for (let i = 1; i < track.length; i++) {
    const d = Math.abs(track[i].px - track[i - 1].px);
    if (d > 0) steps.push({ t: track[i].t, d });
  }
  steps.sort((a, b) => b.d - a.d);
  const px = track.map((x) => x.px);
  console.log('');
  console.log('== run B (' + runB.cap.capture + ') contre le profil ' + label);
  console.log('   ' + track.length + ' images, decalage de ' + Math.min(...px).toFixed(0) + ' a ' + Math.max(...px).toFixed(0) + ' px');
  console.log('   plus gros sauts entre deux images : ' + steps.slice(0, 6).map((s) => s.d.toFixed(0) + ' px a t=' + s.t.toFixed(1)).join(', '));
  console.log('   sauts de plus de 8 px : ' + steps.filter((s) => s.d > 8).length);
  return track;
}

race(profileSaved, 'de la sauvegarde');
race(profileRaw, 'de l erg');
