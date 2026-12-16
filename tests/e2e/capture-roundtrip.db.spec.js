// =====================================================================
// capture-roundtrip.db.spec.js - a session recorded by the app from its launch,
// put back together from the server, and replayed: the same decisions, the
// same screens.
//
// A capture is only worth uploading if the replay of it arrives where the live
// session did. So this runs the whole chain, for real:
//
//   a rower who logs in, scans, picks a rower, chooses CARP QUEST and rows
//   -> the app, capture on from its first instruction -> /rpc/log_capture
//   (real PostgREST + Postgres) -> /rpc/get_capture -> dev/fetch_capture's
//   assemble() -> a NEW browser under a fake clock, started at the launch
//   instant, that does each recorded input at its recorded moment
//   (dev/replay_capture.js)
//
// and then compares what the app decided and showed live - the screens, the
// session start, the chain, the koi - with the replay. The phone, the BLE link
// and Android are not in this chain; everything the capture build does with
// what it is given is.
//
// Requires: podman compose -f dev/docker-compose.yml up -d
// PostgREST is required by default (fails with a clear message when absent);
// set XESYNC_DB_OPTIONAL=1 to skip the DB tests instead, like save-workout.db.spec.js.
//
//   npx playwright test --project=db-integration tests/e2e/capture-roundtrip.db.spec.js
// =====================================================================

'use strict';

const { test, expect } = require('@playwright/test');
const { buildFrame } = require('../harness');
const { assemble, rpc, login, koiEvents } = require('../../dev/fetch_capture');
const { replay, compare } = require('../../dev/replay_capture');

const TEST_USER = { username: 'e2e_test_user', password: 'E2eTestPass123!' };
const DB_OPTIONAL = process.env.XESYNC_DB_OPTIONAL === '1';

// 2026-11-27 14:00 UTC: a fixed instant, so the day's course is the same
// wherever this runs.
const T0 = Date.UTC(2026, 10, 27, 14, 0, 0);

// A piece with the shape the koi reads (it swims ahead at the rower's cruising speed):
// forty seconds at a steady pace, which is what the first koi is measured on; an
// easing off, long enough for the koi to pull away and be gone; a steady stretch, for
// the next one to be measured on; a push, held long enough to land it - and more koi
// after it - then the rower stops, and the koi that is there leaves.
// [seconds, strokes per minute]
const SEGMENTS = [[40, 20], [50, 16], [30, 20], [70, 27], [30, 21], [20, 0]];
const FRAME_MS = 500;

function scriptedSession() {
  const frames = [];
  let strokes = 0, dist = 0, cals = 0, t = 0, n = 0;
  for (const [secs, spm] of SEGMENTS) {
    for (let i = 0; i < secs * 1000 / FRAME_MS; i++, n++) {
      t += FRAME_MS / 1000;
      // A rate that wobbles a little, the way a real one does, and the same
      // wobble every run.
      const rate = spm ? spm + ((n * 7) % 5 - 2) * 0.25 : 0;
      const speed = rate ? 2.4 + (rate - 20) * 0.07 : 0;
      strokes += rate * (FRAME_MS / 1000) / 60;
      dist += speed * (FRAME_MS / 1000);
      cals += rate ? 0.12 : 0;
      frames.push(buildFrame({
        spm: rate, strokes: Math.floor(strokes), distance: Math.floor(dist),
        pace: speed ? Math.round(500 / speed) : 0,
        watts: rate ? Math.round(90 + (rate - 18) * 11) : 0,
        cals: Math.floor(cals), elapsed: Math.floor(t)
      }));
    }
  }
  return frames;
}

test.describe('a recorded session, replayed', () => {
  let api;
  let dbUp = false;

  test.beforeAll(async ({ request }) => {
    api = process.env.DEV_POSTGREST_URL || 'http://localhost:3001';
    const probe = await request.post(`${api}/rpc/login`, {
      data: { username: 'nonexistent_probe_user', password: 'x' },
      failOnStatusCode: false
    }).catch(() => null);
    dbUp = !!probe && probe.ok();
    if (!dbUp && DB_OPTIONAL) {
      console.warn(`[db-integration] Local PostgREST not reachable at ${api} - skipped (XESYNC_DB_OPTIONAL=1)`);
    }
  });

  test.beforeEach(() => {
    if (!dbUp && DB_OPTIONAL) {
      test.skip(true, `Local PostgREST not reachable at ${api} - start dev/docker-compose.yml (skipped by XESYNC_DB_OPTIONAL=1)`);
    }
    if (!dbUp) {
      throw new Error(`Local PostgREST not reachable at ${api} - start dev/docker-compose.yml (or set XESYNC_DB_OPTIONAL=1 to skip the DB tests)`);
    }
  });

  test('the replay of what the server kept does what the rower did and shows what the rower saw', async ({ browser, baseURL }) => {
    test.setTimeout(900000);

    // -- 1. live: a rower, the app with capture on from its first instruction --
    const liveCtx = await browser.newContext();
    const live = await liveCtx.newPage();
    const errors = [];
    live.on('pageerror', (e) => errors.push(e.message));
    // The clock is stopped before the app loads, and moved only when the
    // test says so. A clock that flows on its own drifts by a few
    // milliseconds per frame - and the replay, which ticks at the instants
    // the capture records, would not be the session it recorded.
    await live.clock.install({ time: T0 });    // this project's build is a capture build: capture on at the launch
    await live.clock.pauseAt(T0);
    await live.goto('/app.html');
    await live.clock.runFor(2000);             // the boot, and the splash with it
    await live.locator('#boot-splash').waitFor({ state: 'hidden' });

    // Logs in through the form, against the real server.
    await live.locator('#username').fill(TEST_USER.username);
    await live.locator('#password').fill(TEST_USER.password);
    await live.locator('#screen-login .btn.primary').click();
    await live.locator('#screen-home.active').waitFor({ state: 'visible', timeout: 15000 });

    // SCAN FOR ROWER, then the native layer finds a rower, which is picked.
    await live.locator('#tbar-scan-btn').click();
    await live.evaluate(() => window.handleAppResponse(JSON.stringify({ action: 'scanResult', devices: [{ id: 'AA:BB:CC:DD:EE:FF XEBEX-1234' }] })));
    await live.locator('.device-item').first().click();
    await live.clock.runFor(2500);                              // the time it takes to connect
    await live.evaluate(() => window.handleAppResponse(JSON.stringify({ action: 'connectResult', success: true })));
    await live.locator('#screen-ready.active').waitFor({ state: 'visible' });
    await live.locator('#game-panel-rows .gi-row').nth(2).click();   // CARP QUEST

    for (const csv of scriptedSession()) {
      await live.clock.runFor(FRAME_MS);
      // The path real BLE traffic takes: bridge -> controller.onFtmsData.
      await live.evaluate((c) => window.handleAppResponse(JSON.stringify({ action: 'ftmsData', data: c })), csv);
    }
    await live.clock.runFor(20000);                             // the watchdog's pause

    // Everything that was captured must reach the server.
    await live.evaluate(() => Capture.flush());
    await live.waitForFunction(() => {
      const s = Capture.status();
      return s.queued === 0 && s.sent > 0;
    }, null, { timeout: 20000 });
    const status = await live.evaluate(() => Capture.status());
    expect(status.dropped, 'the server refused no chunk').toBe(0);
    expect(errors, 'the live app threw nothing').toEqual([]);
    await liveCtx.close();

    // -- 2. the server: list it, get it, put it back together ------------
    const token = await login(api, TEST_USER.username, TEST_USER.password);
    const list = await rpc(api, 'list_captures', { token });
    expect(list.length).toBeGreaterThan(0);
    const id = list[0].capture_id;                              // newest first
    const cap = assemble(id, await rpc(api, 'get_capture', { token, session_id: id }));

    expect(cap.missing, 'no chunk is missing').toEqual([]);
    expect(cap.parts).toBeGreaterThan(1);                       // it really was chunked
    expect(cap.frames.filter((f) => f[2] === undefined).length, 'every frame was kept')
      .toBe(scriptedSession().length);
    const names = cap.events.map((e) => e[1]);
    expect(names[0], 'the capture opens at the launch').toBe('boot');
    expect(names).toEqual(expect.arrayContaining(['tap', 'native', 'screen', 'api', 'connect', 'mode', 'session_start']));

    // Where the rower was, and when: the whole path, in order.
    const screens = cap.events.filter((e) => e[1] === 'screen').map((e) => e[2].screen);
    const path = screens.filter((s, i) => s !== screens[i - 1]);
    expect(path, 'login -> home -> scan -> connecting -> ready -> rowing').toEqual(expect.arrayContaining(['home', 'scan', 'ready', 'rowing']));
    expect(path.indexOf('home')).toBeLessThan(path.indexOf('scan'));
    expect(path.indexOf('scan')).toBeLessThan(path.indexOf('ready'));
    expect(path.indexOf('ready')).toBeLessThan(path.indexOf('rowing'));
    // The mode the rower chose, and the taps that chose it.
    expect(cap.events.find((e) => e[1] === 'mode')[2]).toBe('run');
    expect(cap.events.filter((e) => e[1] === 'tap').map((e) => e[2].text)).toEqual(expect.arrayContaining(['SCAN FOR ROWER']));
    // How long it took to connect: from the tap on the rower to the connection.
    const tapRower = cap.events.find((e) => e[1] === 'tap' && /#device-list/.test(e[2].path));
    const connected = cap.events.find((e) => e[1] === 'native' && e[2].action === 'connectResult');
    expect(connected[0] - tapRower[0]).toBeGreaterThanOrEqual(2500);

    const liveRuns = cap.events.filter((e) => e[1] === 'run');
    expect(liveRuns.length, 'the game decided something to compare').toBeGreaterThan(3);
    // The point of the capture build: the koi's whole life is in it - she
    // surfaces, she comes and goes, and, the rower having stopped, the last
    // one leaves. Which one she does first is her own business: the margin
    // between her speed and the rower's is drawn at random (run_score.js),
    // so a koi may be landed or let go first. The test pins what is
    // certain, not what the draw decided - the replay below pins the
    // whole life, event for event.
    const liveKoi = koiEvents(cap.events).map((e) => e[1]);
    expect(liveKoi[0], 'the koi surfaces').toBe('fish_appeared');
    expect(liveKoi.filter((k) => k === 'fish_landed').length,
      'the push of the rower lands a koi').toBeGreaterThan(0);
    expect(liveKoi[liveKoi.length - 1],
      'and when the rower stops, the koi that is there leaves').toBe('fish_dived');

    // -- 3. replay: a new browser, the capture, a fake clock -------------
    const replayCtx = await browser.newContext();
    const out = await replay(await replayCtx.newPage(), baseURL, cap);
    await replayCtx.close();

    const verdict = compare(cap.events, out.events);
    console.log(`captured ${cap.frames.length} frames and ${cap.events.length} events in ${cap.parts} chunks; ` +
      `${verdict.captured} decisions live, ${verdict.replayed} in the replay; path: ${path.join(' > ')}; koi: ` + liveKoi.join(' > '));
    expect(out.errors).toEqual([]);
    expect(koiEvents(out.events).map((e) => e[1]), 'the replayed koi lives the same life').toEqual(liveKoi);
    expect(verdict.firstDivergence).toBeNull();
    expect(verdict.identical).toBe(true);
  });
});
