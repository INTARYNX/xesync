'use strict';
// =====================================================================
// dev/sim/scenarios/ghost.js - the ghost of your own best run.
//
// The app saves every session's samples and the server already exposes
// them. ghost.js turns them into a distance-time profile the scene can
// replay: the rower races his own best run, at the same moment of the
// session, and the game says nothing about it - it says it by being
// where it is.
//
// What is here: where the profile comes from (the app's seven-field
// samples and the server's six), which run is the best one, what the
// phone keeps (a cache scoped by the account AND the server), what
// happens when the server is slow, late or silent, how the ghost is
// drawn (near enough, and never leaping), and what the race says when
// the session is over.
// =====================================================================

const erg = require('../erg');
const { USER, PASSWORD } = require('../helpers');

const LIST = '/rpc/list_workouts';
const GET = '/rpc/get_workout';
const SAVE = '/rpc/save_workout';

// The picture is 406 px high: the most the ghost may move in one picture
// is a fifth of that, or the boat would jump on the water.
const PX = 406;
const JUMP_PX = 8;

// What the phone keeps is scoped by the account AND by the server it
// logged in to: a ghost to race or a livery earned on one account must
// not dress the next.
function scope(sim) {
  return (sim.ui().username || 'guest') + '@' + sim.ctx.XESYNC_CONFIG.apiBaseUrl;
}
function ghostKey(sim) { return 'xesync.ghostProfile.v2.' + scope(sim); }
function countKey(sim) { return 'xesync.sessionCount.v2.' + scope(sim); }

// CARP QUEST: the only mode with a ghost on the water.
async function carpQuest(sim) {
  sim.click('#game-panel-rows .gi-row[data-mode="run"]');
  await sim.advance(50);
}

// A rower who holds one speed for the whole session.
function at(speed) {
  return function () { return { spm: 24, watts: Math.round(speed * 45), speed: speed }; };
}

// One session, from the first stroke to the save.
async function rowAndSave(sim, speed, seconds) {
  const frames = erg.ergSession({ seconds: seconds || 20, effort: at(speed) });
  await sim.row(frames, {});
  await sim.save();
}

// The next session, the way the rower starts one: ROW AGAIN on the top
// bar, after the card of the session that just ended.
async function nextSession(sim) {
  if (sim.ui().overlay === 'postWorkout') {
    sim.click('#pw-workouts-btn');
    await sim.advance(100);
  }
  sim.click('#tbar-row-btn');
  await sim.advance(100);
}

// The run the app last asked the server for, and how many times it asked.
function fetched(sim) {
  const calls = sim.server.calls.filter((c) => c.path === GET);
  return calls.length ? calls[calls.length - 1].body.workout : null;
}
function listings(sim) {
  return sim.server.calls.filter((c) => c.path === LIST).length;
}

// The payload the app sent the server, with everything the app hung on
// it (the score, the race against the ghost).
function savedPayload(sim) {
  const calls = sim.server.calls.filter((c) => c.path === SAVE);
  return calls.length ? calls[calls.length - 1].body.data : null;
}

// A rower who strokes but does not move: the machine reports a pace and
// a rate, and no ground at all.
function stillFrames() {
  const out = [];
  for (let i = 1; i <= 2; i++) {
    const fields = { spm: 24, strokes: i, distance: 0, pace: 152, watts: 150, cals: 0, hr: 120, elapsed: i };
    const bytes = erg.encodeFrame(fields);
    out.push({ at: (i - 1) * 1000, fields: fields, bytes: bytes, csv: bytes.join(',') });
  }
  return out;
}

// The session, a few seconds at a time: the frames arrive when they say
// they do, and none of them is pushed twice.
async function rowSteps(sim, frames, opts) {
  opts = opts || {};
  const step = opts.step || 5;
  const from = opts.from || 0;
  for (let i = from; i < frames.length; i += step) {
    const to = Math.min(i + step, frames.length);
    const base = frames[i].at;
    const part = frames.slice(i, to).map((f) => Object.assign({}, f, { at: f.at - base }));
    const next = frames[to] ? frames[to].at : frames[to - 1].at;
    await sim.row(part, { seconds: (next - base) / 1000 });
    if (opts.until && opts.until()) return true;
  }
  return false;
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

module.exports = {
  group: 'ghost',
  scenarios: [
    {
      name: 'ghost/appears-when-a-past-run-is-worth-racing',
      covers: ['app/ghost.js:buildProfile', 'app/ghost.js:bestRun', 'app/controller.js:loadGhost', 'app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A session, rowed and saved: the server now knows a run of this
        // rower's, with its samples.
        await sim.row(erg.ergSession({ seconds: 25, effort: at(3.3) }), {});
        const payload = t.helpers.payloadOf(sim);
        await sim.save();
        const saved = sim.server.workoutsOf(USER);
        t.eq(saved.length, 1, 'the session is on the server');

        // The same run in the two shapes the samples travel in.
        const ask = sim.ctx.Api.getWorkout(sim.ui().token, saved[0].workout_id);
        await sim.advance(200);
        const serverRow = await ask;
        t.eq(payload.samples[0].length, 7, 'the app sends seven fields');
        t.eq(serverRow.samples[0].length, 6, 'the server sends six');
        const appProfile = sim.ctx.Ghost.buildProfile(payload.samples);
        const serverProfile = sim.ctx.Ghost.buildProfile(serverRow.samples);
        t.check(!!appProfile, 'the seven-field samples make a profile');
        t.check(!!serverProfile, 'the six-field samples make a profile too');
        t.eq(appProfile.duration, serverProfile.duration, 'the same run, whatever the shape');
        t.eq(appProfile.distance, serverProfile.distance, 'and the same distance');
        t.check(serverProfile.points.length >= 2, 'the profile has points to replay');

        // The next session: that run is on the water.
        await nextSession(sim);
        const frames2 = erg.ergSession({ seconds: 25, effort: at(3.3) });
        const half = Math.floor(frames2.length / 2);
        // The first half of the session: the ghost is on the water then.
        await rowSteps(sim, frames2, { step: half, until: () => sim.internals().sessionElapsed() > 10 });
        const it = sim.internals();
        t.check(!!it.ghostProfile(), 'the ghost of the best run is loaded');
        t.eq(it.ghostOn(), 1, 'and the scene draws it');
        t.eq(sim.gl.uniforms.u_ghostOn[0], 1, 'the shader was told about it');
        t.eq(sim.gl.uniforms.u_ghostX[0], it.ghostOffset(), 'and where it is');
        t.eq(fetched(sim), saved[0].workout_id, 'the app asked for that run');

        // The ghost rows at its own pace, not in lockstep with the player.
        const phaseA = it.ghostPhase();
        await rowSteps(sim, frames2, { step: half, from: half });
        const phaseB = sim.internals().ghostPhase();
        t.ne(phaseA, phaseB, 'the ghost rows on, on its own cycle');

        // And it never leaps: no picture moves it more than a few pixels.
        const step = worstStep(sim.track);
        t.check(step <= JUMP_PX, 'the ghost moved at most ' + step.toFixed(1) + ' px in one picture');
        const on = sim.track.filter((s) => s.on);
        t.check(on.length > 100, 'the ghost was on the water for a while (' + on.length + ' pictures)');
      }
    },
    {
      name: 'ghost/the-fastest-run-is-the-one-to-race',
      covers: ['app/ghost.js:bestRun', 'app/controller.js:loadGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Three runs, at three speeds: the slow one, the fast one, and
        // another slow one.
        await rowAndSave(sim, 2.0, 20);
        await nextSession(sim);
        await rowAndSave(sim, 4.0, 20);
        await nextSession(sim);
        await rowAndSave(sim, 2.0, 20);
        const saved = sim.server.workoutsOf(USER);
        t.eq(saved.length, 3, 'three runs are on the server');

        // The new session races the fastest of them.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        const fast = saved.filter((w) => w.avg_pace_sec < 200)[0];
        const slow = saved.filter((w) => w.avg_pace_sec >= 200);
        t.eq(slow.length, 2, 'two slow runs');
        t.check(!!fast, 'one fast run');
        t.eq(fetched(sim), fast.workout_id, 'the fast run is the one the app looks for');
        t.check(fast.avg_pace_sec < slow[0].avg_pace_sec, 'and it really is the fastest');

        // The list itself: the fastest run, whatever its length.
        const list = saved.map((w) => ({
          workout_id: w.workout_id, workout_date: w.workout_date,
          duration_sec: w.duration_sec, distance_m: w.distance_m, avg_pace_sec: w.avg_pace_sec
        }));
        t.eq(sim.ctx.Ghost.bestRun(list).workout_id, fast.workout_id, 'bestRun picks the fastest');
      }
    },
    {
      name: 'ghost/a-tie-goes-to-the-run-just-rowed',
      covers: ['app/ghost.js:bestRun', 'app/controller.js:loadGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run of the past.
        await rowAndSave(sim, 2.0, 20);
        const saved = sim.server.workoutsOf(USER);
        t.eq(saved.length, 1, 'one run on the server');
        const first = saved[0];

        // The same run, rowed again on another day: the same pace, so a
        // tie, and a later date.
        const ask = sim.ctx.Api.saveWorkout(sim.ui().token, 'past_same_pace', {
          version: 1,
          summary: {
            duration: first.duration_sec, distance: first.distance_m, strokes: first.total_strokes,
            calories: first.calories, avgSpm: first.avg_spm, avgPace: first.avg_pace_sec,
            avgWatts: first.avg_watts, avgHr: first.avg_hr
          },
          samples: first.samples
        });
        await sim.advance(300);
        const row = await ask;
        t.eq(row.status, 'success', 'the second run is on the server');

        // The new session: the tie goes to the run just rowed.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(fetched(sim), 'past_same_pace', 'the tie goes to the most recent run');

        // And the rule itself, on the rows the server sent.
        const list = [
          { workout_id: 'a', workout_date: '2024-01-01T10:00:00.000Z', distance_m: 100, duration_sec: 60, avg_pace_sec: 200 },
          { workout_id: 'b', workout_date: '2024-01-02T10:00:00.000Z', distance_m: 100, duration_sec: 60, avg_pace_sec: 200 }
        ];
        t.eq(sim.ctx.Ghost.bestRun(list).workout_id, 'b', 'the later date wins the tie');
        list[1].workout_date = '2023-12-31T10:00:00.000Z';
        t.eq(sim.ctx.Ghost.bestRun(list).workout_id, 'a', 'and the earlier date when it is later');
      }
    },
    {
      name: 'ghost/a-run-that-cannot-be-replayed-is-not-a-ghost',
      covers: ['app/ghost.js:isCandidate', 'app/controller.js:forgetGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A session where the rower strokes but does not move: the run is
        // on the server, but there is no ground to replay.
        await sim.row(stillFrames(), { seconds: 3 });
        const payload = t.helpers.payloadOf(sim);
        t.eq(payload.samples.length, 1, 'the session has one sample');
        t.eq(payload.summary.distance, 0, 'and no ground covered');
        await sim.save();
        const saved = sim.server.workoutsOf(USER);
        t.eq(saved.length, 1, 'the run is on the server');
        t.eq(saved[0].distance_m, 0, 'with no distance');

        // The rule: a run without a distance, a duration or a pace is not
        // a ghost.
        const row = { distance_m: 100, duration_sec: 60, avg_pace_sec: 150 };
        t.eq(sim.ctx.Ghost.isCandidate(row), true, 'a run with all three is a candidate');
        t.eq(sim.ctx.Ghost.isCandidate({ distance_m: 0, duration_sec: 60, avg_pace_sec: 150 }), false, 'no distance: not a candidate');
        t.eq(sim.ctx.Ghost.isCandidate({ distance_m: 100, duration_sec: 0, avg_pace_sec: 150 }), false, 'no duration: not a candidate');
        t.eq(sim.ctx.Ghost.isCandidate({ distance_m: 100, duration_sec: 60, avg_pace_sec: null }), false, 'no pace: not a candidate');
        t.eq(sim.ctx.Ghost.isCandidate(null), false, 'no run at all: not a candidate');

        // The next session: no ghost, and the best run is not even looked up.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.internals().ghostProfile(), null, 'there is no ghost');
        t.eq(sim.internals().ghostOn(), 0, 'and none on the water');
        t.eq(fetched(sim), null, 'the app did not ask for that run');
        t.check(listings(sim) > 0, 'but it did ask what the rower has done');
      }
    },
    {
      name: 'ghost/a-profile-that-cannot-be-built-gives-no-ghost',
      covers: ['app/ghost.js:buildProfile', 'app/controller.js:loadGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run that happened on another phone: one sample only, so no
        // profile can be built out of it.
        const ask = sim.ctx.Api.saveWorkout(sim.ui().token, 'past_one_sample', {
          version: 1,
          summary: { duration: 60, distance: 300, strokes: 200, calories: 40, avgSpm: 24, avgPace: 150, avgWatts: 150, avgHr: null },
          samples: [[0, 0, 0, 24, 150, null, 150]]
        });
        await sim.advance(300);
        const row = await ask;
        t.eq(row.status, 'success', 'the run is on the server');

        // The rule: fewer than two samples, no profile.
        t.eq(sim.ctx.Ghost.buildProfile([[0, 0, 0, 24, 150, null, 150]]), null, 'one sample is not a profile');
        t.eq(sim.ctx.Ghost.buildProfile([]), null, 'no sample is not a profile');
        t.eq(sim.ctx.Ghost.buildProfile(null), null, 'nothing at all is not a profile');
        t.check(!!sim.ctx.Ghost.buildProfile([[0, 0, 0, 24, 150, null, 150], [1, 3, 0, 24, 150, null, 150]]),
          'two samples are');

        // The next session: the app looks for the run, and finds nothing
        // to replay in it.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(fetched(sim), 'past_one_sample', 'the app asked for that run');
        t.eq(sim.internals().ghostProfile(), null, 'but there is no ghost to race');
        t.eq(sim.internals().ghostOn(), 0, 'and none on the water');
        t.eq(sim.errors.length, 0, 'and nothing went wrong');
      }
    },
    {
      name: 'ghost/a-ghost-the-server-cannot-replace-stays-on-the-water',
      covers: ['app/controller.js:loadGhost', 'app/controller.js:loadCachedGhost', 'app/controller.js:forgetGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run of the past, saved: the phone keeps its profile.
        await rowAndSave(sim, 3.3, 20);
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        const mine = ghostKey(sim);
        t.check(!!sim.localStorage.getItem(mine), 'the phone keeps the profile of the best run');
        const kept = sim.internals().ghostProfile();
        t.check(!!kept, 'and the ghost is on the water');

        // And now a run that came from another phone: the server says it
        // is the best one, but there is nothing in it to replay.
        const ask = sim.ctx.Api.saveWorkout(sim.ui().token, 'past_one_sample', {
          version: 1,
          summary: { duration: 60, distance: 300, strokes: 200, calories: 40, avgSpm: 24, avgPace: 120, avgWatts: 150, avgHr: null },
          samples: [[0, 0, 0, 24, 150, null, 150]]
        });
        await sim.advance(300);
        t.eq((await ask).status, 'success', 'the run is on the server');

        // The next session: the app looks for the best run, finds it
        // cannot be replayed, and the ghost the phone had stays on the
        // water. The cache is only forgotten when the server says there
        // is nothing to race at all.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(fetched(sim), 'past_one_sample', 'the app asked for that run');
        t.check(!!sim.internals().ghostProfile(), 'the ghost the phone had is still on the water');
        t.eq(sim.internals().ghostProfile().distance, kept.distance, 'and it is the one the phone had');
        t.check(!!sim.localStorage.getItem(mine), 'the cache still holds it');
      }
    },
    {
      name: 'ghost/the-phone-keeps-the-ghost-of-its-own-account',
      covers: ['app/controller.js:cacheScopeOf', 'app/controller.js:loadCachedGhost', 'app/controller.js:saveCachedGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run, saved: the server knows it.
        await rowAndSave(sim, 3.3, 20);
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        const mine = ghostKey(sim);
        t.check(!!sim.localStorage.getItem(mine), 'the phone keeps the profile of the best run');
        t.includes(mine, USER, 'the key says whose it is');
        t.includes(mine, sim.ctx.XESYNC_CONFIG.apiBaseUrl, 'and which server it came from');
        t.check(!!sim.localStorage.getItem(countKey(sim)), 'the phone keeps the count of the sessions too');

        // Another account on the same phone: not this rower's ghost.
        const other = 'xesync.ghostProfile.v2.bob@' + sim.ctx.XESYNC_CONFIG.apiBaseUrl;
        t.eq(sim.localStorage.getItem(other), null, 'nothing is kept for another account');
        await sim.call('doLogoff');
        await sim.advance(100);
        sim.server.addUser('bob', 'secret123');
        await sim.login('bob', 'secret123');
        await t.helpers.connected(sim);
        await carpQuest(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.internals().ghostProfile(), null, 'the new account has no ghost to race');
        t.eq(sim.internals().ghostOn(), 0, 'and none on the water');
        t.check(!!sim.localStorage.getItem(mine), 'the first account keeps its own');

        // Another server, same account: the ghost of another lake is not
        // this one's. The server is silent, so only the phone could give
        // a ghost here.
        const elsewhere = 'xesync.ghostProfile.v2.' + USER + '@https://other.example/api';
        sim.localStorage.setItem(elsewhere, sim.localStorage.getItem(mine));
        sim.localStorage.removeItem(mine);
        sim.server.fault(LIST, { mode: 'network' });
        await sim.call('doLogoff');
        await sim.advance(100);
        await sim.login(USER, PASSWORD);
        await t.helpers.connected(sim);
        await carpQuest(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.internals().ghostProfile(), null, 'the ghost of another server is not used');
        t.eq(sim.internals().ghostOn(), 0, 'and none on the water');
      }
    },
    {
      name: 'ghost/the-old-phone-wide-keys-are-dropped',
      covers: ['app/controller.js:dropLegacyCaches', 'app/controller.js:loadCachedSessionCount'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        // What an older version of the app left on the phone: one key for
        // the whole device, whoever's ghost it was.
        sim.localStorage.setItem('xesync.ghostProfile.v1', '{"points":[]}');
        sim.localStorage.setItem('xesync.sessionCount.v1', '42');
        t.check(!!sim.localStorage.getItem('xesync.ghostProfile.v1'), 'the old key is there to begin with');

        await t.helpers.connected(sim);
        await carpQuest(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.localStorage.getItem('xesync.ghostProfile.v1'), null, 'the old ghost key is gone');
        t.eq(sim.localStorage.getItem('xesync.sessionCount.v1'), null, 'and the old count key with it');
      }
    },
    {
      name: 'ghost/the-cached-ghost-races-until-the-server-answers',
      covers: ['app/controller.js:loadCachedGhost', 'app/controller.js:saveCachedGhost', 'app/controller.js:loadGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run, saved: the server knows it, and the phone keeps it.
        await rowAndSave(sim, 3.3, 20);
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        const key = ghostKey(sim);
        const kept = sim.localStorage.getItem(key);
        t.check(!!kept, 'the phone keeps the profile of the best run');
        const real = JSON.parse(kept);
        t.eq(real.distance, sim.internals().ghostProfile().distance, 'and it is the run that was rowed');

        // The copy on the phone is not the server's: the rower keeps
        // another run there (an older build, a different phone).
        const mine = JSON.parse(kept);
        mine.distance = mine.distance + 400;
        sim.localStorage.setItem(key, JSON.stringify(mine));

        // The network is gone: the session starts with the copy.
        sim.server.fault(LIST, { mode: 'network' });
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.check(!!sim.internals().ghostProfile(), 'the ghost of the phone is on the water without the network');
        t.eq(sim.internals().ghostProfile().distance, mine.distance, 'it is the copy the phone had');
        t.eq(sim.internals().ghostOn(), 1, 'and it is drawn');

        // The network comes back: the server's answer replaces the copy.
        sim.server.clearFaults();
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.internals().ghostProfile().distance, real.distance, 'the run of the server replaces the copy');
        t.ne(sim.internals().ghostProfile().distance, mine.distance, 'the copy is gone');
      }
    },
    {
      name: 'ghost/a-slow-server-lets-the-session-start-without-a-ghost',
      covers: ['app/controller.js:loadGhost', 'app/controller.js:onFtmsSessionStart'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run, saved: the server knows it.
        await rowAndSave(sim, 3.3, 20);

        // The server takes its time.
        sim.server.fault(LIST, { delayMs: 3000 });
        await nextSession(sim);
        const frames = erg.ergSession({ seconds: 10, effort: at(3.3) });
        await sim.row(frames.slice(0, 3), {});
        t.eq(sim.internals().ghostProfile(), null, 'the session starts without a ghost');
        t.eq(sim.internals().ghostOn(), 0, 'and nothing on the water');

        // And the ghost arrives while the rower is going.
        await sim.row(frames.slice(3), {});
        t.check(!!sim.internals().ghostProfile(), 'the ghost arrives later');
        t.eq(sim.internals().ghostOn(), 1, 'and it is on the water');
      }
    },
    {
      name: 'ghost/it-fades-out-at-the-end-of-its-run-instead-of-vanishing',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);
        await rowAndSave(sim, 3.3, 20);

        // The same pace again: the ghost stays beside the boat, in the
        // middle of the picture, until its run is over.
        await nextSession(sim);
        const frames = erg.ergSession({ seconds: 30, effort: at(3.3) });
        const seen = [];
        for (const frame of frames) {
          await sim.row([frame], {});
          seen.push(sim.internals().ghostOn());
        }
        t.check(seen.some((a) => a === 1), 'it is fully there during its run');
        t.check(seen.some((a) => a > 0 && a < 1), 'it is seen fading, not switched off');
        t.eq(seen[seen.length - 1], 0, 'and it is gone once its run is over');
      }
    },
    {
      name: 'ghost/a-server-that-fails-gives-no-ghost-and-no-error',
      covers: ['app/controller.js:loadGhost', 'app/api.js:request'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);
        await rowAndSave(sim, 3.3, 20);

        // The list of the runs does not come.
        sim.server.fault(LIST, { mode: 'network' });
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.internals().ghostProfile(), null, 'no ghost');
        t.eq(sim.internals().ghostOn(), 0, 'none on the water');
        t.eq(sim.errors.length, 0, 'and nothing threw');
        t.eq(sim.ui().screen, 'rowing', 'the rower is left alone');

        // The run itself does not come.
        sim.server.clearFaults();
        sim.server.fault(GET, { mode: 'network' });
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.eq(sim.internals().ghostProfile(), null, 'still no ghost');
        t.eq(sim.errors.length, 0, 'and still nothing threw');
        t.eq(sim.ui().screen, 'rowing', 'the session goes on');
      }
    },
    {
      name: 'ghost/the-ghost-is-only-drawn-when-it-is-near',
      covers: ['app/ghost.js:isVisible', 'app/ghost.js:gapMetres', 'app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A fast run of the past: the ghost covers ground quickly.
        await rowAndSave(sim, 8.0, 60);
        await nextSession(sim);
        // And a slow session now: the ghost runs away.
        await sim.row(erg.ergSession({ seconds: 60, effort: at(1.0) }), {});
        const it = sim.internals();
        const profile = it.ghostProfile();
        t.check(!!profile, 'the ghost is loaded');

        // The rule: 400 m is the edge of the screen.
        t.eq(sim.ctx.Ghost.isVisible(profile, 10, 399, 400), true, '399 m of gap: still drawn');
        t.eq(sim.ctx.Ghost.isVisible(profile, 10, 401, 400), false, '401 m of gap: out of sight');
        t.eq(sim.ctx.Ghost.isVisible(profile, profile.duration + 1, 0, 400), false, 'and gone once its run is over');

        // What the scene did: it was there at the start, and it left the
        // picture when the gap took it past the edge.
        const on = sim.track.filter((s) => s.on);
        t.check(on.length > 0, 'the ghost was on the water to begin with');
        const last = on[on.length - 1];
        const gap = sim.ctx.Ghost.gapMetres(profile, last.elapsed, last.distance);
        t.check(Math.abs(gap) > 8 && Math.abs(gap) < 40,
                'it left when the gap was about ' + Math.round(gap) + ' m');

        // While it was drawn, it was inside the picture - and it was never
        // pinned at the edge: it went as far as the gap said.
        const drawn = sim.track.filter((s) => s.on).map((s) => Math.abs(s.offset));
        const far = Math.max.apply(null, drawn);
        t.check(far <= 1.5, 'the ghost never went past the edge of the picture (' + far.toFixed(2) + ')');
        t.check(far > 0.5, 'and it was not pinned: it went as far as the gap said (' + far.toFixed(2) + ')');
        const step = worstStep(sim.track);
        t.check(step <= JUMP_PX, 'and it moved at most ' + step.toFixed(1) + ' px in one picture');
      }
    },
    {
      name: 'ghost/the-ghost-goes-back-to-its-place-at-a-new-session',
      covers: ['app/rowing_display.js:setGhostProfile', 'app/rowing_display.js:setConsoleSpeedAndSpm'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A fast run of the past.
        await rowAndSave(sim, 8.0, 60);
        await nextSession(sim);
        // A slow session: the ghost ends up far ahead.
        await sim.row(erg.ergSession({ seconds: 60, effort: at(1.0) }), {});
        const first = sim.track.filter((s) => s.on);
        const last = first[first.length - 1];
        t.check(Math.abs(last.offset) > 0.2, 'the ghost ended far away (' + last.offset.toFixed(2) + ')');

        // The next session: the ghost is back where it belongs, and does
        // not slide in from where the last one left it.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 6, effort: at(1.0) }), {});
        const again = sim.track.filter((s) => s.on);
        const start = again[0];
        t.check(Math.abs(start.offset) < 0.05, 'the ghost starts at its place (' + start.offset.toFixed(3) + ')');
        t.check(Math.abs(start.offset - last.offset) > 0.1, 'and not where the last session left it');
      }
    },
    {
      name: 'ghost/the-race-is-settled-when-the-session-ends',
      covers: ['app/ghost.js:finalGap', 'app/controller.js:onBeforeSave', 'app/run_score.js:summarize'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run of the past at 3.3 m/s.
        await rowAndSave(sim, 3.3, 30);
        await nextSession(sim);
        // A faster session: the rower is ahead of his own ghost.
        await sim.row(erg.ergSession({ seconds: 30, effort: at(4.0) }), {});
        await sim.save();
        const payload = savedPayload(sim);
        t.check(!!payload, 'the session was sent to the server');
        t.check(!!payload.runScore, 'it carries the summary of the run');
        t.check(!!payload.runScore.ghost, 'and the race against the ghost');
        t.check(payload.runScore.ghost.gapM > 0, 'the rower is ahead (' + payload.runScore.ghost.gapM + ' m)');
        t.check(payload.runScore.ghost.playerDistance > payload.runScore.ghost.ghostDistance,
          'the rower covered more ground');
        t.check(payload.runScore.ghost.at > 0 && payload.runScore.ghost.at <= payload.summary.duration,
          'the two are compared at the same moment (' + payload.runScore.ghost.at + ' s)');
        t.includes(sim.text('post-workout'), 'ahead of ghost', 'the card says so');

        // And a slower session: behind.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 30, effort: at(2.0) }), {});
        await sim.save();
        const payload2 = savedPayload(sim);
        t.check(!!payload2.runScore.ghost, 'the race is settled again');
        t.check(payload2.runScore.ghost.gapM < 0, 'the rower is behind (' + payload2.runScore.ghost.gapM + ' m)');
        t.includes(sim.text('post-workout'), 'behind ghost', 'and the card says so');
      }
    },
    {
      name: 'ghost/the-profile-is-built-from-what-the-samples-say',
      covers: ['app/ghost.js:buildProfile', 'app/ghost.js:distanceAt', 'app/ghost.js:phaseAt', 'app/ghost.js:gapMetres', 'app/ghost.js:finalGap', 'app/ghost.js:isVisible', 'app/ghost.js:playerDistanceAt'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        const G = sim.ctx.Ghost;

        // No run at all.
        t.eq(G.bestRun(null), null, 'no list, no best run');
        t.eq(G.bestRun([]), null, 'an empty list, no best run');
        t.eq(G.bestRun([{ workout_id: 'a', distance_m: 0, duration_sec: 0, avg_pace_sec: 0 }]), null,
          'a list of runs that cannot be replayed, no best run');
        t.eq(G.bestRun([
          { workout_id: 'a', distance_m: 10, duration_sec: 60, avg_pace_sec: 150 },
          { workout_id: 'b', distance_m: 10, duration_sec: 60, avg_pace_sec: 150 }
        ]).workout_id, 'a', 'a run without a date cannot win a tie');

        // A profile needs two points, and the points need a time.
        t.eq(G.buildProfile([]), null, 'no sample, no profile');
        t.eq(G.buildProfile([{ time: 0, distance: 0 }]), null, 'one point, no profile');
        t.eq(G.buildProfile([{ time: 'x', distance: 1 }, { time: 1, distance: 2 }]), null,
          'a point without a time is not a point');
        t.eq(G.buildProfile([1, 'x', { time: 0, distance: 0 }, { time: 1, distance: 2 }]).points.length, 2,
          'a sample that is not a sample is left out');
        const clean = G.buildProfile([
          { time: 0, distance: 0, spm: -1 },
          { time: 1, distance: 4, spm: 'x' },
          { time: 2, distance: 8, spm: 20 }
        ]);
        t.check(!!clean, 'a profile with a bad rate is still a profile');
        t.eq(clean.points[0].spm, 0, 'a rate that is not a rate is no rate');
        t.eq(clean.distance, 8, 'and the ground is what it is');
        const noGround = G.buildProfile([{ time: 0, spm: 20 }, { time: 1, spm: 20 }]);
        t.eq(noGround.distance, 0, 'a sample without a distance is no distance');
        const sameTime = G.buildProfile([{ time: 0, distance: 0, spm: 20 }, { time: 0, distance: 5, spm: 20 }]);
        t.eq(sameTime.points.length, 2, 'two points at the same instant are two points');
        t.eq(G.distanceAt(sameTime, 0), 0, 'and nothing moves between them');

        // The distance and the phase of the ghost at a moment.
        t.eq(G.distanceAt(null, 10), 0, 'no profile, no distance');
        t.eq(G.distanceAt(clean, -1), 0, 'before the run, the ground it had');
        t.eq(G.distanceAt(clean, 0), 0, 'and at the start of it');
        t.eq(G.distanceAt(clean, 1), 4, 'and halfway through');
        t.eq(G.distanceAt(clean, 99), 8, 'and after the run, the ground it ended with');
        t.eq(G.phaseAt(null, 10), 0, 'no profile, no phase');
        t.eq(G.phaseAt(clean, -1), 0, 'before the run, no phase');
        t.check(G.phaseAt(clean, 99) >= 0, 'and after the run, the phase it finished with');
        t.check(G.phaseAt(clean, 1) > 0, 'and the ghost is rowing');
        t.check(G.phaseAt(clean, 1) < 1, 'and its phase is a fraction of a cycle');

        // The gap between the ghost and the rower.
        t.eq(G.gapMetres(null, 10, 5), null, 'no profile, no gap');
        t.eq(G.gapMetres(clean, 1, 0), 4, 'the ghost is ahead');
        t.eq(G.gapMetres(clean, 1, 4), 0, 'and level with the rower');
        t.eq(G.gapMetres(clean, 1, 8), -4, 'and behind');
        t.eq(G.gapMetres(clean, 1, 'x'), 4, 'a distance that is not a distance is no distance');

        // The race, when it is settled.
        t.eq(G.finalGap(null, [{ t: 1, d: 2 }]), null, 'no profile, no race');
        t.eq(G.finalGap(clean, []), null, 'no samples, no race');
        t.eq(G.finalGap(clean, [{ time: 'x', distance: 1 }]), null, 'a sample without a time, no race');
        t.eq(G.finalGap(clean, [{ time: 0, distance: 0, spm: 20 }]), null, 'a session of nothing, no race');
        const race = G.finalGap(clean, [{ time: 0, distance: 0, spm: 20 }, { time: 1, distance: 2, spm: 20 }]);
        t.check(!!race, 'the race is settled');
        t.eq(race.gapM, -2, 'the rower is behind his own ghost');
        t.eq(race.at, 1, 'at the moment they are compared');

        // And the rower's own distance, from his samples.
        t.eq(G.playerDistanceAt(null, 10), 0, 'no samples, no distance');
        t.eq(G.playerDistanceAt([], 10), 0, 'an empty list, no distance');
        t.eq(G.playerDistanceAt([{ time: 'x', distance: 1 }], 10), 0, 'a sample without a time is not a sample');
        t.eq(G.playerDistanceAt([{ time: 0, distance: 0 }, { time: 10, distance: 50 }], -1), 0, 'before the run');
        t.eq(G.playerDistanceAt([{ time: 0, distance: 0 }, { time: 10, distance: 50 }], 5), 25, 'half way through');
        t.eq(G.playerDistanceAt([{ time: 0, distance: 0 }, { time: 10, distance: 50 }], 99), 50, 'and after the run');

        // And whether the ghost is drawn at all.
        t.eq(G.isVisible(null, 10, 0, 400), false, 'no profile, no ghost');
        t.eq(G.isVisible(clean, -1, 0, 400), false, 'before the run, no ghost');
        t.eq(G.isVisible(clean, 1, null, 400), false, 'no gap, no ghost');
        t.eq(G.isVisible(clean, 1, 0, 400), true, 'and a ghost that is level with the rower is drawn');
        t.eq(G.isVisible(clean, 1, 0), true, 'the edge of the screen is four hundred metres');

      }
    },
    {
      name: 'ghost/no-ghost-when-the-mode-says-so',
      covers: ['app/controller.js:applyGameModes', 'app/controller.js:loadGhost', 'app/game_modes.js:features'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // The mode the app starts in: GUIDED. No ghost, no score, no koi.
        t.eq(sim.ctx.GameModes.defaultMode(), 'coached', 'the app starts in GUIDED');
        t.eq(sim.ctx.GameModes.features('coached').ghost, false, 'and GUIDED has no ghost');

        // A run of the past, so there would be something to race.
        await rowAndSave(sim, 3.3, 20);
        t.eq(listings(sim), 0, 'in GUIDED the best run is not even looked up');

        // The next session, still in GUIDED.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 6 }), {});
        t.eq(sim.internals().ghostProfile(), null, 'there is no ghost');
        t.eq(sim.internals().ghostOn(), 0, 'and none on the water');
        t.eq(listings(sim), 0, 'and the list of the runs is never asked for');

        // CARP QUEST: now the ghost is looked for, and found.
        await carpQuest(sim);
        await sim.row(erg.ergSession({ seconds: 6 }), {});
        t.check(listings(sim) > 0, 'the list of the runs is asked for');
        t.check(!!sim.internals().ghostProfile(), 'and the ghost of the best run is there');
        t.eq(sim.internals().ghostOn(), 1, 'on the water');
      }
    },
    {
      name: 'ghost/the-profile-of-the-app-reads-the-rate-and-keeps-the-whole-phase',
      covers: ['app/ghost.js:sampleFields', 'app/ghost.js:buildProfile', 'app/ghost.js:phaseAt'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        const G = sim.ctx.Ghost;

        // The app's own samples: [time, distance, strokes, spm, watts, hr, pace].
        const samples = [];
        for (let i = 0; i <= 30; i++) samples.push([i, i * 3, i * 2, 24, 150, 0, 120]);
        const profile = G.buildProfile(samples);
        t.check(!!profile, 'the profile of a run of the app is built');

        // Thirty seconds at twenty-four strokes a minute: twelve cycles,
        // and the counter only goes up.
        const last = profile.points[profile.points.length - 1];
        t.near(last.phase, 12, 0.01, 'the phase counts the twelve cycles of the run');
        for (let i = 1; i < profile.points.length; i++) {
          t.check(profile.points[i].phase > profile.points[i - 1].phase, 'and it never goes back');
        }
        t.near(G.phaseAt(profile, 15.5), 0.2, 0.01,
          'the pose of the ghost at a moment is the phase of that moment');
      }
    },
    {
      name: 'ghost/a-mode-that-drops-the-ghost-during-a-slow-list-keeps-it-off-the-water',
      covers: ['app/controller.js:applyGameModes', 'app/controller.js:loadGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A run of the past, so there is a ghost to find.
        await rowAndSave(sim, 3.3, 20);
        await nextSession(sim);

        // GUIDED, then back to CARP QUEST with the list of the runs slow.
        sim.click('#game-panel-rows .gi-row[data-mode="coached"]');
        await sim.advance(50);
        sim.server.fault(LIST, { delayMs: 1000 });
        await carpQuest(sim);
        await sim.advance(100);
        // The rower gives up before the answer: GUIDED, no ghost at all.
        sim.click('#game-panel-rows .gi-row[data-mode="coached"]');
        await sim.advance(50);
        await sim.advance(1500);

        t.eq(sim.internals().ghostProfile(), null, 'the late list leaves no ghost');
        t.eq(sim.internals().ghostOn(), 0, 'and nothing on the water');
      }
    },
    {
      name: 'ghost/a-mode-that-drops-the-ghost-during-a-slow-run-keeps-it-off-the-water',
      covers: ['app/controller.js:applyGameModes', 'app/controller.js:loadGhost'],
      async run(t) {
        const sim = await t.boot({ seed: 11 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);
        await rowAndSave(sim, 3.3, 20);
        await nextSession(sim);

        sim.click('#game-panel-rows .gi-row[data-mode="coached"]');
        await sim.advance(50);
        // The list answers; the run itself is slow.
        sim.server.fault(GET, { delayMs: 1000 });
        await carpQuest(sim);
        await sim.advance(300);
        sim.click('#game-panel-rows .gi-row[data-mode="coached"]');
        await sim.advance(50);
        await sim.advance(1500);

        t.eq(sim.internals().ghostProfile(), null, 'the late run leaves no ghost');
        t.eq(sim.internals().ghostOn(), 0, 'and nothing on the water');
        t.eq(sim.localStorage.getItem(ghostKey(sim)), null, 'and nothing kept on the phone');
      }
    }
  ]
};
