'use strict';
// =====================================================================
// dev/ghost_debug.js - d ou vient le saut du fantome, mesure.
//
// La chaine complete (erg -> app -> sauvegarde -> profil -> scene), puis,
// a chaque image, trois facons de placer le fantome :
//   - ce que la scene fait (son extrapolation entre deux trames),
//   - sans extrapolation : la distance de la derniere trame,
//   - avec la vraie distance, interpolee entre les deux trames.
// La taille des sauts de chacune dit qui est en cause.
//
//   node dev/ghost_debug.js <capture du run A> <capture du run B>
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Ghost = require('../app/ghost.js');
const { makeDocument } = require('../tests/harness');

const ROOT = path.join(__dirname, '..');
const H_PX = 406;
const SCALE = 0.1;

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
    devicePixelRatio: 1, innerWidth: 904, innerHeight: 406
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
    window,
    setNow(ms) { nowMs = ms; },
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
  return { spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5] };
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
  return {
    cap,
    before: frames.filter((f) => f.at < startAt),
    first: frames.filter((f) => f.at >= startAt && f.at <= endAt)
  };
}

const fileA = process.argv[2];
const fileB = process.argv[3];
if (!fileA || !fileB) { console.error('usage : node dev/ghost_debug.js <capture A> <capture B>'); process.exit(1); }
const runA = loadCapture(fileA);
const runB = loadCapture(fileB);
const T0 = 1700000000000;

// -- le profil, par la chaine reelle -----------------------------------
const appA = makeApp();
appA.init();
for (const f of runA.before.slice(-1).concat(runA.first)) { appA.setNow(T0 + f.at); appA.ingest(f.csv); }
const saved = appA.payload().samples;
const profile = Ghost.buildProfile(saved.map((s) => [s[0], s[1], s[3], s[4], s[5], s[6]]));
console.log('profil : ' + profile.points.length + ' points, ' + profile.distance + ' m en ' + profile.duration + ' s');

// -- le run B, image par image -----------------------------------------
const app = makeApp();
app.init();
app.scene.setGhostProfile(profile);
const feed = runB.before.slice(-1).concat(runB.first);
const packets = [];           // ce que l app sait a chaque trame
const images = [];
for (let i = 0; i < feed.length; i++) {
  const f = feed[i];
  const nextAt = i + 1 < feed.length ? feed[i + 1].at : f.at + 1000;
  app.setNow(T0 + f.at);
  app.ingest(f.csv);
  const p = { at: f.at, t: app.internals.sessionElapsed(), d: app.internals.currentDistance() };
  packets.push(p);
  for (let ms = f.at; ms < nextAt; ms += 1000 / 60) {
    app.setNow(T0 + ms);
    app.internals.updateGhost();
    images.push({
      at: ms,
      off: app.internals.ghostOffset(),
      on: app.internals.ghostOn(),
      elapsed: app.internals.sessionElapsed(),
      d: app.internals.currentDistance(),
      packetIndex: packets.length - 1
    });
  }
}

// La distance ideale a chaque image : la derniere trame, ou l interpolation
// entre la derniere trame et la suivante.
for (const im of images) {
  const cur = packets[im.packetIndex];
  const nxt = packets[im.packetIndex + 1];
  const elapsed = im.elapsed + (im.at - cur.at) / 1000;
  im.ghost = Ghost.distanceAt(profile, elapsed);
  im.stepGap = im.ghost - cur.d;
  im.linGap = nxt && nxt.at > cur.at ? im.ghost - (cur.d + (nxt.d - cur.d) * ((im.at - cur.at) / (nxt.at - cur.at))) : im.stepGap;
  im.sceneGap = Math.abs(im.off) < 0.749 ? im.off / SCALE : null;
  im.scenePx = im.off * H_PX;
  im.stepPx = Math.max(-0.75, Math.min(0.75, im.stepGap * SCALE)) * H_PX;
  im.linPx = Math.max(-0.75, Math.min(0.75, im.linGap * SCALE)) * H_PX;
}

function jumps(key) {
  const out = [];
  for (let i = 1; i < images.length; i++) {
    const d = Math.abs(images[i][key] - images[i - 1][key]);
    if (d > 0) out.push({ i, at: images[i].at, d, from: images[i - 1][key], to: images[i][key] });
  }
  out.sort((a, b) => b.d - a.d);
  return out;
}

const js = jumps('scenePx'), jst = jumps('stepPx'), jl = jumps('linPx');
console.log('');
console.log('== les sauts entre deux images, en pixels');
console.log('   la scene (extrapolation)      : max ' + js[0].d.toFixed(0) + ' px, ' + js.filter((j) => j.d > 8).length + ' sauts de plus de 8 px');
console.log('   sans extrapolation (derniere) : max ' + jst[0].d.toFixed(0) + ' px, ' + jst.filter((j) => j.d > 8).length + ' sauts de plus de 8 px');
console.log('   distance interpolee (ideale)  : max ' + jl[0].d.toFixed(0) + ' px, ' + jl.filter((j) => j.d > 8).length + ' sauts de plus de 8 px');

console.log('');
console.log('== le plus gros saut de la scene, image par image');
const k = js[0].i;
for (let i = Math.max(0, k - 3); i <= Math.min(images.length - 1, k + 3); i++) {
  const im = images[i];
  const p = packets[im.packetIndex];
  console.log('   t=' + ((im.at - feed[0].at) / 1000).toFixed(3) + ' s  scene ' + im.scenePx.toFixed(0).padStart(5) + ' px' +
              '  ecart scene ' + (im.sceneGap === null ? '   ?' : im.sceneGap.toFixed(2).padStart(6)) + ' m' +
              '  ecart derniere trame ' + im.stepGap.toFixed(2).padStart(6) + ' m' +
              '  ecart interpole ' + im.linGap.toFixed(2).padStart(6) + ' m' +
              '  | trame t=' + p.t.toFixed(1) + ' d=' + p.d + ' m');
}

// Combien de metres la scene s est trompee a l arrivee de chaque trame.
const errs = [];
for (let i = 1; i < images.length; i++) {
  if (images[i].packetIndex !== images[i - 1].packetIndex) {
    const before = images[i - 1];
    const now = images[i];
    const carried = before.ghost - (before.sceneGap === null ? before.stepGap : before.sceneGap);
    errs.push({ at: now.at, err: now.d - carried, px: Math.abs(now.scenePx - before.scenePx) });
  }
}
errs.sort((a, b) => Math.abs(b.err) - Math.abs(a.err));
console.log('');
console.log('== a l arrivee de chaque trame, la distance que la scene avait extrapolee contre la vraie');
for (const e of errs.slice(0, 8)) {
  console.log('   t=' + ((e.at - feed[0].at) / 1000).toFixed(1) + ' s  erreur ' + (e.err >= 0 ? '+' : '') + e.err.toFixed(1) + ' m  -> saut ' + e.px.toFixed(0) + ' px');
}
// La place dessinee contre la place ideale, et le figement.
const track = images.map((im) => Math.abs(im.scenePx - im.linPx)).sort((a, b) => a - b);
console.log('');
console.log('== la place dessinee contre la place ideale (la vraie distance, interpolee)');
console.log('   ecart median ' + track[Math.floor(track.length / 2)].toFixed(0) + ' px, max ' + track[track.length - 1].toFixed(0) + ' px, sur ' + images.length + ' images');
console.log('   images a plus de 40 px de la place ideale : ' + images.filter((im) => Math.abs(im.scenePx - im.linPx) > 40).length);

let frozen = 0, longest = 0, run = 0, travelled = 0;
for (let i = 1; i < images.length; i++) {
  const a = images[i - 1], b = images[i];
  if (!a.on || !b.on) { run = 0; continue; }
  const ideal = Math.abs(b.linPx - a.linPx), shown = Math.abs(b.scenePx - a.scenePx);
  travelled += shown;
  if (ideal > 2 && shown < 0.5) { frozen++; run++; if (run > longest) longest = run; } else run = 0;
}
console.log('   images figees (la place ideale bouge, le fantome non) : ' + frozen + ', la plus longue suite : ' + (longest / 60).toFixed(2) + ' s');
console.log('   le fantome a parcouru ' + travelled.toFixed(0) + ' px en tout, entre ' + Math.min(...images.map((im) => im.scenePx)).toFixed(0) + ' et ' + Math.max(...images.map((im) => im.scenePx)).toFixed(0) + ' px');

const abs = errs.map((e) => Math.abs(e.err)).sort((a, b) => a - b);
console.log('   erreur mediane ' + abs[Math.floor(abs.length / 2)].toFixed(1) + ' m, max ' + abs[abs.length - 1].toFixed(1) + ' m, sur ' + errs.length + ' trames');
