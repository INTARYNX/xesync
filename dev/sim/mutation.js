'use strict';
// =====================================================================
// dev/sim/mutation.js - what the suite really catches.
//
// A defect is put into the app, one at a time, the suite is run in its
// own process, and the defect is taken out again. A defect the suite lets
// through is a hole in the suite. The report goes to dev/sim/MUTATION.json.
//
//   node dev/sim/mutation.js                 every defect of every catalogue
//   node dev/sim/mutation.js --only=ghost    the ones whose id holds a word
//   node dev/sim/mutation.js --list          the catalogue
//
// Each file is put back byte for byte after its defect has been tried,
// whatever happens. One suite at a time, never two.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(__dirname, 'mutants');

function load() {
  const out = [];
  if (!fs.existsSync(DIR)) return out;
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js')).sort()) {
    const mod = require(path.join(DIR, f));
    const list = Array.isArray(mod) ? mod : (mod.mutants || []);
    for (const m of list) out.push(Object.assign({ from: f }, m));
  }
  return out;
}

// The pure unit tests (tests/*.test.js minus sim.test.js, which only replays
// the simulation) take over when the simulation lets a defect through: a
// defect is a hole only if the whole fast suite misses it.
function runUnitTests() {
  const dir = path.join(ROOT, 'tests');
  const files = fs.readdirSync(dir)
    .filter((f) => f.endsWith('.test.js') && f !== 'sim.test.js').sort()
    .map((f) => path.join('tests', f));
  const child = spawnSync(process.execPath, ['--test'].concat(files),
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 300000 });
  if (child.status === 0) return null;
  const stdout = child.stdout || '';
  const m = /^not ok \d+ - (.*)$/m.exec(stdout);
  if (!m) return { died: true, why: (child.stderr || child.stdout || 'unit tests died').slice(0, 200) };
  return { died: false, name: m[1].trim() };
}
function runSuite(extra) {
  const argv = [path.join(__dirname, 'mutation_child.js')];
  if (extra && extra.group) argv.push('--group=' + extra.group);
  if (extra && extra.name) argv.push('--name=' + extra.name);
  const child = spawnSync(process.execPath, argv,
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  let parsed = null;
  try { parsed = JSON.parse(child.stdout); } catch (e) { /* the run died */ }
  return { status: child.status, parsed: parsed, stderr: (child.stderr || '').slice(0, 1500) };
}

async function main(argv) {
  const args = {};
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) args[m[1]] = m[2] === undefined ? true : m[2];
  }
  let list = load();
  if (args.only) list = list.filter((m) => String(m.id).indexOf(args.only) !== -1);
  if (args.from) {
    const want = String(args.from).split(',');
    list = list.filter((m) => want.indexOf(m.from) !== -1);
  }
  if (args.part) {
    const mm = /^(\d+)\/(\d+)$/.exec(String(args.part));
    if (!mm) throw new Error('--part wants k/n');
    const k = Number(mm[1]), n = Number(mm[2]);
    list = list.filter((x, i) => i % n === k);
  }
  if (args.list) {
    for (const m of list) process.stdout.write(m.id + '  ' + m.file + '\n');
    process.stdout.write(list.length + ' defects\n');
    return 0;
  }

  const report = [];
  for (const m of list) {
    const file = path.join(ROOT, m.file);
    const original = fs.readFileSync(file);
    const text = original.toString('utf8');
    const hits = m.find ? text.split(m.find).length - 1 : 0;
    if (hits !== 1) {
      report.push({ id: m.id, file: m.file, status: 'invalid', why: 'the text to change is there ' + hits + ' times' });
      process.stdout.write('  invalid       ' + m.id + ' (' + hits + ' occurrences)\n');
      continue;
    }
    fs.writeFileSync(file, text.replace(m.find, m.replace));
    let res;
    let unit = null;
    try {
      res = args['unit-only'] ? { parsed: { failed: null, ran: 0 } } : runSuite({ group: args.group, name: args.name });
      // The unit tests run while the defect is still in place, before the restore.
      if (res.parsed && !res.parsed.failed) unit = runUnitTests();
    } finally { fs.writeFileSync(file, original); }
    let status;
    let by = 'none';
    let detail = '';
    if (!res.parsed) {
      status = 'caught-by-crash'; by = 'crash';
      detail = 'the run itself died: ' + res.stderr.slice(0, 200);
    } else if (res.parsed.failed) {
      status = res.parsed.failed.threw ? 'caught-by-crash' : 'caught';
      by = res.parsed.failed.threw ? 'crash' : 'sim';
      detail = res.parsed.failed.name + ' - ' +
        String(res.parsed.failed.failures[0] || res.parsed.failed.invariants[0] || '').slice(0, 220);
    } else if (unit) {
      if (unit.died) {
        status = 'caught-by-crash'; by = 'crash';
        detail = 'the unit tests run died: ' + unit.why;
      } else {
        status = 'caught'; by = 'unit';
        detail = 'unit tests: ' + unit.name;
      }
    } else {
      status = 'escaped';
    }
    report.push({
      id: m.id, file: m.file, note: m.note || '', status: status, by: by,
      ran: res.parsed ? res.parsed.ran : null, detail: detail
    });
    process.stdout.write('  ' + status.padEnd(15) + m.id + (status === 'escaped' ? '' : '  ' + detail) + '\n');
  }

  fs.writeFileSync(args.report ? String(args.report) : path.join(__dirname, 'MUTATION.json'), JSON.stringify(report, null, 1));
  const count = (s) => report.filter((r) => r.status === s).length;
  const byUnit = report.filter((r) => r.by === 'unit').length;
  process.stdout.write('\n' + report.length + ' defects: ' + count('caught') + ' caught (' + byUnit + ' by unit tests), ' +
    count('caught-by-crash') + ' caught only by an exception, ' + count('escaped') + ' escaped, ' +
    (count('invalid') + count('runner-failed')) + ' unusable\n');
  for (const e of report.filter((r) => r.status === 'escaped')) process.stdout.write('  escaped: ' + e.id + '  (' + e.file + ')\n');
  for (const b of report.filter((r) => r.status === 'invalid')) process.stdout.write('  unusable: ' + b.id + '  ' + (b.why || '') + '\n');
  return count('escaped') || count('invalid') ? 1 : 0;
}

main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
  process.stderr.write('the mutation run itself failed: ' + String((e && e.stack) || e) + '\n');
  process.exit(2);
});
