'use strict';
// =====================================================================
// tests/sim.test.js - every scenario of dev/sim/scenarios, as a test.
//
// The simulation boots the real application (every module the phone
// runs) in Node, with the world around it replaced. One test per
// scenario, one after the other, never in parallel.
//
//   node --test tests/sim.test.js
//   node dev/sim/run.js --coverage        (what the run really covered)
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScenarios, runOne } = require('../dev/sim/run');

const scenarios = loadScenarios();

test('the simulation has scenarios', () => {
  assert.ok(scenarios.length > 0, 'dev/sim/scenarios holds no scenario');
});

for (const scn of scenarios) {
  test(scn.name, async () => {
    const r = await runOne(scn);
    const lines = [];
    for (const f of r.failures) lines.push('  - ' + f);
    for (const i of r.invariants) lines.push('  ! ' + i);
    assert.ok(r.ok, r.name + ' failed\n' + lines.join('\n'));
  });
}
