// =====================================================================
// history-koi.spec.js - the history screen, and the koi it counts.
//
// CARP QUEST is the mode whose point is the koi, so the history has to
// remember them: how many were caught, across the sessions. The data is
// already there (workouts.koi_landed, and the RPC that reads it) - what
// this pins is the screen's own wiring: the rows it gets, and the
// counter it draws from them.
//
// The API is stubbed here: the point is the screen, not the server. The
// server's own contract is covered by save-workout.db.spec.js, against a
// real database.
//
//   npx playwright test --project=client tests/e2e/history-koi.spec.js
// =====================================================================

'use strict';

const { test, expect } = require('@playwright/test');

// One session of the history, with the shape list_workouts answers.
function row(id, date) {
  return {
    workout_id: id,
    workout_date: date,
    distance_m: 5000,
    duration_sec: 1500,
    total_strokes: 320,
    avg_watts: 160,
    avg_spm: 24,
    avg_pace_sec: 100,
    calories: 320,
    avg_hr: 120
  };
}

// Stubs the four calls the history screen makes. The koi endpoint
// answers with one row per session that had a koi.
async function stubApi(page, kois) {
  await page.route('**/rpc/list_workouts', (r) =>
    r.fulfill({ json: [row('w1', '2026-11-20T10:00:00Z'), row('w2', '2026-11-21T10:00:00Z')] }));
  await page.route('**/rpc/list_workout_scores', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_daily_pars', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_kois', (r) => r.fulfill({ json: kois }));
  await page.addInitScript(() => localStorage.setItem('xesync_token', 'test-token'));
}

test('the history says how many koi were caught', async ({ page }) => {
  test.setTimeout(40000);
  await stubApi(page, [
    { workout_id: 'w1', koi_landed: true },
    { workout_id: 'w2', koi_landed: true }
  ]);

  await page.goto('/home.html');

  const counter = page.locator('.summary-koi');
  await expect(counter).toBeVisible();
  // Two sessions, two koi.
  await expect(counter).toContainText('2');
});

test('a rower who has caught nothing is told so', async ({ page }) => {
  test.setTimeout(40000);
  // The endpoint answers: zero koi is an answer, and it is shown. A
  // failed call is not - then the block is simply not there.
  await stubApi(page, []);

  await page.goto('/home.html');

  const counter = page.locator('.summary-koi');
  await expect(counter).toBeVisible();
  await expect(counter).toContainText('0');
});

test('when the server cannot answer, the counter is not there at all', async ({ page }) => {
  test.setTimeout(40000);
  await page.route('**/rpc/list_workouts', (r) =>
    r.fulfill({ json: [row('w1', '2026-11-20T10:00:00Z')] }));
  await page.route('**/rpc/list_workout_scores', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_daily_pars', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_kois', (r) => r.abort());
  await page.addInitScript(() => localStorage.setItem('xesync_token', 'test-token'));

  await page.goto('/home.html');

  // The history still renders - the koi is an extra, not a precondition.
  await expect(page.locator('.rowing-card').first()).toBeVisible();
  await expect(page.locator('.summary-koi')).toHaveCount(0);
});
