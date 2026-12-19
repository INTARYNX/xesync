'use strict';
// =====================================================================
// dev/sim/scenarios/pages.js - the pages around the app: the dashboard
// (home.html, alone and inside the app's frame), the pages of the site
// (login, register, password reset, email verification), the analytics
// page and the bridge test page.
//
// Every page is loaded the way a browser loads it: its own HTML, its own
// scripts in document order, its own clock. Nothing in a page is stubbed.
// The server is the simulated one; a scenario that wants to pin what one
// route answers injects the rows of that route.
// =====================================================================

const LIST = '/rpc/list_workouts';
const VALIDATE = '/rpc/validate_token';
const SCORES = '/rpc/list_workout_scores';
const KOIS = '/rpc/list_workout_kois';
const GET = '/rpc/get_workout';
const EXPORT = '/rpc/export_account';
const CHANGE = '/rpc/change_password';
const DELETE = '/rpc/delete_account';
const DELETE_WORKOUT = '/rpc/delete_workout';
const USAGE = '/rpc/get_usage_stats';
const LOGIN = '/rpc/login';
const REGISTER = '/rpc/register';
const RESET_REQUEST = '/rpc/request_password_reset';
const RESET_WITH_TOKEN = '/rpc/reset_password_with_token';
const VERIFY = '/rpc/verify_email';

// A Wednesday at noon UTC: far from every week, month and year boundary,
// whatever the time zone of the machine that runs the scenarios.
const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const THIS_WEEK = Date.UTC(2026, 11, 7, 12, 0, 0);   // Monday 7 December
const LAST_WEEK = Date.UTC(2026, 11, 2, 12, 0, 0);   // Wednesday 2 December
const THIS_YEAR = Date.UTC(2026, 0, 15, 12, 0, 0);   // 15 January

function iso(ms) { return new Date(ms).toISOString(); }

function row(over) {
  return Object.assign({
    workout_id: 'w1',
    workout_date: iso(THIS_WEEK),
    duration_sec: 1800,
    distance_m: 5000,
    total_strokes: 300,
    calories: 250,
    avg_spm: 24.5,
    avg_pace_sec: 110,
    avg_watts: 150,
    avg_hr: 140
  }, over || {});
}

// The samples the server hands back: [time, distance, spm, watts, heart rate, pace].
function samples(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push([i, i * 5, 20 + i, 100 + i * 10, 120 + i, 120 - i]);
  return out;
}

function calls(p, path) { return p.server.calls.filter((c) => c.path === path); }

function modalOpen(p) { return p.document.getElementById('workout-modal').classList.contains('visible'); }

// How many curve segments each path of a chart holds: the first number is
// the filled area, the second the line - both have one segment per pair of
// points the chart kept.
function curves(html) {
  const paths = String(html).match(/ d="M[^"]*"/g) || [];
  return paths.map((d) => (d.match(/C/g) || []).length);
}

// -- the dashboard, alone ------------------------------------------------

async function dashboard(t, o) {
  o = o || {};
  const p = await t.page('app/home.html', {
    startMs: NOW,
    setup: (w) => {
      if (o.token !== null) w.localStorage.setItem('xesync_token', o.token || 'tok');
      // The token check the page makes when the history is empty: a live
      // session unless a scenario says otherwise.
      const rows = Object.assign({}, {
        [VALIDATE]: [{ status: 'success', username: 'rower', error: null }]
      }, o.rows || {});
      for (const path of Object.keys(rows)) w.server.fault(path, { mode: 'rows', rows: rows[path] });
      const faults = o.faults || {};
      for (const path of Object.keys(faults)) w.server.fault(path, faults[path]);
      if (o.prepare) o.prepare(w);
    }
  });
  await p.advance(o.wait === undefined ? 300 : o.wait);
  return p;
}

const THREE_ROWS = {
  [LIST]: [
    row({ workout_id: 'w1' }),
    row({ workout_id: 'w2', workout_date: iso(LAST_WEEK) }),
    row({ workout_id: 'w3', workout_date: iso(THIS_YEAR) })
  ],
  [SCORES]: [],
  [KOIS]: []
};

// -- the dashboard, inside the app --------------------------------------

async function appWithDashboard(t, o) {
  o = o || {};
  const app = await t.boot({
    startMs: NOW,
    setup: (w) => {
      w.server.addUser('rower', 'secret');
      if (o.prepare) o.prepare(w);
    }
  });
  await app.login('rower', 'secret');
  if (app.ui().screen !== 'home') app.call('showHome');
  await app.advance(100);
  const faults = o.faults || {};
  for (const path of Object.keys(faults)) app.server.fault(path, faults[path]);
  const rows = o.rows || {};
  for (const path of Object.keys(rows)) app.server.fault(path, { mode: 'rows', rows: rows[path] });
  const frame = app.document.getElementById('home-frame');
  const page = await t.page('app/home.html', {
    startMs: NOW,
    parent: app.ctx,
    server: app.server,
    frame: frame
  });
  // The page answers through the server of the app, whose clock is the
  // app's: both have to move for the dashboard to get its answers.
  await page.advance(300);
  await app.advance(300);
  await page.advance(100);
  await app.advance(100);
  return { app: app, page: page, frame: frame };
}

// -- a page of the site --------------------------------------------------

async function site(t, file, o) {
  o = o || {};
  const p = await t.page(file, {
    startMs: NOW,
    search: o.search,
    server: o.server,
    setup: (w) => {
      const faults = o.faults || {};
      for (const path of Object.keys(faults)) w.server.fault(path, faults[path]);
      if (o.prepare) o.prepare(w);
    }
  });
  await p.advance(o.wait === undefined ? 500 : o.wait);
  return p;
}

function submit(p, formId) { p.document.getElementById(formId).dispatchEvent({ type: 'submit' }); }

function logOf(p) { return p.document.getElementById('log').value; }

const scenarios = [
  // ===================================================================
  // home.html, alone
  // ===================================================================
  {
    name: 'pages/the-dashboard-without-a-token-goes-to-the-login-page',
    covers: ['app/home.html:load'],
    async run(t) {
      const p = await t.page('app/home.html', { startMs: NOW });
      await p.advance(300);
      t.eq(p.navigations.length, 1, 'one navigation');
      t.match(p.navigations[0].to, /login\.html$/, 'to the login page');
      t.eq(p.server.calls.length, 0, 'nothing was asked of the server');
    }
  },
  {
    name: 'pages/the-dashboard-lists-the-workouts-of-the-account',
    covers: ['app/home.html:load', 'app/home.html:renderCard'],
    async run(t) {
      const p = await dashboard(t, { rows: THREE_ROWS });
      t.eq(p.all('.rowing-card').length, 3, 'one card per workout');
      t.eq(p.document.getElementById('status').style.display, 'none', 'the status line is hidden');
      t.eq(p.text('status'), '', 'and says nothing');
      t.eq(calls(p, LIST).length, 1, 'the history was asked for once');
      t.eq(calls(p, SCORES).length, 1, 'the scores too');
      t.eq(calls(p, KOIS).length, 1, 'and the koi');
      t.eq(calls(p, LIST)[0].body.token, 'tok', 'with the token of the page');
    }
  },
  {
    name: 'pages/an-empty-history-says-so-and-asks-for-nothing-more',
    covers: ['app/home.html:load'],
    async run(t) {
      const p = await dashboard(t, { rows: { [LIST]: [], [SCORES]: [], [KOIS]: [] } });
      t.eq(p.text('status'), 'Your uploaded workouts will appear here.', 'the rower is told');
      t.eq(p.all('.rowing-card').length, 0, 'no card');
      t.eq(p.text('summary'), '', 'no summary');
      t.eq(calls(p, SCORES).length, 0, 'the scores are not asked for');
      t.eq(calls(p, KOIS).length, 0, 'nor the koi');
    }
  },
  {
    name: 'pages/a-history-that-is-not-a-list-is-empty',
    covers: ['app/home.html:load'],
    async run(t) {
      const p = await dashboard(t, { rows: { [LIST]: { status: 'error', error: 'nope' } } });
      t.eq(p.text('status'), 'Your uploaded workouts will appear here.', 'the rower is told');
      t.eq(p.all('.rowing-card').length, 0, 'no card');
    }
  },
  {
    name: 'pages/an-empty-history-with-a-dead-token-sends-the-rower-back-to-login',
    covers: ['app/home.html:load', 'app/home.html:notifyTokenExpired'],
    async run(t) {
      const p = await dashboard(t, {
        rows: { [LIST]: [] },
        faults: { [VALIDATE]: { mode: 'rows', rows: [{ status: 'error', error: 'Invalid or expired token' }] } }
      });
      t.eq(p.text('status'), 'Session expired. Please log in again.', 'the rower is told why');
      t.eq(p.localStorage.getItem('xesync_token'), null, 'the dead token is dropped');
      t.eq(p.navigations.length, 1, 'one navigation');
      t.match(p.navigations[0].to, /login\.html$/, 'to the login page');
    }
  },
  {
    name: 'pages/a-refused-token-sends-the-rower-back-to-the-login-page',
    covers: ['app/home.html:load', 'app/home.html:notifyTokenExpired'],
    async run(t) {
      const p = await dashboard(t, { faults: { [LIST]: { mode: 'http', status: 401 } } });
      t.eq(p.text('status'), 'Session expired. Please log in again.', 'the rower is told why');
      t.eq(p.localStorage.getItem('xesync_token'), null, 'the dead token is dropped');
      t.eq(p.navigations.length, 1, 'one navigation');
      t.match(p.navigations[0].to, /login\.html$/, 'to the login page');
    }
  },
  {
    name: 'pages/a-forbidden-answer-is-a-session-that-ended-too',
    covers: ['app/home.html:load', 'app/home.html:notifyTokenExpired'],
    async run(t) {
      const p = await dashboard(t, { faults: { [LIST]: { mode: 'http', status: 403 } } });
      t.eq(p.text('status'), 'Session expired. Please log in again.', 'the same words');
      t.eq(p.localStorage.getItem('xesync_token'), null, 'the token is dropped');
    }
  },
  {
    name: 'pages/a-network-error-is-reported-without-losing-the-token',
    covers: ['app/home.html:load'],
    async run(t) {
      const p = await dashboard(t, { faults: { [LIST]: { mode: 'network' } } });
      t.eq(p.text('status'), 'Failed to load workouts: Failed to fetch', 'what happened is said');
      t.eq(p.localStorage.getItem('xesync_token'), 'tok', 'the token is kept');
      t.eq(p.navigations.length, 0, 'the rower stays on the page');
    }
  },
  {
    name: 'pages/a-card-shows-what-the-server-sent',
    covers: ['app/home.html:renderCard', 'app/home.html:stat', 'app/home.html:fmtDuration', 'app/home.html:fmtPace', 'app/home.html:fmtDate'],
    async run(t) {
      const p = await dashboard(t, { rows: { [LIST]: [row()], [SCORES]: [], [KOIS]: [] } });
      const card = p.all('.rowing-card')[0].textContent;
      t.includes(card, 'Distance: 5000m', 'the distance');
      t.includes(card, 'Elapsed: 00:30:00', 'the time');
      t.includes(card, 'Strokes: 300', 'the strokes');
      t.includes(card, 'Watts: 150', 'the power');
      t.includes(card, 'SPM: 24.5', 'the rate');
      t.includes(card, 'Pace: 01:50', 'the pace');
      t.includes(card, 'Calories: 250', 'the calories');
      t.includes(card, 'Heart Rate: 140', 'the heart rate');
      t.match(card, /\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/, 'and the date');
    }
  },
  {
    name: 'pages/a-card-without-values-shows-zeros-and-a-dash',
    covers: ['app/home.html:renderCard', 'app/home.html:stat'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row({
            duration_sec: null, distance_m: null, total_strokes: null, calories: null,
            avg_spm: null, avg_pace_sec: null, avg_watts: null, avg_hr: null
          })],
          [SCORES]: [],
          [KOIS]: []
        }
      });
      const card = p.all('.rowing-card')[0].textContent;
      t.includes(card, 'Distance: 0m', 'no distance is zero');
      t.includes(card, 'Elapsed: 00:00:00', 'no time is zero');
      t.includes(card, 'Strokes: 0', 'no strokes is zero');
      t.includes(card, 'Watts: 0', 'no power is zero');
      t.includes(card, 'SPM: 0', 'no rate is zero');
      t.includes(card, 'Pace: 00:00', 'no pace is zero');
      t.includes(card, 'Calories: 0', 'no calories is zero');
      t.includes(card, 'Heart Rate: -', 'no heart rate is a dash');
    }
  },
  {
    name: 'pages/the-score-of-a-run-is-shown-on-its-card',
    covers: ['app/home.html:renderCard'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row({ workout_id: 'w1' }), row({ workout_id: 'w2', workout_date: iso(LAST_WEEK) })],
          [SCORES]: [{ workout_id: 'w1', run_score: 1234 }],
          [KOIS]: []
        }
      });
      const cards = p.all('.rowing-card');
      t.includes(cards[0].innerHTML, 'card-score', 'the scored session has its mark');
      t.includes(cards[0].innerHTML, '1234', 'with the score');
      t.excludes(cards[1].innerHTML, 'card-score', 'the other has none');
    }
  },
  {
    name: 'pages/one-koi-is-a-mark-and-several-are-counted',
    covers: ['app/home.html:renderCard', 'app/home.html:koiOf'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row({ workout_id: 'w1' }), row({ workout_id: 'w2', workout_date: iso(LAST_WEEK) })],
          [SCORES]: [],
          [KOIS]: [
            { workout_id: 'w1', koi_landed: true, koi_count: 1 },
            { workout_id: 'w2', koi_landed: true, koi_count: 3 }
          ]
        }
      });
      const cards = p.all('.rowing-card');
      t.includes(cards[0].innerHTML, 'card-koi', 'the first card carries a koi');
      t.excludes(cards[0].innerHTML, 'card-koi-n', 'one koi is not counted');
      t.includes(cards[0].innerHTML, 'a koi was landed', 'and says so');
      t.includes(cards[1].innerHTML, 'card-koi-n', 'the second counts them');
      t.includes(cards[1].innerHTML, '\u00d73', 'three of them');
      t.includes(cards[1].textContent, '\u00d73', 'written as a sign, not as an escape');
      t.includes(cards[1].innerHTML, '3 koi were landed', 'and says so');
    }
  },
  {
    name: 'pages/an-old-server-that-only-says-a-koi-was-landed-counts-one',
    covers: ['app/home.html:koiOf', 'app/home.html:renderCard'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row({ workout_id: 'w1' }), row({ workout_id: 'w2', workout_date: iso(LAST_WEEK) })],
          [SCORES]: [],
          [KOIS]: [
            { workout_id: 'w1', koi_landed: true },
            { workout_id: 'w2', koi_landed: false, koi_count: 0 }
          ]
        }
      });
      const cards = p.all('.rowing-card');
      t.includes(cards[0].innerHTML, 'card-koi', 'a koi landed is a koi');
      t.excludes(cards[0].innerHTML, 'card-koi-n', 'one, not more');
      t.excludes(cards[1].innerHTML, 'card-koi', 'none landed is no mark');
    }
  },
  {
    name: 'pages/the-summary-counts-the-week-the-month-and-the-year',
    covers: ['app/home.html:renderSummary'],
    async run(t) {
      const p = await dashboard(t, { rows: THREE_ROWS });
      const b = p.all('.summary-block');
      t.eq(b.length, 5, 'week, month, year, bests and koi');
      t.includes(b[0].textContent, 'This week', 'the week');
      t.includes(b[0].textContent, '5.0 km', 'five kilometres');
      t.includes(b[0].textContent, '00:30:00', 'half an hour');
      t.includes(b[0].textContent, '1 session', 'one session');
      t.includes(b[0].textContent, 'Last week: 5.0 km · 1 session', 'and what last week was');
      t.includes(b[1].textContent, 'This month', 'the month');
      t.includes(b[1].textContent, '10.0 km', 'ten kilometres');
      t.includes(b[1].textContent, '01:00:00', 'an hour');
      t.includes(b[1].textContent, '2 sessions', 'two sessions');
      t.includes(b[2].textContent, 'This year', 'the year');
      t.includes(b[2].textContent, '15.0 km', 'fifteen kilometres');
      t.includes(b[2].textContent, '01:30:00', 'an hour and a half');
      t.includes(b[2].textContent, '3 sessions', 'three sessions');
      t.includes(b[3].textContent, 'Personal bests', 'the bests');
      t.includes(b[3].textContent, 'Best distance', 'the longest distance');
      t.includes(b[3].textContent, '5000 m', 'five thousand metres');
      t.includes(b[3].textContent, 'Longest session', 'the longest session');
      t.includes(b[3].textContent, '00:30:00', 'half an hour');
      t.includes(b[4].textContent, 'Koi caught', 'the koi of the account');
      t.includes(b[4].textContent, '0', 'none yet');
    }
  },
  {
    name: 'pages/a-quiet-last-week-gets-no-comparison',
    covers: ['app/home.html:renderSummary'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row({ workout_id: 'w1' }), row({ workout_id: 'w3', workout_date: iso(THIS_YEAR) })],
          [SCORES]: [],
          [KOIS]: []
        }
      });
      const week = p.all('.summary-block')[0].textContent;
      t.includes(week, 'This week', 'the week is shown');
      t.excludes(week, 'Last week:', 'nothing is said about a week with no session');
    }
  },
  {
    name: 'pages/when-the-server-cannot-say-the-koi-nothing-about-koi-is-shown',
    covers: ['app/home.html:load', 'app/home.html:renderSummary'],
    async run(t) {
      const p = await dashboard(t, {
        rows: { [LIST]: THREE_ROWS[LIST], [SCORES]: [] },
        faults: { [KOIS]: { mode: 'network' } }
      });
      t.eq(p.all('.rowing-card').length, 3, 'the cards are there');
      t.excludes(p.html('summary'), 'Koi caught', 'no koi block');
      t.excludes(p.html('summary'), 'summary-koi-line', 'no koi line in the periods');
      t.excludes(p.html('dashboard'), 'card-koi', 'no koi on the cards');
    }
  },
  {
    name: 'pages/when-the-scores-call-fails-the-cards-still-appear',
    covers: ['app/home.html:load'],
    async run(t) {
      const p = await dashboard(t, {
        rows: { [LIST]: THREE_ROWS[LIST], [KOIS]: [] },
        faults: { [SCORES]: { mode: 'network' } }
      });
      t.eq(p.all('.rowing-card').length, 3, 'the cards are there');
      t.excludes(p.html('dashboard'), 'card-score', 'without any score');
    }
  },
  {
    name: 'pages/a-workout-opens-with-its-four-charts',
    covers: ['app/home.html:openWorkout', 'app/home.html:renderCharts', 'app/home.html:svgChart'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row()],
          [SCORES]: [],
          [KOIS]: [],
          [GET]: [Object.assign(row(), { samples: samples(6) })]
        }
      });
      p.ctx.openWorkout('w1');
      await p.advance(200);
      t.check(modalOpen(p), 'the workout opens');
      t.match(p.text('modal-title'), /\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/, 'with its date');
      t.eq(p.all('#workout-modal .chart-wrap').length, 4, 'four charts');
      const titles = p.all('#workout-modal .chart-title').map((e) => e.textContent).join(',');
      t.eq(titles, 'Pace,Watts,SPM,Heart Rate', 'pace, power, rate and heart rate');
      t.eq(p.all('#modal-body .modal-summary-tile').length, 8, 'and the eight figures of the session');
      const pace = p.all('#workout-modal .chart-wrap')[0];
      t.eq(curves(pace.innerHTML)[0], 5, 'six samples make five segments');
    }
  },
  {
    name: 'pages/a-workout-without-samples-says-so',
    covers: ['app/home.html:renderCharts'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row()],
          [SCORES]: [],
          [KOIS]: [],
          [GET]: [Object.assign(row(), { samples: [] })]
        }
      });
      p.ctx.openWorkout('w1');
      await p.advance(200);
      t.check(modalOpen(p), 'the workout opens');
      t.includes(p.text('modal-body'), 'No sample data.', 'the rower is told');
      t.eq(p.all('#workout-modal .chart-wrap').length, 0, 'no chart');
      t.eq(p.all('#modal-body .modal-summary-tile').length, 8, 'the figures are still there');
    }
  },
  {
    name: 'pages/an-unknown-workout-is-not-found',
    covers: ['app/home.html:openWorkout'],
    async run(t) {
      const p = await dashboard(t, {
        rows: { [LIST]: [row()], [SCORES]: [], [KOIS]: [], [GET]: [] }
      });
      p.ctx.openWorkout('nope');
      await p.advance(200);
      t.eq(p.text('modal-title'), 'Workout not found', 'the title says it');
      t.eq(p.text('modal-body'), '', 'and nothing is drawn');
    }
  },
  {
    name: 'pages/a-workout-that-fails-to-load-shows-the-error',
    covers: ['app/home.html:openWorkout'],
    async run(t) {
      const p = await dashboard(t, {
        rows: { [LIST]: [row()], [SCORES]: [], [KOIS]: [] },
        faults: { [GET]: { mode: 'network' } }
      });
      p.ctx.openWorkout('w1');
      await p.advance(200);
      t.eq(p.text('modal-title'), 'Error: Failed to fetch', 'the error is on the title');
    }
  },
  {
    name: 'pages/a-series-with-no-value-draws-no-data',
    covers: ['app/home.html:svgChart'],
    async run(t) {
      const rows = samples(4).map((s) => [s[0], s[1], s[2], s[3], null, s[5]]);
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row()],
          [SCORES]: [],
          [KOIS]: [],
          [GET]: [Object.assign(row(), { samples: rows })]
        }
      });
      p.ctx.openWorkout('w1');
      await p.advance(200);
      const wraps = p.all('#workout-modal .chart-wrap');
      t.includes(wraps[3].innerHTML, 'no data', 'the heart rate chart says it has none');
      t.eq(curves(wraps[3].innerHTML).length, 0, 'and draws no curve');
      t.eq(curves(wraps[1].innerHTML)[0], 3, 'the power chart still draws');
    }
  },
  {
    name: 'pages/the-pace-chart-leaves-out-the-first-sample-nobody-rowed',
    covers: ['app/home.html:renderCharts', 'app/home.html:svgChart'],
    async run(t) {
      const rows = [
        [0, 0, 20, 100, 120, 150],
        [1, 5, 22, 120, 130, 120],
        [2, 10, 24, 140, 140, 110],
        [3, 15, 26, 150, 150, 105],
        [4, 20, 28, 160, 160, 100]
      ];
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row()],
          [SCORES]: [],
          [KOIS]: [],
          [GET]: [Object.assign(row(), { samples: rows })]
        }
      });
      p.ctx.openWorkout('w1');
      await p.advance(200);
      const wraps = p.all('#workout-modal .chart-wrap');
      t.eq(curves(wraps[0].innerHTML)[0], 3, 'the pace chart keeps four points');
      t.eq(curves(wraps[1].innerHTML)[0], 4, 'the power chart keeps five');
    }
  },
  {
    name: 'pages/clicking-outside-the-modal-closes-it-and-inside-does-not',
    covers: ['app/home.html:closeModal'],
    async run(t) {
      const p = await dashboard(t, {
        rows: {
          [LIST]: [row()],
          [SCORES]: [],
          [KOIS]: [],
          [GET]: [Object.assign(row(), { samples: samples(3) })]
        }
      });
      p.ctx.openWorkout('w1');
      await p.advance(200);
      t.check(modalOpen(p), 'the workout is open');
      p.click('#workout-modal .modal-content');
      t.check(modalOpen(p), 'a click inside leaves it open');
      p.click('#workout-modal');
      t.check(!modalOpen(p), 'a click on the backdrop closes it');
      p.ctx.openWorkout('w1');
      await p.advance(200);
      p.click('#workout-modal .modal-close');
      t.check(!modalOpen(p), 'the close button closes it');
    }
  },
  {
    name: 'pages/the-account-panel-opens-and-closes',
    covers: ['app/home.html:toggleAccount'],
    async run(t) {
      const p = await dashboard(t, { rows: THREE_ROWS });
      const panel = p.document.getElementById('account-panel');
      t.check(!panel.classList.contains('open'), 'it starts closed');
      p.ctx.toggleAccount();
      t.check(panel.classList.contains('open'), 'one tap opens it');
      p.ctx.toggleAccount();
      t.check(!panel.classList.contains('open'), 'another closes it');
    }
  },
  {
    name: 'pages/changing-the-password-checks-the-fields-first',
    covers: ['app/home.html:changePassword'],
    async run(t) {
      const p = await dashboard(t, { rows: THREE_ROWS });
      const msg = p.document.getElementById('cp-msg');
      p.ctx.changePassword();
      t.eq(msg.textContent, 'Fill all fields', 'nothing filled');
      t.eq(msg.className, 'account-msg err', 'and it is an error');
      p.type('cp-old', 'oldpass');
      p.type('cp-new', 'short');
      p.ctx.changePassword();
      t.eq(msg.textContent, 'New password must be at least 8 chars', 'a short password');
      p.type('cp-new', 'longenough');
      p.type('cp-new2', 'something-else');
      p.ctx.changePassword();
      t.eq(msg.textContent, 'Passwords do not match', 'two different passwords');
      t.eq(calls(p, CHANGE).length, 0, 'nothing was sent to the server');
    }
  },
  {
    name: 'pages/deleting-one-session-asks-twice-and-reloads-the-history',
    covers: ['app/home.html:openWorkout', 'app/home.html:closeModal'],
    async run(t) {
      const p = await dashboard(t, {
        token: null,
        prepare: (w) => {
          w.server.addUser('rower', 'secret');
          w.localStorage.setItem('xesync_token', w.server.issueToken('rower'));
          for (const id of ['w1', 'w2']) {
            w.server.fetch('/api/rpc/save_workout', {
              method: 'POST',
              body: JSON.stringify({
                token: w.localStorage.getItem('xesync_token'),
                workout: id,
                data: { samples: [], summary: { duration: 600, distance: 2000 } }
              })
            });
          }
        }
      });
      const box = p.document.getElementById('workout-delete');
      const ask = p.document.getElementById('workout-delete-confirm');
      t.eq(p.all('#dashboard .rowing-card').length, 2, 'two sessions to start with');
      p.ctx.openWorkout('w1');
      await p.advance(200);
      t.eq(box.style.display, 'block', 'the open session can be deleted');
      p.click('#workout-delete-btn');
      t.eq(ask.style.display, 'block', 'a second question is asked');
      p.click('#workout-delete-no');
      t.eq(ask.style.display, 'none', 'which can be cancelled');
      t.eq(calls(p, DELETE_WORKOUT).length, 0, 'nothing was deleted');
      p.click('#workout-delete-btn');
      p.click('#workout-delete-yes');
      await p.advance(600);
      t.eq(calls(p, DELETE_WORKOUT).length, 1, 'one deletion is sent');
      t.check(!modalOpen(p), 'the detail closes');
      const left = p.all('#dashboard .rowing-card');
      t.eq(left.length, 1, 'one session is left');
      t.eq(left[0].getAttribute('data-workout-id'), 'w2', 'the other one');
      p.ctx.openWorkout('w2');
      await p.advance(200);
      p.click('#workout-delete-btn');
      p.click('#workout-delete-yes');
      await p.advance(600);
      t.eq(p.all('#dashboard .rowing-card').length, 0, 'the last one goes too');
      t.eq(p.text('summary'), '', 'and its totals with it');
      t.match(p.text('status'), /will appear here/, 'the history says it is empty');
    }
  },
  {
    name: 'pages/the-account-needs-a-session',
    covers: ['app/home.html:changePassword', 'app/home.html:exportAccount', 'app/home.html:deleteAccount'],
    async run(t) {
      const p = await t.page('app/home.html', { startMs: NOW });
      await p.advance(300);
      p.type('cp-old', 'oldpass');
      p.type('cp-new', 'newpassword');
      p.type('cp-new2', 'newpassword');
      p.ctx.changePassword();
      t.eq(p.text('cp-msg'), 'Not logged in', 'no password change');
      p.ctx.exportAccount();
      t.eq(p.text('exp-msg'), 'Not logged in', 'no export');
      p.ctx.deleteAccount();
      t.eq(p.text('del-msg'), 'Enter your password to confirm', 'no deletion without a password');
      p.type('del-pwd', 'whatever');
      p.ctx.deleteAccount();
      t.eq(p.text('del-msg'), 'Not logged in', 'and none without a session');
      t.eq(p.server.calls.length, 0, 'nothing was sent');
    }
  },
  {
    name: 'pages/changing-the-password-asks-the-server',
    covers: ['app/home.html:changePassword'],
    async run(t) {
      const p = await dashboard(t, {
        token: null,
        prepare: (w) => {
          w.server.addUser('rower', 'oldpass');
          w.localStorage.setItem('xesync_token', w.server.issueToken('rower'));
        }
      });
      p.type('cp-old', 'wrongpass');
      p.type('cp-new', 'newpassword');
      p.type('cp-new2', 'newpassword');
      p.ctx.changePassword();
      await p.advance(200);
      t.eq(p.text('cp-msg'), 'Current password is incorrect', 'the server refuses');
      t.eq(p.document.getElementById('cp-msg').className, 'account-msg err', 'as an error');
      p.type('cp-old', 'oldpass');
      p.ctx.changePassword();
      await p.advance(200);
      t.eq(p.text('cp-msg'), 'Password updated', 'then accepts');
      t.eq(p.document.getElementById('cp-msg').className, 'account-msg ok', 'as a success');
      t.eq(p.document.getElementById('cp-old').value, '', 'the fields are emptied');
      t.eq(p.document.getElementById('cp-new').value, '', 'all of them');
      t.eq(p.document.getElementById('cp-new2').value, '', 'even the confirmation');
    }
  },
  {
    name: 'pages/deleting-the-account-asks-for-the-password-then-confirms',
    covers: ['app/home.html:deleteAccount', 'app/home.html:hideDeleteConfirm'],
    async run(t) {
      const p = await dashboard(t, {
        token: null,
        prepare: (w) => {
          w.server.addUser('rower', 'secret');
          w.localStorage.setItem('xesync_token', w.server.issueToken('rower'));
        }
      });
      const confirmBox = p.document.getElementById('delete-confirm');
      p.ctx.deleteAccount();
      t.eq(p.text('del-msg'), 'Enter your password to confirm', 'the password is required');
      t.check(!confirmBox.classList.contains('visible'), 'and nothing is asked yet');
      p.type('del-pwd', 'secret');
      p.ctx.deleteAccount();
      t.check(confirmBox.classList.contains('visible'), 'a second question is asked');
      p.ctx.hideDeleteConfirm();
      t.check(!confirmBox.classList.contains('visible'), 'which can be cancelled');
      t.eq(calls(p, DELETE).length, 0, 'nothing was deleted');
      p.ctx.deleteAccount();
      p.click('#delete-confirm-btn');
      await p.advance(200);
      t.eq(p.text('del-msg'), 'Account deleted', 'the account is gone');
      t.eq(p.localStorage.getItem('xesync_token'), null, 'the token is dropped');
      t.eq(p.server.userOf('rower'), null, 'and so is the account');
      await p.advance(1200);
      t.match(p.navigations[p.navigations.length - 1].to, /login\.html$/, 'the rower lands on the login page');
    }
  },
  {
    name: 'pages/a-wrong-password-does-not-delete-the-account',
    covers: ['app/home.html:deleteAccount'],
    async run(t) {
      const p = await dashboard(t, {
        token: null,
        prepare: (w) => {
          w.server.addUser('rower', 'secret');
          w.localStorage.setItem('xesync_token', w.server.issueToken('rower'));
        }
      });
      p.type('del-pwd', 'not-the-password');
      p.ctx.deleteAccount();
      p.click('#delete-confirm-btn');
      await p.advance(200);
      t.eq(p.text('del-msg'), 'Password is incorrect', 'the server refuses');
      t.check(!!p.server.userOf('rower'), 'the account is still there');
      t.eq(p.localStorage.getItem('xesync_token') !== null, true, 'and the session goes on');
    }
  },
  {
    name: 'pages/exporting-the-account-downloads-a-file',
    covers: ['app/home.html:exportAccount'],
    async run(t) {
      const p = await dashboard(t, {
        token: null,
        prepare: (w) => {
          w.server.addUser('rower', 'secret');
          w.localStorage.setItem('xesync_token', w.server.issueToken('rower'));
        }
      });
      p.ctx.exportAccount();
      t.eq(p.text('exp-msg'), 'Preparing export…', 'the rower is told it is being prepared');
      await p.advance(200);
      t.match(p.text('exp-msg'), /^Downloaded xesync_export_\d{8}\.json$/, 'then that the file is there');
      t.eq(p.document.getElementById('exp-msg').className, 'account-msg ok', 'as a success');
      t.eq(p.document.querySelector('a[download]'), null, 'the link is not left on the page');
    }
  },
  {
    name: 'pages/an-export-the-server-refuses-is-reported',
    covers: ['app/home.html:exportAccount'],
    async run(t) {
      const p = await dashboard(t, { token: 'not-a-token' });
      p.ctx.exportAccount();
      await p.advance(200);
      t.eq(p.text('exp-msg'), 'Invalid or expired token', 'the server says why');
      t.eq(p.document.getElementById('exp-msg').className, 'account-msg err', 'as an error');
    }
  },

  // ===================================================================
  // home.html, inside the app
  // ===================================================================
  {
    name: 'pages/the-app-gives-its-token-to-the-dashboard',
    covers: ['app/controller.js:showHome', 'app/home.html:load'],
    async run(t) {
      const o = await appWithDashboard(t, { rows: THREE_ROWS });
      t.eq(o.app.ui().screen, 'home', 'the app shows the dashboard');
      t.eq(o.frame._messages.length >= 1, true, 'the app wrote to the frame');
      t.eq(o.frame._messages[0].data.type, 'token', 'a token');
      t.eq(o.frame._messages[0].data.token, o.app.ui().token, 'the one the app holds');
      t.eq(o.frame._messages[0].origin, 'https://localhost',
        'and only to the origin of the home page');
      t.eq(o.page.all('.rowing-card').length, 3, 'the dashboard lists the workouts');
      t.eq(calls(o.page, LIST)[0].body.token, o.app.ui().token, 'asked with that token');
      t.eq(o.page.document.getElementById('export-section').style.display, 'none',
        'and the export is not offered from inside the app');
    }
  },
  {
    name: 'pages/the-dashboard-tells-the-app-when-the-token-is-dead',
    covers: ['app/home.html:notifyTokenExpired', 'app/controller.js:message'],
    async run(t) {
      const o = await appWithDashboard(t, { faults: { [LIST]: { mode: 'http', status: 401 } } });
      t.eq(o.page.text('status'), 'Session expired. Please log in again.', 'the dashboard says it');
      t.eq(o.app.ui().token, null, 'the app dropped its token');
      t.eq(o.app.ui().screen, 'login', 'and asks for a login again');
      t.eq(o.app.text('login-status'), 'Session expired. Please log in again.', 'saying why');
    }
  },
  {
    name: 'pages/an-empty-history-with-a-dead-token-logs-the-app-out',
    covers: ['app/home.html:load', 'app/home.html:notifyTokenExpired', 'app/controller.js:message'],
    async run(t) {
      const o = await appWithDashboard(t, {
        rows: { [LIST]: [], [SCORES]: [], [KOIS]: [] },
        faults: { [VALIDATE]: { mode: 'rows', rows: [{ status: 'error', error: 'Invalid or expired token' }] } }
      });
      t.eq(o.page.text('status'), 'Session expired. Please log in again.', 'the dashboard says it');
      t.eq(o.app.ui().token, null, 'the app dropped its token');
      t.eq(o.app.ui().screen, 'login', 'and asks for a login again');
    }
  },
  {
    name: 'pages/a-session-that-ends-in-the-dashboard-keeps-the-rower-rowing',
    covers: ['app/home.html:notifyTokenExpired', 'app/controller.js:message', 'app/controller.js:sessionInProgress'],
    async run(t) {
      const o = await appWithDashboard(t, { faults: { [LIST]: { mode: 'http', status: 401 } } });
      // The rower is on the water when the token dies: nothing must pull
      // them out of the session.
      o.app.ctx.ui.screen = 'rowing';
      o.app.ctx.ui.connected = true;
      o.page.ctx.postMessage({ type: 'tokenExpired' }, '*');
      await o.page.advance(50);
      await o.app.advance(50);
      t.eq(o.app.ui().token, null, 'the token is dropped');
      t.eq(o.app.ui().screen, 'rowing', 'but the session goes on');
    }
  },
  {
    name: 'pages/an-account-deleted-in-the-dashboard-logs-the-app-out',
    covers: ['app/home.html:deleteAccount', 'app/controller.js:message'],
    async run(t) {
      const o = await appWithDashboard(t, { rows: { [LIST]: [], [SCORES]: [], [KOIS]: [] } });
      o.page.type('del-pwd', 'secret');
      o.page.ctx.deleteAccount();
      o.page.click('#delete-confirm-btn');
      await o.page.advance(300);
      await o.app.advance(300);
      await o.page.advance(100);
      t.eq(o.page.text('del-msg'), 'Account deleted', 'the account is gone');
      t.eq(o.app.ui().token, null, 'the app dropped its token');
      t.eq(o.app.ui().screen, 'login', 'and asks for a login again');
      t.eq(o.app.server.userOf('rower'), null, 'the account is really gone');
    }
  },

  // ===================================================================
  // the pages of the site
  // ===================================================================
  {
    name: 'pages/the-site-pages-find-their-config',
    covers: ['site/login.html', 'dev/sim/world.js'],
    async run(t) {
      const p = await site(t, 'site/login.html');
      t.eq(p.fallbacks.join(','), 'config.js', 'the config of the deployment is found at the root');
      t.eq(p.errors.length, 0, 'and nothing failed to load');
      t.check(!!p.ctx.XESYNC_CONFIG, 'the page has its endpoints');
    }
  },
  {
    name: 'pages/the-site-login-page-refuses-empty-fields',
    covers: ['site/login.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/login.html');
      submit(p, 'loginForm');
      t.eq(p.text('error'), 'Please fill in all fields.', 'nothing typed');
      t.eq(p.document.getElementById('error').style.display, 'block', 'the message is shown');
      p.type('username', '   ');
      p.type('password', 'secret');
      submit(p, 'loginForm');
      t.eq(p.text('error'), 'Please fill in all fields.', 'a name of spaces is nothing');
      p.type('username', 'rower');
      p.type('password', '');
      submit(p, 'loginForm');
      t.eq(p.text('error'), 'Please fill in all fields.', 'no password is nothing');
      t.eq(p.server.calls.length, 0, 'nothing was sent');
    }
  },
  {
    name: 'pages/the-site-login-page-stores-the-token-and-goes-home',
    covers: ['site/login.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/login.html', {
        prepare: (w) => w.server.addUser('rower', 'secret')
      });
      p.type('username', '  rower  ');
      p.type('password', 'secret');
      submit(p, 'loginForm');
      await p.advance(200);
      t.eq(calls(p, LOGIN).length, 1, 'one call');
      t.eq(calls(p, LOGIN)[0].body.username, 'rower', 'the name is trimmed');
      t.eq(p.localStorage.getItem('xesync_token'), p.server.tokenOf('rower'), 'the token is kept');
      t.eq(p.navigations.length, 1, 'one navigation');
      t.match(p.navigations[0].to, /home\.html$/, 'to the dashboard');
    }
  },
  {
    name: 'pages/the-site-login-page-says-why-a-wrong-password-is-refused',
    covers: ['site/login.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/login.html', {
        prepare: (w) => w.server.addUser('rower', 'secret')
      });
      p.type('username', 'rower');
      p.type('password', 'wrong-one');
      submit(p, 'loginForm');
      await p.advance(200);
      t.eq(p.text('error'), 'Invalid username or password', 'the server said why');
      t.eq(p.document.getElementById('password').value, '', 'the password is cleared');
      t.eq(p.document.getElementById('submitBtn').disabled, false, 'the button works again');
      t.eq(p.document.getElementById('submitBtn').textContent, 'Sign In', 'and says what it does');
      t.eq(p.navigations.length, 0, 'nobody went anywhere');
    }
  },
  {
    name: 'pages/the-site-login-page-tries-the-password-as-typed-when-it-ends-with-a-space',
    covers: ['site/login.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/login.html', {
        prepare: (w) => w.server.addUser('rower', 'secret ')
      });
      p.type('username', 'rower');
      p.type('password', 'secret ');
      submit(p, 'loginForm');
      await p.advance(400);
      const sent = calls(p, LOGIN);
      t.eq(sent.length, 2, 'two attempts');
      t.eq(sent[0].body.password, 'secret', 'first without the space');
      t.eq(sent[1].body.password, 'secret ', 'then as it was typed');
      t.eq(p.localStorage.getItem('xesync_token'), p.server.tokenOf('rower'), 'and it gets in');
    }
  },
  {
    name: 'pages/the-site-login-page-reports-a-server-error',
    covers: ['site/login.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/login.html', {
        faults: { [LOGIN]: { mode: 'http', status: 500 } }
      });
      p.type('username', 'rower');
      p.type('password', 'secret');
      submit(p, 'loginForm');
      await p.advance(200);
      t.eq(p.text('error'), 'Login failed: HTTP 500', 'what the server answered');
      t.eq(p.document.getElementById('submitBtn').disabled, false, 'the button works again');
    }
  },
  {
    name: 'pages/the-site-login-page-reports-a-network-error',
    covers: ['site/login.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/login.html', {
        faults: { [LOGIN]: { mode: 'network' } }
      });
      p.type('username', 'rower');
      p.type('password', 'secret');
      submit(p, 'loginForm');
      await p.advance(200);
      t.eq(p.text('error'), 'Login failed: Failed to fetch', 'what happened');
      t.eq(p.localStorage.getItem('xesync_token'), null, 'no token is kept');
    }
  },
  {
    name: 'pages/the-site-register-page-scores-the-password',
    covers: ['site/register.html:checkStrength'],
    async run(t) {
      const p = await site(t, 'site/register.html');
      const fill = p.document.getElementById('strengthFill');
      p.type('password', 'short');
      t.eq(p.text('strengthLabel'), '', 'a short password is not even weak');
      t.eq(fill.style.width, '0%', 'the bar is empty');
      p.type('password', 'abcdefgh');
      t.eq(p.text('strengthLabel'), 'Weak', 'eight letters are weak');
      t.eq(fill.style.width, '30%', 'a third of the bar');
      p.type('password', 'abcdefghijkl');
      t.eq(p.text('strengthLabel'), 'Fair', 'twelve letters are fair');
      p.type('password', 'abcdefghijkl1');
      t.eq(p.text('strengthLabel'), 'Good', 'with a digit it is good');
      p.type('password', 'abcdefghijkl1!');
      t.eq(p.text('strengthLabel'), 'Strong', 'with a sign it is strong');
      t.eq(fill.style.width, '100%', 'the whole bar');
      t.eq(fill.style.background, '#00d4ff', 'in the colour of the strongest');
    }
  },
  {
    name: 'pages/the-site-register-page-refuses-what-it-can-refuse-itself',
    covers: ['site/register.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/register.html');
      p.type('username', 'a b');
      p.type('email', 'rower@rower.test');
      p.type('password', 'longenough');
      p.type('confirm', 'longenough');
      submit(p, 'registerForm');
      t.eq(p.text('error'), 'Username cannot contain spaces.', 'a name with a space');
      p.type('username', 'ab');
      submit(p, 'registerForm');
      t.eq(p.text('error'), 'Username must be at least 3 characters.', 'a short name');
      p.type('username', 'rower');
      p.type('password', 'short');
      p.type('confirm', 'short');
      submit(p, 'registerForm');
      t.eq(p.text('error'), 'Password must be at least 8 characters.', 'a short password');
      p.type('password', 'longenough');
      p.type('confirm', 'something-else');
      submit(p, 'registerForm');
      t.eq(p.text('error'), 'Passwords do not match.', 'two different passwords');
      t.eq(calls(p, REGISTER).length, 0, 'nothing was sent');
    }
  },
  {
    name: 'pages/the-site-register-page-creates-the-account',
    covers: ['site/register.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/register.html');
      p.type('username', 'newrower');
      p.type('email', '  new@rower.test ');
      p.type('password', 'longenough');
      p.type('confirm', 'longenough');
      submit(p, 'registerForm');
      await p.advance(200);
      t.eq(calls(p, REGISTER)[0].body.email, 'new@rower.test', 'the address is trimmed');
      t.eq(p.document.getElementById('registerForm').style.display, 'none', 'the form is gone');
      t.eq(p.document.getElementById('success').style.display, 'block', 'the rower is told to check their inbox');
      t.eq(p.server.emails().length, 1, 'a verification email is queued');
      t.check(!!p.server.userOf('newrower'), 'the account exists');
    }
  },
  {
    name: 'pages/the-site-register-page-shows-what-the-server-refuses',
    covers: ['site/register.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/register.html', {
        prepare: (w) => w.server.addUser('taken', 'longenough')
      });
      p.type('username', 'taken');
      p.type('email', 'taken@rower.test');
      p.type('password', 'longenough');
      p.type('confirm', 'longenough');
      submit(p, 'registerForm');
      await p.advance(200);
      t.eq(p.text('error'), 'Username already taken', 'the server said why');
      t.eq(p.document.getElementById('submitBtn').disabled, false, 'the button works again');
      t.eq(p.document.getElementById('submitBtn').textContent, 'Create Account', 'and says what it does');
      t.ne(p.document.getElementById('success').style.display, 'block', 'no success is shown');
    }
  },
  {
    name: 'pages/the-site-register-page-reports-a-network-error',
    covers: ['site/register.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/register.html', {
        faults: { [REGISTER]: { mode: 'network' } }
      });
      p.type('username', 'newrower');
      p.type('email', 'new@rower.test');
      p.type('password', 'longenough');
      p.type('confirm', 'longenough');
      submit(p, 'registerForm');
      await p.advance(200);
      t.eq(p.text('error'), 'Network error: Failed to fetch', 'what happened');
      t.eq(p.document.getElementById('submitBtn').disabled, false, 'the button works again');
    }
  },
  {
    name: 'pages/the-site-reset-request-sends-nothing-without-an-address',
    covers: ['site/reset_request.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/reset_request.html');
      submit(p, 'resetForm');
      t.eq(p.server.calls.length, 0, 'nothing was sent');
      t.eq(p.document.getElementById('msg').style.display, 'none', 'and nothing is said');
      p.type('email', '   ');
      submit(p, 'resetForm');
      t.eq(p.server.calls.length, 0, 'an address of spaces is no address');
    }
  },
  {
    name: 'pages/the-site-reset-request-answers-the-same-for-a-known-address',
    covers: ['site/reset_request.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/reset_request.html', {
        prepare: (w) => w.server.addUser('rower', 'secret', { email: 'rower@rower.test' })
      });
      p.type('email', ' rower@rower.test ');
      submit(p, 'resetForm');
      await p.advance(200);
      t.eq(p.text('msg'), 'If an account exists for that address, a reset link has been sent. Check your inbox.',
        'the rower is told to look in their inbox');
      t.eq(p.document.getElementById('msg').className, 'msg success', 'as a success');
      t.eq(p.server.emails().length, 1, 'a mail is queued');
      t.check(!!p.server.resetToken('rower'), 'with a reset token in it');
    }
  },
  {
    name: 'pages/the-site-reset-request-answers-the-same-for-an-unknown-address',
    covers: ['site/reset_request.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/reset_request.html', {
        prepare: (w) => w.server.addUser('rower', 'secret', { email: 'rower@rower.test' })
      });
      p.type('email', 'nobody@rower.test');
      submit(p, 'resetForm');
      await p.advance(200);
      t.eq(p.text('msg'), 'If an account exists for that address, a reset link has been sent. Check your inbox.',
        'the same words, so nobody can guess who has an account');
      t.eq(p.server.emails().length, 0, 'but no mail is sent');
    }
  },
  {
    name: 'pages/the-site-reset-request-reports-a-network-error',
    covers: ['site/reset_request.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/reset_request.html', {
        faults: { [RESET_REQUEST]: { mode: 'network' } }
      });
      p.type('email', 'rower@rower.test');
      submit(p, 'resetForm');
      await p.advance(200);
      t.eq(p.text('msg'), 'Network error: Failed to fetch', 'what happened');
      t.eq(p.document.getElementById('msg').className, 'msg error', 'as an error');
    }
  },
  {
    name: 'pages/the-site-reset-page-without-a-token-says-so',
    covers: ['site/reset_password.html'],
    async run(t) {
      const p = await site(t, 'site/reset_password.html');
      t.eq(p.document.getElementById('form-block').style.display, 'none', 'the form is not shown');
      t.eq(p.text('msg'), 'Missing or invalid reset link.', 'the rower is told why');
      t.eq(p.server.calls.length, 0, 'nothing was sent');
    }
  },
  {
    name: 'pages/the-site-reset-page-checks-the-passwords',
    covers: ['site/reset_password.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/reset_password.html', { search: '?token=whatever' });
      p.type('password', 'short');
      p.type('confirm', 'short');
      submit(p, 'resetForm');
      t.eq(p.text('msg'), 'Password must be at least 8 characters.', 'a short password');
      p.type('password', 'longenough');
      p.type('confirm', 'something-else');
      submit(p, 'resetForm');
      t.eq(p.text('msg'), 'Passwords do not match.', 'two different passwords');
      t.eq(p.server.calls.length, 0, 'nothing was sent');
    }
  },
  {
    name: 'pages/the-site-reset-page-sets-a-new-password',
    covers: ['site/reset_password.html:handleSubmit'],
    async run(t) {
      const ask = await site(t, 'site/reset_request.html', {
        prepare: (w) => w.server.addUser('rower', 'secret', { email: 'rower@rower.test' })
      });
      ask.type('email', 'rower@rower.test');
      submit(ask, 'resetForm');
      await ask.advance(200);
      const token = ask.server.resetToken('rower');
      t.check(!!token, 'a reset token was made');

      const p = await site(t, 'site/reset_password.html', { search: '?token=' + token, server: ask.server });
      p.type('password', 'brandnewpass');
      p.type('confirm', 'brandnewpass');
      submit(p, 'resetForm');
      await p.advance(200);
      await ask.advance(200);
      t.eq(p.text('msg'), 'Password updated. You can now log in with your new password.', 'the rower is told');
      t.eq(p.document.getElementById('form-block').style.display, 'none', 'the form is gone');
      t.eq(p.document.getElementById('loginLink').style.display, 'block', 'and a way to log in is shown');

      // The link is good once.
      const again = await site(t, 'site/reset_password.html', { search: '?token=' + token, server: ask.server });
      again.type('password', 'anotherpass');
      again.type('confirm', 'anotherpass');
      submit(again, 'resetForm');
      await again.advance(200);
      await ask.advance(200);
      t.eq(again.text('msg'), 'Invalid or already-used token', 'the same link does not work twice');
    }
  },
  {
    name: 'pages/the-site-reset-page-refuses-a-token-nobody-knows',
    covers: ['site/reset_password.html:handleSubmit'],
    async run(t) {
      const p = await site(t, 'site/reset_password.html', { search: '?token=nobody' });
      p.type('password', 'longenough');
      p.type('confirm', 'longenough');
      submit(p, 'resetForm');
      await p.advance(200);
      t.eq(p.text('msg'), 'Invalid or already-used token', 'the server refuses');
      t.eq(p.document.getElementById('submitBtn').disabled, false, 'the button works again');
      t.eq(p.document.getElementById('loginLink').style.display, 'none', 'no way in is offered');
    }
  },
  {
    name: 'pages/the-site-verify-page-without-a-token-says-so',
    covers: ['site/verify.html'],
    async run(t) {
      const p = await site(t, 'site/verify.html');
      t.eq(p.text('title'), 'Invalid link', 'the title says it');
      t.eq(p.text('msg'), 'No verification token provided.', 'and why');
      t.eq(p.document.getElementById('cta').style.display, 'none', 'no way in is offered');
      t.eq(p.server.calls.length, 0, 'nothing was sent');
    }
  },
  {
    name: 'pages/the-site-verify-page-activates-the-account',
    covers: ['site/verify.html', 'site/register.html:handleSubmit'],
    async run(t) {
      const reg = await site(t, 'site/register.html');
      reg.type('username', 'newrower');
      reg.type('email', 'new@rower.test');
      reg.type('password', 'longenough');
      reg.type('confirm', 'longenough');
      submit(reg, 'registerForm');
      await reg.advance(200);
      const token = reg.server.verificationToken('newrower');
      t.check(!!token, 'a verification token was made');
      t.eq(reg.server.userOf('newrower').verified, false, 'the account is not active yet');

      const p = await site(t, 'site/verify.html', { search: '?token=' + token, server: reg.server });
      await p.advance(200);
      await reg.advance(200);
      t.eq(p.text('title'), 'Email verified', 'the title says it');
      t.includes(p.text('msg'), 'Welcome, newrower!', 'the rower is greeted');
      t.eq(p.document.getElementById('cta').style.display, 'inline-block', 'and a way in is offered');
      t.eq(reg.server.userOf('newrower').verified, true, 'the account is active');
    }
  },
  {
    name: 'pages/the-site-verify-page-shows-a-refusal',
    covers: ['site/verify.html'],
    async run(t) {
      const p = await site(t, 'site/verify.html', { search: '?token=nobody' });
      await p.advance(200);
      t.eq(p.text('title'), 'Verification failed', 'the title says it');
      t.eq(p.text('msg'), 'Invalid or already-used token', 'and why');
      t.eq(p.document.getElementById('cta').style.display, 'none', 'no way in is offered');
    }
  },
  {
    name: 'pages/the-site-verify-page-reports-a-server-error',
    covers: ['site/verify.html'],
    async run(t) {
      const p = await site(t, 'site/verify.html', {
        search: '?token=whatever',
        faults: { [VERIFY]: { mode: 'http', status: 500 } }
      });
      await p.advance(200);
      t.eq(p.text('title'), 'Verification failed', 'the title says it');
      t.eq(p.text('msg'), 'HTTP 500', 'and what the server answered');
    }
  },

  // ===================================================================
  // analytics.html
  // ===================================================================
  {
    name: 'pages/analytics-without-a-token-goes-to-the-login-page',
    covers: ['app/analytics.html'],
    async run(t) {
      const p = await t.page('app/analytics.html', { startMs: NOW });
      await p.advance(300);
      t.eq(p.navigations.length, 1, 'one navigation');
      t.match(p.navigations[0].to, /login\.html$/, 'to the login page');
      t.eq(p.server.calls.length, 0, 'nothing was asked');
    }
  },
  {
    name: 'pages/analytics-shows-the-figures-and-fills-the-quiet-days',
    covers: ['app/analytics.html', 'app/analytics.html:barChart'],
    async run(t) {
      const p = await t.page('app/analytics.html', {
        startMs: NOW,
        setup: (w) => {
          w.localStorage.setItem('xesync_token', 'tok');
          w.server.fault(USAGE, {
            mode: 'rows',
            rows: [{
              status: 'success',
              data: {
                totalUsers: 12, verifiedUsers: 9,
                connectedUsers7d: 3, connectedUsers30d: 5,
                rowedUsers7d: 2, rowedUsers30d: 4,
                totalWorkouts: 40, totalDistanceM: 123456, totalDurationSec: 36000,
                workoutsByDay: [{ day: '2026-12-08', count: 2 }],
                signupsByDay: []
              }
            }]
          });
        }
      });
      await p.advance(300);
      t.eq(p.document.getElementById('status').style.display, 'none', 'the status line is hidden');
      const stats = p.text('stats');
      t.includes(stats, 'USAGE ANALYTICS', 'the page says what it is');
      t.includes(stats, 'Total accounts', 'the accounts');
      t.includes(stats, '12', 'twelve of them');
      t.includes(stats, 'Verified', 'the verified ones');
      t.includes(stats, 'Total distance', 'the distance');
      t.includes(stats, '123.5 km', 'in kilometres');
      t.includes(stats, 'Total time rowed', 'the time');
      t.includes(stats, '10.0 h', 'in hours');
      t.includes(stats, '2 over the last 30 days', 'the two workouts of the one day that has some');
      t.includes(stats, '0 over the last 30 days', 'and no signup at all');
      const bars = (p.html('stats').match(/<rect /g) || []).length;
      t.eq(bars, 60, 'thirty days in each of the two charts');
    }
  },
  {
    name: 'pages/analytics-sends-a-dead-token-back-to-the-login-page',
    covers: ['app/analytics.html'],
    async run(t) {
      const p = await t.page('app/analytics.html', {
        startMs: NOW,
        setup: (w) => {
          w.localStorage.setItem('xesync_token', 'tok');
          w.server.fault(USAGE, { mode: 'rows', rows: [{ status: 'error', error: 'Invalid or expired token' }] });
        }
      });
      await p.advance(300);
      t.eq(p.localStorage.getItem('xesync_token'), null, 'the dead token is dropped');
      t.eq(p.navigations.length, 1, 'one navigation');
      t.match(p.navigations[0].to, /login\.html$/, 'to the login page');
    }
  },
  {
    name: 'pages/analytics-shows-another-refusal-as-it-is',
    covers: ['app/analytics.html'],
    async run(t) {
      const p = await t.page('app/analytics.html', {
        startMs: NOW,
        setup: (w) => {
          w.localStorage.setItem('xesync_token', 'tok');
          w.server.fault(USAGE, { mode: 'rows', rows: [{ status: 'error', error: 'Not allowed' }] });
        }
      });
      await p.advance(300);
      t.eq(p.text('status'), 'Not allowed', 'the server said why');
      t.eq(p.navigations.length, 0, 'the page stays');
    }
  },
  {
    name: 'pages/analytics-reports-a-server-error',
    covers: ['app/analytics.html'],
    async run(t) {
      const p = await t.page('app/analytics.html', {
        startMs: NOW,
        setup: (w) => {
          w.localStorage.setItem('xesync_token', 'tok');
          w.server.fault(USAGE, { mode: 'http', status: 500 });
        }
      });
      await p.advance(300);
      t.eq(p.text('status'), 'Error: HTTP 500', 'what the server answered');
    }
  },

  // ===================================================================
  // test_app.html - the page that drives the AppInventor bridge by hand
  // ===================================================================
  {
    name: 'pages/the-bridge-test-page-logs-what-the-app-sends',
    covers: ['app/test_app.html:handleAppResponse'],
    async run(t) {
      const sent = [];
      const p = await t.page('app/test_app.html', {
        startMs: NOW,
        appInventor: { setWebViewString: (s) => { sent.push(s); } }
      });
      await p.advance(200);
      p.ctx.handleAppResponse(JSON.stringify({ action: 'loginResult', success: true, token: 'abcdef0123456789', username: 'demo' }));
      t.includes(logOf(p), 'loginResult OK, user=demo', 'a login that worked');
      p.ctx.handleAppResponse(JSON.stringify({ action: 'loginResult', success: false, error: 'Invalid credentials' }));
      t.includes(logOf(p), 'loginResult FAIL: Invalid credentials', 'a login that did not');
      p.ctx.handleAppResponse(JSON.stringify({ action: 'saveAck' }));
      t.includes(logOf(p), 'saveAck', 'a save the phone kept');
      p.ctx.handleAppResponse(JSON.stringify({ action: 'uploadAck', workout: 'workout_20261209_120000' }));
      t.includes(logOf(p), 'uploadAck cleared TinyDB tag: workout_20261209_120000', 'a tag the phone cleared');
      p.ctx.handleAppResponse(JSON.stringify({ action: 'somethingElse', x: 1 }));
      t.includes(logOf(p), 'APP → somethingElse', 'and anything else, as it is');
      p.ctx.handleAppResponse('not json at all');
      t.includes(logOf(p), 'ERROR: bad JSON from app: not json at all', 'a message that is not JSON is said so');
      t.eq(sent.length, 0, 'nothing was sent back to the phone');
    }
  },
  {
    name: 'pages/the-bridge-test-page-needs-a-token-before-it-uploads',
    covers: ['app/test_app.html:doUploadWorkout', 'app/test_app.html:doUploadAck', 'app/test_app.html:doTagCleared'],
    async run(t) {
      const sent = [];
      const p = await t.page('app/test_app.html', {
        startMs: NOW,
        appInventor: { setWebViewString: (s) => { sent.push(s); } }
      });
      await p.advance(200);
      p.ctx.doUploadWorkout();
      t.includes(logOf(p), 'ERROR: no token — do login first', 'no upload without a login');
      p.ctx.doUploadAck();
      t.includes(logOf(p), 'ERROR: no workout tag — do uploadWorkout first', 'no acknowledgement without a workout');
      p.ctx.doTagCleared();
      t.includes(logOf(p), 'ERROR: no workout tag — do uploadWorkout first', 'and no cleared tag either');
      t.eq(sent.length, 0, 'nothing was sent to the phone');
    }
  },
  {
    name: 'pages/the-bridge-test-page-builds-a-whole-workout',
    covers: ['app/test_app.html:doSaveData', 'app/test_app.html:buildPayload'],
    async run(t) {
      const sent = [];
      const p = await t.page('app/test_app.html', {
        startMs: NOW,
        appInventor: { setWebViewString: (s) => { sent.push(s); } }
      });
      await p.advance(200);
      p.ctx.doSaveData();
      t.eq(sent.length, 1, 'one message to the phone');
      const msg = JSON.parse(sent[0]);
      t.eq(msg.action, 'saveData', 'a workout to keep');
      t.eq(msg.data.version, 1, 'in the current format');
      t.eq(msg.data.samples.length, 1820, 'one sample a second for the whole session');
      t.eq(msg.data.summary.duration, 1820, 'the duration');
      t.eq(msg.data.summary.distance, 5012, 'the distance');
      t.eq(msg.data.summary.strokes, 412, 'the strokes');
      t.eq(msg.data.summary.calories, 287, 'the calories');
      t.eq(msg.data.samples[0].length, 7, 'each sample has the seven fields the app sends');
      t.eq(msg.data.samples[0][0], 0, 'and starts at the first second');
    }
  },
  {
    name: 'pages/the-bridge-test-page-logs-in-for-real',
    covers: ['app/test_app.html:fetchToken', 'app/test_app.html:doLoginOk', 'app/test_app.html:doUploadWorkout'],
    async run(t) {
      const sent = [];
      const p = await t.page('app/test_app.html', {
        startMs: NOW,
        appInventor: { setWebViewString: (s) => { sent.push(s); } },
        setup: (w) => w.server.addUser('demo', 'demo1234')
      });
      await p.advance(200);
      p.ctx.doLoginOk();
      await p.advance(200);
      t.includes(logOf(p), 'Login OK — token=', 'the login worked');
      const login = JSON.parse(sent[0]);
      t.eq(login.action, 'loginResult', 'the phone is told');
      t.eq(login.success, true, 'that it worked');
      t.eq(login.username, 'demo', 'for that account');
      t.eq(login.token, p.server.tokenOf('demo'), 'with the token of the server');

      p.ctx.doUploadWorkout();
      const up = JSON.parse(sent[1]);
      t.eq(up.action, 'uploadWorkout', 'then a workout is handed over');
      t.eq(up.token, login.token, 'with the same token');
      t.match(up.workout, /^workout_\d{8}_\d{6}$/, 'and a tag the phone can find again');
      t.eq(up.data.samples.length, 1820, 'holding the whole session');

      p.ctx.doUploadAck();
      const ack = JSON.parse(sent[2]);
      t.eq(ack.action, 'uploadAck', 'and the tag is acknowledged');
      t.eq(ack.workout, up.workout, 'the same one');
    }
  },
  {
    name: 'pages/the-bridge-test-page-says-when-a-login-is-refused',
    covers: ['app/test_app.html:fetchToken', 'app/test_app.html:doAutoLogin', 'app/test_app.html:doLoginFail'],
    async run(t) {
      const sent = [];
      const p = await t.page('app/test_app.html', {
        startMs: NOW,
        appInventor: { setWebViewString: (s) => { sent.push(s); } }
      });
      await p.advance(200);
      p.ctx.doAutoLogin();
      await p.advance(200);
      t.includes(logOf(p), 'Login FAILED:', 'the server refused');
      t.eq(sent.length, 0, 'nothing was sent to the phone');
      p.ctx.doLoginFail();
      t.eq(sent.length, 1, 'a refusal can still be sent by hand');
      const msg = JSON.parse(sent[0]);
      t.eq(msg.action, 'loginResult', 'as a login result');
      t.eq(msg.success, false, 'that failed');
      t.eq(msg.error, 'Invalid credentials', 'with the words of the page');
    }
  }
];

// The message of the week follows the number of sessions rowed this week.
const WEEK_MESSAGES = [
  [0, 'Ready when you are.'],
  [1, 'Nice start to the week.'],
  [2, 'Good progress.'],
  [3, 'Good progress.'],
  [4, 'Strong week.'],
  [5, 'Strong week.'],
  [6, 'Excellent consistency.']
];

for (const [count, message] of WEEK_MESSAGES) {
  scenarios.push({
    name: 'pages/the-week-message-for-' + count + '-session' + (count === 1 ? '' : 's'),
    covers: ['app/home.html:renderSummary', 'app/home.html:encouragement'],
    async run(t) {
      const rows = [row({ workout_id: 'old', workout_date: iso(THIS_YEAR) })];
      for (let i = 0; i < count; i++) rows.push(row({ workout_id: 'w' + i }));
      const p = await dashboard(t, { rows: { [LIST]: rows, [SCORES]: [], [KOIS]: [] } });
      const said = p.all('.summary-message')[0].textContent;
      t.eq(said, message, count + ' session(s) this week');
      const week = p.all('.summary-block')[0].textContent;
      t.includes(week, count + ' session' + (count === 1 ? '' : 's'), 'and the week counts them');
    }
  });
}

module.exports = { group: 'pages', scenarios: scenarios };
