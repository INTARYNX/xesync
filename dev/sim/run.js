'use strict';
// =====================================================================
// dev/sim/run.js - the scenario runner.
//
//   node dev/sim/run.js                  every scenario, one at a time
//   node dev/sim/run.js --group=auth     one group
//   node dev/sim/run.js --name=login     what matches a name
//   node dev/sim/run.js --list           the catalogue
//   node dev/sim/run.js --coverage       + what the run really covered
//   node dev/sim/run.js --matrix         + dev/sim/MATRIX.md
//   node dev/sim/run.js --json           the raw results
//
// A scenario file (dev/sim/scenarios/*.js) exports { group, scenarios }
// where a scenario is { name, covers, invariants, run(t) }. t boots the
// app or a page, and checks:
//
//   const sim = await t.boot({ search: '?debug=true' });
//   t.eq(sim.ui().screen, 'login', 'the login screen waits');
//
// Every check that fails is kept and reported; a scenario passes when
// no check failed, nothing threw, and the invariants hold (invariants.js).
// Scenarios run in one process, one after the other - never in parallel.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { problems } = require('./invariants');
const { boot } = require('./app');
const { bootPage } = require('./page');
const erg = require('./erg');
const helpers = require('./helpers');

const SCENARIO_DIR = path.join(__dirname, 'scenarios');

function loadScenarios(dir) {
  dir = dir || SCENARIO_DIR;
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
  for (const file of files) {
    const group = file.replace(/\.js$/, '');
    let mod;
    try { mod = require(path.join(dir, file)); }
    catch (e) {
      out.push({ name: group + '/load', group: group, file: file, covers: [], run: async () => { throw e; } });
      continue;
    }
    const list = Array.isArray(mod) ? mod : (mod.scenarios || []);
    for (const s of list) out.push(Object.assign({ group: mod.group || group, file: file }, s));
  }
  return out;
}

function show(v) {
  if (typeof v === 'string') return JSON.stringify(v.length > 120 ? v.slice(0, 120) + '...' : v);
  try { const s = JSON.stringify(v); return s && s.length > 160 ? s.slice(0, 160) + '...' : String(s); }
  catch (e) { return String(v); }
}

function makeT(scn, record) {
  const sims = [];
  const t = {
    name: scn.name,
    sims: sims,
    erg: erg,
    helpers: helpers,
    async boot(opts) { const sim = await boot(opts); sims.push(sim); return sim; },
    async page(file, opts) { const p = await bootPage(file, opts); sims.push(p); return p; },
    check(cond, msg) {
      record.checks++;
      if (!cond) record.failures.push(msg || 'a check failed');
      return !!cond;
    },
    ok(cond, msg) { return t.check(cond, msg); },
    eq(actual, expected, msg) {
      record.checks++;
      if (!Object.is(actual, expected)) {
        record.failures.push((msg || 'not equal') + ': got ' + show(actual) + ', wanted ' + show(expected));
      }
    },
    ne(actual, unexpected, msg) {
      record.checks++;
      if (Object.is(actual, unexpected)) record.failures.push((msg || 'should differ') + ': both ' + show(actual));
    },
    near(actual, expected, tol, msg) {
      record.checks++;
      if (typeof actual !== 'number' || !Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
        record.failures.push((msg || 'not near') + ': got ' + show(actual) + ', wanted ' + expected + ' +/- ' + tol);
      }
    },
    match(text, re, msg) {
      record.checks++;
      if (typeof text !== 'string' || !re.test(text)) {
        record.failures.push((msg || 'no match') + ': ' + show(text) + ' against ' + String(re));
      }
    },
    includes(haystack, needle, msg) {
      record.checks++;
      const has = typeof haystack === 'string' ? haystack.indexOf(needle) !== -1 : false;
      if (!has) record.failures.push((msg || 'not found') + ': ' + show(needle) + ' in ' + show(haystack));
    },
    excludes(haystack, needle, msg) {
      record.checks++;
      const has = typeof haystack === 'string' ? haystack.indexOf(needle) !== -1 : false;
      if (has) record.failures.push((msg || 'should not be there') + ': ' + show(needle) + ' in ' + show(haystack));
    },
    fail(msg) { record.failures.push(msg || 'failed'); },
    note(msg) { record.notes.push(msg); },
    skipInvariant(name) { record.skip.push(name); }
  };
  return t;
}

// A scenario that waits for a promise only the virtual clock can settle
// leaves the process with nothing left to do: Node would exit quietly,
// with no result at all. A real timer keeps it alive, and a real
// deadline turns the wait into a failure that says what happened.
const REAL_TIMEOUT_MS = 60000;

async function runOne(scn) {
  const record = { checks: 0, failures: [], notes: [], invariants: [], skip: [] };
  const t = makeT(scn, record);
  const started = Date.now();
  const keepAlive = setInterval(() => {}, 500);
  let deadline = null;
  const tooLong = new Promise((_, reject) => {
    deadline = setTimeout(() => reject(new Error(
      'the scenario never finished after ' + (REAL_TIMEOUT_MS / 1000) + ' s of real time: ' +
      'a promise is waiting for the virtual clock (advance it), or something loops')), REAL_TIMEOUT_MS);
  });
  try {
    await Promise.race([Promise.resolve().then(() => scn.run(t)), tooLong]);
  } catch (e) {
    record.failures.push('threw: ' + String((e && e.stack) || e));
  } finally {
    clearInterval(keepAlive);
    clearTimeout(deadline);
  }
  if (scn.invariants !== false) {
    const opts = Object.assign({}, scn.invariants || {}, { skip: record.skip.concat((scn.invariants && scn.invariants.skip) || []) });
    for (const sim of t.sims) {
      let found = [];
      try { found = problems(sim, opts); }
      catch (e) { found = ['the invariants could not be read: ' + String((e && e.message) || e)]; }
      for (const p of found) record.invariants.push(p);
    }
  }
  // A rejection nobody catches is said by the host when its queue is
  // empty: the scenario's own worlds have to be there to hear it.
  for (let i = 0; i < 3; i++) { try { await new Promise((r) => setImmediate(r)); } catch (e) { /* no host queue */ } }
  for (const sim of t.sims) { try { sim.close(); } catch (e) { /* nothing left to close */ } }
  return {
    name: scn.name,
    group: scn.group,
    file: scn.file,
    ok: record.failures.length === 0 && record.invariants.length === 0,
    ms: Date.now() - started,
    checks: record.checks,
    failures: record.failures,
    invariants: record.invariants,
    notes: record.notes
  };
}

function report(r) {
  const lines = [];
  for (const f of r.failures) lines.push('    - ' + f);
  for (const i of r.invariants) lines.push('    ! ' + i);
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = { group: null, file: null, name: null, list: false, json: false, coverage: false, matrix: false, quiet: false, part: null, out: null, covOut: null };
  for (const a of argv) {
    if (a === '--list') args.list = true;
    else if (a === '--json') args.json = true;
    else if (a === '--coverage') args.coverage = true;
    else if (a === '--matrix') args.matrix = true;
    else if (a === '--quiet') args.quiet = true;
    else if (a.indexOf('--part=') === 0) args.part = a.slice(7);
    else if (a.indexOf('--out=') === 0) args.out = a.slice(6);
    else if (a.indexOf('--cov-out=') === 0) args.covOut = a.slice(10);
    else if (a.indexOf('--group=') === 0) args.group = a.slice(8);
    else if (a.indexOf('--file=') === 0) args.file = a.slice(7);
    else if (a.indexOf('--name=') === 0) args.name = a.slice(7);
  }
  return args;
}

function writeMatrix(all) {
  const byModule = new Map();
  for (const s of all) {
    for (const c of (s.covers || [])) {
      const mod = c.split(':')[0];
      if (!byModule.has(mod)) byModule.set(mod, []);
      byModule.get(mod).push(s.name);
    }
  }
  const rows = [...byModule.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([mod, names]) => '| ' + mod + ' | ' + names.length + ' | ' + names.join(', ') + ' |');
  const md = [
    '# Matrice des scenarios',
    '',
    'Ce que chaque groupe de scenarios declare couvrir. La couverture reelle',
    'mesuree par V8 est dans COVERAGE.md (node dev/sim/run.js --coverage).',
    '',
    '| module | scenarios | lesquels |',
    '| --- | --- | --- |',
    ...rows,
    ''
  ].join('\n');
  fs.writeFileSync(path.join(__dirname, 'MATRIX.md'), md);
  return rows.length;
}

function summarise(results, elapsed, args) {
  if (args.json) {
    process.stdout.write(JSON.stringify({ results: results, ms: elapsed }, null, 1) + '\n');
    return;
  }
  const groups = new Map();
  for (const r of results) {
    if (!groups.has(r.group)) groups.set(r.group, { n: 0, failed: 0, checks: 0 });
    const g = groups.get(r.group);
    g.n++; g.checks += r.checks; if (!r.ok) g.failed++;
  }
  process.stdout.write('\n');
  for (const [name, g] of [...groups.entries()].sort()) {
    process.stdout.write('  ' + name.padEnd(18) + String(g.n).padStart(4) + ' scenarios  ' +
      String(g.checks).padStart(5) + ' checks  ' + (g.failed ? g.failed + ' FAILED' : 'all passed') + '\n');
  }
  const failed = results.filter((r) => !r.ok).length;
  process.stdout.write('\n' + results.length + ' scenarios, ' +
    results.reduce((a, r) => a + r.checks, 0) + ' checks, ' +
    failed + ' failed, ' + (elapsed / 1000).toFixed(1) + ' s\n');
  if (failed) {
    process.stdout.write('\nfailed:\n');
    for (const r of results.filter((x) => !x.ok)) process.stdout.write('  ' + r.name + '\n' + report(r) + '\n');
  }
}

// The scenarios with coverage, in parts: one process per part, one part
// after the other, then the parts are merged. Nothing runs in parallel.
const PART_SIZE = 25;

function orchestrate(list, args) {
  const cov = require('./coverage');
  const n = Math.max(1, Math.ceil(list.length / PART_SIZE));
  const dir = path.join(__dirname, '.coverage-parts');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const groups = new Map();
  const results = [];
  const started = Date.now();
  for (let k = 0; k < n; k++) {
    const base = path.join(dir, 'part-' + k);
    const argv = [__filename, '--part=' + k + '/' + n, '--out=' + base + '.json',
      '--cov-out=' + base + '.cov', '--quiet'];
    if (args.group) argv.push('--group=' + args.group);
    if (args.file) argv.push('--file=' + args.file);
    if (args.name) argv.push('--name=' + args.name);
    const child = spawnSync(process.execPath, argv, { encoding: 'utf8', maxBuffer: 1 << 26 });
    if (child.status !== 0 && child.status !== 1) {
      process.stderr.write('part ' + (k + 1) + '/' + n + ' could not run:\n' +
        (child.stderr || '') + (child.stdout || '') + String(child.error || '') + '\n');
      return 2;
    }
    let part;
    try { part = JSON.parse(fs.readFileSync(base + '.json', 'utf8')); }
    catch (e) {
      process.stderr.write('part ' + (k + 1) + '/' + n + ' gave no results: ' +
        String((e && e.message) || e) + '\n' + (child.stderr || '') + '\n');
      return 2;
    }
    for (const x of part.results) results.push(x);
    try { cov.load(base + '.cov', groups); }
    catch (e) {
      process.stderr.write('part ' + (k + 1) + '/' + n + ' gave no coverage: ' +
        String((e && e.message) || e) + '\n');
      return 2;
    }
    if (!args.json && !args.quiet) {
      process.stdout.write('  part ' + (k + 1) + '/' + n + ': ' + part.results.length + ' scenarios, ' +
        part.results.filter((x) => !x.ok).length + ' failed\n');
    }
  }
  const elapsed = Date.now() - started;
  fs.rmSync(dir, { recursive: true, force: true });
  const rep = cov.report(groups);
  cov.write(rep);
  if (!args.json) {
    process.stdout.write('\ncoverage of the app modules (V8, measured):\n');
    cov.print(rep);
  }
  summarise(results, elapsed, args);
  return results.every((r) => r.ok) ? 0 : 1;
}

async function main(argv) {
  const args = parseArgs(argv || []);
  const all = loadScenarios();
  let list = all;
  if (args.group) list = list.filter((s) => s.group === args.group);
  if (args.file) list = list.filter((s) => s.file === args.file);
  if (args.name) list = list.filter((s) => s.name.indexOf(args.name) !== -1);

  if (args.list) {
    for (const s of list) process.stdout.write(s.group + '  ' + s.name + (s.covers ? '   [' + s.covers.join(', ') + ']' : '') + '\n');
    process.stdout.write(list.length + ' scenarios\n');
    return 0;
  }
  if (args.matrix) {
    const n = writeMatrix(all);
    process.stdout.write('MATRIX.md written: ' + n + ' modules\n');
  }

  if (args.part) {
    const m = /^(\d+)\/(\d+)$/.exec(args.part);
    if (!m) throw new Error('--part wants k/n');
    const k = Number(m[1]);
    const n = Number(m[2]);
    list = list.filter((s, i) => i % n === k);
  }
  // A whole run with coverage would keep every counter of every boot in
  // memory: the scenarios are split into parts, one process each, run one
  // after the other, and their coverage is merged at the end.
  if (args.coverage && !args.part) return orchestrate(list, args);

  const coverage = (args.coverage || args.covOut) ? require('./coverage').start() : null;
  // Precise coverage counts what is compiled after it starts: it has to be
  // running before the first scenario boots the app.
  if (coverage) await coverage.ready;
  const results = [];
  const started = Date.now();
  for (const scn of list) {
    const r = await runOne(scn);
    results.push(r);
    if (coverage) await coverage.tick();
    if (!args.quiet && !args.json) {
      process.stdout.write((r.ok ? '  ok   ' : '  FAIL ') + r.name +
        '   ' + r.checks + ' checks   ' + r.ms + ' ms\n' + (r.ok ? '' : report(r) + '\n'));
    }
  }
  const elapsed = Date.now() - started;

  if (coverage) {
    const rep = await coverage.stop();
    if (args.covOut) require('./coverage').save(coverage.groups, args.covOut);
    else {
      require('./coverage').write(rep);
      if (!args.json) {
        process.stdout.write('\ncoverage of the app modules (V8, measured):\n');
        require('./coverage').print(rep);
      }
    }
  }

  if (args.out) {
    fs.writeFileSync(args.out, JSON.stringify({ results: results, ms: elapsed }));
    return results.every((r) => r.ok) ? 0 : 1;
  }
  summarise(results, elapsed, args);
  return results.every((r) => r.ok) ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    process.stderr.write('the runner itself failed: ' + String((e && e.stack) || e) + '\n');
    process.exit(2);
  });
}

module.exports = { loadScenarios, runOne, main, SCENARIO_DIR };
