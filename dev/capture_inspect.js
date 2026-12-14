'use strict';
// =====================================================================
// dev/capture_inspect.js - tout ce que contient une capture, brut.
//
//   node dev/capture_inspect.js captures/<id>.json
// =====================================================================

const fs = require('node:fs');
const Ghost = require('../app/ghost.js');

const file = process.argv[2];
if (!file) { console.error('usage : node dev/capture_inspect.js captures/<id>.json'); process.exit(1); }
const cap = JSON.parse(fs.readFileSync(file, 'utf8'));

console.log('== la capture ' + cap.capture);
console.log('   build ' + (cap.meta && cap.meta.appVersion) + ', rendu ' + (cap.meta && cap.meta.renderMode) +
            ', ecran ' + (cap.meta && cap.meta.screen ? cap.meta.screen.w + 'x' + cap.meta.screen.h : '?') +
            ', dpr ' + (cap.meta && cap.meta.screen ? cap.meta.screen.dpr : '?'));
console.log('   ' + cap.frames.length + ' trames, ' + cap.events.length + ' evenements, ' + cap.parts + ' parts');

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { brut: b, spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5],
           pace: b[9] * 255 + b[8], watts: b[11] * 255 + b[10], cals: b[13] * 255 + b[12],
           hr: b[16], elapsed: b[19] * 255 + b[18] };
}

const marks = {};
for (const e of cap.events) {
  if (['session_start', 'pause', 'leave', 'save', 'disconnected', 'reconnected', 'too_early'].includes(e[1])) {
    (marks[e[0]] = marks[e[0]] || []).push(e[1]);
  }
}

console.log('');
console.log('== toutes les trames, dans l ordre');
console.log('   t(ms)   brut  spm  coups  dist  allure  watts  temps-machine  note');
let prevCsv = null;
const decoded = [];
for (const f of cap.frames) {
  const note = (marks[f[0]] || []).join(',');
  if (!f[1]) { console.log('   ' + String(f[0]).padStart(7) + '   (pas de donnees)' + (f[2] ? ' ' + f[2] : '') + (note ? '   <- ' + note : '')); continue; }
  const p = parse(f[1]);
  if (!p) { console.log('   ' + String(f[0]).padStart(7) + '   (illisible) ' + f[1]); continue; }
  decoded.push({ at: f[0], p, csv: f[1] });
  const same = prevCsv === f[1];
  prevCsv = f[1];
  console.log('   ' + String(f[0]).padStart(7) + '  ' + String(p.spm).padStart(4) + ' ' + String(p.strokes).padStart(6) + ' ' +
              String(p.distance).padStart(5) + ' ' + String(p.pace).padStart(7) + ' ' + String(p.watts).padStart(6) + ' ' +
              String(p.elapsed).padStart(12) + (same ? '   identique a la precedente' : '') + (note ? '   <- ' + note : ''));
}

const startAt = (cap.events.find((e) => e[1] === 'session_start') || [null])[0];
const pauseAt = (cap.events.find((e) => e[1] === 'pause') || [null])[0];
if (startAt === null) { console.log('pas de debut de seance dans cette capture'); process.exit(0); }
const before = decoded.filter((f) => f.at <= startAt);
const base = before.length ? before[before.length - 1].p.distance : decoded[0].p.distance;
console.log('');
console.log('== la seance : debut a ' + startAt + ' ms, pause a ' + pauseAt + ' ms, base du compteur ' + base + ' m');
console.log('   t(s)  dist  delta  temps-machine  horloge-app  ecart-horloges  spm  watts');
let prevD = null, prevAt = null;
for (const f of decoded) {
  if (f.at < startAt || (pauseAt !== null && f.at > pauseAt)) continue;
  const t = (f.at - startAt) / 1000;
  const d = f.p.distance - base;
  const delta = prevD === null ? 0 : d - prevD;
  const dt = prevAt === null ? 0 : (f.at - prevAt) / 1000;
  console.log('   ' + t.toFixed(1).padStart(5) + ' ' + String(d).padStart(5) + ' ' +
              (delta >= 0 ? '+' : '') + delta + (dt > 0 ? ' (' + (delta / dt).toFixed(1) + ' m/s)' : '') + '  ' +
              String(f.p.elapsed).padStart(12) + '  ' + t.toFixed(1).padStart(11) + '  ' +
              (f.p.elapsed - t).toFixed(1).padStart(12) + '  ' + String(f.p.spm).padStart(4) + ' ' + String(f.p.watts).padStart(6));
  prevD = d; prevAt = f.at;
}

const ghostEvt = cap.events.filter((e) => e[1] === 'ghost' && e[2]);
if (ghostEvt.length) {
  const profile = ghostEvt[ghostEvt.length - 1][2];
  console.log('');
  console.log('== le profil du fantome : ' + profile.points.length + ' points, ' + profile.distance + ' m, ' + profile.duration + ' s, debut a ' + profile.startTime);
  console.log('   t(s)   dist  vitesse  spm');
  for (let i = 0; i < profile.points.length; i++) {
    const a = profile.points[i], b = profile.points[i - 1];
    const v = b ? (a.d - b.d) / (a.t - b.t) : 0;
    const flag = (b && (a.t - b.t) <= 0) ? '  TEMPS QUI RECULE' : (v > 6 ? '  VITESSE IMPOSSIBLE' : (b && a.d < b.d ? '  DISTANCE QUI RECULE' : ''));
    console.log('   ' + a.t.toFixed(1).padStart(5) + ' ' + String(a.d).padStart(6) + ' ' + v.toFixed(2).padStart(8) + ' ' + String(a.spm).padStart(5) + flag);
  }
}
