'use strict';
// =====================================================================
// dev/sim/mutants/network.js - the network layer's defects.
//
// One realistic mistake per entry: the wrong header, the wrong path, the
// wrong deadline, the wrong line of a frame, a missing retry, an inverted
// condition. Each one is something a user would notice on the phone.
//
// Run them with: node dev/sim/mutation.js --only=...
// =====================================================================

module.exports = [
  {
    id: 'api-list-not-array',
    file: 'app/api.js',
    note: 'a list call that is not a list comes back whole, so the list of past sessions is broken',
    find: 'return Array.isArray(arr) ? arr : [];',
    replace: 'return arr;'
  },
  {
    id: 'api-last-row',
    file: 'app/api.js',
    note: 'a call that answers with several rows takes the last one instead of the first, so the wrong session is shown',
    find: 'return Array.isArray(arr) ? arr[0] : arr;',
    replace: 'return Array.isArray(arr) ? arr[arr.length - 1] : arr;'
  },
  {
    id: 'api-content-type',
    file: 'app/api.js',
    note: 'the body is no longer sent as JSON, so the server refuses every call',
    find: "headers: { 'Content-Type': 'application/json' },",
    replace: "headers: { 'Content-Type': 'text/plain' },"
  },
  {
    id: 'api-save-timeout',
    file: 'app/api.js',
    note: 'the caller\'s own deadline is thrown away, so saving a workout and sending a capture give up after 10 s instead of 30 s',
    find: 'return request(path, body, timeoutMs || CALL_TIMEOUT_MS).then(function (arr) {',
    replace: 'return request(path, body, CALL_TIMEOUT_MS).then(function (arr) {'
  },
  {
    id: 'bridge-ftms-min-bytes',
    file: 'app/bridge.js',
    note: 'a short numeric string is accepted as a rower frame, so the session shows nonsense',
    find: 'var FTMS_MIN_BYTES = 20;',
    replace: 'var FTMS_MIN_BYTES = 8;'
  },
  {
    id: 'bridge-legacy-action',
    file: 'app/bridge.js',
    note: 'a raw frame from the AppInventor shell goes to no handler, so the session never starts',
    find: "dispatch({ action: 'ftmsData', data: json.trim(), legacy: true });",
    replace: "dispatch({ action: 'ftmsdata', data: json.trim(), legacy: true });"
  },
  {
    id: 'bridge-double-encode',
    file: 'app/bridge.js',
    note: 'the messages the app sends are encoded twice, so the AppInventor shell understands nothing',
    find: 'ai.setWebViewString(payload);',
    replace: 'ai.setWebViewString(JSON.stringify(payload));'
  },
  {
    id: 'cap-byte-offset',
    file: 'capacitor/bridge.src.js',
    note: 'the frame is read from the start of the shared buffer, so speed and heart rate are wrong',
    find: 'var bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);',
    replace: 'var bytes = new Uint8Array(value.buffer);'
  },
  {
    id: 'cap-first-frame-remembered',
    file: 'capacitor/bridge.src.js',
    note: 'the stale first reading is no longer remembered, so the rower replaying it starts a session by itself',
    find: "if (skipNextFrame) { skipNextFrame = false; previousData = csv; noteDropped(csv, 'first'); return; }",
    replace: "if (skipNextFrame) { skipNextFrame = false; noteDropped(csv, 'first'); return; }"
  },
  {
    id: 'cap-connect-timeout',
    file: 'capacitor/bridge.src.js',
    note: 'connecting to the rower gives up after 0.8 s instead of 8 s, so it fails on a slow phone',
    find: '{ timeout: 8000 }',
    replace: '{ timeout: 800 }'
  },
  {
    id: 'cap-offline-token',
    file: 'capacitor/bridge.src.js',
    note: 'the offline guard is gone, so a network blip wipes the saved session and the app asks for the password again',
    find: '} else if (!data.offline) {',
    replace: '} else {'
  },
  {
    id: 'capture-record-timestamp',
    file: 'app/capture.js',
    note: 'a record carries the clock of the phone instead of the milliseconds since the capture opened, so a replay cannot line up',
    find: 'record[0] = t - current.t0;',
    replace: 'record[0] = t;'
  },
  {
    id: 'capture-meta-every-chunk',
    file: 'app/capture.js',
    note: 'the meta (build, screen, clock zone) is written in every chunk instead of the first one only',
    find: 'if (current.seq === 0 && current.meta) body.meta = current.meta;',
    replace: 'if (current.meta) body.meta = current.meta;'
  },
  {
    id: 'capture-no-retry',
    file: 'app/capture.js',
    note: 'the retry is never armed, so a chunk that failed never goes out again and the recording stays on the phone',
    find: 'retryTimer = cfg.setTimer(function () { retryTimer = null; drain(); }, RETRY_MS);',
    replace: 'retryTimer = null;'
  },
  {
    id: 'capture-not-logged-in',
    file: 'app/capture.js',
    note: 'not being logged in is shown as the server being down, so the badge lies about the network',
    find: "if (!(e && e.notLoggedIn)) stats.server = 'down';",
    replace: "if (e && e.notLoggedIn) stats.server = 'down';"
  }
];
