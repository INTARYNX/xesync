'use strict';
// =====================================================================
// dev/sim/scenarios/server_contract.js - what the server promises.
//
// Every route web_anon can reach, checked against the SQL it copies:
// the guards, the strings, the shape of the answer. A refusal is a row
// that says so, and the answer is HTTP 200 anyway - the status is in
// the row, never in the HTTP code.
//
// The scenarios go through sim.server.fetch, and through the app's own
// Api where the app has one.
// =====================================================================

const { USER, PASSWORD } = require('../helpers');

const RPC = {
  register: '/rpc/register',
  login: '/rpc/login',
  validate_token: '/rpc/validate_token',
  verify_email: '/rpc/verify_email',
  resend_verification: '/rpc/resend_verification',
  save_workout: '/rpc/save_workout',
  list_workouts: '/rpc/list_workouts',
  get_workout: '/rpc/get_workout',
  list_workout_scores: '/rpc/list_workout_scores',
  list_workout_kois: '/rpc/list_workout_kois',
  list_workout_daily_pars: '/rpc/list_workout_daily_pars',
  log_capture: '/rpc/log_capture',
  list_captures: '/rpc/list_captures',
  get_capture: '/rpc/get_capture',
  log_rawdata: '/rpc/log_rawdata',
  request_password_reset: '/rpc/request_password_reset',
  reset_password_with_token: '/rpc/reset_password_with_token',
  change_password: '/rpc/change_password',
  delete_account: '/rpc/delete_account',
  delete_workout: '/rpc/delete_workout',
  export_account: '/rpc/export_account'
};

// One call to the server: the rows it answers with.
async function rpc(sim, path, body) {
  const answer = sim.server.fetch(path, { method: 'POST', body: JSON.stringify(body) });
  await sim.advance(120);
  const res = await answer;
  return res.json();
}

// The same, but the HTTP status is kept too: a refusal is still a 200.
async function call(sim, path, body) {
  const answer = sim.server.fetch(path, { method: 'POST', body: JSON.stringify(body) });
  await sim.advance(120);
  const res = await answer;
  return { status: res.status, rows: await res.json() };
}

// An account and a token for it: the phone already had one.
function account(sim, name, password, extra) {
  sim.server.addUser(name || USER, password || PASSWORD, extra);
  return sim.server.issueToken(name || USER);
}

// The payload of a session, as the app sends it.
function payload(extra) {
  return Object.assign({
    version: 1,
    summary: {
      duration: 60, distance: 240, strokes: 30, calories: 210,
      avgSpm: 24.5, avgPace: 108, avgWatts: 145, avgHr: 142
    },
    samples: [
      [0, 0, 0, 24, 150, null, 150],
      [30, 120, 15, 24, 150, null, 150],
      [60, 240, 30, 24, 150, null, 150]
    ]
  }, extra || {});
}

module.exports = {
  group: 'server',
  scenarios: [
    {
      name: 'server/register-queues-a-verification-email',
      covers: ['pgsql/xesync_schema.sql:register', 'pgsql/API.md:register'],
      async run(t) {
        const sim = await t.boot();
        const rows = await rpc(sim, RPC.register, { username: 'alice', email: 'Alice@Example.COM', password: 'secret123' });
        t.eq(rows.length, 1, 'one row');
        t.eq(rows[0].status, 'success', 'the account is created');
        t.eq(rows[0].error, null, 'with no error');
        const mail = sim.server.emails();
        t.eq(mail.length, 1, 'one email is queued');
        t.eq(mail[0].to, 'alice@example.com', 'the address is trimmed and lowered');
        t.eq(mail[0].subject, 'Confirm your XEsync Rowing account', 'the subject is the one the SQL writes');
        t.includes(mail[0].body, 'Hi alice,', 'the body greets the rower by name');
        t.includes(mail[0].body, 'https://xesync.intarynx.com/verify.html?token=', 'and carries the verification link');
        // The account is inactive until the link is followed.
        const login = await rpc(sim, RPC.login, { username: 'alice', password: 'secret123' });
        t.eq(login[0].status, 'error', 'the new account cannot log in yet');
        t.eq(login[0].error, 'Please verify your email first', 'the server says why');
        t.eq(login[0].token, null, 'and gives no token');
      }
    },
    {
      name: 'server/register-refuses-the-fields-the-sql-refuses',
      covers: ['pgsql/xesync_schema.sql:register'],
      async run(t) {
        const sim = await t.boot();
        const cases = [
          [{ username: 'ab', email: 'a@b.co', password: 'secret123' }, 'Username must be at least 3 characters'],
          [{ username: 'a b', email: 'a@b.co', password: 'secret123' }, 'Username cannot contain spaces'],
          [{ username: 'alice', email: 'a@b.co', password: 'short' }, 'Password must be at least 8 characters'],
          [{ username: 'alice', email: 'not-an-email', password: 'secret123' }, 'Invalid email address'],
          [{ username: 'alice', email: null, password: 'secret123' }, 'Missing fields']
        ];
        for (const [body, why] of cases) {
          const rows = await rpc(sim, RPC.register, body);
          t.eq(rows[0].status, 'error', why + ': refused');
          t.eq(rows[0].error, why, 'the server says why');
        }
        t.eq(sim.server.emails().length, 0, 'no email was queued');
      }
    },
    {
      name: 'server/register-refuses-a-name-or-an-address-already-taken',
      covers: ['pgsql/xesync_schema.sql:register'],
      async run(t) {
        const sim = await t.boot();
        const first = await rpc(sim, RPC.register, { username: 'alice', email: 'alice@example.com', password: 'secret123' });
        t.eq(first[0].status, 'success', 'the first account is created');
        const name = await rpc(sim, RPC.register, { username: 'ALICE', email: 'other@example.com', password: 'secret123' });
        t.eq(name[0].status, 'error', 'the name is refused');
        t.eq(name[0].error, 'Username already taken', 'the server says why');
        const mail = await rpc(sim, RPC.register, { username: 'bob', email: 'Alice@Example.com', password: 'secret123' });
        t.eq(mail[0].status, 'error', 'the address is refused');
        t.eq(mail[0].error, 'Email already registered', 'the server says why');
      }
    },
    {
      name: 'server/verify-email-activates-the-account',
      covers: ['pgsql/xesync_schema.sql:verify_email'],
      async run(t) {
        const sim = await t.boot();
        await rpc(sim, RPC.register, { username: 'alice', email: 'alice@example.com', password: 'secret123' });
        const link = sim.server.verificationToken('alice');
        t.check(!!link, 'a verification link is waiting');
        const rows = await rpc(sim, RPC.verify_email, { token: link });
        t.eq(rows[0].status, 'success', 'the account is activated');
        t.eq(rows[0].username, 'alice', 'the server says whose it is');
        t.eq(rows[0].error, null, 'with no error');
        const login = await rpc(sim, RPC.login, { username: 'alice', password: 'secret123' });
        t.eq(login[0].status, 'success', 'the account can log in now');
        t.check(!!login[0].token, 'with a token');
        // The link is single-use.
        const again = await rpc(sim, RPC.verify_email, { token: link });
        t.eq(again[0].status, 'error', 'the same link cannot be used twice');
        t.eq(again[0].error, 'Invalid or already-used token', 'the server says why');
      }
    },
    {
      name: 'server/verify-email-refuses-an-unknown-or-an-expired-link',
      covers: ['pgsql/xesync_schema.sql:verify_email'],
      async run(t) {
        const sim = await t.boot();
        const unknown = await rpc(sim, RPC.verify_email, { token: 'not-a-link' });
        t.eq(unknown[0].status, 'error', 'an unknown link is refused');
        t.eq(unknown[0].error, 'Invalid or already-used token', 'the server says why');
        const missing = await rpc(sim, RPC.verify_email, { token: null });
        t.eq(missing[0].status, 'error', 'a request with no link is refused');
        t.eq(missing[0].error, 'Missing token', 'the server says why');
        // A link lasts a day.
        await rpc(sim, RPC.register, { username: 'alice', email: 'alice@example.com', password: 'secret123' });
        const link = sim.server.verificationToken('alice');
        await sim.advance(25 * 3600 * 1000);
        const expired = await rpc(sim, RPC.verify_email, { token: link });
        t.eq(expired[0].status, 'error', 'a link older than a day is refused');
        t.eq(expired[0].error, 'Token expired — request a new one', 'the server says why');
      }
    },
    {
      name: 'server/resend-verification-always-says-success',
      covers: ['pgsql/xesync_schema.sql:resend_verification'],
      async run(t) {
        const sim = await t.boot();
        const unknown = await rpc(sim, RPC.resend_verification, { email: 'nobody@example.com' });
        t.eq(unknown[0].status, 'success', 'an unknown address is not refused');
        t.eq(unknown[0].error, null, 'with no error');
        t.eq(sim.server.emails().length, 0, 'and no email is queued');
        const missing = await rpc(sim, RPC.resend_verification, { email: null });
        t.eq(missing[0].status, 'error', 'a request with no address is refused');
        t.eq(missing[0].error, 'Missing email', 'the server says why');
        // A waiting account gets a new link, and the old one dies.
        await rpc(sim, RPC.register, { username: 'alice', email: 'alice@example.com', password: 'secret123' });
        const first = sim.server.verificationToken('alice');
        const rows = await rpc(sim, RPC.resend_verification, { email: 'alice@example.com' });
        t.eq(rows[0].status, 'success', 'the request is taken');
        t.eq(sim.server.emails().length, 2, 'a second email is queued');
        const second = sim.server.verificationToken('alice');
        t.ne(second, first, 'the link is a new one');
        const old = await rpc(sim, RPC.verify_email, { token: first });
        t.eq(old[0].error, 'Invalid or already-used token', 'the old link is dead');
        const fresh = await rpc(sim, RPC.verify_email, { token: second });
        t.eq(fresh[0].status, 'success', 'the new one works');
      }
    },
    {
      name: 'server/login-refuses-a-wrong-password-and-an-unknown-account',
      covers: ['pgsql/xesync_schema.sql:login'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        const wrong = await rpc(sim, RPC.login, { username: USER, password: 'wrong-one' });
        t.eq(wrong[0].status, 'error', 'a wrong password is refused');
        t.eq(wrong[0].error, 'Invalid username or password', 'the server says why');
        t.eq(wrong[0].token, null, 'with no token');
        const nobody = await rpc(sim, RPC.login, { username: 'nobody', password: PASSWORD });
        t.eq(nobody[0].error, 'Invalid username or password', 'an unknown account is refused the same way');
        const missing = await rpc(sim, RPC.login, { username: null, password: PASSWORD });
        t.eq(missing[0].error, 'Missing username or password', 'a login with no name is refused');
        const ok = await rpc(sim, RPC.login, { username: USER.toUpperCase(), password: PASSWORD });
        t.eq(ok[0].status, 'success', 'the name is not case sensitive');
        t.eq(ok[0].username_out, USER.toUpperCase(), 'the answer carries the name that was typed');
      }
    },
    {
      name: 'server/login-replaces-the-previous-token',
      covers: ['pgsql/xesync_schema.sql:login'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        const first = await rpc(sim, RPC.login, { username: USER, password: PASSWORD });
        const second = await rpc(sim, RPC.login, { username: USER, password: PASSWORD });
        t.check(!!first[0].token, 'the first login gives a token');
        t.ne(second[0].token, first[0].token, 'the second gives another one');
        const old = await rpc(sim, RPC.validate_token, { token: first[0].token });
        t.eq(old[0].status, 'error', 'the first token opens nothing any more');
        t.eq(old[0].error, 'Invalid or expired token', 'the server says why');
      }
    },
    {
      name: 'server/validate-token-refuses-a-dead-token-and-a-missing-one',
      covers: ['pgsql/xesync_schema.sql:validate_token'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const rows = await rpc(sim, RPC.validate_token, { token });
        t.eq(rows[0].status, 'success', 'a live token is accepted');
        t.eq(rows[0].username, USER, 'and the server says whose it is');
        t.eq(rows[0].error, null, 'with no error');
        sim.server.expireToken(token);
        const dead = await rpc(sim, RPC.validate_token, { token });
        t.eq(dead[0].status, 'error', 'a dead token is refused');
        t.eq(dead[0].error, 'Invalid or expired token', 'the server says why');
        t.eq(dead[0].username, null, 'with no name');
        const missing = await rpc(sim, RPC.validate_token, { token: null });
        t.eq(missing[0].status, 'error', 'a request with no token is refused');
        t.eq(missing[0].error, 'Missing token', 'the server says why');
      }
    },
    {
      name: 'server/save-workout-writes-the-session',
      covers: ['pgsql/xesync_schema.sql:save_workout', 'app/api.js:saveWorkout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        // Through the app's own call, the way the app saves a session.
        const answer = sim.ctx.Api.saveWorkout(token, 'workout_20261127153012_abc123', payload());
        await sim.advance(200);
        const row = await answer;
        t.eq(row.status, 'success', 'the session is taken');
        t.eq(row.error, null, 'with no error');
        t.eq(sim.server.workoutsOf(USER).length, 1, 'one session is stored');
        const rows = await rpc(sim, RPC.list_workouts, { token });
        t.eq(rows.length, 1, 'and it is in the list');
        t.eq(rows[0].workout_id, 'workout_20261127153012_abc123', 'with its id');
        t.eq(rows[0].duration_sec, 60, 'the duration is there');
        t.eq(rows[0].distance_m, 240, 'the distance is there');
        t.eq(rows[0].total_strokes, 30, 'the strokes are there');
        t.eq(rows[0].calories, 210, 'the calories are there');
        t.eq(rows[0].avg_spm, 24.5, 'the cadence is there');
        t.eq(rows[0].avg_pace_sec, 108, 'the pace is there');
        t.eq(rows[0].avg_watts, 145, 'the power is there');
        t.eq(rows[0].avg_hr, 142, 'the heart rate is there');
        t.check(!!rows[0].workout_date, 'the date is there');
      }
    },
    {
      name: 'server/save-workout-refuses-an-unknown-token',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        account(sim);
        const rows = await rpc(sim, RPC.save_workout, { token: 'nope', workout: 'workout_1', data: payload() });
        t.eq(rows[0].status, 'error', 'the session is refused');
        t.eq(rows[0].error, 'Invalid or expired token', 'the server says why');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and nothing was written');
        const missing = await rpc(sim, RPC.save_workout, { token: null, workout: 'workout_1', data: payload() });
        t.eq(missing[0].error, 'Missing token, workout or data', 'a request with a field missing is refused');
      }
    },
    {
      name: 'server/save-workout-refuses-a-workout-id-too-long',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const rows = await rpc(sim, RPC.save_workout, { token, workout: 'w'.repeat(51), data: payload() });
        t.eq(rows[0].status, 'error', 'an id of more than fifty characters is refused');
        t.eq(rows[0].error, 'Workout id too long', 'the server says why');
        const ok = await rpc(sim, RPC.save_workout, { token, workout: 'w'.repeat(50), data: payload() });
        t.eq(ok[0].status, 'success', 'fifty characters are still fine');
      }
    },
    {
      name: 'server/save-workout-refuses-a-payload-too-large',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const big = payload({ pad: 'x'.repeat(2 * 1024 * 1024) });
        const rows = await rpc(sim, RPC.save_workout, { token, workout: 'workout_big', data: big });
        t.eq(rows[0].status, 'error', 'a payload over two megabytes is refused');
        t.eq(rows[0].error, 'Workout payload too large', 'the server says why');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and nothing was written');
      }
    },
    {
      name: 'server/save-workout-refuses-too-many-samples',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const many = payload({ samples: new Array(20001).fill([0, 0, 0, 0, 0, null, 0]) });
        const rows = await rpc(sim, RPC.save_workout, { token, workout: 'workout_many', data: many });
        t.eq(rows[0].status, 'error', 'more than twenty thousand samples are refused');
        t.eq(rows[0].error, 'Too many samples', 'the server says why');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and nothing was written');
        const limit = payload({ samples: new Array(20000).fill([0, 0, 0, 0, 0, null, 0]) });
        const ok = await rpc(sim, RPC.save_workout, { token, workout: 'workout_limit', data: limit });
        t.eq(ok[0].status, 'success', 'twenty thousand samples are taken');
      }
    },
    {
      name: 'server/save-workout-refuses-a-malformed-payload',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const cases = [
          [payload({ summary: 'not an object' }), 'the summary is not an object'],
          [payload({ samples: { not: 'an array' } }), 'the samples are not an array'],
          [payload({ summary: undefined }), 'there is no summary'],
          [payload({ samples: undefined }), 'there are no samples']
        ];
        for (const [data, why] of cases) {
          const rows = await rpc(sim, RPC.save_workout, { token, workout: 'workout_bad', data });
          t.eq(rows[0].status, 'error', why + ': refused');
          t.eq(rows[0].error, 'Malformed workout payload', 'the server says why');
        }
        t.eq(sim.server.workoutsOf(USER).length, 0, 'nothing was written');
      }
    },
    {
      name: 'server/save-workout-refuses-a-sample-that-is-not-a-number',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const rows = await rpc(sim, RPC.save_workout, {
          token, workout: 'workout_bad',
          data: payload({ samples: [['not a number', 0, 0, 24, 150, null, 150]] })
        });
        t.eq(rows[0].status, 'error', 'a sample that is not a number is refused');
        t.eq(rows[0].error, 'Failed to process workout', 'the server says why, and says nothing more');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and nothing was written');
        const short = await rpc(sim, RPC.save_workout, {
          token, workout: 'workout_short', data: payload({ samples: [[0, 0]] })
        });
        t.eq(short[0].error, 'Failed to process workout', 'a sample that misses its fields is refused the same way');
      }
    },
    {
      name: 'server/save-workout-says-data-already-processed',
      covers: ['pgsql/xesync_schema.sql:save_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const first = await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        t.eq(first[0].status, 'success', 'the session is taken');
        t.eq(first[0].error, null, 'with no error');
        const again = await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        t.eq(again[0].status, 'success', 'the same session sent again is not a refusal');
        t.eq(again[0].error, 'Data already processed', 'the server says it was already processed');
        const rows = await rpc(sim, RPC.list_workouts, { token });
        t.eq(rows.length, 1, 'and it is stored once');
      }
    },
    {
      name: 'server/the-lists-are-empty-for-an-invalid-token',
      covers: [
        'pgsql/xesync_schema.sql:list_workouts',
        'pgsql/xesync_schema.sql:list_workout_scores',
        'pgsql/xesync_schema.sql:list_workout_daily_pars',
        'pgsql/xesync_schema.sql:list_workout_kois',
        'pgsql/xesync_schema.sql:list_captures',
        'pgsql/xesync_schema.sql:get_capture',
        'pgsql/xesync_schema.sql:get_workout'
      ],
      async run(t) {
        const sim = await t.boot();
        const lists = [
          RPC.list_workouts, RPC.list_workout_scores, RPC.list_workout_daily_pars,
          RPC.list_workout_kois, RPC.list_captures
        ];
        for (const path of lists) {
          const rows = await rpc(sim, path, { token: 'nope' });
          t.eq(rows.length, 0, path + ': an invalid token answers an empty list, never an error');
        }
        const cap = await rpc(sim, RPC.get_capture, { token: 'nope', session_id: 'cap_1' });
        t.eq(cap.length, 0, 'get_capture: an invalid token answers an empty list');
        const one = await rpc(sim, RPC.get_workout, { token: 'nope', workout: 'workout_1' });
        t.eq(one.length, 0, 'get_workout: an invalid token answers an empty list');
      }
    },
    {
      name: 'server/list-workouts-returns-the-columns-the-sql-returns',
      covers: ['pgsql/xesync_schema.sql:list_workouts'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        const rows = await rpc(sim, RPC.list_workouts, { token });
        t.eq(rows.length, 1, 'one row');
        t.eq(
          Object.keys(rows[0]).sort().join(','),
          'avg_hr,avg_pace_sec,avg_spm,avg_watts,calories,distance_m,duration_sec,total_strokes,workout_date,workout_id',
          'the row has the ten columns the SQL returns, and no more'
        );
      }
    },
    {
      name: 'server/scores-kois-and-pars-only-list-what-there-is',
      covers: [
        'pgsql/xesync_schema.sql:list_workout_scores',
        'pgsql/xesync_schema.sql:list_workout_kois',
        'pgsql/xesync_schema.sql:list_workout_daily_pars'
      ],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_plain', data: payload() });
        await sim.advance(1000);
        await rpc(sim, RPC.save_workout, {
          token, workout: 'workout_koi', data: payload({ runScore: { score: 900, fish: { name: 'koi', count: 3 } } })
        });
        await sim.advance(1000);
        await rpc(sim, RPC.save_workout, {
          token, workout: 'workout_par', data: payload({ runScore: { score: 700, dailyPar: { reached: true } } })
        });
        const scores = await rpc(sim, RPC.list_workout_scores, { token });
        t.eq(scores.length, 2, 'the two sessions that have a score are listed');
        t.eq(scores[0].workout_id, 'workout_par', 'the newest first');
        t.eq(scores[0].run_score, 700, 'with the score');
        t.eq(scores[1].workout_id, 'workout_koi', 'then the older one');
        t.eq(scores[1].run_score, 900, 'with its score');
        const kois = await rpc(sim, RPC.list_workout_kois, { token });
        t.eq(kois.length, 1, 'only the session that landed a koi is listed');
        t.eq(kois[0].workout_id, 'workout_koi', 'the one that landed it');
        t.eq(kois[0].koi_landed, true, 'the koi is there');
        t.eq(kois[0].koi_count, 3, 'and how many');
        const pars = await rpc(sim, RPC.list_workout_daily_pars, { token });
        t.eq(pars.length, 1, 'only the session that met the par is listed');
        t.eq(pars[0].workout_id, 'workout_par', 'the one that met it');
        t.eq(pars[0].daily_par_reached, true, 'the par is there');
      }
    },
    {
      name: 'server/get-workout-returns-the-samples-without-the-stroke-counter',
      covers: ['pgsql/xesync_schema.sql:get_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        const rows = await rpc(sim, RPC.get_workout, { token, workout: 'workout_1' });
        t.eq(rows.length, 1, 'one row');
        t.eq(rows[0].workout_id, 'workout_1', 'the session that was asked for');
        t.eq(rows[0].samples.length, 3, 'with its samples');
        t.eq(
          JSON.stringify(rows[0].samples[1]),
          '[30,120,24,150,null,150]',
          'the sample is time, distance, cadence, power, heart rate and pace - the stroke counter is gone'
        );
      }
    },
    {
      name: 'server/get-workout-is-empty-for-an-unknown-session',
      covers: ['pgsql/xesync_schema.sql:get_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const other = account(sim, 'bob', PASSWORD);
        await rpc(sim, RPC.save_workout, { token: other, workout: 'workout_bob', data: payload() });
        const unknown = await rpc(sim, RPC.get_workout, { token, workout: 'workout_nope' });
        t.eq(unknown.length, 0, 'an unknown session answers an empty list');
        const theirs = await rpc(sim, RPC.get_workout, { token, workout: 'workout_bob' });
        t.eq(theirs.length, 0, "another rower's session is not shown");
      }
    },
    {
      name: 'server/log-rawdata-refuses-what-the-sql-refuses',
      covers: ['pgsql/xesync_schema.sql:log_rawdata'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const rows = await rpc(sim, RPC.log_rawdata, { token, date: '23/05/2026 18:44:12.123', data: '02 1c 00 4d 01' });
        t.eq(rows.length, 1, 'one row');
        t.eq(rows[0].status, 'ok', 'the frame is taken');
        t.eq(Object.keys(rows[0]).length, 1, 'the row has the one column the SQL returns');
        const dead = await rpc(sim, RPC.log_rawdata, { token: 'nope', date: '23/05/2026 18:44:12.123', data: '02 1c' });
        t.eq(dead[0].status, 'error', 'a dead token refuses the frame');
        const big = await rpc(sim, RPC.log_rawdata, { token, date: '23/05/2026 18:44:12.123', data: 'x'.repeat(513) });
        t.eq(big[0].status, 'error', 'a frame over 512 characters is refused');
        const missing = await rpc(sim, RPC.log_rawdata, { token, date: '23/05/2026 18:44:12.123', data: null });
        t.eq(missing[0].status, 'error', 'a frame that is not there is refused');
        // The old two-argument form: a no-op that still says ok.
        const legacy = await rpc(sim, RPC.log_rawdata, { date: '23/05/2026 18:44:12.123', data: '02 1c' });
        t.eq(legacy[0].status, 'ok', 'the form without a token is a no-op that says ok');
      }
    },
    {
      name: 'server/log-capture-takes-a-chunk-and-takes-it-again',
      covers: ['pgsql/xesync_schema.sql:log_capture'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const id = 'cap_20261127153012_k3f9';
        const chunk = {
          v: 1, capture: id, seq: 0, t0: 1700000000000,
          frames: [[0, '2,40,0,1']], events: [[0, 'connect']],
          meta: { appVersion: '2.06+capture', gameMode: 'run' }
        };
        const first = await rpc(sim, RPC.log_capture, { token, session_id: id, seq: 0, chunk });
        t.eq(first[0].status, 'success', 'the chunk is taken');
        t.eq(first[0].error, null, 'with no error');
        const again = await rpc(sim, RPC.log_capture, { token, session_id: id, seq: 0, chunk });
        t.eq(again[0].status, 'success', 'the same chunk sent again is not a refusal');
        t.eq(again[0].error, null, 'with no error either');
        t.eq(sim.server.captureCount(), 1, 'and it is stored once');
      }
    },
    {
      name: 'server/log-capture-refuses-the-chunks-the-sql-refuses',
      covers: ['pgsql/xesync_schema.sql:log_capture'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const good = { v: 1, capture: 'cap_1', seq: 0, t0: 1700000000000, frames: [], events: [] };
        const dead = await rpc(sim, RPC.log_capture, { token: 'nope', session_id: 'cap_1', seq: 0, chunk: good });
        t.eq(dead[0].status, 'error', 'a dead token refuses the chunk');
        t.eq(dead[0].error, 'Invalid or expired token', 'the server says why');
        const badId = await rpc(sim, RPC.log_capture, { token, session_id: 'not a session id', seq: 0, chunk: good });
        t.eq(badId[0].error, 'Malformed capture chunk', 'a session id with spaces is refused');
        const badSeq = await rpc(sim, RPC.log_capture, { token, session_id: 'cap_1', seq: -1, chunk: good });
        t.eq(badSeq[0].error, 'Malformed capture chunk', 'a negative part is refused');
        const noFrames = await rpc(sim, RPC.log_capture, {
          token, session_id: 'cap_1', seq: 0, chunk: { v: 1, t0: 1700000000000, events: [] }
        });
        t.eq(noFrames[0].error, 'Malformed capture chunk', 'a chunk without frames is refused');
        const noEvents = await rpc(sim, RPC.log_capture, {
          token, session_id: 'cap_1', seq: 0, chunk: { v: 1, t0: 1700000000000, frames: [] }
        });
        t.eq(noEvents[0].error, 'Malformed capture chunk', 'a chunk without events is refused');
        const badT0 = await rpc(sim, RPC.log_capture, {
          token, session_id: 'cap_1', seq: 0, chunk: { v: 1, t0: '1700000000000', frames: [], events: [] }
        });
        t.eq(badT0[0].error, 'Malformed capture chunk', 'a chunk whose t0 is a string is refused');
        const big = await rpc(sim, RPC.log_capture, {
          token, session_id: 'cap_1', seq: 0,
          chunk: { v: 1, t0: 1700000000000, frames: [[0, 'x'.repeat(300000)]], events: [] }
        });
        t.eq(big[0].error, 'Capture chunk too large', 'a chunk over 256 kB is refused');
        const many = await rpc(sim, RPC.log_capture, {
          token, session_id: 'cap_1', seq: 0,
          chunk: { v: 1, t0: 1700000000000, frames: new Array(2001).fill([0, 'a,b']), events: [] }
        });
        t.eq(many[0].error, 'Too many records', 'a chunk with more than 2000 frames is refused');
        t.eq(sim.server.captureCount(), 0, 'and nothing was stored');
      }
    },
    {
      name: 'server/list-captures-and-get-capture-give-the-capture-back',
      covers: ['pgsql/xesync_schema.sql:list_captures', 'pgsql/xesync_schema.sql:get_capture'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const id = 'cap_20261127153012_k3f9';
        const first = {
          v: 1, capture: id, seq: 0, t0: 1700000000000,
          frames: [[0, 'a,b'], [10, 'c,d']], events: [[0, 'connect']],
          meta: { appVersion: '2.06+capture', gameMode: 'run' }
        };
        const second = { v: 1, capture: id, seq: 1, t0: 1700000000000, frames: [[20, 'e,f']], events: [] };
        await rpc(sim, RPC.log_capture, { token, session_id: id, seq: 0, chunk: first });
        await sim.advance(1000);
        await rpc(sim, RPC.log_capture, { token, session_id: id, seq: 1, chunk: second });
        await sim.advance(1000);
        await rpc(sim, RPC.log_capture, {
          token, session_id: 'cap_other', seq: 0,
          chunk: { v: 1, capture: 'cap_other', seq: 0, t0: 1700000000000, frames: [[0, 'z']], events: [] }
        });
        const list = await rpc(sim, RPC.list_captures, { token });
        t.eq(list.length, 2, 'the two captures are listed');
        t.eq(list[0].capture_id, 'cap_other', 'the newest first');
        const mine = list[1];
        t.eq(mine.capture_id, id, 'the capture is there');
        t.eq(mine.parts, 2, 'in two parts');
        t.eq(mine.frames, 3, 'with three frames');
        t.eq(mine.events, 1, 'and one event');
        t.eq(mine.app_version, '2.06+capture', 'the build is there');
        t.eq(mine.game_mode, 'run', 'and the mode');
        t.match(mine.started_at, /^2023-11-14/, 'the capture started when it says');
        const parts = await rpc(sim, RPC.get_capture, { token, session_id: id });
        t.eq(parts.length, 2, 'the parts are given back');
        t.eq(parts[0].part, 0, 'in order');
        t.eq(parts[1].part, 1, 'in order');
        t.eq(parts[0].payload.frames.length, 2, 'with the frames they carried');
        const unknown = await rpc(sim, RPC.get_capture, { token, session_id: 'cap_nope' });
        t.eq(unknown.length, 0, 'an unknown capture answers an empty list');
      }
    },
    {
      name: 'server/request-password-reset-always-says-success',
      covers: ['pgsql/xesync_schema.sql:request_password_reset'],
      async run(t) {
        const sim = await t.boot();
        account(sim, USER, PASSWORD, { email: 'alice@example.com' });
        const unknown = await rpc(sim, RPC.request_password_reset, { email: 'nobody@example.com' });
        t.eq(unknown[0].status, 'success', 'an unknown address is not refused');
        t.eq(unknown[0].error, null, 'with no error');
        t.eq(sim.server.emails().length, 0, 'and no email is queued');
        const missing = await rpc(sim, RPC.request_password_reset, { email: null });
        t.eq(missing[0].status, 'error', 'a request with no address is refused');
        t.eq(missing[0].error, 'Missing email', 'the server says why');
        const rows = await rpc(sim, RPC.request_password_reset, { email: 'Alice@Example.com' });
        t.eq(rows[0].status, 'success', 'the request is taken');
        t.eq(rows[0].error, null, 'with no error');
        const mail = sim.server.emails();
        t.eq(mail.length, 1, 'an email is queued');
        t.eq(mail[0].to, 'alice@example.com', 'for the address of the account');
        t.eq(mail[0].subject, 'Reset your XEsync Rowing password', 'with the subject the SQL writes');
        t.includes(mail[0].body, 'https://xesync.intarynx.com/reset_password.html?token=', 'the body carries the reset link');
      }
    },
    {
      name: 'server/reset-password-with-token-changes-the-password',
      covers: ['pgsql/xesync_schema.sql:reset_password_with_token'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim, USER, PASSWORD, { email: 'alice@example.com' });
        const missing = await rpc(sim, RPC.reset_password_with_token, { token: null, new_password: 'newpassword' });
        t.eq(missing[0].status, 'error', 'a request with no token is refused');
        t.eq(missing[0].error, 'Missing token or password', 'the server says why');
        const short = await rpc(sim, RPC.reset_password_with_token, { token: 'whatever', new_password: 'short' });
        t.eq(short[0].error, 'Password must be at least 8 characters', 'a password under eight characters is refused');
        const unknown = await rpc(sim, RPC.reset_password_with_token, { token: 'whatever', new_password: 'newpassword' });
        t.eq(unknown[0].error, 'Invalid or already-used token', 'an unknown link is refused');
        // A link lasts an hour.
        await rpc(sim, RPC.request_password_reset, { email: 'alice@example.com' });
        const link = sim.server.resetToken('alice');
        await sim.advance(2 * 3600 * 1000);
        const expired = await rpc(sim, RPC.reset_password_with_token, { token: link, new_password: 'newpassword' });
        t.eq(expired[0].status, 'error', 'a link older than an hour is refused');
        t.eq(expired[0].error, 'Token expired — request a new one', 'the server says why');
        await rpc(sim, RPC.request_password_reset, { email: 'alice@example.com' });
        const fresh = sim.server.resetToken('alice');
        const rows = await rpc(sim, RPC.reset_password_with_token, { token: fresh, new_password: 'newpassword' });
        t.eq(rows[0].status, 'success', 'the new password is taken');
        t.eq(rows[0].error, null, 'with no error');
        const dead = await rpc(sim, RPC.validate_token, { token });
        t.eq(dead[0].status, 'error', 'the session is cut: the token is dead');
        const old = await rpc(sim, RPC.login, { username: USER, password: PASSWORD });
        t.eq(old[0].status, 'error', 'the old password no longer opens anything');
        const now = await rpc(sim, RPC.login, { username: USER, password: 'newpassword' });
        t.eq(now[0].status, 'success', 'the new one does');
      }
    },
    {
      name: 'server/change-password-needs-the-current-one',
      covers: ['pgsql/xesync_schema.sql:change_password'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const missing = await rpc(sim, RPC.change_password, { token, old_password: null, new_password: 'newpassword' });
        t.eq(missing[0].status, 'error', 'a request with a field missing is refused');
        t.eq(missing[0].error, 'Missing fields', 'the server says why');
        const short = await rpc(sim, RPC.change_password, { token: 'nope', old_password: PASSWORD, new_password: 'short' });
        t.eq(short[0].error, 'New password must be at least 8 characters', 'the new password is checked before the token');
        const dead = await rpc(sim, RPC.change_password, { token: 'nope', old_password: PASSWORD, new_password: 'newpassword' });
        t.eq(dead[0].status, 'error', 'a dead token is refused');
        t.eq(dead[0].error, 'Invalid or expired token', 'the server says why');
        const wrong = await rpc(sim, RPC.change_password, { token, old_password: 'wrong-one', new_password: 'newpassword' });
        t.eq(wrong[0].error, 'Current password is incorrect', 'the wrong current password is refused');
        t.eq(sim.server.userOf(USER).verified, false, 'the account is untouched');
        const rows = await rpc(sim, RPC.change_password, { token, old_password: PASSWORD, new_password: 'newpassword' });
        t.eq(rows[0].status, 'success', 'the new password is taken');
        t.eq(rows[0].error, null, 'with no error');
        const live = await rpc(sim, RPC.validate_token, { token });
        t.eq(live[0].status, 'success', 'the session stays: the rower does not have to log in again');
        const old = await rpc(sim, RPC.login, { username: USER, password: PASSWORD });
        t.eq(old[0].status, 'error', 'the old password no longer opens anything');
        const now = await rpc(sim, RPC.login, { username: USER, password: 'newpassword' });
        t.eq(now[0].status, 'success', 'the new one does');
      }
    },
    {
      name: 'server/delete-account-takes-the-password-and-everything-with-it',
      covers: ['pgsql/xesync_schema.sql:delete_account'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        const missing = await rpc(sim, RPC.delete_account, { token, password: null });
        t.eq(missing[0].status, 'error', 'a request with no password is refused');
        t.eq(missing[0].error, 'Missing fields', 'the server says why');
        const dead = await rpc(sim, RPC.delete_account, { token: 'nope', password: PASSWORD });
        t.eq(dead[0].status, 'error', 'a dead token is refused');
        t.eq(dead[0].error, 'Invalid or expired token', 'the server says why');
        const wrong = await rpc(sim, RPC.delete_account, { token, password: 'wrong-one' });
        t.eq(wrong[0].error, 'Password is incorrect', 'the wrong password is refused');
        t.eq(sim.server.workoutsOf(USER).length, 1, 'and the account is still there');
        const rows = await rpc(sim, RPC.delete_account, { token, password: PASSWORD });
        t.eq(rows[0].status, 'success', 'the account is deleted');
        t.eq(rows[0].error, null, 'with no error');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'its sessions go with it');
        t.eq(sim.server.userOf(USER), null, 'and the account is gone');
        const token2 = await rpc(sim, RPC.validate_token, { token });
        t.eq(token2[0].status, 'error', 'and its token is dead');
        const login = await rpc(sim, RPC.login, { username: USER, password: PASSWORD });
        t.eq(login[0].status, 'error', 'the account cannot be opened any more');
      }
    },
    {
      name: 'server/delete-workout-removes-that-session-and-only-the-callers-own',
      covers: ['pgsql/xesync_schema.sql:delete_workout'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const other = account(sim, 'mallory', PASSWORD, { email: 'mallory@example.com' });
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_2', data: payload() });
        const missing = await rpc(sim, RPC.delete_workout, { token, workout: null });
        t.eq(missing[0].error, 'Missing fields', 'a request that names no session is refused');
        const dead = await rpc(sim, RPC.delete_workout, { token: 'nope', workout: 'workout_1' });
        t.eq(dead[0].error, 'Invalid or expired token', 'a dead token is refused');
        const theirs = await rpc(sim, RPC.delete_workout, { token: other, workout: 'workout_1' });
        t.eq(theirs[0].error, 'Workout not found', 'another account cannot delete it');
        t.eq(sim.server.workoutsOf(USER).length, 2, 'and both sessions are still there');
        const rows = await rpc(sim, RPC.delete_workout, { token, workout: 'workout_1' });
        t.eq(rows[0].status, 'success', 'the owner deletes it');
        t.eq(rows[0].error, null, 'with no error');
        const list = await rpc(sim, RPC.list_workouts, { token });
        t.eq(list.map((w) => w.workout_id).join(','), 'workout_2', 'only that one is gone');
        const again = await rpc(sim, RPC.delete_workout, { token, workout: 'workout_1' });
        t.eq(again[0].error, 'Workout not found', 'deleting it twice says so');
      }
    },
    {
      name: 'server/export-account-gives-the-account-and-its-workouts',
      covers: ['pgsql/xesync_schema.sql:export_account'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim, USER, PASSWORD, { email: 'alice@example.com' });
        await rpc(sim, RPC.save_workout, { token, workout: 'workout_1', data: payload() });
        const dead = await rpc(sim, RPC.export_account, { token: 'nope' });
        t.eq(dead[0].status, 'error', 'a dead token refuses the export');
        t.eq(dead[0].data, null, 'with no data');
        t.eq(dead[0].error, 'Invalid or expired token', 'the server says why');
        const rows = await rpc(sim, RPC.export_account, { token });
        t.eq(rows[0].status, 'success', 'the export is made');
        t.eq(rows[0].error, null, 'with no error');
        const data = rows[0].data;
        t.eq(data.account.username, USER, 'the account is in it');
        t.eq(data.account.email, 'alice@example.com', 'with its address');
        t.eq(data.account.email_verified, false, 'and whether it was verified');
        t.eq(data.workouts.length, 1, 'the sessions are in it');
        t.eq(data.workouts[0].workout_id, 'workout_1', 'the one that was saved');
        t.eq(data.workouts[0].samples.length, 3, 'with its samples');
        t.check(!!data.exported_at, 'and the day it was made');
      }
    },
    {
      name: 'server/every-route-answers-with-an-array-of-rows',
      covers: ['pgsql/xesync_schema.sql:GRANT EXECUTE ON FUNCTION xesync.*'],
      async run(t) {
        const sim = await t.boot();
        const token = account(sim);
        const routes = [
          [RPC.register, { username: 'zed', email: 'zed@example.com', password: 'secret123' }],
          [RPC.login, { username: USER, password: PASSWORD }],
          [RPC.validate_token, { token }],
          [RPC.verify_email, { token: 'nope' }],
          [RPC.resend_verification, { email: 'nobody@example.com' }],
          [RPC.save_workout, { token, workout: 'workout_routes', data: payload() }],
          [RPC.list_workouts, { token }],
          [RPC.get_workout, { token, workout: 'workout_routes' }],
          [RPC.list_workout_scores, { token }],
          [RPC.list_workout_kois, { token }],
          [RPC.list_workout_daily_pars, { token }],
          [RPC.log_capture, { token, session_id: 'cap_routes', seq: 0, chunk: { v: 1, t0: 1700000000000, frames: [], events: [] } }],
          [RPC.list_captures, { token }],
          [RPC.get_capture, { token, session_id: 'cap_routes' }],
          [RPC.log_rawdata, { token, date: '23/05/2026 18:44:12.123', data: '02 1c' }],
          [RPC.request_password_reset, { email: 'nobody@example.com' }],
          [RPC.reset_password_with_token, { token: 'nope', new_password: 'newpassword' }],
          [RPC.change_password, { token, old_password: 'wrong-one', new_password: 'newpassword' }],
          [RPC.delete_account, { token: 'nope', password: PASSWORD }],
          [RPC.delete_workout, { token, workout: 'nope' }],
          [RPC.export_account, { token }]
        ];
        t.eq(routes.length, 21, 'the twenty-one routes web_anon can reach');
        for (const [path, body] of routes) {
          const res = await call(sim, path, body);
          t.eq(res.status, 200, path + ': HTTP 200, even for a refusal');
          t.check(Array.isArray(res.rows), path + ': the answer is an array of rows');
        }
      }
    }
  ]
};
