'use strict';
// =====================================================================
// dev/ghost_predict.js - quelle vitesse la scene doit-elle porter entre
// deux trames pour se tromper le moins possible a l arrivee de la suivante.
//
// L erg compte des metres entiers, a intervalles irreguliers. La scene
// prolonge la distance avec la vitesse des deux dernieres trames. On mesure
// l erreur a l arrivee de chaque trame pour plusieurs facons de calculer
// cette vitesse.
//
//   node dev/ghost_predict.js <capture> [<capture> ...]
// =====================================================================

const fs = require('node:fs');

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { distance: b[6] * 255 + b[5] };
}

function series(file) {
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  const startAt = (cap.events.find((e) => e[1] === 'session_start') || [null])[0];
  const endEvt = cap.events.find((e) => e[1] === 'pause' || e[1] === 'leave' || e[1] === 'save');
  const endAt = endEvt ? endEvt[0] : Infinity;
  const frames = [];
  for (const f of cap.frames) {
    if (!f[1]) continue;
    const p = parse(f[1]);
    if (p && f[0] >= startAt && f[0] <= endAt) frames.push({ t: (f[0] - startAt) / 1000, d: p.distance });
  }
  const base = frames.length ? frames[0].d : 0;
  return frames.map((f) => ({ t: f.t, d: f.d - base }));
}

// Vitesse sur les n dernieres trames (n = 1 : les deux dernieres).
function rateOver(fr, i, n) {
  const a = fr[i - 1 - n], b = fr[i - 1];
  if (!a || !(b.t > a.t)) return 0;
  return (b.d - a.d) / (b.t - a.t);
}

const files = process.argv.slice(2);
if (!files.length) { console.error('usage : node dev/ghost_predict.js <capture> ...'); process.exit(1); }

for (const file of files) {
  const fr = series(file);
  console.log('== ' + file.split(/[\\/]/).pop() + ' : ' + fr.length + ' trames');
  for (const n of [1, 2, 3, 5, 8]) {
    const errs = [];
    for (let i = 2 + n; i < fr.length; i++) {
      const predicted = fr[i - 1].d + rateOver(fr, i, n) * (fr[i].t - fr[i - 1].t);
      errs.push(Math.abs(fr[i].d - predicted));
    }
    errs.sort((a, b) => a - b);
    const med = errs[Math.floor(errs.length / 2)];
    const p90 = errs[Math.floor(errs.length * 0.9)];
    console.log('   vitesse sur ' + String(n).padStart(1) + ' trame(s) : erreur mediane ' + med.toFixed(2) +
                ' m, 90 % ' + p90.toFixed(2) + ' m, max ' + errs[errs.length - 1].toFixed(2) + ' m');
  }
  // Ce que donne une vitesse bornee a 10 m/s (le plafond de la scene).
  const errs = [];
  for (let i = 3; i < fr.length; i++) {
    const r = Math.min(10, Math.max(0, rateOver(fr, i, 1)));
    errs.push(Math.abs(fr[i].d - (fr[i - 1].d + r * (fr[i].t - fr[i - 1].t))));
  }
  errs.sort((a, b) => a - b);
  console.log('   vitesse bornee (0..10 m/s) : mediane ' + errs[Math.floor(errs.length / 2)].toFixed(2) + ' m');
}
