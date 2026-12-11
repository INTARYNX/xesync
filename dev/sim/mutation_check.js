'use strict';
// dev/sim/mutation_check.js - are the catalogues usable?
// Each defect must change a text that is there exactly once, and the
// patched file must still parse.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(__dirname, 'mutants');

const list = [];
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js')).sort()) {
  const mod = require(path.join(DIR, f));
  for (const m of (Array.isArray(mod) ? mod : (mod.mutants || []))) list.push(Object.assign({ from: f }, m));
}

let bad = 0;
let unverifiable = 0;
for (const m of list) {
  const file = path.join(ROOT, m.file);
  if (!fs.existsSync(file)) { bad++; process.stdout.write('  missing file  ' + m.id + '  ' + m.file + '\n'); continue; }
  const text = fs.readFileSync(file, 'utf8');
  const hits = text.split(m.find).length - 1;
  if (hits !== 1) { bad++; process.stdout.write('  ' + (hits ? 'not unique   ' : 'not found    ') + m.id + '  (' + hits + ')\n'); continue; }
  if (!m.replace || m.replace === m.find) { bad++; process.stdout.write('  no change    ' + m.id + '\n'); continue; }
  try { new vm.Script(text.replace(m.find, m.replace), { filename: m.file }); }
  catch (e) {
    // A module file (import statements) cannot be parsed this way: say so
    // instead of calling the defect unusable.
    if (/import statement outside a module/.test(String(e.message))) { unverifiable++; continue; }
    bad++; process.stdout.write('  syntax       ' + m.id + '  ' + String(e.message).slice(0, 120) + '\n');
  }
}
process.stdout.write(list.length + ' defects checked, ' + bad + ' unusable, ' + unverifiable + ' in module files (parse not checked)\n');
process.exit(bad ? 1 : 0);
