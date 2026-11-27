// =====================================================================
// history-charts.spec.js - the charts of a past session, and how they begin.
//
// The first seconds of a session are not like the rest: the boat is standing
// still, the first strokes are counted, the machine has no history to average
// over. The charts used to take that at its word - a pace curve that started on
// a number the recorder made up, a scale set by two seconds of start-up so the
// real row was a line at the bottom, a watts axis that went below zero - and the
// four did not even share a time axis. What this pins is that the start of a
// session is drawn the way the rest of it is: on the rower's own data, on one
// scale, inside the frame.
//
// The API is stubbed: the point is the page, not the server.
//
//   npx playwright test --project=client tests/e2e/history-charts.spec.js
// =====================================================================

'use strict';

const { test, expect } = require('@playwright/test');

// The start of the session of 2026-11-27 18:18, as the server returned it - [t, distance,
// spm, watts, hr, pace] - and then a steady row at 2:20 /500m.
function samples() {
  const start = [
    [0.0, 0, 18, 13, null, 150],     // the recorder's own default: the rower had not moved yet
    [2.0, 4, 19, 18, null, 252],
    [4.0, 10, 25, 42, null, 199],
    [5.0, 14, 32, 71, null, 179],
    [6.0, 17, 32, 71, null, 177],
    [8.0, 23, 28, 94, null, 174],
    [10.0, 30, 27, 94, null, 167]
  ];
  const rest = [];
  for (let k = 0; k < 100; k++) {
    const t = 12 + k;
    rest.push([t, 35 + k * 3.6, 26 + (k % 5) * 0.5, 140 + (k % 7) * 4, null, 140 + (k % 3)]);
  }
  return start.concat(rest);
}

async function openSession(page) {
  await page.route('**/rpc/list_workouts', (r) => r.fulfill({
    json: [{
      workout_id: 'w1', workout_date: '2026-11-27T17:18:38', distance_m: 420, duration_sec: 111,
      total_strokes: 55, avg_watts: 140, avg_spm: 27, avg_pace_sec: 142, calories: 26, avg_hr: null
    }]
  }));
  await page.route('**/rpc/list_workout_scores', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_daily_pars', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/list_workout_kois', (r) => r.fulfill({ json: [] }));
  await page.route('**/rpc/get_workout', (r) => r.fulfill({
    json: [{
      workout_id: 'w1', workout_date: '2026-11-27T17:18:38', duration_sec: 111, distance_m: 420,
      total_strokes: 55, calories: 26, avg_spm: 27, avg_pace_sec: 142, avg_watts: 140, avg_hr: null,
      samples: samples()
    }]
  }));
  await page.addInitScript(() => localStorage.setItem('xesync_token', 'test-token'));
  await page.goto('/home.html');
  await page.locator('.rowing-card').first().click();
  await expect(page.locator('.chart-svg')).toHaveCount(4);
}

// What one chart drew: its y-axis labels, the numbers of its curve, and where it starts.
async function chartOf(page, n) {
  return page.evaluate((i) => {
    const svg = document.querySelectorAll('.chart-svg')[i];
    const labels = [...svg.querySelectorAll('text.chart-label')].map((t) => t.textContent);
    const paths = [...svg.querySelectorAll('path')];
    const d = paths[paths.length - 1].getAttribute('d');            // the line, not the fill
    const nums = d.match(/-?\d+(\.\d+)?/g).map(Number);
    const xs = nums.filter((_, k) => k % 2 === 0), ys = nums.filter((_, k) => k % 2 === 1);
    return { labels, startX: xs[0], endX: xs[xs.length - 1], minY: Math.min(...ys), maxY: Math.max(...ys) };
  }, n);
}

// The frame the curves are drawn in (the page's own numbers: H = 160, padT = 14, padB = 22).
const TOP = 14, BOTTOM = 160 - 22;

test('a curve never leaves its frame: no dip below zero, no peak that was never rowed', async ({ page }) => {
  test.setTimeout(40000);
  await openSession(page);
  for (let i = 0; i < 3; i++) {
    const c = await chartOf(page, i);
    expect(c.minY, `chart ${i} stays below its top edge`).toBeGreaterThanOrEqual(TOP - 0.01);
    expect(c.maxY, `chart ${i} stays above its bottom edge`).toBeLessThanOrEqual(BOTTOM + 0.01);
  }
});

test('the watts axis does not go below zero', async ({ page }) => {
  test.setTimeout(40000);
  await openSession(page);
  const watts = await chartOf(page, 1);
  const ticks = watts.labels.filter((l) => /^-?\d+$/.test(l)).map(Number);
  expect(ticks.length).toBeGreaterThan(2);
  for (const v of ticks) expect(v, 'no negative watts on the axis').toBeGreaterThanOrEqual(0);
});

test('two seconds of start-up do not set the scale of the pace chart', async ({ page }) => {
  test.setTimeout(40000);
  await openSession(page);
  const pace = await chartOf(page, 0);
  // The ticks are minutes and seconds, not a count of seconds.
  const secs = pace.labels.filter((l) => /^\d+:\d\d$/.test(l)).map((l) => { const [m, s] = l.split(':'); return +m * 60 + +s; });
  expect(secs.length, 'the pace axis is in mm:ss').toBeGreaterThan(2);
  // The row is at about 2:20 (140 s): the top of the axis is near it, not at the 4:12 of the first
  // strokes (252 s), which used to stretch the whole chart.
  expect(Math.max(...secs), 'the top of the axis').toBeLessThan(190);
});

test('the pace curve does not begin on the recorder\'s default', async ({ page }) => {
  test.setTimeout(40000);
  await openSession(page);
  const pace = await chartOf(page, 0);
  const watts = await chartOf(page, 1);
  // Watts begin at the first sample, on the left edge of the plot; the pace begins where
  // the first measured pace is - to the right of it - on the same time axis.
  expect(watts.startX).toBeCloseTo(36, 0);
  expect(pace.startX, 'the pace starts later than the watts').toBeGreaterThan(watts.startX + 1);
});

test('the four charts run to the same instant', async ({ page }) => {
  test.setTimeout(40000);
  await openSession(page);
  const a = await chartOf(page, 0), b = await chartOf(page, 1), c = await chartOf(page, 2);
  expect(a.endX).toBeCloseTo(b.endX, 1);
  expect(b.endX).toBeCloseTo(c.endX, 1);
  expect(a.labels[a.labels.length - 2]).toBe(b.labels[b.labels.length - 2]);
});
