// =====================================================================
// save-workout.db.spec.js - real login form -> real PostgREST -> real
// Postgres, using the dev/docker-compose.yml stack.
//
// Everything else in tests/e2e/ drives the debug simulator with zero
// backend. This file is the other half: it proves the login screen, the
// full debug rowing session, and save_workout() are wired together
// correctly end to end - not three things independently mocked.
//
// Requires: podman compose -f dev/docker-compose.yml up -d
// PostgREST is required by default: if it is unreachable the tests fail with
// a clear message, never a silent green. Set XESYNC_DB_OPTIONAL=1 to skip
// the DB tests when the stack is deliberately not running.
// =====================================================================

const { test, expect } = require('@playwright/test');

const TEST_USER = { username: 'e2e_test_user', password: 'E2eTestPass123!' };
const DB_OPTIONAL = process.env.XESYNC_DB_OPTIONAL === '1';

test.describe('save_workout against real PostgREST', () => {
  let postgrestUrl;
  let dbUp = false;

  test.beforeAll(async ({ request }) => {
    // Same URL playwright.config.js baked into this project's config.js
    // (DEV_POSTGREST_URL, defaulting to the same localhost:3001) - kept as
    // one source of truth via the env var rather than re-deriving it from
    // the built page.
    postgrestUrl = process.env.DEV_POSTGREST_URL || 'http://localhost:3001';
    const health = await request.post(`${postgrestUrl}/rpc/login`, {
      data: { username: 'nonexistent_probe_user', password: 'x' },
      failOnStatusCode: false
    }).catch(() => null);
    dbUp = !!health && health.ok();
    if (!dbUp && DB_OPTIONAL) {
      console.warn(`[db-integration] Local PostgREST not reachable at ${postgrestUrl} - skipped (XESYNC_DB_OPTIONAL=1)`);
    }
  });

  test.beforeEach(() => {
    if (!dbUp && DB_OPTIONAL) {
      test.skip(true, `Local PostgREST not reachable at ${postgrestUrl} - start dev/docker-compose.yml (skipped by XESYNC_DB_OPTIONAL=1)`);
    }
    if (!dbUp) {
      throw new Error(`Local PostgREST not reachable at ${postgrestUrl} - start dev/docker-compose.yml (or set XESYNC_DB_OPTIONAL=1 to skip the DB tests)`);
    }
  });

  test('logging in through the real form reaches the home screen with a real token', async ({ page }) => {
    await page.goto('/app.html');
    await page.locator('#boot-splash').waitFor({ state: 'hidden' });

    await page.locator('#username').fill(TEST_USER.username);
    await page.locator('#password').fill(TEST_USER.password);
    await page.locator('#screen-login .btn.primary').click();

    await page.locator('#screen-home.active').waitFor({ state: 'visible', timeout: 10000 });
    await expect(page.locator('#login-status')).toHaveText('');
  });

  test('wrong password is rejected with the real server error, not stuck spinning', async ({ page }) => {
    await page.goto('/app.html');
    await page.locator('#boot-splash').waitFor({ state: 'hidden' });

    await page.locator('#username').fill(TEST_USER.username);
    await page.locator('#password').fill('definitely-wrong');
    await page.locator('#screen-login .btn.primary').click();

    await expect(page.locator('#login-status')).not.toHaveText('', { timeout: 10000 });
    await expect(page.locator('#screen-login')).toHaveClass(/active/);
  });

  test('a full debug rowing session saves through the real API and is retrievable', async ({ page, request }) => {
    test.setTimeout(60000);

    // Login for real first, then switch into the debug BLE/rowing sim -
    // ui.token from the real login is what makes onWorkoutSave() below
    // take the online branch (Api.saveWorkout) instead of the offline one.
    await page.goto('/app.html?debug=true');
    await page.locator('#boot-splash').waitFor({ state: 'hidden' });
    await page.locator('#username').fill(TEST_USER.username);
    await page.locator('#password').fill(TEST_USER.password);
    await page.locator('#screen-login .btn.primary').click();
    await page.locator('#screen-home.active').waitFor({ state: 'visible', timeout: 10000 });

    const tokenBefore = await page.evaluate(() => window.ui && window.ui.token);
    expect(tokenBefore).toBeTruthy();

    await page.locator('#tbar-scan-btn').click();
    await page.locator('.device-item').first().click();
    // A session does not start until a mode has been chosen, as a rower chooses it.
    // CARP QUEST: the one whose session carries a score and a koi count - the part of
    // the saved workout this test reads back below.
    await page.locator('#screen-ready.active').waitFor({ state: 'visible' });
    await page.locator('#game-panel-rows .gi-row').nth(2).click();
    await page.locator('#screen-rowing.active').waitFor({ state: 'visible' });
    await expect(page.locator('#spm')).not.toHaveText('0', { timeout: 4000 });

    await page.locator('#pauseDialog.visible').waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('#pauseDialog .ftms-btn.primary').click(); // SAVE

    await page.locator('#post-workout.visible').waitFor({ state: 'visible', timeout: 10000 });
    await expect(page.locator('#pw-title')).toHaveText('WORKOUT SAVED');
    await expect(page.locator('#pw-subtitle')).toHaveText('synced to your account');
    // Logged-in save -> the WORKOUTS shortcut has somewhere to go.
    await expect(page.locator('#pw-workouts-btn')).toBeVisible();

    // Confirm it is not just a UI claim: list_workouts() against the same
    // token must show a real, newly created row with plausible values.
    const token = await page.evaluate(() => window.ui && window.ui.token);
    const listRes = await request.post(`${postgrestUrl}/rpc/list_workouts`, { data: { token } });
    const workouts = await listRes.json();
    expect(workouts.length).toBeGreaterThan(0);

    const latest = workouts[0];
    expect(latest.distance_m).toBeGreaterThan(0);
    expect(latest.total_strokes).toBeGreaterThan(0);
    expect(latest.workout_id).toMatch(/^workout_\d{14}_[0-9a-f]{12}$/);

    // The game layer's score went through the same save, and is readable
    // back from the server.
    const scoreRes = await request.post(`${postgrestUrl}/rpc/list_workout_scores`, { data: { token } });
    const scores = await scoreRes.json();
    const mine = scores.find(s => s.workout_id === latest.workout_id);
    expect(mine, 'the saved workout has a run score').toBeTruthy();
    expect(mine.run_score).toBeGreaterThan(0);

    // The course of the day went through the same save. A short debug
    // session does not meet the day's par, so there is nothing to show -
    // but the column is there, and the endpoint answers, which is what
    // the history needs to render.
    const parRes = await request.post(`${postgrestUrl}/rpc/list_workout_daily_pars`, { data: { token } });
    expect(parRes.ok(), 'the daily par endpoint answers').toBeTruthy();
    const pars = await parRes.json();
    expect(Array.isArray(pars)).toBeTruthy();
    for (const p of pars) {
      expect(typeof p.workout_id).toBe('string');
      expect(typeof p.daily_par_reached).toBe('boolean');
    }

    // The koi, the same way. A short debug session never pushes, so no
    // koi is landed - but the column is there, and the endpoint answers,
    // which is what the history needs to render the mark.
    const koiRes = await request.post(`${postgrestUrl}/rpc/list_workout_kois`, { data: { token } });
    expect(koiRes.ok(), 'the koi endpoint answers').toBeTruthy();
    const kois = await koiRes.json();
    expect(Array.isArray(kois)).toBeTruthy();
    for (const k of kois) {
      expect(typeof k.workout_id).toBe('string');
      expect(typeof k.koi_landed).toBe('boolean');
      expect(typeof k.koi_count).toBe('number');
    }
  });

  test('the number of koi landed is saved with the workout, and read back', async ({ request }) => {
    // The koi come one after the other, each faster than the last: the server
    // keeps how many, not only whether there was one. No browser here - the
    // payload is what the app sends (runScore.fish comes from run_score.js's
    // summarize()), straight to the real save_workout().
    const loginRes = await request.post(`${postgrestUrl}/rpc/login`, { data: TEST_USER });
    const rows = await loginRes.json();
    const token = (Array.isArray(rows) ? rows[0] : rows).token;
    expect(token, 'logged in').toBeTruthy();

    const stamp = Date.now().toString(16);
    const payload = (runScore) => ({
      version: 1,
      summary: { duration: 60, distance: 240, strokes: 30 },
      samples: [[0, 0, 0, 24, 150, null, 150], [30, 120, 15, 24, 150, null, 150], [60, 240, 30, 24, 150, null, 150]],
      runScore
    });
    const save = async (id, runScore) => {
      const res = await request.post(`${postgrestUrl}/rpc/save_workout`, {
        data: { token, workout: id, data: payload(runScore) }
      });
      const out = await res.json();
      expect((Array.isArray(out) ? out[0] : out).status, `saved ${id}`).toBe('success');
    };
    const three = `workout_20261127000001_${stamp}a`.slice(0, 40);
    const oldOne = `workout_20261127000002_${stamp}b`.slice(0, 40);
    const none = `workout_20261127000003_${stamp}c`.slice(0, 40);
    await save(three, { score: 900, fish: { name: 'koi', count: 3, bonus: 6000 } });
    // A summary from before the count: the koi, and no number. That was one koi.
    await save(oldOne, { score: 700, fish: { name: 'koi', bonus: 2000 } });
    // A session where none was landed: no fish in the summary at all.
    await save(none, { score: 500 });

    const koiRes = await request.post(`${postgrestUrl}/rpc/list_workout_kois`, { data: { token } });
    const kois = await koiRes.json();
    const byId = Object.fromEntries(kois.map(k => [k.workout_id, k]));
    expect(byId[three], 'the session with three koi is listed').toBeTruthy();
    expect(byId[three].koi_count).toBe(3);
    expect(byId[three].koi_landed).toBe(true);
    expect(byId[oldOne].koi_count, 'a koi with no count is one koi').toBe(1);
    expect(byId[none], 'a session with none is not listed').toBeUndefined();
  });
});
