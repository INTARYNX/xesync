'use strict';
// =====================================================================
// dev/sim/scenarios/offline.js - where the workout goes when the
// network is not there.
//
// The app has three answers to "save this session": it went to the
// account, it is on the phone until the next login, or it could not be
// stored at all. Each of those answers is a sentence on the screen, and
// each has to be true: a workout must never be lost, and never saved
// twice.
// =====================================================================

const { USER, PASSWORD } = require('../helpers');

const SAVE = '/rpc/save_workout';

function keys(sim) {
  return [...sim.native._prefs.keys()];
}

function storedWorkouts(sim) {
  return keys(sim).filter((k) => k.indexOf('workout_') === 0);
}

// A session the rower rowed, ready to be saved.
async function rowed(sim, seconds) {
  await t_helpers.loggedIn(sim);
  await t_helpers.connected(sim);
  await t_helpers.row(sim, { seconds: seconds || 6 });
}
const t_helpers = require('../helpers');

// A session as the app sends it: samples are
// [time, distance, strokes, spm, watts, heart rate, pace].
function payload() {
  return {
    version: 1,
    summary: { duration: 30, distance: 100, strokes: 12, calories: 5, avgSpm: 24, avgPace: 150, avgWatts: 150, avgHr: null },
    samples: [[0, 0, 0, 24, 150, null, 150], [1, 3, 1, 24, 150, null, 150], [2, 7, 2, 24, 150, null, 150]]
  };
}

module.exports = {
  group: 'offline',
  scenarios: [
    {
      name: 'offline/saves-to-the-account',
      covers: ['app/controller.js:onWorkoutSave', 'app/api.js:saveWorkout', 'app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        await sim.save();
        t.eq(sim.ui().overlay, 'postWorkout', 'the end of the session is shown');
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'the rower is told it is saved');
        t.eq(sim.text('pw-subtitle'), 'synced to your account', 'and that it went to the account');
        t.eq(sim.server.workoutsOf(USER).length, 1, 'the server has it');
        t.eq(storedWorkouts(sim).length, 0, 'nothing is left on the phone');
        t.check(sim.visible('pw-workouts-btn'), 'the WORKOUTS button is offered');
      }
    },
    {
      name: 'offline/saves-on-the-phone-without-an-account',
      covers: ['app/controller.js:onWorkoutSave', 'capacitor/bridge.src.js:saveData', 'app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 6 });
        await sim.save();
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'the rower is told it is saved');
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'and that it waits for the next login');
        t.eq(storedWorkouts(sim).length, 1, 'it is on the phone');
        const tag = storedWorkouts(sim)[0];
        t.match(tag, /^workout_\d{14}_[0-9a-f]{12}$/, 'under a tag the bridge recognises: ' + tag);
        const stored = JSON.parse(sim.native._prefs.get(tag));
        t.check(Array.isArray(stored.samples) && stored.samples.length > 0, 'with its samples');
        t.check(!sim.visible('pw-workouts-btn'), 'no WORKOUTS button without an account');
      }
    },
    {
      name: 'offline/server-never-answers',
      covers: ['app/controller.js:onWorkoutSave'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        sim.server.fault(SAVE, { mode: 'never' });
        sim.call('saveWorkout');
        await sim.advance(5000);
        t.eq(sim.ui().overlay, null, 'five seconds in, the app is still waiting');
        await sim.advance(6000);
        t.eq(sim.ui().overlay, 'postWorkout', 'after ten seconds it stops waiting');
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'and says the workout is on the phone');
        t.eq(storedWorkouts(sim).length, 1, 'it is on the phone');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and not on the server');
      }
    },
    {
      name: 'offline/slow-server-that-answers-too-late',
      covers: ['app/controller.js:onWorkoutSave', 'capacitor/bridge.src.js:uploadAck'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        sim.server.fault(SAVE, { delayMs: 15000 });
        sim.call('saveWorkout');
        await sim.advance(11000);
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'the app gave up on time and stored the workout');
        t.eq(storedWorkouts(sim).length, 1, 'it is on the phone');
        await sim.advance(5000);
        t.eq(sim.server.workoutsOf(USER).length, 1, 'the request landed after all');
        t.eq(storedWorkouts(sim).length, 0, 'and the copy on the phone was cleared, so it will not be sent twice');
      }
    },
    {
      name: 'offline/no-duplicate-at-the-next-login',
      covers: ['app/controller.js:onUploadWorkout', 'capacitor/bridge.src.js:reuploadStoredWorkouts'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        sim.server.fault(SAVE, { delayMs: 15000 });
        sim.call('saveWorkout');
        await sim.advance(16000);
        t.eq(sim.server.workoutsOf(USER).length, 1, 'the late answer saved it once');
        t.eq(storedWorkouts(sim).length, 0, 'the phone copy is gone');
        sim.call('doLogoff');
        await sim.advance(100);
        await sim.login(USER, PASSWORD);
        t.eq(sim.server.workoutsOf(USER).length, 1, 'logging in again does not send it a second time');
      }
    },
    {
      name: 'offline/server-refuses-the-workout',
      covers: ['app/controller.js:onWorkoutSave'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        sim.server.fault(SAVE, { mode: 'rows', rows: [{ status: 'error', error: 'Invalid or expired token' }] });
        await sim.save();
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'a refusal is not a lost workout: it goes on the phone');
        t.eq(storedWorkouts(sim).length, 1, 'it is on the phone');
      }
    },
    {
      name: 'offline/network-error-while-saving',
      covers: ['app/controller.js:onWorkoutSave'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        sim.server.fault(SAVE, { mode: 'network' });
        await sim.save();
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'the workout is kept on the phone');
        t.eq(storedWorkouts(sim).length, 1, 'it is on the phone');
      }
    },
    {
      name: 'offline/phone-storage-full',
      covers: ['app/controller.js:onWorkoutSave', 'app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 6 });
        sim.native._setStorageFails(true);
        await sim.save();
        t.eq(sim.text('pw-title'), 'SAVE FAILED', 'the rower is told it could not be saved');
        t.eq(sim.text('pw-subtitle'), 'could not store your workout', 'in plain words');
        t.eq(storedWorkouts(sim).length, 0, 'nothing was stored');
      }
    },
    {
      name: 'offline/leaving-without-saving',
      covers: ['app/ftms_integration.js:exitSession', 'app/controller.js:onWorkoutComplete', 'app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();
        await rowed(sim);
        await sim.exit();
        t.eq(sim.ui().overlay, 'postWorkout', 'the end of the session is shown');
        t.eq(sim.text('pw-title'), 'WORKOUT ENDED', 'without the word saved');
        t.eq(sim.text('pw-subtitle'), 'not saved', 'and it says so');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'nothing went to the server');
        t.eq(storedWorkouts(sim).length, 0, 'nothing is on the phone');
      }
    },
    {
      name: 'offline/stored-workout-is-sent-at-the-next-login',
      covers: ['capacitor/bridge.src.js:reuploadStoredWorkouts', 'app/controller.js:onUploadWorkout'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 6 });
        await sim.save();
        const tag = storedWorkouts(sim)[0];
        t.eq(storedWorkouts(sim).length, 1, 'the workout is waiting on the phone');
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        t.eq(sim.server.workoutsOf(USER).length, 1, 'logging in sends it to the account');
        t.eq(sim.server.workoutsOf(USER)[0].workout, tag, 'under the tag it was stored with');
        t.eq(storedWorkouts(sim).length, 0, 'and the phone forgets it');
      }
    },
    {
      name: 'offline/unreadable-stored-workout-is-kept',
      covers: ['app/controller.js:onUploadWorkout'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('workout_20260101120000_abcdef', '{not json');
          }
        });
        await sim.login(USER, PASSWORD);
        t.eq(storedWorkouts(sim).length, 1, 'an unreadable entry is not thrown away');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and nothing was sent');
        t.check(sim.console.error.some((l) => l.indexOf('unparseable stored workout') !== -1), 'the app says what happened');
      }
    },
    {
      name: 'offline/stored-workout-the-server-refuses-is-kept',
      covers: ['app/controller.js:onUploadWorkout'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('workout_20260101120000_abcdef', JSON.stringify(payload()));
            w.server.fault('/rpc/save_workout', { mode: 'rows', rows: [{ status: 'error', error: 'Invalid or expired token' }] });
          }
        });
        await sim.login(USER, PASSWORD);
        t.eq(storedWorkouts(sim).length, 1, 'a refusal leaves the workout on the phone');
      }
    },
    {
      name: 'offline/stored-workout-with-a-dead-token-is-kept',
      covers: ['app/controller.js:onUploadWorkout'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('workout_20260101120000_abcdef', JSON.stringify(payload()));
          }
        });
        await sim.login(USER, PASSWORD);
        t.eq(storedWorkouts(sim).length, 0, 'with a good token it goes through');
        // Now the same thing with a token the server no longer knows.
        const other = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('workout_20260101120000_abcdef', JSON.stringify(payload()));
            w.native._prefs.set('token', 'token-that-never-existed');
          }
        });
        t.eq(other.ui().screen, 'login', 'the dead token does not open the app');
        t.eq(storedWorkouts(other).length, 1, 'and the stored workout waits for a real login');
      }
    },
    {
      name: 'offline/boots-without-a-network',
      covers: ['app/controller.js:init'],
      async run(t) {
        const sim = await t.boot({ online: false });
        t.eq(sim.ui().offline, true, 'the app knows it is alone from the start');
        t.check(sim.visible('offline-notice'), 'and says so on the login screen');
      }
    },
    {
      name: 'offline/another-account-does-not-race-the-first-ones-ghost',
      covers: ['app/controller.js:cacheScopeOf', 'app/controller.js:loadCachedGhost', 'app/controller.js:onFtmsSessionStart'],
      async run(t) {
        const sim = await t.boot();
        const scope = USER + '@' + sim.ctx.XESYNC_CONFIG.apiBaseUrl;
        sim.server.addUser(USER, PASSWORD);
        sim.server.addUser('bob', PASSWORD);
        await sim.login(USER, PASSWORD);
        // The first account has a past run worth racing.
        const saved = sim.server.fetch('/rpc/save_workout', {
          body: JSON.stringify({ token: sim.ui().token, workout: 'workout_20230101120000_aaaaaaaaaaaa', data: payload() })
        });
        await sim.advance(200);
        await saved;
        await t.helpers.connected(sim);
        // The ghost belongs to the game: the rower picks CARP QUEST on the
        // screen that waits for the first stroke.
        sim.click('#game-panel-rows .gi-row[data-mode="run"]');
        await sim.advance(50);
        await t.helpers.row(sim, { seconds: 3 });
        t.check(!!sim.internals().ghostProfile(), 'the first account races its own ghost');
        t.check(!!sim.localStorage.getItem('xesync.ghostProfile.v2.' + scope), 'and keeps it on the phone');
        sim.call('doLogoff');
        await sim.advance(100);
        await sim.login('bob', PASSWORD);
        await t.helpers.connected(sim);
        sim.click('#game-panel-rows .gi-row[data-mode="run"]');
        await sim.advance(50);
        await t.helpers.row(sim, { seconds: 3 });
        t.eq(sim.internals().ghostProfile(), null, 'the second account has no ghost of its own, game or not');
        t.eq(sim.internals().ghostOn(), 0, 'and none on the water');
        t.check(!!sim.localStorage.getItem('xesync.ghostProfile.v2.' + scope), 'the first account keeps its own cache');
      }
    },
    {
      name: 'offline/old-phone-wide-caches-are-dropped',
      covers: ['app/controller.js:dropLegacyCaches'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.localStorage.setItem('xesync.ghostProfile.v1', '{"points":[[0,0,24]]}');
            w.localStorage.setItem('xesync.sessionCount.v1', '12');
          }
        });
        // They are dropped when a session starts and the app reads what the
        // phone kept for this rower.
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 3 });
        t.eq(sim.localStorage.getItem('xesync.ghostProfile.v1'), null, 'the ghost nobody owns is gone');
        t.eq(sim.localStorage.getItem('xesync.sessionCount.v1'), null, 'and so is the count');
      }
    },
    {
      name: 'offline/storage-that-refuses-everything',
      covers: ['app/controller.js:rememberDevice', 'app/controller.js:loadCachedGhost', 'app/controller.js:loadGameMode'],
      async run(t) {
        const sim = await t.boot();
        // A browser that answers "denied" to every storage access.
        Object.defineProperty(sim.ctx, 'localStorage', {
          configurable: true,
          get() { throw new Error('storage denied'); }
        });
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 4 });
        t.eq(sim.ui().screen, 'rowing', 'the session runs without any storage');
        await sim.save();
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'and the workout still reaches the account');
      }
    }
  ]
};
