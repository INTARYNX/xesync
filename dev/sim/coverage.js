'use strict';
// =====================================================================
// dev/sim/coverage.js - what the scenarios really ran.
//
// V8's precise coverage: every line of every module of the app that a
// scenario executed, and every line none did. The scripts are loaded
// with vm, so they are ordinary scripts of this isolate and the
// profiler sees them.
//
// The counters are read and emptied after every scenario, and kept in
// one accumulator: reading them once at the end of a whole run fills the
// heap. The accumulator holds one byte per unit of source, so it is
// small whatever the number of scenarios.
//
// Every boot compiles a module again: the profiler hands back one entry
// per compilation, so the entries of one file are merged here - a line
// counts as run when any scenario ran it.
//
//   node dev/sim/run.js --coverage
//
// writes dev/sim/coverage.json and dev/sim/COVERAGE.md.
// =====================================================================

const inspector = require('node:inspector');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT_JSON = path.join(__dirname, 'coverage.json');
const OUT_MD = path.join(__dirname, 'COVERAGE.md');
const SKIP = ['dev/sim', 'tests/', 'node_modules', 'dev/'];
const IMPORT_LINE = /^import .*;\r?$/;

function start() {
  const session = new inspector.Session();
  session.connect();
  const post = (method, params) => new Promise((res, rej) => {
    session.post(method, params || {}, (e, r) => (e ? rej(e) : res(r)));
  });
  const ready = post('Profiler.enable')
    .then(() => post('Profiler.startPreciseCoverage', { callCount: true, detailed: true }));
  const groups = new Map();
  let taken = 0;
  return {
    ready: ready,
    groups: groups,
    // Read the counters now and empty them: V8 keeps a count per block
    // of every script compiled since the last read.
    async tick() {
      await ready;
      const r = await post('Profiler.takePreciseCoverage', {});
      taken++;
      fold(groups, r.result || []);
      return taken;
    },
    async stop() {
      await ready;
      await this.tick();
      session.disconnect();
      return report(groups);
    }
  };
}

// The texts the profiler may have counted for a file, with the file line
// each of their lines comes from. V8 counts the UTF-16 units of the text
// it was given: the file as it is, with its line endings normalised, or -
// for the Capacitor bridge, whose imports world.js takes out as esbuild
// does - without those import lines.
function candidates(file) {
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return []; }
  const out = [{ text: raw, map: null }];
  const lf = raw.replace(/\r\n/g, '\n');
  if (lf !== raw) out.push({ text: lf, map: null });
  for (const base of [raw, lf]) {
    const lines = base.split('\n');
    const kept = [];
    const map = [];
    let dropped = false;
    for (let i = 0; i < lines.length; i++) {
      if (IMPORT_LINE.test(lines[i])) { dropped = true; continue; }
      kept.push(lines[i]);
      map.push(i + 1);
    }
    if (dropped) out.push({ text: kept.join('\n'), map: map });
  }
  return out;
}

function bestSource(file, end) {
  const all = candidates(file);
  let best = null;
  let bestGap = Infinity;
  for (const c of all) {
    const gap = Math.abs(c.text.length - end);
    if (gap < bestGap) { best = c; bestGap = gap; }
  }
  return best || { text: '', map: null };
}

function compress(lines) {
  const out = [];
  let start = null;
  let prev = null;
  for (const n of lines) {
    if (start === null) { start = n; prev = n; continue; }
    if (n === prev + 1) { prev = n; continue; }
    out.push(start === prev ? String(start) : start + '-' + prev);
    start = n; prev = n;
  }
  if (start !== null) out.push(start === prev ? String(start) : start + '-' + prev);
  return out;
}

// One group per file and per size of source: the same module compiled
// again gives the same size, a module whose source was patched (the
// config of a scenario) gives another.
function fold(groups, results) {
  for (const script of results) {
    if (!script.url) continue;
    // V8 reports a file URL: file:///D:/... - the path is what is wanted.
    let url = script.url;
    if (url.indexOf('file:///') === 0) url = decodeURIComponent(url.slice(8));
    const file = path.normalize(url);
    if (file.indexOf(ROOT) !== 0) continue;
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (SKIP.some((p) => rel.indexOf(p) === 0)) continue;
    const ranges = [];
    for (const fn of script.functions) for (const rg of fn.ranges) ranges.push(rg);
    if (!ranges.length) continue;
    let end = 0;
    for (const rg of ranges) if (rg.endOffset > end) end = rg.endOffset;
    if (!end) continue;

    const marks = new Uint8Array(end + 1);
    // The outermost range first, the more precise ones over it.
    ranges.sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
    for (const rg of ranges) marks.fill(rg.count > 0 ? 1 : 0, rg.startOffset, Math.min(end, rg.endOffset));

    const key = rel + '|' + end;
    const known = groups.get(key);
    if (!known) groups.set(key, { file: rel, path: file, bytes: end, marks: marks });
    else for (let i = 0; i <= end; i++) if (marks[i]) known.marks[i] = 1;
  }
  return groups;
}

function report(groups) {
  // The largest source of a file is the one it is judged on; the others
  // are the patched copies a scenario asked for.
  const byFile = new Map();
  for (const g of groups.values()) {
    const list = byFile.get(g.file) || [];
    list.push(g);
    byFile.set(g.file, list);
  }

  const files = [];
  for (const [rel, list] of byFile) {
    list.sort((a, b) => b.bytes - a.bytes);
    const g = list[0];
    const marks = g.marks;
    const end = g.bytes;
    let covered = 0;
    for (let i = 0; i < end; i++) covered += marks[i];

    // An inline block of a page has no file of its own: its size is counted,
    // its lines are not mapped.
    const inline = rel.indexOf('#inline') !== -1;
    const src = inline ? { text: '', map: null } : bestSource(g.path, end);
    const lines = src.text.split('\n');
    const uncovered = [];
    let offset = 0;
    for (let n = 0; n < lines.length; n++) {
      const from = offset;
      const to = offset + lines[n].length;
      let miss = 0;
      for (let i = from; i < to && i < end; i++) if (!marks[i]) miss++;
      if (miss > 0 && to > from) uncovered.push(src.map ? src.map[n] : n + 1);
      offset = to + 1;
    }

    files.push({
      file: rel,
      bytes: end,
      covered: covered,
      percent: Math.round((covered / end) * 1000) / 10,
      uncoveredLines: uncovered.length,
      uncovered: compress(uncovered),
      variants: list.length
    });
  }

  files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  let bytes = 0;
  let hit = 0;
  for (const f of files) { bytes += f.bytes; hit += f.covered; }
  return {
    files: files,
    total: { bytes: bytes, covered: hit, percent: bytes ? Math.round((hit / bytes) * 1000) / 10 : 0 }
  };
}

// A part of a run: the covered stretches of each group, as text.
function save(groups, file) {
  const out = [];
  for (const [key, g] of groups) {
    const ranges = [];
    let from = -1;
    for (let i = 0; i <= g.bytes; i++) {
      const on = i < g.bytes && g.marks[i] === 1;
      if (on && from < 0) from = i;
      if (!on && from >= 0) { ranges.push([from, i]); from = -1; }
    }
    out.push({ key: key, file: g.file, path: g.path, bytes: g.bytes, ranges: ranges });
  }
  fs.writeFileSync(file, JSON.stringify({ groups: out }));
}

function load(file, groups) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const g of data.groups || []) {
    const marks = new Uint8Array(g.bytes + 1);
    for (const r of g.ranges) marks.fill(1, r[0], r[1]);
    const known = groups.get(g.key);
    if (!known) groups.set(g.key, { file: g.file, path: g.path, bytes: g.bytes, marks: marks });
    else for (let i = 0; i <= g.bytes; i++) if (marks[i]) known.marks[i] = 1;
  }
  return groups;
}

function write(rep) {
  fs.writeFileSync(OUT_JSON, JSON.stringify(rep, null, 1) + '\n');
  const rows = rep.files.map((f) => '| ' + f.file + ' | ' + f.percent.toFixed(1) + ' % | ' + f.uncoveredLines + ' | ' + (f.uncovered.length ? f.uncovered.join(', ') : '-') + ' |');
  const md = [
    '# Couverture mesuree des modules de l application',
    '',
    'Mesuree par V8 pendant une execution complete des scenarios',
    '(node dev/sim/run.js --coverage). Les lignes comptees sont celles du',
    'code reellement execute, pas une declaration d intention. Un module',
    'compile a chaque demarrage, les executions de tous les scenarios sont',
    'fusionnees : une ligne compte comme executee si un scenario l a executee.',
    '',
    'Total : ' + rep.total.percent.toFixed(1) + ' % (' + rep.total.covered + ' / ' + rep.total.bytes + ' unites).',
    '',
    '| module | couvert | lignes non couvertes | ou (numeros de ligne) |',
    '| --- | --- | --- | --- |',
    ...rows,
    ''
  ].join('\n');
  fs.writeFileSync(OUT_MD, md);
}

function print(rep) {
  const rows = rep.files.slice().sort((a, b) => a.percent - b.percent);
  for (const f of rows) {
    process.stdout.write('  ' + f.percent.toFixed(1).padStart(5) + ' %  ' + f.file +
      (f.uncoveredLines ? '   (' + f.uncoveredLines + ' lines never run)' : '') + '\n');
  }
  process.stdout.write('  total ' + rep.total.percent.toFixed(1) + ' %\n');
}

module.exports = { start, fold, report, save, load, write, print, OUT_JSON, OUT_MD };
