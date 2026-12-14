'use strict';
// =====================================================================
// dev/koi-hud-measure.js - where the koi is, and where the HUD is.
//
// The complaint: on a phone held sideways, the score HUD (run-hud,
// "bottom: 2vh" in rowing_display.css) sits over the water the koi
// swims in. This measures both, in pixels, so the fix is a number and
// not a guess.
//
//   node dev/koi-hud-measure.js [width] [height]
//
// Prints, for the viewport given (default: a phone sideways, 844x390):
//   - the HUD's top edge, in px from the bottom of the canvas
//   - the koi's body, in px from the bottom, deep and at her station
//   - whether she is clear of the HUD or not
// =====================================================================

const { chromium } = require('@playwright/test');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'app', 'rowing_display.html').replace(/\\/g, '/');
const W = Number(process.argv[2] || 844);
const H = Number(process.argv[3] || 390);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(FILE);
  await page.addStyleTag({ content: 'html,body{height:100%;margin:0;}' });
  await page.evaluate(() => {
    initRowing();
    // The game HUD, as the game layer leaves it: visible, with the
    // day's marks on it (the push dots make the chip taller). The scene
    // page does not load run_view.js - the app does - so the chip is
    // dressed here by hand, with the same classes.
    const hud = document.getElementById('run-hud');
    hud.style.display = '';
    const dots = document.getElementById('run-push-dots');
    dots.style.display = '';
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('span');
      d.className = 'run-push-dot';
      dots.appendChild(d);
    }
    document.getElementById('run-koi-wrap').classList.add('on');
  });

  const geom = await page.evaluate(() => {
    const canvas = document.getElementById('glCanvas');
    const hud = document.getElementById('run-hud');
    const c = canvas.getBoundingClientRect();
    const h = hud.getBoundingClientRect();
    return {
      canvas: { top: c.top, bottom: c.bottom, height: c.height, width: c.width },
      hud: { top: h.top, bottom: h.bottom, height: h.height, left: h.left, right: h.right },
      hudVisible: getComputedStyle(hud).display !== 'none'
    };
  });

  // The koi: she surfaces from the depths, so measure her twice - deep
  // (the moment she appears) and at her station (where she stays).
  const H2 = geom.canvas.height;
  const samples = [];
  let minBodyBottom = Infinity;
  await page.evaluate(() => RowingAnimation.setFish({ present: true, hold: 0.6 }));
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(100);
    const s = await page.evaluate(() => {
      const k = RowingAnimation._internals.koiUniforms();
      return k && k.on ? { y: k.y, scale: k.scale, fade: k.fade } : null;
    });
    if (!s) continue;
    samples.push(s);
    const bottom = (s.y - 0.044 * s.scale) * H2;
    if (bottom < minBodyBottom) minBodyBottom = bottom;
  }
  const first = samples[0];
  const last = samples[samples.length - 1];

  const hudTopFromBottom = geom.canvas.bottom - geom.hud.top;
  console.log(`viewport ${W}x${H}   canvas ${geom.canvas.width}x${H2}   HUD visible: ${geom.hudVisible}`);
  console.log(`HUD: height ${geom.hud.height.toFixed(1)}px, top edge ${hudTopFromBottom.toFixed(1)}px from the bottom ` +
              `(${(hudTopFromBottom / H2 * 100).toFixed(1)}% of the canvas)`);
  for (const [label, s] of [['first sight', first], ['settled', last]]) {
    if (!s) continue;
    // Her own half height: a body 0.1 long, 0.044 up to the dorsal fin.
    const half = 0.044 * s.scale;
    const centrePx = s.y * H2;
    const bottomPx = (s.y - half) * H2;
    console.log(`  koi ${label}: centre ${centrePx.toFixed(1)}px from the bottom, ` +
                `body bottom ${bottomPx.toFixed(1)}px  ->  ` +
                (bottomPx > hudTopFromBottom
                  ? `CLEAR by ${(bottomPx - hudTopFromBottom).toFixed(1)}px`
                  : `HIDDEN behind the HUD by ${(hudTopFromBottom - bottomPx).toFixed(1)}px`));
  }
  console.log(`  lowest point of the whole surfacing: ${minBodyBottom.toFixed(1)}px  ->  ` +
              (minBodyBottom > hudTopFromBottom
                ? `CLEAR by ${(minBodyBottom - hudTopFromBottom).toFixed(1)}px`
                : `HIDDEN behind the HUD by ${(hudTopFromBottom - minBodyBottom).toFixed(1)}px`));
  await page.screenshot({ path: path.join(ROOT, 'dev', 'koi-hud-measure.png') });
  await browser.close();
})();
