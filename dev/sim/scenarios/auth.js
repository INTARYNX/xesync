'use strict';
// =====================================================================
// dev/sim/scenarios/auth.js - who the rower is.
//
// Logging in by hand, the token the phone kept from last time, creating
// an account, the token dying under the app, leaving. Every way the
// network can fail is here too: the app must never leave the rower
// stuck on a screen that waits for an answer nobody will give.
// =====================================================================

const { USER, PASSWORD, DEVICE_ID, DEVICE_NAME } = require('../helpers');

const LOGIN = '/rpc/login';
const VALIDATE = '/rpc/validate_token';
const REGISTER = '/rpc/register';

function loginCalls(sim) {
  return sim.server.calls.filter((c) => c.path === LOGIN);
}

// The dashboard frame asking the app to end its session, as the real page
// does: the event carries the frame's window as its source and the home
// page's origin.
function expireFromDashboard(sim) {
  const frame = sim.document.getElementById('home-frame');
  sim.ctx.dispatchEvent({
    type: 'message',
    data: { type: 'tokenExpired' },
    origin: new URL(sim.ctx.XESYNC_CONFIG.apexHomeUrl).origin,
    source: frame.contentWindow
  });
}

function fill(sim, user, password) {
  sim.document.getElementById('username').value = user;
  sim.document.getElementById('password').value = password;
}

module.exports = {
  group: 'auth',
  scenarios: [
    {
      name: 'auth/login-ok',
      covers: ['app/controller.js:doLogin', 'app/controller.js:setSession', 'app/controller.js:showHome', 'app/api.js:login', 'app/view.js:render', 'app/view.js:setUserBadge', 'app/state.js'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().screen, 'home', 'the home screen follows a good login');
        t.eq(sim.ui().username, USER, 'the account is known');
        t.check(!!sim.ui().token, 'a token is held');
        t.eq(sim.native._prefs.get('token'), sim.ui().token, 'the bridge stored the token for the next launch');
        t.eq(sim.text('tbar-user'), 'AL', 'the badge shows the first two letters');
        t.check(sim.document.getElementById('screen-home').classList.contains('active'), 'the home screen is the one shown');
        t.check(!sim.document.getElementById('screen-login').classList.contains('active'), 'the login screen is not');
        t.eq(loginCalls(sim).length, 1, 'one call to the server');
        t.eq(sim.text('login-status'), '', 'nothing is said about the login');
      }
    },
    {
      name: 'auth/login-wrong-password',
      covers: ['app/controller.js:doLogin', 'app/controller.js:badPassword', 'app/view.js:setLoginStatus'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, 'wrong-one');
        t.eq(sim.ui().screen, 'login', 'still on the login screen');
        t.eq(sim.ui().token, null, 'no token');
        t.eq(sim.text('login-status'), 'Wrong password. Type it again.', 'the rower is told to type it again');
        t.eq(sim.document.getElementById('password').value, '', 'the wrong password is cleared');
        t.eq(sim.document.activeElement.id, 'password', 'the cursor is back in the field');
        t.eq(sim.native._prefs.get('token'), '', 'the stored token is cleared');
      }
    },
    {
      name: 'auth/login-other-refusal-keeps-the-password',
      covers: ['app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'rows', rows: [{ status: 'error', token: null, username_out: null, error: 'Please verify your email first' }] });
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().screen, 'login', 'still on the login screen');
        t.eq(sim.text('login-status'), 'Please verify your email first', 'the server words are shown');
        t.eq(sim.document.getElementById('password').value, PASSWORD, 'what was typed stays in the field');
        t.eq(sim.ui().token, null, 'no token');
      }
    },
    {
      name: 'auth/login-not-verified-offers-a-new-link',
      covers: ['app/controller.js:doLogin', 'app/controller.js:showResendOverlay'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'rows', rows: [{ status: 'error', token: null, username_out: null, error: 'Please verify your email first' }] });
        await sim.login(USER, PASSWORD);
        t.eq(sim.text('login-status'), 'Please verify your email first', 'the server words are shown');
        const btn = sim.document.getElementById('login-resend');
        t.eq(btn.style.display, '', 'the rower is offered a new link');
        sim.click('#login-resend');
        await sim.advance(50);
        t.eq(sim.ui().overlay, 'registerSuccess', 'the overlay opens');
        t.eq(sim.document.getElementById('resend-email').style.display, '', 'and asks for the address');
      }
    },
    {
      name: 'auth/login-unknown-user',
      covers: ['app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login('nobody', PASSWORD);
        t.eq(sim.ui().screen, 'login', 'still on the login screen');
        t.eq(sim.text('login-status'), 'Wrong password. Type it again.', 'the same words as a wrong password');
        t.eq(sim.ui().token, null, 'no token');
      }
    },
    {
      name: 'auth/login-empty-fields',
      covers: ['app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login('', PASSWORD);
        t.eq(sim.text('login-status'), 'Username and password required', 'the empty name is refused');
        await sim.login(USER, '');
        t.eq(sim.text('login-status'), 'Username and password required', 'the empty password is refused');
        await sim.login('   ', PASSWORD);
        t.eq(sim.text('login-status'), 'Username and password required', 'a name of spaces is refused');
        t.eq(loginCalls(sim).length, 0, 'nothing was sent to the server');
      }
    },
    {
      name: 'auth/login-password-with-trailing-space',
      covers: ['app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD + ' ');
        await sim.login(USER, PASSWORD + ' ');
        t.eq(sim.ui().screen, 'home', 'the account whose password really ends with a space gets in');
        t.eq(loginCalls(sim).length, 2, 'the trimmed password is tried, then the one typed');
        t.eq(loginCalls(sim)[0].body.password, PASSWORD, 'the first call drops the space');
        t.eq(loginCalls(sim)[1].body.password, PASSWORD + ' ', 'the second keeps it');
      }
    },
    {
      name: 'auth/login-wrong-password-with-space',
      covers: ['app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, 'wrong-one ');
        t.eq(sim.ui().screen, 'login', 'still on the login screen');
        t.eq(loginCalls(sim).length, 2, 'both attempts were made');
        t.eq(sim.text('login-status'), 'Wrong password. Type it again.', 'and refused');
      }
    },
    {
      name: 'auth/login-button-waits',
      covers: ['app/controller.js:doLogin', 'app/view.js:render'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { delayMs: 2000 });
        fill(sim, USER, PASSWORD);
        sim.call('doLogin');
        await sim.advance(100);
        const btn = sim.document.querySelector('#screen-login .btn');
        t.eq(btn.textContent, 'LOGGING IN...', 'the button says it is working');
        t.eq(btn.disabled, true, 'and cannot be pressed twice');
        await sim.advance(2500);
        t.eq(btn.textContent, 'LOGIN', 'then it comes back');
        t.eq(btn.disabled, false, 'and can be pressed again');
        t.eq(sim.ui().screen, 'home', 'the login went through');
      }
    },
    {
      name: 'auth/login-server-says-nothing',
      covers: ['app/api.js:request', 'app/controller.js:doLogin', 'app/controller.js:goOffline'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'never' });
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().screen, 'login', 'the screen waits while the server says nothing');
        await sim.advance(11000);
        t.eq(sim.ui().offline, true, 'after ten seconds the app knows it is alone');
        t.eq(sim.ui().screen, 'scan', 'and offers the rower');
        t.check(sim.console.error.some((l) => l.indexOf('no answer in 10 s') !== -1), 'the wait was bounded: ' + sim.console.error.join(' | '));
        t.check(sim.visible('scan-offline-msg'), 'the scan screen says the internet is needed to log in');
      }
    },
    {
      name: 'auth/login-network-error',
      covers: ['app/api.js:request', 'app/controller.js:goOffline'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'network' });
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().offline, true, 'the app goes offline');
        t.eq(sim.ui().screen, 'scan', 'and offers the rower');
        t.eq(sim.ui().token, null, 'no token');
      }
    },
    {
      name: 'auth/login-http-500',
      covers: ['app/api.js:request', 'app/controller.js:goOffline'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'http', status: 500 });
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().offline, true, 'a server error is not a password: the app goes offline');
        t.check(sim.console.error.some((l) => l.indexOf('HTTP 500') !== -1), 'the error says what happened: ' + sim.console.error.join(' | '));
      }
    },
    {
      name: 'auth/login-answer-is-not-json',
      covers: ['app/api.js:request'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'badJson' });
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().token, null, 'no token from an answer that is not JSON');
        t.eq(sim.ui().offline, true, 'the app goes offline');
      }
    },
    {
      name: 'auth/login-empty-answer',
      covers: ['app/api.js:post', 'app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.server.fault(LOGIN, { mode: 'rows', rows: [] });
        await sim.login(USER, PASSWORD);
        t.eq(sim.ui().screen, 'login', 'still on the login screen');
        t.eq(sim.text('login-status'), 'Login failed', 'the app says the login failed');
        t.eq(sim.ui().token, null, 'no token');
      }
    },
    {
      name: 'auth/login-twice-invalidates-the-first-token',
      covers: ['app/controller.js:doLogin', 'app/controller.js:setSession'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        const first = sim.ui().token;
        await sim.call('doLogoff');
        await sim.advance(100);
        await sim.login(USER, PASSWORD);
        const second = sim.ui().token;
        t.ne(first, second, 'a new token is issued');
        const answer = sim.ctx.Api.validateToken(first);
        await sim.advance(200);
        const row = await answer;
        t.eq(row.status, 'error', 'the first token no longer opens anything');
      }
    },
    {
      name: 'auth/auto-login-with-the-stored-token',
      covers: ['app/controller.js:onAutoLogin', 'app/api.js:validateToken', 'capacitor/bridge.src.js:init'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('token', w.server.issueToken(USER));
          }
        });
        t.eq(sim.ui().screen, 'home', 'the stored token opens the home screen');
        t.eq(sim.ui().username, USER, 'as the right account');
        t.eq(sim.text('login-status'), '', 'nothing is said');
      }
    },
    {
      name: 'auth/auto-login-without-a-token',
      covers: ['app/controller.js:onAutoLogin'],
      async run(t) {
        const sim = await t.boot();
        t.eq(sim.ui().screen, 'login', 'no token: the login screen');
        t.check(!sim.visible('boot-splash') || !sim.document.getElementById('boot-splash'), 'the splash is gone');
      }
    },
    {
      name: 'auth/auto-login-expired-token',
      covers: ['app/controller.js:onAutoLogin', 'app/controller.js:clearSession'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            const token = w.server.issueToken(USER);
            w.server.expireToken(token);
            w.native._prefs.set('token', token);
          }
        });
        t.eq(sim.ui().screen, 'login', 'an expired token lands on the login screen');
        t.match(sim.text('login-status'), /Session expired/, 'the rower is told why');
        t.eq(sim.ui().token, null, 'no token is held');
        t.eq(sim.native._prefs.get('token'), '', 'the dead token is cleared from the phone');
      }
    },
    {
      name: 'auth/auto-login-answer-comes-too-late',
      covers: ['app/controller.js:onAutoLogin'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('token', w.server.issueToken(USER));
            w.server.fault('/rpc/validate_token', { delayMs: 5000 });
          }
        });
        t.eq(sim.ui().screen, 'login', 'the app waits for the old token');
        await sim.login(USER, PASSWORD);
        const mine = sim.ui().token;
        await sim.advance(6000);
        t.eq(sim.ui().screen, 'home', 'the rower stays where they logged in');
        t.eq(sim.ui().token, mine, 'with the token of the login they made');
      }
    },
    {
      name: 'auth/auto-login-network-error',
      covers: ['app/controller.js:onAutoLogin', 'app/controller.js:goOffline'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('token', w.server.issueToken(USER));
            w.server.fault('/rpc/validate_token', { mode: 'network' });
          }
        });
        t.eq(sim.ui().offline, true, 'a network that is not there is not a refusal');
        t.eq(sim.ui().screen, 'scan', 'the app offers the rower');
        t.match(sim.text('login-status'), /Network error/, 'and says what happened');
        t.check(!!sim.native._prefs.get('token'), 'the token is kept for when the network comes back');
      }
    },
    {
      name: 'auth/auto-login-fails-in-the-middle-of-a-session',
      covers: ['app/controller.js:onAutoLogin', 'app/controller.js:sessionInProgress'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.server.addUser(USER, PASSWORD);
            w.native._prefs.set('token', w.server.issueToken(USER));
            w.server.fault('/rpc/validate_token', { mode: 'network', delayMs: 20000 });
          }
        });
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 30 });
        t.eq(sim.ui().screen, 'rowing', 'the session is not interrupted by the answer about the past');
        t.eq(sim.ui().offline, true, 'the app only learns it is alone');
      }
    },
    {
      name: 'auth/register-ok',
      covers: ['app/controller.js:doRegister', 'app/api.js:register', 'app/view.js:openOverlay'],
      async run(t) {
        const sim = await t.boot();
        sim.call('goScreen', 'register');
        sim.type('reg-username', 'newrower');
        sim.type('reg-email', 'new@rower.test');
        sim.type('reg-password', 'longenough');
        sim.document.getElementById('reg-consent').checked = true;
        sim.call('doRegister');
        await sim.advance(300);
        t.eq(sim.ui().overlay, 'registerSuccess', 'the account is created and the app says to check the email');
        t.eq(sim.document.getElementById('reg-password').value, '', 'the password is not left on the screen');
        t.check(sim.document.getElementById('register-success').classList.contains('visible'), 'the overlay is shown');
        sim.click('#register-success .ftms-btn');
        await sim.advance(50);
        t.eq(sim.ui().screen, 'login', 'and goes back to the login screen');
        t.eq(sim.ui().overlay, null, 'with no overlay left');
      }
    },
    {
      name: 'auth/resend-sends-the-link-again',
      covers: ['app/controller.js:doResendVerification', 'app/api.js:resendVerification'],
      async run(t) {
        const sim = await t.boot();
        sim.call('goScreen', 'register');
        sim.type('reg-username', 'newrower');
        sim.type('reg-email', 'new@rower.test');
        sim.type('reg-password', 'longenough');
        sim.document.getElementById('reg-consent').checked = true;
        sim.call('doRegister');
        await sim.advance(300);
        sim.click('#resend-btn');
        await sim.advance(300);
        t.eq(sim.text('resend-status'), 'LINK SENT - CHECK YOUR MAIL', 'the rower is told the mail is on its way');
        const calls = sim.server.calls.filter((c) => c.path === '/rpc/resend_verification');
        t.eq(calls.length, 1, 'the server was asked for a new link');
        t.eq(calls[0].body.email, 'new@rower.test', 'with the address the account was made with');
      }
    },
    {
      name: 'auth/register-refused-locally',
      covers: ['app/controller.js:doRegister'],
      async run(t) {
        const sim = await t.boot();
        sim.call('goScreen', 'register');
        sim.call('doRegister');
        await sim.advance(100);
        t.eq(sim.text('register-status'), 'All fields required', 'empty fields are refused');
        sim.type('reg-username', 'newrower');
        sim.type('reg-email', 'new@rower.test');
        sim.type('reg-password', 'longenough');
        sim.call('doRegister');
        await sim.advance(100);
        t.eq(sim.text('register-status'), 'You must accept the privacy policy to continue', 'the consent is required');
        t.eq(sim.server.calls.filter((c) => c.path === REGISTER).length, 0, 'nothing was sent to the server');
      }
    },
    {
      name: 'auth/register-refused-by-the-server',
      covers: ['app/controller.js:doRegister', 'app/api.js:register'],
      async run(t) {
        const sim = await t.boot();
        sim.call('goScreen', 'register');
        sim.type('reg-username', 'ab');
        sim.type('reg-email', 'new@rower.test');
        sim.type('reg-password', 'longenough');
        sim.document.getElementById('reg-consent').checked = true;
        sim.call('doRegister');
        await sim.advance(300);
        t.eq(sim.text('register-status'), 'Username must be at least 3 characters', 'the server says why');
        t.eq(sim.ui().overlay, null, 'no success overlay');
        const btn = sim.document.querySelector('#screen-register .btn.primary');
        t.eq(btn.disabled, false, 'the button can be pressed again');
      }
    },
    {
      name: 'auth/register-network-error',
      covers: ['app/controller.js:doRegister'],
      async run(t) {
        const sim = await t.boot();
        sim.server.fault(REGISTER, { mode: 'network' });
        sim.call('goScreen', 'register');
        sim.type('reg-username', 'newrower');
        sim.type('reg-email', 'new@rower.test');
        sim.type('reg-password', 'longenough');
        sim.document.getElementById('reg-consent').checked = true;
        sim.call('doRegister');
        await sim.advance(300);
        t.match(sim.text('register-status'), /Network error/, 'the rower is told the network failed');
      }
    },
    {
      name: 'auth/token-expires-outside-a-session',
      covers: ['app/controller.js:init', 'app/view.js:setLoginStatus'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        expireFromDashboard(sim);
        await sim.advance(50);
        t.eq(sim.ui().screen, 'login', 'the app asks for a login again');
        t.eq(sim.ui().token, null, 'the dead token is dropped');
        t.eq(sim.text('login-status'), 'Session expired. Please log in again.', 'and says why');
        t.eq(sim.text('tbar-user'), '', 'the badge is gone');
      }
    },
    {
      name: 'auth/token-expired-from-another-window-is-ignored',
      covers: ['app/controller.js:init'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        const frame = sim.document.getElementById('home-frame');
        const origin = new URL(sim.ctx.XESYNC_CONFIG.apexHomeUrl).origin;
        // A stranger window says the session is over.
        sim.ctx.dispatchEvent({ type: 'message', data: { type: 'tokenExpired' }, origin: origin, source: {} });
        await sim.advance(50);
        t.eq(sim.ui().screen, 'home', 'another window cannot log the rower out');
        t.check(!!sim.ui().token, 'the token is kept');
        // The right window, but the message is not from the configured page.
        sim.ctx.dispatchEvent({ type: 'message', data: { type: 'tokenExpired' }, origin: 'https://evil.test', source: frame.contentWindow });
        await sim.advance(50);
        t.eq(sim.ui().screen, 'home', 'another origin cannot either');
        t.check(!!sim.ui().token, 'the token is still kept');
      }
    },
    {
      name: 'auth/a-name-in-another-case-is-the-same-account',
      covers: ['app/controller.js:accountKey', 'app/controller.js:gameModeKey', 'app/controller.js:saveGameMode'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser('alice', PASSWORD);
        await sim.login('ALICE', PASSWORD);
        t.eq(sim.ui().screen, 'home', 'the server takes the name in any case');
        sim.ctx.chooseGameMode('run');
        t.eq(sim.localStorage.getItem('xesync.gameMode.alice'), 'run', 'the choice is kept under the canonical name');
        t.eq(sim.localStorage.getItem('xesync.gameMode.ALICE'), null, 'not under the case that was typed');
      }
    },
    {
      name: 'auth/the-settings-of-an-account-written-with-capitals-are-kept',
      covers: ['app/controller.js:accountKey', 'app/controller.js:readAccountKey', 'app/controller.js:loadGameMode'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser('Alice', PASSWORD);
        // What the phone kept before the name was folded to lower case.
        sim.localStorage.setItem('coachingMode_Alice', 'justRow');
        sim.localStorage.setItem('sprintBests_Alice', JSON.stringify({ 500: 95 }));
        await sim.login('Alice', PASSWORD);
        t.eq(sim.ui().username, 'Alice', 'the server spells the name as it was created');

        sim.ctx.loadGameMode();
        t.eq(sim.ctx.gameMode, 'justRow', 'the calm mode is still the one the rower chose');
        t.eq(sim.localStorage.getItem('coachingMode_alice'), 'justRow', 'and it is kept under the folded name');
        t.eq(sim.localStorage.getItem('coachingMode_Alice'), null, 'the old spelling is gone');

        const bests = sim.ctx.loadSprintBests();
        t.eq(bests['500'], 95, 'the sprint record is still there');
        t.eq(sim.localStorage.getItem('sprintBests_alice'), JSON.stringify({ 500: 95 }), 'under the folded name too');
      }
    },
    {
      name: 'auth/a-dead-token-during-a-failed-connect-does-not-pull-the-app-to-the-scan-list',
      covers: ['app/controller.js:message', 'app/controller.js:onConnectResult', 'app/controller.js:clearConnectFailTimer'],
      async run(t) {
        const sim = await t.boot({ native: { connectError: 'GATT error 133' } });
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        await sim.scan();
        await sim.pushDevice(DEVICE_ID, DEVICE_NAME);
        await sim.pickDevice(0);
        t.eq(sim.ui().screen, 'connecting', 'the connect attempt is waiting');

        // The dashboard says the session is over while the app waits.
        expireFromDashboard(sim);
        await sim.advance(100);
        t.eq(sim.ui().screen, 'login', 'the app asks for a login again');

        await sim.advance(2500);
        t.eq(sim.ui().screen, 'login', 'the failed connect does not pull the app back to the scan list');
      }
    },
    {
      name: 'auth/token-expires-during-a-session',
      covers: ['app/controller.js:init', 'app/controller.js:sessionInProgress'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.session(sim, { seconds: 6 });
        t.eq(sim.ui().screen, 'rowing', 'the session is under way');
        expireFromDashboard(sim);
        await sim.advance(50);
        t.eq(sim.ui().screen, 'rowing', 'the rower is not thrown out of the session');
        t.eq(sim.ui().token, null, 'the token is gone all the same');
        await sim.save();
        t.eq(sim.server.workoutsOf(USER).length, 0, 'the workout could not go to the server');
        t.check([...sim.native._prefs.keys()].some((k) => k.indexOf('workout_') === 0), 'it is kept on the phone instead');
      }
    },
    {
      name: 'auth/log-off',
      covers: ['app/controller.js:doExit', 'app/controller.js:doLogoff', 'app/view.js:openOverlay', 'app/view.js:closeOverlay'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        sim.call('doExit');
        await sim.advance(50);
        t.eq(sim.ui().overlay, 'exitConfirm', 'leaving asks what to do');
        sim.call('hideExitConfirm');
        t.eq(sim.ui().overlay, null, 'cancelling closes the question');
        t.eq(sim.ui().screen, 'home', 'and stays where it was');
        sim.call('doExit');
        sim.call('doLogoff');
        await sim.advance(100);
        t.eq(sim.ui().screen, 'login', 'logging off goes back to the login screen');
        t.eq(sim.ui().token, null, 'with no token');
        t.eq(sim.native._prefs.get('token'), '', 'and nothing stored for the next launch');
      }
    },
    {
      name: 'auth/quit-the-app',
      covers: ['app/controller.js:doQuit', 'capacitor/bridge.src.js:send'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        await sim.login(USER, PASSWORD);
        sim.call('doExit');
        sim.call('doQuit');
        await sim.advance(100);
        t.eq(sim.native._exited(), true, 'the app asked the phone to close');
      }
    },
    {
      name: 'auth/exit-from-the-login-screen',
      covers: ['app/controller.js:doExit'],
      async run(t) {
        const sim = await t.boot();
        sim.call('doExit');
        await sim.advance(100);
        t.eq(sim.native._exited(), true, 'on the login screen, EXIT closes the app at once');
        t.eq(sim.ui().overlay, null, 'with no question asked');
      }
    },
    {
      name: 'auth/show-and-hide-the-password',
      covers: ['app/controller.js:togglePassword'],
      async run(t) {
        const sim = await t.boot();
        const pw = sim.document.getElementById('password');
        t.eq(pw.type, 'password', 'the password is hidden to start with');
        sim.click('#pw-toggle');
        t.eq(pw.type, 'text', 'the eye shows it');
        t.eq(sim.document.getElementById('pw-toggle').getAttribute('aria-label'), 'hide password', 'and says what it does now');
        t.eq(sim.document.activeElement.id, 'password', 'the cursor is in the field');
        sim.click('#pw-toggle');
        t.eq(pw.type, 'password', 'the eye hides it again');
      }
    },
    {
      name: 'auth/enter-key-logs-in',
      covers: ['app/controller.js:init', 'app/controller.js:doLogin'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        fill(sim, USER, PASSWORD);
        sim.document.dispatchEvent({ type: 'keydown', key: 'Enter' });
        await sim.advance(300);
        t.eq(sim.ui().screen, 'home', 'Enter on the login screen logs in');
      }
    },
    {
      name: 'auth/enter-key-on-another-screen-does-nothing',
      covers: ['app/controller.js:init'],
      async run(t) {
        const sim = await t.boot();
        sim.server.addUser(USER, PASSWORD);
        sim.call('goScreen', 'register');
        fill(sim, USER, PASSWORD);
        sim.document.dispatchEvent({ type: 'keydown', key: 'Enter' });
        await sim.advance(300);
        t.eq(sim.ui().screen, 'register', 'Enter on the register screen does not log in');
        t.eq(loginCalls(sim).length, 0, 'nothing was sent');
      }
    },
    {
      name: 'auth/username-is-trimmed-on-blur',
      covers: ['app/controller.js:init'],
      async run(t) {
        const sim = await t.boot();
        const el = sim.document.getElementById('username');
        el.value = '  alice  ';
        el.blur();
        t.eq(el.value, 'alice', 'the spaces the keyboard adds are dropped');
      }
    },
    {
      name: 'auth/offline-parameter',
      covers: ['app/controller.js:init', 'app/controller.js:goOffline', 'app/view.js:render'],
      async run(t) {
        const sim = await t.boot({ search: '?offline=true' });
        t.eq(sim.ui().offline, true, 'the app starts offline');
        // The bridge answers the question about the stored token after
        // the page is ready: with no token, it puts the login screen up.
        t.eq(sim.ui().screen, 'login', 'with no stored token the login screen comes back');
        t.check(sim.visible('offline-notice'), 'and says the internet is needed to log in');
      }
    },
    {
      name: 'auth/debug-parameter',
      covers: ['app/controller.js:init', 'app/ftms_integration.js', 'app/view.js:render'],
      async run(t) {
        const sim = await t.boot({ search: '?debug=true' });
        t.eq(sim.ui().debug, true, 'the debug build knows it is one');
        t.eq(sim.ctx.FtmsInternals.INACTIVITY_MS, 10000, 'and waits longer before calling a pause');
        t.check(sim.visible('tbar-debug-btn'), 'the debug button is on the bar');
      }
    },
    {
      name: 'auth/network-comes-and-goes',
      covers: ['app/controller.js:init', 'app/view.js:render'],
      async run(t) {
        const sim = await t.boot();
        sim.ctx.dispatchEvent({ type: 'offline' });
        t.eq(sim.ui().offline, true, 'the browser says the network is gone');
        t.check(sim.visible('offline-notice'), 'the login screen says so');
        sim.ctx.dispatchEvent({ type: 'online' });
        t.eq(sim.ui().offline, false, 'and back');
        t.check(!sim.visible('offline-notice'), 'the notice is gone');
      }
    }
  ]
};
