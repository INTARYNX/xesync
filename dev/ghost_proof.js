#!/usr/bin/env node
// dev/ghost_proof.js - what the ghost does on the water, second by second.
//
// The ghost's profile is the one the app really uses: the best run of the
// demo account, fetched from the local server, turned into a profile by
// app/ghost.js. The rower is the fake rower of the debug build
// (app/debug_sim.js). The scene is app/rowing_display.js, loaded as the
// phone loads it.

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Ghost = require('../app/ghost.js');

const URL_BASE = process.env.XESYNC_URL || 'http://localhost:3001';
const USER = 'test', PASSWORD = 'test';

async function rpcAll(name, body) {
  const res = await fetch(URL_BASE + '/rpc/' + name, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const arr = JSON.parse(await res.text());
  return Array.isArray(arr) ? arr : [arr];
}
async function rpc(name, body) {
  const rows = await rpcAll(name, body);
  return rows[0];
}

// The fake rower of the debug build: the same curve, second by second.
function smoothstep(x) { return x * x * (3 - 2 * x); }
function lerp(a, b, t) { return a + (b - a) * t; }
function speedAt(t) {
  if (t < 0) return 0;
  if (t < 5) return lerp(1.2, 3.0, smoothstep(t / 5));
  if (t < 25) {
    const phase = (t - 5) / 20;
    const wobble = Math.sin(phase * Math.PI * 4) * 0.5 + Math.sin(phase * Math.PI * 7) * 0.3;
    return 3.3 + wobble * 0.15;
  }
  if (t < 30) return lerp(3.0, 0.3, smoothstep((t - 25) / 5));
  return 0;
}
function playerDistanceAt(t) {
  let d = 0;
  for (let x = 0; x < t; x += 0.02) d += speedAt(x) * 0.02;
  return d;
}

// The old rule, for the comparison: the gap squeezed towards the edge.
const OLD_LINEAR = 0.4, OLD_MAX = 0.75;
function oldOffsetFor(gapM) {
  var x = Math.abs(gapM) * 0.1;
  var room = OLD_MAX - OLD_LINEAR;
  if (x > OLD_LINEAR) x = OLD_LINEAR + room * (1 - 1 / (1 + (x - OLD_LINEAR) / room));
  return gapM < 0 ? -x : x;
}

async function main() {
  const login = await rpc('login', { username: USER, password: PASSWORD });
  if (!login || login.status !== 'success') throw new Error('login refused');
  const list = await rpcAll('list_workouts', { token: login.token });
  const rows = (list || []).filter((w) => w.distance_m > 0 && w.duration_sec > 0);
  rows.sort((a, b) => a.avg_pace_sec - b.avg_pace_sec);
  const best = rows[0];
  const got = await rpc('get_workout', { token: login.token, workout: best.workout_id });
  const samples = got.samples || (got.workout && got.workout.samples) || (got.data && got.data.samples);
  const profile = Ghost.buildProfile(samples);
  console.log('fantome : la meilleure sortie de ' + USER + ' (' + best.duration_sec + ' s, ' +
              best.distance_m + ' m, ' + best.avg_pace_sec + ' s/500 m)');
  console.log('image   : ' + profile.points.length + ' points du profil, ' + profile.duration + ' s\n');

  // The scene, loaded as the phone loads it.
  const clock = { ms: 0 };
  const sandbox = {
    window: { parent: { postMessage() {} } }, document: {},
    performance: { now: () => clock.ms },
    requestAnimationFrame() {}, cancelAnimationFrame() {}, Ghost, console
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const file = path.join(__dirname, '..', 'app', 'rowing_display.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  const scene = sandbox.RowingAnimation, internals = sandbox.RowingAnimation._internals;
  scene.setGhostProfile(profile);

  const EDGE = 1.1;   // the edge of the picture, in units from the boat
  console.log('   t   joueur   fantome    ecart   place   place   ecran   dessine');
  console.log('  (s)      (m)      (m)      (m)  (unites) (avant)  (unites)');
  for (let t = 0; t <= 60; t += 1) {
    const d = playerDistanceAt(t);
    clock.ms = t * 1000;
    scene.setConsoleSpeedAndSpm(0.5, t < 30 ? 24 : 0, d, t);
    internals.updateGhost();
    const gap = Ghost.gapMetres(profile, t, d);
    const off = internals.ghostOffset();
    const on = internals.ghostOn();
    console.log(
      String(t).padStart(4) + String(Math.round(d)).padStart(8) +
      String(Math.round(Ghost.distanceAt(profile, t))).padStart(10) +
      String(Math.round(gap)).padStart(8) +
      off.toFixed(2).padStart(9) + oldOffsetFor(gap).toFixed(2).padStart(9) +
      EDGE.toFixed(2).padStart(8) + (on ? '   oui' : '   NON - sorti de l ecran'));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
