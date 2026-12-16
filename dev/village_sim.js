#!/usr/bin/env node
// =====================================================================
// dev/village_sim.js - les moulins, combien de fois on en voit.
//
// Le village est decide par un hasard dans le shader (rowing_display.html,
// villageAt). Ce script reimplemente ce hasard en JS et compte, sur une
// seance de rowing, combien de villages passent et combien de moulins
// avec - et tous les combien de secondes.
//
// Il lit les constantes du shader au lieu de les recopier : si le jeu
// change, la simulation le dit au lieu de mentir.
//
//   node dev/village_sim.js
//   node dev/village_sim.js --minutes 20
//   node dev/village_sim.js --freq 4.0 --density 0.65 --mill-share 0.55
// =====================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SHADER = path.join(ROOT, 'app', 'rowing_display.html');

// -- le hasard du shader, en JS ----------------------------------------
//
// hash(p) : on enveloppe, on multiplie, on prend la fractale. Les
// flottants sont32 bits comme sur un telephone, sinon les tirages ne
// seraient pas les memes.
const fr = Math.fround;
function fract(x) { return fr(x - Math.floor(x)); }
function glslMod(x, y) { return fr(x - y * Math.floor(x / y)); }
function hash(x, y) {
  let px = glslMod(fr(x), 1024), py = glslMod(fr(y), 1024);
  px = fract(fr(px * 123.34));
  py = fract(fr(py * 456.21));
  const d = fr(fr(px * fr(px + 45.32)) + fr(py * fr(py + 45.32)));
  px = fr(px + d);
  py = fr(py + d);
  return fract(fr(px * py));
}

// -- les constantes du jeu ---------------------------------------------
//
// Lues dans le shader : la simulation ne peut pas diverger du jeu sans
// qu'on le voie.
function readConstants() {
  const src = fs.readFileSync(SHADER, 'utf8');
  function def(name, fallback) {
    const m = src.match(new RegExp('#define\\s+' + name + '\\s+([0-9.]+)'));
    if (!m) console.error('! constante introuvable dans le shader : ' + name);
    return m ? parseFloat(m[1]) : fallback;
  }
  const bands = [];
  const re = /LAYER\(\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+)\)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    bands.push({
      base: parseFloat(m[1]),
      spd: parseFloat(m[6]),
      vill: parseFloat(m[7]),
      villd: parseFloat(m[8])
    });
  }
  return {
    freq: def('VILLAGE_FREQ', 3.2),
    density: def('VILLAGE_DENSITY', 0.55),
    district: def('VILLAGE_DISTRICT', 3.0),
    millShare: def('VILLAGE_MILL_SHARE', 0.33),
    bands: bands
  };
}

// -- les regles du village, comme dans le shader ------------------------
//
// Renvoie la liste des moulins d'un slot : ou ils sont, et le moment ou
// ils passent au milieu de l'ecran.
function villageDecisions(slotIdx, bandSalt, opts) {
  // Dans le shader, slot = scrolled * FREQ et slotIdx = floor(slot) : le
  // district se calcule sur slot, pas sur slotIdx.
  const slot = slotIdx;
  const districtId = Math.floor(slot / opts.district) + bandSalt * 17;
  if (hash(districtId, 1201) > opts.villd) return null;
  const slotId = slotIdx + bandSalt;
  if (hash(slotId, 501) > opts.density) return null;

  const size = hash(slotId, 91);
  const n = 1 + (size >= 0.22 ? 1 : 0) + (size >= 0.52 ? 1 : 0) + (size >= 0.86 ? 1 : 0);
  const character = hash(slotId, 3300);
  // Le personnage du hameau : comme dans le shader - l eglise au-dessus de
  // 0.80, le moulin de (0.80 - part) a 0.80, la tour en dessous.
  let landmark = -1;
  if (character > 0.80) landmark = 2;                       // eglise
  else if (character > 0.80 - opts.millShare) landmark = 1;   // moulin
  else if (character > 0.80 - opts.millShare - 0.06) landmark = 3;  // tour
  const landmarkSlot = Math.floor(hash(slotId, 5500) * n);
  if (landmark !== 1) return { mills: [], n: n };

  const spread = 0.30 + (0.52 - 0.30) * hash(slotId, 4400);
  const salt = landmarkSlot * 31 + 7;
  const off = (landmarkSlot - (n - 1) * 0.5) * spread +
              (hash(slotId, 200 + salt) - 0.5) * 0.08;
  const bx = (slotIdx + 0.5 + off) / opts.freq;
  return { mills: [bx], n: n };
}

// -- une seance --------------------------------------------------------

function session(opts) {
  const C = readConstants();
  // Les valeurs par defaut du jeu quand l appelant n en donne pas : la
  // simulation doit voir exactement ce que voit le shader.
  if (opts.density === null || opts.density === undefined) opts.density = C.density;
  if (opts.millShare === null || opts.millShare === undefined) opts.millShare = C.millShare;
  const minutes = opts.minutes;
  const flowEnd = minutes * 60 * opts.flowRate;   // l'eau a parcouru la scene
  const out = { villages: 0, mills: [], hamletGaps: [], millGaps: [] };
  const lastVillage = { };
  const lastMill = { };

  let bandIndex = -1;
  for (const band of C.bands) {
    if (band.vill <= 0) continue;
    bandIndex++;
    const bandSalt = Math.floor((0.60 + band.base) * 997);
    const scrollMin = -flowEnd * band.spd;
    const scrollMax = 1 - flowEnd * band.spd;
    // Toute la seance : l ecran a couvert de -flowEnd*spd a 1.
    const slotMin = Math.floor(scrollMin * C.freq) - 2;
    const slotMax = Math.ceil(C.freq) + 2;
    for (let slotIdx = slotMin; slotIdx <= slotMax; slotIdx++) {
      const slot = slotIdx / C.freq;
      const districtId = Math.floor(slotIdx / C.district) + bandSalt * 17;
      const inDistrict = hash(districtId, 1201) <= (opts.villd ? opts.villd[bandIndex] : band.villd);
      const slotId = slotIdx + bandSalt;
      const inSlot = hash(slotId, 501) <= opts.density;
      if (!inDistrict || !inSlot) continue;
      out.villages++;
      const size = hash(slotId, 91);
      const n = 1 + (size >= 0.22 ? 1 : 0) + (size >= 0.52 ? 1 : 0) + (size >= 0.86 ? 1 : 0);
      const character = hash(slotId, 3300);
      // Comme dans le shader : le moulin est un landmark des bandes proches
      // seulement (celles dont les batiments sont assez grands pour etre
      // vus), et elles en ont beaucoup plus que les autres.
      const near = band.vill > 0.85;
      // Comme le shader : les bandes proches ont beaucoup de moulins, les
      // bandes lointaines en ont la part d avant (ils y sont trop petits
      // pour etre vus).
      const millFrom = near ? (0.80 - opts.millShare) : 0.47;
      const towerFrom = near ? Math.max(0.19, millFrom - 0.06) : 0.41;
      let landmark = -1;
      if (character > 0.80) landmark = 2;
      else if (character > millFrom) landmark = 1;
      else if (character > towerFrom) landmark = 3;
      if (landmark !== 1) continue;
      const landmarkSlot = Math.floor(hash(slotId, 5500) * n);
      const spread = 0.30 + (0.52 - 0.30) * hash(slotId, 4400);
      const salt = landmarkSlot * 31 + 7;
      const off = (landmarkSlot - (n - 1) * 0.5) * spread +
                  (hash(slotId, 200 + salt) - 0.5) * 0.08;
      const bx = (slotIdx + 0.5 + off) / C.freq;
      // Le moulin est vu s'il est a l'ecran pendant la seance : l'ecran
      // couvre scrolled de -flow*spd a 1 - flow*spd, donc de -flowEnd*spd
      // a 1 sur toute la seance. Un moulin entre par le bord droit quand
      // scrolled(1) = bx.
      if (bx < -flowEnd * band.spd || bx > 1) continue;
      const flowAt = (1 - bx) / band.spd;
      const t = Math.max(0, flowAt / opts.flowRate);
      out.mills.push({ t: t, band: band.base, bx: bx, spd: band.spd });
      if (lastMill[band.base] !== undefined) out.millGaps.push(t - lastMill[band.base]);
      lastMill[band.base] = t;
    }
    if (lastVillage[band.base] !== undefined) { /* reserved */ }
  }
  out.mills.sort((a, b) => a.t - b.t);
  const gaps = [];
  for (let i = 1; i < out.mills.length; i++) gaps.push(out.mills[i].t - out.mills[i - 1].t);
  out.gaps = gaps;
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const opts = {
    minutes: 10,
    flowRate: 0.10,
    density: null,
    district: 3.0,
    freq: 3.2,
    millShare: null,
    villd: null,
    nearOnly: false,
    farMills: false,
    churchShare: 0.20,
    towerShare: 0.06
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--minutes') opts.minutes = parseFloat(argv[++i]);
    else if (a === '--density') opts.density = parseFloat(argv[++i]);
    else if (a === '--district') opts.district = parseFloat(argv[++i]);
    else if (a === '--freq') opts.freq = parseFloat(argv[++i]);
    else if (a === '--mill-share') opts.millShare = parseFloat(argv[++i]);
    else if (a === '--church-share') opts.churchShare = parseFloat(argv[++i]);
    else if (a === '--tower-share') opts.towerShare = parseFloat(argv[++i]);
    else if (a === '--flow') opts.flowRate = parseFloat(argv[++i]);
    else if (a === '--villd') opts.villd = argv[++i].split(',').map(Number);
    else if (a === '--near-only') opts.nearOnly = true;
    else if (a === '--far-mills') opts.farMills = true;
  }
  const C = readConstants();
  // La densite du jeu, sauf si la ligne de commande la change.
  if (opts.density === null) opts.density = C.density;
  if (opts.millShare === null) opts.millShare = C.millShare;
  console.log('');
  console.log('-- les moulins sur une seance de ' + opts.minutes + ' min --');
  console.log('   villages : frequence ' + C.freq + ', densite ' + opts.density +
              ', districts ' + opts.district + ', moulin dans ' +
              Math.round(opts.millShare * 100) + ' % des hameaux');
  console.log('   (constantes du shader : VILLAGE_FREQ ' + C.freq + ', VILLAGE_DENSITY ' +
              C.density + ', VILLAGE_DISTRICT ' + C.district + ')');
  const r = session(opts);
  console.log('');
  console.log('   hameaux vus      : ' + r.villages);
  console.log('   moulins vus      : ' + r.mills.length +
              '  (un toutes les ' + (r.mills.length ? (opts.minutes * 60 / r.mills.length).toFixed(0) : '-') + ' s)');
  if (r.gaps.length) {
    const mean = r.gaps.reduce((a, b) => a + b, 0) / r.gaps.length;
    const max = Math.max.apply(null, r.gaps);
    console.log('   ecart entre deux  : ' + mean.toFixed(0) + ' s en moyenne, ' + max.toFixed(0) + ' s au plus');
  }
  for (const m of r.mills) {
    console.log('   un moulin a ' + m.t.toFixed(0) + ' s (bande ' + m.band + ')');
  }
  console.log('');
}

if (require.main === module) main();

module.exports = { hash, readConstants, session };
