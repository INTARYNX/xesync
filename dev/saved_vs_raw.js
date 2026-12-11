'use strict';
// =====================================================================
// dev/saved_vs_raw.js - ce que l erg a envoye, et ce qui a ete
// enregistre pour le meilleur run.
//
//   node dev/saved_vs_raw.js <capture du meilleur run> <capture ou le
//                                 profil de fantome est enregistre>
// =====================================================================

const fs = require('node:fs');

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { brut: b, spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5],
           pace: b[9] * 255 + b[8], watts: b[11] * 255 + b[10], elapsed: b[19] * 255 + b[18] };
}

function load(file) {
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  const startAt = (cap.events.find((e) => e[1] === 'session_start') || [null])[0];
  const endAt = (cap.events.find((e) => e[1] === 'pause') || cap.events.find((e) => e[1] === 'leave') || [Infinity])[0];
  const frames = [];
  for (const f of cap.frames) {
    if (!f[1]) continue;
    const p = parse(f[1]);
    if (!p) continue;
    frames.push({ at: f[0], p, csv: f[1] });
  }
  const before = frames.filter((f) => f.at <= startAt);
  const base = before.length ? before[before.length - 1].p.distance : frames[0].p.distance;
  const session = frames.filter((f) => f.at >= startAt && f.at <= endAt)
    .map((f) => ({ t: (f.at - startAt) / 1000, d: f.p.distance - base, raw: f.p.distance,
                   machine: f.p.elapsed, spm: f.p.spm, watts: f.p.watts }));
  return { cap, startAt, endAt, base, session };
}

const rawFile = process.argv[2];
const profFile = process.argv[3];
if (!rawFile || !profFile) { console.error('usage : node dev/saved_vs_raw.js <capture du run> <capture avec le profil>'); process.exit(1); }

const raw = load(rawFile);
const profCap = JSON.parse(fs.readFileSync(profFile, 'utf8'));
const ghostEvt = profCap.events.filter((e) => e[1] === 'ghost' && e[2]);
const profile = ghostEvt[ghostEvt.length - 1][2];

const last = raw.session[raw.session.length - 1];
console.log('== le run brut : ' + raw.cap.capture);
console.log('   ' + raw.session.length + ' trames, de t=0 a t=' + last.t.toFixed(1) + ' s, distance finale ' + last.d + ' m');
console.log('   profil de fantome : ' + profile.points.length + ' points, ' + profile.distance + ' m en ' + profile.duration + ' s');

console.log('');
console.log('== ce que l erg a envoye, ce qui est enregistre');
console.log('   t(s)   erg(m)  enregistre(m)  ecart(m)  erg  spm');
let worst = 0;
for (const pt of profile.points) {
  let best = null;
  for (const s of raw.session) {
    if (!best || Math.abs(s.t - pt.t) < Math.abs(best.t - pt.t)) best = s;
  }
  if (!best) continue;
  const ecart = pt.d - best.d;
  if (Math.abs(ecart) > Math.abs(worst)) worst = ecart;
  console.log('   ' + pt.t.toFixed(1).padStart(5) + ' ' + String(best.d).padStart(8) + ' ' +
              String(pt.d).padStart(14) + ' ' + ((ecart >= 0 ? '+' : '') + ecart).padStart(9) + ' ' +
              String(best.spm).padStart(5));
}
console.log('');
console.log('   plus gros ecart entre l erg et l enregistre : ' + worst.toFixed(1) + ' m');

// La courbe brute, telle quelle, pour voir ses a-coups.
console.log('');
console.log('== la courbe brute de l erg, une trame par ligne');
console.log('   t(s)   dist(m)  saut(m)  m/s');
for (let i = 1; i < raw.session.length; i++) {
  const a = raw.session[i - 1], b = raw.session[i];
  const dt = b.t - a.t, dd = b.d - a.d;
  console.log('   ' + b.t.toFixed(1).padStart(5) + ' ' + String(b.d).padStart(8) + ' ' +
              ((dd >= 0 ? '+' : '') + dd).padStart(8) + ' ' + (dt > 0 ? (dd / dt).toFixed(1) : '?').padStart(5));
}
