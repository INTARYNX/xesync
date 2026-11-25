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

    // The card is there, with the instruction not to row yet.
    await expect(page.locator('#screen-ready.active')).toBeVisible();
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page.locator('.gi-sub')).toHaveText('don\'t row yet - the session starts cold');

    // Three choices, and one of them is the one.
    await expect(page.locator('#game-panel-rows .gi-row')).toHaveCount(3);
    await expect(page.locator('#game-panel-rows .gi-row.selected')).toHaveCount(1);
    expect(await selected(page)).toBe('GUIDED');

    // And nothing else: the scene and the measures are not on this screen.
    await expect(page.locator('#screen-rowing.active')).toHaveCount(0);
  });

  test('the menu is three big buttons, side by side, on a phone sideways', async ({ page }) => {
    test.setTimeout(40000);
    // A phone held sideways: the app is landscape-locked, and this is
    // the screen that is read with a thumb.
    await page.setViewportSize({ width: 844, height: 390 });
    await boot(page);
    await connectToReady(page);

    const tiles = page.locator('#game-panel-rows .gi-row');
    await expect(tiles).toHaveCount(3);

    const boxes = [];
    for (let i = 0; i < 3; i++) boxes.push(await tiles.nth(i).boundingBox());

    // Big enough to hit without aiming.
    for (const b of boxes) {
      expect(b.height).toBeGreaterThan(100);
      expect(b.width).toBeGreaterThan(120);
    }

    // Side by side, on the same line - not stacked.
    expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(2);
    expect(Math.abs(boxes[1].y - boxes[2].y)).toBeLessThan(2);
    expect(boxes[0].x).toBeLessThan(boxes[1].x);
    expect(boxes[1].x).toBeLessThan(boxes[2].x);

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
    expect(await page.evaluate(() => window.runState.dailyPar)).toBe(null);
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

    // ...but the game is on: the chip is there, the koi can come, the
    // day's par is there.
    await startSimulatedSession(page);
    expect(await page.locator('#run-hud').evaluate((e) => getComputedStyle(e).display)).not.toBe('none');
    expect(await page.evaluate(() => window.runState.fishEnabled)).toBe(true);
    expect(await page.evaluate(() => !!window.runState.dailyPar)).toBe(true);
  });

  test('guided is the coaching, and the game is off', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectToReady(page);

    // GUIDED is the second row, and it is the one the app starts in.
    expect(await selected(page)).toBe('GUIDED');

    await startSimulatedSession(page);
    // The coaching talks...
    expect(await page.evaluate(() => Coaching.getMode())).toBe('coaching');
    // ...and the game is off: no chip, no koi, no day's par.
    expect(await page.locator('#run-hud').evaluate((e) => getComputedStyle(e).display)).toBe('none');
    expect(await page.evaluate(() => window.runState.fishEnabled)).toBe(false);
    expect(await page.evaluate(() => window.runState.dailyPar)).toBe(null);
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

    // The line follows the selection: a mode whose goal is never said is
    // a mode nobody plays on purpose.
    const objective = page.locator('#game-objective');

    // The default mode first.
    await expect(objective).toContainText('coach');

    // CARP QUEST says what it is for: the koi, and the chain that keeps
    // it.
    await page.locator('#game-panel-rows .gi-row').nth(2).click();
    await expect(objective).toContainText('koi');
    await expect(objective).toContainText('chain');

    // And ZEN says its own thing.
    await page.locator('#game-panel-rows .gi-row').first().click();
    await expect(objective).toContainText('no score');
  });

  test('the koi hold is visible in the HUD, and turns gold when it is caught', async ({ page }) => {
    test.setTimeout(40000);
    await boot(page);
    await connectWithGame(page);            // CARP QUEST, session started

    const wrap = page.locator('#run-koi-wrap');
    const ring = page.locator('#run-koi-ring');

    // No koi alongside: the ring is not there at all.
    await expect(wrap).toBeHidden();

    // A koi is called: the ring appears and fills with the hold. The
    // state is the game's own - this test only pins that the HUD draws
    // it, not what decides it.
    await page.evaluate(() => {
      window.runState.fish.present = true;
      window.runState.fish.landed = false;
      window.runState.fish.holdSeconds = 7.5;
    });
    await expect(wrap).toBeVisible();

    const C = 2 * Math.PI * 26;
    const offset = Number(await ring.getAttribute('stroke-dashoffset'));
    const hold = await page.evaluate(() => window.runState.fish.holdSeconds);
    expect(offset).toBeCloseTo(C * (1 - hold / 15), 0);
    expect(offset).toBeLessThan(C * 0.75);   // more than a quarter filled

    // Caught: the ring turns gold, and it stays - that is the mark of
    // the catch for the rest of the session.
    await page.evaluate(() => {
      window.runState.fish.present = false;
      window.runState.fish.landed = true;
      window.runState.fish.holdSeconds = 15;
    });
    await expect(wrap).toHaveClass(/caught/);
    await expect(wrap).toBeVisible();
    expect(Number(await ring.getAttribute('stroke-dashoffset'))).toBeCloseTo(0, 0);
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
