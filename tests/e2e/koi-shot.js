'use strict';
// =====================================================================
// koi-shot.js - render the koi for docs/GAMIFICATION.md.
//
// The koi is drawn by the scene's own fragment shader, before the boat
// and its oar (see koi.spec.js's header comment): she swims under the
// boat, and the oar passes in front of her. So these stills are the
// real page - rowing_display.html, initRowing() actually run,
// setFish() actually called - screenshotted as they are.
//
// The capture is taken whole and cropped afterwards: a clipped
// screenshot comes out black in this headless browser, so the crop is
// done on the picture, not on the page.
//
//   node tests/e2e/koi-shot.js
//
// Writes: docs/images/scene-koi.png, scene-koi-held.png,
//         scene-koi-compare.png (the two, side by side)
// =====================================================================

const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'images');
const FILE = 'file://' + path.join(ROOT, 'app', 'rowing_display.html').replace(/\\/g, '/');
const VIEWPORT = { width: 520, height: 330 };
// Cropped and zoomed on her, wherever she is: the crop follows her. (It used to
// be a fixed window under the hull, where she used to swim; she now swims ahead
// of the boat, and is closer to it as the boat gains on her.)
const CROP_W = 190, CROP_H = 100;
const ZOOM = 3;

// `lead` is how far she is from the boat, as a share of where she surfaced; `hold`
// is how much of that distance has been closed, and warms her towards gold.
async function shootKoi(page, hold, lead) {
  await page.evaluate(([h, l]) => {
    RowingAnimation._internals.forceFishGone();
    setFish({ present: true, landed: false, hold: h, lead: l });
  }, [hold, lead]);
  // She swims in from the edge at her own pace: wait until she is where the
  // game put her, then a moment for the water to settle round her.
  await page.waitForFunction(([l]) => {
    const I = RowingAnimation._internals;
    const station = I.stationFor(window.innerWidth / window.innerHeight);
    return Math.abs(I.fishX() - I.fishTargetFor(window.innerWidth / window.innerHeight, l)) < 0.02 && station > 0;
  }, [lead], { timeout: 90000 });
  await page.waitForTimeout(400);
  const koi = await page.evaluate(() => {
    const I = RowingAnimation._internals;
    return { fishX: I.fishX(), y: I.koiUniforms().y, scale: I.koiUniforms().scale };
  });
  const cx = VIEWPORT.width / 2 + koi.fishX * VIEWPORT.height;
  const cy = VIEWPORT.height - koi.y * VIEWPORT.height;
  const x = Math.max(0, Math.min(VIEWPORT.width - CROP_W, Math.round(cx - CROP_W * 0.55)));
  const y = Math.max(0, Math.min(VIEWPORT.height - CROP_H, Math.round(cy - CROP_H * 0.5)));
  return { buf: await page.screenshot(), crop: { x, y, width: CROP_W, height: CROP_H } };
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: VIEWPORT });
  await page.goto(FILE);
  // rowing_display.html alone (outside app.html's #main-container chain)
  // has no ancestor with a resolvable height, so #wrapper's height:100%
  // collapses to 0 and nothing renders - give it one explicitly.
  await page.addStyleTag({ content: 'html,body{height:100%;margin:0;}' });
  await page.evaluate(() => { initRowing(); });

  const calmShot = await shootKoi(page, 0.0, 1.0);
  const heldShot = await shootKoi(page, 0.9, 0.2);
  await browser.close();

  // Compose in a second, plain page (no WebGL needed here - just the
  // two pictures already captured).
  const browser2 = await chromium.launch();
  const page2 = await browser2.newPage();
  const out = await page2.evaluate(async ({ calmB64, heldB64, calmCrop, heldCrop, zoom }) => {
    function loadImg(b64) {
      return new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('image load failed'));
        im.src = 'data:image/png;base64,' + b64;
      });
    }
    const calm = await loadImg(calmB64);
    const held = await loadImg(heldB64);
    const PAD = 12, LABEL_H = 20;
    const w = Math.round(calmCrop.width * zoom), h = Math.round(calmCrop.height * zoom);

    // One crop, zoomed in, on its own.
    function cropped(img, crop) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const cx = c.getContext('2d');
      cx.imageSmoothingEnabled = false;
      cx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, w, h);
      return c.toDataURL('image/png');
    }

    // And the two side by side.
    const sheet = document.createElement('canvas');
    sheet.width = w * 2 + PAD * 3;
    sheet.height = h + PAD * 2 + LABEL_H;
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#12101a';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = '#e8e2f0';
    ctx.font = '14px sans-serif';
    ctx.fillText('la carpe', PAD, 16);
    ctx.drawImage(calm, calmCrop.x, calmCrop.y, calmCrop.width, calmCrop.height,
                  PAD, LABEL_H, w, h);
    const x2 = PAD * 2 + w;
    ctx.fillText('la carpe, presque pêchée', x2, 16);
    ctx.drawImage(held, heldCrop.x, heldCrop.y, heldCrop.width, heldCrop.height,
                  x2, LABEL_H, w, h);
    return {
      calm: cropped(calm, calmCrop),
      held: cropped(held, heldCrop),
      compare: sheet.toDataURL('image/png')
    };
  }, { calmB64: calmShot.buf.toString('base64'), heldB64: heldShot.buf.toString('base64'),
       calmCrop: calmShot.crop, heldCrop: heldShot.crop, zoom: ZOOM });
  await browser2.close();

  fs.mkdirSync(OUT, { recursive: true });
  const files = [
    ['scene-koi.png', out.calm],
    ['scene-koi-held.png', out.held],
    ['scene-koi-compare.png', out.compare]
  ];
  for (const [name, dataUrl] of files) {
    const file = path.join(OUT, name);
    fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log('écrit', path.relative(ROOT, file));
  }
})();
