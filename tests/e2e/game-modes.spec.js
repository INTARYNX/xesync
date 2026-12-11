// =====================================================================
// game-modes.spec.js - the three ways to row.
//
// The game layer is optional, and so is the coaching: the rower picks
// one of three ways to row on the screen that waits for the first
// stroke. What is worth pinning in a real browser:
//
//   - the choices are on that screen, and nowhere else;
//   - each one turns on exactly what it says, and nothing else;
//   - the day still turns in every mode: the weather belongs to the
//     scene, not to the game;
//   - the choice is the phone's own, and survives a reload.
//
// The scene is drawn by the shader-free 'phases' renderer here (see
// tests/e2e/build-app.js): the real fragment shader needs a GPU.
// =====================================================================

const { test, expect } = require('@playwright/test');
const { boot, connectToReady, connectWithGame, startSimulatedSession } = require('./helpers');

// The label of the chosen row.
async function selected(page) {
  return page.locator('#game-panel-rows .gi-row.selected .gi-label').textContent();
}

test.describe('the three ways to row', () => {
  test('the choices are on the screen that waits for the first stroke', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    // The card is there, with the two things to do, in order.
    await expect(page.locator('#screen-ready.active')).toBeVisible();
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page.locator('.gi-step')).toHaveCount(2);
    await expect(page.locator('.gi-step').first()).toContainText('PICK A MODE');
    await expect(page.locator('.gi-step').nth(1)).toContainText('START ROWING');

    // Three choices, and one of them is the one.
    await expect(page.locator('#game-panel-rows .gi-row')).toHaveCount(3);
    await expect(page.locator('#game-panel-rows .gi-row.selected')).toHaveCount(1);
    expect(await selected(page)).toBe('GUIDED');

    // And nothing else: the scene and the measures are not on this screen.
    await expect(page.locator('#screen-rowing.active')).toHaveCount(0);
  });

  test('the menu is three big rows, one under the other, on a phone sideways', async ({ page }) => {
    test.setTimeout(40000);
    // A phone sideways, on the rower's console: the app is landscape-locked, and
    // this is the screen that is read from there and tapped with a thumb.
    await page.setViewportSize({ width: 844, height: 390 });
    await boot(page);
    await connectToReady(page);

    const tiles = page.locator('#game-panel-rows .gi-row');
    await expect(tiles).toHaveCount(3);

    const boxes = [];
    for (let i = 0; i < 3; i++) boxes.push(await tiles.nth(i).boundingBox());

    // Big enough to hit without aiming: as wide as the screen, and tall.
    for (const b of boxes) {
      expect(b.height).toBeGreaterThan(70);
      expect(b.width).toBeGreaterThan(700);
    }

    // One under the other, in the order they are offered - not side by side.
    expect(Math.abs(boxes[0].x - boxes[1].x)).toBeLessThan(2);
    expect(Math.abs(boxes[1].x - boxes[2].x)).toBeLessThan(2);
    expect(boxes[0].y).toBeLessThan(boxes[1].y);
    expect(boxes[1].y).toBeLessThan(boxes[2].y);

    // And the whole menu fits on the screen: there is nothing to scroll.
    const overflow = await page.evaluate(() => {
      const el = document.getElementById('screen-ready');
      return el.scrollHeight - el.clientHeight;
    });
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('zen is the measures and nothing else', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    await page.locator('#game-panel-rows .gi-row').first().click();   // ZEN
    await page.waitForTimeout(250);
    expect(await selected(page)).toBe('ZEN');

    // The coaching is off.
    expect(await page.evaluate(() => Coaching.getMode())).toBe('justRow');

    // And so is the game: no chip, no koi, no ghost.
    await startSimulatedSession(page);
    expect(await page.locator('#run-hud').evaluate((e) => getComputedStyle(e).display)).toBe('none');
    expect(await page.evaluate(() => window.runState.fishEnabled)).toBe(false);
    // The day asks for nothing: there is no par any more.
    expect(await page.evaluate(() => window.runState.dailyPar)).toBe(undefined);
  });

  test('carp quest is the game, and says nothing', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    await page.locator('#game-panel-rows .gi-row').nth(2).click();   // CARP QUEST
    await page.waitForTimeout(250);
    expect(await selected(page)).toBe('CARP QUEST');

    // The coaching is off...
    expect(await page.evaluate(() => Coaching.getMode())).toBe('justRow');

    // ...but the game is on: the chip is there, the koi can come. The
    // day asks for nothing, though: there is no par any more.
    await startSimulatedSession(page);
    expect(await page.locator('#run-hud').evaluate((e) => getComputedStyle(e).display)).not.toBe('none');
    expect(await page.evaluate(() => window.runState.fishEnabled)).toBe(true);
    expect(await page.evaluate(() => window.runState.dailyPar)).toBe(undefined);
  });

  test('guided is the coaching, and the game is off', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    // GUIDED is the second row, and it is the one the menu offers first.
    expect(await selected(page)).toBe('GUIDED');

    // It is chosen like any other: a session does not start until a mode has been.
    await page.locator('#game-panel-rows .gi-row').nth(1).click();
    await startSimulatedSession(page);
    // The coaching talks...
    expect(await page.evaluate(() => Coaching.getMode())).toBe('coaching');
    // ...and the game is off: no chip, no koi.
    expect(await page.locator('#run-hud').evaluate((e) => getComputedStyle(e).display)).toBe('none');
    expect(await page.evaluate(() => window.runState.fishEnabled)).toBe(false);
    // The day asks for nothing: there is no par any more.
    expect(await page.evaluate(() => window.runState.dailyPar)).toBe(undefined);
  });

  test('the day still turns in every mode', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    // The day's index, the same one the scene is given.
    const day = await page.evaluate(() => DailyCourse.forDate(new Date()).dayIndex);

    await page.locator('#game-panel-rows .gi-row').first().click();   // ZEN
    await page.waitForTimeout(200);
    await startSimulatedSession(page);

    // The weather belongs to the scene, not to the game: the sky still
    // follows the day, even with the game off.
    expect(await page.evaluate(() => RowingAnimation._internals.dayBase())).toBe(day);
  });

  test('the choice is still there after a reload', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    await page.locator('#game-panel-rows .gi-row').nth(2).click();   // CARP QUEST
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.gameMode)).toBe('run');

    await page.reload();
    await page.locator('#boot-splash').waitFor({ state: 'hidden' });
    // The device was remembered, so the scan connects again by itself.
    await page.locator('#tbar-scan-btn').click();
    await page.locator('#screen-ready.active').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);

    expect(await selected(page)).toBe('CARP QUEST');
  });

  test('the menu says what each mode is for', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    // Every mode says what it does, on its own line - not only the chosen one: a
    // rower chooses by reading all three. (ZEN, GUIDED, CARP QUEST.)
    const hint = (n) => page.locator('#game-panel-rows .gi-row').nth(n).locator('.gi-hint');
    await expect(hint(0)).toContainText('no score');
    await expect(hint(1)).toContainText('coach');
    await expect(hint(2)).toContainText('koi');
    // CARP QUEST also says what to do about it: speeding up is how it is closed in on.
    await expect(hint(2)).toContainText(/speed up/i);
  });

  test('rowing before choosing a mode does not start the session, and the screen says STOP ROWING', async ({ page }) => {
    test.setTimeout(45000);
    await boot(page);
    await connectToReady(page);               // the menu; the simulator is silenced

    // The rower strokes without having chosen anything.
    await page.evaluate(() => { window.DebugSim.reset(); window.DebugSim.start(); });
    const banner = page.locator('#game-too-early');
    await expect(banner).toBeVisible({ timeout: 10000 });
    await expect(banner).toContainText('STOP ROWING');
    await expect(banner).toContainText('Pick a mode first');
    // No session: still the menu, no rowing screen.
    expect(await page.evaluate(() => window.ui.screen)).toBe('ready');
    await expect(page.locator('#screen-rowing.active')).toHaveCount(0);

    // A mode chosen, the next stroke starts the session - in the mode they chose.
    await page.locator('#game-panel-rows .gi-row').nth(2).click();     // CARP QUEST
    await page.locator('#screen-rowing.active').waitFor({ state: 'visible', timeout: 15000 });
    await expect(banner).toBeHidden();
    expect(await page.evaluate(() => window.gameMode)).toBe('run');
  });

  test('the message goes away when the rower has stopped', async ({ page }) => {
    test.setTimeout(45000);
    await boot(page);
    await connectToReady(page);
    await page.evaluate(() => { window.DebugSim.reset(); window.DebugSim.start(); });
    const banner = page.locator('#game-too-early');
    await expect(banner).toBeVisible({ timeout: 10000 });
    // The simulated rower stops after ten seconds: three seconds later the message goes.
    await expect(banner).toBeHidden({ timeout: 25000 });
    expect(await page.evaluate(() => window.ui.screen)).toBe('ready');
  });

  test('a mode chosen first lets the session start without any message', async ({ page }) => {
    test.setTimeout(45000);
    await boot(page);
    await connectToReady(page);
    await page.locator('#game-panel-rows .gi-row').nth(1).click();
    await page.evaluate(() => { window.DebugSim.reset(); window.DebugSim.start(); });
    await page.locator('#screen-rowing.active').waitFor({ state: 'visible', timeout: 15000 });
    await expect(page.locator('#game-too-early')).toBeHidden();
  });

  test('the menu can be read from the rower: the names and what they do are big, and everything fits', async ({ page }) => {
    test.setTimeout(45000);
    // The phone is on the console, not in the hand. This is a landscape phone's
    // screen (904 CSS px across about 15 cm: a CSS px is about 0.17 mm), and the
    // numbers below are the least that reads from there. The menu used to have
    // 11 px of explanation under 21 px names.
    await boot(page);
    await connectToReady(page);
    for (const [w, h, label, hint, step] of [[904, 406, 36, 24, 22], [667, 375, 30, 20, 18]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
      const m = await page.evaluate(() => {
        const px = (e) => parseFloat(getComputedStyle(e).fontSize);
        const rows = [...document.querySelectorAll('#game-panel-rows .gi-row')].map((r) => {
          const b = r.getBoundingClientRect();
          const hb = r.querySelector('.gi-hint').getBoundingClientRect();
          const lb = r.querySelector('.gi-label').getBoundingClientRect();
          return { label: px(r.querySelector('.gi-label')), hint: px(r.querySelector('.gi-hint')),
                   bottom: b.bottom, hintFits: hb.top >= b.top - 1 && hb.bottom <= b.bottom + 1, labelFits: lb.right <= r.querySelector('.gi-hint').getBoundingClientRect().left + 1 };
        });
        const steps = [...document.querySelectorAll('.gi-step')].map(px);
        const stepsRight = Math.max(...[...document.querySelectorAll('.gi-head > *')].map((e) => e.getBoundingClientRect().right));
        return { rows, steps, innerH: innerHeight, innerW: innerWidth, stepsRight, scroll: document.getElementById('screen-ready').scrollHeight - document.getElementById('screen-ready').clientHeight };
      });
      const where = `at ${w}x${h}`;
      for (const r of m.rows) {
        expect(r.label, `a name is at least ${label} px ${where}`).toBeGreaterThanOrEqual(label);
        expect(r.hint, `an explanation is at least ${hint} px ${where}`).toBeGreaterThanOrEqual(hint);
        expect(r.hintFits, `the explanation fits its row ${where}`).toBe(true);
        expect(r.labelFits, `the name does not run into the explanation ${where}`).toBe(true);
        expect(r.bottom, `the rows are on the screen ${where}`).toBeLessThanOrEqual(m.innerH);
      }
      for (const s of m.steps) expect(s, `the two steps are at least ${step} px ${where}`).toBeGreaterThanOrEqual(step);
      expect(m.stepsRight, `the two steps fit across ${where}`).toBeLessThanOrEqual(m.innerW);
      expect(m.scroll, `the menu does not need scrolling ${where}`).toBeLessThanOrEqual(1);
    }
  });

  test('the distance to the koi is visible in the HUD, and the ring turns gold when it is caught', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectWithGame(page);            // CARP QUEST, session started

    const wrap = page.locator('#run-koi-wrap');
    const ring = page.locator('#run-koi-ring');

    const C = 2 * Math.PI * 26;
    const offset = async () => Number(await ring.getAttribute('stroke-dashoffset'));

    // No koi on the water: the ring is there all the same - it is the
    // gauge of the game, not an accessory of the fish - and empty.
    await expect(wrap).toBeVisible();
    await expect(wrap).not.toHaveClass(/\bon\b/);
    expect(await offset()).toBeCloseTo(C, 0);

    // A koi, half way in: the ring is half full. What the game says is set
    // directly - this test only pins that the HUD draws it, not what decides
    // it (that is tests/run_score.test.js).
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: true, landed: false, hold: 0.5, lead: 0.5, ring: 0.75 });
    });
    await expect(wrap).toHaveClass(/\bon\b/);
    expect(await offset()).toBeCloseTo(C * 0.25, 0);

    // The koi has pulled away, past the edge of the screen: she is not on
    // it, but she exists, and the ring says how far - it does not go blank. It
    // runs the other way: the arc is drawn from the top counter-clockwise, and
    // paler, and it is as long as how far she has got past where she surfaced.
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: true, landed: false, hold: 0, lead: 1.6, ring: -0.6 });
    });
    await expect(wrap).toBeVisible();
    await expect(wrap).toHaveClass(/\bon\b/);
    await expect(wrap).toHaveClass(/\baway\b/);
    await expect.poll(offset).toBeCloseTo(C * 0.4, 0);
    expect(await ring.getAttribute('transform')).toBe('translate(0 64) scale(1 -1)');
    // Paler: the cool colour of a ring that is losing ground (the stroke eases to it).
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('#run-koi-ring')).stroke))
      .toBe('rgb(143, 180, 232)');

    // Back on the filling side: the ring is the right way round again.
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: true, landed: false, hold: 0.3, lead: 0.7, ring: 0.3 });
    });
    await expect(wrap).not.toHaveClass(/\baway\b/);
    expect(await ring.getAttribute('transform')).toBeNull();

    // Caught: the ring is full and turns gold, for the beat before the
    // next koi.
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: false, landed: true, hold: 1, lead: 0 });
    });
    await expect(wrap).toHaveClass(/caught/);
    await expect(wrap).toBeVisible();
    expect(Number(await ring.getAttribute('stroke-dashoffset'))).toBeCloseTo(0, 0);
  });

  test('the HUD says how many koi are already landed, from the first one on', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectWithGame(page);            // CARP QUEST, session started

    const count = page.locator('#run-koi-count');
    // None yet: nothing is said about koi that are not there.
    await expect(count).toBeHidden();

    // One landed: the fish and a 1, and it stays while the next koi swims.
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: false, landed: true, hold: 1, lead: 0, ring: 1, count: 1 });
    });
    await expect(count).toBeVisible();
    await expect(count).toContainText('1');
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: true, landed: false, hold: 0.2, lead: 0.8, ring: 0.2, count: 1 });
    });
    await expect(count).toBeVisible();
    await expect(count).toContainText('1');

    // Three: the number follows.
    await page.evaluate(() => {
      window.RunScore.fishState = () => ({ present: true, landed: false, hold: 0, lead: 1, ring: 0, count: 3 });
    });
    await expect(count).toContainText('3');
  });

  test('the calm modes have no koi ring in the HUD', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    // ZEN: the measures and nothing else - no chip, no ring, no koi.
    await page.locator('#game-panel-rows .gi-row').first().click();
    await startSimulatedSession(page);

    await expect(page.locator('#run-hud')).toBeHidden();
    await expect(page.locator('#run-koi-wrap')).toBeHidden();
  });
});
