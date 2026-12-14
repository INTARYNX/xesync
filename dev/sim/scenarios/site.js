'use strict';
// =====================================================================
// dev/sim/scenarios/site.js - what the site draws around its pages, and
// the developer panel of the rowing page.
//
//   - site/site.js: the animated logo of the site, the viewer that opens
//     a screenshot, and the sections that appear as they enter the screen;
//   - rowing_display.html?koiDemo: the panel that drives the koi by hand,
//     which also loads ghost.js on demand.
//
// Nothing here is stubbed: the real site.js and the real panel run, on the
// real pages.
// =====================================================================

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

async function open(t, file, o) {
  o = o || {};
  const p = await t.page(file, {
    startMs: NOW,
    search: o.search,
    fonts: o.fonts,
    reducedMotion: o.reducedMotion,
    noObservers: o.noObservers
  });
  await p.advance(o.wait === undefined ? 500 : o.wait);
  return p;
}

// What the 2D canvas of the logo was asked to draw so far.
function drawn(p) {
  const canvas = p.document.getElementById('bg');
  const c = p.contexts2d.get(canvas);
  return c ? c.calls.length : 0;
}

function drawImages(p) {
  const canvas = p.document.getElementById('bg');
  const c = p.contexts2d.get(canvas);
  return c ? c.calls.filter((call) => call.name === 'drawImage').length : 0;
}

function internals(p) { return p.ctx.RowingAnimation._internals; }

async function demo(t, o) {
  o = o || {};
  const p = await t.page('app/rowing_display.html', { startMs: NOW, search: '?koiDemo' });
  await p.advance(o.wait === undefined ? 500 : o.wait);
  return p;
}

const scenarios = [
  // ===================================================================
  // the logo of the site
  // ===================================================================
  {
    name: 'site/the-logo-draws-when-its-font-is-there',
    covers: ['site/site.js:start', 'site/site.js:buildLogo', 'site/site.js:draw'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const canvas = p.document.getElementById('bg');
      t.check(drawn(p) > 0, 'the canvas was drawn on');
      t.check(drawImages(p) > 0, 'the logo was copied onto it, line by line');
      const width = p.document.documentElement.clientWidth || p.ctx.innerWidth;
      t.eq(canvas.width, width, 'the canvas is as wide as the screen');
      t.eq(canvas.height, width < 900 ? 300 : 320, 'and as tall as the logo needs');
      const before = drawn(p);
      await p.advance(500);
      t.check(drawn(p) > before, 'and it keeps drawing, frame after frame');
    }
  },
  {
    name: 'site/the-logo-waits-a-little-when-its-font-cannot-be-checked',
    covers: ['site/site.js:start'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'unchecked', wait: 0 });
      t.eq(drawn(p), 0, 'nothing is drawn while the font is not confirmed');
      await p.advance(150);
      t.check(drawn(p) > 0, 'then it starts all the same');
    }
  },
  {
    name: 'site/the-logo-starts-at-once-when-its-font-does-not-load',
    covers: ['site/site.js:start'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'failed', wait: 0 });
      t.check(drawn(p) > 0, 'a missing font does not hold the page back');
    }
  },
  {
    name: 'site/the-logo-starts-after-the-load-when-the-browser-has-no-fonts',
    covers: ['site/site.js:start'],
    async run(t) {
      const p = await open(t, 'site/index.html', { wait: 0 });
      t.eq(drawn(p), 0, 'nothing is drawn right after the load');
      await p.advance(350);
      t.check(drawn(p) > 0, 'it starts a moment later');
    }
  },
  {
    name: 'site/the-logo-follows-the-width-of-the-screen',
    covers: ['site/site.js:sizeCanvas', 'site/site.js:syncCanvasSize'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const canvas = p.document.getElementById('bg');
      p.ctx.innerWidth = 500;
      p.document.documentElement.clientWidth = 500;
      p.ctx.dispatchEvent({ type: 'resize' });
      await p.advance(50);
      t.eq(canvas.width, 500, 'a narrower screen makes a narrower canvas');
      t.eq(canvas.height, 300, 'and the logo its smaller height');
      p.ctx.innerWidth = 1200;
      p.document.documentElement.clientWidth = 1200;
      p.ctx.dispatchEvent({ type: 'orientationchange' });
      await p.advance(50);
      t.eq(canvas.width, 1200, 'turning the phone resizes it too');
      t.eq(canvas.height, 320, 'with the height of a wide screen');
    }
  },
  {
    name: 'site/the-logo-stops-when-the-page-is-hidden',
    covers: ['site/site.js:refreshAnimation', 'site/site.js:draw'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const before = drawn(p);
      p.document.hidden = true;
      p.document.dispatchEvent({ type: 'visibilitychange' });
      await p.advance(100);
      const stopped = drawn(p);
      t.check(stopped > before, 'it draws one last picture when it is told to stop');
      await p.advance(500);
      t.eq(drawn(p), stopped, 'and nothing after that');
      p.document.hidden = false;
      p.document.dispatchEvent({ type: 'visibilitychange' });
      await p.advance(500);
      t.check(drawn(p) > stopped, 'it starts again when the page comes back');
    }
  },
  {
    name: 'site/the-logo-stops-when-it-leaves-the-screen',
    covers: ['site/site.js:IntersectionObserver', 'site/site.js:refreshAnimation'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const canvas = p.document.getElementById('bg');
      const watcher = p.observers.find((o) => o.targets.indexOf(canvas) !== -1);
      t.check(!!watcher, 'the logo is watched');
      const before = drawn(p);
      watcher.cb([{ isIntersecting: false, target: canvas }]);
      await p.advance(100);
      const stopped = drawn(p);
      t.check(stopped > before, 'it draws one last picture when it goes out of sight');
      await p.advance(500);
      t.eq(drawn(p), stopped, 'and nothing after that');
      watcher.cb([{ isIntersecting: true, target: canvas }]);
      await p.advance(500);
      t.check(drawn(p) > stopped, 'it starts again when it comes back into sight');
    }
  },
  {
    name: 'site/the-logo-does-not-move-when-the-rower-asked-for-less-motion',
    covers: ['site/site.js:draw', 'site/site.js:refreshAnimation'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok', reducedMotion: true });
      const first = drawn(p);
      t.check(first > 0, 'the logo is drawn');
      await p.advance(1000);
      t.eq(drawn(p), first, 'and stays as it is: no animation');
    }
  },

  // ===================================================================
  // the viewer of the screenshots
  // ===================================================================
  {
    name: 'site/a-screenshot-opens-in-the-viewer',
    covers: ['site/site.js:viewer'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const link = p.all('.screenshot-link')[0];
      const viewer = p.document.querySelector('dialog');
      t.check(!!viewer, 'the viewer is built when the page has screenshots');
      t.eq(viewer.open, false, 'and stays closed');
      link.click();
      t.eq(viewer.open, true, 'a click opens it');
      t.eq(viewer.querySelector('img').src, link.href, 'on the picture of the link');
      t.eq(viewer.querySelector('img').alt, link.querySelector('img').alt, 'with its description');
      t.eq(viewer.querySelector('.viewer-caption').textContent, link.querySelector('img').alt, 'and the same under it');
      t.eq(p.document.body.style.overflow, 'hidden', 'the page does not scroll behind');
      t.eq(viewer.querySelector('.viewer-zoom').textContent, 'Zoom in', 'the zoom button says what it does');
      t.eq(viewer.querySelector('.viewer-zoom').getAttribute('aria-pressed'), 'false', 'and is not pressed');
      t.check(!viewer.classList.contains('is-zoomed'), 'the picture is shown whole');
    }
  },
  {
    name: 'site/the-viewer-zooms-and-closes',
    covers: ['site/site.js:viewer'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const link = p.all('.screenshot-link')[0];
      const viewer = p.document.querySelector('dialog');
      link.click();
      const zoom = viewer.querySelector('.viewer-zoom');
      zoom.click();
      t.check(viewer.classList.contains('is-zoomed'), 'the picture is zoomed');
      t.eq(zoom.textContent, 'Fit image', 'and the button offers to bring it back');
      t.eq(zoom.getAttribute('aria-pressed'), 'true', 'and says it is pressed');
      zoom.click();
      t.check(!viewer.classList.contains('is-zoomed'), 'a second click fits it again');
      t.eq(zoom.textContent, 'Zoom in', 'and the button says so');
      t.eq(zoom.getAttribute('aria-pressed'), 'false', 'and is no longer pressed');

      viewer.querySelector('.viewer-close').click();
      t.eq(viewer.open, false, 'the close button closes the viewer');
      t.eq(p.document.body.style.overflow, '', 'the page scrolls again');
      t.eq(p.document.activeElement, link, 'and the keyboard is back on the link');
    }
  },
  {
    name: 'site/a-click-outside-the-picture-closes-the-viewer',
    covers: ['site/site.js:viewer'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const link = p.all('.screenshot-link')[0];
      const viewer = p.document.querySelector('dialog');
      viewer.clientWidth = 400;
      viewer.clientHeight = 300;
      link.click();
      viewer.dispatchEvent({ type: 'click', clientX: 10, clientY: 10 });
      t.eq(viewer.open, true, 'a click on the picture leaves it open');
      viewer.dispatchEvent({ type: 'click', clientX: -10, clientY: -10 });
      t.eq(viewer.open, false, 'a click outside of it closes it');
    }
  },
  {
    name: 'site/a-click-with-a-key-held-is-left-to-the-browser',
    covers: ['site/site.js:viewer'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const link = p.all('.screenshot-link')[0];
      const viewer = p.document.querySelector('dialog');
      const left = link.dispatchEvent({ type: 'click', ctrlKey: true });
      t.eq(viewer.open, false, 'the viewer does not open');
      t.eq(left, true, 'and the click is not swallowed: the browser opens the picture');
      link.click();
      t.eq(viewer.open, true, 'a plain click does open it');
    }
  },

  // ===================================================================
  // the sections that appear as they enter the screen
  // ===================================================================
  {
    name: 'site/a-section-appears-when-it-enters-the-screen',
    covers: ['site/site.js:reveal'],
    async run(t) {
      const p = await open(t, 'site/login.html', { fonts: 'ok' });
      const card = p.all('.reveal')[0];
      t.check(!!card, 'the page has a section to reveal');
      t.check(!card.classList.contains('in'), 'it starts hidden');
      const watcher = p.observers.find((o) => o.targets.indexOf(card) !== -1);
      t.check(!!watcher, 'and is watched');
      watcher.cb([{ isIntersecting: true, target: card }]);
      t.check(card.classList.contains('in'), 'it appears when it enters the screen');
      t.check(watcher.targets.indexOf(card) === -1, 'and is not watched twice');
    }
  },
  {
    name: 'site/without-an-observer-every-section-is-shown-at-once',
    covers: ['site/site.js:reveal'],
    async run(t) {
      const p = await open(t, 'site/login.html', { fonts: 'ok', noObservers: true });
      t.eq(p.observers.length, 0, 'the browser has no observer');
      const cards = p.all('.reveal');
      t.check(cards.length > 0, 'the page has sections to reveal');
      t.check(cards.every((el) => el.classList.contains('in')), 'and they are all shown');
    }
  },

  // ===================================================================
  // the koi demo panel of the rowing page
  // ===================================================================
  {
    name: 'site/the-koi-demo-panel-is-not-built-without-its-flag',
    covers: ['app/rowing_display.html:koiDemo'],
    async run(t) {
      const p = await t.page('app/rowing_display.html', { startMs: NOW });
      await p.advance(300);
      t.eq(p.document.getElementById('koiDemoAppear'), null, 'no panel');
      t.eq(p.document.getElementById('koiDemoReadout'), null, 'no readout');
      t.eq(p.errors.length, 0, 'and nothing went wrong');
    }
  },
  {
    name: 'site/the-koi-demo-panel-draws-the-scene',
    covers: ['app/rowing_display.html:koiDemo', 'app/rowing_display.js:initRowing'],
    async run(t) {
      const p = await demo(t);
      t.check(!!p.document.getElementById('koiDemoAppear'), 'the panel is built');
      t.check(!!p.document.getElementById('koiDemoHold'), 'with its slider');
      t.check(!!p.document.getElementById('koiDemoGhost'), 'and its ghost box');
      t.check(p.gl.draws > 0, 'the scene is running');
      t.includes(p.text('koiDemoReadout'), 'absente', 'the koi is not there yet');
      t.includes(p.text('koiDemoReadout'), '0%', 'and nothing holds her');
    }
  },
  {
    name: 'site/the-demo-makes-the-koi-appear-at-full-hold',
    covers: ['app/rowing_display.html:koiDemo', 'app/rowing_display.js:setFish'],
    async run(t) {
      const p = await demo(t);
      p.click('#koiDemoAppear');
      await p.advance(200);
      const it = internals(p);
      t.check(!!it.fishOn(), 'the koi is on the water');
      t.eq(it.fishHold(), 1, 'held at a hundred per cent');
      t.eq(p.text('koiDemoHoldVal'), '100%', 'the panel says so');
      t.includes(p.text('koiDemoReadout'), 'présente', 'and the readout agrees');
    }
  },
  {
    name: 'site/the-demo-slider-holds-the-koi',
    covers: ['app/rowing_display.html:koiDemo', 'app/rowing_display.js:setFish'],
    async run(t) {
      const p = await demo(t);
      p.click('#koiDemoAppear');
      await p.advance(200);
      const hold = p.document.getElementById('koiDemoHold');
      hold.value = '40';
      hold.dispatchEvent({ type: 'input' });
      t.eq(p.text('koiDemoHoldVal'), '40%', 'the label follows the slider');
      t.near(internals(p).fishHold(), 0.4, 0.001, 'and so does the koi');
      t.check(!!internals(p).fishOn(), 'she is still there');
    }
  },
  {
    name: 'site/the-demo-lands-the-koi-and-lets-her-go',
    covers: ['app/rowing_display.html:koiDemo', 'app/rowing_display.js:setFish'],
    async run(t) {
      const p = await demo(t);
      p.click('#koiDemoAppear');
      await p.advance(200);
      p.click('#koiDemoCatch');
      await p.advance(150);
      t.includes(p.text('koiDemoReadout'), "en train d'être attrapée", 'the readout says she is being landed');

      // Let her go: she leaves at once, and is gone a moment later.
      p.click('#koiDemoAppear');
      await p.advance(250);
      const it = internals(p);
      t.check(!!it.fishOn(), 'she is back on the water');
      p.click('#koiDemoDive');
      await p.advance(10);
      t.check(!it.fishOn(), 'she is no longer held');
      t.eq(it.fishFade(), 1, 'and starts to flee at full opacity');
      await p.advance(300);
      t.includes(p.text('koiDemoReadout'), 'absente', 'a moment later she is gone');
    }
  },
  {
    name: 'site/the-demo-rows-when-its-box-is-checked',
    covers: ['app/rowing_display.html:koiDemo', 'app/rowing_display.js:setConsoleSpeedAndSpm'],
    async run(t) {
      const p = await demo(t);
      const row = p.document.getElementById('koiDemoRow');
      const it = internals(p);
      t.eq(it.currentDistance(), 0, 'the world does not move on its own');
      row.checked = true;
      await p.advance(1000);
      const moved = it.currentDistance();
      t.check(moved > 0, 'the world scrolls once the box is checked');
      row.checked = false;
      await p.advance(1000);
      t.eq(it.currentDistance(), moved, 'and stops when it is unchecked');
    }
  },
  {
    name: 'site/the-demo-loads-the-ghost-on-demand',
    covers: ['app/rowing_display.html:koiDemo', 'app/ghost.js:buildProfile', 'app/rowing_display.js:setGhostProfile'],
    async run(t) {
      const p = await demo(t);
      const ghost = p.document.getElementById('koiDemoGhost');
      t.eq(p.ctx.Ghost, undefined, 'the ghost module is not loaded yet');
      ghost.checked = true;
      ghost.dispatchEvent({ type: 'change' });
      await p.advance(300);
      t.check(!!p.ctx.Ghost, 'the ghost module was loaded when it was asked for');
      t.check(p.loaded.indexOf('ghost.js') !== -1, 'and the page really ran it');
      t.check(!!internals(p).ghostProfile(), 'a profile was given to the scene');
      ghost.checked = false;
      ghost.dispatchEvent({ type: 'change' });
      await p.advance(100);
      t.check(!internals(p).ghostProfile(), 'and taken away when the box is unchecked');
    }
  },
  {
    name: 'site/the-canvas-follows-the-layout-viewport-when-the-phone-turns-back',
    covers: ['site/site.js:viewportWidth', 'site/site.js:sizeCanvas'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const canvas = p.document.getElementById('bg');

      // The phone is in landscape...
      p.ctx.innerWidth = 900;
      p.document.documentElement.clientWidth = 900;
      p.ctx.dispatchEvent({ type: 'orientationchange' });
      await p.advance(50);
      t.eq(canvas.width, 900, 'the canvas is as wide as the landscape screen');

      // ... and turns back to portrait: some browsers keep the landscape
      // innerWidth for a moment, the layout viewport is already the
      // portrait one. The canvas must follow the layout viewport.
      p.document.documentElement.clientWidth = 400;
      p.ctx.dispatchEvent({ type: 'orientationchange' });
      await p.advance(50);
      t.eq(canvas.width, 400, 'and it takes the width of the portrait screen');
    }
  },
  {
    name: 'site/a-click-with-the-command-key-is-left-to-the-browser',
    covers: ['site/site.js:viewer'],
    async run(t) {
      const p = await open(t, 'site/index.html', { fonts: 'ok' });
      const link = p.all('.screenshot-link')[0];
      const viewer = p.document.querySelector('dialog');

      for (const key of ['metaKey', 'shiftKey', 'altKey']) {
        const left = link.dispatchEvent(Object.assign({ type: 'click' }, { [key]: true }));
        t.eq(viewer.open, false, 'the viewer does not open with ' + key);
        t.eq(left, true, 'and the click is not swallowed');
      }
      link.click();
      t.eq(viewer.open, true, 'a plain click does open it');
    }
  }
];

module.exports = { group: 'site', scenarios: scenarios };
