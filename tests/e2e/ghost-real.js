'use strict';
// =====================================================================
// ghost-real.js - le fantome de SA vraie seance, dessine par la vraie
// page.
//
// Pas de valeur donnee a la main : le profil de fantome est celui que
// la capture a enregistre pendant sa seance (le meilleur run du serveur),
// les trames sont les siennes, et l'image est celle que la scene dessine.
// La valeur que la scene envoie au shader est relue juste avant la photo.
//
//   node tests/e2e/ghost-real.js captures/cap_20261211182439_agfq.json
//
// Ecrit dans captures/ : ghost-reel-<n>.png
// =====================================================================

const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const Ghost = require('../../ghost.js');

const ROOT = path.join(__dirname, '..', '..');
const FILE = 'file://' + path.join(ROOT, 'app', 'rowing_display.html').replace(/\\/g, '/');
const W = 904, H = 406;
const CAPTURE = process.argv[2] || path.join(ROOT, 'captures', 'cap_20261211182439_agfq.json');

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { spm: b[2] * 0.5, strokes: b[4] * 255 + b[3], distance: b[6] * 255 + b[5],
           pace: b[9] * 255 + b[8], watts: b[11] * 255 + b[10], elapsed: b[19] * 255 + b[18] };
}

const cap = JSON.parse(fs.readFileSync(CAPTURE, 'utf8'));
const profile = cap.events.filter((e) => e[1] === 'ghost' && e[2]).pop()[2];
const startAt = cap.events.find((e) => e[1] === 'session_start')[0];
const pauseAt = cap.events.find((e) => e[1] === 'pause')[0];

const frames = [];
for (const f of cap.frames) {
  if (!f[1]) continue;
  const p = parse(f[1]);
  if (!p) continue;
  if (f[0] < startAt || f[0] > pauseAt) continue;
  frames.push({ at: f[0], elapsed: (f[0] - startAt) / 1000, p });
}
const base = frames.length ? parse(cap.frames.filter((f) => f[1] && f[0] <= startAt).pop()[1]).distance : 0;
for (const f of frames) {
  f.d = f.p.distance - base;                 // la distance de la seance, comme l app la compte
  f.gap = Ghost.gapMetres(profile, f.elapsed, f.d);
}

// Deux moments reels : le plus gros ecart, et un petit ecart.
const byGap = frames.slice().sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
const big = byGap[0];
const small = byGap.filter((f) => Math.abs(f.gap) > 1 && Math.abs(f.gap) < 3 && f.elapsed > 20)[0] || byGap[byGap.length - 1];
const moments = [big, small];

(async () => {
  const browser = await chromium.launch();
  let n = 0;
  for (const m of moments) {
    const i = frames.indexOf(m);
    const before = frames.slice(Math.max(0, i - 2), i + 1).map((f) => ({
      elapsed: f.elapsed, d: f.d, spm: f.p.spm,
      speed: f.p.pace > 0 ? (500 / f.p.pace) * 0.8 : 0
    }));
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); });
    await page.goto(FILE);
    // La page scene seule ne charge pas ghost.js : c'est l'app qui le charge
    // a cote (voir le commentaire du panneau de demo de rowing_display.html).
    await page.addScriptTag({ path: path.join(ROOT, 'app', 'ghost.js') });
    await page.addStyleTag({ content: 'html,body{height:100%;margin:0;}' });
    await page.evaluate(() => { initRowing(); });
    await page.waitForFunction(() => RowingAnimation._internals.sceneClock() > 0.2, null, { timeout: 180000 });

    const sent = await page.evaluate(({ profile, before }) => new Promise((resolve) => {
      setGhostProfile(profile);
      for (const f of before) setConsoleSpeedAndSpm(f.speed, f.spm, f.d, f.elapsed);
      let k = 0;
      function step() {
        if (++k < 3) { requestAnimationFrame(step); return; }
        const I = RowingAnimation._internals;
        resolve({ on: I.ghostOn(), offset: I.ghostOffset(), aspect: window.innerWidth / window.innerHeight });
      }
      requestAnimationFrame(step);
    }), { profile, before });

    const file = path.join(ROOT, 'captures', 'ghost-reel-' + n + '.png');
    await page.screenshot({ path: file });
    console.log('t = ' + m.elapsed.toFixed(1) + ' s  toi ' + m.d + ' m  fantome ' +
                Math.round(Ghost.distanceAt(profile, m.elapsed)) + ' m  ecart ' + m.gap.toFixed(1) + ' m');
    console.log('   la scene envoie : fantome ' + (sent.on ? 'allume' : 'eteint') +
                ', decalage ' + sent.offset.toFixed(3) + ' unite = ' + (sent.offset * H).toFixed(0) + ' px' +
                ' (bateau : 268 px de long, centre a ' + Math.round(W / 2) + ' px)');
    console.log('   ecrit ' + path.relative(ROOT, file));
    await page.close();
    n++;
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
