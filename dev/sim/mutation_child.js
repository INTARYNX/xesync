'use strict';
// dev/sim/mutation_child.js - one suite run for one defect, in its own
// process. It stops at the first scenario that fails: a defect is caught
// as soon as one scenario sees it.

const { loadScenarios, runOne } = require('./run');

(async function () {
  const args = {};
  for (const a of process.argv.slice(2)) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) args[m[1]] = m[2];
  }
  let list = loadScenarios();
  if (args.group) list = list.filter((s) => s.group === args.group);
  if (args.name) list = list.filter((s) => s.name.indexOf(args.name) !== -1);
  const out = { total: list.length, ran: 0, failed: null };
  for (const scn of list) {
    const r = await runOne(scn);
    out.ran++;
    if (!r.ok) {
      out.failed = {
        name: r.name, group: r.group,
        failures: r.failures.slice(0, 3),
        invariants: r.invariants.slice(0, 3),
        threw: r.failures.some((f) => f.indexOf('threw:') === 0)
      };
      break;
    }
  }
  process.stdout.write(JSON.stringify(out));
})().catch((e) => {
  process.stderr.write(String((e && e.stack) || e));
  process.exit(3);
});
