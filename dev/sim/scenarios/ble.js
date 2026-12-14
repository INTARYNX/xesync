'use strict';
// =====================================================================
// dev/sim/scenarios/ble.js - the Bluetooth, the way the app sees it.
//
// The whole path, from the scan that finds the rower to the reconnect
// that gets it back: what the phone is asked to do, what it answers,
// and what the rower is shown while all that happens.
//
// The app is the real one. The scan goes through the bridge, the
// bridge talks to the doubles in dev/sim/native.js, and the frames
// arrive the way the phone delivers them.
// =====================================================================

const { USER, PASSWORD, DEVICE_ID, DEVICE_NAME } = require('../helpers');
const erg = require('../erg');

// -- what the phone was asked to do -------------------------------------
function calls(sim, name) {
  return sim.native._calls.filter((c) => c.call === name);
}
function connectCalls(sim) { return calls(sim, 'BleClient.connect'); }

// Un dialogue est-il a l'ecran ? Le double de DOM ne calcule pas le CSS :
// la classe 'visible' est ce que l'app met et enleve.
function shown(sim, id) {
  const el = sim.document.getElementById(id);
  return !!el && el.classList.contains('visible');
}

// -- what is on the scan screen -----------------------------------------
function rowers(sim) { return sim.all('#device-list .device-item'); }
function rowerName(sim, i) {
  const el = rowers(sim)[i];
  return el ? el.querySelector('span').textContent : null;
}
function rowerId(sim, i) {
  const el = rowers(sim)[i];
  return el ? el.querySelector('.device-rssi').textContent : null;
}

// -- one FTMS frame, as the machine sends it -----------------------------
function frame(spm, opts) {
  return erg.encodeFrame(Object.assign({
    spm: spm, watts: 120, distance: 30, strokes: 12, pace: 150, cals: 4, hr: null, elapsed: 10
  }, opts || {}));
}

// -- scan, find the rower, tap it: the whole way to the ready screen -----
async function connect(sim, id, name) {
  await sim.scan();
  await sim.pushDevice(id || DEVICE_ID, name || DEVICE_NAME);
  await sim.pickDevice(0);
}

// -- the phone's own timing: the answer comes later than it should -------
function delayConnect(sim, ms) {
  const original = sim.ctx.BleClient.connect;
  sim.ctx.BleClient.connect = async function (id, onDisconnect, options) {
    await new Promise((resolve, reject) => {
      sim.clock.setTimeout(() => {
        original.call(sim.ctx.BleClient, id, onDisconnect, options).then(resolve, reject);
      }, ms);
    });
  };
}

function workoutKeys(sim) {
  return [...sim.native._prefs.keys()].filter((k) => k.indexOf('workout_') === 0);
}

module.exports = {
  group: 'ble',
  scenarios: [
    // =================================================================
    // The scan
    // =================================================================
    {
      name: 'ble/scan-keeps-only-xebex-rowers',
      covers: ['capacitor/bridge.src.js:startScan', 'capacitor/bridge.src.js:emitScanResult',
        'app/controller.js:showDevices', 'app/view.js:renderDeviceList'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.pushDevice('11:22:33:44:55:66', 'Some Speaker');
        t.eq(rowers(sim).length, 1, 'only the rower is listed');
        t.eq(rowerName(sim, 0), DEVICE_NAME, 'and it is the rower');
        t.eq(rowerId(sim, 0), DEVICE_ID, 'with its address');
        t.excludes(sim.text('device-list'), 'Some Speaker', 'the speaker is not listed');
        t.eq(sim.text('scan-label'), 'SELECT ROWER', 'the screen asks which rower');
        t.eq(calls(sim, 'BleClient.requestLEScan').length, 1, 'the phone was asked to scan once');
      }
    },
    {
      name: 'ble/scan-tells-a-rower-seen-twice-only-once',
      covers: ['capacitor/bridge.src.js:startScan', 'app/controller.js:showDevices'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        t.eq(rowers(sim).length, 1, 'the same rower twice is one rower');
        // and the app's own guard, through the bridge's incoming message
        sim.ctx.Bridge.receive(JSON.stringify({ action: 'scanResult', devices: [
          { id: DEVICE_ID + ' ' + DEVICE_NAME },
          { id: DEVICE_ID + ' ' + DEVICE_NAME }
        ] }));
        await sim.advance(50);
        t.eq(rowers(sim).length, 1, 'and the app does not list it twice either');
      }
    },
    {
      name: 'ble/scan-lists-every-rower-it-finds',
      covers: ['capacitor/bridge.src.js:emitScanResult', 'app/controller.js:showDevices', 'app/view.js:renderDeviceList'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.pushDevice('AA:AA:AA:AA:AA:AA', 'XEBEX Air');
        await sim.pushDevice('BB:BB:BB:BB:BB:BB', 'XEBEX Row');
        t.eq(rowers(sim).length, 2, 'both rowers are listed');
        t.eq(rowerName(sim, 0), 'XEBEX Air', 'the first one');
        t.eq(rowerId(sim, 0), 'AA:AA:AA:AA:AA:AA', 'with its address');
        t.eq(rowerName(sim, 1), 'XEBEX Row', 'and the second one');
        t.eq(rowerId(sim, 1), 'BB:BB:BB:BB:BB:BB', 'with its own');
      }
    },
    {
      name: 'ble/scan-with-no-rower-around',
      covers: ['app/controller.js:showDevices', 'app/view.js:renderDeviceList'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await sim.scan();
        sim.ctx.Bridge.receive(JSON.stringify({ action: 'scanResult', devices: [] }));
        await sim.advance(50);
        t.eq(rowers(sim).length, 0, 'nothing is listed');
        t.includes(sim.text('device-list'), 'No rower found', 'the screen says no rower was found');
        t.eq(sim.text('scan-label'), 'SELECT ROWER', 'and asks which one');
      }
    },
    {
      name: 'ble/scan-stop-returns-to-the-previous-screen',
      covers: ['app/controller.js:stopScan', 'capacitor/bridge.src.js:stopScan'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        t.eq(sim.ui().screen, 'home', 'the home screen');
        await sim.scan();
        t.eq(sim.ui().screen, 'scan', 'the scan screen');
        t.check(sim.native._ble.scanning, 'the phone is scanning');
        sim.document.getElementById('scan-active').querySelector('button').click();
        await sim.advance(100);
        t.eq(sim.ui().screen, 'home', 'STOP goes back where it came from');
        t.eq(sim.ui().scanning, false, 'the scan is over');
        t.eq(sim.native._ble.scanning, false, 'and the phone was told to stop scanning');
        t.check(calls(sim, 'BleClient.stopLEScan').length >= 1, 'the phone stopped the scan');
      }
    },

    // =================================================================
    // The rower the app remembers
    // =================================================================
    {
      name: 'ble/the-remembered-rower-connects-itself-at-the-next-scan',
      covers: ['app/controller.js:rememberDevice', 'app/controller.js:getRememberedDevice',
        'app/controller.js:startScan', 'app/controller.js:showDevices', 'app/view.js:renderScanSearching'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        const remembered = JSON.parse(sim.localStorage.getItem('xesync_last_device'));
        t.eq(remembered.id, DEVICE_ID, 'the rower that worked is remembered');
        t.eq(remembered.name, DEVICE_NAME, 'with its name');
        sim.call('disconnectRower');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'home', 'back to the home screen');
        await sim.scan();
        t.eq(sim.text('scan-label'), 'LOOKING FOR ' + DEVICE_NAME.toUpperCase() + '...',
          'the app says which rower it is looking for');
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.advance(300);
        t.eq(connectCalls(sim).length, 2, 'the app asked the phone to connect by itself');
        t.eq(sim.ui().connected, true, 'and it is connected');
        t.eq(sim.ui().screen, 'ready', 'the rower is ready to be rowed');
      }
    },
    {
      name: 'ble/the-remembered-rower-connects-itself-only-once-per-scan',
      covers: ['app/controller.js:startScan', 'app/controller.js:showDevices'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        sim.call('disconnectRower');
        await sim.advance(100);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.advance(300);
        t.eq(connectCalls(sim).length, 2, 'the remembered rower connected itself');
        await sim.pushDevice('BB:BB:BB:BB:BB:BB', 'XEBEX Row');
        await sim.advance(300);
        t.eq(connectCalls(sim).length, 2, 'and it is not connected to a second time in the same scan');
        t.eq(rowers(sim).length, 2, 'both rowers are still listed');
      }
    },
    {
      name: 'ble/no-auto-connect-when-the-user-picked-another-rower',
      covers: ['app/controller.js:showDevices', 'app/controller.js:doConnect'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        sim.call('disconnectRower');
        await sim.advance(100);
        sim.native._setConnectError('the phone refused the connection');
        await sim.scan();
        await sim.pushDevice('BB:BB:BB:BB:BB:BB', 'XEBEX Other');
        await sim.pickDevice(0);
        t.eq(sim.text('connecting-label'), 'the phone refused the connection',
          'the app says what went wrong');
        await sim.advance(2100);
        t.eq(sim.ui().screen, 'scan', 'and goes back to the scan');
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.advance(300);
        t.eq(connectCalls(sim).length, 2, 'the remembered rower is not connected to behind the rower\'s back');
        const remembered = JSON.parse(sim.localStorage.getItem('xesync_last_device'));
        t.eq(remembered.id, DEVICE_ID, 'the rower the app chose is still the one it remembers');
      }
    },

    // =================================================================
    // A scan that cannot be done
    // =================================================================
    {
      name: 'ble/scan-when-bluetooth-is-off',
      covers: ['capacitor/bridge.src.js:ensureBle', 'capacitor/bridge.src.js:bleReason',
        'app/controller.js:showDevices', 'app/view.js:renderScanError'],
      async run(t) {
        const sim = await t.boot({ native: { bleInitError: 'the Bluetooth adapter is off' } });
        await sim.scan();
        t.eq(sim.text('scan-label'), 'BLUETOOTH', 'the screen says the Bluetooth is the problem');
        t.includes(sim.text('device-list'), 'Bluetooth is off - turn it on, then scan again',
          'and says what to do about it');
        t.eq(sim.ui().screen, 'scan', 'the app waits on the scan screen');
        t.eq(rowers(sim).length, 0, 'and lists no rower');
        // the Bluetooth is started again at the next scan
        sim.native._setBleInitError(null);
        await sim.scan();
        t.eq(sim.text('scan-label'), 'SCANNING...', 'the scan starts again');
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        t.eq(rowers(sim).length, 1, 'and the rower is found');
        t.check(sim.native._ble.initialized, 'the phone turned the Bluetooth on');
      }
    },
    {
      name: 'ble/scan-when-bluetooth-is-not-allowed',
      covers: ['capacitor/bridge.src.js:bleReason', 'app/view.js:renderScanError'],
      async run(t) {
        const sim = await t.boot({ native: { bleInitError: 'the Bluetooth permission was denied' } });
        await sim.scan();
        t.eq(sim.text('scan-label'), 'BLUETOOTH', 'the screen says the Bluetooth is the problem');
        t.includes(sim.text('device-list'), 'Bluetooth is not allowed - open the phone settings',
          'and says the permission is what is missing');
        t.includes(sim.text('device-list'), 'Nearby devices', 'naming what has to be allowed');
        sim.native._setBleInitError(null);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        t.eq(rowers(sim).length, 1, 'once it is allowed, the rower is found');
      }
    },
    {
      name: 'ble/scan-when-bluetooth-cannot-start',
      covers: ['capacitor/bridge.src.js:ensureBle', 'capacitor/bridge.src.js:bleReason'],
      async run(t) {
        const sim = await t.boot({ native: { bleInitError: 'the Bluetooth stack could not start' } });
        await sim.scan();
        t.eq(sim.text('scan-label'), 'BLUETOOTH', 'the screen says the Bluetooth is the problem');
        t.includes(sim.text('device-list'),
          'Bluetooth is not available (the Bluetooth stack could not start) - check it is on and allowed, then scan again',
          'and says what the phone said');
        sim.native._setBleInitError(null);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        t.eq(rowers(sim).length, 1, 'the next scan works');
      }
    },
    {
      name: 'ble/scan-when-the-phone-refuses-the-scan',
      covers: ['capacitor/bridge.src.js:startScan', 'capacitor/bridge.src.js:bleReason'],
      async run(t) {
        const sim = await t.boot({ native: { scanError: 'the scan was refused by the phone' } });
        await sim.scan();
        t.eq(sim.text('scan-label'), 'BLUETOOTH', 'the screen says the Bluetooth is the problem');
        t.includes(sim.text('device-list'), 'Bluetooth is not available (the scan was refused by the phone)',
          'and says what the phone said');
        t.eq(rowers(sim).length, 0, 'no rower is listed');
      }
    },

    // =================================================================
    // The connection
    // =================================================================
    {
      name: 'ble/connect-puts-the-rower-on-the-ready-screen',
      covers: ['capacitor/bridge.src.js:connect', 'app/controller.js:doConnect', 'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        t.eq(sim.ui().connected, true, 'the app is connected');
        t.eq(sim.ui().screen, 'ready', 'and waits for the first stroke');
        t.eq(sim.native._ble.connectedId, DEVICE_ID, 'the phone holds the connection');
        t.eq(calls(sim, 'BleClient.startNotifications').length, 1, 'the app subscribed to the rower');
        t.eq(sim.text('connecting-label'), 'CONNECTING...', 'the label says it was connecting');
        t.eq(sim.localStorage.getItem('xesync_last_device') !== null, true, 'the rower is remembered');
      }
    },
    {
      name: 'ble/connect-failure-says-why-and-goes-back-to-the-scan',
      covers: ['capacitor/bridge.src.js:connect', 'app/controller.js:onConnectResult', 'app/view.js:setConnectingLabel'],
      async run(t) {
        const sim = await t.boot({ native: { connectError: 'GATT error 133' } });
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.pickDevice(0);
        t.eq(sim.text('connecting-label'), 'GATT error 133', 'the label says what went wrong');
        t.eq(sim.ui().screen, 'connecting', 'the app stays on the connecting screen');
        t.eq(sim.ui().connected, false, 'nothing is connected');
        await sim.advance(2100);
        t.eq(sim.ui().screen, 'scan', 'and goes back to the scan after two seconds');
      }
    },
    {
      name: 'ble/connect-without-a-device-is-refused',
      covers: ['capacitor/bridge.src.js:connect', 'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        t.eq(sim.ui().screen, 'home', 'the home screen');
        sim.ctx.Bridge.send('connect', {});
        await sim.advance(100);
        t.eq(sim.text('connecting-label'), 'no device', 'the app is told there was no device');
        t.eq(connectCalls(sim).length, 0, 'and the phone was not asked to connect to anything');
        await sim.advance(2100);
        t.eq(sim.ui().screen, 'scan', 'the app goes back to the scan');
      }
    },
    {
      name: 'ble/two-connects-at-once-the-second-is-ignored',
      covers: ['capacitor/bridge.src.js:connect'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        sim.ctx.Bridge.send('connect', { deviceId: 'AA:AA:AA:AA:AA:AA' });
        sim.ctx.Bridge.send('connect', { deviceId: 'BB:BB:BB:BB:BB:BB' });
        await sim.advance(300);
        t.eq(connectCalls(sim).length, 1, 'the phone was asked to connect once');
        t.eq(connectCalls(sim)[0].id, 'AA:AA:AA:AA:AA:AA', 'to the first rower');
        t.eq(sim.ui().connected, true, 'and the app is connected');
        t.eq(sim.ui().screen, 'ready', 'the rower is ready to be rowed');
      }
    },
    {
      name: 'ble/connect-is-given-eight-seconds',
      covers: ['capacitor/bridge.src.js:connect', 'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        let options = null;
        sim.ctx.BleClient.connect = async function (id, onDisconnect, opts) {
          options = opts;
          await new Promise((_, reject) => {
            sim.clock.setTimeout(() => reject(new Error('the connection timed out')), opts.timeout);
          });
        };
        sim.ctx.Bridge.send('connect', { deviceId: DEVICE_ID });
        await sim.advance(10);
        await sim.advance(8000);
        t.eq(options && options.timeout, 8000, 'the app gives the phone eight seconds');
        t.eq(sim.text('connecting-label'), 'the connection timed out', 'the app says the connection timed out');
        t.eq(sim.ui().connected, false, 'nothing is connected');
        await sim.advance(2100);
        t.eq(sim.ui().screen, 'scan', 'and the app goes back to the scan');
      }
    },
    {
      name: 'ble/connect-fails-when-the-notifications-cannot-start',
      covers: ['capacitor/bridge.src.js:connect', 'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot({ native: { notificationsError: 'the notifications were refused' } });
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.pickDevice(0);
        t.eq(sim.text('connecting-label'), 'the notifications were refused', 'the app says what went wrong');
        t.eq(sim.ui().connected, false, 'nothing is connected');
        await sim.advance(2100);
        t.eq(sim.ui().screen, 'scan', 'the app goes back to the scan');
        t.eq(sim.native._ble.connectedId, DEVICE_ID, 'but the phone still holds the rower');
        // the bridge keeps the address of the rower it half-connected to:
        // a reconnect goes back to it
        const before = connectCalls(sim).length;
        sim.ctx.Bridge.send('reconnect');
        await sim.advance(200);
        t.eq(connectCalls(sim).length, before + 1, 'the app tries that rower again');
        t.eq(connectCalls(sim)[before].id, DEVICE_ID, 'the rower it half-connected to');
      }
    },

    // =================================================================
    // The frames
    // =================================================================
    {
      name: 'ble/the-first-frame-after-the-subscribe-is-dropped',
      covers: ['capacitor/bridge.src.js:onFtmsFrame', 'app/ftms_integration.js:ingestData'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        const stale = frame(26, { distance: 420, strokes: 180, elapsed: 900 });
        sim.pushBytes(stale);
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 0, 'the app never saw the stale frame');
        t.eq(sim.phase(), 'IDLE', 'and no session started');
        t.eq(sim.ui().screen, 'ready', 'the app still waits for the first stroke');
        const live = frame(24, { distance: 10, strokes: 4, elapsed: 2 });
        sim.pushBytes(live);
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 1, 'the next frame reached the app');
        t.eq(sim.phase(), 'ACTIVE', 'the session started');
        t.eq(sim.ui().screen, 'rowing', 'and the rower is rowing');
        t.eq(sim.session().samples[0].spm, 24, 'the cadence is the one the frame carried');
        t.eq(sim.session().samples[0].distance, 0,
          'and the session starts at zero: the machine counter of that moment is the baseline');
      }
    },
    {
      name: 'ble/a-frame-identical-to-the-previous-one-is-dropped',
      covers: ['capacitor/bridge.src.js:onFtmsFrame'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        const one = frame(20, { distance: 5, strokes: 2, elapsed: 1 });
        const two = frame(30, { distance: 6, strokes: 3, elapsed: 2 });
        sim.pushBytes(one);
        await sim.advance(1100);
        sim.pushBytes(one);
        await sim.advance(1100);
        sim.pushBytes(two);
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 1, 'only one frame reached the app');
        t.eq(sim.session().samples.length, 1, 'and only one sample was taken');
        t.eq(sim.session().samples[0].spm, 30, 'the one that was not a copy');
      }
    },
    {
      name: 'ble/a-frame-is-read-at-its-own-offset',
      covers: ['capacitor/bridge.src.js:onFtmsFrame'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        const stale = frame(26, { distance: 900, strokes: 300, elapsed: 60 });
        const live = frame(24, { distance: 42, strokes: 7, elapsed: 3 });
        const more = frame(22, { distance: 92, strokes: 12, elapsed: 4 });
        // the phone's buffer is shared: the frame does not start at zero
        sim.pushBytes(stale, 5);
        await sim.advance(1100);
        sim.pushBytes(live, 5);
        await sim.advance(1100);
        sim.pushBytes(more, 5);
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 2, 'the two frames were read');
        t.eq(sim.ctx.FtmsInternals.metrics.badPackets, 0, 'and none of them was misread');
        t.eq(sim.phase(), 'ACTIVE', 'and the session started');
        t.eq(sim.session().samples[0].spm, 24, 'the cadence is the one the frame carried');
        t.eq(sim.session().samples[1].spm, 22, 'and so is the next one');
        // 92 m on the machine, 42 m when the session started: the rest is rowed
        t.eq(sim.session().samples[1].distance, 50, 'and the distance is read from the right bytes');
      }
    },
    {
      name: 'ble/the-dropped-frames-are-marked-for-the-capture',
      covers: ['capacitor/bridge.src.js:noteDropped', 'app/capture.js:frame'],
      async run(t) {
        const sim = await t.boot({ config: { captureSession: true } });
        await t.helpers.loggedIn(sim);
        await connect(sim);
        const stale = frame(26, { distance: 420, strokes: 180, elapsed: 900 });
        const live = frame(24, { distance: 10, strokes: 4, elapsed: 2 });
        sim.pushBytes(stale);
        await sim.advance(100);
        sim.pushBytes(stale);
        await sim.advance(100);
        sim.pushBytes(live);
        await sim.advance(100);
        await sim.advance(8000);
        const chunks = sim.server.captures();
        t.check(chunks.length > 0, 'the capture reached the server');
        const frames = [];
        for (const c of chunks) for (const f of c.chunk.frames) frames.push(f);
        t.check(frames.some((f) => f[2] === 'first' && f[1] === stale.join(',')),
          'the stale frame is marked as the first one');
        t.check(frames.some((f) => f[2] === 'dup'), 'the copy is marked as a copy');
        t.check(frames.some((f) => f.length === 2 && f[1] === live.join(',')),
          'and the frame that was kept is recorded as it came');
      }
    },

    // =================================================================
    // The drop, and the way back
    // =================================================================
    {
      name: 'ble/an-unexpected-drop-opens-the-reconnecting-overlay',
      covers: ['capacitor/bridge.src.js:onUnexpectedDisconnect', 'app/controller.js:onDisconnected',
        'app/controller.js:attemptReconnect'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        await t.helpers.row(sim, { seconds: 3 });
        t.eq(sim.ui().screen, 'rowing', 'the session is under way');
        sim.native._setConnectError('the phone could not reach the rower');
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        t.check(sim.document.getElementById('reconnect-overlay').classList.contains('visible'),
          'the overlay is on the screen');
        t.eq(sim.ui().connected, true, 'the app still has the rower');
        t.eq(sim.ui().screen, 'rowing', 'and the session is not thrown away');
      }
    },
    {
      name: 'ble/three-tries-five-seconds-apart-then-it-gives-up',
      covers: ['app/controller.js:attemptReconnect', 'app/controller.js:stopReconnect', 'capacitor/bridge.src.js:send'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        sim.native._setConnectError('the phone could not reach the rower');
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        t.eq(connectCalls(sim).length, 2, 'the first try is sent at once');
        await sim.advance(5000);
        t.eq(connectCalls(sim).length, 3, 'the second try, five seconds later');
        await sim.advance(5000);
        t.eq(connectCalls(sim).length, 4, 'and the third');
        await sim.advance(5000);
        t.eq(sim.ui().overlay, null, 'after three tries the app stops asking');
        t.eq(sim.ui().connected, false, 'and knows the rower is gone');
        t.eq(connectCalls(sim).length, 4, 'no fourth try is made');
      }
    },
    {
      name: 'ble/a-connect-result-during-the-overlay-resumes-the-session',
      covers: ['app/controller.js:onConnectResult', 'app/controller.js:stopReconnect'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        await t.helpers.row(sim, { seconds: 2 });
        const samples = sim.session().samples.length;
        delayConnect(sim, 1000);
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        await sim.advance(1500);
        t.eq(sim.ui().overlay, null, 'the rower is back and the overlay is gone');
        t.eq(sim.ui().connected, true, 'the app is connected again');
        t.eq(sim.ui().screen, 'rowing', 'and the session is still there');
        t.eq(sim.phase(), 'ACTIVE', 'and still running');
        t.eq(sim.session().samples.length, samples, 'with the same samples');
      }
    },
    {
      name: 'ble/giving-up-by-hand-closes-the-overlay',
      covers: ['app/controller.js:doGiveUp', 'capacitor/bridge.src.js:disconnect'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        sim.native._setConnectError('the phone could not reach the rower');
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        const tries = connectCalls(sim).length;
        sim.call('doGiveUp');
        await sim.advance(100);
        t.eq(sim.ui().overlay, null, 'the rower gave up and the overlay is gone');
        t.eq(sim.ui().connected, false, 'the app knows the rower is gone');
        t.eq(sim.ui().scanning, false, 'and is not looking for one');
        t.eq(sim.ui().screen, 'home', 'the app goes back to the home screen');
        t.check(calls(sim, 'BleClient.disconnect').length >= 1, 'the phone was told to let the rower go');
        await sim.advance(6000);
        t.eq(connectCalls(sim).length, tries, 'and no more tries are made');
      }
    },
    {
      name: 'ble/a-late-answer-after-giving-up-moves-nothing',
      covers: ['app/controller.js:onConnectResult', 'app/controller.js:doGiveUp'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        delayConnect(sim, 2000);
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        sim.call('doGiveUp');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'home', 'the rower gave up and went home');
        const disconnects = calls(sim, 'BleClient.disconnect').length;
        await sim.advance(3000);
        t.eq(sim.ui().screen, 'home', 'the late answer moves nothing');
        t.eq(sim.ui().connected, false, 'the app is still not connected');
        t.eq(calls(sim, 'BleClient.disconnect').length, disconnects + 1,
          'but the rower it half-connected to is let go');
      }
    },
    {
      name: 'ble/the-reconnected-message-closes-the-overlay',
      covers: ['app/controller.js:onReconnected', 'capacitor/bridge.src.js:receive'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        sim.native._setConnectError('the phone could not reach the rower');
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        const tries = connectCalls(sim).length;
        sim.ctx.Bridge.receive(JSON.stringify({ action: 'reconnected' }));
        await sim.advance(100);
        t.eq(sim.ui().overlay, null, 'the message closes the overlay');
        await sim.advance(6000);
        t.eq(connectCalls(sim).length, tries, 'and the retries stop');
      }
    },
    {
      name: 'ble/a-drop-does-not-pause-under-the-reconnecting-overlay',
      covers: ['app/ftms_integration.js:tickInactivity', 'app/controller.js:isFtmsReconnecting',
        'app/ftms_integration.js:noteFtmsReconnected', 'app/ftms_integration.js:goPaused'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        await t.helpers.row(sim, { seconds: 3 });
        t.eq(sim.phase(), 'ACTIVE', 'the session is under way');

        sim.native._setConnectError('the phone could not reach the rower');
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');

        await sim.advance(6000);
        t.eq(sim.phase(), 'ACTIVE', 'the silence while reconnecting does not pause the session');
        t.check(!shown(sim, 'pauseDialog'), 'and the PAUSED dialog stays out of the way');
        t.eq(sim.ui().overlay, 'reconnect', 'the reconnect overlay is still the one on screen');

        // The rower comes back: the link is up and the session kept going.
        sim.ctx.Bridge.receive(JSON.stringify({ action: 'reconnected' }));
        await sim.advance(100);
        t.eq(sim.ui().overlay, null, 'the link is back');
        t.eq(sim.phase(), 'ACTIVE', 'and the session is still running');

        // The reconnect time is not held against the rower.
        await sim.advance(2000);
        t.eq(sim.phase(), 'ACTIVE', 'the time spent reconnecting is not counted as silence');
        await sim.advance(4000);
        t.eq(sim.phase(), 'PAUSED', 'then the real silence pauses the session');
        t.check(shown(sim, 'pauseDialog'), 'and the PAUSED dialog is up');
      }
    },
    {
      name: 'ble/a-late-connect-result-after-saving-moves-nothing',
      covers: ['app/controller.js:cancelReconnect', 'app/controller.js:onConnectResult',
        'app/controller.js:onLeaveRowing', 'app/ftms_integration.js:saveWorkout'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        await t.helpers.row(sim, { seconds: 3 });

        delayConnect(sim, 2000);
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');

        sim.call('saveWorkout');
        await sim.advance(800);
        t.eq(sim.ui().overlay, 'postWorkout', 'the workout card is up');
        t.eq(sim.ui().screen, 'connecting', 'the rowing screen has been left');

        const disconnects = calls(sim, 'BleClient.disconnect').length;
        await sim.advance(2500);
        t.eq(sim.ui().screen, 'connecting', 'the late answer does not jump back to the rowing screen');
        t.eq(sim.ui().overlay, 'postWorkout', 'the card stays up');
        t.eq(sim.phase(), 'IDLE', 'and no session is running');
        t.eq(calls(sim, 'BleClient.disconnect').length, disconnects + 1,
          'the rower it half-connected to is let go');
      }
    },
    {
      name: 'ble/a-failed-connect-does-not-pull-a-logged-out-app-back-to-scan',
      covers: ['app/controller.js:doLogoff', 'app/controller.js:clearConnectFailTimer',
        'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot({ native: { connectError: 'GATT error 133' } });
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.pickDevice(0);
        t.eq(sim.ui().screen, 'connecting', 'the connect attempt is waiting');

        sim.call('doLogoff');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'login', 'the rower logged off');
        t.eq(sim.ui().token, null, 'the account is gone');

        await sim.advance(2500);
        t.eq(sim.ui().screen, 'login', 'the failed connect does not pull the login screen back to the scan');
      }
    },
    {
      name: 'ble/logging-off-lets-the-rower-go-and-stops-any-session',
      covers: ['app/controller.js:doLogoff', 'app/ftms_integration.js:abortFtmsSession',
        'app/controller.js:canStartSession'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        t.eq(sim.ui().connected, true, 'the rower is connected on the start menu');
        const disconnects = calls(sim, 'BleClient.disconnect').length;

        sim.call('doLogoff');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'login', 'the app is on the login screen');
        t.eq(sim.ui().connected, false, 'the app no longer holds the rower');
        t.check(calls(sim, 'BleClient.disconnect').length > disconnects, 'the phone let the rower go');

        // A stroke can no longer start anything behind the login screen.
        sim.pushBytes(frame(24, { strokes: 5, distance: 40, elapsed: 10 }));
        await sim.advance(100);
        t.eq(sim.phase(), 'IDLE', 'no session starts behind the login screen');
        t.eq(sim.ui().screen, 'login', 'and the login screen stays');
      }
    },

    // =================================================================
    // What the bridge is told
    // =================================================================
    {
      name: 'ble/the-bridge-drops-what-it-cannot-read',
      covers: ['capacitor/bridge.src.js:receive', 'capacitor/bridge.src.js:send'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        const screen = sim.ui().screen;
        sim.ctx.Bridge.receive('{not json at all');
        t.check(sim.console.warn.some((l) => l.indexOf('dropping unparseable message') !== -1),
          'the bridge says it dropped an unreadable message');
        sim.ctx.Bridge.receive(JSON.stringify({ data: 'no action here' }));
        t.check(sim.console.warn.some((l) => l.indexOf('message with no action') !== -1),
          'and that a message without an action is no use');
        sim.ctx.Bridge.receive(JSON.stringify({ action: 'noSuchAction' }));
        t.check(sim.console.warn.some((l) => l.indexOf('Unknown action') !== -1),
          'and that it knows no such action');
        const warns = sim.console.warn.length;
        sim.ctx.Bridge.receive(null);
        sim.ctx.Bridge.receive('');
        t.eq(sim.console.warn.length, warns, 'an empty message is not even worth a word');
        t.eq(sim.ui().screen, screen, 'and nothing moved');
        // a message that is not a string is taken as it is
        sim.ctx.Bridge.receive({ action: 'scanResult', devices: [] });
        await sim.advance(50);
        t.includes(sim.text('device-list'), 'No rower found', 'a message that is not a string is taken as it is');
        sim.ctx.Bridge.send('noSuchOutgoing');
        t.check(sim.console.warn.some((l) => l.indexOf('unhandled outgoing action') !== -1),
          'the bridge says what it does not do');
      }
    },

    // =================================================================
    // The old host, the one the AppInventor bridge talks to
    // =================================================================
    {
      name: 'ble/the-appinventor-bridge-takes-a-raw-frame',
      covers: ['app/bridge.js:receive', 'app/bridge.js:looksLikeFtmsFrame', 'app/bridge.js:dispatch'],
      async run(t) {
        const sim = await t.boot({ bridge: 'appinventor' });
        await t.helpers.loggedIn(sim);
        sim.ctx.handleAppResponse(JSON.stringify({
          action: 'scanResult', devices: [{ id: DEVICE_ID + ' ' + DEVICE_NAME }]
        }));
        await sim.advance(100);
        t.eq(rowers(sim).length, 1, 'the rower is on the screen');
        await sim.pickDevice(0);
        t.check(sim.console.log.some((l) => l.indexOf('"action":"connect"') !== -1),
          'the app asked the host to connect');
        sim.ctx.handleAppResponse(JSON.stringify({ action: 'connectResult', success: true }));
        await sim.advance(200);
        t.eq(sim.ui().connected, true, 'the host said it worked');
        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        const bytes = frame(24, { distance: 10, strokes: 4, elapsed: 2 });
        sim.ctx.handleAppResponse(bytes.join(','));
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 1, 'the raw frame was read');
        t.eq(sim.phase(), 'ACTIVE', 'and it started the session');
        t.eq(sim.ui().screen, 'rowing', 'the rower is rowing');
      }
    },
    {
      name: 'ble/the-appinventor-bridge-takes-a-json-message',
      covers: ['app/bridge.js:receive', 'app/bridge.js:dispatch'],
      async run(t) {
        const sim = await t.boot({ bridge: 'appinventor' });
        await t.helpers.loggedIn(sim);
        sim.ctx.handleAppResponse(JSON.stringify({ action: 'connectResult', success: true }));
        await sim.advance(200);
        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        const bytes = frame(24, { distance: 10, strokes: 4, elapsed: 2 });
        sim.ctx.handleAppResponse(JSON.stringify({ action: 'ftmsData', data: bytes.join(',') }));
        await sim.advance(100);
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 1, 'the frame was read');
        t.eq(sim.phase(), 'ACTIVE', 'the session started');
        t.eq(sim.session().samples[0].spm, 24, 'with the cadence of the frame');
      }
    },
    {
      name: 'ble/the-appinventor-bridge-ignores-an-empty-message',
      covers: ['app/bridge.js:receive'],
      async run(t) {
        const sim = await t.boot({ bridge: 'appinventor' });
        await t.helpers.loggedIn(sim);
        const warns = sim.console.warn.length;
        sim.ctx.handleAppResponse('');
        sim.ctx.handleAppResponse(null);
        await sim.advance(50);
        t.eq(sim.console.warn.length, warns, 'an empty message is dropped without a word');
        t.eq(sim.ui().screen, 'home', 'and nothing moved');
      }
    },
    {
      name: 'ble/a-whole-session-through-the-appinventor-bridge',
      covers: ['app/bridge.js:send', 'app/bridge.js:receive', 'app/controller.js:doConnect',
        'app/ftms_integration.js:buildPayload'],
      async run(t) {
        const sim = await t.boot({ bridge: 'appinventor' });
        await t.helpers.loggedIn(sim);
        sim.ctx.handleAppResponse(JSON.stringify({
          action: 'scanResult', devices: [{ id: DEVICE_ID + ' ' + DEVICE_NAME }]
        }));
        await sim.advance(100);
        await sim.pickDevice(0);
        sim.ctx.handleAppResponse(JSON.stringify({ action: 'connectResult', success: true }));
        await sim.advance(200);
        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        await t.helpers.row(sim, { seconds: 8 });
        t.eq(sim.ui().screen, 'rowing', 'the session ran through the old bridge');
        t.check(sim.session().samples.length > 0, 'the frames were taken');
        await sim.save();
        t.eq(sim.server.workoutsOf(USER).length, 1, 'and the workout went to the server');
      }
    },

    // =================================================================
    // The queue of what could not go out
    // =================================================================
    {
      name: 'ble/the-offline-workout-waits-for-the-next-login',
      covers: ['capacitor/bridge.src.js:saveData', 'capacitor/bridge.src.js:reuploadStoredWorkouts',
        'capacitor/bridge.src.js:uploadAck', 'app/controller.js:onUploadWorkout',
        'app/controller.js:onWorkoutSave'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });
        await sim.save();
        t.eq(workoutKeys(sim).length, 1, 'the workout waits on the phone');
        t.eq(sim.server.workoutsOf(USER).length, 0, 'and the server has nothing');
        await t.helpers.loggedIn(sim);
        await sim.advance(1000);
        t.eq(sim.server.workoutsOf(USER).length, 1, 'the login sends the workout that was waiting');
        t.eq(workoutKeys(sim).length, 0, 'and the phone forgets it');
        t.eq(sim.native._prefs.get('token'), sim.ui().token, 'the token is kept for the next launch');
      }
    },
    {
      name: 'ble/connect-when-bluetooth-cannot-start',
      covers: ['capacitor/bridge.src.js:connect', 'capacitor/bridge.src.js:ensureBle',
        'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot({ native: { bleInitError: 'the Bluetooth adapter is off' } });
        await t.helpers.loggedIn(sim);
        // the phone reports a rower, but its Bluetooth is not up
        sim.ctx.Bridge.receive(JSON.stringify({
          action: 'scanResult', devices: [{ id: DEVICE_ID + ' ' + DEVICE_NAME }]
        }));
        await sim.advance(100);
        t.eq(rowers(sim).length, 1, 'the rower is on the screen');
        await sim.pickDevice(0);
        t.eq(sim.text('connecting-label'), 'Bluetooth is off - turn it on, then scan again',
          'the app says the Bluetooth is the problem');
        t.eq(connectCalls(sim).length, 0, 'and the phone was never asked to connect');
        t.eq(sim.ui().connected, false, 'nothing is connected');
        await sim.advance(2100);
        t.eq(sim.ui().screen, 'scan', 'the app goes back to the scan');
      }
    },
    {
      name: 'ble/a-disconnection-the-app-asked-for-is-not-an-accident',
      covers: ['capacitor/bridge.src.js:onUnexpectedDisconnect', 'app/controller.js:disconnectRower'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        // the phone tells the app the link is gone, even when the app asked for it
        const original = sim.ctx.BleClient.disconnect;
        sim.ctx.BleClient.disconnect = async function (id) {
          await original.call(sim.ctx.BleClient, id);
          if (sim.native._ble.onDisconnect) sim.native._ble.onDisconnect();
        };
        sim.call('disconnectRower');
        await sim.advance(300);
        t.eq(sim.ui().connected, false, 'the app let the rower go');
        t.eq(sim.ui().overlay, null, 'and does not take it for an accident');
        t.eq(connectCalls(sim).length, 1, 'no reconnect was tried');
      }
    },
    {
      name: 'ble/a-second-drop-does-not-start-a-new-retry',
      covers: ['app/controller.js:onDisconnected'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await connect(sim);
        sim.native._setConnectError('the phone could not reach the rower');
        sim.dropConnection();
        await sim.advance(100);
        t.eq(sim.ui().overlay, 'reconnect', 'the app asks to reconnect');
        const tries = connectCalls(sim).length;
        sim.dropConnection();
        await sim.advance(100);
        t.eq(connectCalls(sim).length, tries, 'the second drop starts no new try');
        t.eq(sim.ui().overlay, 'reconnect', 'and the app is still reconnecting');
      }
    },
    {
      name: 'ble/the-appinventor-bridge-drops-a-string-that-is-not-a-frame',
      covers: ['app/bridge.js:looksLikeFtmsFrame', 'app/bridge.js:receive'],
      async run(t) {
        const sim = await t.boot({ bridge: 'appinventor' });
        await t.helpers.loggedIn(sim);
        sim.ctx.handleAppResponse('44,11,48');
        t.eq(sim.console.warn.length, 1, 'a string too short to be a frame is dropped');
        t.check(sim.console.warn.some((l) => l.indexOf('dropping unparseable message') !== -1),
          'and the bridge says so');
        sim.ctx.handleAppResponse('44,11,48,4,0,10,0,0,150,0,120,0,4,0,0,0,255,0,2,x');
        t.eq(sim.console.warn.length, 2, 'and so is a frame with something that is not a number in it');
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 0, 'the app saw no frame');
        t.eq(sim.ui().screen, 'home', 'and nothing moved');
      }
    },
    {
      name: 'ble/stop-the-scan-from-the-scan-screen',
      covers: ['app/controller.js:stopScan'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await sim.scan();
        await sim.scan();
        sim.document.getElementById('scan-active').querySelector('button').click();
        await sim.advance(100);
        t.eq(sim.ui().screen, 'home', 'a rower with an account goes home');
        t.eq(sim.ui().scanning, false, 'and the scan is over');
        const alone = await t.boot();
        await alone.scan();
        await alone.scan();
        alone.document.getElementById('scan-active').querySelector('button').click();
        await alone.advance(100);
        t.eq(alone.ui().screen, 'scan', 'with no account, the scan screen stays');
        t.eq(alone.ui().scanning, false, 'and the scan is over all the same');
      }
    },
    {
      name: 'ble/a-stored-workout-that-cannot-be-read-stays-in-the-queue',
      covers: ['app/controller.js:onUploadWorkout', 'capacitor/bridge.src.js:reuploadStoredWorkouts'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });
        await sim.save();
        const keys = workoutKeys(sim);
        t.eq(keys.length, 1, 'the workout waits on the phone');
        sim.native._prefs.set(keys[0], 'not a workout at all');
        await t.helpers.loggedIn(sim);
        await sim.advance(1000);
        t.eq(sim.server.workoutsOf(USER).length, 0, 'the server got nothing');
        t.eq(workoutKeys(sim).length, 1, 'and the phone keeps what it cannot read');
        t.check(sim.console.error.some((l) => l.indexOf('unparseable stored workout') !== -1),
          'the app says why: ' + sim.console.error.join(' | '));
      }
    },
    {
      name: 'ble/the-token-is-stored-and-cleared-by-the-answer',
      covers: ['capacitor/bridge.src.js:onLoginResult', 'app/controller.js:doLogoff',
        'app/controller.js:goOffline'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        t.eq(sim.native._prefs.get('token'), sim.ui().token,
          'the token is kept on the phone for the next launch');
        sim.call('doLogoff');
        await sim.advance(200);
        t.eq(sim.native._prefs.get('token'), '', 'a refused login clears it');
        // a network that is not there is not a refusal
        const alone = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('token', w.server.issueToken(USER));
            w.server.fault('/rpc/validate_token', { mode: 'network' });
          }
        });
        t.eq(alone.ui().offline, true, 'the app knows it is alone');
        t.check(!!alone.native._prefs.get('token'), 'but the token is kept for when the network comes back');
      }
    },
    {
      name: 'ble/the-appinventor-bridge-drops-a-numeric-string-too-short-to-be-a-frame',
      covers: ['app/bridge.js:looksLikeFtmsFrame', 'app/bridge.js:receive'],
      async run(t) {
        const sim = await t.boot({ bridge: 'appinventor' });
        await t.helpers.loggedIn(sim);

        // Ten numbers: a rower frame carries at least twenty of them, so
        // this is not one, whatever it looks like.
        sim.ctx.handleAppResponse('1,2,3,4,5,6,7,8,9,10');
        t.eq(sim.console.warn.length, 1, 'a numeric string too short to be a frame is dropped');
        t.check(sim.console.warn.some((l) => l.indexOf('dropping unparseable message') !== -1),
          'and the bridge says so');
        t.eq(sim.ctx.FtmsInternals.metrics.packets, 0, 'the app saw no frame');
        t.eq(sim.ui().screen, 'home', 'and nothing moved');
      }
    },
    {
      name: 'ble/the-appinventor-bridge-sends-its-messages-once',
      covers: ['app/bridge.js:send'],
      async run(t) {
        const sent = [];
        const sim = await t.boot({
          bridge: 'appinventor',
          appInventor: { setWebViewString: (s) => { sent.push(s); } }
        });
        await t.helpers.loggedIn(sim);
        await sim.scan();

        t.check(sent.length > 0, 'the app talks to the shell');
        for (const s of sent) {
          let parsed = null;
          let ok = true;
          try { parsed = JSON.parse(s); } catch (e) { ok = false; }
          t.check(ok, 'every message is JSON');
          t.check(parsed !== null && typeof parsed === 'object',
            'and the shell reads an object out of it, not a string');
        }
      }
    }
  ]
};
