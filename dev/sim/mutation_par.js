'use strict';
// =====================================================================
// dev/sim/mutation_par.js - the same measurement, several defects at once.
//
// Each worker has its own copy of the app, so two defects never touch the
// same file, and each copy runs one suite at a time.
//
//   node dev/sim/mutation_par.js             six workers
//   node dev/sim/mutation_par.js --jobs=4    four workers
//
// The copies live in .mutant-copies/ and are left there: delete them when
// the measurement is over (they are not tracked by git).
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const COPIES = path.join(ROOT, '.mutant-copies');
const SKIP = ['.git', '.worktrees', 'node_modules', '.gradle', 'build', '.platform-tools-win', '.mutant-copies'];

function copyTree(src, dst) {
  if (process.platform === 'win32') {
    const args = [src, dst, '/E', '/XD'].concat(SKIP).concat(['/NFL', '/NDL', '/NJH', '/NJS', '/NP']);
    const r = spawnSync('robocopy', args, { encoding: 'utf8' });
    if (r.error || r.status === null || r.status > 7) throw new Error('robocopy failed: ' + (r.error || r.stderr || r.status));
    return;
  }
  const r = spawnSync('cp', ['-a', src + '/.', dst], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('cp failed: ' + (r.stderr || r.status));
}

function worker(k, n, out) {
  return new Promise((resolve) => {
    const dir = path.join(COPIES, 'copy-' + k);
    const child = spawn(process.execPath, [path.join(dir, 'dev', 'sim', 'mutation.js'),
      '--part=' + k + '/' + n, '--report=' + path.join(dir, 'report.json')],
      { cwd: dir, encoding: 'utf8' });
    let text = '';
    child.stdout.on('data', (d) => { text += d; process.stdout.write(d); });
    child.stderr.on('data', (d) => { text += d; process.stderr.write(d); });
    child.on('close', (code) => {
      let report = [];
      try { report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')); } catch (e) { /* nothing */ }
      resolve({ k: k, code: code, report: report, text: text });
    });
  });
}

async function main(argv) {
  const args = {};
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) args[m[1]] = m[2] === undefined ? true : m[2];
  }
  const jobs = Math.max(1, Number(args.jobs) || 6);

  fs.mkdirSync(COPIES, { recursive: true });
  for (let k = 0; k < jobs; k++) {
    const dir = path.join(COPIES, 'copy-' + k);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    copyTree(ROOT, dir);
    process.stdout.write('copy ' + k + ' ready\n');
  }

  const started = Date.now();
  const results = await Promise.all(Array.from({ length: jobs }, (_, k) => worker(k, jobs)));
  const all = [];
  for (const r of results) for (const x of r.report) all.push(x);
  fs.writeFileSync(path.join(__dirname, 'MUTATION.json'), JSON.stringify(all, null, 1));

  const count = (s) => all.filter((r) => r.status === s).length;
  const byUnit = all.filter((r) => r.by === 'unit').length;
  process.stdout.write('\n' + all.length + ' defects in ' + ((Date.now() - started) / 1000).toFixed(0) + ' s: ' +
    count('caught') + ' caught (' + byUnit + ' by unit tests), ' + count('caught-by-crash') + ' caught only by an exception, ' +
    count('escaped') + ' escaped, ' + count('invalid') + ' unusable\n');
  for (const e of all.filter((r) => r.status === 'escaped')) process.stdout.write('  escaped: ' + e.id + '  (' + e.file + ')\n');
  for (const b of all.filter((r) => r.status === 'invalid')) process.stdout.write('  unusable: ' + b.id + '  ' + (b.why || '') + '\n');
  return count('escaped') || count('invalid') ? 1 : 0;
}

main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
  process.stderr.write('the parallel mutation run failed: ' + String((e && e.stack) || e) + '\n');
  process.exit(2);
});
