'use strict';
// A first run of the whole application in the simulation: log in, scan,
// connect, row thirty seconds, save. Prints what happened.
const { boot } = require('./app');
const erg = require('./erg');

(async () => {
  const sim = await boot({ config: { captureSession: false } });
  console.log('modules loaded: ' + sim.loaded.length + ', errors: ' + sim.errors.length);
  if (sim.errors.length) console.log(JSON.stringify(sim.errors, null, 1));
  sim.server.addUser('alice', 'secret123');
  await sim.login('alice', 'secret123');
  console.log('after login  ', JSON.stringify(sim.snapshot()));
  await sim.scan();
  await sim.pushDevice('AA:BB:CC:DD', 'XEBEX Air');
  console.log('devices found: ' + sim.document.querySelectorAll('#device-list .device-item').length);
  await sim.pickDevice(0);
  console.log('after connect', JSON.stringify(sim.snapshot()));
  const frames = erg.ergSession({ seconds: 30 });
  await sim.row(frames);
  console.log('after row    ', JSON.stringify(sim.snapshot()));
  console.log('frames pushed: ' + sim.framesPushed.length + ', pictures: ' + sim.track.length);
  await sim.save();
  console.log('after save   ', JSON.stringify(sim.snapshot()));
  console.log('workouts on the server: ' + sim.server.workoutsOf('alice').length);
  console.log('errors: ' + sim.errors.length);
  if (sim.errors.length) console.log(JSON.stringify(sim.errors.slice(0, 5), null, 1));
  console.log('console errors: ' + JSON.stringify(sim.console.error.slice(0, 5)));
  console.log('console warns: ' + JSON.stringify(sim.console.warn.slice(0, 8)));
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
