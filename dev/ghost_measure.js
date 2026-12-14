'use strict';
// =====================================================================
// dev/ghost_measure.js - le fantome de SA vraie seance, image par image.
//
// La vraie scene (rowing_display.js) recoit les vraies trames de la
// capture, a leurs vraies dates, et on releve le decalage du fantome a
// chaque image (60 par seconde). On dit ou il saute, de combien, et
// ce que valaient les donnees a ce moment-la.
//
//   node dev/ghost_measure.js captures/<id>.json
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Ghost = require('../app/ghost.js');

const file = process.argv[2];
if (!file) { console.error('usage : node dev/ghost_measure.js captures/<id>.json'); process.exit(1); }
const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
const H_PX = (cap.meta && cap.meta.screen && cap.meta.screen.h) || 406;

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5],
           pace: b[9] * 255 + b[8], watts: b[11] * 255 + b[10], elapsed: b[19] * 255 + b[18] };
}

const startAt = (cap.events.find((e) => e[1] === 'session_start') || [0])[0];
const pauseAt = (cap.events.find((e) => e[1] === 'pause') || [Infinity])[0];
const ghostEvt = cap.events.filter((e) => e[1] === 'ghost' && e[2]);
const profile = ghostEvt[ghostEvt.length - 1][2];

// -- 1. le profil du fantome est-il propre ? ---------------------------
console.log('== le profil du fantome : ' + profile.points.length + ' points, ' + profile.distance + ' m en ' + profile.duration + ' s');
let bad = 0;
for (let i = 1; i < profile.points.length; i++) {
  const a = profile.points[i - 1], b = profile.points[i];
  const dt = b.t - a.t, dd = b.d - a.d;
  if (dt <= 0) { console.log('  TEMPS QUI RECULE au point ' + i + ' : t=' + a.t + ' puis ' + b.t); bad++; }
  if (dd < 0) { console.log('  DISTANCE QUI RECULE au point ' + i + ' : d=' + a.d + ' puis ' + b.d); bad++; }
  if (dt > 0) {
    const v = dd / dt;
    if (v > 6) { console.log('  VITESSE IMPOSSIBLE au point ' + i + ' : ' + v.toFixed(2) + ' m/s (t=' + a.t + ' -> ' + b.t + ', d=' + a.d + ' -> ' + b.d + ')'); bad++; }
  }
}
console.log('  anomalies : ' + bad);

// -- 2. ses trames -----------------------------------------------------
const frames = [];
for (const f of cap.frames) {
  if (!f[1]) continue;
  const p = parse(f[1]);
  if (!p) continue;
  frames.push({ at: f[0], p, csv: f[1] });
}
const before = frames.filter((f) => f.at <= startAt);
const base = before.length ? before[before.length - 1].p.distance : frames[0].p.distance;
const session = frames.filter((f) => f.at >= startAt && f.at <= pauseAt);
let dup = 0;
for (let i = 1; i < session.length; i++) if (session[i].csv === session[i - 1].csv) dup++;
console.log('');
console.log('== ses trames dans la seance : ' + session.length + ' (base du compteur : ' + base + ' m)');
console.log('  trames identiques a la precedente : ' + dup);
for (let i = 1; i < session.length; i++) {
  const a = session[i - 1], b = session[i];
  if (b.p.distance < a.p.distance) console.log('  COMPTEUR QUI RECULE a ' + b.at + ' : ' + a.p.distance + ' -> ' + b.p.distance);
}

// -- 3. la vraie scene, image par image --------------------------------
const clock = { ms: 0 };
const sandbox = {
  window: { parent: { postMessage() {} } },
  document: {},
  performance: { now: () => clock.ms },
  requestAnimationFrame() {},
  cancelAnimationFrame() {},
  Ghost: Ghost,
  console
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const jsFile = path.join(__dirname, '..', 'app', 'rowing_display.js');
vm.runInContext(fs.readFileSync(jsFile, 'utf8'), sandbox, { filename: jsFile });
const scene = sandbox.RowingAnimation;
const I = scene._internals;
scene.setGhostProfile(profile);

const t0 = startAt;
const track = [];
let last = null;
for (let i = 0; i < session.length; i++) {
  const f = session[i];
  const nextAt = i + 1 < session.length ? session[i + 1].at : f.at + 1000;
  clock.ms = t0 + f.at;
  const elapsed = (f.at - startAt) / 1000;
  const distance = f.p.distance - base;
  const speed = f.p.pace > 0 ? (500 / f.p.pace) * 0.8 : 0;
  scene.setConsoleSpeedAndSpm(speed, f.p.spm, distance, elapsed);
  for (let ms = f.at; ms < nextAt; ms += 1000 / 60) {
    clock.ms = t0 + ms;
    I.updateGhost();
    const off = I.ghostOffset();
    const gap = Ghost.gapMetres(profile, elapsed + (ms - f.at) / 1000, distance);
    track.push({ t: ms / 1000, off, px: off * H_PX, gap, on: I.ghostOn(),
                 frame: i, dup: i > 0 && f.csv === session[i - 1].csv, dist: distance });
    last = off;
  }
}

// -- 4. ou il saute ---------------------------------------------------
const steps = [];
for (let i = 1; i < track.length; i++) {
  const d = Math.abs(track[i].px - track[i - 1].px);
  if (d > 0) steps.push({ i, t: track[i].t, d, from: track[i - 1].px, to: track[i].px, gap: track[i].gap, frame: track[i].frame, dup: track[i].dup });
}
steps.sort((a, b) => b.d - a.d);
console.log('');
console.log('== le fantome a l ecran : ' + track.length + ' images');
const px = track.map((x) => x.px);
console.log('  decalage : min ' + Math.min(...px).toFixed(0) + ' px, max ' + Math.max(...px).toFixed(0) + ' px');
console.log('  images ou il bouge : ' + steps.length + ' sur ' + track.length);
console.log('  plus gros sauts entre deux images :');
for (const s of steps.slice(0, 12)) {
  console.log('    t=' + s.t.toFixed(2) + ' s  ' + s.from.toFixed(0) + ' -> ' + s.to.toFixed(0) + ' px  (saut ' + s.d.toFixed(0) + ' px, ecart ' + s.gap.toFixed(1) + ' m, trame ' + s.frame + (s.dup ? ' DOUBLON' : '') + ')');
}
const big = steps.filter((s) => s.d > 8);
console.log('  sauts de plus de 8 px entre deux images : ' + big.length);
const dupJumps = big.filter((s) => s.dup).length;
console.log('  dont sur une trame doublon : ' + dupJumps);

// -- 5. ce que l ecart fait d une trame a l autre ---------------------
console.log('');
console.log('== l ecart en metres, d une trame a l autre');
for (let i = 1; i < session.length; i++) {
  const a = session[i - 1], b = session[i];
  const ea = (a.at - startAt) / 1000, eb = (b.at - startAt) / 1000;
  const ga = Ghost.gapMetres(profile, ea, a.p.distance - base);
  const gb = Ghost.gapMetres(profile, eb, b.p.distance - base);
  const dgap = gb - ga;
  if (Math.abs(dgap) > 1.0 || b.csv === a.csv) {
    console.log('  t=' + eb.toFixed(1) + ' s  ecart ' + ga.toFixed(1) + ' -> ' + gb.toFixed(1) + ' m  (variation ' + (dgap >= 0 ? '+' : '') + dgap.toFixed(1) + ' m' + (b.csv === a.csv ? ', trame identique a la precedente' : '') + ', distance ' + (a.p.distance - base) + ' -> ' + (b.p.distance - base) + ' m)');
  }
}
