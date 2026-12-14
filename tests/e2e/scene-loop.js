'use strict';
// =====================================================================
// scene-loop.js - render the rowing scene in motion, and say nothing.
//
// The scene has been looked at as stills so far: a picture of the boat,
// a picture of the koi, a picture of the peaks. Nobody has ever watched
// it move, which is exactly what a scene is for.
//
// This script loads the real page (rowing_display.html), lets the real
// animation loop run - the same rAF, the same uniforms, the same
// shader - and grabs the composited frame after each draw: the WebGL
// canvas, which carries the boat, the ghost, the koi and the village.
// What comes out is not a mock-up: it is the app, in motion.
//
//   node tests/e2e/scene-loop.js
//
// Writes: docs/images/scene-loop.gif, docs/images/scene-loop.mp4
//
// The software renderer needs about four seconds a frame, so the
// scene's own clock cannot be the wall clock: the gif plays its frames
// at 1/SCENE_STEP_S a second, and each of them must advance the scene
// by exactly SCENE_STEP_S seconds. So the clock here is virtual and
// driven by the frames themselves - one step per drawn frame, whatever
// the machine takes. (A scaled wall clock looks like it works and
// does not: the scene then advances by an amount that depends on the
// machine, and forty frames of the very same picture - a gif with one
// frame in it.)
// =====================================================================

const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { decodePng, writeGif } = require('./gif-encoder.js');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'images');
const FRAMES = path.join(__dirname, '.frames');
const FILE = 'file://' + path.join(ROOT, 'app', 'rowing_display.html').replace(/\\/g, '/');
const VIEWPORT = { width: 520, height: 330 };
const FRAME_COUNT = 40;
// How much of a second of scene time each captured frame advances. The
// gif plays them at 1/this a second, so the motion in it is the
// motion of the scene, at the speed a phone shows it.
const SCENE_STEP_S = 0.13;
const WARMUP_MS = 1500;

// The frame grab: the app draws the WebGL canvas in its own rAF. The
// drawing buffer is gone once the frame is presented, so the grab has
// to happen inside the same animation frame, right after the app's
// draw - hence the requestAnimationFrame hook, which runs the app's
// callback first and the grab second.
//
// The hook also counts the frames: the virtual clock below advances
// once per drawn frame, and the browser hands every callback of the
// same frame the same timestamp, so that timestamp is what tells two
// callbacks of one frame from two different frames.
const GRAB_HOOK = () => {
  const orig = window.requestAnimationFrame.bind(window);
  window.__frameCount = 0;
  window.__lastFrameTime = -1;
  window.requestAnimationFrame = function (cb) {
    return orig(function (t) {
      if (t !== window.__lastFrameTime) {
        window.__lastFrameTime = t;
        window.__frameCount++;
        if (window.__advanceClock) window.__advanceClock();
      }
      cb(t);
      const g = window.__grab;
      if (g) { window.__grab = null; g(); }
    });
  };
};

// The scene's clock, virtual. The software renderer needs about four
// seconds to draw a frame, so the scene's own time cannot be the wall
// clock: the gif plays its frames at 1/STEP_S a second, and each of
// them must advance the scene by exactly STEP_S seconds - otherwise the
// motion in the gif is not the motion of the scene.
//
// A scaled wall clock cannot do that: how long a frame takes depends
// on the machine, so the scene would advance by a different amount on
// each one, and by almost nothing at all - forty frames of the very
// same picture. So the clock here is driven by the frames themselves:
// one step per drawn frame, always, whatever the machine does.
//
// The step is adjustable (window.__setClockStep), and the clock stays
// continuous when it changes, so the scene never jumps.
const VIRTUAL_CLOCK = (step) => {
  const real = performance.now.bind(performance);
  let virtual = real();
  let stepMs = step * 1000;
  performance.now = function () { return virtual; };
  window.__advanceClock = function () { virtual += stepMs; };
  window.__setClockStep = function (s) { stepMs = s * 1000; };
};

async function main() {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: VIEWPORT });
  page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); });
  await page.addInitScript(GRAB_HOOK);
  await page.addInitScript(VIRTUAL_CLOCK, SCENE_STEP_S);
  await page.goto(FILE);
  // rowing_display.html alone (outside app.html's #main-container chain)
  // has no ancestor with a resolvable height, so #wrapper's height:100%
  // collapses to 0 and nothing renders - give it one explicitly.
  await page.addStyleTag({ content: 'html,body{height:100%;margin:0;}' });
  await page.evaluate(() => { initRowing(); });

  // A session: rowing at a steady 26 spm, at a normal speed, so the
  // water moves, the peaks answer the chain, and the ghost has
  // somebody to chase.
  await page.evaluate(() => {
    setConsoleSpeedAndSpm(6.0, 26, 320, 100);
    setChainLevel(0.55);
  });
  await page.addScriptTag({ path: path.join(ROOT, 'app', 'ghost.js') });
  await page.evaluate(() => {
    var samples = [];
    for (var i = 0; i <= 120; i++) {
      var t = i * 2.5;
      samples.push({ time: t, distance: t * 2.6, spm: 24 });
    }
    setGhostProfile(Ghost.buildProfile(samples));
    setFish({ present: true, hold: 0.45 });
  });

  // The koi swims in from the right, and she is down in the depths
  // when she arrives: she needs a second and a half of scene time to
  // get there. The loop's frames are 0.13 s apart, so she would still
  // be on her way in the first ten of them - and a gif whose first
  // seconds are an empty stretch of water is a gif that looks still.
  // She is given that time first, in a few big steps, and the loop's
  // own step takes over for the capture.
  await page.evaluate(() => { window.__setClockStep(0.5); });
  await page.waitForFunction(() => window.__frameCount >= 6, null, { timeout: 240000 });
  await page.evaluate((s) => { window.__setClockStep(s); }, SCENE_STEP_S);

  await page.waitForTimeout(WARMUP_MS);

  for (let i = 0; i < FRAME_COUNT; i++) {
    const dataUrl = await page.evaluate(() => new Promise((resolve) => {
      window.__grab = () => {
        const out = document.createElement('canvas');
        out.width = 520; out.height = 330;
        const ctx = out.getContext('2d');
        ['glCanvas'].forEach((id) => {
          const c = document.getElementById(id);
          if (c) ctx.drawImage(c, 0, 0, out.width, out.height);
        });
        resolve(out.toDataURL('image/png'));
      };
    }));
    fs.writeFileSync(path.join(FRAMES, 'f' + String(i).padStart(4, '0') + '.png'),
      Buffer.from(dataUrl.split(',')[1], 'base64'));
    process.stdout.write('.');
  }
  process.stdout.write('\n');
  await browser.close();

  // The loop must actually move. A clock that barely advances gives
  // forty frames of the same water, and the gif then looks like one
  // frame - which is exactly what a scaled wall clock produced here
  // once. So the first and the last frame are compared, and the
  // difference is printed.
  const first = decodePng(fs.readFileSync(path.join(FRAMES, 'f0000.png')));
  const lastName = 'f' + String(FRAME_COUNT - 1).padStart(4, '0') + '.png';
  const last = decodePng(fs.readFileSync(path.join(FRAMES, lastName)));
  let sum = 0, n = 0, moved = 0;
  for (let i = 0; i < first.data.length; i += 4) {
    const d = Math.abs(first.data[i] - last.data[i]) +
              Math.abs(first.data[i + 1] - last.data[i + 1]) +
              Math.abs(first.data[i + 2] - last.data[i + 2]);
    sum += d;
    n++;
    if (d > 24) moved++;
  }
  console.log('la scène bouge : écart moyen ' + (sum / n).toFixed(2) +
              ', ' + (moved / n * 100).toFixed(1) + '% des pixels changés');

  fs.mkdirSync(OUT, { recursive: true });
  const gif = path.join(OUT, 'scene-loop.gif');
  const mp4 = path.join(OUT, 'scene-loop.mp4');
  const fps = (1 / SCENE_STEP_S).toFixed(2);
  const frameFiles = fs.readdirSync(FRAMES)
    .filter((f) => f.endsWith('.png')).sort()
    .map((f) => path.join(FRAMES, f));

  // The gif is the doc's picture, so it is written by gif-encoder.js -
  // plain Node, no external tool, and the same result on every machine.
  // It also draws each frame over the one before: the pixels that did
  // not change stay transparent, which is what keeps a moving scene
  // from carrying the whole picture forty times over.
  const frames = frameFiles.map((f) => decodePng(fs.readFileSync(f)));
  fs.writeFileSync(gif, writeGif(frames, {
    delayCs: Math.round(SCENE_STEP_S * 100),
    maxColors: 192
  }));

  // The mp4 needs ffmpeg. When it is not installed, the gif is still
  // written - it is the picture the doc shows.
  let hasFfmpeg = true;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch (e) {
    hasFfmpeg = false;
  }
  if (hasFfmpeg) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', fps,
      '-i', path.join(FRAMES, 'f%04d.png'),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart',
      mp4]);
  } else {
    console.log('ffmpeg absent : mp4 non regénéré');
  }

  console.log('cadence ~' + fps + ' i/s');
  console.log('écrit', path.relative(ROOT, gif));
  if (hasFfmpeg) console.log('écrit', path.relative(ROOT, mp4));
  // KEEP_FRAMES=1 leaves the captured frames in tests/e2e/.frames, for
  // trying another encoding without drawing the scene again.
  if (!process.env.KEEP_FRAMES) fs.rmSync(FRAMES, { recursive: true, force: true });
}

main().catch((e) => { console.error(e); process.exit(1); });
