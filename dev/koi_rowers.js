#!/usr/bin/env node
// =====================================================================
// dev/koi_rowers.js - la carpe, essayee sur des rameurs reels.
//
// La carpe nage un peu moins vite que la vitesse moyenne que l'app
// connais du rameur (run_score.js). La question n'est pas "est-ce que
// la formule est jolie" mais "est-ce qu'un vrai rameur l'attrape".
//
// Ce fichier fait tourner le VRAI code de jeu (run_score.js) sur des
// rameurs dont les allures sont celles qu'on mesure sur les ergometres
// (classements Concept2), pas sur des nombres inventes. Un rameur ne
// peut pas accelerer comme il veut : tout ce qu'il peut gagner, c'est
// l'ecart entre son allure facile et son 2000 m. La simulation ne lui
// donne rien de plus.
//
//   - son allure saute d'un coup de rame a l'autre (3 a 5 s par 500 m) ;
//   - elle se degrade avec la fatigue ;
//   - il s'arrete boire, et l'app met la seance en pause au bout de 5 s ;
//   - il rame une minute, deux minutes, ou vingt.
//
//   node dev/koi_rowers.js
//   node dev/koi_rowers.js --rower lui --seconds 240
//   node dev/koi_rowers.js --behaviour pousse --runs 40
//   node dev/koi_rowers.js --stops 1 --seconds 600
//   node dev/koi_rowers.js --set fishMarginMin=0.10 --set fishMarginMax=0.20
//   node dev/koi_rowers.js --json
// =====================================================================

'use strict';

const path = require('node:path');
const RunScore = require(path.join(__dirname, '..', 'app', 'run_score.js'));

// -- d'ou viennent les allures ----------------------------------------
//
// Toutes en secondes pour 500 m, et toutes mesurees sur des ergometres.
//
//   https://ergmaniac.com/rowing-times
//     30 minutes : hommes 2:09.4 (mediane), 2:03.2 (top 25 %) ;
//                  femmes 2:27.7, 2:17.0
//     2000 m    : hommes 1:54.0, 1:48.0 ; femmes 2:12.0, 2:01.5
//   https://ergmaniac.com/glossary/split
//     "new rower, easy steady state" : 2:20 a 2:50
//   https://activecalculator.com/calculators/sports/rowing-split
//     debutant, 2000 m : hommes 2:15 a 2:30, femmes 2:30 a 2:45
//   https://www.rowingrelated.com/p/rowing-pace-calculator.html
//     competitif : 2000 m 1:29 a 1:37, 5000 m 1:34 a 1:43
//   https://movementrebels.com/guides/erg-splits-explained
//     un coup de rame fait sauter l'allure de 3 a 5 s ; la loi de Paul :
//     5 s de plus par doublement de la distance
//   https://movementrebels.com/guides/2k-erg-test-pacing
//     la puissance ne baisse que de 1 a 2 % entre le 2e et le 3e 500 m,
//     la chute de 1500 m vaut 2 a 3 s
//
//   steady : l'allure qu'il tient sur un long morceau facile
//   race2k : son 2000 m au maximum, course comprise
//   known  : la vitesse moyenne que l'app a de lui (somme des distances
//            sur somme des durees de ses courses). Quand elle n'est pas
//            donnee, elle est calculee comme l'app le fait : sur trois
//            courses simulees du meme rameur.
const ROWERS = {
  debutant: { label: 'debutant', steady: 155, race2k: 140, known: null },
  moyen:    { label: 'moyen (homme)', steady: 129.4, race2k: 114, known: null },
  bon:      { label: 'bon (top 25 %)', steady: 123.2, race2k: 108, known: null },
  femme:    { label: 'femme (mediane)', steady: 147.7, race2k: 132, known: null },
  club:     { label: 'club', steady: 118, race2k: 95, known: null },
  // Ses courses a lui, dans la base de dev : 2212 m en 643 s.
  // Son 2000 m n'est pas mesure : 2:20 est une estimation de debutant.
  lui:      { label: 'lui (ses courses)', steady: 145.3, race2k: 140, known: 3.4401 }
};

// -- ce que la simulation suppose -------------------------------------
//
// Ce ne sont pas des mesures, ce sont les hypotheses. Elles sont
// affichees avec les resultats : changer l'une, relancer, comparer.
const WARMUP_S = 90;         // la premiere minute et demie est plus lente
const WARMUP_SPLIT_S = 12;   // de ca, en s par 500 m, en s'amenuisant
const FADE_S_PER_MIN = 0.4;  // 8 s par 500 m en vingt minutes
const BAD_DAY_SPLIT_S = 8;   // un mauvais jour : 8 s par 500 m de plus
const NOISE_SD = 0.015;      // 1,5 % de la vitesse, ~2 s par 500 m a 2:20
const NOISE_RHO = 0.6;       // correle : un rythme, pas du bruit blanc
const PUSH_SHARE = 0.5;      // la part de l'ecart facile/2000 m qu'il utilise
const PUSH_HOLD_S = 45;      // il ne tient pas une poussee eternellement
const PUSH_REACT_S = 3;      // il lui faut voir la carpe d'abord
const STOP_S = [6, 40];      // une pause pour boire : 6 a 40 s
const IDLE_AFTER_S = 2;      // ftms_integration.js : IDLE_AFTER_MS
const PAUSE_AFTER_S = 5;     // ftms_integration.js : INACTIVITY_MS
const PACKET_S = 1;          // le rameur envoie une trame par seconde

// -- des nombres reproductibles ---------------------------------------

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17; s >>>= 0;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function gaussian(rand) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function fmtSplit(split) {
  if (!isFinite(split) || split <= 0) return ' -:--';
  const total = Math.round(split);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// -- une seance --------------------------------------------------------
//
// Le rameur est boucle sur le jeu : il voit la carpe, et c'est la
// qu'il decide de pousser ou non. Ce qu'il peut gagner est borne par
// l'ecart entre son allure facile et son 2000 m.
function simulate(rower, opts) {
  const o = Object.assign({
    seconds: 300,
    seed: 1,
    behaviour: 'neutre',
    stops: 0,
    pushShare: PUSH_SHARE,
    tuning: {},
    knownSpeed: null
  }, opts);

  const rand = rng(o.seed);
  const koiRand = rng(o.seed * 7919 + 13);
  const vSteady = 500 / rower.steady;
  const v2k = 500 / rower.race2k;
  const headroom = Math.max(0, v2k - vSteady);

  const state = RunScore.createRun(o.tuning);
  if (o.knownSpeed) RunScore.setKnownSpeed(state, o.knownSpeed);

  const stops = [];
  for (let i = 0; i < o.stops; i++) {
    const at = 60 + Math.floor(rand() * Math.max(1, o.seconds - 120));
    const s = STOP_S[0] + Math.floor(rand() * (STOP_S[1] - STOP_S[0] + 1));
    stops.push({ at: at, s: s });
  }

  const kois = [];
  let current = null;
  let seen = 0;
  let chaseD0 = 0;

  let clock = 0, distance = 0, strokes = 0, err = 0;
  let silent = 0, paused = false, pushT = null;

  function readEvents() {
    for (; seen < state.events.length; seen++) {
      const e = state.events[seen];
      if (!e.type || e.type.indexOf('fish_') !== 0) continue;
      if (e.type === 'fish_appeared') {
        current = {
          appeared: e.t,
          speed: e.speed,
          margin: state.fish.margin,
          startGap: state.fish.startGap,
          outcome: null,
          ended: null,
          chaseS: null,
          rowerSpeed: null
        };
        kois.push(current);
        chaseD0 = Math.floor(distance);
      } else if (current && !current.outcome) {
        current.ended = e.t;
        current.outcome = e.type === 'fish_landed' ? 'caught' : 'lost';
        current.chaseS = e.t - current.appeared;
        current.rowerSpeed = current.chaseS > 0
          ? (Math.floor(distance) - chaseD0) / current.chaseS
          : null;
        current = null;
      }
    }
  }

  const savedRandom = Math.random;
  Math.random = koiRand;

  try {
    for (let i = 0; i < o.seconds; i += PACKET_S) {
      const stop = stops.find((x) => i >= x.at && i < x.at + x.s);

      // Il ne rame pas : pas de trame. Au bout de deux secondes de
      // silence l'app previent le jeu que l'horloge tourne et que le
      // bateau non ; au bout de cinq elle met la seance en pause, et la
      // carpe lache.
      if (stop) {
        silent += PACKET_S;
        if (!paused) {
          if (silent > IDLE_AFTER_S) {
            clock += 0.5;
            RunScore.idle(state, { activeSeconds: clock, distance: Math.floor(distance) });
            clock += 0.5;
            RunScore.idle(state, { activeSeconds: clock, distance: Math.floor(distance) });
          } else {
            clock += PACKET_S;
          }
          readEvents();
          if (silent >= PAUSE_AFTER_S) {
            RunScore.release(state);
            paused = true;
            readEvents();
          }
        }
        continue;
      }
      silent = 0;
      paused = false;

      // Ce qu'il fait cette seconde.
      const warm = i < WARMUP_S ? WARMUP_SPLIT_S * (1 - i / WARMUP_S) : 0;
      const fade = FADE_S_PER_MIN * (clock / 60);
      const bad = o.behaviour === 'fatigue' ? BAD_DAY_SPLIT_S : 0;
      const vBase = 500 / (rower.steady + warm + fade + bad);

      let gain = 0;
      if (state.fish.present) {
        if (pushT === null) pushT = 0;
        if (o.behaviour === 'pousse' && pushT >= PUSH_REACT_S) {
          gain = o.pushShare * headroom *
            Math.exp(-(pushT - PUSH_REACT_S) / PUSH_HOLD_S);
        }
        pushT += PACKET_S;
      } else {
        pushT = null;
      }

      err = NOISE_RHO * err +
        NOISE_SD * Math.sqrt(1 - NOISE_RHO * NOISE_RHO) * gaussian(rand);
      const v = Math.max(0.5, vBase * (1 + err) + gain);
      distance += v * PACKET_S;
      const rate = 24 + (gain > 0 ? 2 : 0);
      strokes += (rate / 60) * PACKET_S;

      clock += PACKET_S;
      RunScore.tick(state, {
        activeSeconds: clock,
        distance: Math.floor(distance),
        strokes: Math.floor(strokes),
        spm: Math.round(rate * 2) / 2,
        watts: Math.round(2.8 / Math.pow((500 / v) / 500, 3))
      });
      readEvents();
    }
  } finally {
    Math.random = savedRandom;
  }

  return { kois: kois, distance: Math.floor(distance), seconds: clock, state: state };
}

// -- ce que l'app sait de lui -----------------------------------------
//
// Comme dans controller.js : la somme des distances de ses courses sur
// la somme de leurs durees. Les pauses comptent, la mise en train aussi.
function knownFromHistory(rower, opts) {
  let d = 0, t = 0;
  for (let i = 0; i < 3; i++) {
    const res = simulate(rower, Object.assign({}, opts, {
      seed: 5000 + i * 37,
      behaviour: 'neutre',
      knownSpeed: null,
      tuning: {}
    }));
    d += res.distance;
    t += res.seconds;
  }
  return t > 0 ? d / t : null;
}

// -- plusieurs seances -------------------------------------------------

function monteCarlo(rower, opts) {
  const runs = opts.runs || 20;
  const agg = {
    sessions: runs, kois: 0, caught: 0, lost: 0, running: 0,
    chases: [], held: [], koiSplits: [], margins: []
  };
  for (let i = 0; i < runs; i++) {
    const res = simulate(rower, Object.assign({}, opts, {
      seed: (opts.seed || 1) + i * 101
    }));
    for (const k of res.kois) {
      agg.kois++;
      agg.koiSplits.push(500 / k.speed);
      agg.margins.push(k.margin);
      if (k.outcome === 'caught') {
        agg.caught++;
        agg.chases.push(k.chaseS);
        if (k.rowerSpeed) agg.held.push(500 / k.rowerSpeed);
      } else if (k.outcome === 'lost') {
        agg.lost++;
      } else {
        agg.running++;
      }
    }
  }
  return agg;
}

// -- le rapport --------------------------------------------------------

function report(rows, ctx) {
  const lines = [];
  lines.push('');
  lines.push('-- la carpe, sur des rameurs reels ' + '-'.repeat(28));
  lines.push('  la carpe nage ' + ctx.marginText + " sous la vitesse moyenne que l'app a de lui");
  lines.push('  ' + ctx.runs + ' seances par ligne, meme code de jeu que le telephone');
  lines.push('');
  lines.push('  ' + 'rameur'.padEnd(20) + 'seance'.padStart(8) + '  ' +
    'comportement'.padEnd(13) + 'carpes'.padStart(7) + 'pechees'.padStart(8) +
    'perdues'.padStart(8) + 'en cours'.padStart(9) + 'chasse'.padStart(8) +
    '  allure tenue');
  for (const r of rows) {
    lines.push('  ' + r.rower.padEnd(20) +
      String(r.seconds + ' s').padStart(8) + '  ' +
      r.behaviour.padEnd(13) +
      String(r.koisPerSession).padStart(7) +
      String(r.caught + ' (' + Math.round(r.rate) + ' %)').padStart(14) +
      String(r.lost).padStart(8) +
      String(r.running).padStart(9) +
      String(r.chase === null ? '-' : Math.round(r.chase) + ' s').padStart(8) +
      '  ' + (r.held === null ? '-' : fmtSplit(r.held)));
  }
  lines.push('');
  lines.push('  carpes : apparues par seance. pechees : sur toutes les carpes apparues.');
  lines.push('  chasse : temps median pour la pecher. allure tenue : la sienne pendant la chasse.');
  lines.push('');
  lines.push('  -- ce que la simulation suppose (aucune mesure, tout est affichable) --');
  lines.push('    mise en train ' + WARMUP_S + ' s a +' + WARMUP_SPLIT_S + ' s/500 m ; fatigue +' +
    FADE_S_PER_MIN + ' s/500 m par minute ; mauvais jour +' + BAD_DAY_SPLIT_S + ' s/500 m');
  lines.push('    bruit ' + (NOISE_SD * 100).toFixed(1) + ' % de la vitesse, correle ' + NOISE_RHO +
    ' ; poussee : ' + Math.round(PUSH_SHARE * 100) + " % de l'ecart facile/2000 m, tenue " +
    PUSH_HOLD_S + ' s');
  lines.push('    pause pour boire ' + STOP_S[0] + ' a ' + STOP_S[1] +
    " s : l'app met la seance en pause a " + PAUSE_AFTER_S + ' s de silence');
  return lines.join('\n');
}

// -- main --------------------------------------------------------------

function main() {
  const argv = process.argv.slice(2);
  const opts = {
    rowers: null, seconds: null, behaviours: null, runs: 20,
    stops: 0, seed: 1, pushShare: PUSH_SHARE, overrides: [], json: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--rower') opts.rowers = argv[++i].split(',');
    else if (arg === '--seconds') opts.seconds = argv[++i].split(',').map(Number);
    else if (arg === '--behaviour') opts.behaviours = argv[++i].split(',');
    else if (arg === '--runs') opts.runs = parseInt(argv[++i], 10);
    else if (arg === '--stops') opts.stops = parseInt(argv[++i], 10);
    else if (arg === '--seed') opts.seed = parseInt(argv[++i], 10);
    else if (arg === '--push-share') opts.pushShare = parseFloat(argv[++i]);
    else if (arg === '--set') opts.overrides.push(argv[++i]);
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('usage: node dev/koi_rowers.js [--rower a,b] [--seconds 120,300,900]');
      console.log('       [--behaviour neutre,pousse,fatigue] [--runs 20] [--stops 0]');
      console.log('       [--push-share 0.5] [--set nom=valeur]... [--seed 1] [--json]');
      console.log('');
      console.log('  rameurs : ' + Object.keys(ROWERS).join(', '));
      console.log('  --set passe un reglage de la carpe au jeu (fishMarginMin, fishStartGapM, ...)');
      return;
    } else {
      console.error('! option inconnue : ' + arg);
      process.exit(1);
    }
  }

  const tuning = {};
  for (const pair of opts.overrides) {
    const eq = pair.indexOf('=');
    if (eq < 0) { console.error('! --set attend nom=valeur : ' + pair); process.exit(1); }
    tuning[pair.slice(0, eq).trim()] = Number(pair.slice(eq + 1).trim());
  }

  const rowers = opts.rowers || Object.keys(ROWERS);
  const lengths = opts.seconds || [120, 300, 900];
  const behaviours = opts.behaviours || ['neutre', 'pousse'];

  const rows = [];
  const known = {};
  for (const name of rowers) {
    const rower = ROWERS[name];
    if (!rower) { console.error('! rameur inconnu : ' + name); process.exit(1); }
    for (const seconds of lengths) {
      const base = { seconds: seconds, stops: opts.stops, seed: opts.seed, tuning: tuning };
      known[name] = rower.known || knownFromHistory(rower, base);
      for (const behaviour of behaviours) {
        const agg = monteCarlo(rower, Object.assign({}, base, {
          behaviour: behaviour,
          knownSpeed: known[name],
          pushShare: opts.pushShare,
          runs: opts.runs
        }));
        rows.push({
          rower: rower.label,
          seconds: seconds,
          behaviour: behaviour,
          known: known[name],
          koisPerSession: Math.round((agg.kois / agg.sessions) * 10) / 10,
          caught: agg.caught,
          lost: agg.lost,
          running: agg.running,
          rate: agg.kois ? (agg.caught / agg.kois) * 100 : 0,
          chase: median(agg.chases),
          held: median(agg.held),
          koiSplit: median(agg.koiSplits)
        });
      }
    }
  }

  if (opts.json) {
    console.log(JSON.stringify({ rowers: ROWERS, known: known, rows: rows }, null, 2));
    return;
  }

  const margins = Object.keys(tuning).length
    ? 'aux reglages demandes'
    : '6 a 14 %';
  console.log(report(rows, { runs: opts.runs, marginText: margins }));
  console.log('');
  console.log('  -- ce que l\'app sait de chacun (m/s, et son allure) --');
  for (const name of rowers) {
    const v = known[name];
    console.log('    ' + ROWERS[name].label.padEnd(20) +
      (v ? v.toFixed(2) + ' m/s   ' + fmtSplit(500 / v) : 'rien'));
  }
  console.log('');
}

if (require.main === module) main();

module.exports = { ROWERS, simulate, knownFromHistory, monteCarlo };
