'use strict';
// =====================================================================
// dev/sim/scenarios/scene.js - la scene 3D de l'ecran de rameur.
//
// rowing_display.js en entier : le WebGL, les shaders, la geometrie,
// le redimensionnement, les quatre temps de la scene (attente, rame,
// pause, fin), l'eau, le bateau, la camera, le ciel, la journee, la
// lumiere, et tout ce que la scene recoit de la seance (distance,
// temps, cadence, allure, puissance, frequence cardiaque).
//
// La scene est la vraie : les modules de l'app sont charges tels
// quels, le DOM est celui de la page, et le contexte WebGL est un
// double qui enregistre ce qu'on lui envoie. Ce que le fragment
// shader fait de ces nombres (la ligne de depart, celle d'arrivee,
// le brouillard, l'eclairement) ne peut pas etre vu ici : le shader
// ne tourne pas sans GPU. Ce que la scene ENVOIE, si.
//
//   node dev/sim/run.js --file=scene.js
// =====================================================================

const erg = require('../erg');

// -- les outils de la scene ---------------------------------------------

// La scene demarre quand le rameur se connecte : c'est la que l'app
// appelle initRowing() (controller.js's enterRowing).
async function sceneUp(t, bootOpts) {
  const sim = await t.boot(bootOpts || {});
  await t.helpers.loggedIn(sim);
  await t.helpers.connected(sim);
  return sim;
}

// La derniere valeur envoyee au shader pour un uniforme.
function u(sim, name) {
  const v = sim.gl.uniforms[name];
  return Array.isArray(v) ? v[0] : v;
}

// Le canvas de la scene.
function canvas(sim) { return sim.document.getElementById('glCanvas'); }

// La barre de chargement que la scene efface apres sa premiere image.
function loadingMark(sim) { return sim.document.getElementById('gl-loading'); }

// Combien de pictures la scene a dessinees.
function drawCount(sim) { return sim.gl.draws; }

// Un profil de fantome simple : la distance a chaque moment du parcours.
function ghostProfile() {
  return {
    startTime: 0,
    duration: 120,
    distance: 400,
    points: [
      { t: 0, d: 0, phase: 0 },
      { t: 60, d: 200, phase: 0.5 },
      { t: 120, d: 400, phase: 0 }
    ]
  };
}

module.exports = {
  group: 'scene',
  scenarios: [
    {
      name: 'scene/the-scene-waits-for-the-rower',
      covers: ['app/rowing_display.js:initRowing'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);

        t.eq(sim.gl.draws, 0, 'nothing is drawn before the rower is there');
        t.eq(sim.gl.programs.length, 0, 'and no program has been built');
        t.check(canvas(sim) !== null, 'but the canvas is already in the page');

        await t.helpers.connected(sim);
        await sim.advance(100);

        t.eq(sim.gl.programs.length, 1, 'the scene builds one program when the rower connects');
        t.check(sim.gl.draws > 0, 'and draws its first picture');
      }
    },
    {
      name: 'scene/the-scene-builds-its-program-and-its-geometry',
      covers: ['app/rowing_display.js:initRowing', 'app/rowing_display.js:compile'],
      async run(t) {
        const sim = await sceneUp(t);
        const st = sim.gl._state;

        t.eq(st.shaders.length, 2, 'the scene compiles two shaders');
        t.eq(st.shaders[0].type, sim.gl.VERTEX_SHADER, 'the first is the vertex shader');
        t.eq(st.shaders[1].type, sim.gl.FRAGMENT_SHADER, 'the second is the fragment shader');
        t.includes(st.shaders[0].source, 'gl_Position', 'the vertex shader places the corners');
        t.includes(st.shaders[1].source, 'uniform float u_time', 'the fragment shader reads the clock');
        t.check(st.shaders[0].compiled, 'the vertex shader was compiled');
        t.eq(sim.gl.programs[0].linked, true, 'the program is linked');
        t.eq(sim.gl.programs[0].shaders.length, 2, 'with the two shaders');
      }
    },
    {
      name: 'scene/the-picture-is-the-size-of-the-phone-screen',
      covers: ['app/rowing_display.js:resize', 'app/rowing_display.js:resizeCanvasToDisplaySize'],
      async run(t) {
        const sim = await sceneUp(t);
        const c = canvas(sim);

        t.eq(c.width, 904, 'the picture is as wide as the screen');
        t.eq(c.height, 406, 'and as tall as it');
        t.eq(sim.gl._state.viewport.join(','), '0,0,904,406', 'the viewport is the whole picture');
      }
    },
    {
      name: 'scene/a-phone-with-more-pixels-draws-a-bigger-picture',
      covers: ['app/rowing_display.js:resize'],
      async run(t) {
        const sim = await sceneUp(t, { devicePixelRatio: 3 });
        const c = canvas(sim);

        t.eq(c.width, 1808, 'the picture is twice the screen: the ratio is capped at two');
        t.eq(c.height, 812, 'and twice as tall');
        t.eq(sim.gl._state.viewport.join(','), '0,0,1808,812', 'and the viewport with it');
      }
    },
    {
      name: 'scene/the-picture-is-sized-again-when-the-screen-turns',
      covers: ['app/rowing_display.js:resize', 'app/rowing_display.js:resizeCanvasToDisplaySize'],
      async run(t) {
        const sim = await sceneUp(t);
        const c = canvas(sim);

        c.clientWidth = 600;
        c.clientHeight = 300;
        sim.ctx.dispatchEvent({ type: 'resize' });

        t.eq(c.width, 600, 'the picture follows the new size of the screen');
        t.eq(c.height, 300, 'in both directions');
        t.eq(sim.gl._state.viewport.join(','), '0,0,600,300', 'and the viewport with it');
      }
    },
    {
      name: 'scene/the-scene-tells-the-app-that-the-shader-is-ready',
      covers: ['app/rowing_display.js:frame', 'app/controller.js:hideLoadingOverlay'],
      async run(t) {
        const sim = await t.boot();
        const seen = [];
        sim.ctx.addEventListener('message', (e) => {
          if (e.data && e.data.type) seen.push(e.data.type);
        });
        // L'app montre l'overlay en entrant sur l'ecran de rame, et le
        // scene le retire quand son shader est pret. On note les deux.
        const overlay = sim.document.getElementById('loading-overlay');
        const steps = [];
        const add = overlay.classList.add;
        const remove = overlay.classList.remove;
        overlay.classList.add = function (...names) { steps.push('add ' + names.join(' ')); return add.apply(this, names); };
        overlay.classList.remove = function (...names) { steps.push('remove ' + names.join(' ')); return remove.apply(this, names); };

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(300);

        t.eq(steps[0], 'add visible', 'the app waits for the scene before showing the water');
        t.eq(steps[steps.length - 1], 'remove visible', 'and takes the overlay away when it is ready');
        t.eq(seen.filter((x) => x === 'shaderReady').length, 1,
          'the scene says once that its shader is ready');
        t.eq(overlay.classList.contains('visible'), false,
          'and the loading overlay is gone');
      }
    },
    {
      name: 'scene/a-shader-ready-from-another-window-is-ignored',
      covers: ['app/controller.js:init'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        sim.call('showLoadingOverlay');
        sim.ctx.dispatchEvent({ type: 'message', data: { type: 'shaderReady' }, origin: 'https://evil.test', source: {} });
        await sim.advance(20);
        t.check(sim.document.getElementById('loading-overlay').classList.contains('visible'),
          'a stranger cannot lift the loading screen');
        sim.ctx.dispatchEvent({ type: 'message', data: { type: 'shaderReady' }, origin: sim.ctx.location.origin, source: sim.evalIn('window') });
        await sim.advance(20);
        t.eq(sim.document.getElementById('loading-overlay').classList.contains('visible'), false,
          'the scene itself can');
      }
    },
    {
      name: 'scene/the-loading-marker-goes-away-after-the-first-picture',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        const mark = loadingMark(sim);
        t.check(mark !== null, 'the page has a loading marker');
        t.eq(mark.classList.contains('fade-out'), true,
          'the scene fades it out on its first picture');
      }
    },
    {
      name: 'scene/the-scene-is-dressed-before-the-first-picture',
      covers: ['app/rowing_display.js:dressScene', 'app/rowing_display.js:defaultCostume'],
      async run(t) {
        const sim = await sceneUp(t);
        const now = new sim.ctx.Date();
        const livery = sim.ctx.Costume.livery(now);
        const biome = sim.ctx.Costume.biome(now);
        const g = sim.gl.uniforms;

        for (let n = 0; n < 3; n++) {
          t.near(g.u_hullA[n], livery.hull[0][n], 1e-6, 'the boat wears the season');
          t.near(g.u_hullB[n], livery.hull[1][n], 1e-6, 'on both halves of the hull');
          t.near(g.u_shirt[n], livery.shirt[n], 1e-6, 'the rower wears its jersey');
          t.near(g.u_shorts[n], livery.shorts[n], 1e-6, 'and its shorts');
          t.near(g.u_cap[n], livery.cap[n], 1e-6, 'and its cap');
          t.near(g.u_ridgeFar[n], biome.ridgeFar[n], 1e-6, 'and the land is the season\'s');
        }
        t.near(g.u_treeDensity[0], biome.density, 1e-6, 'with its trees');
        t.near(g.u_tint[0], 1, 1e-6, 'and the hour has no grade over the picture');
      }
    },
    {
      name: 'scene/a-shader-that-does-not-compile-is-reported-and-the-scene-goes-on',
      covers: ['app/rowing_display.js:startProgram', 'app/rowing_display.js:refuseScenery',
               'app/rowing_display.js:reportProgram'],
      async run(t) {
        const sim = await t.boot();
        // Nothing compiles on this phone: neither the scenery nor the river.
        sim.gl.getShaderParameter = () => false;
        sim.gl.getProgramParameter = () => false;

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(300);

        const errs = sim.console.error.filter((l) => l.indexOf('Shader compile error') !== -1);
        t.eq(errs.length, 4, 'both shaders are reported, for the scenery and then for the river');
        t.check(sim.gl.draws > 0, 'and keeps drawing all the same');
      }
    },
    {
      name: 'scene/a-scenery-the-phone-refuses-leaves-the-river',
      covers: ['app/rowing_display.js:refuseScenery'],
      async run(t) {
        const sim = await t.boot();
        // The scenery is the first program built; the river comes after.
        sim.gl.getProgramParameter = (p) => p !== sim.gl.programs[0];

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(300);

        t.check(sim.console.error.some((l) => l.indexOf('Shader link error') !== -1), 'the refusal is reported');
        t.eq(sim.gl._state.program, sim.gl.programs[1], 'the river takes its place');
        t.check(sim.gl.draws > 0, 'and it is drawn');
      }
    },
    {
      name: 'scene/a-phone-without-webgl-is-told-so',
      covers: ['app/rowing_display.js:initRowing'],
      async run(t) {
        const sim = await t.boot();
        canvas(sim).getContext = () => null;

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(300);

        t.includes(sim.html('wrapper'), 'WebGL not supported', 'the page says the phone cannot draw it');
        t.eq(sim.gl.draws, 0, 'and nothing is drawn');
        t.eq(sim.document.getElementById('loading-overlay').classList.contains('visible'), true,
          'the app is still waiting for a scene that will not come');
      }
    },
    {
      name: 'scene/a-canvas-that-is-not-there-breaks-the-connection',
      covers: ['app/rowing_display.js:initRowing', 'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot();
        canvas(sim).remove();

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(2500);

        t.eq(sim.gl.draws, 0, 'nothing was ever drawn');
        t.eq(sim.ui().screen, 'scan', 'the app goes back to the scan');
        // The raw javascript error ends up on the rower's screen.
        t.skipInvariant('text');
        t.includes(sim.text('connecting-label'), 'getContext',
          'and the rower is shown the javascript error itself');
      }
    },
    {
      name: 'scene/a-canvas-with-no-size-sends-a-nonsense-aspect',
      covers: ['app/rowing_display.js:frame', 'app/rowing_display.js:resize'],
      async run(t) {
        const sim = await t.boot();
        const c = canvas(sim);
        c.clientWidth = 0;
        c.clientHeight = 0;

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(200);

        // The scene divides the width by the height without guarding it.
        t.skipInvariant('uniforms');
        t.check(Number.isNaN(u(sim, 'u_aspect')), 'the aspect the shader is given is NaN');
        t.check(sim.gl.nonFinite.length > 0, 'and the scene really sent it');
        t.eq(sim.gl._state.viewport.join(','), '0,0,0,0', 'the picture has no size at all');
      }
    },
    {
      name: 'scene/the-scene-does-not-notice-a-lost-context',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const before = drawCount(sim);

        canvas(sim).dispatchEvent({ type: 'webglcontextlost' });
        await sim.advance(300);

        t.check(drawCount(sim) > before, 'the scene goes on drawing as if nothing had happened');
        t.eq(sim.errors.length, 0, 'and does not fall over');
        const asked = sim.gl.calls.filter((c) => c.name === 'isContextLost');
        t.eq(asked.length, 0, 'it never even asks whether the context is still there');
      }
    },
    {
      name: 'scene/the-scene-can-be-stopped-and-started-again',
      covers: ['app/rowing_display.js:stopAllAnimations', 'app/rowing_display.js:initRowing'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const before = drawCount(sim);

        sim.scene().stopAllAnimations();
        await sim.advance(300);
        t.eq(drawCount(sim), before, 'the scene stops drawing when it is told to stop');

        sim.call('initRowing');
        await sim.advance(200);
        t.check(drawCount(sim) > before, 'and starts again when it is told to start');
        t.eq(sim.gl.programs.length, 2, 'with a new program of its own');
      }
    },
    {
      name: 'scene/the-scene-stops-when-the-workout-is-saved',
      covers: ['app/controller.js:stopRowingScene', 'app/controller.js:onLeaveRowing'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.row(erg.ergSession({ seconds: 4 }), {});
        t.check(sim.gl.draws > 0, 'the scene draws while rowing');
        await sim.save();
        const stopped = sim.gl.draws;
        await sim.advance(500);
        t.eq(sim.gl.draws, stopped, 'and stops drawing once the workout is saved');
      }
    },
    {
      name: 'scene/the-scene-waits-with-everything-at-zero',
      covers: ['app/rowing_display.js:frame', 'app/rowing_display.js:initRowing'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(200);

        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        t.eq(sim.phase(), 'IDLE', 'and no session is running');
        t.eq(u(sim, 'u_speed'), 0, 'the boat does not move');
        t.eq(u(sim, 'u_spm'), 0, 'and nobody is rowing');
        t.eq(u(sim, 'u_flow'), 0, 'the water does not move');
        t.eq(u(sim, 'u_phase'), 0, 'the rower is at the catch');
        t.eq(u(sim, 'u_chain'), 0, 'the chain is empty');
        t.eq(u(sim, 'u_ghostOn'), 0, 'and no ghost is on the water');
        t.eq(u(sim, 'u_koiOn'), 0, 'and no koi either');
      }
    },
    {
      name: 'scene/the-scene-shows-the-rower-rowing',
      covers: ['app/rowing_display.js:frame', 'app/ftms_integration.js:render'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 8, intervalMs: 1000 });
        await sim.row(frames, { seconds: 8 });

        t.eq(sim.ui().screen, 'rowing', 'the session has the rowing screen');
        t.eq(sim.phase(), 'ACTIVE', 'and it is running');
        t.near(u(sim, 'u_spm'), 24, 0.6, 'the scene is told the cadence of the rower');
        t.check(u(sim, 'u_speed') > 0, 'and how fast the boat goes');
        t.check(u(sim, 'u_flow') < 0, 'the water goes past');
        const phase = u(sim, 'u_phase');
        t.check(phase >= 0 && phase < 1, 'the pose of the rower is on the track');
      }
    },
    {
      name: 'scene/the-water-stops-when-the-rower-stops',
      covers: ['app/rowing_display.js:frame', 'app/ftms_integration.js:tickInactivity'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 5, intervalMs: 1000 });
        await sim.row(frames, { seconds: 5 });
        const rowing = u(sim, 'u_spm');
        t.check(rowing > 0, 'the rower is going');

        await sim.advance(2500);
        const fading = u(sim, 'u_spm');
        t.check(fading < rowing, 'the cadence fades when the rower stops talking');
        t.check(fading > 0, 'but does not vanish at once');

        await sim.advance(3000);
        t.eq(u(sim, 'u_spm'), 0, 'and the pause takes the boat to a stop');
        t.eq(u(sim, 'u_speed'), 0, 'the water stops with it');
        t.eq(sim.phase(), 'PAUSED', 'the session is paused');
        t.check(sim.visible('pauseDialog'), 'and the rower is asked what to do');
      }
    },
    {
      name: 'scene/the-scene-keeps-the-distance-and-the-clock-of-the-session',
      covers: ['app/rowing_display.js:setConsoleSpeedAndSpm'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 8, intervalMs: 1000 });
        await sim.row(frames, { seconds: 8 });

        const it = sim.internals();
        t.eq(String(it.currentDistance()), sim.text('distance'),
          'the scene has the same distance as the screen shows');
        const shown = String(sim.text('elapsedtime')).split(':');
        const onScreen = Number(shown[0]) * 60 + Number(shown[1]);
        t.near(it.sessionElapsed(), onScreen, 1.2, 'and the same clock as the screen shows');
      }
    },
    {
      name: 'scene/a-session-that-starts-again-starts-the-clock-again',
      covers: ['app/rowing_display.js:setConsoleSpeedAndSpm'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 6, intervalMs: 1000 });
        await sim.row(frames, { seconds: 6 });
        t.check(sim.internals().currentDistance() > 0, 'the first session rowed some metres');

        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 0, 0);

        t.eq(sim.internals().currentDistance(), 0, 'the new session starts at zero metres');
        t.eq(sim.internals().sessionElapsed(), 0, 'and at zero seconds');
      }
    },
    {
      name: 'scene/the-scene-ignores-a-measurement-that-is-not-a-number',
      covers: ['app/rowing_display.js:setConsoleSpeedAndSpm'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 5, intervalMs: 1000 });
        await sim.row(frames, { seconds: 5 });
        const it = sim.internals();
        const distance = it.currentDistance();
        const elapsed = it.sessionElapsed();

        sim.call('setConsoleSpeedAndSpm', 0.5, 24, NaN, NaN);
        await sim.advance(100);

        t.eq(it.currentDistance(), distance, 'a distance that is not a number is not taken');
        t.eq(it.sessionElapsed(), elapsed, 'and neither is a clock that is not a number');
        t.eq(sim.gl.nonFinite.length, 0, 'nothing broken reaches the shader');
      }
    },
    {
      name: 'scene/the-scene-never-runs-faster-than-the-water-can-carry',
      covers: ['app/rowing_display.js:setConsoleSpeedAndSpm'],
      async run(t) {
        const sim = await sceneUp(t);

        sim.call('setConsoleSpeedAndSpm', 9999, 24);
        await sim.advance(100);
        t.eq(u(sim, 'u_speed'), 1, 'the boat cannot go faster than the top of its speed');

        sim.call('setConsoleSpeedAndSpm', -50, 24);
        await sim.advance(100);
        t.eq(u(sim, 'u_speed'), -10, 'a negative speed is passed on as it is');
        t.eq(sim.gl.nonFinite.length, 0, 'and it is still a number');
      }
    },
    {
      name: 'scene/the-console-shows-what-the-session-measured',
      covers: ['app/rowing_display.js:setConsoleValues'],
      async run(t) {
        const sim = await sceneUp(t);

        sim.call('setConsoleValues', 250, 180, '05:30', '01:40', 26, 148, 42, 0, 120);

        t.eq(sim.text('distance'), '250', 'the distance is on the screen');
        t.eq(sim.text('watts'), '180', 'and the power');
        t.eq(sim.text('elapsedtime'), '05:30', 'and the clock');
        t.eq(sim.text('pace'), '01:40', 'and the pace');
        t.eq(sim.text('spm'), '26', 'and the cadence');
        t.eq(sim.text('heartrate'), '148', 'and the heart rate');
        t.eq(sim.text('cals'), '42', 'and the calories');
        t.eq(sim.text('strokes'), '120', 'and the strokes');
      }
    },
    {
      name: 'scene/the-scene-is-not-told-the-heart-rate-nor-the-power',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 6, intervalMs: 1000, hr: 140 });
        await sim.row(frames, { seconds: 6 });

        t.eq(sim.text('heartrate'), '140', 'the heart rate is on the screen');
        t.check(Number(sim.text('watts')) > 0, 'and the power too');
        const names = Object.keys(sim.gl.uniforms);
        t.eq(names.filter((n) => /hr|heart|watts|power/i.test(n)).length, 0,
          'but the scene has no uniform for them');
      }
    },
    {
      name: 'scene/the-water-scrolls-with-the-boat-and-stops-with-it',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 6, intervalMs: 1000 });
        await sim.row(frames, { seconds: 6 });

        const flowing = u(sim, 'u_flow');
        await sim.advance(1000);
        const still = u(sim, 'u_flow');
        t.check(still < flowing, 'the water goes past while the boat rows');

        await sim.advance(6000);
        const stopped = u(sim, 'u_flow');
        await sim.advance(1000);
        t.eq(u(sim, 'u_flow'), stopped, 'and holds still when the boat stops');
      }
    },
    {
      name: 'scene/the-water-never-runs-away',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.call('setChainLevel', 1);
        sim.call('setConsoleSpeedAndSpm', 5, 40);

        const samples = [];
        for (let i = 0; i < 16; i++) {
          await sim.advance(500000);
          samples.push(u(sim, 'u_flow'));
        }

        let wrapped = false;
        for (let i = 1; i < samples.length; i++) {
          if (samples[i] > samples[i - 1] + 100) wrapped = true;
        }
        t.check(wrapped, 'the flow comes back round instead of running away');
        for (const f of samples) {
          t.check(f >= -1000.001 && f <= 1000.001, 'the flow stays inside its own wrap (' + f + ')');
        }
        t.eq(sim.gl.nonFinite.length, 0, 'and is still a number');
      }
    },
    {
      name: 'scene/the-boat-swells-when-the-chain-lifts',
      covers: ['app/rowing_display.js:pulseChain', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        t.near(u(sim, 'u_scale'), 0.6, 1e-6, 'the boat has its own size');

        sim.call('pulseChain');
        await sim.advance(50);

        t.check(sim.internals().chainPulse() > 0, 'the chain lifted');
        t.check(u(sim, 'u_scale') > 0.6, 'and the boat swells with it');
        t.near(u(sim, 'u_scale'), 0.6 * (1 + sim.internals().PULSE_SCALE), 0.02,
          'by the share the scene says');

        await sim.advance(1000);
        t.near(u(sim, 'u_scale'), 0.6, 0.001, 'and goes back to its size');
        t.eq(sim.internals().chainPulse(), 0, 'the pulse is over');
      }
    },
    {
      name: 'scene/the-chain-makes-the-land-take-angles-slowly',
      covers: ['app/rowing_display.js:setChainLevel', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        t.eq(u(sim, 'u_sharp'), 0, 'the land is round while the rower is on their own pace');

        sim.call('setChainLevel', 1);
        await sim.advance(100);
        const first = u(sim, 'u_sharp');
        t.check(first > 0, 'the land answers the chain');
        t.check(first < 0.1, 'but only a little at once');

        await sim.advance(5000);
        const later = u(sim, 'u_sharp');
        t.check(later > first, 'and more of it comes with time');
        t.check(later <= 0.75, 'without ever becoming a saw blade');
      }
    },
    {
      name: 'scene/the-chain-makes-the-world-go-faster',
      covers: ['app/rowing_display.js:setChainLevel', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        const before = sim.internals().sceneClock();
        await sim.advance(2000);
        const plain = sim.internals().sceneClock() - before;

        sim.call('setChainLevel', 1);
        const middle = sim.internals().sceneClock();
        await sim.advance(2000);
        const fast = sim.internals().sceneClock() - middle;

        t.near(plain, 2, 0.2, 'the scene clock runs at the pace of the world');
        t.check(fast > plain, 'and faster when the chain is up');
        t.near(fast / plain, 1 + sim.internals().CHAIN_TIME_SCALE, 0.1,
          'by the share the scene says');
      }
    },
    {
      name: 'scene/the-chain-makes-the-water-go-faster',
      covers: ['app/rowing_display.js:setChainLevel', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.call('setConsoleSpeedAndSpm', 3, 24);
        await sim.advance(200);

        const before = u(sim, 'u_flow');
        await sim.advance(1000);
        const plain = before - u(sim, 'u_flow');

        sim.call('setChainLevel', 1);
        await sim.advance(200);
        const middle = u(sim, 'u_flow');
        await sim.advance(1000);
        const fast = middle - u(sim, 'u_flow');

        t.check(fast > plain, 'the water scrolls faster with the chain up');
      }
    },
    {
      name: 'scene/the-day-turns-every-five-minutes',
      covers: ['app/rowing_display.js:setSceneDay', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const base = u(sim, 'u_day');

        sim.call('setSceneDay', 3);
        await sim.advance(100);
        t.eq(u(sim, 'u_day'), 3, 'the day of the hour is the base of the sky');

        sim.call('setSceneDay', 'not a day');
        await sim.advance(100);
        t.eq(u(sim, 'u_day'), 0, 'a day that is not a number is not a day');

        sim.call('setSceneDay', 3);
        await sim.advance(300000);
        t.eq(u(sim, 'u_day'), 4, 'and the day turns when the world has gone round once');
        t.check(base >= 0, 'the day of the hour was a number to begin with');
      }
    },
    {
      name: 'scene/the-camera-is-the-shape-of-the-screen',
      covers: ['app/rowing_display.js:frame', 'app/rowing_display.js:resize'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        t.near(u(sim, 'u_aspect'), 904 / 406, 1e-6, 'the camera is the shape of the screen');

        const c = canvas(sim);
        c.clientWidth = 800;
        c.clientHeight = 400;
        sim.ctx.dispatchEvent({ type: 'resize' });
        await sim.advance(100);

        t.near(u(sim, 'u_aspect'), 2, 1e-6, 'and it follows the screen when it turns');
      }
    },
    {
      name: 'scene/a-new-livery-sweeps-the-light-along-the-hull',
      covers: ['app/rowing_display.js:setCostume', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const today = sim.ctx.Costume.season(new sim.ctx.Date());
        t.eq(sim.internals().costumeKey(), today, 'the boat starts in the season\'s colours');

        // Another season than today's, whenever the test runs.
        const other = today === 'autumn' ? new Date(2026, 6, 15) : new Date(2026, 9, 15);
        const next = sim.ctx.Costume.livery(other);
        sim.call('setCostume', sim.ctx.Costume.outfit(other, null));
        await sim.advance(50);

        t.eq(sim.internals().costumeKey(), next.key, 'and can wear another one');
        t.check(sim.internals().liverySweep() > 0, 'the light sweeps along the hull');
        t.check(u(sim, 'u_livery') > 0, 'and the shader is told about it');
        t.near(sim.gl.uniforms.u_hullA[0], next.hull[0][0], 1e-6, 'and the boat has the new colours');

        await sim.advance(3000);
        t.eq(u(sim, 'u_livery'), 0, 'the sweep is over');
        t.eq(sim.internals().liverySweep(), 0, 'and the scene has forgotten it');
      }
    },
    {
      name: 'scene/the-same-livery-does-not-sweep',
      covers: ['app/rowing_display.js:setCostume'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        const now = new sim.ctx.Date();
        sim.call('setCostume', sim.ctx.Costume.outfit(now, null));
        await sim.advance(50);

        t.eq(sim.internals().costumeKey(), sim.ctx.Costume.season(now), 'the boat keeps its livery');
        t.eq(sim.internals().liverySweep(), 0, 'and the light does not sweep for nothing');
        t.eq(u(sim, 'u_livery'), 0, 'the shader is told nothing happened');
      }
    },
    {
      name: 'scene/an-outfit-without-a-livery-is-ignored',
      covers: ['app/rowing_display.js:setCostume'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const hull = sim.gl.uniforms.u_hullA.slice();

        sim.call('setCostume', { theme: { tint: [1, 1, 1] } });
        sim.call('setCostume', null);
        sim.call('setCostume', undefined);
        await sim.advance(50);

        t.eq(sim.internals().costumeKey(), sim.ctx.Costume.season(new sim.ctx.Date()), 'the scene keeps the outfit it had');
        t.eq(sim.gl.uniforms.u_hullA.join(','), hull.join(','), 'and the colours of the boat');
        t.eq(sim.internals().liverySweep(), 0, 'and no sweep happens');
      }
    },
    {
      name: 'scene/the-grade-of-the-hour-is-over-the-whole-picture',
      covers: ['app/rowing_display.js:setCostume', 'app/rowing_display.js:dressScene'],
      async run(t) {
        const sim = await sceneUp(t);
        const tint = sim.ctx.Costume.theme({ dayIndex: 1 }).tint;

        sim.call('setCostume', sim.ctx.Costume.outfit(new Date(), { dayIndex: 1 }));
        await sim.advance(100);

        t.near(sim.gl.uniforms.u_tint[0], tint[0], 1e-6, 'the grade of the hour is sent to the shader');
        t.near(sim.gl.uniforms.u_tint[1], tint[1], 1e-6, 'on its three colours');
        t.near(sim.gl.uniforms.u_tint[2], tint[2], 1e-6, 'all three of them');
      }
    },
    {
      name: 'scene/the-land-follows-the-season-too',
      covers: ['app/rowing_display.js:setCostume', 'app/rowing_display.js:dressScene'],
      async run(t) {
        const sim = await sceneUp(t);
        const day = new Date(2026, 9, 15);
        const biome = sim.ctx.Costume.biome(day);

        sim.call('setCostume', sim.ctx.Costume.outfit(day, null));
        await sim.advance(100);

        t.near(sim.gl.uniforms.u_ridgeFar[0], biome.ridgeFar[0], 1e-6, 'the far ridge has its own colour');
        t.near(sim.gl.uniforms.u_ridgeNear[1], biome.ridgeNear[1], 1e-6, 'and the near band another');
        t.near(sim.gl.uniforms.u_tree[2], biome.tree[2], 1e-6, 'and the trees another one still');
        t.near(sim.gl.uniforms.u_treeDensity[0], biome.density, 1e-6, 'and they are as many as the land says');
      }
    },
    {
      name: 'scene/the-phase-strip-is-built-without-a-gpu',
      covers: ['app/rowing_display.js:initPhases', 'app/rowing_display.js:buildPhaseStrip'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        await sim.advance(200);

        t.eq(sim.gl.draws, 0, 'the webgl scene is not drawn');
        t.eq(canvas(sim).style.display, 'none', 'the canvas is hidden');
        const strip = sim.document.getElementById('phase-strip');
        t.eq(strip.style.display, 'flex', 'and the strip is shown');
        t.eq(sim.all('.phase-card').length, 4, 'the strip has the four phases of the stroke');
        t.eq(sim.all('.phase-card.active').length, 1, 'and one of them is the one being rowed');
      }
    },
    {
      name: 'scene/the-strip-names-the-four-phases-of-the-stroke',
      covers: ['app/rowing_display.js:buildPhaseStrip', 'app/rowing_display.js:PHASES'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        const PHASES = sim.scene().PHASES;

        t.eq(PHASES.length, 4, 'the stroke has four phases');
        for (const p of PHASES) {
          const card = sim.all('.phase-card').filter(
            (c) => c.getAttribute('data-phase') === p.english.toLowerCase())[0];
          t.check(card !== undefined, 'the strip has a card for the ' + p.english);
          if (!card) continue;
          t.eq(card.querySelector('.phase-name').textContent, p.name, 'the card says the name');
          t.eq(card.querySelector('.phase-english').textContent, p.english, 'and the english one');
          t.eq(card.querySelector('.phase-order').textContent, String(p.order), 'and its number');
        }
      }
    },
    {
      name: 'scene/the-strip-follows-the-stroke',
      covers: ['app/rowing_display.js:framePhases', 'app/rowing_display.js:renderPhaseStrip'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        const frames = erg.ergSession({ seconds: 10, intervalMs: 1000 });
        await sim.row(frames, { seconds: 10 });

        const seen = {};
        for (let i = 0; i < 12; i++) {
          await sim.advance(400);
          const card = sim.all('.phase-card.active')[0];
          if (card) seen[card.getAttribute('data-phase')] = true;
        }
        const names = Object.keys(seen);
        t.check(names.length >= 2, 'the rower goes through more than one phase (' + names.join(',') + ')');
        for (const n of names) {
          t.check(['catch', 'drive', 'finish', 'recovery'].indexOf(n) !== -1,
            'and every phase it shows is one of the four');
        }
        const strip = sim.document.getElementById('phase-strip');
        t.eq(strip.getAttribute('data-phase-order'),
          sim.all('.phase-card.active')[0].getAttribute('data-phase-order'),
          'the strip says which phase it is showing');
      }
    },
    {
      name: 'scene/the-strip-explains-the-phase-it-shows',
      covers: ['app/rowing_display.js:renderPhaseStrip'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        await sim.advance(200);

        const detail = sim.document.getElementById('phase-detail');
        t.check(detail !== null, 'the strip has a place to explain itself');
        t.eq(detail.children.length, 3, 'with the role, the look and the action');
        const PHASES = sim.scene().PHASES;
        const roles = PHASES.map((p) => p.role);
        t.check(roles.indexOf(detail.children[0].textContent) !== -1,
          'the role it shows is one of the four');
      }
    },
    {
      name: 'scene/the-strip-is-built-again-when-the-scene-starts-again',
      covers: ['app/rowing_display.js:initPhases', 'app/rowing_display.js:buildPhaseStrip'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        await sim.advance(200);
        t.eq(sim.all('.phase-card').length, 4, 'the strip is there');

        sim.call('initRowing');
        await sim.advance(200);

        t.eq(sim.all('.phase-card').length, 4, 'and it is built again, not doubled');
        // DEFECT FOUND: the strip remembers which phase it was showing, so
        // the rebuilt cards are never marked. The rower is left with a
        // strip where no phase is lit.
        t.eq(sim.all('.phase-card.active').length, 0,
          'but no phase is lit: the scene keeps the phase it was showing');
        t.eq(sim.gl.draws, 0, 'and still no webgl picture');
      }
    },
    {
      name: 'scene/a-koi-that-is-not-there-is-not-drawn',
      covers: ['app/rowing_display.js:setFish', 'app/rowing_display.js:sendKoi'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        t.eq(u(sim, 'u_koiOn'), 0, 'there is no koi on the water');
        t.eq(sim.internals().koiUniforms().on, 0, 'and the scene says so');

        sim.call('setFish', { present: false, hold: 0, landed: false });
        await sim.advance(100);

        t.eq(u(sim, 'u_koiOn'), 0, 'and saying so again does not bring one');
        t.eq(sim.internals().fishOn(), 0, 'the scene has no koi');
      }
    },
    {
      name: 'scene/a-koi-that-surfaces-swims-in-from-the-edge',
      covers: ['app/rowing_display.js:setFish', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 0.5, lead: 0.5 });
        await sim.advance(50);

        t.eq(it.fishOn(), 1, 'the koi is there');
        t.eq(it.fishPending(), false, 'and has been placed on the water');
        t.near(it.fishX(), it.offscreenRightX(), 0.05, 'she comes in from the edge of the picture');

        await sim.advance(2000);
        t.check(it.fishX() < it.offscreenRightX(), 'and swims towards the boat');
        t.eq(u(sim, 'u_koiOn'), 1, 'the shader is told to draw her');
        t.check(it.koiUniforms().x > 0, 'and where she is');
      }
    },
    {
      name: 'scene/a-koi-that-is-caught-goes-transparent',
      covers: ['app/rowing_display.js:setFish', 'app/rowing_display.js:sendKoi'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 0.9, lead: 0.1 });
        await sim.advance(200);
        t.eq(u(sim, 'u_koiOn'), 1, 'the koi is on the water');

        sim.call('setFish', { present: false, hold: 0.9, landed: true });
        await sim.advance(100);

        t.check(it.fishExit() > 0, 'the catch takes a little time');
        t.check(it.fishFade() < 1, 'she goes transparent where the boat caught her');
        t.check(u(sim, 'u_koiBurst') > 0, 'and the gold motes are thrown out');

        await sim.advance(1000);
        t.eq(u(sim, 'u_koiOn'), 0, 'and she is gone');
        t.eq(it.fishExit(), 0, 'the catch is over');
      }
    },
    {
      name: 'scene/a-koi-that-is-missed-flees-to-the-right',
      covers: ['app/rowing_display.js:setFish', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 0.2, lead: 0.9 });
        await sim.advance(300);
        const before = it.fishX();

        sim.call('setFish', { present: false, hold: 0.2, landed: false });
        await sim.advance(20);

        t.check(it.fishX() > before, 'she flees to the right');
        t.eq(it.fishFade(), 1, 'and stays visible while she goes');
        t.eq(it.fishExit(), 0, 'this is not a catch');

        await sim.advance(500);
        t.eq(it.fishFade(), 0, 'and she is gone once she is past the edge');
        t.eq(u(sim, 'u_koiOn'), 0, 'and the shader stops drawing her');
      }
    },
    {
      name: 'scene/the-koi-swims-under-the-boat',
      covers: ['app/rowing_display.js:sendKoi'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 0, lead: 0 });
        await sim.advance(300);

        const koi = it.koiUniforms();
        const boatY = it.HORIZON * 0.5 + it.BOAT_LIFT;
        t.check(koi.on === 1, 'the koi is on the water');
        t.check(koi.y < boatY, 'she swims under the boat');
        t.check(koi.y > 0, 'but not under the water line');
        t.check(koi.scale > 0, 'and she has a size');
      }
    },
    {
      name: 'scene/the-koi-is-not-placed-before-the-screen-has-a-size',
      covers: ['app/rowing_display.js:hasCanvasSize', 'app/rowing_display.js:frame'],
      async run(t) {
        const sim = await t.boot();
        canvas(sim).clientWidth = 0;

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(100);
        t.eq(sim.internals().hasCanvasSize(), false, 'the screen has no width yet');

        sim.call('setFish', { present: true, hold: 0.5, lead: 0.5 });
        await sim.advance(200);

        t.eq(sim.internals().fishPending(), true, 'the koi waits for a screen to wait on');
        t.eq(u(sim, 'u_koiOn'), 0, 'and is not drawn');
        t.eq(u(sim, 'u_aspect'), 0, 'the camera has no width either, but it is still a number');
      }
    },
    {
      name: 'scene/the-koi-never-swims-faster-than-she-can',
      covers: ['app/rowing_display.js:fishStep'],
      async run(t) {
        const sim = await sceneUp(t);
        const it = sim.internals();

        t.near(it.fishStep(0, 10, 1), it.FISH_SWIM_SPEED * it.FISH_MAX_STEP_S, 1e-9,
          'one picture cannot carry her further than her own speed');
        t.near(it.fishStep(0, 10, 0.5), it.FISH_SWIM_SPEED * it.FISH_MAX_STEP_S, 1e-9,
          'nor when two pictures are close together');
        t.near(it.fishStep(1, 0, 1), 1 - it.FISH_SWIM_SPEED * it.FISH_MAX_STEP_S, 1e-9,
          'and she does not leap back either');
      }
    },
    {
      name: 'scene/the-koi-keeps-her-station-inside-the-picture',
      covers: ['app/rowing_display.js:stationFor', 'app/rowing_display.js:outOfSightX'],
      async run(t) {
        const sim = await sceneUp(t);
        const it = sim.internals();

        t.near(it.stationFor(2.2), it.FISH_STATION_X, 1e-9,
          'on a wide screen she keeps her usual station');
        t.near(it.stationFor(1.0), 0.3, 1e-9,
          'on a narrow one she swims closer to the boat');
        t.check(it.outOfSightX(1.0) > it.stationFor(1.0),
          'and the place she waits is beyond her station');
        t.check(it.koiReach() > 0, 'her tail still reaches back from there');
      }
    },
    {
      name: 'scene/the-ghost-is-not-on-the-water-without-a-profile',
      covers: ['app/rowing_display.js:setGhostProfile', 'app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(200);

        t.eq(u(sim, 'u_ghostOn'), 0, 'there is no ghost on the water');
        t.eq(sim.internals().ghostOn(), 0, 'and the scene knows it');
        t.eq(sim.internals().ghostProfile(), null, 'there is no profile either');

        sim.call('setGhostProfile', null);
        await sim.advance(100);
        t.eq(u(sim, 'u_ghostOn'), 0, 'and saying so does not bring one');
      }
    },
    {
      name: 'scene/the-ghost-appears-where-the-gap-says',
      covers: ['app/rowing_display.js:setGhostProfile', 'app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.ctx.RowingAnimation._internals.setGhostStart(0);   // the gentle start has its own test
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 40, 10);
        await sim.advance(200);

        t.eq(u(sim, 'u_ghostOn'), 1, 'the ghost is on the water');
        t.check(u(sim, 'u_ghostX') < 0, 'behind the player, who is ahead of it');
        t.check(Math.abs(u(sim, 'u_ghostX')) > 0.2 && Math.abs(u(sim, 'u_ghostX')) <= 1.45,
          'at the true distance, inside the picture (' + u(sim, 'u_ghostX').toFixed(2) + ')');
        const phase = u(sim, 'u_ghostPhase');
        t.check(phase >= 0 && phase < 1, 'and its pose is on the rowers own track');
      }
    },
    {
      name: 'scene/the-ghost-never-leaps',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 100, 10);
        await sim.advance(100);

        const offsets = [];
        for (let i = 0; i < 20; i++) {
          await sim.advance(17);
          offsets.push(u(sim, 'u_ghostX'));
        }
        for (let i = 1; i < offsets.length; i++) {
          t.check(Math.abs(offsets[i] - offsets[i - 1]) <= 0.05 + 1e-9,
            'the ghost moves a little at a time (picture ' + i + ')');
        }
      }
    },
    {
      name: 'scene/the-stroke-tracker-measures-the-period-of-the-rower',
      covers: ['app/rowing_display.js:createPhaseTracker'],
      async run(t) {
        const sim = await sceneUp(t);
        const tracker = sim.scene().createPhaseTracker();

        tracker.stroke(10, 1, 1.0, 24);
        t.near(tracker.period(), 2.5, 0.01, 'the first tick takes the period the cadence says');
        t.eq(tracker.finishT(), 9.5, 'and puts the stroke in the middle of the packet');

        tracker.stroke(12.5, 1, 1.0, 24);
        t.near(tracker.period(), 2.5, 0.01, 'the second tick keeps it');
        t.eq(tracker.finishT(), 12, 'and moves the stroke along');

        tracker.stroke(15, 1, 1.0, 24);
        t.near(tracker.period(), 2.5, 0.05, 'the third tick measures it');
        t.near(tracker.finishT(), 14.5, 0.05, 'and the stroke stays where it was');
      }
    },
    {
      name: 'scene/the-tracker-forgets-a-rower-who-stopped',
      covers: ['app/rowing_display.js:createPhaseTracker'],
      async run(t) {
        const sim = await sceneUp(t);
        const tracker = sim.scene().createPhaseTracker();

        tracker.stroke(10, 1, 1.0, 24);
        tracker.stroke(12.5, 1, 1.0, 24);
        t.eq(tracker.isLocked(13, 24), true, 'the lock holds while the rower rows');
        t.eq(tracker.isLocked(13, 4), false, 'and lets go when the rower winds down');
        t.eq(tracker.isLocked(100, 24), false, 'and lets go when the rower stops');

        tracker.reset();
        t.eq(tracker.period(), null, 'and can be emptied');
        t.eq(tracker.isLocked(13, 24), false, 'which takes the lock with it');
      }
    },
    {
      name: 'scene/the-pose-track-tells-the-phase-from-the-position',
      covers: ['app/rowing_display.js:phaseAt', 'app/rowing_display.js:PHASES'],
      async run(t) {
        const sim = await sceneUp(t);
        const s = sim.scene();

        t.eq(s.phaseAt(0), s.PHASE_CATCH, 'the catch is the beginning of the track');
        t.eq(s.phaseAt(0.2), s.PHASE_DRIVE, 'the drive follows it');
        t.eq(s.phaseAt(0.4), s.PHASE_FINISH, 'then the finish');
        t.eq(s.phaseAt(0.8), s.PHASE_RECOVERY, 'and the recovery is the rest of the track');
        t.eq(s.phaseAt(1), s.PHASE_CATCH, 'the track comes back to where it started');
        t.eq(s.PHASES.map((p) => p.english).join(','), 'Catch,Drive,Finish,Recovery',
          'the four phases are the ones of the stroke');
      }
    },
    {
      name: 'scene/the-drive-takes-more-of-the-stroke-as-the-rower-goes-faster',
      covers: ['app/rowing_display.js:driveFractionForSpm'],
      async run(t) {
        const sim = await sceneUp(t);
        const s = sim.scene();

        t.near(s.driveFractionForSpm(24), s.DRIVE_FRACTION, 1e-9, 'the reference is one to three');
        t.check(s.driveFractionForSpm(32) > s.driveFractionForSpm(24),
          'a faster rower drives for longer');
        t.check(s.driveFractionForSpm(18) < s.driveFractionForSpm(24),
          'a slower one drives for less');
        t.eq(s.driveFractionForSpm(0), s.DRIVE_FRACTION,
          'a rower who is not rowing keeps the reference');
        t.near(s.driveFractionForSpm(200), 0.5, 1e-9, 'and the drive never takes more than half');
        t.near(s.driveFractionForSpm(-10), s.DRIVE_FRACTION, 1e-9,
          'nor less than a quarter');
      }
    },
    {
      name: 'scene/the-boat-surges-around-the-finish',
      covers: ['app/rowing_display.js:surgeFactor'],
      async run(t) {
        const sim = await sceneUp(t);
        const s = sim.scene();
        const peak = s.FINISH_PHASE + 0.08;

        t.near(s.surgeFactor(peak), 1.2, 1e-9, 'the boat is fastest just after the finish');
        t.near(s.surgeFactor(peak + 0.5), 0.8, 1e-9, 'and slowest half a cycle later');
        t.check(s.surgeFactor(peak) > s.surgeFactor(peak + 0.25), 'and the surge is a real bump');
      }
    },
    {
      name: 'scene/the-pose-track-maps-the-cycle-onto-the-track',
      covers: ['app/rowing_display.js:toRenderPhase'],
      async run(t) {
        const sim = await sceneUp(t);
        const s = sim.scene();

        t.near(s.toRenderPhase(0), 0, 1e-9, 'the catch is at the start of the track');
        t.near(s.toRenderPhase(s.FINISH_PHASE), s.FINISH_RENDER_PHASE, 1e-9,
          'the finish is where the track says it is');
        for (let p = 0; p < 1; p += 0.05) {
          const r = s.toRenderPhase(p);
          t.check(r >= 0 && r < 1, 'the pose stays on the track (at ' + p.toFixed(2) + ')');
        }
      }
    },
    {
      name: 'scene/every-picture-sends-the-same-uniforms',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        const frames = erg.ergSession({ seconds: 8, intervalMs: 1000 });
        await sim.row(frames, { seconds: 8 });

        const expected = ['u_time', 'u_day', 'u_speed', 'u_chain', 'u_sharp', 'u_flow', 'u_phase',
          'u_spm', 'u_scale', 'u_aspect', 'u_ghostX', 'u_ghostPhase', 'u_ghostOn', 'u_koiOn',
          'u_hullA', 'u_hullB', 'u_shirt', 'u_shorts', 'u_cap', 'u_tint', 'u_livery',
          'u_ridgeFar', 'u_ridgeNear', 'u_tree', 'u_treeDensity'];
        for (const name of expected) {
          t.check(sim.gl.uniforms[name] !== undefined, 'the shader is told ' + name);
        }
        t.eq(sim.gl.nonFinite.length, 0, 'and nothing it is told is a nonsense number');
      }
    },
    {
      name: 'scene/the-picture-is-drawn-sixty-times-a-second',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const before = drawCount(sim);

        await sim.advance(1000);
        const drawn = drawCount(sim) - before;

        t.check(drawn >= 55 && drawn <= 66, 'the scene draws about sixty pictures a second (' + drawn + ')');
      }
    },
    {
      name: 'scene/the-scene-draws-while-the-rower-is-on-the-menu',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        const before = drawCount(sim);

        await sim.advance(2000);

        t.eq(sim.ui().screen, 'ready', 'the rower is still on the menu');
        t.check(drawCount(sim) > before, 'but the water is already moving');
        t.eq(u(sim, 'u_speed'), 0, 'the boat is not going anywhere');
      }
    },
    {
      name: 'scene/the-chain-is-clamped-to-what-the-game-can-do',
      covers: ['app/rowing_display.js:setChainLevel'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setChainLevel', 5);
        await sim.advance(50);
        t.eq(sim.internals().chainLevel(), 1, 'a chain above one is a full chain');

        sim.call('setChainLevel', -3);
        await sim.advance(50);
        t.eq(sim.internals().chainLevel(), 0, 'and one below zero is no chain');

        sim.call('setChainLevel', 'much');
        await sim.advance(50);
        t.eq(sim.internals().chainLevel(), 0, 'and a chain that is not a number is no chain');

        sim.call('setChainLevel', NaN);
        await sim.advance(50);
        t.eq(sim.internals().chainLevel(), 0, 'and so is one that is not a number at all');
      }
    },
    {
      name: 'scene/the-land-has-its-own-trees-even-without-a-number',
      covers: ['app/rowing_display.js:dressScene', 'app/rowing_display.js:setCostume'],
      async run(t) {
        const sim = await sceneUp(t);
        // A scenery that wears the outfit it is given: FOUR SEASONS has its own land.
        sim.call('setDecor', 'fjord');
        await sim.advance(100);

        sim.call('setCostume', {
          livery: { key: 'plain', hull: [[1, 1, 1], [0, 0, 0]], shirt: [1, 1, 1],
                    shorts: [0, 0, 0], cap: [1, 1, 1] },
          biome: { key: 'plain', ridgeFar: [0.1, 0.2, 0.3], ridgeNear: [0.4, 0.5, 0.6],
                   tree: [0.7, 0.8, 0.9] },
          theme: { key: 'plain', tint: [1, 1, 1] }
        });
        await sim.advance(50);

        t.near(sim.gl.uniforms.u_ridgeFar[0], 0.1, 1e-6, 'the far ridge has the colour it was given');
        t.near(sim.gl.uniforms.u_tree[2], 0.9, 1e-6, 'and the trees another one');
        t.near(sim.gl.uniforms.u_treeDensity[0], 0.3, 1e-9,
          'but the scene falls back on the number of trees it knows');
      }
    },
    {
      name: 'scene/the-tracker-measures-a-rower-who-has-no-cadence',
      covers: ['app/rowing_display.js:createPhaseTracker'],
      async run(t) {
        const sim = await sceneUp(t);
        const tracker = sim.scene().createPhaseTracker();

        tracker.stroke(10, 1, 1.0, 24);
        tracker.stroke(12.5, 1, 1.0, 0);

        t.near(tracker.period(), 2.5, 0.05,
          'with no cadence to go by, the tracker keeps the period it had');
        t.check(tracker.period() >= 1 && tracker.period() <= 8,
          'and that period is one a rower can do');
      }
    },
    {
      name: 'scene/the-tracker-jumps-after-a-long-gap',
      covers: ['app/rowing_display.js:createPhaseTracker'],
      async run(t) {
        const sim = await sceneUp(t);
        const tracker = sim.scene().createPhaseTracker();

        tracker.stroke(10, 1, 1.0, 24);
        tracker.stroke(12.5, 1, 1.0, 24);

        const chased = tracker.advance(0.1, 0.016, 13, 24);
        t.check(chased >= 0 && chased < 1, 'the pose is on the track while the phone keeps up');

        const jumped = tracker.advance(chased, 0.5, 13, 24);
        t.check(jumped >= 0 && jumped < 1, 'and on the track after a long gap too');
        t.check(Math.abs(jumped - chased) > 0, 'but the pose takes the jump rather than creeping');
      }
    },
    {
      name: 'scene/the-tracker-has-nothing-to-say-before-the-first-stroke',
      covers: ['app/rowing_display.js:createPhaseTracker'],
      async run(t) {
        const sim = await sceneUp(t);
        const tracker = sim.scene().createPhaseTracker();

        t.eq(tracker.finishT(), null, 'there is no stroke yet');
        t.eq(tracker.period(), null, 'and no period');
        t.eq(tracker.isLocked(10, 24), false, 'and no lock on anything');
      }
    },
    {
      name: 'scene/a-phone-without-a-pixel-ratio-draws-a-normal-picture',
      covers: ['app/rowing_display.js:resize'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const c = canvas(sim);

        sim.ctx.devicePixelRatio = undefined;
        sim.ctx.dispatchEvent({ type: 'resize' });

        t.eq(c.width, 904, 'the picture is the size of the screen');
        t.eq(c.height, 406, 'in both directions');
        t.eq(sim.gl._state.viewport.join(','), '0,0,904,406', 'and the viewport with it');
      }
    },
    {
      name: 'scene/the-ghost-slides-towards-the-gap',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 40, 10);
        await sim.advance(50);
        const before = u(sim, 'u_ghostX');

        // The player pulls a little ahead: the gap changes in one picture,
        // and the ghost has to slide there.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 36, 11);
        await sim.advance(17);
        const after = u(sim, 'u_ghostX');

        t.check(after !== before, 'the ghost moves when the gap changes');
        t.check(Math.abs(after - before) <= 0.05 + 1e-9,
          'and it slides there rather than jumping');
        t.eq(u(sim, 'u_ghostOn'), 1, 'and it is still on the water');
      }
    },
    {
      name: 'scene/the-koi-that-was-waiting-stays-off-the-screen-when-it-turns',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 0.5, lead: 0.5 });
        await sim.advance(50);
        const waiting = it.fishX();
        t.check(waiting > it.stationFor(904 / 406), 'she is waiting beyond her station');

        const c = canvas(sim);
        c.clientWidth = 406;
        c.clientHeight = 406;
        sim.ctx.dispatchEvent({ type: 'resize' });
        await sim.advance(50);

        t.check(it.fishX() >= it.offscreenRightX() - 1e-9,
          'and she stays out of sight when the screen turns');
        t.eq(u(sim, 'u_aspect'), 1, 'the camera has the new shape of the screen');
      }
    },
    {
      name: 'scene/the-loading-marker-goes-away-when-the-transition-ends',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        const mark = loadingMark(sim);
        t.check(mark !== null, 'the marker is on the page');
        t.eq(mark.classList.contains('fade-out'), true, 'and it has been faded out');

        mark.dispatchEvent({ type: 'transitionend' });

        t.eq(sim.document.getElementById('gl-loading'), null, 'and it is taken off the page');
      }
    },
    {
      name: 'scene/the-strip-without-a-place-to-live',
      covers: ['app/rowing_display.js:buildPhaseStrip', 'app/rowing_display.js:renderPhaseStrip'],
      async run(t) {
        const sim = await t.boot({ config: { renderMode: 'phases' } });
        sim.document.getElementById('phase-strip').remove();

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(300);

        t.eq(sim.document.getElementById('phase-strip'), null, 'there is no strip to fill');
        t.eq(sim.gl.draws, 0, 'and no webgl picture either');
        t.eq(sim.errors.length, 0, 'the scene does not fall over');
      }
    },
    {
      name: 'scene/the-scene-draws-the-webgl-picture-when-the-config-says-nothing',
      covers: ['app/rowing_display.js:renderMode'],
      async run(t) {
        const sim = await t.boot();
        sim.ctx.XESYNC_CONFIG.renderMode = undefined;

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(300);

        t.check(sim.gl.draws > 0, 'the scene draws the real thing');
        t.check(!canvas(sim).style.display, 'and the canvas is not hidden');
        t.check(!sim.document.getElementById('phase-strip').style.display, 'nor is the strip shown');
      }
    },
    {
      name: 'scene/a-fish-that-is-not-a-number-is-no-fish',
      covers: ['app/rowing_display.js:setFish'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 'lots', lead: 'far' });
        await sim.advance(100);

        t.eq(it.fishHold(), 0, 'a hold that is not a number is no hold');
        t.eq(it.fishLead(), 1, 'and a lead that is not a number is the whole way');
        t.eq(it.fishOn(), 1, 'but the koi is still there');
      }
    },
    {
      name: 'scene/the-scene-can-be-emptied-of-its-koi',
      covers: ['app/rowing_display.js:forceFishGone'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);
        const it = sim.internals();

        sim.call('setFish', { present: true, hold: 0.5, lead: 0.5 });
        await sim.advance(100);

        t.eq(it.fishHold(), 0.5, 'the scene knows how close the koi is');
        t.eq(it.fishLead(), 0.5, 'and how far ahead of the boat she is');

        it.forceFishGone();
        await sim.advance(100);

        t.eq(it.fishOn(), 0, 'the koi is gone');
        t.eq(it.fishPending(), false, 'and she will not come back on her own');
        t.eq(it.fishExit(), 0, 'and there is no catch to finish');
        t.eq(u(sim, 'u_koiOn'), 0, 'and the shader stops drawing her');
      }
    },
    {
      name: 'scene/the-scene-says-what-it-wears',
      covers: ['app/rowing_display.js:defaultCostume'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        const worn = sim.internals().costume();
        const season = sim.ctx.Costume.season(new sim.ctx.Date());
        t.eq(worn.livery.key, season, 'the scene says what the boat wears');
        t.eq(worn.biome.key, season, 'and what the land looks like');
        t.check(worn.theme.tint.length === 3, 'and it has a grade over the picture');
      }
    },
    {
      name: 'scene/the-water-comes-back-round-the-other-way',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        // A speed that is not a speed: the water is pushed the wrong way.
        sim.call('setConsoleSpeedAndSpm', -50, 0);

        const samples = [];
        for (let i = 0; i < 12; i++) {
          await sim.advance(100000);
          samples.push(u(sim, 'u_flow'));
        }

        let wrapped = false;
        for (let i = 1; i < samples.length; i++) {
          if (samples[i] < samples[i - 1] - 100) wrapped = true;
        }
        t.check(wrapped, 'the flow comes back round the other way too');
        for (const f of samples) {
          t.check(f >= -1000.001 && f <= 1000.001, 'the flow stays inside its own wrap (' + f + ')');
        }
      }
    },
    {
      name: 'scene/the-strip-survives-a-long-session',
      covers: ['app/rowing_display.js:framePhases'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        await sim.advance(100);

        // The strip has its own water, and it wraps like the real scene.
        sim.call('setConsoleSpeedAndSpm', -50, 0);
        for (let i = 0; i < 12; i++) await sim.advance(100000);

        t.eq(sim.all('.phase-card').length, 4, 'the strip is still there after a long session');
        t.eq(sim.all('.phase-card.active').length, 1, 'and it still shows a phase');
        t.eq(sim.errors.length, 0, 'and nothing went wrong on the way');
      }
    },
    {
      name: 'scene/the-loading-marker-goes-away-when-the-transition-ends-in-the-strip',
      covers: ['app/rowing_display.js:framePhases'],
      async run(t) {
        const sim = await sceneUp(t, { config: { renderMode: 'phases' } });
        await sim.advance(100);

        const mark = loadingMark(sim);
        t.check(mark !== null, 'the marker is on the page');
        t.eq(mark.classList.contains('fade-out'), true, 'and it has been faded out');

        mark.dispatchEvent({ type: 'transitionend' });

        t.eq(sim.document.getElementById('gl-loading'), null, 'and it is taken off the page');
      }
    },
    {
      name: 'scene/the-ghost-falls-behind-when-the-rower-pulls-away',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        // The player is right on the ghost's line.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 33, 10);
        await sim.advance(100);
        const before = u(sim, 'u_ghostX');
        t.eq(sim.internals().ghostOn(), 1, 'the ghost is on the water');

        // The rower pulls away: the gap grows and the ghost has to slide.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 43, 10);
        const seen = [];
        for (let i = 0; i < 20; i++) {
          await sim.advance(17);
          seen.push(u(sim, 'u_ghostX'));
        }

        const after = seen[seen.length - 1];
        t.check(after < before, 'the ghost falls further behind');
        for (let i = 1; i < seen.length; i++) {
          t.check(Math.abs(seen[i] - seen[i - 1]) <= 0.05 + 1e-9,
            'and it slides, it does not leap (picture ' + i + ')');
        }
        t.check(Math.abs(after) <= 0.75, 'and never further than the picture can show');
      }
    },
    {
      name: 'scene/the-ghost-goes-off-the-water-when-its-run-is-over',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 33, 10);
        await sim.advance(100);
        t.eq(sim.internals().ghostOn(), 1, 'the ghost is on the water');

        // The ghost's own run lasted two minutes; the rower goes on.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 400, 200);
        await sim.advance(100);

        t.eq(sim.internals().ghostOn(), 0, 'the ghost is gone when its run is over');
        t.eq(u(sim, 'u_ghostOn'), 0, 'and the shader is told not to draw it');
      }
    },
    {
      name: 'scene/the-ghost-catches-up-when-the-rower-falls-back',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        // The player is right on the ghost's line.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 33, 10);
        await sim.advance(100);
        const before = u(sim, 'u_ghostX');
        t.eq(sim.internals().ghostOn(), 1, 'the ghost is on the water');

        // The rower falls back: the ghost catches up.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 23, 10);
        const seen = [];
        for (let i = 0; i < 20; i++) {
          await sim.advance(17);
          seen.push(u(sim, 'u_ghostX'));
        }

        const after = seen[seen.length - 1];
        t.check(after > before, 'the ghost catches up with the rower');
        for (let i = 1; i < seen.length; i++) {
          t.check(Math.abs(seen[i] - seen[i - 1]) <= 0.05 + 1e-9,
            'and it slides, it does not leap (picture ' + i + ')');
        }
      }
    },
    {
      name: 'scene/the-ghost-does-not-move-without-time-passing',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        sim.call('setGhostProfile', ghostProfile());
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 33, 10);
        await sim.advance(100);
        const before = u(sim, 'u_ghostX');

        // The scene is asked to place the ghost again, in the same picture.
        sim.internals().updateGhost();
        sim.internals().updateGhost();

        t.eq(u(sim, 'u_ghostX'), before, 'the ghost stays where it is');
        t.eq(sim.internals().ghostOn(), 1, 'and it is still on the water');
      }
    },
    {
      name: 'scene/the-screen-with-no-height-has-a-shape-of-its-own',
      covers: ['app/rowing_display.js:sceneAspect'],
      async run(t) {
        const sim = await t.boot();
        const c = canvas(sim);
        c.clientWidth = 904;
        c.clientHeight = 0;

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(200);

        // The scene has a shape of its own for its own maths, but the
        // shader is told the real one, which is not a shape at all.
        t.skipInvariant('uniforms');
        t.check(!Number.isFinite(u(sim, 'u_aspect')),
          'the shader is told a shape that does not exist');
        t.near(sim.internals().offscreenRightX(),
          1.5 * 0.5 + 0.1 + sim.internals().koiReach(), 1e-9,
          'while the scene falls back on a shape of its own');
      }
    },
    {
      name: 'scene/the-ghost-is-drawn-at-the-scale-of-the-water',
      covers: ['app/rowing_display.js:updateGhost', 'app/rowing_display.js:ghostOffsetFor'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.ctx.RowingAnimation._internals.setGhostStart(0);   // the gentle start has its own test
        await sim.advance(100);

        // A ghost that stays where it is: the gap is exactly what the
        // player does.
        sim.call('setGhostProfile', {
          startTime: 0, duration: 600, distance: 10,
          points: [{ t: 0, d: 10, phase: 0 }, { t: 600, d: 10, phase: 0 }]
        });
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 7, 10);
        await sim.advance(200);

        t.eq(u(sim, 'u_ghostOn'), 1, 'the ghost is on the water');
        t.near(sim.internals().ghostOffset(), 0.3, 0.01,
          'three metres of lead is three tenths of a unit');
      }
    },
    {
      name: 'scene/the-ghost-keeps-up-with-a-gap-that-moves',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.ctx.RowingAnimation._internals.setGhostStart(0);   // the gentle start has its own test
        await sim.advance(100);

        // A ghost that rows at three metres a second from the same start:
        // the gap grows three metres a second, and the ghost has to keep up.
        sim.call('setGhostProfile', {
          startTime: 0, duration: 600, distance: 1800,
          points: [{ t: 0, d: 0, phase: 0 }, { t: 600, d: 1800, phase: 0 }]
        });
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 0, 0);
        await sim.advance(50);
        await sim.advance(1000);

        t.near(sim.internals().ghostOffset(), 0.315, 0.05,
          'a second later the ghost is where the gap says');
      }
    },
    {
      name: 'scene/the-ghost-makes-up-a-jump-in-a-stroke',
      covers: ['app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.ctx.RowingAnimation._internals.setGhostStart(0);   // the gentle start has its own test
        await sim.advance(100);

        // A ghost that stays at ten metres; the player is level with it.
        sim.call('setGhostProfile', {
          startTime: 0, duration: 600, distance: 10,
          points: [{ t: 0, d: 10, phase: 0 }, { t: 600, d: 10, phase: 0 }]
        });
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 10, 10);
        await sim.advance(200);
        t.near(sim.internals().ghostOffset(), 0, 0.02, 'the ghost is level with the rower');

        // The machine's counter goes back two metres in one frame: the
        // ghost has two metres to make up, and it does it in a stroke.
        sim.call('setConsoleSpeedAndSpm', 0.5, 24, 8, 11);
        await sim.advance(2000);
        t.near(sim.internals().ghostOffset(), 0.2, 0.02,
          'two seconds later the ghost is exactly where the gap says');
      }
    },
    {
      name: 'scene/the-ghost-pulls-away-when-the-rower-stops',
      covers: ['app/rowing_display.js:setConsoleSpeedAndSpm', 'app/rowing_display.js:updateGhost'],
      async run(t) {
        const sim = await sceneUp(t);
        await sim.advance(100);

        // A ghost that stays at twenty metres; the rower rows up to it
        // at one metre a second.
        sim.call('setGhostProfile', {
          startTime: 0, duration: 600, distance: 20,
          points: [{ t: 0, d: 20, phase: 0 }, { t: 600, d: 20, phase: 0 }]
        });
        for (let i = 1; i <= 20; i++) {
          sim.call('setConsoleSpeedAndSpm', 0.5, 24, i, i);
          await sim.advance(1000);
        }

        // The machine keeps sending frames, the distance does not move:
        // the ghost must stay where it is, not drift behind.
        for (let i = 21; i <= 28; i++) {
          sim.call('setConsoleSpeedAndSpm', 0, 0, 20, i);
          await sim.advance(1000);
        }
        t.near(sim.internals().ghostOffset(), 0, 0.02,
          'and it does not move while the rower is not moving');
      }
    },
    {
      name: 'scene/the-water-moves-at-the-pace-of-the-boat',
      covers: ['app/rowing_display.js:frame'],
      async run(t) {
        const sim = await sceneUp(t);
        sim.call('setConsoleSpeedAndSpm', 5, 24);
        await sim.advance(500);
        const start = u(sim, 'u_flow');
        await sim.advance(10000);
        const end = u(sim, 'u_flow');
        t.near((start - end) / 10, 0.10, 0.02,
          'the surface crosses a tenth of the screen in a second');
      }
    }
  ]
};
