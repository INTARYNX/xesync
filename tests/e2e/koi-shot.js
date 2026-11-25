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
const FILE = 'file://' + path.join(ROOT, 'rowing_display.html').replace(/\\/g, '/');
const VIEWPORT = { width: 520, height: 330 };
// Cropped and zoomed on the water the koi swims in, with the boat's
// oar crossing in front of her - the depth, in one picture.
const CROP = { x: 205, y: 182, width: 135, height: 74 };
const ZOOM = 4;

async function shootKoi(page, hold) {
  await page.evaluate((h) => { setFish({ present: true, hold: h }); }, hold);
  // A few animation frames so the koi has swum in and settled into
  // its station before the shot.
  await page.waitForTimeout(900);
  return page.screenshot();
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

  const calmBuf = await shootKoi(page, 0.0);
  const heldBuf = await shootKoi(page, 0.95);
  await browser.close();

  // Compose in a second, plain page (no WebGL needed here - just the
  // two pictures already captured).
  const browser2 = await chromium.launch();
  const page2 = await browser2.newPage();
  const out = await page2.evaluate(async ({ calmB64, heldB64, crop, zoom }) => {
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
    const w = Math.round(crop.width * zoom), h = Math.round(crop.height * zoom);

    // One crop, zoomed in, on its own.
    function cropped(img) {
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
    ctx.drawImage(calm, crop.x, crop.y, crop.width, crop.height,
                  PAD, LABEL_H, w, h);
    const x2 = PAD * 2 + w;
    ctx.fillText('la carpe, tenue pleine', x2, 16);
    ctx.drawImage(held, crop.x, crop.y, crop.width, crop.height,
                  x2, LABEL_H, w, h);
    return {
      calm: cropped(calm),
      held: cropped(held),
      compare: sheet.toDataURL('image/png')
    };
  }, { calmB64: calmBuf.toString('base64'), heldB64: heldBuf.toString('base64'), crop: CROP, zoom: ZOOM });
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
