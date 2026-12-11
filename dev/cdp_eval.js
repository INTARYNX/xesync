// =====================================================================
// cdp_eval.js - run one expression inside the app's WebView.
//
// The phone's WebView is debuggable (debug build), so the page can be
// reached with the Chrome DevTools Protocol. Used when the taps cannot be
// injected: `adb shell input` needs INJECT_EVENTS, which this phone refuses,
// while the app's own code can be called directly.
//
// Usage:
//   adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
//   node dev/cdp_eval.js "expression"
//   node dev/cdp_eval.js --file some.js
//
// The expression runs in the page, as the user, in the app's own context.
// =====================================================================

'use strict';

const http = require('node:http');
const fs = require('node:fs');

const PORT = process.env.CDP_PORT || 9222;

function targets() {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: '/json/list' }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => { try { ws.close(); } catch (e) {} reject(new Error('timeout')); }, 20000);
    ws.onopen = () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true, userGesture: true }
      }));
    };
    ws.onmessage = ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id !== 1) return;
      clearTimeout(timer);
      try { ws.close(); } catch (e) {}
      if (msg.error) return reject(new Error(JSON.stringify(msg.error)));
      const r = msg.result || {};
      if (r.exceptionDetails) {
        return reject(new Error('exception: ' + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails)));
      }
      resolve(r.result ? r.result.value : undefined);
    };
    ws.onerror = e => { clearTimeout(timer); reject(new Error('ws error')); };
  });
}

(async () => {
  const args = process.argv.slice(2);
  let expression;
  if (args[0] === '--file') expression = fs.readFileSync(args[1], 'utf8');
  else expression = args.join(' ');
  if (!expression) { console.error('nothing to run'); process.exit(1); }

  const list = await targets();
  const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) { console.error('no page target'); process.exit(1); }
  const value = await evaluate(page.webSocketDebuggerUrl, expression);
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
})().catch(e => { console.error('error:', e.message); process.exit(1); });
