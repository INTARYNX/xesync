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

test('the history says how many koi were caught, every one of every session', async ({ page }) => {
  test.setTimeout(40000);
  // Koi come one after the other now: a session lands one, or several.
  await stubApi(page, [
    { workout_id: 'w1', koi_landed: true, koi_count: 3 },
    { workout_id: 'w2', koi_landed: true, koi_count: 2 }
  ]);

  await page.goto('/home.html');

  const counter = page.locator('.summary-koi');
  await expect(counter).toBeVisible();
  // Three and two: five koi, not two sessions.
  await expect(counter).toContainText('5');

  // And each session says its own: how many, when it was more than one.
  const cards = page.locator('.rowing-card');
  await expect(cards).toHaveCount(2);
  const marks = await page.locator('.card-koi').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  expect(marks.sort()).toEqual(['\u00d72', '\u00d73']);
});

test('a session that landed one koi shows the mark, and no number', async ({ page }) => {
  test.setTimeout(40000);
  await stubApi(page, [{ workout_id: 'w1', koi_landed: true, koi_count: 1 }]);

  await page.goto('/home.html');

  await expect(page.locator('.summary-koi')).toContainText('1');
  await expect(page.locator('.card-koi')).toHaveCount(1);
  await expect(page.locator('.card-koi-n')).toHaveCount(0);
});

test('a server from before the count still says one koi per session', async ({ page }) => {
  test.setTimeout(40000);
  // No koi_count at all: that server only knew whether one was landed - and
  // then one was the most there could be.
  await stubApi(page, [
    { workout_id: 'w1', koi_landed: true },
    { workout_id: 'w2', koi_landed: true }
  ]);

  await page.goto('/home.html');

  await expect(page.locator('.summary-koi')).toContainText('2');
  await expect(page.locator('.card-koi-n')).toHaveCount(0);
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

// -- the summary says how many koi in the week, the month and the year ------

// "Today" is a Friday, so the week began on Monday the 23rd. Four sessions, one in
// each place a koi can be counted: this week, this month only, this year only, and
// last year (the year's block does not have it).
async function stubDated(page, kois) {
  await page.clock.setFixedTime(new Date('2026-11-27T12:00:00'));
  await page.route('**/rpc/list_workouts', (r) => r.fulfill({
    json: [
      row('w1', '2026-11-25T10:00:00'),
      row('w2', '2026-11-10T10:00:00'),
      row('w3', '2026-03-05T10:00:00'),
      row('w4', '2025-12-20T10:00:00')
    ]
  }));
  await page.route('**/rpc/list_workout_scores', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_daily_pars', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_kois', (r) => r.fulfill({ json: kois }));
  await page.addInitScript(() => localStorage.setItem('xesync_token', 'test-token'));
}

test('the summary counts the koi of the week, the month and the year, each in its own block', async ({ page }) => {
  test.setTimeout(40000);
  await stubDated(page, [
    { workout_id: 'w1', koi_landed: true, koi_count: 2 },
    { workout_id: 'w2', koi_landed: true, koi_count: 3 },
    { workout_id: 'w3', koi_landed: true, koi_count: 4 },
    { workout_id: 'w4', koi_landed: true, koi_count: 5 }
  ]);

  await page.goto('/home.html');

  const block = (label) => page.locator('.summary-block', { hasText: label });
  // The week: the 2 of the 25th. The month: that and the 3 of the 10th. The year: those, and the 4 of March.
  await expect(block('This week').locator('.summary-koi-line')).toHaveText('2');
  await expect(block('This month').locator('.summary-koi-line')).toHaveText('5');
  await expect(block('This year').locator('.summary-koi-line')).toHaveText('9');
  // The koi of last year are in none of them - only in the total, which is all of them.
  await expect(page.locator('.summary-koi')).toContainText('14');
});

test('a week without a koi says zero, it does not hide the line', async ({ page }) => {
  test.setTimeout(40000);
  await stubDated(page, [{ workout_id: 'w3', koi_landed: true, koi_count: 1 }]);

  await page.goto('/home.html');

  const block = (label) => page.locator('.summary-block', { hasText: label });
  await expect(block('This week').locator('.summary-koi-line')).toHaveText('0');
  await expect(block('This month').locator('.summary-koi-line')).toHaveText('0');
  await expect(block('This year').locator('.summary-koi-line')).toHaveText('1');
});

test('when the server cannot answer, no block says a koi number', async ({ page }) => {
  test.setTimeout(40000);
  await page.clock.setFixedTime(new Date('2026-11-27T12:00:00'));
  await page.route('**/rpc/list_workouts', (r) => r.fulfill({ json: [row('w1', '2026-11-25T10:00:00')] }));
  await page.route('**/rpc/list_workout_scores', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_daily_pars', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_kois', (r) => r.abort());
  await page.addInitScript(() => localStorage.setItem('xesync_token', 'test-token'));

  await page.goto('/home.html');

  await expect(page.locator('.summary-block', { hasText: 'This week' })).toBeVisible();
  await expect(page.locator('.summary-koi-line')).toHaveCount(0);
});

// -- the icons sit on the text they belong to --------------------------------

// How far, in CSS px, an icon's middle is from the middle of the digits next to it.
// The digits' middle is half their height above the baseline, on the text's own
// font: the line box around them says nothing about where they are.
async function iconOffsets(page, selector) {
  return page.evaluate(async (sel) => {
    await document.fonts.ready;
    return [...document.querySelectorAll(sel)].map((svg) => {
      const host = svg.parentElement;
      const cs = getComputedStyle(host);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const ascent = ctx.measureText('0').actualBoundingBoxAscent;
      // An empty inline-block rests on the baseline of the line it is in.
      const mark = document.createElement('span');
      mark.style.cssText = 'display:inline-block;width:0;height:0';
      host.appendChild(mark);
      const baseline = mark.getBoundingClientRect().bottom;
      mark.remove();
      const r = svg.getBoundingClientRect();
      return (r.top + r.height / 2) - (baseline - ascent / 2);
    });
  }, selector);
}

test('the koi icons sit on the middle of the digits they go with', async ({ page }) => {
  test.setTimeout(40000);
  await stubDated(page, [
    { workout_id: 'w1', koi_landed: true, koi_count: 2 },
    { workout_id: 'w2', koi_landed: true, koi_count: 3 }
  ]);
  await page.goto('/home.html');
  await expect(page.locator('.summary-koi-line').first()).toBeVisible();

  for (const sel of ['.summary-koi-line svg', '.summary-koi svg', '.card-koi svg']) {
    const offsets = await iconOffsets(page, sel);
    expect(offsets.length, `${sel} is on the page`).toBeGreaterThan(0);
    for (const o of offsets) expect(Math.abs(o), `${sel}: ${o.toFixed(2)} px off the digits' middle`).toBeLessThanOrEqual(1);
  }
});

test('the settings button is on the same line as the message beside it', async ({ page }) => {
  test.setTimeout(40000);
  await stubDated(page, [{ workout_id: 'w1', koi_landed: true, koi_count: 1 }]);
  await page.goto('/home.html');

  const message = await page.locator('.summary-message').boundingBox();
  const gear = await page.locator('#account-toggle').boundingBox();
  const gap = Math.abs((message.y + message.height / 2) - (gear.y + gear.height / 2));
  expect(gap, 'the message and the button share one centre line').toBeLessThanOrEqual(1.5);
});
