'use strict';
// =====================================================================
// dev/sim/scenarios/session.js - la machine a etats de la seance.
//
// C'est ftms_integration.js vu depuis l'app reelle : le rameur se
// connecte, les trames FTMS arrivent par le pont, la seance demarre au
// premier coup de rame, se met en pause quand le rameur se tait, se
// reprend, se sauvegarde ou se jette.
//
// Chaque scenario passe par les vraies fonctions de l'app et son vrai
// DOM : le rameur se connecte par le pont, les trames arrivent comme
// sur le telephone, et ce que l'app repond est lu dans ses propres
// textes.
//
//   node dev/sim/run.js --file=session.js
// =====================================================================

const { USER } = require('../helpers');
const erg = require('../erg');

// -- les petits outils -------------------------------------------------

// Un dialogue est-il a l'ecran ? Le double de DOM ne calcule pas le
// CSS : la classe 'visible' est ce que l'app met et enlève.
function shown(sim, id) {
  const el = sim.document.getElementById(id);
  return !!el && el.classList.contains('visible');
}

// Les crochets que ftms_integration.js appelle sur window : on les
// entoure pour compter les appels et voir ce que l'app a reçu.
function watchHooks(sim) {
  const calls = { start: 0, pause: 0, resume: 0, idle: 0, tick: 0, tooEarly: 0 };
  const names = {
    start: 'onFtmsSessionStart', pause: 'onFtmsPause', resume: 'onFtmsResume',
    idle: 'onFtmsIdle', tick: 'onFtmsTick', tooEarly: 'onFtmsTooEarly'
  };
  for (const key of Object.keys(names)) {
    const orig = sim.ctx[names[key]];
    if (typeof orig !== 'function') continue;
    sim.ctx[names[key]] = function (...args) {
      calls[key]++;
      calls[key + 'Last'] = args[0];
      return orig.apply(this, args);
    };
  }
  return calls;
}

// En mode debug, l'app se branche sur un rameur imaginaire : le scan et
// la connexion sont faits par l'app elle-meme.
async function debugConnect(sim) {
  sim.call('startScan');
  await sim.advance(1400);
  sim.click('#device-list .device-item');
  await sim.advance(900);
  sim.ctx.Debug.stopSim();
}

// Une trame faite main : le simulateur sait faire des frames d'erg,
// mais il ne sait pas faire une trame de 25 octets ni une allure a
// 0xFFFF.
function frame(fields, at) {
  const bytes = erg.encodeFrame(fields);
  return { at: at || 0, fields: fields, bytes: bytes, csv: bytes.join(',') };
}

// La distance, l'horloge et les echantillons : la memoire de la seance.
function sessionOf(sim) {
  return sim.ctx.FtmsInternals.getSession();
}

// "mm:ss" lu en secondes.
function parseClock(text) {
  const parts = String(text || '0:0').split(':');
  return (Number(parts[0]) || 0) * 60 + (Number(parts[1]) || 0);
}

// L'horloge de la seance, en secondes : ce que l'app affiche au rameur.
function clockSeconds(sim) {
  return parseClock(sim.text('elapsedtime'));
}

// -- les scenarios -----------------------------------------------------

module.exports = {
  group: 'session',
  scenarios: [
    {
      name: 'session/starts-on-the-first-stroke',
      covers: ['app/ftms_integration.js:ingestData', 'app/ftms_integration.js:goActive',
               'app/controller.js:onFtmsSessionStart'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const hooks = watchHooks(sim);

        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        t.eq(sim.phase(), 'IDLE', 'and no session is running yet');
        t.eq(sessionOf(sim).startedAt, null, 'the session has no start time yet');

        // La premiere trame que le rameur pousse apres la connexion est
        // la lecture figee qu'il garde depuis la derniere fois : le pont
        // la jette (bridge.src.js, skipNextFrame).
        const frames = erg.ergSession({ seconds: 3, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        t.eq(sim.phase(), 'IDLE', 'the stale first push does not start anything');
        t.eq(sim.ui().screen, 'ready', 'the rower is still on the menu');

        // La trame suivante, elle, est du rowing.
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the first stroke that arrives starts the session');
        t.eq(sim.ui().screen, 'rowing', 'and the session gets the rowing screen');
        t.eq(hooks.start, 1, 'the app was told the session started');

        const s = sessionOf(sim);
        t.check(typeof s.startedAt === 'number', 'the session knows when it started');
        t.eq(s.distOffset + s.rawDist, 0, 'the distance starts at zero');
        t.eq(s.strokeOffset + s.rawStrokes, 0, 'the strokes start at zero');
        t.eq(sim.text('distance'), '0', 'the screen says zero metres');
        t.eq(sim.text('elapsedtime'), '00:00', 'and zero seconds');
        t.eq(sim.text('strokes'), '0', 'and no stroke');
        t.eq(s.samples.length, 1, 'one sample was taken');
        t.eq(s.samples[0].distance, 0, 'at zero metres');
        t.eq(s.samples[0].time, 0, 'at zero seconds');
      }
    },
    {
      name: 'session/too-early-stops-the-rower',
      covers: ['app/ftms_integration.js:ingestData', 'app/controller.js:canStartSession',
               'app/controller.js:onFtmsTooEarly', 'app/game_modes_view.js:showTooEarly'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        // Le menu des modes n'a pas pu etre construit : rien n'est choisi.
        // C'est le cas que controller.js decrit ("with nothing selected,
        // the session does not start and the screen says STOP ROWING").
        sim.document.getElementById('game-panel-rows').remove();
        await t.helpers.connected(sim);
        const hooks = watchHooks(sim);

        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        t.eq(sim.ctx.canStartSession(), false, 'with nothing chosen, no session may start');

        const frames = erg.ergSession({ seconds: 6, intervalMs: 1000 });
        // La premiere trame est jetee par le pont, la deuxieme arrive.
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(100);

        t.eq(sim.phase(), 'IDLE', 'the session did not start');
        t.eq(sim.ui().screen, 'ready', 'the rower stays on the menu');
        t.eq(hooks.tooEarly, 1, 'the app was told the rower started too early');
        t.check(shown(sim, 'game-too-early'), 'STOP ROWING is on the screen');

        // Le message reste tant que le rameur rame, et trois secondes
        // apres qu'il s'est arrete.
        await sim.advance(2000);
        t.check(shown(sim, 'game-too-early'), 'it is still there while the rower rows');
        sim.pushFrame(frames[3]);
        await sim.advance(100);
        t.eq(hooks.tooEarly, 2, 'every frame of rowing says it again');
        await sim.advance(2800);
        t.check(shown(sim, 'game-too-early'), 'and it waits three seconds after the last one');
        await sim.advance(400);
        t.check(!shown(sim, 'game-too-early'), 'then it goes away');
        t.eq(sim.phase(), 'IDLE', 'and still no session');
      }
    },
    {
      name: 'session/pauses-when-the-rower-goes-quiet',
      covers: ['app/ftms_integration.js:tickInactivity', 'app/ftms_integration.js:goPaused',
               'app/controller.js:onFtmsPause', 'app/ftms_integration.js:showPauseDialog'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const hooks = watchHooks(sim);

        await t.helpers.row(sim, { seconds: 4 });
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');
        const lastAt = sim.clock.now();

        let pausedAt = null;
        for (let i = 0; i < 14 && pausedAt === null; i++) {
          await sim.advance(500);
          if (sim.phase() === 'PAUSED') pausedAt = sim.clock.now();
        }
        t.check(pausedAt !== null, 'the session pauses when the rower stops rowing');
        t.check(pausedAt - lastAt > 5000, 'but not before five seconds of silence (' + (pausedAt - lastAt) + ' ms)');
        t.check(pausedAt - lastAt <= 6000, 'and not much later either (' + (pausedAt - lastAt) + ' ms)');
        t.eq(hooks.pause, 1, 'the app was told the session paused');

        t.check(shown(sim, 'pauseDialog'), 'the PAUSED dialog is up');
        // L'horloge du haut de l'ecran est figee depuis la derniere trame ;
        // le dialogue, lui, compte jusqu'a la pause.
        t.check(parseClock(sim.text('summaryTime')) >= clockSeconds(sim) + 5 &&
                parseClock(sim.text('summaryTime')) <= clockSeconds(sim) + 6,
                 'the dialog counts the silence the screen does not show (' + sim.text('summaryTime') + ')');
        t.eq(sim.text('summaryDistance'), sim.text('distance') + 'm', 'and how far it went');
        t.eq(sim.text('summaryStrokes'), sim.text('strokes'), 'and how many strokes');
        t.eq(sim.text('summaryCalories'), sim.text('cals'), 'and how many calories');
        t.check(sessionOf(sim).pausedAt !== null, 'the session remembers when it paused');

        // Une trame nouvelle, et la seance repart.
        const again = frame({ spm: 24, strokes: 4, distance: 11, pace: 150, watts: 150, cals: 1, elapsed: 9 });
        sim.pushFrame(again);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'a new frame takes the rower back');
        t.eq(hooks.resume, 1, 'the app was told the session resumed');
        t.check(!shown(sim, 'pauseDialog'), 'the dialog goes away');
        t.check(sessionOf(sim).pausedAt === null, 'and the pause is closed');
      }
    },
    {
      name: 'session/the-pause-time-is-not-counted',
      covers: ['app/ftms_integration.js:sessionSeconds', 'app/ftms_integration.js:goActive'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 5 });
        t.eq(sim.text('elapsedtime'), '00:04', 'five seconds of rowing, four on the clock');

        // Le rameur se tait, la seance se met en pause, et attend.
        for (let i = 0; i < 14 && sim.phase() !== 'PAUSED'; i++) await sim.advance(500);
        t.eq(sim.phase(), 'PAUSED', 'the session is paused');
        const atPause = sim.text('elapsedtime');
        await sim.advance(8000);
        t.eq(sim.phase(), 'PAUSED', 'and it is still paused eight seconds later');
        t.eq(sim.text('elapsedtime'), atPause, 'the clock did not move while the rower was silent');

        // Le rameur revient.
        sim.pushFrame(frame({ spm: 24, strokes: 5, distance: 21, pace: 150, watts: 150, cals: 2, elapsed: 14 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the rower is back');
        const s = sessionOf(sim);
        t.check(s.totalPausedMs >= 8000, 'the pause is counted apart (' + s.totalPausedMs + ' ms)');
        t.check(s.totalPausedMs < 10000, 'and it is the pause and nothing else');
        const wall = (sim.clock.now() - s.startedAt) / 1000;
        const shown = clockSeconds(sim);
        t.near(shown, wall - s.totalPausedMs / 1000, 1, 'the clock does not count the pause (' + shown + ' s)');
        t.check(shown < wall - 7, 'the clock is well short of the wall clock (' + shown + ' s against ' + wall.toFixed(1) + ' s)');
      }
    },
    {
      name: 'session/the-debug-build-waits-longer-before-a-pause',
      covers: ['app/ftms_integration.js:INACTIVITY_MS', 'app/ftms_integration.js:tickInactivity',
               'app/debug.js:fakeScan', 'app/debug.js:fakeConnect'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        t.eq(sim.ctx.FtmsInternals.INACTIVITY_MS, 10000, 'the debug build waits ten seconds');

        // En mode debug, l'app se branche sur un rameur imaginaire : le
        // scan et la connexion sont faits par l'app elle-meme.
        sim.call('startScan');
        await sim.advance(1400);
        t.eq(sim.document.querySelectorAll('#device-list .device-item').length, 1, 'the debug rower shows up');
        sim.click('#device-list .device-item');
        await sim.advance(900);
        t.eq(sim.ui().screen, 'ready', 'and the app waits for the first stroke');
        sim.ctx.Debug.stopSim();

        // Les trames arrivent par la porte que le pont utilise.
        const csv = erg.ergSession({ seconds: 1, intervalMs: 1000 })[0].csv;
        sim.ctx.ingestData(csv);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');
        const lastAt = sim.clock.now();

        await sim.advance(6000);
        t.eq(sim.phase(), 'ACTIVE', 'six seconds of silence is not a pause yet');

        let pausedAt = null;
        for (let i = 0; i < 16 && pausedAt === null; i++) {
          await sim.advance(500);
          if (sim.phase() === 'PAUSED') pausedAt = sim.clock.now();
        }
        t.check(pausedAt !== null, 'the session pauses all the same');
        t.check(pausedAt - lastAt > 10000, 'but only after ten seconds of silence (' + (pausedAt - lastAt) + ' ms)');
      }
    },
    {
      name: 'session/tells-the-game-when-nobody-is-rowing',
      covers: ['app/ftms_integration.js:onFtmsIdle', 'app/controller.js:onFtmsIdle',
               'app/ftms_integration.js:tickInactivity'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const hooks = watchHooks(sim);

        await t.helpers.row(sim, { seconds: 5 });
        const spmWhenRowing = Number(sim.text('spm'));
        const paceWhenRowing = sim.text('pace');
        const distanceWhenRowing = sim.text('distance');
        t.check(spmWhenRowing > 0, 'the rower was rowing: ' + spmWhenRowing + ' spm');

        await sim.advance(3000);
        t.check(hooks.idle >= 1, 'the app is told time passes with no rower (' + hooks.idle + ' times)');
        const idle = hooks.idleLast;
        t.check(idle && typeof idle.activeSeconds === 'number', 'the snapshot carries the active time');
        t.check(idle && idle.distance >= 0, 'and the distance');
        t.eq(sim.text('distance'), distanceWhenRowing, 'the distance does not move while nobody rows');

        await sim.advance(1000);
        const spmLater = Number(sim.text('spm'));
        t.check(spmLater < spmWhenRowing, 'the cadence decays in the silence (' + spmWhenRowing + ' -> ' + spmLater + ')');
        t.check(spmLater > 0, 'but it is not zero yet');
        t.check(sim.text('pace') !== paceWhenRowing, 'and the pace decays too (' + sim.text('pace') + ')');
      }
    },
    {
      name: 'session/leaving-the-session-throws-the-workout-away',
      covers: ['app/ftms_integration.js:requestExitSession', 'app/ftms_integration.js:cancelExitSession',
               'app/ftms_integration.js:confirmExitSession', 'app/ftms_integration.js:exitSession',
               'app/controller.js:onLeaveRowing', 'app/controller.js:onWorkoutComplete'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 5 });
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');

        sim.call('requestExitSession');
        t.check(shown(sim, 'exitConfirmDialog'), 'the question is asked before anything is thrown away');
        t.check(!shown(sim, 'pauseDialog'), 'the PAUSED dialog is out of the way');
        t.eq(sim.phase(), 'ACTIVE', 'and the session is still running');

        sim.call('cancelExitSession');
        t.check(!shown(sim, 'exitConfirmDialog'), 'the rower can change their mind');
        t.check(shown(sim, 'pauseDialog'), 'and the session is still there');
        t.eq(sim.phase(), 'ACTIVE', 'nothing was lost');

        sim.call('requestExitSession');
        sim.call('confirmExitSession');
        await sim.advance(200);

        t.eq(sim.phase(), 'IDLE', 'the session is over');
        t.eq(sim.ui().screen, 'connecting', 'the app leaves the rowing screen');
        t.eq(sim.ui().overlay, 'postWorkout', 'the app says the workout ended');
        t.eq(sim.text('pw-title'), 'WORKOUT ENDED', 'and that it was not saved');
        t.eq(sim.text('pw-subtitle'), 'not saved', 'in plain words');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'nothing went to the server');
        t.check([...sim.native._prefs.keys()].filter((k) => k.indexOf('workout_') === 0).length === 0,
                 'and nothing was kept on the phone');
      }
    },
    {
      name: 'session/a-reset-erg-does-not-lose-the-distance',
      covers: ['app/ftms_integration.js:applyResetIfNeeded', 'app/ftms_integration.js:totalDistance'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 8 });
        const before = Number(sim.text('distance'));
        t.check(before > 0, 'the rower has gone somewhere: ' + before + ' m');

        // Le compteur de la machine repart de zero (autre appareil, reset
        // en plein effort). La distance deja ramée ne doit pas partir.
        sim.pushFrame(frame({ spm: 24, strokes: 0, distance: 0, pace: 150, watts: 150, cals: 0, elapsed: 9 }));
        await sim.advance(100);
        const after = Number(sim.text('distance'));
        t.eq(after, before, 'the distance is kept when the machine resets (' + before + ' -> ' + after + ' m)');

        sim.pushFrame(frame({ spm: 24, strokes: 1, distance: 3, pace: 150, watts: 150, cals: 0, elapsed: 10 }));
        await sim.advance(100);
        t.check(Number(sim.text('distance')) > after, 'and the rower keeps going from there');

        const distances = sessionOf(sim).samples.map((s) => s.distance);
        let back = false;
        for (let i = 1; i < distances.length; i++) if (distances[i] < distances[i - 1]) back = true;
        t.check(!back, 'no sample went back: ' + JSON.stringify(distances));
      }
    },
    {
      name: 'session/refuses-the-frames-it-cannot-read',
      covers: ['app/ftms_integration.js:parsePacket', 'app/ftms_integration.js:noteBadPacket'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 4, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');
        const bad0 = sim.ctx.FtmsInternals.metrics.badPackets;
        const distance = sim.text('distance');

        // Une trame trop courte (19 octets).
        const short = erg.ergSession({ seconds: 1, intervalMs: 1000 })[0];
        sim.pushFrame({ bytes: short.bytes.slice(0, 19), csv: short.bytes.slice(0, 19).join(',') });
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, bad0 + 1, 'a truncated frame is refused');
        t.eq(sim.text('distance'), distance, 'and it changes nothing');

        // Un champ qui n'est pas un nombre. Le pont envoie toujours des
        // octets, donc c'est l'app qu'il faut interroger directement.
        sim.ctx.ingestData('44,11,x,0,0,0,0,0,0,0,0,0,0,0,0,0,255,0,0,0');
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, bad0 + 2, 'a frame with a field that is not a number is refused');

        // Une trame qui ne dit rien.
        sim.ctx.ingestData('');
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, bad0 + 3, 'an empty frame is refused too');
        t.eq(sim.phase(), 'ACTIVE', 'the session carries on');
        t.eq(sim.text('distance'), distance, 'and the measures did not move');
      }
    },
    {
      name: 'session/a-frame-longer-than-twenty-bytes-is-read-anyway',
      covers: ['app/ftms_integration.js:parsePacket'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 4, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        const bad0 = sim.ctx.FtmsInternals.metrics.badPackets;
        const distance = Number(sim.text('distance'));

        // 25 octets : la trame est plus longue que le format, mais les
        // vingt premiers octets sont la.
        const long = frames[2].bytes.concat([0, 0, 0, 0, 0]);
        sim.pushFrame({ bytes: long, csv: long.join(',') });
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, bad0, 'a longer frame is not counted as a bad one');
        t.check(Number(sim.text('distance')) > distance, 'and it is read: the distance moved to ' + sim.text('distance'));
        t.eq(sim.phase(), 'ACTIVE', 'the session carries on');
      }
    },
    {
      name: 'session/a-duplicate-frame-counts-once',
      covers: ['app/ftms_integration.js:ingestData', 'capacitor/bridge.src.js:onFtmsFrame'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 5, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(1100);
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');
        const samples = sessionOf(sim).samples.length;
        const packets = sim.ctx.FtmsInternals.metrics.packets;

        // La meme trame, deux fois de suite : le pont la jette, l'app ne
        // la voit qu'une fois.
        sim.pushFrame(frames[2]);
        sim.pushFrame(frames[2]);
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, packets + 1, 'the app saw the frame once');
        t.eq(sessionOf(sim).samples.length, samples + 1, 'and took one sample');

        // Meme trame, deux fois de suite, envoyee directement a l'app.
        await sim.advance(1100);
        sim.ctx.ingestData(frames[3].csv);
        await sim.advance(100);
        const distance = Number(sim.text('distance'));
        const taken = sessionOf(sim).samples.length;
        sim.ctx.ingestData(frames[3].csv);
        await sim.advance(100);
        t.eq(Number(sim.text('distance')), distance, 'the same frame twice does not count the distance twice');
        t.eq(sessionOf(sim).samples.length, taken, 'and does not take a second sample');
      }
    },
    {
      name: 'session/lost-frames-are-capped-per-packet',
      covers: ['app/ftms_integration.js:noteStroke', 'app/ftms_integration.js:MAX_TICKS_PER_PACKET'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // On regarde ce que l'app compte comme coups de rame.
        const counted = [];
        const origNote = sim.ctx.noteStroke;
        sim.ctx.noteStroke = function (count, gap) { counted.push(count); return origNote.call(this, count, gap); };

        const frames = erg.ergSession({ seconds: 4, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');

        // Dix coups d'un coup : la machine a perdu des trames, l'animation
        // ne doit pas en compter dix.
        sim.pushFrame(frame({ spm: 30, strokes: 11, distance: 12, pace: 150, watts: 180, cals: 1, elapsed: 3 }));
        await sim.advance(100);
        t.eq(counted.length, 1, 'the animation was told about the strokes');
        t.eq(counted[0], 3, 'but never more than three at a time');

        // Deux coups d'un coup : la, ils comptent.
        sim.pushFrame(frame({ spm: 30, strokes: 13, distance: 15, pace: 150, watts: 180, cals: 1, elapsed: 4 }));
        await sim.advance(100);
        t.eq(counted.length, 2, 'the next packet was counted too');
        t.eq(counted[1], 2, 'and both strokes were kept');
      }
    },
    {
      name: 'session/without-a-heart-rate-strap',
      covers: ['app/ftms_integration.js:recordSample', 'app/ftms_integration.js:avg'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 5 });
        t.eq(sim.text('heartrate'), '-', 'the screen says there is no heart rate');
        const samples = sessionOf(sim).samples;
        t.check(samples.length > 0, 'the session has samples');
        t.check(samples.every((s) => s.hr === null), 'and none of them has a heart rate');

        const payload = sim.ctx.FtmsInternals.buildPayload();
        t.eq(payload.summary.avgHr, null, 'the summary has no average heart rate');
        t.check(payload.samples.every((s) => s[5] === null), 'and no sample carries one');
      }
    },
    {
      name: 'session/with-a-heart-rate-strap',
      covers: ['app/ftms_integration.js:recordSample', 'app/ftms_integration.js:avg'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 5, hr: 142 });
        t.eq(sim.text('heartrate'), '142', 'the screen shows the heart rate');
        const samples = sessionOf(sim).samples;
        t.check(samples.every((s) => s.hr === 142), 'every sample carries it');

        const payload = sim.ctx.FtmsInternals.buildPayload();
        t.eq(payload.summary.avgHr, 142, 'and the summary averages it');
      }
    },
    {
      name: 'session/a-machine-pace-of-0xffff-is-not-a-pace',
      covers: ['app/ftms_integration.js:updatePace', 'app/ftms_integration.js:currentPace',
               'app/ftms_integration.js:MACHINE_PACE_MAX'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // 0xFFFF : la machine n'a pas d'allure a donner.
        const noPace = (at) => {
          const f = frame({ spm: 24, strokes: at, distance: 3 * (at + 1), pace: 0, watts: 150, cals: 0, elapsed: at });
          f.bytes[9] = 255; f.bytes[8] = 255;
          f.csv = f.bytes.join(',');
          return f;
        };
        sim.pushFrame(noPace(0));
        await sim.advance(100);
        sim.pushFrame(noPace(1));
        await sim.advance(100);
        sim.pushFrame(noPace(2));
        await sim.advance(100);

        t.eq(sim.phase(), 'ACTIVE', 'the session is running all the same');
        t.eq(sessionOf(sim).machinePace, 0, 'the machine pace was not taken');
        t.eq(sim.text('pace'), '--:--', 'the screen has no pace to show');
        const payload = sim.ctx.FtmsInternals.buildPayload();
        t.eq(payload.summary.avgPace, null, 'and the summary has no average pace');
        t.check(payload.samples.every((s) => s[6] === null), 'nor does any sample');
        t.check(Number(sim.text('distance')) > 0, 'but the distance is still there');
      }
    },
    {
      name: 'session/samples-are-at-most-one-per-second',
      covers: ['app/ftms_integration.js:recordSample', 'app/ftms_integration.js:SAMPLE_MIN_INTERVAL_S'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // Le rameur parle vite : cinq trames par seconde.
        const frames = erg.ergSession({ seconds: 4, intervalMs: 200 });
        await sim.row(frames);
        const samples = sessionOf(sim).samples;
        t.check(samples.length >= 3, 'the session has samples (' + samples.length + ')');
        t.check(samples.length <= 5, 'but not one per frame (' + samples.length + ' for 21 frames)');
        for (let i = 1; i < samples.length; i++) {
          t.check(samples[i].time - samples[i - 1].time >= 1, 'the samples are at least a second apart');
        }
      }
    },
    {
      name: 'session/the-sample-list-stops-at-the-cap',
      covers: ['app/ftms_integration.js:recordSample', 'app/ftms_integration.js:MAX_SAMPLES'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 3, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');

        // Le plafond est a quatre heures de rame : on ne l'atteint pas en
        // reeling, on le remplit donc directement dans la memoire de la
        // seance.
        const cap = sim.ctx.FtmsInternals.MAX_SAMPLES;
        const session = sessionOf(sim);
        const last = session.samples[session.samples.length - 1];
        while (session.samples.length < cap) {
          session.samples.push({ time: last.time, distance: last.distance, strokes: last.strokes,
                                 spm: last.spm, watts: last.watts, hr: null, pace: last.pace });
        }
        t.eq(session.samples.length, cap, 'the session is full of samples');
        t.eq(session.droppedSamples, 0, 'and nothing was dropped yet');

        // Plus d'une seconde apres la trame precedente : sinon l'app ne
        // prend meme pas d'echantillon.
        await sim.advance(1100);
        sim.pushFrame(frame({ spm: 24, strokes: 2, distance: 7, pace: 150, watts: 150, cals: 0, elapsed: 3 }));
        await sim.advance(100);
        t.eq(session.samples.length, cap, 'the list does not grow past the cap');
        t.eq(session.droppedSamples, 1, 'and the sample that did not fit is counted');
      }
    },
    {
      name: 'session/the-payload-has-the-shape-the-server-reads',
      covers: ['app/ftms_integration.js:buildPayload', 'app/ftms_integration.js:avg',
               'app/ftms_integration.js:roundOrNull'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 6 });
        const payload = sim.ctx.FtmsInternals.buildPayload();

        t.eq(payload.version, 1, 'the payload says which version it is');
        t.eq(Object.keys(payload.summary).sort().join(','),
             'avgHr,avgPace,avgSpm,avgWatts,calories,distance,duration,strokes',
             'the summary holds exactly the measures the server reads');
        t.check(payload.summary.duration > 0, 'the session lasted something');
        t.check(payload.summary.distance > 0, 'and went somewhere');
        t.check(typeof payload.summary.avgSpm === 'number', 'the average cadence is a number');
        t.check(typeof payload.summary.avgPace === 'number', 'the average pace is a number');
        t.check(typeof payload.summary.avgWatts === 'number', 'the average power is a number');
        t.eq(payload.summary.avgHr, null, 'there is no heart rate without a strap');

        t.check(payload.samples.length > 0, 'the payload carries the samples');
        t.eq(payload.samples[0].length, 7, 'a sample is time, distance, strokes, spm, watts, hr, pace');
        t.check(payload.samples.every((s) => Array.isArray(s) && s.length === 7), 'every sample has seven numbers');
        t.check(payload.samples.every((s) => s.every((v) => v === null || (typeof v === 'number' && isFinite(v)))),
                 'and no NaN in them');
        t.eq(payload.samples[0][1], 0, 'the first sample is at zero metres');
        t.eq(payload.samples[0][0], 0, 'and at zero seconds');
      }
    },
    {
      name: 'session/the-workout-tag-is-what-the-phone-looks-for',
      covers: ['app/ftms_integration.js:workoutTag', 'app/ftms_integration.js:randomHex'],
      async run(t) {
        const sim = await t.boot();

        const tag = sim.ctx.FtmsInternals.workoutTag();
        t.check(tag.indexOf('workout_') === 0, 'the tag starts with workout_ (' + tag + ')');
        t.match(tag, /^workout_\d{14}_[0-9a-f]{12}$/, 'the tag is the date and a random tail');
        const other = sim.ctx.FtmsInternals.workoutTag();
        t.ne(other, tag, 'two tags are never the same');
        t.check(other.indexOf('workout_') === 0, 'and both start the same way');
      }
    },
    {
      name: 'session/saving-asks-the-app-before-it-empties-the-session',
      covers: ['app/ftms_integration.js:saveWorkout', 'app/ftms_integration.js:buildPayload',
               'app/controller.js:onBeforeSave', 'app/controller.js:onWorkoutSave'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 6 });

        // onBeforeSave doit voir la seance entiere : c'est la que la
        // table des splits et le score du run sont lus.
        let seenAtCall = null;
        const origBefore = sim.ctx.onBeforeSave;
        sim.ctx.onBeforeSave = function (payload) {
          seenAtCall = { samples: sessionOf(sim).samples.length, payload: payload.samples.length };
          return origBefore.call(this, payload);
        };

        sim.call('saveWorkout');
        t.eq(sim.text('ftmsBanner'), 'SAVING...', 'the app says it is saving');
        t.check(shown(sim, 'ftmsBanner'), 'and the banner is up');
        await sim.advance(800);

        t.check(seenAtCall !== null, 'onBeforeSave was called');
        t.check(seenAtCall.samples > 0, 'the session was still whole (' + seenAtCall.samples + ' samples)');
        t.eq(seenAtCall.payload, seenAtCall.samples, 'and the payload held them all');
        t.eq(sessionOf(sim).samples.length, 0, 'the session is empty afterwards');
        t.eq(sim.phase(), 'IDLE', 'and no session is running');

        const saved = sim.server.workoutsOf(USER);
        t.eq(saved.length, 1, 'the workout went to the server');
        t.check(saved[0].workout.indexOf('workout_') === 0, 'under a name the phone can find again');
        t.eq(saved[0].samples.length, seenAtCall.samples, 'with every sample');
        t.check(saved[0].summary.duration > 0, 'and the summary');
        t.check(!shown(sim, 'ftmsBanner'), 'the banner goes down when the save is done');
        t.eq(sim.ui().overlay, 'postWorkout', 'the app shows the workout card');
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'which says it was saved');
        t.eq(sim.text('pw-subtitle'), 'synced to your account', 'and where it went');
      }
    },
    {
      name: 'session/saving-twice-saves-twice',
      covers: ['app/ftms_integration.js:saveWorkout', 'app/ftms_integration.js:buildPayload'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 5 });
        const samples = sessionOf(sim).samples.length;
        t.check(samples > 0, 'the session has samples');

        sim.call('saveWorkout');
        await sim.advance(800);
        sim.call('saveWorkout');
        await sim.advance(800);

        const saved = sim.server.workoutsOf(USER);
        t.eq(saved.length, 2, 'two saves, two workouts on the server');
        t.eq(saved[0].samples.length, samples, 'the first one holds the session');
        t.eq(saved[1].samples.length, 0, 'the second one is empty');
        t.ne(saved[0].workout, saved[1].workout, 'and they have two names');
      }
    },
    {
      name: 'session/saving-without-a-network-goes-to-the-phone',
      covers: ['app/ftms_integration.js:saveWorkout', 'app/controller.js:onWorkoutSave',
               'capacitor/bridge.src.js:saveData'],
      async run(t) {
        const sim = await t.boot();
        // Pas de compte : le workout ne peut pas aller au serveur.
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 5 });
        sim.call('saveWorkout');
        await sim.advance(2000);

        const keys = [...sim.native._prefs.keys()].filter((k) => k.indexOf('workout_') === 0);
        t.eq(keys.length, 1, 'the workout is kept on the phone');
        t.eq(sim.ui().overlay, 'postWorkout', 'and the app says the workout ended');
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'as a saved workout');
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'that will go up later');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'nothing was sent anywhere');
      }
    },
    {
      name: 'session/after-a-save-a-stroke-on-home-starts-nothing-and-row-again-has-a-watchdog',
      covers: ['app/ftms_integration.js:saveWorkout', 'app/ftms_integration.js:startFtmsWatchdog',
        'app/controller.js:canStartSession', 'app/controller.js:onFtmsSessionStart',
        'app/ftms_integration.js:tickInactivity'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 4 });
        t.eq(sim.phase(), 'ACTIVE', 'the session is running');

        await sim.save();
        t.eq(sim.ui().overlay, 'postWorkout', 'the workout card is up');
        t.eq(sim.phase(), 'IDLE', 'and the session is over');
        t.eq(sim.ui().connected, true, 'the BLE link is still up');

        sim.click('#pw-workouts-btn');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'home', 'the rower is back home');
        t.eq(sim.ui().connected, true, 'with the rower still connected');

        // A stroke on the home screen must not start a phantom session.
        sim.pushFrame(frame({ spm: 24, strokes: 60, distance: 400, pace: 150, watts: 150, cals: 5, elapsed: 60 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'IDLE', 'a stroke on the home screen starts no session');
        t.eq(sim.ui().screen, 'home', 'and does not move the screen');

        // ROW AGAIN: back to the menu, and the new session gets its watchdog.
        t.check(sim.visible('tbar-row-btn'), 'ROW AGAIN is offered while connected');
        sim.click('#tbar-row-btn');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'ready', 'ROW AGAIN returns to the start menu');
        t.eq(sim.phase(), 'IDLE', 'no session until the first stroke');

        sim.pushFrame(frame({ spm: 26, strokes: 61, distance: 430, pace: 150, watts: 160, cals: 5, elapsed: 61 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the first stroke starts the session');
        t.eq(sim.ui().screen, 'rowing', 'on the rowing screen');

        await sim.advance(6000);
        t.eq(sim.phase(), 'PAUSED', 'the silence pauses the new session');
        t.check(shown(sim, 'pauseDialog'), 'and the PAUSED dialog is up');
      }
    },
    {
      name: 'session/frames-can-come-through-the-url',
      covers: ['app/ftms_integration.js:ingestData', 'app/controller.js:hashchange'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 5, intervalMs: 1000 });

        // Un hash qui ne parle pas de donnees n'est pas lu.
        sim.ctx.location.hash = '#something=else';
        await sim.advance(100);
        t.eq(sim.phase(), 'IDLE', 'a hash that is not #data= is ignored');
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 0, 'and nothing was parsed');

        // Une trame dans le hash : le pont la lit et l'app demarre.
        sim.ctx.location.hash = '#data=' + encodeURIComponent(frames[0].csv);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the session starts from the hash');
        t.eq(sim.ui().screen, 'rowing', 'and the rower is on the water');
        t.eq(sim.text('distance'), '0', 'the distance starts at zero');

        // La meme chose, donnee a l'app directement.
        sim.ctx.ingestData('#data=' + encodeURIComponent(frames[2].csv));
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 2, 'the app read the frame under the prefix');
        t.check(Number(sim.text('distance')) > 0, 'and the distance moved on');
      }
    },
    {
      name: 'session/ten-minutes-on-the-water',
      covers: ['app/ftms_integration.js:recordSample', 'app/ftms_integration.js:sessionSeconds',
               'app/ftms_integration.js:buildPayload'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 600, intervalMs: 1000 });
        await sim.row(frames, { step: 100 });

        t.eq(sim.phase(), 'ACTIVE', 'the session is still running after ten minutes');
        const s = sessionOf(sim);
        t.check(s.samples.length > 590, 'the session took a sample every second (' + s.samples.length + ')');
        const distance = Number(sim.text('distance'));
        t.check(distance > 1900 && distance < 2000, 'the rower went about two kilometres (' + distance + ' m)');

        // L'horloge et la distance ne reculent jamais.
        let back = null;
        for (let i = 1; i < s.samples.length; i++) {
          if (s.samples[i].distance < s.samples[i - 1].distance) back = 'distance';
          if (s.samples[i].time < s.samples[i - 1].time) back = 'time';
        }
        t.eq(back, null, 'neither the distance nor the clock went back');

        const payload = sim.ctx.FtmsInternals.buildPayload();
        t.check(payload.summary.duration > 590, 'the session lasted about ten minutes (' + payload.summary.duration + ' s)');
        t.check(payload.summary.duration <= 605, 'and no more');
        t.check(payload.samples.length > 590, 'the payload holds them all');
      }
    },
    {
      name: 'session/a-session-with-no-distance',
      covers: ['app/ftms_integration.js:updatePace', 'app/ftms_integration.js:currentPace',
               'app/ftms_integration.js:buildPayload'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // Le rameur rame, mais la machine ne compte aucun metre.
        const still = [];
        for (let i = 0; i < 40; i++) {
          still.push(frame({ spm: 24, strokes: i, distance: 0, pace: 150, watts: 150, cals: 0, elapsed: i }, i));
        }
        await sim.row(still, { step: 100 });

        t.eq(sim.phase(), 'ACTIVE', 'the session is running');
        t.eq(sim.text('distance'), '0', 'the distance is zero');
        t.check(sim.text('pace') !== '--:--', 'the pace is still shown (' + sim.text('pace') + ')');
        t.check(!/NaN|Infinity/.test(sim.text('pace')), 'and it is a number a rower can read');

        const payload = sim.ctx.FtmsInternals.buildPayload();
        t.eq(payload.summary.distance, 0, 'the summary says zero metres');
        t.check(typeof payload.summary.avgPace === 'number', 'the average pace is a number');
        t.check(payload.samples.every((s) => s[1] === 0), 'every sample is at zero metres');
      }
    },
    {
      name: 'session/the-session-wakes-on-power-or-strokes-alone',
      covers: ['app/ftms_integration.js:isSessionStart', 'app/ftms_integration.js:isActive'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const hooks = watchHooks(sim);

        // Pas de cadence, mais de la puissance : la session demarre.
        sim.pushFrame(frame({ spm: 0, strokes: 0, distance: 0, pace: 0, watts: 150, cals: 0, elapsed: 0 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'IDLE', 'the stale first push is dropped by the bridge');
        sim.pushFrame(frame({ spm: 0, strokes: 0, distance: 0, pace: 0, watts: 150, cals: 0, elapsed: 1 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'power alone is enough to start the session');
        t.eq(hooks.start, 1, 'and the app was told');

        // Ni cadence ni puissance, mais un coup de rame de plus.
        await sim.advance(1100);
        sim.pushFrame(frame({ spm: 0, strokes: 1, distance: 0, pace: 0, watts: 0, cals: 0, elapsed: 3 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the session carries on');
        t.check(sessionOf(sim).samples.length >= 1, 'and the stroke was taken for activity');
      }
    },
    {
      name: 'session/a-quiet-frame-only-moves-the-distance',
      covers: ['app/ftms_integration.js:isActive', 'app/ftms_integration.js:updatePace'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 4 });
        const distance = Number(sim.text('distance'));
        const samples = sessionOf(sim).samples.length;

        // Ni cadence, ni puissance, ni coup de rame de plus : la seule
        // chose qui compte, c'est la distance.
        await sim.advance(1100);
        sim.pushFrame(frame({ spm: 0, strokes: 1, distance: 30, pace: 0, watts: 0, cals: 0, elapsed: 5 }));
        await sim.advance(100);
        t.eq(sessionOf(sim).samples.length, samples + 1, 'the distance alone is activity');
        t.check(Number(sim.text('distance')) > distance, 'and the rower went further');

        // La meme distance : plus rien ne bouge.
        const taken = sessionOf(sim).samples.length;
        sim.pushFrame(frame({ spm: 0, strokes: 1, distance: 30, pace: 0, watts: 0, cals: 0, elapsed: 6 }));
        await sim.advance(100);
        t.eq(sessionOf(sim).samples.length, taken, 'a frame that says nothing takes no sample');
      }
    },
    {
      name: 'session/a-quiet-frame-does-not-wake-the-pause',
      covers: ['app/ftms_integration.js:ingestData', 'app/ftms_integration.js:goActive'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const hooks = watchHooks(sim);

        await t.helpers.row(sim, { seconds: 4 });
        for (let i = 0; i < 14 && sim.phase() !== 'PAUSED'; i++) await sim.advance(500);
        t.eq(sim.phase(), 'PAUSED', 'the session is paused');

        // La machine continue de parler, mais le rameur ne rame pas : la
        // seance reste en pause.
        sim.pushFrame(frame({ spm: 0, strokes: 1, distance: 7, pace: 0, watts: 0, cals: 0, elapsed: 9 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'PAUSED', 'a frame that is not rowing does not wake the session');
        t.eq(hooks.resume, 0, 'and the app was not told it resumed');
        t.check(shown(sim, 'pauseDialog'), 'the PAUSED dialog is still up');
      }
    },
    {
      name: 'session/a-frame-that-is-not-text-at-all',
      covers: ['app/ftms_integration.js:parsePacket', 'app/ftms_integration.js:noteBadPacket'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const bad0 = sim.ctx.FtmsInternals.metrics.badPackets;
        // Un hote qui passe un nombre a la place de la trame.
        sim.ctx.ingestData(0);
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, bad0 + 1, 'a frame that is not text is refused');
        t.eq(sim.ctx.FtmsInternals.metrics.lastBadSample, '0', 'and the app remembers what it was');
        t.eq(sim.phase(), 'IDLE', 'nothing started');
      }
    },
    {
      name: 'session/the-workout-tag-carries-the-date',
      covers: ['app/ftms_integration.js:workoutTag'],
      async run(t) {
        // Le 2 janvier 2024 a 3 h 04 min 05 s, en heure locale.
        // Le boot avance l'horloge de deux secondes : on part de 3 h 04 min 03 s.
        const sim = await t.boot({ startMs: new Date(2024, 0, 2, 3, 4, 3).getTime() });
        const tag = sim.ctx.FtmsInternals.workoutTag();
        t.check(tag.indexOf('workout_20240102030405_') === 0, 'the tag carries when the session was rowed (' + tag + ')');
        t.match(tag, /^workout_20240102030405_[0-9a-f]{12}$/, 'and nothing but the random tail');
      }
    },
    {
      name: 'session/the-workout-tag-without-the-cryptographic-random',
      covers: ['app/ftms_integration.js:randomHex', 'app/ftms_integration.js:workoutTag'],
      async run(t) {
        const sim = await t.boot();
        // Un WebView sans crypto.getRandomValues : l'app a un repli.
        const real = sim.ctx.crypto;
        sim.ctx.crypto = undefined;
        const tag = sim.ctx.FtmsInternals.workoutTag();
        sim.ctx.crypto = real;
        t.match(tag, /^workout_\d{14}_[0-9a-f]{12}$/, 'the tag still has the right shape (' + tag + ')');
      }
    },
    {
      name: 'session/saving-without-the-controller-hooks',
      covers: ['app/ftms_integration.js:saveWorkout', 'app/ftms_integration.js:notifyComplete'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });

        // Ce que la carte de fin de seance recoit.
        let extra = null;
        const orig = sim.ctx.onWorkoutComplete;
        sim.ctx.onWorkoutComplete = function (savedState, e) {
          extra = e;
          return orig.call(this, savedState, e);
        };

        // Une page qui n'a pas les crochets du controleur : l'app garde
        // quand meme la fin de la seance.
        sim.ctx.onBeforeSave = undefined;
        sim.ctx.onWorkoutSave = undefined;
        sim.call('saveWorkout');
        await sim.advance(300);
        t.eq(sim.ui().overlay, 'postWorkout', 'the app still ends the workout');
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'and says it was saved');
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login', 'on the phone');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'nothing was sent to the server');
        t.check(extra !== null, 'the app was told the workout ended');
        t.eq(extra.splitsTable, null, 'with no splits table');
        t.eq(extra.coachingSummary, null, 'and no coaching summary');
        t.eq(extra.runScore, null, 'and no run score');
      }
    },
    {
      name: 'session/the-pace-goes-away-when-the-rower-is-gone',
      covers: ['app/ftms_integration.js:tickInactivity'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        await t.helpers.row(sim, { seconds: 4 });
        const spmBefore = sim.text('spm');

        // Le chien de garde bat toutes les 500 ms : on trouve une de ses
        // tapes en regardant l'affichage decroitre.
        let tick = null;
        for (let i = 0; i < 2000 && tick === null; i++) {
          await sim.advance(1);
          if (sim.text('spm') !== spmBefore) tick = sim.clock.now();
        }
        t.check(tick !== null, 'the display starts to decay in the silence');

        // Une trame exactement sur une tape du chien de garde : la tape
        // d'apres tombera pile cinq secondes plus tard, et la cadence
        // sera tombee a zero.
        await sim.advance(500);
        const distance = Number(sim.text('distance')) + 20;
        sim.pushFrame(frame({ spm: 24, strokes: 9, distance: distance, pace: 150, watts: 150, cals: 0, elapsed: 9 }));
        await sim.advance(1);

        let noPace = false;
        for (let i = 0; i < 6000 && !noPace; i++) {
          await sim.advance(1);
          if (sim.text('pace') === '--:--') noPace = true;
        }
        t.check(noPace, 'the pace goes away when the silence reaches the timeout');
        t.eq(sim.phase(), 'ACTIVE', 'and the session is still running');
        t.eq(sim.text('spm'), '0', 'the cadence has fallen to zero');
      }
    },
    {
      name: 'session/the-pace-slows-out-in-the-silence-instead-of-running-away',
      covers: ['app/ftms_integration.js:tickInactivity'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 4 });
        const startPace = sim.text('pace');
        let worst = 0;
        let seenDecay = false;
        for (let i = 0; i < 5000; i++) {
          await sim.advance(1);
          const txt = sim.text('pace');
          if (txt === '--:--') break;
          if (txt !== startPace) seenDecay = true;
          const m = /^(\d+):(\d+)$/.exec(txt || '');
          if (m) worst = Math.max(worst, Number(m[1]) * 60 + Number(m[2]));
        }
        t.check(seenDecay, 'the displayed pace moves while the rower is quiet');
        t.check(worst <= 600, 'it never climbs past ten minutes per 500 m (' + worst + ' s)');
      }
    },
    {
      name: 'session/the-debug-build-keeps-a-log',
      covers: ['app/ftms_integration.js:dbg'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true', startMs: new Date(2024, 0, 2, 3, 0, 0).getTime() });
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);

        // Le journal est ecrit dans le coin de l'ecran, des la connexion.
        const log = sim.document.body.children
          .filter((c) => /position:\s*fixed/.test(String(c.style.cssText || ''))).pop();
        t.check(!!log, 'the debug build writes a log');

        const csv = erg.ergSession({ seconds: 1, intervalMs: 1000 })[0].csv;
        sim.ctx.ingestData(csv);
        await sim.advance(10);
        t.includes(log.textContent, 'pkt spm=', 'that says what came in');
        t.match(log.textContent, /\[00:0\d\]/, 'and when it came');

        // Le journal ne grossit pas sans fin.
        for (let i = 1; i <= 40; i++) {
          sim.ctx.ingestData(frame({ spm: 24, strokes: i, distance: i, pace: 150, watts: 150, cals: 0, elapsed: i }).csv);
        }
        await sim.advance(10);
        t.check(log.children.length <= 30, 'the log keeps its thirty last lines (' + log.children.length + ')');
      }
    },

    {
      name: 'session/the-clock-and-the-distance-never-go-back',
      covers: ['app/ftms_integration.js:sessionSeconds', 'app/ftms_integration.js:totalDistance'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // Une seance avec tout ce qui peut faire bouger le compteur :
        // une pause, un reset de la machine, une reprise.
        await t.helpers.row(sim, { seconds: 5 });
        for (let i = 0; i < 14 && sim.phase() !== 'PAUSED'; i++) await sim.advance(500);
        t.eq(sim.phase(), 'PAUSED', 'the session paused');
        await sim.advance(3000);
        sim.pushFrame(frame({ spm: 24, strokes: 0, distance: 0, pace: 150, watts: 150, cals: 0, elapsed: 9 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'the rower is back');
        await t.helpers.row(sim, { seconds: 4 });

        const track = sim.track;
        let back = null;
        for (let i = 1; i < track.length; i++) {
          if (track[i].distance < track[i - 1].distance) back = 'distance';
          if (track[i].elapsed < track[i - 1].elapsed) back = 'clock';
        }
        t.eq(back, null, 'neither the water nor the clock went back');
        t.check(track.length > 100, 'the scene was drawn all the while (' + track.length + ' pictures)');
      }
    }
  ]
};
