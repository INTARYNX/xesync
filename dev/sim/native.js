'use strict';
// =====================================================================
// dev/sim/native.js - the phone's native plugins, as doubles the
// simulation drives: Bluetooth, Preferences, status bar, keep awake.
//
// The doubles can fail the way the phone fails: Bluetooth that refuses
// to start, a connect that times out, a storage that is full, a device
// that drops the connection in the middle of a session.
// =====================================================================

function makeNative(opts) {
  opts = opts || {};
  // What the phone already had in its store when the app starts.
  const prefs = new Map(Object.entries(opts.prefs || {}));
  const calls = [];
  const ble = {
    initialized: false,
    initError: opts.bleInitError || null,
    scanning: false,
    scanCallback: null,
    connectedId: null,
    notifyCb: null,
    onDisconnect: null,
    connectError: opts.connectError || null,
    notificationsError: opts.notificationsError || null,
    frames: [],
    dropped: []
  };
  let exited = false;
  let storageFails = opts.storageFails || false;

  const BleClient = {
    async initialize() {
      calls.push({ call: 'BleClient.initialize' });
      if (ble.initError) throw new Error(ble.initError);
      ble.initialized = true;
    },
    async requestLEScan(options, cb) {
      calls.push({ call: 'BleClient.requestLEScan' });
      if (opts.scanError) throw new Error(opts.scanError);
      ble.scanning = true;
      ble.scanCallback = cb;
    },
    async stopLEScan() { calls.push({ call: 'BleClient.stopLEScan' }); ble.scanning = false; },
    async connect(id, onDisconnect, options) {
      calls.push({ call: 'BleClient.connect', id: id });
      if (ble.connectError) throw new Error(ble.connectError);
      ble.connectedId = id;
      ble.onDisconnect = onDisconnect;
    },
    async startNotifications(id, service, char, cb) {
      calls.push({ call: 'BleClient.startNotifications', id: id });
      if (ble.notificationsError) throw new Error(ble.notificationsError);
      ble.notifyCb = cb;
    },
    async disconnect(id) { calls.push({ call: 'BleClient.disconnect', id: id }); ble.connectedId = null; }
  };

  const Preferences = {
    async get(o) {
      calls.push({ call: 'Preferences.get', key: o.key });
      if (storageFails && o.key.indexOf('workout_') === 0) throw new Error('storage full');
      return { value: prefs.has(o.key) ? prefs.get(o.key) : null };
    },
    async set(o) {
      calls.push({ call: 'Preferences.set', key: o.key });
      if (storageFails && o.key.indexOf('workout_') === 0) throw new Error('storage full');
      prefs.set(o.key, o.value);
    },
    async keys() { return { keys: [...prefs.keys()] }; },
    async remove(o) { calls.push({ call: 'Preferences.remove', key: o.key }); prefs.delete(o.key); }
  };

  return {
    BleClient: BleClient,
    Preferences: Preferences,
    KeepAwake: { async keepAwake() { calls.push({ call: 'KeepAwake.keepAwake' }); } },
    StatusBar: {
      async setBackgroundColor() { calls.push({ call: 'StatusBar.setBackgroundColor' }); },
      async setStyle() { calls.push({ call: 'StatusBar.setStyle' }); }
    },
    Style: { Dark: 'dark' },
    App: {
      addListener(name) { calls.push({ call: 'App.addListener', name: name }); },
      async exitApp() { exited = true; }
    },
    // -- what the simulation drives ----------------------------------
    _ble: ble,
    _prefs: prefs,
    _calls: calls,
    _exited: () => exited,
    _setStorageFails(v) { storageFails = !!v; },
    _setBleInitError(msg) { ble.initError = msg || null; ble.initialized = false; },
    _setConnectError(msg) { ble.connectError = msg || null; },
    // A device the scan finds. The bridge only keeps the ones named XEBEX.
    pushDevice(id, name) {
      if (!ble.scanCallback) throw new Error('no scan in progress');
      ble.scanCallback({ device: { deviceId: id, name: name }, localName: name });
    },
    // One notification, exactly as the phone delivers it: a view on a
    // buffer that may be shared, so byteOffset matters.
    pushFrame(bytes, offset) {
      if (!ble.notifyCb) throw new Error('not subscribed to notifications');
      const off = offset || 0;
      const backing = new Uint8Array(bytes.length + off + 8);
      backing.set(bytes, off);
      ble.frames.push(bytes.join(','));
      ble.notifyCb({ buffer: backing.buffer, byteOffset: off, byteLength: bytes.length });
    },
    // The rower goes away without being asked.
    dropConnection() {
      if (!ble.onDisconnect) throw new Error('not connected');
      ble.connectedId = null;
      ble.onDisconnect();
    }
  };
}

module.exports = { makeNative };
