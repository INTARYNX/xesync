'use strict';
// =====================================================================
// dev/sim/scenarios/real.js - real sessions, replayed in the app.
//
// The captures of the phone (captures/cap_*.json) hold what a real rower
// did: every frame the machine sent, at the instant it arrived. They are
// not in the repository (captures/ is ignored), so this file holds no
// scenario at all when they are absent.
//
// Each of them is replayed in the three ways to row, through the app's
// own functions: the frames go in as the phone delivers them, and the
// mode is chosen by clicking the row the rower sees. What is asserted is
// what the app really does with a real rower:
//   - it measures what was rowed (the machine's own counters, from the
//     first stroke to the last frame);
//   - the mode is whole (CARP QUEST: the chip and no coach; GUIDED: the
//     coach, no chip, no koi; ZEN: neither);
//   - the ghost of a past run is on the water and never leaps;
//   - what is saved holds the metres rowed, and not the paused time.
//
// The frames go in as the capture says the app got them: the ones the bridge
// dropped are not in the replay, and the ones that reached the app are
// handed over as they were received.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('../world');

const DIR = path.join(ROOT, 'captures');

// The picture is 406 px high: the most the ghost may move in one picture
// is a fifth of that, or the boat would jump on the water.
const PX = 406;
const JUMP_PX = 8;
const MAX_OFFSET = 1.5;      // the edge of the picture, plus the ghost's own hull

// The three ways to row, by the key the phone keeps.
const MODES = [
  { key: 'run', label: 'CARP QUEST', game: true, coaching: false },
  { key: 'coached', label: 'GUIDED', game: false, coaching: true },
  { key: 'justRow', label: 'ZEN', game: false, coaching: false }
];

// -- the captures ------------------------------------------------------

function captures() {
  let names = [];
  try { names = fs.readdirSync(DIR); } catch (e) { return []; }
  const out = [];
  for (const name of names.sort()) {
    if (name.indexOf('cap_') !== 0 || !name.endsWith('.json')) continue;
    let cap;
    try { cap = JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')); } catch (e) { continue; }
    const frames = (cap.frames || []).filter((f) => f[1]);
    const events = cap.events || [];
    if (frames.length < 5) continue;
    if (!events.some((e) => e[1] === 'session_start')) continue;
    out.push({ id: name.replace(/\.json$/, ''), frames: frames });
  }
  return out;
}

// The frames of a capture, as the app really got them: at their own
// instant, counted from the first one. The capture marks the ones the
// bridge dropped ('first', 'dup') - the app never saw those, and a replay
// does not hand them over: what is left is what reached the app.
function framesOf(cap) {
  const base = cap.frames[0][0];
  return cap.frames.filter((f) => f[2] === undefined).map((f) => {
    const bytes = f[1].split(',').map(Number);
    return { at: f[0] - base, csv: f[1], bytes: bytes };
  });
}

// What the machine counted (the FTMS fields of a frame).
function dist(b) { return b[6] * 255 + b[5]; }
function strokes(b) { return b[4] * 255 + b[3]; }
function spm(b) { return b[2] / 2; }

// The frame the rower starts on: the first one that shows a stroke.
function firstStroke(frames) {
  for (const f of frames) if (spm(f.bytes) > 0) return f;
  return frames[0];
}

// -- what the app did --------------------------------------------------

function watchMessages(sim) {
  const said = [];
  const orig = sim.ctx.CoachingView.showMessage;
  sim.ctx.CoachingView.showMessage = function (text) { said.push(text); return orig.call(this, text); };
  return said;
}

function koiEvents(sim) {
  const st = sim.ctx.runState;
  if (!st || !st.events) return [];
  return st.events.filter((e) => e.type && e.type.indexOf('fish') === 0);
}

// The most the ghost moved in one picture, in pixels.
function worstStep(track) {
  let worst = 0;
  for (let i = 1; i < track.length; i++) {
    if (!track[i - 1].on || !track[i].on) continue;
    const step = Math.abs(track[i].offset - track[i - 1].offset) * PX;
    if (step > worst) worst = step;
  }
  return worst;
}

// How far the ghost went while it was on the water: out of the picture
// there is nothing to look at, and no limit to keep.
function furthestOffset(track) {
  let far = 0;
  for (const s of track) {
    if (!s.on) continue;
    const v = Math.abs(s.offset);
    if (v > far) far = v;
  }
  return far;
}

async function choose(sim, mode) {
  sim.click('#game-panel-rows .gi-row[data-mode="' + mode + '"]');
  await sim.advance(50);
}

// A run of the past, put on the server the way the app puts one there:
// the ghost of a rower who rows 3.3 m/s for 200 s.
async function pastRun(sim, tag) {
  const seconds = 200;
  const speed = 3.3;
  const samples = [];
  for (let t = 0; t <= seconds; t++) samples.push([t, Math.round(t * speed), Math.round(t * 0.4), 24, 150, null, 150]);
  const ask = sim.ctx.Api.saveWorkout(sim.ui().token, tag, {
    version: 1,
    summary: {
      duration: seconds,
      distance: Math.round(seconds * speed),
      strokes: Math.round(seconds * 0.4),
      calories: 40,
      avgSpm: 24,
      avgPace: Math.round(500 / speed),
      avgWatts: 150,
      avgHr: null
    },
    samples: samples
  });
  await sim.advance(300);
  return await ask;
}

// -- the scenarios -----------------------------------------------------

const scenarios = [];

for (const cap of captures()) {
  for (const mode of MODES) {
    scenarios.push({
      name: 'real/' + cap.id + '/' + mode.key,
      covers: ['app/ftms_integration.js:ingestData', 'app/controller.js:onFtmsTick', 'app/game_modes.js:features'],
      async run(t) {
        const sim = await t.boot({});
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const said = watchMessages(sim);
        await choose(sim, mode.key);

        const frames = framesOf(cap);
        await sim.row(frames, { seen: true });

        // The real session, in the app.
        t.eq(sim.ui().screen, 'rowing', 'the real session is on the water');
        t.check(sim.phase() === 'ACTIVE' || sim.phase() === 'PAUSED',
                'and it runs, or the rower himself went quiet');

        // What the app measured is what the machine counted.
        const first = firstStroke(frames);
        const last = frames[frames.length - 1];
        const rowed = dist(last.bytes) - dist(first.bytes);
        const pulled = strokes(last.bytes) - strokes(first.bytes);
        const payload = t.helpers.payloadOf(sim);
        t.eq(payload.summary.distance, rowed, 'the app measured the metres the rower really rowed');
        t.eq(payload.summary.strokes, pulled, 'and the strokes he really pulled');

        // The mode is whole.
        t.eq(sim.visible('run-hud'), mode.game,
             mode.label + ': the chip of the game is ' + (mode.game ? 'there' : 'not there'));
        if (mode.coaching) t.check(said.length >= 1, mode.label + ': the coach spoke (' + said.length + ' messages)');
        else t.eq(said.length, 0, mode.label + ': the coach said nothing');
        if (!mode.game) t.eq(koiEvents(sim).length, 0, mode.label + ': and no koi ever came');

        // What is saved, when the rower stops and saves.
        const startedAt = sim.session().startedAt;
        await sim.advance(8000);
        t.eq(sim.phase(), 'PAUSED', 'the rower stopped: the app pauses');
        await sim.save();
        await sim.advance(500);
        const saved = t.helpers.lastWorkout(sim);
        t.eq(saved.summary.distance, rowed, 'the saved session holds the metres rowed');
        const wall = (sim.clock.now() - startedAt) / 1000;
        t.check(saved.summary.duration < wall - 1,
                'and not the paused time (' + saved.summary.duration + ' s saved, ' + wall.toFixed(1) + ' s on the clock)');
      }
    });
  }

  scenarios.push({
    name: 'real/' + cap.id + '/the-ghost-of-a-past-run-never-leaps',
    covers: ['app/ghost.js:profile', 'app/ghost.js:gapMetres', 'app/rowing_display.js:updateGhost'],
    async run(t) {
      const sim = await t.boot({});
      await t.helpers.loggedIn(sim);
      await t.helpers.connected(sim);
      await pastRun(sim, 'workout_20260101000000_aaaaaaaaaaaa');
      await choose(sim, 'run');

      const frames = framesOf(cap);
      await sim.row(frames, { seen: true });

      const on = sim.track.filter((s) => s.on);
      t.check(on.length > 100, 'the ghost of the past run is on the water (' + on.length + ' pictures)');
      const step = worstStep(sim.track);
      t.check(step <= JUMP_PX, 'and it never leaps: at most ' + step.toFixed(1) + ' px in one picture');
      const far = furthestOffset(sim.track);
      t.check(far <= MAX_OFFSET, 'it never goes past the edge of the picture (' + far.toFixed(2) + ')');
      t.check(far > 0.3, 'and it is not pinned at the edge: it went as far as the gap said (' + far.toFixed(2) + ')');
      t.eq(sim.errors.length, 0, 'and the real session threw nothing');
    }
  });
}

module.exports = { group: 'real', scenarios: scenarios };
