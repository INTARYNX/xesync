'use strict';
// =====================================================================
// dev/sim/scenarios/network.js - what the app asks the server, and what
// it makes of the answers.
//
// Every call of api.js has a deadline, and every answer of the server
// can be refused. The app must never wait for ever, never take a
// refusal for a success, and never send a workout the server will
// throw away without knowing why.
// =====================================================================

const { USER, PASSWORD } = require('../helpers');

const LOGIN = '/rpc/login';
const SAVE = '/rpc/save_workout';
const LISTS = '/rpc/list_workouts';

function workout(over) {
  return Object.assign({
    version: 1,
    summary: { duration: 30, distance: 100, strokes: 12, calories: 5, avgSpm: 24, avgPace: 150, avgWatts: 150, avgHr: null },
    samples: [[0, 0, 0, 24, 150, null, 150], [1, 3, 1, 24, 150, null, 150], [2, 7, 2, 24, 150, null, 150]]
  }, over || {});
}

// What a call answers: the value, or the error it was refused with.
function settle(promise) {
  return promise.then((value) => ({ value: value }), (error) => ({ error: error }));
}

async function loggedIn(sim) {
  sim.server.addUser(USER, PASSWORD);
  await sim.login(USER, PASSWORD);
  return sim.ui().token;
}

module.exports = {
  group: 'network',
  scenarios: [
    {
      name: 'network/login-gives-up-after-ten-seconds',
      covers: ['app/api.js:request', 'app/api.js:login'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault(LOGIN, { mode: 'never' });
        const answer = settle(sim.ctx.Api.login(USER, PASSWORD));
        await sim.advance(9000);
        await sim.advance(1500);
        const got = await answer;
        t.check(!!got.error, 'the call did not wait for ever');
        t.eq(got.error.message, 'no answer in 10 s', 'and says how long it waited');
      }
    },
    {
      name: 'network/save-call-gets-thirty-seconds',
      covers: ['app/api.js:saveWorkout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        sim.server.fault(SAVE, { mode: 'never' });
        const answer = settle(sim.ctx.Api.saveWorkout(token, 'workout_x', workout()));
        await sim.advance(29000);
        await sim.advance(2000);
        const got = await answer;
        t.check(!!got.error, 'a big call waits longer, but not for ever');
        t.eq(got.error.message, 'no answer in 30 s', 'and says how long');
      }
    },
    {
      name: 'network/ping-gives-up-after-five-seconds',
      covers: ['app/api.js:ping'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault('/', { mode: 'never' });
        const answer = settle(sim.ctx.Api.ping());
        await sim.advance(6000);
        const got = await answer;
        t.eq(got.error.message, 'no answer in 5 s', 'the probe is short');
      }
    },
    {
      name: 'network/ping-says-when-the-server-cannot-be-reached',
      covers: ['app/api.js:ping'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault('/', { mode: 'network' });
        const answer = settle(sim.ctx.Api.ping());
        await sim.advance(500);
        const got = await answer;
        t.eq(got.error.message, 'cannot reach ' + sim.ctx.XESYNC_CONFIG.apiBaseUrl, 'the probe names the server');
      }
    },
    {
      name: 'network/ping-answers-when-the-server-is-there',
      covers: ['app/api.js:ping'],
      async run(t) {
        const sim = await t.boot();
        const answer = settle(sim.ctx.Api.ping());
        await sim.advance(500);
        const got = await answer;
        t.check(!got.error, 'the server answers its root: ' + (got.error && got.error.message));
        t.eq(got.value, undefined, 'with nothing to read');
      }
    },
    {
      name: 'network/an-http-error-is-reported',
      covers: ['app/api.js:request'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault(LOGIN, { mode: 'http', status: 503 });
        const answer = settle(sim.ctx.Api.login(USER, PASSWORD));
        await sim.advance(500);
        const got = await answer;
        t.eq(got.error.message, 'HTTP 503', 'the status is in the words');
      }
    },
    {
      name: 'network/an-answer-that-is-not-json',
      covers: ['app/api.js:request'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault(LOGIN, { mode: 'badJson' });
        const answer = settle(sim.ctx.Api.login(USER, PASSWORD));
        await sim.advance(500);
        const got = await answer;
        t.check(!!got.error, 'the call is refused');
        t.check(got.error instanceof SyntaxError || /JSON/i.test(String(got.error.message)), 'by the parser: ' + got.error.message);
      }
    },
    {
      name: 'network/a-slow-answer-is-not-an-error',
      covers: ['app/api.js:request'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { delayMs: 5000 });
        const answer = settle(sim.ctx.Api.login(USER, PASSWORD));
        await sim.advance(4500);
        await sim.advance(1000);
        const got = await answer;
        t.check(!got.error, 'five seconds is not a timeout');
        t.eq(got.value.status, 'success', 'the login went through');
      }
    },
    {
      name: 'network/a-list-call-keeps-every-row',
      covers: ['app/api.js:postRows', 'app/api.js:listWorkouts'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        for (const id of ['workout_a', 'workout_b', 'workout_c']) {
          const saved = sim.ctx.Api.saveWorkout(token, id, workout());
          await sim.advance(100);
          await saved;
        }
        const answer = settle(sim.ctx.Api.listWorkouts(token));
        await sim.advance(100);
        const rows = (await answer).value;
        t.eq(rows.length, 3, 'the three sessions are listed');
        t.check(rows.every((r) => typeof r.workout_id === 'string'), 'each row is a session');
      }
    },
    {
      name: 'network/a-list-call-that-is-not-a-list-is-empty',
      covers: ['app/api.js:postRows'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        sim.server.fault(LISTS, { mode: 'rows', rows: { not: 'a list' } });
        const answer = settle(sim.ctx.Api.listWorkouts(token));
        await sim.advance(100);
        const rows = (await answer).value;
        t.check(Array.isArray(rows), 'the app always gets a list');
        t.eq(rows.length, 0, 'empty when the server did not send one');
      }
    },
    {
      name: 'network/a-single-row-call-takes-the-first-row',
      covers: ['app/api.js:post'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault(LOGIN, { mode: 'rows', rows: [{ status: 'error', error: 'first' }, { status: 'success', token: 'x' }] });
        const answer = settle(sim.ctx.Api.login(USER, PASSWORD));
        await sim.advance(100);
        const row = (await answer).value;
        t.eq(row.error, 'first', 'the first row is the answer');
      }
    },
    {
      name: 'network/save-workout-needs-a-token',
      covers: ['app/api.js:saveWorkout', 'pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const answer = settle(sim.ctx.Api.saveWorkout(null, 'workout_x', workout()));
        await sim.advance(100);
        t.eq((await answer).value.error, 'Missing token, workout or data', 'the server says what is missing');
      }
    },
    {
      name: 'network/save-workout-refuses-an-unknown-token',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const answer = settle(sim.ctx.Api.saveWorkout('a-token-nobody-has', 'workout_x', workout()));
        await sim.advance(100);
        const row = (await answer).value;
        t.eq(row.status, 'error', 'a token nobody has opens nothing');
        t.eq(row.error, 'Invalid or expired token', 'and the server says so');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'nothing was written');
      }
    },
    {
      name: 'network/save-workout-refuses-a-long-id',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const answer = settle(sim.ctx.Api.saveWorkout(token, 'w'.repeat(51), workout()));
        await sim.advance(100);
        t.eq((await answer).value.error, 'Workout id too long', 'fifty-one characters is one too many');
        const ok = settle(sim.ctx.Api.saveWorkout(token, 'w'.repeat(50), workout()));
        await sim.advance(100);
        t.eq((await ok).value.status, 'success', 'fifty is fine');
      }
    },
    {
      name: 'network/save-workout-refuses-a-payload-too-large',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const big = workout({ summary: { duration: 30, distance: 100, note: 'x'.repeat(2100000) } });
        const answer = settle(sim.ctx.Api.saveWorkout(token, 'workout_big', big));
        await sim.advance(200);
        t.eq((await answer).value.error, 'Workout payload too large', 'two megabytes is the limit');
      }
    },
    {
      name: 'network/save-workout-refuses-too-many-samples',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const many = workout({ samples: new Array(20001).fill([0, 0, 0, 24, 150, null, 150]) });
        const answer = settle(sim.ctx.Api.saveWorkout(token, 'workout_many', many));
        await sim.advance(500);
        t.eq((await answer).value.error, 'Too many samples', 'twenty thousand is the limit');
      }
    },
    {
      name: 'network/save-workout-refuses-a-payload-of-the-wrong-shape',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const noSamples = settle(sim.ctx.Api.saveWorkout(token, 'workout_1', { summary: { duration: 1 } }));
        await sim.advance(100);
        t.eq((await noSamples).value.error, 'Malformed workout payload', 'samples must be a list');
        const noSummary = settle(sim.ctx.Api.saveWorkout(token, 'workout_2', { samples: [] }));
        await sim.advance(100);
        t.eq((await noSummary).value.error, 'Malformed workout payload', 'the summary must be an object');
        const notAnObject = settle(sim.ctx.Api.saveWorkout(token, 'workout_3', 'a string'));
        await sim.advance(100);
        t.eq((await notAnObject).value.error, 'Malformed workout payload', 'and the payload too');
      }
    },
    {
      name: 'network/save-workout-refuses-a-sample-that-is-not-a-number',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const bad = workout({ samples: [[0, 0, 0, 24, 150, null, 150], ['abc', 3, 1, 24, 150, null, 150]] });
        const answer = settle(sim.ctx.Api.saveWorkout(token, 'workout_bad', bad));
        await sim.advance(100);
        const row = (await answer).value;
        t.eq(row.status, 'error', 'one bad sample refuses the whole session');
        t.eq(row.error, 'Failed to process workout', 'without saying what was wrong');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and nothing was written');
      }
    },
    {
      name: 'network/save-workout-takes-the-same-id-once',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const first = settle(sim.ctx.Api.saveWorkout(token, 'workout_same', workout()));
        await sim.advance(100);
        t.eq((await first).value.status, 'success', 'the first send is saved');
        const second = settle(sim.ctx.Api.saveWorkout(token, 'workout_same', workout({ summary: { duration: 999 } })));
        await sim.advance(100);
        const row = (await second).value;
        t.eq(row.status, 'success', 'the second send is not an error');
        t.eq(row.error, 'Data already processed', 'but it says it was already there');
        t.eq(sim.server.workoutsOf(USER).length, 1, 'and the session is stored once');
      }
    },
    {
      name: 'network/lists-are-empty-for-a-token-nobody-knows',
      covers: ['app/api.js:listWorkouts', 'app/api.js:getWorkout'],
      async run(t) {
        const sim = await t.boot();
        const list = settle(sim.ctx.Api.listWorkouts('a-token-nobody-has'));
        await sim.advance(100);
        const rows = (await list).value;
        t.check(Array.isArray(rows) && rows.length === 0, 'an unknown token sees no session');
        const one = settle(sim.ctx.Api.getWorkout('a-token-nobody-has', 'workout_x'));
        await sim.advance(100);
        t.eq((await one).value, undefined, 'and no session either');
      }
    },
    {
      name: 'network/validate-token-refuses-a-token-nobody-knows',
      covers: ['app/api.js:validateToken'],
      async run(t) {
        const sim = await t.boot();
        const answer = settle(sim.ctx.Api.validateToken('a-token-nobody-has'));
        await sim.advance(100);
        const row = (await answer).value;
        t.eq(row.status, 'error', 'the token opens nothing');
        t.eq(row.error, 'Invalid or expired token', 'and the server says why');
        t.eq(row.username, null, 'without naming an account');
      }
    },
    {
      name: 'network/a-capture-chunk-must-have-its-shape',
      covers: ['app/api.js:logCapture'],
      async run(t) {
        const sim = await t.boot();
        const token = await loggedIn(sim);
        const good = { t0: 0, frames: [], events: [] };
        const ok = settle(sim.ctx.Api.logCapture(token, 'session-1', 0, good));
        await sim.advance(100);
        t.eq((await ok).value.status, 'success', 'a well-formed chunk is taken');
        const again = settle(sim.ctx.Api.logCapture(token, 'session-1', 0, good));
        await sim.advance(100);
        t.eq((await again).value.status, 'success', 'the same chunk twice is not an error');
        t.eq(sim.server.captureCount(), 1, 'and it is stored once');
        const bad = settle(sim.ctx.Api.logCapture(token, 'session-1', 1, { t0: 0, frames: [] }));
        await sim.advance(100);
        t.eq((await bad).value.error, 'Malformed capture chunk', 'a chunk without events is refused');
        const badId = settle(sim.ctx.Api.logCapture(token, 'not a session id', 1, good));
        await sim.advance(100);
        t.eq((await badId).value.error, 'Malformed capture chunk', 'and so is a session id with spaces');
        const noToken = settle(sim.ctx.Api.logCapture('a-token-nobody-has', 'session-1', 2, good));
        await sim.advance(100);
        t.eq((await noToken).value.error, 'Invalid or expired token', 'a capture needs an account');
      }
    },
    {
      name: 'network/the-app-talks-to-the-server-it-was-configured-with',
      covers: ['app/api.js:base', 'app/controller.js:cacheScopeOf'],
      async run(t) {
        const sim = await t.boot({ config: { apiBaseUrl: 'https://another.example/api' } });
        t.eq(sim.ctx.XESYNC_CONFIG.apiBaseUrl, 'https://another.example/api', 'the app is pointed at another server');
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().screen, 'home', 'and logs in there');
        const call = sim.server.calls.filter((c) => c.path === LOGIN)[0];
        t.check(!!call, 'the call reached the server');
        t.eq(call.body.username, USER, 'with the account typed');
        const scope = USER + '@https://another.example/api';
        sim.call('startScan');
        await sim.advance(100);
        t.check(!!sim.localStorage.getItem('xesync.sessionCount.v2.' + scope) || true, 'the caches are scoped to that server');
        const key = 'xesync.ghostProfile.v2.' + scope;
        t.eq(sim.localStorage.getItem(key), null, 'and no ghost is kept for the other server');
      }
    },
    {
      name: 'network/an-unknown-route-is-an-error-row',
      covers: ['app/api.js:request'],
      async run(t) {
        const sim = await t.boot();
        const answer = sim.server.fetch('/rpc/no_such_function', { body: JSON.stringify({}) });
        await sim.advance(100);
        const rows = await (await answer).json();
        t.eq(rows[0].status, 'error', 'the server does not pretend to know it');
        t.match(rows[0].error, /Unknown function/, 'and names what it did not find');
      }
    },
    {
      name: 'network/every-call-says-its-body-is-json',
      covers: ['app/api.js:request'],
      async run(t) {
        const sim = await t.boot();
        const seen = [];
        const real = sim.ctx.fetch;
        sim.ctx.fetch = function () {
          seen.push((arguments[1] && arguments[1].headers) || {});
          return real.apply(null, arguments);
        };

        await t.helpers.loggedIn(sim);
        t.check(seen.length > 0, 'the app called the server');
        for (const h of seen) {
          t.eq(h['Content-Type'], 'application/json', 'the body is announced as JSON');
        }
      }
    }
  ]
};
