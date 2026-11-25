// =====================================================================
// koi.spec.js - the koi, in the scene's own fragment shader.
//
// She used to live on a plain 2D canvas stacked over the WebGL one,
// which put her in front of everything - the boat's oar included. That
// is not what the scene looks like: a fish under a boat is behind the
// boat's oar. She is drawn by the fragment shader now, before the boat
// and its oar, so the depth is true by construction.
//
// This file checks that she is drawn at all, that she surfaces from the
// depths, that she warms towards gold as she is landed - and that the
// boat is in front of her.
//
// Like shader.spec.js, it compiles the real GLSL out of
// rowing_display.html and reads the pixels back.
//
//   npx playwright test --project=client tests/e2e/koi.spec.js
// =====================================================================

'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const W = 520, H = 330;

// The shaders live in rowing_display.html, in <script id="vs"> and
// <script id="fs"> blocks - the same source initRowing() compiles.
function readShaders() {
  const html = fs.readFileSync(path.join(ROOT, 'rowing_display.html'), 'utf8');
  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/);
  const fs_ = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/);
  if (!vs || !fs_) throw new Error('could not find the vs/fs shader blocks');
  return { vs: vs[1], fs: fs_[1] };
}

// Where the boat is, in the scene's own units: the hull sits a little
// above the middle of the water, and the koi swims under it.
const BOAT_Y = 0.308;

// Draws the scene several times, each with its own koi uniforms, and
// hands back what changed between the frames - the same method
// shader.spec.js uses for the ghost.
async function drawFrames(page, frames, size) {
  const shaders = readShaders();
  const w = (size && size.w) || W;
  const h = (size && size.h) || H;
  await page.goto('about:blank');
  return page.evaluate(({ vs, fs, frames, W, H, BOAT_Y }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) return { error: 'no webgl context' };

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh));
      }
      return sh;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      return { error: 'link: ' + gl.getProgramInfoLog(prog) };
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const u = (n) => gl.getUniformLocation(prog, n);

    const pixels = new Uint8Array(W * H * 4);

    function draw(koi) {
      gl.viewport(0, 0, W, H);
      gl.uniform1f(u('u_time'), 96.0);
      gl.uniform1f(u('u_day'), 3.0);
      gl.uniform1f(u('u_speed'), 0.62);
      gl.uniform1f(u('u_flow'), 140.0);
      gl.uniform1f(u('u_phase'), 0.18);
      gl.uniform1f(u('u_spm'), 25.0);
      gl.uniform1f(u('u_scale'), 0.6);
      gl.uniform1f(u('u_aspect'), W / H);
      gl.uniform1f(u('u_chain'), 0.0);
      gl.uniform1f(u('u_sharp'), 0.0);
      gl.uniform1f(u('u_ghostX'), 0.0);
      gl.uniform1f(u('u_ghostPhase'), 0.08);
      gl.uniform1f(u('u_ghostOn'), 0.0);
      // The hull's colours can be handed in: the depth test below paints
      // the hull in a colour nothing else in the scene wears, so it can
      // be picked out of the frame without guessing.
      const hullA = koi.hullA || [0.75, 0.92, 0.70];
      const hullB = koi.hullB || [0.30, 0.50, 0.30];
      gl.uniform3f(u('u_hullA'), hullA[0], hullA[1], hullA[2]);
      gl.uniform3f(u('u_hullB'), hullB[0], hullB[1], hullB[2]);
      gl.uniform3f(u('u_shirt'), 0.85, 0.20, 0.15);
      gl.uniform3f(u('u_shorts'), 0.15, 0.15, 0.18);
      gl.uniform3f(u('u_cap'), 0.10, 0.25, 0.55);
      gl.uniform3f(u('u_tint'), 1, 1, 1);
      gl.uniform1f(u('u_livery'), 0);
      gl.uniform3f(u('u_ridgeFar'), 0.78, 0.55, 0.65);
      gl.uniform3f(u('u_ridgeNear'), 0.22, 0.18, 0.30);
      gl.uniform3f(u('u_tree'), 0.19, 0.16, 0.28);
      gl.uniform1f(u('u_treeDensity'), 0.30);

      // The koi. Off by default: a frame with her in it has to differ
      // from a frame without her, or nothing below means anything.
      gl.uniform1f(u('u_koiOn'), koi.on ? 1 : 0);
      gl.uniform1f(u('u_koiX'), koi.x !== undefined ? koi.x : 0.5);
      gl.uniform1f(u('u_koiY'), koi.y !== undefined ? koi.y : BOAT_Y);
      gl.uniform1f(u('u_koiScale'), koi.scale !== undefined ? koi.scale : 0.75);
      gl.uniform1f(u('u_koiHold'), koi.hold !== undefined ? koi.hold : 1.0);
      gl.uniform1f(u('u_koiFade'), 1.0);
      gl.uniform1f(u('u_koiYaw'), 0.0);
      gl.uniform1f(u('u_koiSwim'), 1.4);
      gl.uniform1f(u('u_koiBurst'), koi.burst !== undefined ? koi.burst : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels.slice();
    }

    const out = {};
    for (const f of frames) out[f.name] = draw(f.koi || {});
    return out;
  }, { vs: shaders.vs, fs: shaders.fs, frames, W: w, H: h, BOAT_Y });
}

// How many pixels differ between two frames, and what they average to.
// The red measure is the strongest red in the frame - the kohaku
// markings - because the white of her body would drown them out.
function diff(a, b, w, box, redFloor) {
  const width = w || W;
  let n = 0, r = 0, g = 0, bl = 0, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  let redMax = 0;
  let greenRatio = 9;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) > 6 || Math.abs(a[i + 1] - b[i + 1]) > 6 ||
        Math.abs(a[i + 2] - b[i + 2]) > 6) {
      const p = i / 4;
      const x = p % width, y = Math.floor(p / width);
      if (box && (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1)) continue;
      n++;
      r += b[i]; g += b[i + 1]; bl += b[i + 2];
      const red = b[i] - b[i + 1];
      if (red > redMax) redMax = red;
      // How much green this pixel carries next to its red. The cold
      // markings are red (0.90/0.24), the warm ones gold
      // (1.00/0.70): the ratio says which.
      if (b[i] > 40) {
        const ratio = b[i + 1] / b[i];
        if (ratio < greenRatio) greenRatio = ratio;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  // A second pass: how many of those pixels are really red. The floor
  // is the same for both frames, so the counts can be compared: a warm
  // marking is not less red than a cold one, it is gold.
  let redCount = 0;
  const floor = redFloor !== undefined ? redFloor : redMax * 0.8;
  if (floor > 0) {
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) > 6 || Math.abs(a[i + 1] - b[i + 1]) > 6 ||
          Math.abs(a[i + 2] - b[i + 2]) > 6) {
        const p = i / 4;
        const x = p % width, y = Math.floor(p / width);
        if (box && (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1)) continue;
        if (b[i] - b[i + 1] > floor) redCount++;
      }
    }
  }
  return {
    count: n,
    avg: n > 0 ? [r / n, g / n, bl / n] : [0, 0, 0],
    // How red the reddest pixel of the koi is, and how many pixels are
    // that red.
    redMax: redMax,
    redCount: redCount,
    // The greeniest of her reds: how much gold is in the markings.
    greenRatio: greenRatio,
    box: n > 0 ? [minX, minY, maxX, maxY] : null
  };
}

test('the koi is drawn by the fragment shader', async ({ page }) => {
  const frames = await drawFrames(page, [
    { name: 'without', koi: { on: false } },
    { name: 'with', koi: { on: true, hold: 1.0 } }
  ]);
  expect(frames.error).toBeUndefined();

  const d = diff(frames.without, frames.with);
  // A small creature in a 520x330 frame: real pixels, not the whole
  // picture.
  expect(d.count).toBeGreaterThan(20);
  expect(d.count).toBeLessThan(W * H * 0.1);
  // And she is in the water, under the boat - not up in the sky. The
  // framebuffer's first row is the bottom of the picture, so the water
  // is the lower half of the rows.
  expect(d.box[1]).toBeLessThan(H / 2);
  expect(d.box[3]).toBeGreaterThan(0);
});

test('the koi surfaces from the depths', async ({ page }) => {
  // She does not appear in mid-water: she comes up from below. The
  // scene sends her depth in her own height, so a deeper koi is drawn
  // lower in the frame.
  const frames = await drawFrames(page, [
    { name: 'without', koi: { on: false } },
    { name: 'deep', koi: { on: true, hold: 1.0, y: BOAT_Y - 0.06 } },
    { name: 'up', koi: { on: true, hold: 1.0, y: BOAT_Y } }
  ]);
  expect(frames.error).toBeUndefined();

  const deep = diff(frames.without, frames.deep);
  const up = diff(frames.without, frames.up);
  expect(deep.count).toBeGreaterThan(20);
  expect(up.count).toBeGreaterThan(20);
  // The framebuffer's first row is the bottom of the picture: the
  // deeper koi is the lower one on screen, so its first row is the
  // smaller one.
  expect(deep.box[1]).toBeLessThan(up.box[1]);
});

test('the koi warms towards gold as the hold fills', async ({ page }) => {
  // Both frames show her whole: the only thing that differs is the
  // hold - and the hold is what warms her.
  const frames = await drawFrames(page, [
    { name: 'without', koi: { on: false } },
    { name: 'cold', koi: { on: true, hold: 0.2 } },
    { name: 'warm', koi: { on: true, hold: 1.0 } }
  ]);
  expect(frames.error).toBeUndefined();

  const cold = diff(frames.without, frames.cold);
  const warm = diff(frames.without, frames.warm);
  expect(cold.count).toBeGreaterThan(20);
  expect(warm.count).toBeGreaterThan(20);
  // And the hold changes what she looks like: the same creature, drawn
  // differently, in the same place.
  const between = diff(frames.cold, frames.warm);
  expect(between.count).toBeGreaterThan(20);
});

test('the koi\'s markings go from red to gold with the hold', async () => {
  // The colours themselves, in the shader: the kohaku markings warm
  // from a cold red to a gold as the chain is held and she is landed.
  // The pixel test above proves the hold changes her; this one says
  // what it changes her into.
  const html = fs.readFileSync(path.join(ROOT, 'rowing_display.html'), 'utf8');
  const fs_ = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1];
  const koi = fs_.slice(fs_.indexOf('// ============ THE KOI ============'),
                        fs_.indexOf('// ============ THE GHOST ============'));
  expect(koi).toContain('vec3(0.90, 0.24, 0.13)');
  expect(koi).toContain('vec3(1.00, 0.70, 0.26)');
  // And the hold is what chooses between them.
  expect(koi).toMatch(/koiRed\s*=\s*mix\([^;]*clamp\(hold \* 0\.8/);
});

test('the boat and its oar are in front of the koi', async ({ page }) => {
  // The koi, big enough to cover the boat, and the boat's own oars -
  // the only grey things in the frame (the rower's skin is tan, the
  // shirt is red, the water is pink). The oars have to come out of the
  // frame untouched: if the koi were drawn over them, she would paint
  // over them. This is the whole point of moving her into the shader.
  const BIG = { w: 1040, h: 660 };
  const frames = await drawFrames(page, [
    { name: 'without', koi: { on: false } },
    { name: 'with', koi: { on: true, hold: 1.0, scale: 3.0, y: 0.308 } }
  ], BIG);
  expect(frames.error).toBeUndefined();

  const without = frames.without;
  const withKoi = frames.with;
  let oars = 0, painted = 0;
  for (let i = 0; i < without.length; i += 4) {
    const r = without[i], g = without[i + 1], b = without[i + 2];
    // The oar shafts: pure grey, mid-tone. Not the white of the shirt,
    // not the tan of the skin, not the green of the hull, and not the
    // reflections, which are tinted by the water they are in.
    if (Math.abs(r - g) > 3 || Math.abs(g - b) > 3) continue;
    if (r < 120 || r > 180) continue;
    oars++;
    if (Math.abs(withKoi[i] - r) > 6 || Math.abs(withKoi[i + 1] - g) > 6 ||
        Math.abs(withKoi[i + 2] - b) > 6) {
      painted++;
    }
  }
  expect(oars).toBeGreaterThan(20);
  expect(painted).toBe(0);
});

test('the koi is drawn before the boat and its oar in the shader', async () => {
  // The depth, in the source: the koi's block comes before the boat's
  // hull and the player's oar, so both are painted over her.
  const html = fs.readFileSync(path.join(ROOT, 'rowing_display.html'), 'utf8');
  const fs_ = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1];
  const koi = fs_.indexOf('// ============ THE KOI ============');
  const hull = fs_.indexOf('float hullShape =');
  const oar = fs_.indexOf('float oarWaterline =');
  expect(koi).toBeGreaterThan(-1);
  expect(hull).toBeGreaterThan(koi);
  expect(oar).toBeGreaterThan(koi);
});
