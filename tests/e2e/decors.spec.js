// =====================================================================
// decors.spec.js - the scenery, chosen on the start menu.
//
// The scene is drawn by the shader-free 'phases' renderer here: what the
// sceneries look like is not checked, only that the choice reaches the
// scene. The last test compiles each scenery's shader.
// =====================================================================

'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { boot, connectToReady, startSimulatedSession } = require('./helpers');

const state = (page) => page.evaluate(() => ({
  chosen: decorKey,
  scene: RowingAnimation._internals.decor(),
  selected: [...new Set([...document.querySelectorAll('.ds-tile.selected')].map((e) => e.dataset.decor))]
}));

// The picture in the middle of the strip.
const middle = (page) => page.evaluate(() => {
  const r = document.getElementById('decor-strip').getBoundingClientRect();
  return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('.ds-tile').dataset.decor;
});

test.describe('the scenery', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(40000);
    await page.setViewportSize({ width: 844, height: 390 });
    await boot(page);
    await connectToReady(page);
  });

  test('one is always chosen, in the middle, and its pictures are there', async ({ page }) => {
    expect(await state(page)).toEqual({ chosen: 'seasons', scene: 'seasons', selected: ['seasons'] });
    expect(await middle(page)).toBe('seasons');
    await expect.poll(() => page.evaluate(() =>
      [...document.querySelectorAll('.ds-tile img')].every((i) => i.complete && i.naturalWidth > 0))).toBe(true);
  });

  test('sliding the strip chooses, both ways, without an end', async ({ page }) => {
    const slide = (tiles) => page.evaluate((n) => {
      const s = document.getElementById('decor-strip');
      const t = s.querySelectorAll('.ds-tile');
      s.scrollBy({ left: n * (t[1].offsetLeft - t[0].offsetLeft) });
    }, tiles);
    await slide(1);
    await expect.poll(async () => (await state(page)).chosen).toBe('fjord');
    await slide(-2);
    await expect.poll(async () => (await state(page)).chosen).toBe('savanna');
    // Round the list several times: the strip never reaches an end.
    for (let i = 0; i < 4; i++) { await slide(-5); await page.waitForTimeout(400); }
    const s = await state(page);
    expect(s.scene).toBe(s.chosen);
    expect(await middle(page)).toBe(s.chosen);
  });

  test('a tap chooses, the session starts with it, and it is kept', async ({ page }) => {
    // The neighbour on the right, as a finger would hit it.
    const box = await page.locator('#decor-strip').boundingBox();
    await page.mouse.click(box.x + box.width / 2 + 210, box.y + box.height / 2);
    await expect.poll(async () => (await state(page)).scene).toBe('fjord');
    await page.waitForTimeout(700);
    expect(await middle(page)).toBe('fjord');
    await startSimulatedSession(page);
    expect((await state(page)).scene).toBe('fjord');

    await page.reload();
    await page.locator('#boot-splash').waitFor({ state: 'hidden' });
    await page.evaluate(() => { window.Debug.startSim = function () {}; enterRowing(); });
    expect((await state(page)).scene).toBe('fjord');
  });
});

test('every scenery compiles and links', async ({ page }) => {
  test.setTimeout(90000);
  const APP = path.join(__dirname, '..', '..', 'app');
  const html = fs.readFileSync(path.join(APP, 'rowing_display.html'), 'utf8');
  const src = (id) => html.match(new RegExp('<script id="' + id + '"[^>]*>([\\s\\S]*?)</script>'))[1];
  await page.goto('about:blank');
  await page.addScriptTag({ path: path.join(APP, 'decors_glsl.js') });
  await page.addScriptTag({ path: path.join(APP, 'decors.js') });
  const errors = await page.evaluate(({ vs, fs }) => {
    const gl = document.createElement('canvas').getContext('webgl');
    const out = [];
    for (const d of Decors.LIST) {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, Decors.assemble(fs, d.key)]]) {
        const sh = gl.createShader(t);
        gl.shaderSource(sh, s);
        gl.compileShader(sh);
        gl.attachShader(p, sh);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) out.push(d.key + ': ' + gl.getProgramInfoLog(p));
      else if (d.seasons && !gl.getUniformLocation(p, 'u_saison')) out.push('u_saison is not used');
      gl.deleteProgram(p);
    }
    return out;
  }, { vs: src('vs'), fs: src('fs') });
  expect(errors).toEqual([]);
});
