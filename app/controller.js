// =====================================================================
// controller.js - orchestration. The only module that ties the others
// together: handles user actions and bridge messages, updates state,
// then calls view / api / bridge. Holds no DOM code and no raw fetch.
// =====================================================================

// -- Boot ------------------------------------------------------------
(function init() {
  var params = new URLSearchParams(window.location.search);
  ui.offline = !navigator.onLine;
  ui.debug   = params.get('debug') === 'true';

  Bridge.setHandlers(capturedHandlers({
    autoLogin:     onAutoLogin,
    scanResult:    function (m) { showDevices(m); },
    connectResult: onConnectResult,
    disconnected:  onDisconnected,
    reconnected:   onReconnected,
    ftmsData:      function (m) { onFtmsData(m.data); },
    saveAck:       function ()  {},
    uploadWorkout: onUploadWorkout,
    tagCleared:    function ()  {},
    goHome:        showHome
  }));

  if (XESYNC_CONFIG.captureSession) startCapture();

  bootTimer = setTimeout(finishBoot, 1500);

  document.addEventListener('DOMContentLoaded', function () {
    render();
    var tbarVersion = document.getElementById('tbar-version');
    if (tbarVersion) tbarVersion.textContent = 'v' + XESYNC_CONFIG.appVersion;
    if (params.get('offline') === 'true') goOffline();
    // Strip stray spaces (common from mobile autocorrect) on blur
    ['username', 'reg-username'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('blur', function () { el.value = el.value.trim(); });
    });
  });

  window.addEventListener('online',  function () { ui.offline = false; render(); });
  window.addEventListener('offline', function () { ui.offline = true;  render(); });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && ui.screen === 'login') doLogin();
  });

  window.addEventListener('message', function (e) {
    if (!e.data) return;
    if (e.data.type === 'shaderReady') {
      // The scene lives in this window, or - in the dev viewer - in the page
      // that embeds the app and relays what the frame told it. Nobody else
      // gets to take the loading screen away.
      var fromScene = e.source === window || e.source === window.parent;
      var sameOrigin = !e.origin || e.origin === 'null' || !window.location ||
        !window.location.origin || e.origin === window.location.origin;
      if (fromScene && sameOrigin) hideLoadingOverlay();
      return;
    }
    if (e.data.type === 'tokenExpired') {
      // Only the dashboard in our own frame may say the account is gone, and
      // only from the home page the app was configured with.
      var homeFrame = document.getElementById('home-frame');
      if (!homeFrame || e.source !== homeFrame.contentWindow) return;
      var expectedOrigin = originOfUrl(XESYNC_CONFIG.apexHomeUrl);
      if (expectedOrigin && e.origin !== expectedOrigin) return;
      // The account is gone: a connect attempt still waiting would take
      // the app back to the scan list in a moment, on a screen the rower
      // has just been thrown out of.
      clearConnectFailTimer();
      ui.token = null; ui.username = null;
      setUserBadge('');
      // The account is gone, but the rower is rowing: the session goes on
      // and its workout is stored on the phone. Asking them to log in now
      // would throw the session away for nothing.
      if (sessionInProgress()) { render(); return; }
      setLoginStatus('Session expired. Please log in again.');
      goScreen('login');
    }
  });

  window.addEventListener('hashchange', function () {
    if (window.location.hash.indexOf('#data=') === 0) ingestData(null);
  });
})();

var bootTimer = null;

// The game layer's state for the current run. One object, created once
// and reset at every session start - run_score.js owns everything else
// about it.
var runState = RunScore.createRun();

// The course of the day: the same conditions and the same par for
// everyone rowing today. Drawn from the local date and hour, so no
// server is involved and every device agrees.
var dailyCourse = null;

// The profile of the ghost of the best run, once it has been fetched.
var ghostProfile = null;
// Which lookup of the ghost is the current one. A mode change or a new session
// starts another; the answer of an older lookup is then dropped.
var ghostLoadSeq = 0;

// --- The dressing ----------------------------------------------------
//
// What the boat wears is read off the rower's history: how many
// sessions they have done (see costume.js). The count is cached on the
// phone, so a session started without a network still wears the right
// livery, and the server's count replaces it as soon as it answers.
var sessionCount = 0;
var currentLivery = null;

// What the phone keeps for a rower is that rower's own: scoped by the account
// AND the server it logged in to. The keys used to be one for the whole
// phone, so a ghost to race or a livery earned on one account dressed the
// next - a session on a new account raced a stranger's best run (seen on a
// real session: a 20-minute, 4 km ghost for an account with no workout).
// The account as a storage key: the server treats a name in any case as the
// same account, so the phone must too - a login typed in capitals must find
// the ghost, the count and the settings of the same rower.
function accountKey() { return (ui.username || 'guest').toLowerCase(); }
// The scope a key is written under: the account, and the server it belongs to.
function cacheScopeOf(name) {
  return name + '@' + ((typeof XESYNC_CONFIG !== 'undefined' && XESYNC_CONFIG.apiBaseUrl) || '');
}

// The settings of an account were written under the name as the server
// spelled it, before the name was folded to lower case. A rower whose
// account is written with capitals still has them under that spelling:
// read there once, write them back under the folded name, and the
// settings follow the rower instead of being lost.
function readAccountKey(keyFor) {
  var key = keyFor(accountKey());
  try {
    var raw = localStorage.getItem(key);
    if (raw != null) return raw;
    var oldKey = keyFor((ui.username || 'guest'));
    if (oldKey === key) return null;
    var old = localStorage.getItem(oldKey);
    if (old == null) return null;
    localStorage.setItem(key, old);
    localStorage.removeItem(oldKey);
    return old;
  } catch (e) { return null; }
}

// The old, phone-wide keys. Nobody can say whose they were, so they are dropped.
function dropLegacyCaches() {
  try {
    localStorage.removeItem('xesync.ghostProfile.v1');
    localStorage.removeItem('xesync.sessionCount.v1');
  } catch (e) {}
}

function sessionCountKey(name) { return 'xesync.sessionCount.v2.' + cacheScopeOf(name || accountKey()); }

function loadCachedSessionCount() {
  dropLegacyCaches();
  try {
    var raw = parseInt(readAccountKey(sessionCountKey), 10);
    return (isFinite(raw) && raw > 0) ? raw : 0;
  } catch (e) { return 0; }
}

function saveCachedSessionCount(n) {
  try { localStorage.setItem(sessionCountKey(), String(n)); } catch (e) {}
}

// Put the outfit on the scene: the livery the history has earned, and
// the theme of the hour. Returns whether the livery changed - the one
// thing the game announces by itself.
function applyCostume(count, course) {
  if (typeof Costume === 'undefined') return false;
  // With the dressing off, the scene wears what it wore before there
  // was a dressing: the boat's own colours, the first land, no grade.
  var dressed = gameFeatures().dressing;
  var outfit = dressed ? Costume.outfit(count, course) : Costume.plain();
  var previous = currentLivery;
  currentLivery = outfit.livery;
  if (typeof setCostume === 'function') setCostume(outfit);
  var changed = dressed && Costume.changed(previous, outfit.livery);
  if (dressed && typeof RunScore !== 'undefined') {
    RunScore.setLivery(runState, {
      key: outfit.livery.key,
      name: outfit.livery.name,
      changed: changed
    });
  }
  return changed;
}

// The count of sessions done, from the server.
function setSessionCount(n) {
  if (typeof n !== 'number' || !isFinite(n) || n < 0) return;
  var count = Math.floor(n);
  if (count === sessionCount) return;
  sessionCount = count;
  saveCachedSessionCount(count);
  applyCostume(sessionCount, dailyCourse);
}

// The speed the rower is known to hold, in metres a second: what the koi
// swims from. The app reads it from the account's own runs, and a replay
// has to be given the same one - without it the koi of the replay swims at
// another speed, and the replay is not the session it recorded.
function setKnownSpeedForRun(mps) {
  if (typeof RunScore === 'undefined') return;
  RunScore.setKnownSpeed(runState, mps);
}

// The ghost is kept on the phone as well as on the server. The profile
// comes from the server, but a session started without a network should
// still have something to race against - the cached profile of the last
// known best run.
function ghostCacheKey(name) { return 'xesync.ghostProfile.v2.' + cacheScopeOf(name || accountKey()); }
// The server answered and this rower has no run worth racing: whatever is kept
// is not theirs to race, or is gone. The cache is for a session with no
// network, not for one that has just been told there is nothing.
function forgetGhost() {
  ghostProfile = null;
  try { localStorage.removeItem(ghostCacheKey()); } catch (e) {}
  if (typeof setGhostProfile === 'function') setGhostProfile(null);
}
function loadCachedGhost() {
  dropLegacyCaches();
  try {
    var raw = readAccountKey(ghostCacheKey);
    if (!raw) return null;
    var profile = JSON.parse(raw);
    return (profile && profile.points && profile.points.length) ? profile : null;
  } catch (e) { return null; }
}
function saveCachedGhost(profile) {
  try {
    if (profile) localStorage.setItem(ghostCacheKey(), JSON.stringify(profile));
  } catch (e) {}
}
function finishBoot() {
  if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
  hideBootSplash();
}

// -- Login / auth ----------------------------------------------------
// Fire-and-forget Bridge.send whose result we don't need, but whose
// rejection (Capacitor's Preferences calls can throw) must not become an
// unhandled promise rejection.
function sendBridge(action, data) {
  var p = Bridge.send(action, data);
  if (p && typeof p.catch === 'function') {
    p.catch(function (e) { console.error('[bridge] ' + action + ' failed', e); });
  }
}
function sendLoginResult(data) { sendBridge('loginResult', data); }

// -- Auto login ------------------------------------------------------
// The answer to the boot-time check belongs to the moment it was
// asked. A server that is not there makes the phone wait for the
// network to give up - a minute, sometimes - and by then the rower may
// have logged in by hand, or be in the middle of a session. An answer
// about the past must not throw them out of what they are doing now,
// so it is acted on only while it is still the question being asked.
var autoLoginScreen = null;

function onAutoLogin(msg) {
  if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
  if (!msg.token) { goScreen('login'); hideBootSplash(); return; }
  autoLoginScreen = ui.screen;
  Api.validateToken(msg.token)
    .then(function (data) {
      hideBootSplash();
      // Stale answer: the app has moved on since the question was
      // asked - the rower logged in by hand, or started a session.
      // What they are doing now is the truth, not this answer.
      if (ui.screen !== autoLoginScreen) return;
      if (data && data.status === 'success') {
        setSession(msg.token, data.username);
        sendLoginResult({ success: true, token: msg.token, username: data.username });
        setLoginStatus('');
        showHome();
      } else {
        setLoginStatus('Session expired: ' + ((data && data.error) || 'invalid token'));
        clearSession();
        sendLoginResult({ success: false, error: (data && data.error) || 'invalid token' });
        goScreen('login');
      }
    })
    .catch(function (e) {
      hideBootSplash();
      // A network that is not there is not a refusal, and it is not a
      // reason to take the rower out of what they are doing. The app
      // learns it is alone, and leaves them to their session.
      if (ui.screen !== autoLoginScreen) { ui.offline = true; render(); return; }
      setLoginStatus('Network error: ' + e.message);
      goOffline();
    });
}

// Show the password while it is typed, then hide it again. A letter
// swapped on a phone keyboard cannot be seen while the field is masked, so
// the rower had no way to tell a wrong password from a wrong account.
function togglePassword() {
  var pw = document.getElementById('password');
  var btn = document.getElementById('pw-toggle');
  if (!pw || !btn) return;
  var show = pw.type === 'password';
  pw.type = show ? 'text' : 'password';
  btn.classList.toggle('on', show);
  btn.setAttribute('aria-label', show ? 'hide password' : 'show password');
  btn.setAttribute('title', show ? 'hide password' : 'show password');
  pw.focus();
}

// The server refused the password - it is not a network problem and not
// an unverified account.
function badPassword(data) {
  if (data && data.status === 'success' && data.token) return false;
  return /invalid username or password/i.test((data && data.error) || '');
}

function doLogin() {
  var u = document.getElementById('username').value.trim();
  var pTyped = document.getElementById('password').value;
  // A space at the end of the password comes from the keyboard, not from
  // the account: it is dropped before the call. If the account's password
  // really ends with a space, the second call below gets in.
  var p = pTyped.trim();
  if (!u || !pTyped) { setLoginStatus('Username and password required'); return; }
  setLoginStatus('');
  var resendBtn = document.getElementById('login-resend');
  if (resendBtn) resendBtn.style.display = 'none';
  var btn = document.querySelector('#screen-login .btn');
  btn.disabled = true; btn.textContent = 'LOGGING IN...';
  Api.login(u, p)
    .then(function (data) {
      if (badPassword(data) && pTyped !== p) {
        return Api.login(u, pTyped).then(function (data2) { return { data: data2 }; });
      }
      return { data: data };
    })
    .then(function (answer) {
      var data = answer.data;
      btn.disabled = false; btn.textContent = 'LOGIN';
      if (data && data.status === 'success' && data.token) {
        setSession(data.token, u);
        sendLoginResult({ success: true, token: data.token, username: u });
        showHome();
      } else {
        var err = (data && data.error) || 'Login failed';
        // A refused password is nearly always a mistyped one - two letters
        // swapped on a phone keyboard. The field keeps that wrong text, so
        // pressing LOGIN again sends the same wrong password and is refused
        // again. Clear it, put the cursor back, and say what went wrong.
        // Any other refusal (an account not verified, a server error) is not
        // the password's fault: what the rower typed stays in the field.
        var pw = document.getElementById('password');
        var wrong = /invalid username or password/i.test(err);
        // The account is there but the confirmation mail never arrived:
        // the login is refused and the rower is told what to do about it.
        var notVerified = /verify your email/i.test(err);
        if (wrong) {
          pw.value = '';
          try { pw.focus(); } catch (e) {}
        }
        setLoginStatus(wrong ? 'Wrong password. Type it again.' : err);
        var resend = document.getElementById('login-resend');
        if (resend) resend.style.display = notVerified ? '' : 'none';
        sendLoginResult({ success: false, error: err });
      }
    })
    .catch(function (e) {
      btn.disabled = false; btn.textContent = 'LOGIN';
      console.error(e);
      goOffline();
    });
}

function doRegister() {
  var u = document.getElementById('reg-username').value.trim();
  var e = document.getElementById('reg-email').value.trim();
  var p = document.getElementById('reg-password').value.trim();
  if (!u || !e || !p) { setRegisterStatus('All fields required'); return; }
  if (!document.getElementById('reg-consent').checked) {
    setRegisterStatus('You must accept the privacy policy to continue'); return;
  }
  setRegisterStatus('');
  var btn = document.querySelector('#screen-register .btn.primary');
  btn.disabled = true; btn.textContent = 'CREATING...';
  Api.register(u, e, p)
    .then(function (data) {
      btn.disabled = false; btn.textContent = 'CREATE';
      if (data && data.status === 'success') {
        document.getElementById('reg-password').value = '';
        registeredEmail = e;
        showResendOverlay(false);
      } else {
        setRegisterStatus((data && data.error) || 'Registration failed');
      }
    })
    .catch(function (err) {
      btn.disabled = false; btn.textContent = 'CREATE';
      setRegisterStatus('Network error: ' + err.message);
    });
}

// The address the account was made with, so a new link can be asked for
// without making the rower type it again.
var registeredEmail = '';

// The overlay that carries the confirmation mail. askEmail true means the
// rower types the address again: on the login screen only the username
// is known, never the mail.
function showResendOverlay(askEmail) {
  var title = document.getElementById('resend-title');
  var sub = document.getElementById('resend-subtitle');
  var input = document.getElementById('resend-email');
  var btn = document.getElementById('resend-btn');
  var status = document.getElementById('resend-status');
  if (!title || !btn) return;
  status.style.display = 'none';
  if (askEmail) {
    title.textContent = 'SEND NEW LINK';
    sub.textContent = 'the email you used to sign up';
    input.style.display = '';
    input.value = '';
    btn.textContent = 'SEND LINK';
  } else {
    title.textContent = 'CHECK YOUR EMAIL';
    sub.textContent = 'the link is in your inbox - if not, check the spam folder';
    input.style.display = 'none';
    btn.textContent = 'RESEND LINK';
  }
  openOverlay('registerSuccess');
}

// Ask for the confirmation link again. The answer is always the same, so
// this never says whether the address is known.
function doResendVerification() {
  var input = document.getElementById('resend-email');
  var status = document.getElementById('resend-status');
  var btn = document.getElementById('resend-btn');
  var typed = input && input.style.display !== 'none' ? input.value.trim() : '';
  var email = typed || registeredEmail;
  if (!email) {
    status.textContent = 'TYPE YOUR EMAIL';
    status.style.display = '';
    return;
  }
  btn.disabled = true;
  Api.resendVerification(email)
    .then(function (data) {
      btn.disabled = false;
      status.textContent = (data && data.status === 'success')
        ? 'LINK SENT - CHECK YOUR MAIL'
        : ((data && data.error) || 'COULD NOT SEND');
      status.style.display = '';
    })
    .catch(function () {
      btn.disabled = false;
      status.textContent = 'NO CONNECTION';
      status.style.display = '';
    });
}

function hideRegisterSuccess() { goScreen('login'); }

function setSession(token, username) {
  ui.token = token; ui.username = username;
  setUserBadge(username);
  // A login makes the capture queue sendable: what could not go out while
  // there was no session goes now.
  capFlush();
}
function clearSession() {
  ui.token = null; ui.username = null;
  setUserBadge('');
}

// -- Offline ---------------------------------------------------------
// A network that is not there is not a reason to take the rower out of
// what they are doing. A session under way goes on - the workout is
// stored on the phone when it ends - and only a screen that was
// waiting for the network changes.
function goOffline() {
  ui.offline = true;
  sendLoginResult({ success: false, offline: true });
  if (sessionInProgress()) { render(); return; }
  goScreen('scan');
}

// Is a session under way? The rower is rowing, or the screen is waiting
// for the first stroke of one. A rower who is rowing is never pulled
// out of it by anything the network does.
function sessionInProgress() {
  return ui.connected || ui.screen === 'ready' || ui.screen === 'rowing';
}

// -- Home ------------------------------------------------------------
// The origin of an http(s) URL, or null when there is none to trust - a
// page with no origin (about:blank) or a non-web scheme. Written without
// relying on URL, which some minimal test pages do not provide.
function originOfUrl(url) {
  if (!url) return null;
  try {
    if (typeof URL !== 'undefined') {
      var u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
      return null;
    }
  } catch (e) {}
  var m = /^(https?:\/\/[^\/?#]+)/i.exec(String(url));
  return m ? m[1] : null;
}

function showHome() {
  clearConnectFailTimer();
  stopRowingScene();
  var iframe = document.getElementById('home-frame');
  // The token goes only to the home page the app was configured with, never
  // to whatever origin the frame might have been steered to.
  var targetOrigin = originOfUrl(XESYNC_CONFIG.apexHomeUrl) || '*';
  var sendToken = function () {
    iframe.contentWindow.postMessage({ type: 'token', token: ui.token }, targetOrigin);
  };
  if (iframe.src && iframe.src !== 'about:blank' && iframe.src.indexOf(XESYNC_CONFIG.apexHomeUrl) === 0) {
    sendToken();
  } else {
    iframe.onload = sendToken;
    iframe.src = XESYNC_CONFIG.apexHomeUrl;
  }
  goScreen('home');
}

// -- Exit / logoff ---------------------------------------------------
function doExit() {
  if (ui.screen === 'login') { Bridge.send('exit'); return; }
  openOverlay('exitConfirm');
}
function hideExitConfirm() { closeOverlay(); }

function doLogoff() {
  cancelReconnect();
  clearConnectFailTimer();
  closeOverlay();
  clearSession();
  sendLoginResult({ success: false });
  // The account leaves: so does the rower and the session. Leaving the BLE
  // link up made the next stroke start a session behind the login screen.
  if (typeof abortFtmsSession === 'function') abortFtmsSession();
  stopRowingScene();
  if (Debug.isOn()) Debug.stopSim(); else Bridge.send('disconnect');
  ui.connected = false;
  ui.scanning = false;
  document.getElementById('password').value = '';
  goScreen('login');
}

function doQuit() {
  closeOverlay();
  Bridge.send('exit');
}

// -- Scan ------------------------------------------------------------
var scanReturnScreen = null;

// Last rower that connected successfully, so the next scan can connect
// to it automatically instead of making the user tap it again every
// time - almost everyone only ever has the one rower. localStorage
// rather than a Bridge round-trip: works the same in the Capacitor
// WebView, a plain browser, and the debug simulator, with no native
// plugin involved for what is a pure convenience, not a credential.
var LAST_DEVICE_KEY = 'xesync_last_device';

function rememberDevice(device) {
  if (!device || !device.id) return;
  try {
    localStorage.setItem(LAST_DEVICE_KEY, JSON.stringify({ id: device.id, name: device.name || '' }));
  } catch (e) { /* storage unavailable/full - the one-tap convenience just won't persist */ }
}

function getRememberedDevice() {
  try {
    var raw = localStorage.getItem(LAST_DEVICE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

// Set once per scan, so a remembered device found across several
// scanResult batches is only auto-connected to once.
var autoConnectTried = false;
// The device doConnect() is currently attempting, so onConnectResult
// (which only gets success/error back, not the device) knows what to
// remember on success.
var pendingDevice = null;

function startScan() {
  clearConnectFailTimer();
  scanReturnScreen = ui.screen;
  ui.scanning = true;
  autoConnectTried = false;
  var remembered = getRememberedDevice();
  renderScanSearching(remembered ? remembered.name : null);
  goScreen('scan');
  if (Debug.isOn()) { Debug.fakeScan(showDevices); return; }
  Bridge.send('scan');
}

function stopScan() {
  Bridge.send('stopScan');
  ui.scanning = false;
  if (scanReturnScreen && scanReturnScreen !== 'scan' && scanReturnScreen !== 'connecting') {
    if (scanReturnScreen === 'home') showHome(); else goScreen(scanReturnScreen);
  } else if (ui.token) {
    showHome();
  } else {
    goScreen('scan');
  }
  scanReturnScreen = null;
}

function showDevices(msg) {
  // The scan could not be done at all (Bluetooth off or not allowed): say so,
  // instead of the empty list of a room with no rower in it.
  if (msg && msg.error) {
    renderScanError(msg.error);
    return;
  }
  var seen = {};
  var devices = (msg.devices || []).reduce(function (acc, d) {
    var parts = (d.id || '').trim().split(/\s+/);
    var mac = parts[0];
    if (!seen[mac]) { seen[mac] = true; acc.push({ id: mac, name: parts.slice(1).join(' ') || mac }); }
    return acc;
  }, []);
  renderDeviceList(devices, doConnect);

  if (!autoConnectTried) {
    var remembered = getRememberedDevice();
    if (remembered) {
      var match = devices.filter(function (d) { return d.id === remembered.id; })[0];
      // Tapping a different device in the meantime already moved on to
      // the connecting screen - don't also fire an auto-connect under it.
      if (match && ui.scanning) { autoConnectTried = true; doConnect(match); }
    }
  }
}

// -- Connect ---------------------------------------------------------
function doConnect(device) {
  clearConnectFailTimer();
  ui.scanning = false;
  reconnectAbandoned = false; // a deliberate, fresh connect attempt
  pendingDevice = device;
  setConnectingLabel('CONNECTING...');
  goScreen('connecting');
  if (Debug.isOn()) { Debug.fakeConnect(onConnectResult); return; }
  Bridge.send('connect', { deviceId: device.id, deviceName: device.name });
}

var connectFailTimer = null;
function clearConnectFailTimer() {
  if (connectFailTimer) { clearTimeout(connectFailTimer); connectFailTimer = null; }
}

function onConnectResult(msg) {
  clearConnectFailTimer();
  // The native layer reports connectResult:success on any successful
  // connect, whether it's a first connection or a reconnect after a drop -
  // it can't tell the two apart itself. If the reconnect overlay is up,
  // treat this as a reconnection: stop the retry timer and just resume
  // the live session.
  if (ui.overlay === 'reconnect') {
    if (msg.success) {
      capMark('reconnected');
      stopReconnect();
      if (typeof noteFtmsReconnected === 'function') noteFtmsReconnected();
      closeOverlay();        // back to the live rowing screen, tracking intact
    }
    // a failure here is ignored: the retry timer keeps going until RECONNECT_MAX
    return;
  }
  if (reconnectAbandoned) {
    // Stale result from a reconnect attempt still in flight when we already
    // gave up on it (a native connect() can outlast RECONNECT_DELAY). The
    // user has already moved on - don't resume rowing or bounce their
    // screen, just tear down a connection that may have succeeded behind
    // our back.
    reconnectAbandoned = false;
    if (msg.success) Bridge.send('disconnect');
    return;
  }
  if (msg.success) {
    ui.connected = true;
    rememberDevice(pendingDevice);
    enterRowing();
    capMark('connect');
  } else {
    setConnectingLabel(msg.error || 'CONNECTION FAILED');
    // Cancelled by every navigation that ends the wait (logoff, give up,
    // leaving the rowing screen, a fresh connect): a stale timer must not
    // pull the screen back to the scan list later.
    connectFailTimer = setTimeout(function () {
      connectFailTimer = null;
      goScreen('scan');
    }, 2000);
  }
}

// A session starts on the first stroke, in the mode the menu shows as selected.
// The menu always shows one - the mode the rower chose last time - so the rower
// never has to touch the screen: rowing starts the run. Touching a row is only
// for changing the mode. With nothing selected (the menu could not be built) the
// session does not start and the screen says STOP ROWING (see
// ftms_integration.js's canStartSession / onFtmsTooEarly).
var modeChosen = false;
var tooEarlyTimer = null;

function hideTooEarly() {
  if (tooEarlyTimer) { clearTimeout(tooEarlyTimer); tooEarlyTimer = null; }
  if (typeof GameModesView !== 'undefined') GameModesView.showTooEarly(false);
}

window.canStartSession = function () {
  // Only from the start menu, with a mode chosen and the rower connected. A
  // frame can still arrive after a saved session left the BLE link up, or
  // while the app is on the login or home screen: it must not start a
  // phantom session there.
  return ui.screen === 'ready' && ui.connected && modeChosen;
};

// Called by every packet that shows the rower rowing while the menu waits. The
// message stays up for as long as they row and for three seconds after.
window.onFtmsTooEarly = function () {
  // The message belongs to the start menu; a frame on another screen is ignored.
  if (ui.screen !== 'ready') return;
  if (!tooEarlyTimer) capMark('too_early');
  if (tooEarlyTimer) clearTimeout(tooEarlyTimer);
  if (typeof GameModesView !== 'undefined') GameModesView.showTooEarly(true);
  tooEarlyTimer = setTimeout(hideTooEarly, 3000);
};

// Stops the scene's animation when the rowing session is left. On the start
// menu the scene keeps drawing - it is the wait before the first stroke - but
// once the workout is saved or abandoned nothing should draw behind the home
// screen or the end-of-session card.
function stopRowingScene() {
  if (typeof RowingAnimation !== 'undefined' && RowingAnimation &&
      typeof RowingAnimation.stopAllAnimations === 'function') {
    RowingAnimation.stopAllAnimations();
  }
}

function enterRowing() {
  clearConnectFailTimer();
  showLoadingOverlay();
  hideTooEarly();
  // The screen that waits for the first stroke. Not the rowing screen:
  // that one belongs to the session, and a session starts cold - the
  // score, the chain and the lift all begin at zero. The scene and the
  // measures wait for the real start.
  goScreen('ready');
  // The way to row, read before the screen that offers it: the card has
  // to show the choice the rower made last time.
  loadGameMode();
  Coaching.setMode(gameFeatures().coaching ? 'coaching' : 'justRow');
  initRowing();
  initFtmsTracking();
  // The card of switches, on that screen.
  if (typeof GameModesView !== 'undefined') GameModesView.showWaiting();
  // The card shows a selected mode (the one chosen last time): the choice is
  // made, so the first stroke starts the run. The screen is only there to
  // change it.
  modeChosen = !!(typeof document !== 'undefined' &&
    document.querySelector &&
    document.querySelector('#game-panel-rows .gi-row.selected'));
  if (Debug.isOn()) Debug.startSim();
}

// --- Reconnect (driven by the web app) ------------------------------
// On an unplanned drop the native layer sends {"action":"disconnected"}.
// The web app then drives the retries: it shows the RECONNECTING overlay
// and sends {"action":"reconnect"} up to RECONNECT_MAX times, RECONNECT_DELAY
// apart. The native layer answers each reconnect by attempting to
// reconnect to the same device, then reports the result as
// {"action":"connectResult","success":true|false}.
//   - success arrives while overlay is up -> cancel timer, close overlay, resume
//   - all attempts used up               -> give up, close overlay, mark disconnected
var RECONNECT_MAX   = 3;
var RECONNECT_DELAY = 5000;
var reconnectTries  = 0;
var reconnectTimer  = null;
// True once we've given up on a reconnect cycle (RECONNECT_MAX hit, or the
// user bailed via doGiveUp) but a connect() attempt from that cycle may
// still be in flight - see onConnectResult.
var reconnectAbandoned = false;

// The FTMS watchdog asks this before pausing: a BLE drop is not the rower
// stopping, and the PAUSED dialog would cover the reconnect overlay.
window.isFtmsReconnecting = function () { return ui.overlay === 'reconnect'; };

function onDisconnected() {
  if (ui.overlay === 'reconnect') return;  // already reconnecting
  capMark('disconnected');
  reconnectTries = 0;
  openOverlay('reconnect');
  attemptReconnect();
}

function attemptReconnect() {
  reconnectTries++;
  Bridge.send('reconnect');
  reconnectTimer = setTimeout(function () {
    if (reconnectTries >= RECONNECT_MAX) {
      stopReconnect();
      ui.connected = false;
      reconnectAbandoned = true; // this cycle's last connect() may still resolve late
      closeOverlay();
      // No more FTMS packets, so the inactivity watchdog has paused the
      // session: the PAUSED dialog (SAVE / EXIT) is waiting for the user.
    } else {
      attemptReconnect();
    }
  }, RECONNECT_DELAY);
}

function stopReconnect() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  reconnectTries = 0;
}

// Ends a reconnect cycle because the session or the account went away (save,
// exit, logoff, disconnect). A connect() attempt already in flight may still
// answer: reconnectAbandoned makes onConnectResult ignore it and let the link
// go instead of jumping to the rowing screen.
function cancelReconnect() {
  var pending = reconnectTimer !== null;
  stopReconnect();
  if (pending) reconnectAbandoned = true;
  if (ui.overlay === 'reconnect') closeOverlay();
}

function onReconnected() {
  stopReconnect();
  if (typeof noteFtmsReconnected === 'function') noteFtmsReconnected();
  closeOverlay();
}

function doGiveUp() {
  stopReconnect();
  reconnectAbandoned = true; // same reason as the automatic give-up above
  clearConnectFailTimer();
  closeOverlay();
  // The rower gave up on the link: the session is abandoned too, and no
  // dialog may stay up over the home screen.
  stopRowingScene();
  if (typeof abortFtmsSession === 'function') abortFtmsSession();
  Bridge.send('disconnect');
  ui.connected = false;
  ui.scanning = false;
  if (ui.token) showHome(); else goScreen('login');
}

function resumeRowing() { enterRowing(); }

function disconnectRower() {
  cancelReconnect();
  clearConnectFailTimer();
  stopRowingScene();
  if (typeof abortFtmsSession === 'function') abortFtmsSession();
  if (Debug.isOn()) Debug.stopSim();
  else Bridge.send('disconnect');
  ui.connected = false;
  ui.scanning = false;
  if (ui.token) showHome(); else goScreen('login');
}

function debugMode() {
  ui.connected = true;
  enterRowing();
}

// -- FTMS raw data ---------------------------------------------------
function onFtmsData(data) {
  // Captured before the app sees it: if this very frame is what breaks the
  // app, it has to be in the record already.
  if (typeof Capture !== 'undefined') Capture.frame(data);
  ingestData(data);
}

// -- Capture (capture builds only) ------------------------------------
// config.js's captureSession turns capture.js on: every frame, the instant
// it arrived, and what the app did with it, uploaded for a replay. capture.js
// is pure; what it needs from the app - the upload, the meta - is given here.
// Everything below is inert in a normal build: capture.js ignores every call
// until init(), which only startCapture() makes.
function startCapture() {
  if (typeof Capture === 'undefined') return;
  var storage = null;
  try { storage = window.localStorage; } catch (e) {}
  Capture.init({
    upload: function (id, seq, body) {
      // No session yet (the capture can start before a login): reject, so
      // the chunk stays queued instead of being refused. It is the app that
      // has no session, not the server that is down, and the badge says which.
      if (!ui.token) {
        var e = new Error('not logged in');
        e.notLoggedIn = true;
        return Promise.reject(e);
      }
      return Api.logCapture(ui.token, id, seq, body);
    },
    probe: function () { return Api.ping(); },
    meta: captureMeta,
    storage: storage,
    onStatus: function (s) { setCaptureBadge(s); }
  });
  // The app going to the background may be the last thing it does.
  document.addEventListener('visibilitychange', function () {
    capMark('visibility', document.visibilityState);
    if (document.visibilityState === 'hidden') capFlush();
  });
  window.addEventListener('online',  function () { capMark('network', 'online'); });
  window.addEventListener('offline', function () { capMark('network', 'offline'); });
  // A bug that throws is the best thing a capture can hold.
  window.addEventListener('error', function (e) {
    capMark('error', {
      message: e.message, source: e.filename, line: e.lineno, col: e.colno,
      stack: e.error && e.error.stack ? String(e.error.stack).slice(0, 2000) : null
    });
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    capMark('error', { message: String(r && r.message || r), stack: r && r.stack ? String(r.stack).slice(0, 2000) : null });
  });
  observeApp();
  // The capture opens here, at the launch: from the first moment to the last,
  // not from the moment the rower connects.
  capMark('boot', { screen: ui.screen, online: navigator.onLine, visible: document.visibilityState, storage: storageSnapshot() });
}

// What the app had saved on the phone when it started: the rower it remembers
// (the scan connects to it by itself), the ghost and the session count it kept,
// the way to row it was left on. They are inputs the app reads at launch, so a
// replay needs them as they were. Never a secret - the login token lives in the
// native store, not in localStorage - and never the capture's own queue.
function storageSnapshot() {
  var out = {};
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key.indexOf('xesync.capture.') === 0) continue;
      var value = localStorage.getItem(key);
      if (value !== null && value.length <= 300000) out[key] = value;
    }
  } catch (e) {}
  return out;
}

// What the rower did and saw, from the launch on: the taps, the screens, what
// the native layer told the app, what the server answered. With the frames,
// that is every input the app has - so a replay can do the same things at the
// same moments, and show the same screens.
//
// Observation only: each wrapper calls the original with the same arguments
// and hands its result back untouched. Nothing here decides anything, and it
// is only installed in a capture build.
function observeApp() {
  // Every tap, before the app handles it.
  document.addEventListener('click', function (e) { capMark('tap', tapSummary(e)); }, true);

  // Which screen, and which overlay, the rower was on - and when it changed.
  ['goScreen', 'openOverlay', 'closeOverlay'].forEach(function (name) {
    var original = globalThis[name];
    if (typeof original !== 'function') return;
    globalThis[name] = function () {
      var result = original.apply(this, arguments);
      capMark('screen', { screen: ui.screen, overlay: ui.overlay, via: name });
      return result;
    };
  });

  // What the server answered, and how long it took: the status, never the
  // content (a login carries a token).
  Object.keys(Api).forEach(function (name) {
    if (name === 'logCapture' || name === 'ping') return;
    var original = Api[name];
    Api[name] = function () {
      var t = Date.now();
      var p = original.apply(Api, arguments);
      Promise.resolve(p).then(function (r) {
        // The server's own words for a refusal ("Invalid or expired token"): they
        // are what the rower reads on the screen, and a fixed string, not a secret.
        capMark('api', { name: name, ms: Date.now() - t, status: r && r.status,
                         message: r && r.status === 'error' ? r.error : undefined,
                         // Whose account: the caches the app keeps are scoped by it.
                         user: r && (r.username || r.username_out) || undefined,
                         rows: Array.isArray(r) ? r.length : undefined });
      }, function (e) {
        capMark('api', { name: name, ms: Date.now() - t, error: String(e && e.message || e) });
      });
      return p;
    };
  });

  // The two things the scene is dressed with that come from elsewhere than the
  // rower: the ghost to race, and how many sessions the rower has done. Without
  // them a replay could not show a ghost - or know why there was none.
  var setGhost = globalThis.setGhostProfile;
  if (typeof setGhost === 'function') {
    globalThis.setGhostProfile = function (profile) {
      capMark('ghost', profile || null);
      return setGhost.apply(this, arguments);
    };
  }
  var setCount = globalThis.setSessionCount;
  if (typeof setCount === 'function') {
    globalThis.setSessionCount = function (n) {
      capMark('sessionCount', n);
      return setCount.apply(this, arguments);
    };
  }
  // And the speed the koi swims from: it comes from the account's own runs,
  // so a replay has to be given the one the recording holds.
  var setKnown = globalThis.setKnownSpeedForRun;
  if (typeof setKnown === 'function') {
    globalThis.setKnownSpeedForRun = function (mps) {
      capMark('knownSpeed', mps === undefined ? null : mps);
      return setKnown.apply(this, arguments);
    };
  }
}

// A tap, as a replay can find it again: the nearest id and the path from it,
// the coordinates, and what it says - never what is typed in a field.
function tapSummary(e) {
  var el = e.target;
  var tap = { path: selectorOf(el), x: Math.round(e.clientX), y: Math.round(e.clientY) };
  if (el && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
    tap.text = String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  }
  return tap;
}

function selectorOf(el) {
  var parts = [];
  while (el && el.nodeType === 1 && el !== document.body) {
    if (el.id) { parts.unshift('#' + el.id); break; }
    var index = 1;
    for (var sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.tagName === el.tagName) index++;
    }
    parts.unshift(el.tagName.toLowerCase() + ':nth-of-type(' + index + ')');
    el = el.parentElement;
  }
  return parts.join(' > ');
}

// Every message the native layer sends the app. The handlers are wrapped, and
// each message goes through to its handler untouched.
function capturedHandlers(map) {
  if (!XESYNC_CONFIG.captureSession) return map;
  var out = {};
  Object.keys(map).forEach(function (action) {
    out[action] = function (msg) {
      // The rower's frames are recorded as frames, with the ones the bridge dropped.
      if (action !== 'ftmsData') capMark('native', nativeSummary(action, msg));
      return map[action](msg);
    };
  });
  return out;
}

// What happened - never what is secret or large: a token, a stored workout.
function nativeSummary(action, msg) {
  var s = { action: action };
  if (action === 'autoLogin') s.hasToken = !!(msg && msg.token);
  else if (action === 'scanResult') { s.devices = msg && msg.devices; if (msg && msg.error) s.error = msg.error; }
  else if (action === 'connectResult') { s.success = !!(msg && msg.success); if (msg && msg.error) s.error = msg.error; }
  else if (action === 'uploadWorkout') s.workout = msg && msg.workout;
  return s;
}

// What a replay has to reproduce: the build, the screen, the clock's zone
// (the day's course is read off the local date), and the mode.
function captureMeta() {
  return {
    appVersion: XESYNC_CONFIG.appVersion,
    renderMode: XESYNC_CONFIG.renderMode,
    // The server the app is logged in to: the caches it keeps are scoped by it.
    apiBaseUrl: XESYNC_CONFIG.apiBaseUrl,
    userAgent: navigator.userAgent,
    screen: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    tzOffsetMin: new Date().getTimezoneOffset(),
    gameMode: gameMode
  };
}

function capMark(name, data) { if (typeof Capture !== 'undefined') Capture.mark(name, data); }
function capFlush() { if (typeof Capture !== 'undefined') Capture.flush(); }

function onUploadWorkout(msg) {
  // Native storage returns serialized JSON; the RPC expects a JSON object.
  var payload;
  try { payload = typeof msg.data === 'string' ? JSON.parse(msg.data) : msg.data; }
  catch (e) {
    console.error('[bridge] unparseable stored workout, leaving it queued', msg.workout, e);
    return; // Keep unreadable entries rather than acknowledging them.
  }
  Api.saveWorkout(msg.token, msg.workout, payload)
    .then(function (row) {
      if (row && row.status === 'success') sendBridge('uploadAck', { workout: msg.workout });
    })
    .catch(function () {});
}

// -- Post workout (called by ftms_integration.js) --------------------
// Called by ftms_integration.js to persist a finished workout.
// Decides online (Api) vs offline (Bridge to native storage), then
// reports 'online' | 'offline' back through `done`.
window.onWorkoutSave = function (tag, payload, done) {
  capMark('save', { tag: tag });
  function saveOffline() {
    // The current bridge returns a promise that resolves only once the
    // payload is actually persisted. Fall back to a fixed delay for any
    // bridge implementation whose send() doesn't return one.
    try {
      var saving = Bridge.send('saveData', { workout: tag, data: payload });
      if (saving && typeof saving.then === 'function') {
        saving.then(function () { done('offline'); }, function () { done('error'); });
      } else {
        setTimeout(function () { done('offline'); }, 1200);
      }
    } catch (e) {
      done('error');
    }
  }
  if (!ui.token) { saveOffline(); return; }
  var timeoutId;
  var gaveUp = false;
  var timeout = new Promise(function (_, reject) {
    timeoutId = setTimeout(function () { reject(new Error('timeout')); }, 10000);
  });
  var savePromise = Api.saveWorkout(ui.token, tag, payload);
  // If the timeout wins the race below, this request is still in flight and
  // may still land server-side after we've already stored it offline. Clear
  // that offline copy on a late success so it isn't re-uploaded (and
  // duplicated) on the next login's reuploadStoredWorkouts().
  savePromise.then(function (row) {
    if (gaveUp && row && row.status === 'success') sendBridge('uploadAck', { workout: tag });
  }, function () {});
  Promise.race([savePromise, timeout])
    .then(function (row) {
      clearTimeout(timeoutId);
      if (row && row.status === 'success') done('online');
      else { gaveUp = true; saveOffline(); }
    })
    .catch(function () { clearTimeout(timeoutId); gaveUp = true; saveOffline(); });
};

window.onLeaveRowing = function () {
  capMark('leave');
  // Saving or exiting ends any reconnect cycle still in flight; a late
  // connectResult must not jump back to the rowing screen over the card.
  cancelReconnect();
  clearConnectFailTimer();
  stopRowingScene();
  CoachingView.reset();
  setConnectingLabel('');
  goScreen('connecting');
};

window.onWorkoutComplete = function (savedState, extra) {
  // The piece is over: send what is held now, rather than in five seconds.
  capFlush();
  renderPostWorkout(savedState, !!ui.token,
                    extra && extra.splitsTable,
                    extra && extra.coachingSummary,
                    extra && extra.runScore);
  openOverlay('postWorkout');
};

// -- Coaching (encouragements / milestones / mini-challenges) --------
// AMELIORATIONS_PRODUIT.md. ftms_integration.js only knows about the
// window.onFtms*/onBeforeSave hooks it calls if present - all the rule
// logic lives in coaching.js, all the DOM in coaching_view.js.
//
// The coaching mode used to be its own switch in the top bar, stored
// under its own key. It is now one of the three ways to row (see
// game_modes.js), and the mode that replaces it carries the same
// silence: 'justRow' became the mode of its own.
function coachingModeKey(name) { return 'coachingMode_' + (name || accountKey()); }


// -- The three ways to row ---------------------------------------------
//
// The game layer is optional, and so is the coaching: there are three
// ways to row (see game_modes.js), chosen on the start menu - the screen
// that waits for the first stroke. The choice is a same-device
// preference - plain localStorage, no server, no migration.
var gameMode = (typeof GameModes !== 'undefined') ? GameModes.defaultMode() : 'coaching';

function gameModeKey(name) { return 'xesync.gameMode.' + (name || accountKey()); }
function loadGameMode() {
  if (typeof GameModes === 'undefined') return;
  try {
    var raw = readAccountKey(gameModeKey);
    if (raw) { gameMode = GameModes.parse(raw); return; }
  } catch (e) {}
  // A rower who had chosen the calm mode keeps it: the calm mode is
  // now ZEN - the same silence, and no game either.
  try {
    if (readAccountKey(coachingModeKey) === 'justRow') {
      gameMode = 'justRow';
    }
  } catch (e) {}
}
function saveGameMode() {
  if (typeof GameModes === 'undefined') return;
  try { localStorage.setItem(gameModeKey(), GameModes.serialize(gameMode)); } catch (e) {}
}
// What is on, right now.
function gameFeatures() {
  if (typeof GameModes === 'undefined') {
    return { coaching: true, score: true, ghost: true, dressing: true, koi: true };
  }
  return GameModes.features(gameMode);
}
function chooseGameMode(key) {
  if (typeof GameModes === 'undefined' || !GameModes.has(key)) return;
  modeChosen = true;
  hideTooEarly();
  gameMode = key;
  capMark('mode', key);
  saveGameMode();
  var f = gameFeatures();
  Coaching.setMode(f.coaching ? 'coaching' : 'justRow');
  // A challenge running under the old mode has nothing to say in this
  // one.
  if (!f.coaching) CoachingView.reset();
  renderGameModes();
  applyGameModes();
}
function renderGameModes() {
  if (typeof GameModesView !== 'undefined') GameModesView.render(gameMode);
}

// What the mode does, right now. The game comes as a whole: the chip,
// the ghost, the dressing and the koi all follow it.
function applyGameModes() {
  var m = gameFeatures();

  // The chip: the score, the chain ring and the lift bar.
  RunView.setVisible(m.score);

  // The koi: it only swims when the game is on.
  RunScore.setFishEnabled(runState, m.koi);
  if (!m.koi) {
    if (typeof setFish === 'function') {
      setFish({ present: false, hold: 0, landed: false });
    }
    // And the HUD's ring goes with it: the calm modes have no koi, and
    // no ring that quietly fills towards one.
    if (typeof RunView !== 'undefined') {
      RunView.setFish({ present: false, hold: 0, landed: false });
    }
  }

  // The ghost.
  if (!m.ghost) {
    // A lookup still in flight is now about a mode that has no ghost: the
    // sequence number makes its answer drop itself.
    ghostLoadSeq++;
    ghostProfile = null;
    if (typeof setGhostProfile === 'function') setGhostProfile(null);
  } else {
    loadGhost();
  }

  // The dressing: the livery, the kit, the theme of the hour, the land.
  applyCostume(sessionCount, dailyCourse);
}

// The speed the rower is known to hold, in metres a second: all the
// distance of all his saved runs over all their time. That is what the
// koi swims from - a goal he can reach, not a number he was given.
function knownSpeedFrom(rows) {
  var d = 0, t = 0;
  for (var i = 0; i < (rows || []).length; i++) {
    var w = rows[i];
    if (!w || !(w.distance_m > 0) || !(w.duration_sec > 0)) continue;
    d += w.distance_m;
    t += w.duration_sec;
  }
  return t > 0 ? d / t : null;
}

// The ghost of your best run.
//
// Fetched in the background, and never waited for: the session starts
// whether or not the ghost is there. If there is no account, no
// network, or no past run long enough to be worth racing, there is
// simply no ghost - and the game says nothing about it either way.
function loadGhost() {
  if (!ui.token || typeof Ghost === 'undefined') return;
  // With the ghost off, there is nobody to race: the best run is not
  // even looked up.
  if (!gameFeatures().ghost) return;
  var seq = ++ghostLoadSeq;
  var token = ui.token;
  // An answer is acted on only while it is still the lookup the app wants:
  // the mode has not changed to one without a ghost, no newer lookup has
  // started, and the account is still the one that asked.
  function stillWanted() {
    return seq === ghostLoadSeq && ui.token === token && gameFeatures().ghost;
  }
  Api.listWorkouts(token)
    .then(function (rows) {
      if (!stillWanted()) return null;
      var list = rows || [];
      // The same list tells the boat how many sessions the rower has
      // done, which is what the livery is read from.
      setSessionCount(list.length);
      // And it tells the koi what the rower is known to hold.
      setKnownSpeedForRun(knownSpeedFrom(list));
      var best = Ghost.bestRun(list);
      if (!best) { forgetGhost(); return null; }
      return Api.getWorkout(token, best.workout_id)
        .then(function (row) {
          if (!stillWanted()) return null;
          if (!row || !row.samples || !row.samples.length) return null;
          var profile = Ghost.buildProfile(row.samples);
          if (profile) {
            ghostProfile = profile;
            saveCachedGhost(profile);
            if (typeof setGhostProfile === 'function') setGhostProfile(profile);
          }
          return profile;
        });
    })
    .catch(function () { /* no ghost today */ });
}

window.onFtmsSessionStart = function () {
  hideTooEarly();
  // A session started from IDLE always gets its watchdog: the save or exit
  // before it stopped the old one, and when the BLE link stays up the app
  // does not go through enterRowing() again.
  if (typeof startFtmsWatchdog === 'function') startFtmsWatchdog();
  Coaching.reset();
  // The way to row, and the coaching it implies.
  loadGameMode();
  Coaching.setMode(gameFeatures().coaching ? 'coaching' : 'justRow');
  // A new session is a new run: the score, the chain and the lift all
  // start from zero.
  RunScore.reset(runState);
  RunView.mount();
  RunView.reset();
  // A new run starts with an empty chain, and the scene with it.
  if (typeof setChainLevel === 'function') setChainLevel(0);
  // And with no koi: a new session is a new run, and the water forgets.
  if (typeof setFish === 'function') setFish({ present: false, hold: 0, landed: false });

  // The conditions of the day: a sky that is the same for everyone
  // rowing at this hour. No words, no setup, nothing to configure.
  dailyCourse = (typeof DailyCourse !== 'undefined')
    ? DailyCourse.forDate(new Date())
    : null;
  if (dailyCourse && typeof setSceneDay === 'function') {
    setSceneDay(dailyCourse.dayIndex);
  }

  // The dressing: the livery the history has earned, and the theme of
  // the hour. The cached count goes on straight away, so a session
  // without a network still wears the right livery.
  sessionCount = loadCachedSessionCount();
  currentLivery = null;

  // And the ghost of the best run. The cached one is put in place
  // straight away, so a session without a network still has a ghost;
  // the fresh one replaces it a moment later if the server knows better.
  // This rower's own, or none: the ghost of the previous account, still in
  // memory when someone else logs in without the app having restarted, does
  // not stay.
  var cached = loadCachedGhost();
  ghostProfile = cached;
  if (typeof setGhostProfile === 'function') setGhostProfile(cached);

  // Then the switches, last: they are what applies the chip, the par,
  // the ghost, the dressing and the koi to the session that is starting.
  applyGameModes();
  capMark('session_start', { gameMode: gameMode, day: dailyCourse });

  // The rower has started: the screen that waited for it has done its
  // job, and the session gets the screen it belongs to.
  goScreen('rowing');
  if (typeof GameModesView !== 'undefined') GameModesView.hideWaiting();
};
window.onFtmsPause = function () {
  capMark('pause');
  // A paused session has no clock for a koi to swim on: it lets go.
  var released = RunScore.release(runState);
  if (released) capMark('run', released);
  showFish();
  Coaching.onPause();
  CoachingView.hideChallenge();
};
window.onFtmsResume = function () { capMark('resume'); Coaching.onResume(); };
// What the game says about the koi, to the scene and to the HUD.
function showFish() {
  var fishState = RunScore.fishState(runState);
  if (typeof setFish === 'function') setFish(fishState);
  if (typeof RunView !== 'undefined') RunView.setFish(fishState);
}

// The rower has stopped sending packets (ftms_integration.js's watchdog): time
// passes and the boat does not, so the koi swims away and leaves the screen.
window.onFtmsIdle = function (snapshot) {
  var evt = RunScore.idle(runState, snapshot);
  if (evt) capMark('run', evt);
  showFish();
};

window.onFtmsTick = function (snapshot) {
  var evt = Coaching.tick(snapshot);
  if (evt) CoachingView.showMessage(CoachingText.resolve(evt.textKey, evt.textArgs));
  CoachingView.renderChallenge(Coaching.getChallenge());

  // The game layer runs off the same snapshot. It never blocks the
  // coaching layer and vice versa: both are just readers of the same
  // measures.
  var runEvt = RunScore.tick(runState, snapshot);
  // What the game decided - the koi appearing, being landed, diving, the
  // chain moving. The replay of a capture has to arrive at the same events.
  if (runEvt) capMark('run', runEvt);
  RunView.render(runState);

  // The scene's half of the game layer: the chain level goes to the
  // renderer, which answers it by moving the world. A tier up gets a
  // short surge of the boat.
  if (typeof setChainLevel === 'function') {
    setChainLevel(RunScore.chainLevel(runState));
  }
  // The koi. The game layer says whether it is there and how far ahead
  // it is; the scene swims it, and the HUD's ring is the distance closed
  // so far. The mode's whole point is that koi, so it has to be readable:
  // the ring fills as the boat gains on it, and turns gold when one is
  // landed.
  showFish();
  if (runEvt && runEvt.type === 'chain_up' && typeof pulseChain === 'function') {
    pulseChain();
  }
};
window.onBeforeSave = function (payload) {
  var session = window.FtmsInternals.getSession();
  // Splits are fixed 500m distance rows (splits.js has no idea coaching.js
  // exists) - challenge results are reported separately, in coachingSummary.
  payload.splitsTable = Splits.computeSplitsTable(session.samples, payload.summary.duration);
  payload.coachingSummary = summarizeCoaching(Coaching.getSessionEvents());
  // The race against the ghost of the best run, settled at the same
  // elapsed time for both - so nobody gets to row longer and still be
  // ahead. This is the ghost's payoff: on the water it only spoke by
  // being where it was.
  if (ghostProfile && typeof Ghost !== 'undefined') {
    var race = Ghost.finalGap(ghostProfile, session.samples);
    if (race) RunScore.setGhostResult(runState, race);
  }
  // The run's score. The payload is archived verbatim in
  // xesync.workout_data, so this is stored as-is - no schema change
  // needed for the data itself.
  //
  // Off means off: with the score switched off, the number is not
  // saved at all - the server reads it from here, so the session card
  // shows no score. The koi keeps its own mark: it is its own feature,
  // and it lives in the same summary.
  var runSummary = RunScore.summarize(runState);
  if (!gameFeatures().score) delete runSummary.score;
  payload.runScore = runSummary;
};

// Best sprint time per exact target distance, per account. A same-device
// preference in spirit (see coachingModeKey above) - not synced server-side,
// just enough to answer "how does this compare to my best" on this phone.
function sprintBestsKey(name) { return 'sprintBests_' + (name || accountKey()); }
function loadSprintBests() {
  try { return JSON.parse(readAccountKey(sprintBestsKey) || '{}'); }
  catch (e) { return {}; }
}
// Returns the PREVIOUS best for this distance (null if none yet), and
// persists the new one if it's faster - single read-modify-write so the
// caller never has to reconcile two separate calls.
function recordSprintResult(target, elapsedS) {
  var bests = loadSprintBests();
  var key = String(target);
  var prevBest = bests[key] != null ? bests[key] : null;
  if (prevBest == null || elapsedS < prevBest) {
    bests[key] = elapsedS;
    try { localStorage.setItem(sprintBestsKey(), JSON.stringify(bests)); } catch (e) {}
  }
  return prevBest;
}

// One entry per challenge that actually ran to completion (success or
// genuinely not followed) - an 'interrupted' attempt (pause/BLE drop) is
// dropped entirely, since nothing meaningful was measured. Real numbers
// only: a time, a distance covered, seconds in range - never just a
// pass/fail label with nothing behind it.
function summarizeCoaching(events) {
  var journal = events.filter(function (e) { return e.type === 'challenge' && e.outcome !== 'interrupted'; });
  var challenges = journal.map(function (e) {
    if (e.kind === 'distance') {
      var covered = e.distanceEnd - e.distanceStart;
      var title = 'Sprint · ' + e.target + ' m';
      if (e.outcome === 'success') {
        var elapsedS = e.tEnd - e.tStart;
        var prevBest = recordSprintResult(e.target, elapsedS);
        var textKey = prevBest == null ? 'sprintRecapFirst' : (elapsedS < prevBest ? 'sprintRecapBest' : 'sprintRecapBehind');
        return { kind: 'distance', outcome: e.outcome, meters: e.target, elapsedS: elapsedS, prevBestS: prevBest,
          title: title, detail: CoachingText.resolve(textKey, [elapsedS, prevBest]) };
      }
      return { kind: 'distance', outcome: e.outcome, meters: e.target, coveredM: covered,
        title: title, detail: CoachingText.resolve('sprintRecapIncomplete', [Math.round(covered), e.target]) };
    }
    // The journal counts floating seconds (the ticks are floats): the recap
    // is read by a rower, so it is told in whole seconds.
    var inRangeS = Math.round(e.inRangeS || 0);
    var totalS = Math.round(e.totalS || 0);
    return { kind: 'cadence', outcome: e.outcome, reference: e.reference, targetSpm: e.targetSpm,
      inRangeS: inRangeS, totalS: totalS,
      title: 'Cadence · ' + e.targetSpm + '+ spm',
      detail: CoachingText.resolve('cadenceRecap', [inRangeS, totalS, e.outcome === 'success']) };
  });
  return {
    milestonesReached:   events.filter(function (e) { return e.type === 'milestone'; }).length,
    challengesAttempted: journal.length,
    challengesSucceeded: journal.filter(function (e) { return e.outcome === 'success'; }).length,
    challenges: challenges
  };
}

function postWorkoutGoWorkouts() {
  closeOverlay();
  if (ui.token) showHome(); else goScreen('login');
}

function postWorkoutGoLogin() {
  closeOverlay();
  goScreen('login');
}
