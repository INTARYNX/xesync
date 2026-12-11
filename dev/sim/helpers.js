'use strict';
// =====================================================================
// dev/sim/helpers.js - the moves every scenario makes: log in, find
// the rower, connect, row, save. Each one goes through the app's own
// functions and its own DOM, never around them.
// =====================================================================

const assert = require('node:assert/strict');
const erg = require('./erg');

const USER = 'alice';
const PASSWORD = 'secret123';
const DEVICE_ID = 'AA:BB:CC:DD:EE:FF';
const DEVICE_NAME = 'XEBEX Air';

async function loggedIn(sim, opts) {
  opts = opts || {};
  sim.server.addUser(opts.user || USER, opts.password || PASSWORD);
  await sim.login(opts.user || USER, opts.password || PASSWORD);
  return sim.ui();
}

// From wherever the app is to the screen that waits for the first stroke.
async function connected(sim, opts) {
  opts = opts || {};
  await sim.scan();
  if (opts.devices !== false) {
    await sim.pushDevice(opts.deviceId || DEVICE_ID, opts.deviceName || DEVICE_NAME);
    if (opts.other) await sim.pushDevice('11:22:33:44:55:66', opts.other);
    await sim.pickDevice(opts.pick || 0);
  }
  await sim.advance(100);
  // A connection that did not happen must not pass silently: the bridge
  // turns any exception of its own into a failed connection, and the app
  // then goes back to the scan screen two seconds later.
  if (!sim.ui().connected) {
    throw new Error('the rower did not connect: screen=' + sim.ui().screen +
      ', label=' + sim.text('connecting-label') +
      ', errors=' + sim.errors.map((e) => e.message).join(' | '));
  }
  return sim.ui();
}

// A session from the first stroke to the last frame, at the machine's
// own rhythm. Returns the frames that were sent.
async function row(sim, opts) {
  opts = opts || {};
  let frames = erg.ergSession({
    seconds: opts.seconds === undefined ? 30 : opts.seconds,
    intervalMs: opts.intervalMs || 1000,
    effort: opts.effort,
    hr: opts.hr
  });
  if (opts.shape) frames = opts.shape(frames);
  await sim.row(frames, { seconds: opts.rowSeconds, track: opts.track });
  return frames;
}

// The whole way: logged in, connected, rowed.
async function session(sim, opts) {
  opts = opts || {};
  if (opts.login !== false) await loggedIn(sim, opts);
  if (opts.connect !== false) await connected(sim, opts);
  const frames = opts.noRow ? [] : await row(sim, opts);
  return frames;
}

// What the app saved, as the server received it.
function savedWorkouts(sim, user) {
  return sim.server.workoutsOf(user || USER);
}

function lastWorkout(sim, user) {
  const all = savedWorkouts(sim, user);
  return all[all.length - 1];
}

// The payload the session would send, taken before the save empties it.
function payloadOf(sim) {
  return sim.ctx.FtmsInternals.buildPayload();
}

function texts(sim) {
  const out = {};
  for (const el of sim.document._descendants()) {
    if (el.id) out[el.id] = el.textContent;
  }
  return out;
}

module.exports = {
  USER, PASSWORD, DEVICE_ID, DEVICE_NAME,
  loggedIn, connected, row, session, savedWorkouts, lastWorkout, payloadOf, texts,
  assert, erg
};
