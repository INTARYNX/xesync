'use strict';
// =====================================================================
// dev/sim/scenarios/capture.js - la capture d'une seance, et le mode
// debug.
//
// La capture (capture.js) est la boite noire d'une seance : ce que le
// rameur a dit, quand il l'a dit, et ce que l'app a fait avec. Un build
// de capture (config.js: captureSession) l'allume ; le reste du temps
// elle dort.
//
// Ici, tout passe par la vraie application : le build de capture est
// le vrai (config.js), les morceaux partent par la vraie API
// (Api.logCapture), le serveur est celui du simulateur (le SQL de
// pgsql/xesync_schema.sql), et le mode debug est le vrai DebugSim
// (debug_sim.js) qui parle par la vraie porte du pont.
//
//   node dev/sim/run.js --file=capture.js
// =====================================================================

const { USER, PASSWORD } = require('../helpers');
const erg = require('../erg');

const CAP = '/rpc/log_capture';     // la route des morceaux de capture
const PING = '/';                   // la route que la capture poke pour savoir si le serveur est la

// -- les petits outils -------------------------------------------------

// Le build de capture : la meme application, avec capture.js allume.
function captureBuild(t, opts) {
  const o = Object.assign({}, opts || {});
  o.config = Object.assign({ captureSession: true }, o.config || {});
  return t.boot(o);
}

// Tout ce que le serveur a recu d'une capture : les morceaux, et les
// enregistrements qu'ils portent.
function got(sim) {
  const frames = [];
  const events = [];
  const chunks = sim.server.captures();
  for (const c of chunks) {
    for (const f of c.chunk.frames) frames.push(f);
    for (const e of c.chunk.events) events.push(e);
  }
  return { frames, events, chunks };
}

// Les enregistrements d'un seul nom.
function named(sim, name) {
  return got(sim).events.filter((e) => e[1] === name);
}

// Les morceaux, dans l'ordre ou le serveur les a recus.
function seqs(sim) {
  return sim.server.captures().map((c) => c.key.split('/').pop());
}

// Le morceau qui porte une trame donnee.
function pieceWith(sim, csv) {
  return sim.server.captures().filter((c) => c.chunk.frames.some((f) => f[1] === csv))[0];
}

// Quand le morceau a ete cut, en ms d'horloge : t0 du morceau + l'instant
// de l'enregistrement.
function atOf(sim, record) {
  return sim.server.captures()[0].chunk.t0 + record[0];
}

// Une trame faite main : le simulateur sait faire les frames d'erg,
// mais pas une trame de 19 octets ni une trame de 25.
function frame(fields, bytes) {
  const b = bytes || erg.encodeFrame(fields);
  return { at: 0, fields: fields || {}, bytes: b, csv: b.join(',') };
}

// La distance que porte une trame, lue comme l'app la lit.
function distanceOf(csv) {
  const b = String(csv).split(',').map((s) => parseInt(s, 10));
  return b[6] * 255 + b[5];
}

// La cadence que porte une trame (l'app la lit avec un facteur 0.5).
function spmOf(csv) {
  const b = String(csv).split(',').map((s) => parseInt(s, 10));
  return b[2] * 0.5;
}

// L'horloge du rameur, en secondes, telle qu'il l'inscrit dans la trame.
function elapsedOf(csv) {
  const b = String(csv).split(',').map((s) => parseInt(s, 10));
  return b[19] * 255 + b[18];
}

// Re-armer la capture de l'app avec une autre configuration. C'est le
// meme module que l'app charge (capture.js), vu depuis sa propre fenetre.
function rearm(sim, opts) {
  sim.ctx.Capture.init(Object.assign({
    // Par defaut, la vraie porte de l'app : Api.logCapture.
    upload: (id, seq, body) => sim.ctx.Api.logCapture(sim.ui().token, id, seq, body),
    now: () => sim.clock.now(),
    setTimer: (fn, ms) => sim.ctx.setTimeout(fn, ms),
    clearTimer: (id) => sim.ctx.clearTimeout(id)
  }, opts || {}));
}

// En mode debug, l'app se branche sur un rameur imaginaire : le scan et
// la connexion sont faits par l'app elle-meme.
async function debugConnect(sim) {
  sim.call('startScan');
  await sim.advance(1400);
  sim.click('#device-list .device-item');
  await sim.advance(900);
}

// -- les scenarios -----------------------------------------------------

module.exports = {
  group: 'capture',
  scenarios: [
    // =================================================================
    // Le build de capture
    // =================================================================
    {
      name: 'capture/a-normal-build-records-nothing',
      covers: ['app/controller.js:startCapture', 'app/capture.js:frame', 'app/capture.js:status'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 3 });

        t.eq(sim.phase(), 'ACTIVE', 'the session runs');
        t.eq(sim.ctx.Capture.status().on, false, 'but the capture is off');
        t.eq(sim.ctx.Capture.status().frames, 0, 'nothing was recorded');
        t.eq(sim.text('capture-badge'), null, 'and there is no badge on the screen');
        t.check(!sim.has('#capture-badge'), 'the badge was never even created');
        t.eq(sim.server.captures().length, 0, 'the server got no capture');
        t.eq(sim.errors.length, 0, 'and nothing went wrong');
      }
    },
    {
      name: 'capture/the-badge-says-what-the-capture-is-doing',
      covers: ['app/view.js:setCaptureBadge', 'app/capture.js:status', 'app/capture.js:notify'],
      async run(t) {
        const sim = await captureBuild(t);
        const badge = sim.document.getElementById('capture-badge');
        t.check(!!badge, 'the badge is on the screen');
        t.eq(badge.textContent, 'REC \u00b7 server OK \u00b7 0 frames \u00b7 sent 0',
             'it says the build is recording and the server answered');
        t.eq(badge.className, 'ok', 'and that all is well');

        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 3 });
        await sim.advance(6000);

        const st = sim.ctx.Capture.status();
        t.check(st.frames > 0, 'the capture counted the frames (' + st.frames + ')');
        t.check(st.sent > 0, 'and what the server took (' + st.sent + ')');
        t.match(sim.text('capture-badge'), /^REC \u00b7 server OK \u00b7 \d+ frames \u00b7 sent \d+$/,
                'the badge shows the counts');
        t.eq(sim.document.getElementById('capture-badge').className, 'ok', 'and it is still green');
      }
    },

    {
      name: 'capture/what-the-phone-had-kept-is-in-the-boot',
      covers: ['app/controller.js:storageSnapshot'],
      async run(t) {
        const sim = await captureBuild(t, {
          setup: (w) => {
            w.localStorage.setItem('xesync_last_device',
              JSON.stringify({ id: 'AA:BB:CC:DD:EE:FF', name: 'XEBEX Air' }));
            w.localStorage.setItem('xesync.capture.queue', '[]');
          }
        });
        await t.helpers.loggedIn(sim);
        await sim.advance(6000);

        const boot = named(sim, 'boot');
        t.eq(boot.length, 1, 'the boot is recorded');
        t.eq(boot[0][2].storage['xesync_last_device'],
             JSON.stringify({ id: 'AA:BB:CC:DD:EE:FF', name: 'XEBEX Air' }),
             'what the phone had kept is in it');
        t.eq(boot[0][2].storage['xesync.capture.queue'], undefined,
             'but never the queue of the capture itself');
      }
    },
    {
      name: 'capture/the-capture-opens-at-the-launch',
      covers: ['app/controller.js:startCapture', 'app/capture.js:open', 'app/capture.js:newId'],
      async run(t) {
        const sim = await captureBuild(t, { startMs: 1700000000000 });
        const st = sim.ctx.Capture.status();
        t.check(/^cap_\d{14}_[a-z0-9]{4}$/.test(st.id), 'the capture has an id of its own (' + st.id + ')');

        await t.helpers.loggedIn(sim);
        await sim.advance(6000);

        const boot = named(sim, 'boot');
        t.eq(boot.length, 1, 'the boot is recorded');
        t.eq(boot[0][0], 0, 'and it is the first thing the capture holds');
        t.eq(boot[0][2].screen, 'login', 'it says what screen the app was on');
        t.eq(boot[0][2].online, true, 'whether the phone had the network');
        t.eq(boot[0][2].visible, 'visible', 'and whether the app was in front');
        t.check(boot[0][2].storage && typeof boot[0][2].storage === 'object', 'and what the phone had kept');

        // Le morceau dit quand la capture s'est ouverte : c'est ce que le
        // rejeu met sur l'horloge.
        const chunk = sim.server.captures()[0].chunk;
        t.eq(chunk.t0, 1700000000000, 'the chunk says when the capture opened');
        t.eq(chunk.capture, st.id, 'and which capture it belongs to');
        t.eq(chunk.seq, 0, 'it is the first piece');
      }
    },
    {
      name: 'capture/the-meta-tells-a-replay-what-it-has-to-reproduce',
      covers: ['app/controller.js:captureMeta', 'app/capture.js:open', 'app/capture.js:cut'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await sim.advance(6000);

        const chunks = sim.server.captures();
        t.check(chunks.length >= 2, 'the capture went out in more than one piece (' + chunks.length + ')');
        const meta = chunks[0].chunk.meta;
        t.check(!!meta, 'the first piece carries what a replay needs');
        t.eq(meta.appVersion, sim.ctx.XESYNC_CONFIG.appVersion, 'the build');
        t.eq(meta.renderMode, sim.ctx.XESYNC_CONFIG.renderMode, 'the renderer');
        t.eq(meta.apiBaseUrl, sim.ctx.XESYNC_CONFIG.apiBaseUrl, 'the server the app is logged in to');
        t.eq(meta.userAgent, 'xesync-sim', 'the phone');
        t.eq(meta.screen.w, 904, 'the size of the screen');
        t.eq(meta.screen.h, 406, 'in both directions');
        t.eq(meta.screen.dpr, 1, 'and its density');
        t.check(typeof meta.tzOffsetMin === 'number', 'the clock zone is there (' + meta.tzOffsetMin + ')');
        t.eq(meta.gameMode, undefined,
             'but the mode is not: it is not known yet when the capture opens');

        for (const c of chunks.slice(1)) {
          t.eq(c.chunk.meta, undefined, 'the other pieces carry no meta (' + c.key + ')');
        }
      }
    },
    {
      name: 'capture/every-frame-the-app-sees-is-recorded-as-it-arrives',
      covers: ['app/controller.js:onFtmsData', 'app/capture.js:frame', 'app/capture.js:push'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 4, intervalMs: 1000 });
        for (const f of frames) { sim.pushFrame(f); await sim.advance(100); }
        await sim.advance(6000);

        const g = got(sim);
        const live = g.frames.filter((f) => f.length === 2);
        t.eq(live.length, frames.length - 1, 'every frame the app saw is in the capture');
        for (let i = 0; i < live.length; i++) {
          t.eq(live[i][1], frames[i + 1].csv, 'the frame is recorded as it came (' + i + ')');
        }
        let last = -1;
        for (const f of g.frames) {
          t.check(f[0] > last, 'the instants grow (' + f[0] + ' after ' + last + ')');
          last = f[0];
        }
        t.eq(sim.ctx.Capture.status().frames, frames.length, 'and the capture counted them all');
      }
    },
    {
      name: 'capture/the-frame-the-bridge-dropped-is-recorded-all-the-same',
      covers: ['capacitor/bridge.src.js:noteDropped', 'app/capture.js:frame'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const stale = erg.encodeFrame({ spm: 26, strokes: 180, distance: 420, pace: 150, watts: 140, cals: 0, hr: null, elapsed: 900 });
        sim.pushFrame(frame({ spm: 26 }, stale));
        await sim.advance(100);
        t.eq(sim.phase(), 'IDLE', 'the app did not start a session on it');

        await sim.advance(6000);
        const first = got(sim).frames.filter((f) => f[2] === 'first');
        t.eq(first.length, 1, 'the capture holds the frame the bridge dropped');
        t.eq(first[0][1], stale.join(','), 'with what it carried');
        t.check(first[0][0] >= 0, 'and when it arrived');
      }
    },
    {
      name: 'capture/a-duplicate-is-recorded-as-an-instant-and-nothing-else',
      covers: ['capacitor/bridge.src.js:onFtmsFrame', 'app/capture.js:frame'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const live = erg.encodeFrame({ spm: 24, strokes: 4, distance: 10, pace: 150, watts: 150, cals: 1, hr: null, elapsed: 2 });
        const other = erg.encodeFrame({ spm: 26, strokes: 5, distance: 12, pace: 150, watts: 160, cals: 1, hr: null, elapsed: 3 });
        sim.pushFrame(frame({ spm: 24 }, live));       // la premiere, stale
        await sim.advance(100);
        sim.pushFrame(frame({ spm: 24 }, live));       // la meme, encore
        await sim.advance(100);
        sim.pushFrame(frame({ spm: 26 }, other));      // une autre, enfin
        await sim.advance(100);

        t.eq(sim.ctx.FtmsInternals.metrics.packets, 1, 'the app read one frame');
        await sim.advance(6000);
        const g = got(sim);
        const dup = g.frames.filter((f) => f[2] === 'dup');
        t.eq(dup.length, 1, 'the copy is in the capture');
        t.eq(dup[0][1], null, 'and it carries no content of its own');
        t.check(dup[0][0] > 0, 'only the instant it arrived');
        const kept = g.frames.filter((f) => f.length === 2);
        t.eq(kept.length, 1, 'the frame that was kept is recorded as it came');
        t.eq(kept[0][1], other.join(','), 'with its own bytes');
      }
    },
    {
      name: 'capture/a-frame-the-app-could-not-read-is-kept-all-the-same',
      covers: ['app/controller.js:onFtmsData', 'app/ftms_integration.js:parsePacket', 'app/capture.js:frame'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const good = erg.encodeFrame({ spm: 24, strokes: 4, distance: 10, pace: 150, watts: 150, cals: 1, hr: null, elapsed: 2 });
        sim.pushFrame(frame({ spm: 24 }, good));           // la premiere, jetee
        await sim.advance(100);
        const short = good.slice(0, 19);                    // 19 octets : trop court
        sim.pushFrame(frame({ spm: 24 }, short));
        await sim.advance(100);
        const long = good.concat([0, 0, 0, 0, 0]);          // 25 octets : trop long
        sim.pushFrame(frame({ spm: 24 }, long));
        await sim.advance(100);

        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, 1, 'the app could not read the short one');
        t.eq(sim.ctx.FtmsInternals.metrics.lastBadSample, short.join(','), 'and it kept it to show');
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 1, 'but it read the long one');
        t.eq(sim.phase(), 'ACTIVE', 'and that one started the session');

        await sim.advance(6000);
        const g = got(sim);
        const kept = g.frames.filter((f) => f.length === 2).map((f) => f[1]);
        t.eq(kept.length, 2, 'the capture kept both');
        t.eq(kept[0], short.join(','), 'the short one as it came');
        t.eq(kept[1], long.join(','), 'and the long one');
      }
    },
    {
      name: 'capture/the-taps-and-the-screens-are-recorded',
      covers: ['app/controller.js:observeApp', 'app/controller.js:tapSummary', 'app/controller.js:selectorOf'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await sim.advance(6000);

        const taps = named(sim, 'tap');
        t.eq(taps.length, 1, 'the tap on the device is recorded');
        t.match(taps[0][2].path, /^#device-list/, 'it says where it was');
        t.includes(taps[0][2].text, 'XEBEX Air', 'and what it said');
        t.check(taps[0][2].x === null || typeof taps[0][2].x === 'number', 'and where it was touched');

        const screens = named(sim, 'screen');
        t.check(screens.length >= 1, 'the screens are recorded');
        t.eq(screens[0][2].via, 'goScreen', 'it says how the app got there');
        t.check(screens.some((s) => s[2].screen === 'scan'), 'the scan screen is one of them');
        t.check(screens.some((s) => s[2].screen === 'home'), 'and so is the home screen');
        t.check(screens.every((s) => typeof s[2].overlay === 'string' || s[2].overlay === null),
                'each of them says what overlay was up');
      }
    },
    {
      name: 'capture/what-the-server-answered-is-recorded-but-not-what-it-said',
      covers: ['app/controller.js:observeApp', 'app/api.js:login'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await sim.advance(6000);

        const api = named(sim, 'api');
        const login = api.filter((e) => e[2].name === 'login');
        t.eq(login.length, 1, 'the login is recorded');
        t.eq(login[0][2].status, 'success', 'it says how it went');
        t.eq(login[0][2].user, USER, 'and whose account it was');
        t.check(typeof login[0][2].ms === 'number', 'and how long it took');
        t.eq(login[0][2].token, undefined, 'but never the token itself');
        t.eq(login[0][2].password, undefined, 'nor the password');
        for (const e of api) {
          t.check(e[2].name !== 'logCapture', 'the capture does not watch itself (' + e[2].name + ')');
        }
      }
    },
    {
      name: 'capture/the-capture-never-holds-the-session-token',
      covers: ['app/controller.js:startCapture', 'invariants.js:token'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 3 });
        await sim.advance(6000);

        const token = sim.ui().token;
        t.check(!!token, 'the app has a session');
        const text = JSON.stringify(sim.server.captures());
        t.eq(text.indexOf(token), -1, 'the token is nowhere in what the server got');
        const onPhone = JSON.stringify([...sim.native._prefs.entries()]);
        t.check(onPhone.indexOf(token) !== -1, 'the token is on the phone, in the native store');
        const inLocal = JSON.stringify([...sim.localStorage._data.entries()]);
        t.eq(inLocal.indexOf(token), -1, 'but not in what the browser keeps');
      }
    },
    {
      name: 'capture/the-password-is-not-in-the-capture',
      covers: ['app/controller.js:observeApp', 'app/controller.js:storageSnapshot'],
      async run(t) {
        const sim = await captureBuild(t);
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        await sim.advance(6000);

        const text = JSON.stringify(sim.server.captures());
        t.eq(text.indexOf(PASSWORD), -1, 'the password is nowhere in what the server got');
        t.check(got(sim).events.length > 0, 'but the capture is not empty');
        const boot = named(sim, 'boot');
        t.eq(boot.length, 1, 'the boot event is there');
        t.eq(JSON.stringify(boot[0][2].storage).indexOf(PASSWORD), -1,
             'and the storage it took does not hold it either');
      }
    },
    {
      name: 'capture/the-start-the-pause-and-the-resume-are-recorded',
      covers: ['app/controller.js:onFtmsSessionStart', 'app/controller.js:onFtmsPause', 'app/controller.js:onFtmsResume'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 4 });
        t.eq(sim.phase(), 'ACTIVE', 'the session runs');

        let paused = false;
        for (let i = 0; i < 14 && !paused; i++) {
          await sim.advance(500);
          paused = sim.phase() === 'PAUSED';
        }
        t.check(paused, 'the session pauses when the rower goes quiet');

        const again = frame({ spm: 24, strokes: 9, distance: 21, pace: 150, watts: 150, cals: 2, hr: null, elapsed: 9 });
        sim.pushFrame(again);
        await sim.advance(100);
        t.eq(sim.phase(), 'ACTIVE', 'and a new frame takes the rower back');

        await sim.advance(6000);
        const start = named(sim, 'session_start');
        t.eq(start.length, 1, 'the start of the session is recorded');
        t.eq(start[0][2].gameMode, 'coached', 'it says how the rower was rowing');
        t.check(start[0][2].day && typeof start[0][2].day.key === 'string', 'and the course of the day');
        t.eq(named(sim, 'pause').length, 1, 'the pause is recorded');
        t.eq(named(sim, 'resume').length, 1, 'and so is the resume');
        t.check(named(sim, 'pause')[0][0] < named(sim, 'resume')[0][0], 'the pause comes first');
      }
    },
    {
      name: 'capture/an-error-the-app-throws-is-left-in-the-capture',
      covers: ['app/controller.js:startCapture', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 2 });

        sim.ctx.dispatchEvent({
          type: 'error', message: 'boom', filename: 'app.js', lineno: 42, colno: 7,
          error: { stack: 'Error: boom\n    at somewhere' }
        });
        await sim.advance(6000);

        const errs = named(sim, 'error');
        t.eq(errs.length, 1, 'the error is recorded');
        t.eq(errs[0][2].message, 'boom', 'it says what went wrong');
        t.eq(errs[0][2].source, 'app.js', 'and where');
        t.eq(errs[0][2].line, 42, 'the line');
        t.eq(errs[0][2].col, 7, 'the column');
        t.includes(errs[0][2].stack, 'at somewhere', 'and the stack');
        t.eq(sim.errors.length, 0, 'the app itself did not throw');
        t.check(sim.session().samples.length > 0, 'the session went on all the same');
      }
    },
    {
      name: 'capture/the-app-going-to-the-background-sends-what-it-has',
      covers: ['app/controller.js:startCapture', 'app/capture.js:flush', 'app/capture.js:cut'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await sim.advance(6000);
        const before = sim.server.captures().length;

        sim.document.visibilityState = 'hidden';
        sim.document.dispatchEvent({ type: 'visibilitychange' });
        await sim.advance(100);

        const vis = named(sim, 'visibility');
        t.eq(vis.length, 1, 'the change of visibility is recorded');
        t.eq(vis[0][2], 'hidden', 'it says which way it went');
        t.check(sim.server.captures().length > before, 'and what it held went out at once');
      }
    },
    {
      name: 'capture/the-network-going-up-and-down-is-recorded',
      covers: ['app/controller.js:startCapture', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        sim.ctx.dispatchEvent({ type: 'offline' });
        await sim.advance(100);
        sim.ctx.dispatchEvent({ type: 'online' });
        await sim.advance(6000);

        const net = named(sim, 'network');
        t.eq(net.length, 2, 'both are recorded');
        t.eq(net[0][2], 'offline', 'the first says the network went down');
        t.eq(net[1][2], 'online', 'the second says it came back');
      }
    },
    {
      name: 'capture/the-capture-is-not-closed-when-the-rower-leaves',
      covers: ['app/capture.js:end', 'app/controller.js:onLeaveRowing'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 3 });

        const before = sim.ctx.Capture.status().id;
        t.check(!!before, 'the capture has an id');
        await sim.exit();
        await sim.advance(6000);

        t.eq(sim.ctx.Capture.status().id, before, 'the capture is the same one after the rower left');
        t.check(named(sim, 'leave').length >= 1, 'the departure is recorded');
      }
    },
    {
      name: 'capture/a-workout-that-is-saved-is-recorded',
      covers: ['app/controller.js:onWorkoutSave', 'app/controller.js:onWorkoutComplete'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 4 });
        await sim.save();
        await sim.advance(6000);

        const saves = named(sim, 'save');
        t.eq(saves.length, 1, 'the save is recorded');
        t.match(saves[0][2].tag, /^workout_\d{14}_[0-9a-f]{12}$/, 'with the tag of the session');
        t.eq(sim.server.workoutsOf(USER).length, 1, 'and the workout went to the server');
      }
    },

    // =================================================================
    // Les morceaux
    // =================================================================
    {
      name: 'capture/the-pieces-go-out-in-order-one-at-a-time',
      covers: ['app/capture.js:drain', 'app/capture.js:cut', 'app/capture.js:remove'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);

        // Trois morceaux, un apres l'autre : le second attend que le
        // premier soit parti.
        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(100);
        sim.ctx.Capture.frame('b');
        sim.ctx.Capture.flush();
        await sim.advance(100);
        sim.ctx.Capture.frame('c');
        sim.ctx.Capture.flush();
        await sim.advance(100);

        const list = seqs(sim);
        t.check(list.length >= 3, 'the capture went out in several pieces (' + list.join(',') + ')');
        t.eq(list.slice(0, 3).join(','), '0,1,2', 'they go out in order');
        const pa = pieceWith(sim, 'a');
        const pb = pieceWith(sim, 'b');
        const pc = pieceWith(sim, 'c');
        t.check(!!pa && !!pb && !!pc, 'the three frames are on the server');
        t.check(pa.key < pb.key && pb.key < pc.key, 'each one in its own piece, in order');
      }
    },
    {
      name: 'capture/a-piece-is-cut-when-it-is-full',
      covers: ['app/capture.js:FLUSH_RECORDS', 'app/capture.js:push', 'app/capture.js:cut'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        // Le morceau du login est parti : le suivant part d'un morceau vide.
        await sim.advance(500);
        sim.ctx.Capture.flush();
        await sim.advance(200);
        const before = sim.server.captures().length;

        for (let i = 0; i < 199; i++) sim.ctx.Capture.frame('f' + i);
        await sim.advance(200);
        t.eq(sim.server.captures().length, before, 'a piece that is not full does not go out by itself');

        sim.ctx.Capture.frame('f199');
        await sim.advance(200);
        const chunks = sim.server.captures();
        t.eq(chunks.length, before + 1, 'the two hundredth record fills the piece and it goes');
        const cut = chunks[chunks.length - 1];
        t.eq(cut.chunk.frames.length, 200, 'and it holds two hundred records');
        t.eq(cut.chunk.frames[0][1], 'f0', 'the first of them');
        t.eq(cut.chunk.frames[199][1], 'f199', 'and the last');
      }
    },
    {
      name: 'capture/a-piece-is-cut-five-seconds-after-its-first-record',
      covers: ['app/capture.js:FLUSH_MS', 'app/capture.js:armCut'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await sim.advance(500);
        sim.ctx.Capture.flush();
        await sim.advance(200);
        const before = sim.server.captures().length;

        sim.ctx.Capture.frame('a');
        await sim.advance(4000);
        t.eq(sim.server.captures().length, before, 'four seconds is not enough');
        await sim.advance(1500);
        const chunks = sim.server.captures();
        t.check(chunks.length > before, 'five seconds is');
        const withA = chunks.filter((c) => c.chunk.frames.some((f) => f[1] === 'a'));
        t.eq(withA.length, 1, 'the frame that was waiting went out');
      }
    },
    {
      name: 'capture/every-record-carries-the-milliseconds-since-the-capture-opened',
      covers: ['app/capture.js:push', 'app/capture.js:open'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await sim.advance(500);
        // Une capture neuve : les instants repartent de zero.
        sim.ctx.Capture.end();
        await sim.advance(100);

        sim.ctx.Capture.frame('a');
        await sim.advance(250);
        sim.ctx.Capture.mark('pause');
        await sim.advance(750);
        sim.ctx.Capture.frame('b');
        sim.ctx.Capture.flush();
        await sim.advance(200);

        const chunk = pieceWith(sim, 'b');
        t.check(!!chunk, 'the piece is on the server');
        const f = chunk.chunk.frames;
        t.eq(f[0][0], 0, 'the first frame is at zero');
        t.eq(f[1][0], 1000, 'the second one a second later');
        const ev = chunk.chunk.events.filter((e) => e[1] === 'pause');
        t.eq(ev.length, 1, 'the pause is in the piece');
        t.eq(ev[0][0], 250, 'a quarter of a second after the first frame');
        t.eq(typeof chunk.chunk.t0, 'number', 'and the piece says when the capture opened');
      }
    },
    {
      name: 'capture/an-empty-capture-sends-nothing',
      covers: ['app/capture.js:cut', 'app/capture.js:holds', 'app/capture.js:flush'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await sim.advance(500);
        sim.ctx.Capture.flush();
        await sim.advance(200);
        const before = sim.server.captures().length;

        sim.ctx.Capture.flush();
        sim.ctx.Capture.end();
        await sim.advance(6000);

        t.eq(sim.server.captures().length, before, 'nothing went out');
        t.eq(sim.ctx.Capture.status().queued, 0, 'and nothing is waiting');
        t.eq(sim.ctx.Capture.status().frames, 0, 'the capture holds no frame');
      }
    },
    {
      name: 'capture/a-piece-that-cannot-go-out-stays-and-is-sent-again-unchanged',
      covers: ['app/capture.js:drain', 'app/capture.js:failed', 'app/capture.js:scheduleRetry', 'app/capture.js:RETRY_MS'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        sim.server.fault(CAP, { mode: 'network' });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(200);

        const before = sim.server.captures().length;
        const st = sim.ctx.Capture.status();
        t.eq(st.queued, 1, 'the piece stays');
        t.eq(st.sent, 0, 'nothing was sent');
        t.eq(st.lastError, 'Failed to fetch', 'and the badge says why');
        t.eq(st.server, 'down', 'the server is not there');
        t.eq(sim.server.captures().length, before, 'the server got nothing new');

        sim.server.clearFaults();
        await sim.advance(10000);
        const after = sim.ctx.Capture.status();
        t.eq(after.queued, 0, 'the piece is gone from the queue');
        t.eq(after.sent, 1, 'and the server took it');
        t.eq(after.server, 'ok', 'the server is there again');
        t.eq(sim.server.captures().length, before + 1, 'the server got it');
        const piece = pieceWith(sim, 'a');
        t.check(!!piece, 'the piece is on the server');
        t.eq(piece.chunk.frames[0][1], 'a', 'and it is the frame that was waiting');
      }
    },
    {
      name: 'capture/a-request-that-never-answers-is-given-up-on',
      covers: ['app/capture.js:UPLOAD_TIMEOUT_MS', 'app/capture.js:failed', 'app/capture.js:drain'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        sim.server.fault(CAP, { mode: 'never' });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(29000);
        t.eq(sim.ctx.Capture.status().queued, 1, 'the piece is still waiting');
        t.eq(sim.ctx.Capture.status().lastError, null, 'and nothing is said yet');

        await sim.advance(2000);
        const st = sim.ctx.Capture.status();
        t.eq(st.lastError, 'upload timed out', 'after thirty seconds the app gives up');
        t.eq(st.queued, 1, 'but keeps the piece');
        t.eq(st.server, 'down', 'and says the server is not there');

        const before = sim.server.captures().length;
        sim.server.clearFaults();
        await sim.advance(10000);
        t.eq(sim.ctx.Capture.status().queued, 0, 'the piece goes out on the retry');
        t.eq(sim.server.captures().length, before + 1, 'and the server has it');
        t.check(!!pieceWith(sim, 'a'), 'and it is the piece that was waiting');
      }
    },
    {
      name: 'capture/a-piece-the-server-refuses-is-dropped-and-the-next-one-still-goes',
      covers: ['app/capture.js:answered', 'app/capture.js:remove', 'pgsql/xesync_schema.sql:log_capture'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);

        // Un morceau de plus de 256 kB : le serveur le refuse, comme le SQL
        // le fait.
        const big = 'x'.repeat(1400);
        for (let i = 0; i < 200; i++) sim.ctx.Capture.frame(big);
        await sim.advance(500);

        const st = sim.ctx.Capture.status();
        t.eq(st.lastError, 'Capture chunk too large', 'the server refused it, and said why');
        t.eq(st.dropped, 1, 'so the app dropped it');
        t.eq(st.queued, 0, 'and the queue is empty again');

        // Le morceau suivant, lui, est raisonnable : il part.
        sim.ctx.Capture.frame('small');
        sim.ctx.Capture.flush();
        await sim.advance(500);
        t.eq(sim.ctx.Capture.status().queued, 0, 'the queue is empty');
        const chunks = sim.server.captures();
        t.check(chunks.length >= 1, 'the server took the small one');
        t.check(chunks.some((c) => c.chunk.frames.some((f) => f[1] === 'small')), 'and it is the right one');
      }
    },
    {
      name: 'capture/a-session-that-has-expired-keeps-the-piece-for-the-next-login',
      covers: ['app/capture.js:answered', 'app/capture.js:scheduleRetry', 'pgsql/xesync_schema.sql:log_capture'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);

        // Le token de l'app n'est plus valable : le serveur le dit, et le
        // morceau attend le prochain login.
        sim.server.expireToken(sim.ui().token);
        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(500);

        const before = sim.server.captures().length;
        const st = sim.ctx.Capture.status();
        t.eq(st.lastError, 'Invalid or expired token', 'the server said the session is over');
        t.eq(st.queued, 1, 'the piece is kept');
        t.eq(st.dropped, 0, 'and not dropped');
        t.eq(sim.server.captures().length, before, 'the server kept nothing new');

        // Un nouveau login, et le morceau part.
        await sim.login(USER, PASSWORD);
        await sim.advance(1000);
        t.eq(sim.ctx.Capture.status().queued, 0, 'the piece went out with the new session');
        t.eq(sim.server.captures().length, before + 1, 'the server took it');
        const piece = pieceWith(sim, 'a');
        t.check(!!piece, 'the piece is on the server');
        t.eq(piece.chunk.frames[0][1], 'a', 'and it is the frame that was waiting');
      }
    },
    {
      name: 'capture/having-no-session-is-not-the-server-being-down',
      covers: ['app/controller.js:startCapture', 'app/capture.js:failed'],
      async run(t) {
        const sim = await captureBuild(t);
        // Pas de login : la capture n'a personne a qui parler.
        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(500);

        const st = sim.ctx.Capture.status();
        t.eq(st.queued, 1, 'the piece is kept');
        t.eq(st.lastError, 'not logged in', 'the badge says the app has no session');
        t.eq(st.server, 'ok', 'but the server is there all the same: it was never asked');
        t.eq(sim.server.captures().length, 0, 'and it got nothing');
      }
    },
    {
      name: 'capture/the-queue-survives-the-app',
      covers: ['app/capture.js:persist', 'app/capture.js:restore', 'app/capture.js:STORAGE_KEY'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        sim.server.fault(CAP, { mode: 'network' });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(500);
        t.eq(sim.ctx.Capture.status().queued, 1, 'the piece is waiting');
        const kept = sim.localStorage.getItem('xesync.capture.queue');
        t.check(!!kept, 'and it is written on the phone');
        const list = JSON.parse(kept);
        t.eq(list.length, 1, 'one piece in the queue');
        t.eq(list[0].body.frames[0][1], 'a', 'with its frame');

        // L'app repart, avec le meme telephone : le morceau repart aussi.
        const sim2 = await captureBuild(t, {
          setup: (w) => { w.localStorage.setItem('xesync.capture.queue', kept); }
        });
        await t.helpers.loggedIn(sim2);
        await sim2.advance(1000);
        // La capture ne se garde pas elle-meme dans ce qu elle enregistre.
        const boot = named(sim2, 'boot');
        t.eq(boot.length, 1, 'the new launch recorded its boot');
        t.eq(boot[0][2].storage['xesync.capture.queue'], undefined,
             'and the queue of the capture is not in what it recorded');

        const wanted = list[0].id + '/' + list[0].seq;
        const found = sim2.server.captures().filter((c) => c.key.split('/').slice(1).join('/') === wanted);
        t.eq(found.length, 1, 'the new launch sent the piece');
        t.eq(found[0].chunk.frames[0][1], 'a', 'with the same frame');
        t.eq(sim2.ctx.Capture.status().queued, 0, 'and the queue is empty');
      }
    },
    {
      name: 'capture/the-queue-is-bounded-the-oldest-piece-goes',
      covers: ['app/capture.js:MAX_QUEUE_CHARS', 'app/capture.js:cut', 'app/capture.js:queueChars'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        sim.server.fault(CAP, { mode: 'network' });

        // Des morceaux de 1 MB : au bout de trois, la file est trop grosse.
        const big = 'x'.repeat(5000);
        for (let c = 0; c < 4; c++) {
          for (let i = 0; i < 200; i++) sim.ctx.Capture.frame(big);
          await sim.advance(200);
        }
        const st = sim.ctx.Capture.status();
        t.check(st.dropped >= 1, 'something was dropped (' + st.dropped + ')');
        t.check(st.queued >= 1, 'but the queue is not empty (' + st.queued + ')');
        t.check(st.queued < 4, 'and it is smaller than what was cut');
        const kept = JSON.parse(sim.localStorage.getItem('xesync.capture.queue'));
        t.eq(kept.length, st.queued, 'the phone keeps exactly what is waiting');
        let chars = 0;
        for (const item of kept) chars += item.chars;
        t.check(chars <= 3000000, 'and the queue fits in the budget (' + chars + ')');
      }
    },
    {
      name: 'capture/the-server-is-asked-before-the-first-frame',
      covers: ['app/capture.js:check', 'app/capture.js:probe', 'app/api.js:ping'],
      async run(t) {
        const sim = await captureBuild(t);
        await sim.advance(500);
        const st = sim.ctx.Capture.status();
        t.eq(st.server, 'ok', 'the app asked the server and it answered');
        t.eq(st.frames, 0, 'before any frame');
        t.includes(sim.text('capture-badge'), 'server OK', 'and the badge says so');
        t.check(sim.server.calls.some((c) => c.path === PING), 'the server was asked');
      }
    },
    {
      name: 'capture/a-server-that-is-not-there-is-said-so-and-asked-again',
      covers: ['app/capture.js:check', 'app/capture.js:probeTimer', 'app/capture.js:RETRY_MS', 'app/api.js:ping'],
      async run(t) {
        const sim = await captureBuild(t, {
          setup: (w) => { w.server.fault(PING, { mode: 'network' }); }
        });
        await sim.advance(500);

        const st = sim.ctx.Capture.status();
        t.eq(st.server, 'down', 'the badge says the server is not there');
        t.includes(st.lastError, 'cannot reach', 'and why');
        t.includes(sim.text('capture-badge'), 'server UNREACHABLE', 'the badge says it in plain words');
        t.eq(sim.document.getElementById('capture-badge').className, 'err', 'and it turns red');

        const asked = sim.server.calls.filter((c) => c.path === PING).length;
        await sim.advance(10000);
        t.eq(sim.server.calls.filter((c) => c.path === PING).length, asked + 1,
             'the server is asked again ten seconds later');
        t.eq(sim.ctx.Capture.status().server, 'down', 'and it is still not there');

        sim.server.clearFaults();
        await sim.advance(10000);
        t.eq(sim.ctx.Capture.status().server, 'ok', 'when it answers, the badge says so');
        t.check(String(sim.ctx.Capture.status().lastError).indexOf('cannot reach') === -1,
                'and the reason the server was away goes with the problem');
      }
    },
    {
      name: 'capture/coming-back-to-the-app-asks-a-server-that-was-down-again',
      covers: ['app/capture.js:flush', 'app/capture.js:check'],
      async run(t) {
        const sim = await captureBuild(t, {
          setup: (w) => { w.server.fault(PING, { mode: 'network' }); }
        });
        await sim.advance(500);
        t.eq(sim.ctx.Capture.status().server, 'down', 'the server is not there');
        const asked = sim.server.calls.filter((c) => c.path === PING).length;

        sim.server.clearFaults();
        sim.ctx.Capture.flush();
        await sim.advance(500);
        t.eq(sim.server.calls.filter((c) => c.path === PING).length, asked + 1,
             'coming back asks again');
        t.eq(sim.ctx.Capture.status().server, 'ok', 'and this time it answers');
      }
    },
    {
      name: 'capture/the-status-counts-what-was-captured-and-what-the-server-has',
      covers: ['app/capture.js:status', 'app/capture.js:stats'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        for (let i = 0; i < 3; i++) { sim.ctx.Capture.frame('f' + i); await sim.advance(50); }
        sim.ctx.Capture.flush();
        await sim.advance(500);

        const st = sim.ctx.Capture.status();
        t.eq(st.on, true, 'the capture is on');
        t.eq(st.frames, 3, 'it counted the frames');
        t.eq(st.sent, 3, 'and what the server took');
        t.eq(st.queued, 0, 'nothing is waiting');
        t.eq(st.dropped, 0, 'nothing was dropped');
        t.eq(st.lastError, null, 'and there is no error');
        t.check(!!st.id, 'the capture has an id');
      }
    },
    {
      name: 'capture/the-capture-never-throws-into-the-session-it-watches',
      covers: ['app/capture.js:frame', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // Tout ce que l'app peut donner a la capture, elle le prend sans
        // jamais lever.
        let threw = null;
        try {
          sim.ctx.Capture.frame(undefined);
          sim.ctx.Capture.frame(null, 'dup');
          sim.ctx.Capture.mark('x', undefined);
          const loop = {};
          loop.self = loop;
          sim.ctx.Capture.mark('weird', loop);
          sim.ctx.Capture.mark('number', 42);
          sim.ctx.Capture.end();
          sim.ctx.Capture.flush();
        } catch (e) { threw = e; }
        t.eq(threw, null, 'nothing was thrown');
        t.eq(sim.errors.length, 0, 'and the app noticed nothing');

        await sim.advance(6000);
        const weird = named(sim, 'weird');
        t.eq(weird.length, 1, 'the record that could not be written is still there');
        t.eq(weird[0][2], '[unserializable]', 'and it says so');
      }
    },

    // =================================================================
    // Le mode debug
    // =================================================================

    // =================================================================
    // Ce que l'app fait, et que la capture garde
    // =================================================================
    {
      name: 'capture/the-mode-the-rower-chose-is-recorded',
      covers: ['app/controller.js:chooseGameMode', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        t.eq(sim.ui().screen, 'ready', 'the app waits on the menu of the modes');

        sim.click('#game-panel-rows .gi-row[data-mode="run"]');
        await sim.advance(200);
        await sim.advance(6000);

        const modes = named(sim, 'mode');
        t.eq(modes.length, 1, 'the mode the rower chose is recorded');
        t.eq(modes[0][2], 'run', 'and which one it was');
      }
    },
    {
      name: 'capture/the-number-of-sessions-the-rower-has-done-is-recorded',
      covers: ['app/controller.js:loadGhost', 'app/controller.js:setSessionCount', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        // Le jeu n'est allume qu'en CARP QUEST : c'est lui qui va chercher
        // le fantome et le nombre de seances.
        sim.click('#game-panel-rows .gi-row[data-mode="run"]');
        await sim.advance(200);
        await t.helpers.row(sim, { seconds: 3 });
        await sim.advance(6000);

        const counts = named(sim, 'sessionCount');
        t.eq(counts.length, 2, 'the number of sessions is recorded, both times it was looked up');
        for (const c of counts) t.eq(c[2], 0, 'and it is zero on a fresh account');
      }
    },
    {
      name: 'capture/the-rower-who-loses-the-connection-is-recorded',
      covers: ['app/controller.js:onDisconnected', 'app/controller.js:onConnectResult', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 2 });

        sim.dropConnection();
        await sim.advance(1000);
        t.eq(sim.ui().overlay, null, 'the app got the rower back by itself');
        t.eq(sim.ui().connected, true, 'and the session was not thrown away');
        await sim.advance(6000);

        const gone = named(sim, 'disconnected');
        t.eq(gone.length, 1, 'the drop is recorded');
        const back = named(sim, 'reconnected');
        t.eq(back.length, 1, 'and so is the way back');
        t.check(gone[0][0] < back[0][0], 'the drop comes first');
      }
    },
    {
      name: 'capture/the-rower-who-rows-too-early-is-recorded',
      covers: ['app/controller.js:onFtmsTooEarly', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        // Le menu des modes n'a pas pu etre construit : rien n'est choisi,
        // et le rameur qui rame avant le choix arrete la seance.
        sim.document.getElementById('game-panel-rows').remove();
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 3, intervalMs: 1000 });
        sim.pushFrame(frames[0]);
        await sim.advance(100);
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        await sim.advance(6000);

        const early = named(sim, 'too_early');
        t.eq(early.length, 1, 'the rower who rowed too early is recorded');
        t.eq(sim.phase(), 'IDLE', 'and no session started');
      }
    },
    {
      name: 'capture/a-call-that-fails-is-recorded',
      covers: ['app/controller.js:observeApp', 'app/api.js:saveWorkout'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 3 });
        sim.server.fault('/rpc/save_workout', { mode: 'network' });

        await sim.save();
        await sim.advance(6000);

        const api = named(sim, 'api');
        const save = api.filter((e) => e[2].name === 'saveWorkout');
        t.eq(save.length, 1, 'the call is recorded');
        t.eq(save[0][2].error, 'Failed to fetch', 'and the failure');
        t.eq(save[0][2].status, undefined, 'but no status: there was no answer at all');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and the server kept nothing');
      }
    },
    {
      name: 'capture/a-promise-nobody-catches-is-left-in-the-capture',
      covers: ['app/controller.js:startCapture', 'app/capture.js:mark'],
      invariants: { skip: ['errors'] },
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);

        // Une promesse que personne n'attrape : l'app le voit et le garde.
        sim.unhandledRejection(sim.evalIn("new Error('nobody catches me')"));
        await sim.advance(200);
        // Et une autre, sans rien dedans : l'app doit survivre aussi.
        sim.unhandledRejection('a bare word');
        await sim.advance(200);
        await sim.advance(6000);

        const errs = named(sim, 'error');
        t.eq(errs.length, 2, 'both rejections are recorded');
        t.eq(errs[0][2].message, 'nobody catches me', 'the first says what it was');
        t.includes(errs[0][2].stack, 'nobody catches me', 'and where it came from');
        t.eq(errs[1][2].message, 'a bare word', 'the second says what it was too');
        t.eq(errs[1][2].stack, null, 'and that there was no stack to show');
      }
    },
    {
      name: 'capture/leaving-the-rower-in-a-normal-build-asks-the-bluetooth',
      covers: ['app/controller.js:disconnectRower', 'app/debug.js:stopSim'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        sim.call('disconnectRower');
        await sim.advance(200);
        t.eq(sim.ui().connected, false, 'the app knows the rower is gone');
        t.check(sim.native._calls.some((c) => c.call === 'BleClient.disconnect'),
                 'and the bluetooth was told to let go');
      }
    },
    {
      name: 'debug/the-debug-build-fakes-the-scan-and-the-connection',
      covers: ['app/debug.js:fakeScan', 'app/debug.js:fakeConnect', 'app/controller.js:startScan', 'app/controller.js:doConnect'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        t.eq(sim.ui().debug, true, 'the app is in debug mode');

        sim.call('startScan');
        await sim.advance(1400);
        t.eq(sim.ui().screen, 'scan', 'the app is looking for a rower');
        const items = sim.document.querySelectorAll('#device-list .device-item');
        t.eq(items.length, 1, 'and it found one, without any bluetooth');
        t.includes(items[0].textContent, 'Debug Rower', 'it is the debug rower');

        sim.click('#device-list .device-item');
        await sim.advance(900);
        t.eq(sim.ui().connected, true, 'the connection went through');
        t.eq(sim.ui().screen, 'ready', 'and the app waits for the first stroke');

        const calls = sim.native._calls.map((c) => c.call);
        t.check(calls.indexOf('BleClient.connect') === -1, 'the bluetooth was never asked to connect');
        t.check(calls.indexOf('BleClient.requestLEScan') === -1, 'and never to scan');
      }
    },
    {
      name: 'debug/the-debug-rower-sends-a-frame-every-half-second',
      covers: ['app/debug_sim.js:tick', 'app/debug_sim.js:TICK_MS', 'app/debug_sim.js:start'],
      async run(t) {
        const sim = await captureBuild(t, { search: '?debug=true' });
        // La porte par laquelle le simulateur parle : on note ses passages.
        const ticks = [];
        const orig = sim.ctx.handleAppResponse;
        sim.ctx.handleAppResponse = function (json) {
          ticks.push(sim.clock.now());
          return orig.apply(null, arguments);
        };
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        t.check(sim.ctx.DebugSim.isActive(), 'the debug rower is rowing');

        await sim.advance(3000);
        await sim.advance(6000);

        const startAt = ticks[0] - 500;
        const first = ticks.filter((at) => at <= startAt + 3000);
        t.eq(first.length, 6, 'six frames in three seconds');
        for (let i = 1; i < first.length; i++) {
          t.eq(first[i] - first[i - 1], 500, 'half a second apart (' + i + ')');
        }
        t.eq(sim.ctx.Capture.status().frames, ticks.length, 'the capture counted them all');

        // Le serveur a recu les morceaux deja cuts : les derniers peuvent
        // encore attendre leur tour, mais ce qu'il a recu est bien du
        // simulateur, aux memes instants.
        const frames = got(sim).frames;
        t.check(frames.length > 0, 'the capture sent what it had');
        t.check(frames.length <= ticks.length, 'and it cannot have more than the simulator made');
        for (let i = 0; i < frames.length; i++) {
          t.eq(atOf(sim, frames[i]), ticks[i], 'and they are the frames of the simulator (' + i + ')');
        }
        const kept = frames.filter((f) => atOf(sim, f) <= startAt + 3000);
        t.eq(kept.length, 6, 'six of them in the first three seconds');
      }
    },
    {
      name: 'debug/the-debug-profile-warms-up-holds-and-cools-down',
      covers: ['app/debug_sim.js:profile', 'app/debug_sim.js:smoothstep', 'app/debug_sim.js:encode'],
      async run(t) {
        const sim = await captureBuild(t, { search: '?debug=true' });
        // La porte par laquelle le simulateur parle : on note ses paquets.
        const ticks = [];
        const orig = sim.ctx.handleAppResponse;
        sim.ctx.handleAppResponse = function (json) {
          ticks.push({ at: sim.clock.now(), csv: JSON.parse(json).data });
          return orig.apply(null, arguments);
        };
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        await sim.advance(12000);
        await sim.advance(6000);

        const startAt = ticks[0].at - 500;
        const frames = ticks.filter((x) => x.at <= startAt + 12000);
        t.check(frames.length > 20, 'the debug rower rowed for a while (' + frames.length + ' frames)');

        // Le profil du simulateur : montee, palier, descente, silence.
        const since = (x) => (x.at - startAt) / 1000;
        const warm = frames.filter((x) => since(x) < 2);
        const steady = frames.filter((x) => since(x) >= 2 && since(x) < 8);
        const cool = frames.filter((x) => since(x) >= 8 && since(x) < 10);
        const idle = frames.filter((x) => since(x) >= 10);

        t.eq(spmOf(warm[0].csv), 15.5, 'the first stroke is a warm-up');
        t.check(spmOf(warm[warm.length - 1].csv) > spmOf(warm[0].csv), 'and it builds up');
        t.check(spmOf(steady[0].csv) > spmOf(warm[warm.length - 1].csv),
                'the steady part starts where the warm-up ended');
        for (const x of steady) {
          t.check(spmOf(x.csv) >= 25 && spmOf(x.csv) <= 27, 'the steady part holds around 26 (' + spmOf(x.csv) + ')');
        }
        t.check(spmOf(cool[0].csv) < spmOf(steady[steady.length - 1].csv), 'the cool-down starts lower');
        for (let i = 1; i < cool.length; i++) {
          t.check(spmOf(cool[i].csv) < spmOf(cool[i - 1].csv), 'and keeps falling (' + i + ')');
        }
        t.check(idle.length >= 2, 'and then the rower is idle (' + idle.length + ' frames)');
        for (const x of idle) t.eq(spmOf(x.csv), 0, 'every idle frame says so');

        const last = distanceOf(frames[frames.length - 1].csv);
        const before = distanceOf(frames[5].csv);
        t.check(last > before, 'the distance grew (' + before + ' then ' + last + ' m)');
      }
    },
    {
      name: 'debug/the-debug-rower-stops-by-itself',
      covers: ['app/debug_sim.js:tick', 'app/debug_sim.js:TAIL_IDLE_MS', 'app/debug_sim.js:stop'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        t.check(sim.ctx.DebugSim.isActive(), 'the debug rower is rowing');

        await sim.advance(15000);
        t.check(sim.ctx.DebugSim.isActive(), 'it is still rowing fifteen seconds in');
        await sim.advance(6000);
        t.eq(sim.ctx.DebugSim.isActive(), false, 'and it stops by itself after the idle tail');
      }
    },
    {
      name: 'debug/the-debug-counters-start-at-zero-again-after-a-reset',
      covers: ['app/debug_sim.js:reset', 'app/debug_sim.js:start', 'app/ftms_integration.js:applyResetIfNeeded'],
      async run(t) {
        const sim = await captureBuild(t, { search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        await sim.advance(3000);
        await sim.advance(6000);

        const before = got(sim).frames;
        t.check(distanceOf(before[before.length - 1][1]) > 0, 'the rower went somewhere');
        const session = sim.session();
        const distance = session.distOffset + session.rawDist;

        sim.ctx.DebugSim.reset();
        t.eq(sim.ctx.DebugSim.isActive(), false, 'the reset stops the simulator');
        sim.ctx.DebugSim.start();
        t.check(sim.ctx.DebugSim.isActive(), 'and starts it again');
        const resetAt = sim.clock.now();
        await sim.advance(600);
        await sim.advance(6000);

        const after = got(sim).frames.filter((f) => atOf(sim, f) >= resetAt);
        t.check(after.length > 0, 'the new simulator sent frames');
        t.eq(distanceOf(after[0][1]), 0, 'the new simulator starts at zero metres');
        const now = sim.session();
        t.check(now.distOffset + now.rawDist >= distance,
                'and the app does not lose the distance it had (' +
                (now.distOffset + now.rawDist) + ' against ' + distance + ')');
      }
    },
    {
      name: 'debug/the-debug-button-connects-to-a-rower-that-is-not-there',
      covers: ['app/controller.js:debugMode', 'app/controller.js:enterRowing', 'app/debug_sim.js:start'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        t.eq(sim.ui().connected, false, 'there is no rower yet');

        sim.click('#tbar-debug-btn');
        await sim.advance(200);
        t.eq(sim.ui().connected, true, 'the debug button says there is one');
        t.eq(sim.ui().screen, 'ready', 'and the app is ready to row');
        t.check(sim.ctx.DebugSim.isActive(), 'the debug rower is rowing');
        t.eq(sim.errors.length, 0, 'nothing went wrong');
      }
    },
    {
      name: 'debug/a-normal-build-has-no-debug-rower',
      covers: ['app/debug.js:isOn', 'app/debug_sim.js:isActive', 'app/controller.js:startScan'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        t.eq(sim.ui().debug, false, 'the app is not in debug mode');
        t.eq(sim.ctx.Debug.isOn(), false, 'and knows it');
        t.eq(sim.ctx.DebugSim.isActive(), false, 'the debug rower is not rowing');

        sim.call('startScan');
        await sim.advance(200);
        const calls = sim.native._calls.map((c) => c.call);
        t.check(calls.indexOf('BleClient.requestLEScan') !== -1, 'the scan goes to the real bluetooth');
        t.check(calls.indexOf('BleClient.connect') === -1, 'and nothing connected by itself');
        t.eq(sim.document.querySelectorAll('#device-list .device-item').length, 0, 'and no rower shows up');
      }
    },
    {
      name: 'debug/the-capture-records-the-frames-of-the-debug-rower',
      covers: ['app/capture.js:frame', 'app/debug_sim.js:tick', 'app/controller.js:onFtmsData'],
      async run(t) {
        const sim = await captureBuild(t, { search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        await sim.advance(3000);
        await sim.advance(6000);

        const frames = got(sim).frames;
        t.check(frames.length > 0, 'the capture holds the frames of the debug rower');
        for (const f of frames) {
          t.eq(f.length, 2, 'none of them is marked as dropped');
          t.check(typeof f[1] === 'string', 'and each one carries its bytes');
        }
        t.check(frames[0][1].indexOf(', ') !== -1, 'the bytes are the ones the simulator makes');
        t.check(got(sim).events.length > 0, 'and the events of the session are there too');
      }
    },
    {
      name: 'debug/logging-out-stops-the-debug-rower',
      covers: ['app/controller.js:doLogoff', 'app/debug.js:stopSim', 'app/debug_sim.js:stop'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        t.check(sim.ctx.DebugSim.isActive(), 'the debug rower is rowing');

        sim.call('doLogoff');
        await sim.advance(200);
        t.eq(sim.ctx.DebugSim.isActive(), false, 'logging out stops it');
        t.eq(sim.ui().screen, 'login', 'and the app is back to the login screen');
      }
    },

    // =================================================================
    // La capture, otherwise armed
    //
    // Le module de l'app sait faire face a un telephone plein, a une
    // file illisible, a un serveur muet. Ce sont les memes cas que
    // tests/capture.test.js couvrent sur le module seul ; ici, c'est
    // le module de l'app, dans la fenetre de l'app.
    // =================================================================
    {
      name: 'capture/a-phone-that-is-full-drops-the-oldest-pieces',
      covers: ['app/capture.js:persist', 'app/capture.js:MAX_QUEUE_CHARS'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        let stored = '';
        rearm(sim, {
          upload: () => Promise.reject(new Error('offline')),
          storage: {
            getItem: () => stored,
            setItem: (k, v) => {
              if (String(v).length > 600000) throw new Error('the phone is full');
              stored = String(v);
            }
          }
        });

        const big = 'x'.repeat(5000);
        for (let c = 0; c < 3; c++) {
          for (let i = 0; i < 200; i++) sim.ctx.Capture.frame(big);
          await sim.advance(200);
        }

        const st = sim.ctx.Capture.status();
        t.eq(st.dropped, 2, 'the two oldest pieces went to make room');
        t.eq(st.queued, 1, 'and one is left');
        t.eq(sim.errors.length, 0, 'the app noticed nothing');
      }
    },
    {
      name: 'capture/an-unreadable-queue-on-the-phone-is-an-empty-one',
      covers: ['app/capture.js:restore'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        rearm(sim, {
          storage: { getItem: () => 'this is not json', setItem: () => {} }
        });
        await sim.advance(200);

        const st = sim.ctx.Capture.status();
        t.eq(st.queued, 0, 'the queue starts empty');
        t.eq(st.lastError, null, 'and nothing went wrong');
        t.eq(sim.errors.length, 0, 'the app noticed nothing');
      }
    },
    {
      name: 'capture/a-probe-that-throws-does-not-break-the-capture',
      covers: ['app/capture.js:check', 'app/capture.js:probeTimer'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        let n = 0;
        rearm(sim, {
          probe: () => {
            n++;
            if (n === 1) throw new Error('cannot reach the server');
            throw {};
          }
        });
        await sim.advance(200);
        t.eq(sim.ctx.Capture.status().server, 'down', 'the badge says the server is not there');
        t.eq(sim.ctx.Capture.status().lastError, 'cannot reach the server', 'and why');

        await sim.advance(10000);
        t.eq(n, 2, 'the server is asked again ten seconds later');
        t.eq(sim.ctx.Capture.status().lastError, 'server unreachable',
             'and when the error has no words, the badge says that');
        t.eq(sim.errors.length, 0, 'the app noticed nothing');
      }
    },
    {
      name: 'capture/a-status-callback-that-throws-does-not-break-the-capture',
      covers: ['app/capture.js:notify'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        rearm(sim, { onStatus: () => { throw new Error('the badge is broken'); } });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(200);

        t.eq(sim.ctx.Capture.status().queued, 0, 'the piece still went out');
        t.eq(sim.errors.length, 0, 'and nothing was thrown');
      }
    },
    {
      name: 'capture/a-meta-that-throws-leaves-the-capture-without-meta',
      covers: ['app/capture.js:open', 'app/capture.js:meta'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        rearm(sim, { meta: () => { throw new Error('no meta today'); } });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(200);

        const piece = pieceWith(sim, 'a');
        t.check(!!piece, 'the piece is on the server');
        t.eq(piece.chunk.meta, undefined, 'and it has no meta');
        t.eq(sim.errors.length, 0, 'the app noticed nothing');
      }
    },
    {
      name: 'capture/the-capture-can-be-told-what-time-it-is',
      covers: ['app/capture.js:now'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        const clock = { t: 5000 };
        rearm(sim, { now: () => clock.t });

        sim.ctx.Capture.frame('a');
        clock.t = 5250;
        sim.ctx.Capture.mark('pause');
        clock.t = 6000;
        sim.ctx.Capture.frame('b');
        sim.ctx.Capture.flush();
        await sim.advance(200);

        const piece = pieceWith(sim, 'b');
        t.check(!!piece, 'the piece is on the server');
        t.eq(piece.chunk.frames[0][0], 0, 'the first frame is at zero');
        t.eq(piece.chunk.frames[1][0], 1000, 'the second one a second later');
        t.eq(piece.chunk.events.filter((e) => e[1] === 'pause')[0][0], 250,
             'and the pause a quarter of a second after the first one');
      }
    },
    {
      name: 'capture/an-upload-that-throws-on-the-spot-does-not-break-the-session',
      covers: ['app/capture.js:drain', 'app/capture.js:failed'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        let mode = 'boom';
        rearm(sim, {
          upload: () => {
            if (mode === 'boom') throw new Error('boom');
            throw {};
          }
        });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(200);
        t.eq(sim.ctx.Capture.status().lastError, 'boom', 'the badge says what went wrong');
        t.eq(sim.ctx.Capture.status().queued, 1, 'and the piece is kept');
        t.eq(sim.errors.length, 0, 'the app noticed nothing');

        mode = 'silent';
        await sim.advance(10000);
        t.eq(sim.ctx.Capture.status().lastError, 'upload failed',
             'and when the error has no words, the badge says that');
        t.eq(sim.ctx.Capture.status().queued, 1, 'the piece is still kept');
      }
    },
    {
      name: 'capture/a-piece-the-server-refuses-without-a-reason-is-dropped',
      covers: ['app/capture.js:answered'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        sim.server.fault(CAP, { mode: 'rows', rows: [{ status: 'error' }] });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(300);

        const st = sim.ctx.Capture.status();
        t.eq(st.lastError, 'rejected', 'the piece was refused for no reason at all');
        t.eq(st.dropped, 1, 'so it was dropped');
        t.eq(st.queued, 0, 'and the queue is empty');
      }
    },
    {
      name: 'capture/a-late-answer-changes-nothing',
      covers: ['app/capture.js:answered', 'app/capture.js:settle'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        let release = null;
        rearm(sim, {
          upload: () => new Promise((resolve) => { release = () => resolve({ status: 'success' }); })
        });

        sim.ctx.Capture.frame('a');
        sim.ctx.Capture.flush();
        await sim.advance(31000);
        t.eq(sim.ctx.Capture.status().lastError, 'upload timed out', 'the app gave up on the request');
        t.eq(sim.ctx.Capture.status().queued, 1, 'but kept the piece');

        release();
        await sim.advance(200);
        t.eq(sim.ctx.Capture.status().queued, 1, 'the late answer changes nothing');
        t.eq(sim.ctx.Capture.status().sent, 0, 'and the piece is not counted as sent');
      }
    },

    {
      name: 'capture/the-budget-never-drops-the-piece-that-is-on-its-way',
      covers: ['app/capture.js:cut', 'app/capture.js:MAX_QUEUE_CHARS', 'app/capture.js:queueChars'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        let stored = '';
        rearm(sim, {
          // Une reponse qui tarde : le premier morceau est encore en vol
          // quand les suivants arrivent.
          upload: () => new Promise((resolve) => {
            sim.ctx.setTimeout(() => resolve({ status: 'success' }), 5000);
          }),
          storage: { getItem: () => stored, setItem: (k, v) => { stored = String(v); } }
        });

        const big = 'x'.repeat(5000);
        for (let c = 0; c < 3; c++) {
          for (let i = 0; i < 200; i++) sim.ctx.Capture.frame(big);
          await sim.advance(100);
        }

        const st = sim.ctx.Capture.status();
        t.check(st.dropped >= 1, 'something went to make room (' + st.dropped + ')');
        const queue = JSON.parse(stored);
        t.eq(queue[0].seq, 0, 'the piece that was on its way is still the head of the queue');
        t.check(queue.every((item) => item.seq !== 1), 'the one that went was the one behind it');
        t.eq(queue[queue.length - 1].seq, 2, 'and the newest is still there');
      }
    },
    {
      name: 'capture/a-full-phone-never-drops-the-piece-that-is-on-its-way',
      covers: ['app/capture.js:persist'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        let stored = '';
        rearm(sim, {
          // La vraie porte de l'app, mais une reponse qui tarde.
          upload: (id, seq, body) => new Promise((resolve, reject) => {
            sim.ctx.setTimeout(() => {
              sim.ctx.Api.logCapture(sim.ui().token, id, seq, body).then(resolve, reject);
            }, 500);
          }),
          storage: {
            getItem: () => stored,
            setItem: (k, v) => {
              if (String(v).length > 150000) throw new Error('the phone is full');
              stored = String(v);
            }
          }
        });

        const first = 'x'.repeat(1000);
        const second = 'y'.repeat(1000);
        for (let i = 0; i < 200; i++) sim.ctx.Capture.frame(first);
        await sim.advance(100);
        t.eq(sim.ctx.Capture.status().queued, 1, 'the first piece is on its way');

        // Le telephone est plein : le morceau qui part ne peut pas partir.
        for (let i = 0; i < 200; i++) sim.ctx.Capture.frame(second);
        await sim.advance(100);
        const st = sim.ctx.Capture.status();
        t.eq(st.dropped, 1, 'the piece that could not be kept went');
        t.eq(st.queued, 1, 'and the one that was on its way is still there');

        await sim.advance(600);
        const piece = pieceWith(sim, first);
        t.check(!!piece, 'the piece that was on its way arrived');
        t.eq(piece.chunk.frames.length, 200, 'with its two hundred records');
        t.check(!pieceWith(sim, second), 'and the one that could not be kept did not');
      }
    },
    {
      name: 'capture/the-capture-is-off-until-it-is-initialised',
      covers: ['app/capture.js:end', 'app/capture.js:frame', 'app/capture.js:mark'],
      async run(t) {
        const sim = await t.boot();
        t.eq(sim.ctx.Capture.status().on, false, 'the capture is off');

        let threw = null;
        try {
          sim.ctx.Capture.frame('a');
          sim.ctx.Capture.mark('x');
          sim.ctx.Capture.end();
          sim.ctx.Capture.flush();
        } catch (e) { threw = e; }
        t.eq(threw, null, 'and every call is silent');
        t.eq(sim.ctx.Capture.status().frames, 0, 'nothing was recorded');
        t.eq(sim.server.captures().length, 0, 'and nothing went to the server');
      }
    },
    {
      name: 'capture/a-clock-that-throws-does-not-break-the-capture',
      covers: ['app/capture.js:frame', 'app/capture.js:mark'],
      async run(t) {
        const sim = await captureBuild(t);
        await t.helpers.loggedIn(sim);
        rearm(sim, { now: () => { throw new Error('no clock'); } });

        let threw = null;
        try {
          sim.ctx.Capture.frame('a');
          sim.ctx.Capture.mark('x');
        } catch (e) { threw = e; }
        t.eq(threw, null, 'the capture swallows it');
        t.eq(sim.ctx.Capture.status().frames, 0, 'and records nothing');
        t.eq(sim.errors.length, 0, 'the app noticed nothing');
      }
    },


    // =================================================================
    // Le mode debug, encore
    // =================================================================
    {
      name: 'debug/the-door-of-the-debug-simulator-ignores-what-it-does-not-understand',
      covers: ['capacitor/bridge.src.js:receive'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        let threw = null;
        try {
          sim.ctx.handleAppResponse('this is not json');
          sim.ctx.handleAppResponse(JSON.stringify({ nothing: 'here' }));
          sim.ctx.handleAppResponse('');
          sim.ctx.handleAppResponse(null);
        } catch (e) { threw = e; }
        t.eq(threw, null, 'nothing is thrown');
        t.eq(sim.errors.length, 0, 'and the app noticed nothing');
        t.check(sim.console.warn.length >= 2, 'but the app was warned (' + sim.console.warn.length + ' times)');
      }
    },
    {
      name: 'debug/the-debug-simulator-does-not-start-twice',
      covers: ['app/debug_sim.js:start', 'app/debug_sim.js:tick'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        const ticks = [];
        const orig = sim.ctx.handleAppResponse;
        sim.ctx.handleAppResponse = function (json) {
          ticks.push({ at: sim.clock.now(), csv: JSON.parse(json).data });
          return orig.apply(null, arguments);
        };

        sim.ctx.DebugSim.reset();
        t.eq(sim.ctx.DebugSim.isActive(), false, 'the simulator is not running');
        sim.ctx.DebugSim.start();
        t.check(sim.ctx.DebugSim.isActive(), 'it starts');
        sim.ctx.DebugSim.start();
        t.check(sim.ctx.DebugSim.isActive(), 'and starting it again changes nothing');

        await sim.advance(2000);
        t.eq(ticks.length, 4, 'four frames in two seconds, not eight');
        for (let i = 1; i < ticks.length; i++) {
          t.eq(ticks[i].at - ticks[i - 1].at, 500, 'half a second apart (' + i + ')');
        }
        t.eq(elapsedOf(ticks[ticks.length - 1].csv), 2,
             'and the clock of the rower did not start again');
      }
    },
    {
      name: 'debug/leaving-the-session-stops-the-debug-rower',
      covers: ['app/controller.js:disconnectRower', 'app/debug.js:stopSim'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        t.check(sim.ctx.DebugSim.isActive(), 'the debug rower is rowing');

        sim.call('disconnectRower');
        await sim.advance(200);
        t.eq(sim.ctx.DebugSim.isActive(), false, 'leaving stops it');
        t.eq(sim.ui().connected, false, 'and the app knows the rower is gone');
      }
    },
    {
      name: 'debug/the-debug-rower-sends-the-metres-it-really-rowed',
      covers: ['app/debug_sim.js:encode'],
      async run(t) {
        const sim = await captureBuild(t, { search: '?debug=true' });
        const ticks = [];
        const orig = sim.ctx.handleAppResponse;
        sim.ctx.handleAppResponse = function (json) {
          ticks.push({ at: sim.clock.now(), csv: JSON.parse(json).data });
          return orig.apply(null, arguments);
        };
        await t.helpers.loggedIn(sim);
        await debugConnect(sim);
        await sim.advance(10000);

        const frames = ticks.filter((x) => x.at <= ticks[0].at + 10000);
        t.check(frames.length > 5, 'the debug rower sent frames (' + frames.length + ')');

        // The rower goes at about three metres a second: ten seconds is a
        // few dozen metres, and a frame never adds more than a couple.
        for (const x of frames) {
          t.check(distanceOf(x.csv) < 200,
            'the frame carries the metres really rowed (' + distanceOf(x.csv) + ' m)');
        }
        for (let i = 1; i < frames.length; i++) {
          const step = distanceOf(frames[i].csv) - distanceOf(frames[i - 1].csv);
          t.check(step >= 0 && step < 10,
            'and the distance grows by a metre or two a frame (' + step + ')');
        }
      }
    }
  ]
};
