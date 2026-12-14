#!/usr/bin/env node
// =====================================================================
// dev/analyze_koi.js - la difficulte d'attraper une carpe, en un fichier.
//
// Les regles de la carpe vivent dans run_score.js. Ce fichier les sort
// dans un fichier de reglages (dev/koi_params.json par defaut) et
// rejoue une seance - la vraie, ou une seance simulee - avec.
//
//   node dev/analyze_koi.js
//   node dev/analyze_koi.js --set fishMarginMin=0.10 --set fishMarginMax=0.20
//   node dev/analyze_koi.js --params mes_reglages.json
//   node dev/analyze_koi.js --capture captures/cap_20261211182439_agfq.json
//   node dev/analyze_koi.js --capture-latest --known-speed 3.44
//   node dev/analyze_koi.js --json
//
//   node dev/analyze_koi.js --sweep fishMarginMin=0.06,0.10,0.14
//   node dev/analyze_koi.js --sweep fishMarginMin=0.06,0.10 --sweep fishStartGapM=12,20
//   node dev/analyze_koi.js --write                  les reglages dans le jeu
//   node dev/analyze_koi.js --check-defaults         le fichier reproduit-il le jeu ?
//
// L'analyse passe par le vrai code de jeu (run_score.js) : les regles
// sont les siennes, seul le reglage change.
//
// --known-speed est la vitesse moyenne que l'app a du rameur (la somme
// des distances de ses courses sur la somme de leurs durees, voir
// knownSpeedFrom dans controller.js). Sans elle, le jeu prend la
// moyenne de la seance.
//
// Pour la difficulte vue de rameurs reels (allures Concept2, fatigue,
// pauses, poussee bornee), voir dev/koi_rowers.js.
// =====================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const RunScore = require(path.join(ROOT, 'app', 'run_score.js'));
const sim = require(path.join(ROOT, 'dev', 'sim_session.js'));

const DEFAULT_PARAMS_FILE = path.join(__dirname, 'koi_params.json');
const INTERNALS = RunScore._internals;

// -- what each parameter means, in the words of the game --------------

const DOC = {
  fishStartGapM: "distance a laquelle elle sort (m)",
  fishGapM: "sa station : ou elle entre dans l'ecran (m)",
  fishMarginMin: 'le moins qu elle nage sous sa vitesse moyenne (fraction)',
  fishMarginMax: 'le plus qu elle nage sous sa vitesse moyenne (fraction)',
  fishTiredShare: 'sous cette part de sa moyenne, il est clairement fatigue',
  fishTiredWindowS: 'la fenetre sur laquelle on lit sa fatigue (s)',
  fishTiredMargin: 'ce qu elle retire en plus quand il est fatigue (fraction)',
  fishTiredEaseS: 'le temps qu elle met a ralentir (s)',
  fishEscapeRatio: "a quel point elle s'eloigne avant d'etre perdue (x sa distance de depart)",
  fishChaseMaxS: "duree max d'une chasse (s)",
  fishPauseS: 'la pause entre deux carpes (s)',
  fishBonus: 'ce que vaut une carpe pechee (avant la chaine)',
  fishMinMs: 'en dessous de cette vitesse, le rameur ne rame pas (m/s)',
  fishFirstS: "elle ne sort pas avant (s)",
  gapSmoothS: 'lissage de la distance (s)'
};

// The values the game runs with, straight from run_score.js.
function gameDefaults() {
  return {
    fishStartGapM: INTERNALS.FISH_START_GAP_M,
    fishGapM: INTERNALS.FISH_GAP_M,
    fishMarginMin: INTERNALS.FISH_MARGIN_MIN,
    fishMarginMax: INTERNALS.FISH_MARGIN_MAX,
    fishTiredShare: INTERNALS.FISH_TIRED_SHARE,
    fishTiredWindowS: INTERNALS.FISH_TIRED_WINDOW_S,
    fishTiredMargin: INTERNALS.FISH_TIRED_MARGIN,
    fishTiredEaseS: INTERNALS.FISH_TIRED_EASE_S,
    fishEscapeRatio: INTERNALS.FISH_ESCAPE_RATIO,
    fishChaseMaxS: INTERNALS.FISH_CHASE_MAX_S,
    fishPauseS: INTERNALS.FISH_PAUSE_S,
    fishBonus: INTERNALS.FISH_BONUS,
    fishMinMs: INTERNALS.FISH_MIN_MS,
    fishFirstS: INTERNALS.FISH_FIRST_S,
    gapSmoothS: INTERNALS.GAP_SMOOTH_S
  };
}

// -- the parameters ---------------------------------------------------

function readParamsFile(file) {
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error('! ' + file + ' : ' + e.message);
    process.exit(1);
  }
  const src = (json && (json.params || json._params)) || json || {};
  const out = {};
  for (const key of Object.keys(src)) {
    if (key.charAt(0) === '_') continue;
    const value = src[key];
    if (typeof value !== 'number' || !isFinite(value)) {
      console.error('! ' + file + ' : ' + key + " n'est pas un nombre");
      process.exit(1);
    }
    out[key] = value;
  }
  return out;
}

function applyOverrides(params, overrides) {
  const out = Object.assign({}, params);
  for (const pair of overrides) {
    const eq = pair.indexOf('=');
    if (eq < 0) {
      console.error('! --set attend nom=valeur, pas : ' + pair);
      process.exit(1);
    }
    const name = pair.slice(0, eq).trim();
    const raw = pair.slice(eq + 1).trim();
    const value = Number(raw);
    if (!isFinite(value)) {
      console.error('! ' + name + " n'est pas un nombre : " + raw);
      process.exit(1);
    }
    if (!Object.prototype.hasOwnProperty.call(DOC, name)) {
      console.error('! parametre inconnu : ' + name);
      console.error('  (ceux qui existent : ' + Object.keys(DOC).join(', ') + ')');
      process.exit(1);
    }
    out[name] = value;
  }
  return out;
}

// The last real session the phone sent.
function latestCapture() {
  const dir = path.join(ROOT, 'captures');
  let files = [];
  try { files = fs.readdirSync(dir); } catch (e) { files = []; }
  const caps = files.filter((f) => /^cap_\d{14}_/.test(f)).sort();
  if (!caps.length) {
    console.error('! aucune capture dans captures/ (nommes cap_AAAAMMJJHHMMSS_xxx.json)');
    process.exit(1);
  }
  return path.join(dir, caps[caps.length - 1]);
}

// -- the session ------------------------------------------------------

// A real capture from the phone: the FTMS frames, rebased like the app
// does them, and the moments the app paused the session (a paused
// session has no clock, and the koi lets go).
function sessionFromCapture(file) {
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  const start = (cap.events || []).find((e) => e[1] === 'session_start');
  if (!start) throw new Error(file + ' : pas de session_start');
  const t0 = start[0];

  function parse(csv) {
    const b = csv.split(',').map((s) => parseInt(s, 10));
    return {
      spm: b[2] * 0.5,
      strokes: b[4] * 255 + b[3],
      distance: b[6] * 255 + b[5],
      watts: b[11] * 255 + b[10]
    };
  }

  const frames = (cap.frames || [])
    .filter((f) => typeof f[1] === 'string' && f[1].indexOf(',') > 0)
    .map((f) => ({ at: f[0], p: parse(f[1]) }))
    .filter((f) => f.at >= t0);
  if (!frames.length) throw new Error(file + ' : aucune trame FTMS');

  const base = frames[0].p.distance;
  const samples = frames.map((f) => ({
    time: Math.round(((f.at - t0) / 1000) * 10) / 10,
    distance: f.p.distance - base,
    strokes: f.p.strokes,
    spm: f.p.spm,
    watts: f.p.watts
  }));

  // What the app did to the session, in order: a pause lets the koi go and
  // stops the clock, a resume starts it again, a leave ends it.
  const control = (cap.events || [])
    .filter((e) => e[1] === 'pause' || e[1] === 'resume' || e[1] === 'leave')
    .map((e) => ({ t: Math.round(((e[0] - t0) / 1000) * 10) / 10, type: e[1] }))
    .filter((c) => c.t >= 0)
    .sort((a, b) => a.t - b.t);

  return {
    samples,
    control,
    label: path.basename(file) + ' (capture reelle, ' +
      Math.round((frames[frames.length - 1].at - t0) / 1000) + ' s)'
  };
}

// -- the replay -------------------------------------------------------

function seededRandom(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// The draw of her margin is seeded, so two analyses are comparable.
function replay(session, tuning, seed, knownSpeed) {
  const state = RunScore.createRun(tuning || {});
  if (knownSpeed) RunScore.setKnownSpeed(state, knownSpeed);
  const rand = seededRandom(seed);
  const saved = Math.random;
  Math.random = rand;

  const kois = [];
  const trace = [];
  let current = null;
  let seen = 0;
  let chaseStartD = null;
  const control = session.control || [];
  let ci = 0;
  let paused = false;
  let stopped = false;

  // The koi's events are in state.events, not in what tick() returns: a
  // koi that surfaces or lands in the same second as a chain event would
  // be lost otherwise.
  function readEvents() {
    for (; seen < state.events.length; seen++) {
      const e = state.events[seen];
      if (!e.type || e.type.indexOf('fish_') !== 0) continue;
      if (e.type === 'fish_appeared') {
        current = {
          appeared: e.t,
          speed: e.speed,
          margin: state.fish.margin,
          // What she swims from: the speed the app has of him.
          base: state.fish.margin < 1 ? e.speed / (1 - state.fish.margin) : null,
          startGap: state.fish.startGap,
          ended: null,
          outcome: null
        };
        kois.push(current);
        chaseStartD = state.lastDistance;
      } else if (current && !current.outcome) {
        current.ended = e.t;
        current.outcome = e.type === 'fish_landed' ? 'caught' : 'lost';
        current.chaseS = e.t - current.appeared;
        const dd = (state.lastDistance || 0) - (chaseStartD || 0);
        current.rowerSpeed = current.chaseS > 0 ? dd / current.chaseS : null;
        current = null;
      }
    }
  }

  try {
    for (const s of session.samples) {
      if (stopped) break;
      const t = s.time;
      while (ci < control.length && control[ci].t <= t) {
        const c = control[ci++];
        if (c.type === 'pause') { RunScore.release(state); paused = true; }
        else if (c.type === 'resume') { paused = false; }
        else if (c.type === 'leave') { stopped = true; }
        readEvents();
      }
      if (stopped || paused) continue;
      RunScore.tick(state, {
        activeSeconds: t,
        distance: s.distance || 0,
        strokes: s.strokes || 0,
        spm: s.spm || 0,
        watts: s.watts || 0
      });
      readEvents();
      if (state.fish.present) trace.push({ t: t, gap: state.fish.gap, d: state.lastDistance });
    }
  } finally {
    Math.random = saved;
  }

  return { state: state, kois: kois, trace: trace, summary: RunScore.summarize(state) };
}

// -- the report -------------------------------------------------------

function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function fmt(v, d) {
  if (v === null || v === undefined || !isFinite(v)) return '  -  ';
  return v.toFixed(d === undefined ? 1 : d);
}

function fmtSplit(v) {
  if (!v || !isFinite(v) || v <= 0) return ' -:--';
  const total = Math.round(500 / v);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function report(result, ctx) {
  const kois = result.kois;
  const caught = kois.filter((k) => k.outcome === 'caught');
  const lost = kois.filter((k) => k.outcome === 'lost');
  const running = kois.filter((k) => !k.outcome);
  const chases = caught.map((k) => k.chaseS);

  const lines = [];
  lines.push('');
  lines.push('-- la carpe : ' + ctx.source + ' ' + '-'.repeat(Math.max(0, 40 - ctx.source.length)));
  lines.push('  reglages      ' + ctx.paramsFile + (ctx.overridden.length ? ' (+ ' + ctx.overridden.length + ' modifies)' : ''));
  lines.push('  duree         ' + fmt(ctx.duration, 0) + ' s');
  lines.push('  sa vitesse    ' + (ctx.knownSpeed
    ? ctx.knownSpeed.toFixed(2) + ' m/s  (' + fmtSplit(ctx.knownSpeed) + ' /500 m)'
    : 'celle de la seance'));

  lines.push('');
  lines.push('  carpes apparues   ' + kois.length +
    (caught.length + lost.length ? '   (' + caught.length + ' pechees, ' + lost.length + ' perdues' +
      (running.length ? ', ' + running.length + ' en cours' : '') + ')' : ''));
  if (kois.length) {
    lines.push('  taux de reussite  ' + fmt((caught.length / kois.length) * 100, 0) + ' %');
  }
  lines.push('  temps de chasse   ' +
    (chases.length
      ? 'mediane ' + fmt(median(chases), 0) + ' s, de ' + fmt(Math.min(...chases), 0) +
        ' a ' + fmt(Math.max(...chases), 0) + ' s'
      : 'aucune carpe pechee'));

  if (kois.length) {
    lines.push('');
    lines.push('   #    depart   marge     elle    base     lui   fin');
    lines.push('                   (%)   (m/s)   (m/s)   (m/s)');
    kois.forEach((k, i) => {
      lines.push('  ' + String(i + 1).padStart(2) + '   ' +
        String(fmt(k.startGap, 1) + ' m').padStart(8) +
        String(fmt(k.margin * 100, 1) + ' %').padStart(8) +
        String(fmt(k.speed, 2)).padStart(8) +
        String(fmt(k.base, 2)).padStart(8) +
        String(fmt(k.rowerSpeed, 2)).padStart(8) +
        String(k.outcome === 'caught' ? 'pechee a ' + fmt(k.ended, 0) + ' s'
          : k.outcome === 'lost' ? 'perdue a ' + fmt(k.ended, 0) + ' s'
            : 'en cours').padStart(16));
    });
    lines.push('    elle : sa vitesse.  base : la vitesse que l app a de lui.');
    lines.push('    lui : la vitesse qu il a vraiment tenue pendant la chasse.');
  }

  lines.push('');
  lines.push('  -- les reglages utilises --');
  for (const name of Object.keys(ctx.params)) {
    const v = ctx.params[name];
    const isDefault = ctx.defaults[name] !== undefined &&
      Math.abs(ctx.defaults[name] - v) < 1e-12;
    lines.push('    ' + name.padEnd(18) + String(v).padStart(8) +
      (isDefault ? '   (comme le jeu)' : '   (le jeu : ' + ctx.defaults[name] + ')'));
  }

  return lines.join('\n');
}

// -- writing the settings into the game -------------------------------

const CONSTANTS = {
  fishStartGapM: 'FISH_START_GAP_M',
  fishGapM: 'FISH_GAP_M',
  fishMarginMin: 'FISH_MARGIN_MIN',
  fishMarginMax: 'FISH_MARGIN_MAX',
  fishTiredShare: 'FISH_TIRED_SHARE',
  fishTiredWindowS: 'FISH_TIRED_WINDOW_S',
  fishTiredMargin: 'FISH_TIRED_MARGIN',
  fishTiredEaseS: 'FISH_TIRED_EASE_S',
  fishEscapeRatio: 'FISH_ESCAPE_RATIO',
  fishChaseMaxS: 'FISH_CHASE_MAX_S',
  fishPauseS: 'FISH_PAUSE_S',
  fishBonus: 'FISH_BONUS',
  fishMinMs: 'FISH_MIN_MS',
  fishFirstS: 'FISH_FIRST_S',
  gapSmoothS: 'GAP_SMOOTH_S'
};

function writeIntoGame(file, params) {
  let src = fs.readFileSync(file, 'utf8');
  const changed = [];
  for (const name of Object.keys(CONSTANTS)) {
    if (params[name] === undefined) continue;
    const constName = CONSTANTS[name];
    const re = new RegExp('(var\\s+' + constName + '\\s*=\\s*)([-0-9.]+)(;)', 'm');
    const m = src.match(re);
    if (!m) {
      console.error('! ' + constName + ' : introuvable dans ' + file);
      process.exit(1);
    }
    const value = params[name];
    if (Number(m[2]) === value) continue;
    const decimals = m[2].indexOf('.') >= 0 ? (m[2].split('.')[1] || '').length : 0;
    const text = decimals ? value.toFixed(decimals) : String(value);
    src = src.replace(re, '$1' + text + '$3');
    changed.push('  ' + constName.padEnd(20) + m[2] + '  ->  ' + text);
  }
  if (!changed.length) {
    console.log('\n  le jeu tourne deja avec ces reglages.');
    return changed;
  }
  fs.writeFileSync(file, src, 'utf8');
  console.log('\n  ecrit dans ' + path.relative(ROOT, file) + ' :');
  console.log(changed.join('\n'));
  console.log('\n  (les tests tournent avec : node --test "tests/*.test.js")');
  return changed;
}

// -- the comparison ---------------------------------------------------

function parseSweeps(sweeps) {
  const axes = [];
  for (const pair of sweeps) {
    const eq = pair.indexOf('=');
    if (eq < 0) {
      console.error('! --sweep attend nom=v1,v2,v3, pas : ' + pair);
      process.exit(1);
    }
    const name = pair.slice(0, eq).trim();
    if (!Object.prototype.hasOwnProperty.call(DOC, name)) {
      console.error('! parametre inconnu : ' + name);
      console.error('  (ceux qui existent : ' + Object.keys(DOC).join(', ') + ')');
      process.exit(1);
    }
    const values = pair.slice(eq + 1).split(',').map((v) => Number(v.trim()));
    if (!values.length || !values.every((v) => isFinite(v))) {
      console.error('! ' + name + ' : les valeurs doivent etre des nombres');
      process.exit(1);
    }
    axes.push({ name: name, values: values });
  }
  return axes;
}

function combinations(axes) {
  let out = [{}];
  for (const axis of axes) {
    const next = [];
    for (const base of out) {
      for (const v of axis.values) {
        const one = Object.assign({}, base);
        one[axis.name] = v;
        next.push(one);
      }
    }
    out = next;
  }
  return out;
}

function sweepReport(rows) {
  const lines = [];
  lines.push('');
  lines.push('-- la carpe : comparaison des reglages ' + '-'.repeat(18));
  lines.push('');
  lines.push('  ' + 'reglages'.padEnd(34) + 'carpes  pechees  perdues  en cours  taux  chasse');
  for (const r of rows) {
    lines.push('  ' + r.label.padEnd(34) +
      String(r.kois).padStart(6) +
      String(r.caught).padStart(9) +
      String(r.lost).padStart(8) +
      String(r.running).padStart(9) +
      String(fmt(r.rate, 0) + ' %').padStart(6) +
      String(fmt(r.chase, 0) + ' s').padStart(8));
  }
  lines.push('');
  lines.push('  "chasse" : le temps median pour pecher une carpe.');
  return lines.join('\n');
}

// -- main -------------------------------------------------------------

function main() {
  const argv = process.argv.slice(2);
  const opts = {
    paramsFile: DEFAULT_PARAMS_FILE,
    overrides: [],
    sweeps: [],
    capture: null,
    profile: 'erg',
    noise: 0.8,
    rho: 0.6,
    seed: 20261119,
    knownSpeed: null,
    json: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--params') opts.paramsFile = path.resolve(process.cwd(), argv[++i]);
    else if (arg === '--set') opts.overrides.push(argv[++i]);
    else if (arg === '--sweep') opts.sweeps.push(argv[++i]);
    else if (arg === '--capture') opts.capture = argv[++i];
    else if (arg === '--capture-latest') opts.captureLatest = true;
    else if (arg === '--known-speed') opts.knownSpeed = parseFloat(argv[++i]);
    else if (arg === '--profile') opts.profile = argv[++i];
    else if (arg === '--noise') opts.noise = parseFloat(argv[++i]);
    else if (arg === '--rho') opts.rho = parseFloat(argv[++i]);
    else if (arg === '--seed') opts.seed = parseInt(argv[++i], 10);
    else if (arg === '--trace') opts.trace = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--check-defaults') opts.checkDefaults = true;
    else if (arg === '--write') opts.write = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('usage: node dev/analyze_koi.js [--params fichier.json] [--set nom=valeur]...');
      console.log('       [--sweep nom=v1,v2,v3]... [--capture captures/xxx.json]');
      console.log('       [--capture-latest] [--known-speed 3.44]');
      console.log('       [--profile erg|steady|sprint|short] [--noise 0.8] [--rho 0.6]');
      console.log('       [--seed 20261119] [--json] [--check-defaults] [--write]');
      console.log('');
      console.log('  --sweep peut se repeter : deux balayages font le produit cartesien.');
      return;
    } else {
      console.error('! option inconnue : ' + arg);
      process.exit(1);
    }
  }

  const defaults = gameDefaults();
  const fileParams = readParamsFile(opts.paramsFile);
  const params = applyOverrides(fileParams, opts.overrides);
  for (const key of Object.keys(defaults)) {
    if (params[key] === undefined) params[key] = defaults[key];
  }

  if (opts.write) {
    writeIntoGame(path.join(ROOT, 'app', 'run_score.js'), params);
    return;
  }

  let session;
  let source;
  if (opts.capture || opts.captureLatest) {
    const file = opts.capture || latestCapture();
    session = sessionFromCapture(file);
    source = session.label;
  } else {
    const built = sim.buildSession({
      profile: opts.profile, noise: opts.noise, rho: opts.rho, seed: opts.seed
    });
    session = { samples: built.samples.map((s) => ({
      time: s[0], distance: s[1], strokes: s[2], spm: s[3], watts: s[4]
    })), control: [] };
    source = 'seance simulee "' + opts.profile + '" (sigma ' + opts.noise + ', rho ' + opts.rho + ')';
  }

  if (opts.checkDefaults) {
    const asGame = replay(session, {}, opts.seed, opts.knownSpeed);
    const asFile = replay(session, params, opts.seed, opts.knownSpeed);
    const same = JSON.stringify(asGame.kois) === JSON.stringify(asFile.kois) &&
      asGame.summary.score === asFile.summary.score;
    console.log('\n  le jeu (sans reglages) et le fichier de reglages donnent : ' +
      (same ? 'la MEME course' : 'des courses DIFFERENTES'));
    console.log('  score  jeu ' + asGame.summary.score + '   fichier ' + asFile.summary.score +
      '   carpes ' + asGame.kois.length + ' / ' + asFile.kois.length);
    process.exit(same ? 0 : 1);
  }

  if (opts.trace) {
    const res = replay(session, params, opts.seed, opts.knownSpeed);
    console.log('\n  t (s)   distance (m)   ecart carpe (m)');
    for (const p of res.trace) {
      console.log('  ' + p.t.toFixed(1).padStart(6) + String(p.d).padStart(14) + p.gap.toFixed(1).padStart(17));
    }
    return;
  }

  if (opts.sweeps.length) {
    const axes = parseSweeps(opts.sweeps);
    const combos = combinations(axes);
    if (combos.length > 60) {
      console.error('! ' + combos.length + ' combinaisons : trop pour etre lisible.');
      process.exit(1);
    }
    const rows = combos.map((combo) => {
      const over = Object.keys(combo).map((k) => k + '=' + combo[k]);
      const p = applyOverrides(params, over);
      const res = replay(session, p, opts.seed, opts.knownSpeed);
      const caught = res.kois.filter((k) => k.outcome === 'caught');
      const lost = res.kois.filter((k) => k.outcome === 'lost');
      const running = res.kois.filter((k) => !k.outcome);
      const chases = caught.map((k) => k.chaseS);
      return {
        label: over.join(' '),
        kois: res.kois.length,
        caught: caught.length,
        lost: lost.length,
        running: running.length,
        rate: res.kois.length ? (caught.length / res.kois.length) * 100 : 0,
        chase: chases.length ? median(chases) : null
      };
    });
    console.log(sweepReport(rows));
    return;
  }

  const result = replay(session, params, opts.seed, opts.knownSpeed);

  const ctx = {
    source,
    paramsFile: path.relative(ROOT, opts.paramsFile) || opts.paramsFile,
    overridden: opts.overrides,
    duration: session.samples[session.samples.length - 1].time,
    knownSpeed: opts.knownSpeed,
    params,
    defaults
  };

  if (opts.json) {
    console.log(JSON.stringify({
      source, params, defaults,
      kois: result.kois,
      summary: result.summary
    }, null, 2));
    return;
  }

  console.log(report(result, ctx));
}

if (require.main === module) main();

module.exports = { gameDefaults, readParamsFile, applyOverrides, replay, sessionFromCapture };
