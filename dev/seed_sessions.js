#!/usr/bin/env node
// =====================================================================
// dev/seed_sessions.js - a believable training history in the local stack.
//
// The pictures the site shows are of a rower's history: totals, a list of
// sessions, a session with its charts. The debug simulator rows for 30
// seconds, which is not a training week.
//
// This writes a few real-shaped sessions through the same API the app
// uses (rpc/login, rpc/save_workout), so nothing here knows anything the
// server does not already accept. The dates are then moved back a few
// days - save_workout() dates a session when it is written, and the
// history's "this week / this month" cards need sessions spread over
// time.
//
// The shape of a session matters as much as the numbers: the site's
// detail page draws the pace and the watts of the whole session, and a
// curve that looks like a formula gives the game away. So a session here
// is a warm-up that takes five minutes, a long middle with a few pieces
// in it, and a cool-down that eases off - and the wander in between is
// noise, not a wave: nothing repeats on a period a chart can show.
//
// Local stack only: it talks to the dev PostgREST and to the dev
// database's container.
//
//   node dev/seed_sessions.js                 # seed the local stack
//   node dev/seed_sessions.js --reset         # replace the seeded sessions
//   node dev/seed_sessions.js --url http://localhost:3001
// =====================================================================

'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return (v && !v.startsWith('--')) ? v : true;
}
const has = (name) => process.argv.includes('--' + name);

const URL_BASE  = String(arg('url', 'http://localhost:3001'));
const USER      = String(arg('user', 'test'));
const PASSWORD  = String(arg('password', 'test'));
const CONTAINER = String(arg('container', 'dev-db-1'));
const RESET     = has('reset');

const log = (m) => console.log('[seed] ' + m);

// -- a little randomness, but the same every run --------------------------
// The sessions must not change from one run to the next: the pictures
// the site shows are built on them.
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A wander that never repeats: random values every "step" seconds, put
// together smoothly. A sum of sines would draw a wave the eye finds at
// once - on a forty minute chart, a period of ten seconds is a comb.
function wander(seed, step, seconds) {
  const r = rng(seed);
  const count = Math.ceil(seconds / step) + 2;
  const pts = [];
  for (let i = 0; i <= count; i++) pts.push(r() * 2 - 1);
  return function (t) {
    const x = t / step;
    const i = Math.max(0, Math.min(count - 1, Math.floor(x)));
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return pts[i] * (1 - s) + pts[i + 1] * s;
  };
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Where the pieces are, and how long they last.
const PIECES = [
  { start: 420,  length: 180 },
  { start: 1010, length: 200 },
  { start: 1520, length: 160 },
  { start: 1960, length: 170 }
];

// -- one session ----------------------------------------------------------
// A warm-up, a long middle with a few pieces, and a cool-down.
function buildSession(opts) {
  const duration = opts.duration;          // seconds
  const basePace = opts.pace;              // seconds per 500 m
  const warmUp   = 300;                    // the warm-up takes five minutes
  const coolDown = 240;                    // and the cool-down four
  const drift    = wander(opts.seed + 11, 150, duration);
  const strokes_ = wander(opts.seed + 23, 37, duration);
  const effort_  = wander(opts.seed + 31, 23, duration);

  const samples = [];
  let distance = 0;
  let strokes = 0;
  let wattsSum = 0;
  let hrSum = 0;
  let paceSum = 0;

  for (let t = 0; t <= duration; t++) {
    const warm = clamp01(t / warmUp);
    const cool = clamp01((t - (duration - coolDown)) / coolDown);

    // The pieces: a few minutes faster, now and then. Their spacing
    // is not regular - a piece every nine minutes would draw a comb on
    // the chart. The ramp in and out is thirty seconds, so a piece is a
    // shape and not a step.
    let piece = 0;
    for (const p of PIECES) {
      const p0 = p.start;
      const p1 = p.start + p.length;
      if (t >= p0 && t <= p1) {
        piece = Math.max(piece, Math.min(clamp01((t - p0) / 30), clamp01((p1 - t) / 30)));
      }
    }

    // The pace: slow to start, the base pace in the middle, slower
    // again at the end. The wander is small - a rower is not a machine.
    const pace = basePace
      + (1 - warm) * 21                       // the warm-up
      + cool * 15                             // the cool-down
      - piece * 5                             // the pieces are faster
      + drift(t) * 2.6
      + strokes_(t) * 1.1;

    const spm = 18 + 10 * warm * (1 - 0.35 * cool) + piece * 1.5 + effort_(t) * 0.6;
    const speed = 500 / pace;                 // m/s
    // The power follows the speed: what the rower has to push against
    // the water is the cube of the speed.
    const watts = 6.0 * speed * speed * speed * (0.72 + 0.28 * warm * (1 - 0.4 * cool))
                * (1 + 0.02 * effort_(t));
    const hr = 108 + 52 * warm - 16 * cool + drift(t) * 2;

    distance += speed;
    strokes += spm / 60;
    wattsSum += watts;
    hrSum += hr;
    paceSum += pace;

    // The pace goes in whole seconds: the server keeps it as an
    // integer, and so does the app when it rows.
    samples.push([t, Math.round(distance), 0, Math.round(spm * 10) / 10,
                  Math.round(watts), Math.round(hr), Math.round(pace)]);
  }

  const n = samples.length;
  return {
    version: 1,
    summary: {
      duration: duration,
      distance: Math.round(distance),
      strokes: Math.round(strokes),
      calories: Math.round(duration / 60 * 9.2),
      avgSpm: Math.round((strokes / (duration / 60)) * 10) / 10,
      avgPace: Math.round(paceSum / n),
      avgWatts: Math.round(wattsSum / n),
      avgHr: Math.round(hrSum / n)
    },
    samples: samples,
    runScore: {
      score: Math.round(distance * 1.4),
      dailyPar: { reached: true },
      fish: { name: 'Koi', count: opts.koi }
    }
  };
}

// A week of training: the dates are applied afterwards.
const PLAN = [
  { daysAgo: 0,  duration: 1843, pace: 153, koi: 2, seed: 101 },
  { daysAgo: 2,  duration: 1502, pace: 158, koi: 1, seed: 202 },
  { daysAgo: 4,  duration: 2105, pace: 149, koi: 3, seed: 303 },
  { daysAgo: 6,  duration: 1268, pace: 162, koi: 0, seed: 404 },
  { daysAgo: 9,  duration: 1920, pace: 151, koi: 1, seed: 505 },
  { daysAgo: 13, duration: 1710, pace: 155, koi: 2, seed: 606 },
  { daysAgo: 17, duration: 2400, pace: 147, koi: 3, seed: 707 },
  { daysAgo: 21, duration: 1560, pace: 159, koi: 1, seed: 808 }
];

async function rpc(url, name, body) {
  const res = await fetch(url + '/rpc/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(name + ' -> HTTP ' + res.status);
  const arr = JSON.parse(await res.text());
  return Array.isArray(arr) ? arr[0] : arr;
}

function psql(sql) {
  const r = spawnSync('podman', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'xesync', '-q'],
                      { input: sql, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error('the database refused the statement: ' + ((r.stderr || r.stdout || '').trim()));
  }
}

const sqlText = (s) => String(s).replace(/'/g, "''");

async function main() {
  // The sessions of an earlier run are replaced, not added to: the number
  // of sessions is what the kit of the rower is read from, so a second
  // seeding would change the livery of the pictures.
  if (RESET) {
    psql("DELETE FROM xesync.workouts WHERE workout_id LIKE 'seed-%'"
       + " AND user_id = (SELECT user_id FROM xesync.users WHERE user_name = '" + sqlText(USER) + "');");
    log('the sessions of the last run are removed');
  }

  const login = await rpc(URL_BASE, 'login', { username: USER, password: PASSWORD });
  if (!login || login.status !== 'success') {
    throw new Error('cannot log in as ' + USER + ' (' + JSON.stringify(login) + ')');
  }
  const token = login.token;
  log('logged in as ' + USER);

  const ids = [];
  for (const entry of PLAN) {
    const id = 'seed-' + Date.now().toString(36) + '-' + entry.daysAgo;
    const data = buildSession(entry);
    const saved = await rpc(URL_BASE, 'save_workout', { token: token, workout: id, data: data });
    if (!saved || saved.status !== 'success') {
      throw new Error('save_workout refused ' + id + ': ' + JSON.stringify(saved));
    }
    ids.push({ id: id, daysAgo: entry.daysAgo });
    log('saved ' + id + ' (' + data.summary.distance + ' m, ' + data.summary.duration + ' s, '
        + 'pace ' + data.summary.avgPace + ' s, ' + data.summary.avgWatts + ' W)');
  }

  // The dates: save_workout() stamps a session with the time it was
  // written, and the history's week and month cards need time spread out.
  const sql = ids.map((s) => {
    const when = new Date(Date.now() - s.daysAgo * 86400000 - 7 * 3600000).toISOString();
    return "UPDATE xesync.workouts SET workout_date = '" + when + "' WHERE workout_id = '" + s.id + "';";
  }).join('\n');
  psql(sql);
  log('the sessions are dated');
}

main().catch((err) => {
  console.error('[seed] FAILED: ' + err.message);
  process.exit(1);
});
