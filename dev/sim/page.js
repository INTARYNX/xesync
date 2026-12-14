'use strict';
// =====================================================================
// dev/sim/page.js - one page on its own: the dashboard (home.html), a
// page of the site, the analytics page. The same world as the app, with
// the page's own HTML and its own scripts.
//
// A page can be booted inside the app's iframe: pass the app's ctx as
// opts.parent and its postMessage reaches the app, and the app's
// postMessage reaches the page.
// =====================================================================

const path = require('node:path');
const { makeWorld, ROOT } = require('./world');

async function bootPage(file, opts) {
  opts = opts || {};
  const full = path.isAbsolute(file) ? file : path.join(ROOT, file);
  const w = makeWorld(Object.assign({}, opts, {
    shell: full,
    dir: path.dirname(full)
  }));
  const document = w.document;
  const ctx = w.ctx;

  // A page loaded inside the app's frame (opts.frame is the iframe of the
  // app's page). The app's messages to the frame reach this page, and the
  // ones it sent before the page was there - the token, posted on the
  // frame's load - are delivered once the page's listeners are in place.
  if (opts.frame) {
    const frame = opts.frame;
    // The log of everything the app wrote to the frame stays readable
    // (frame._messages); what has not reached this page yet is delivered.
    const store = frame._messages || (frame._messages = []);
    const delivered = frame._delivered || 0;
    const parentWindow = ctx.parent;
    const senderOrigin = (opts.parent && opts.parent.origin) || '*';
    frame.contentWindow = {
      _messages: store,
      postMessage(data, origin) {
        const msg = { data: data, origin: origin || '*' };
        store.push(msg);
        w.clock.setTimeout(() => ctx.dispatchEvent({ type: 'message', data: data, origin: senderOrigin, source: parentWindow }), 0);
      }
    };
    // The page is the window the app's frame refers to: what it sends to its
    // parent arrives with this page as its source.
    ctx._windowProxy = frame.contentWindow;
    for (let i = delivered; i < store.length; i++) {
      const m = store[i];
      w.clock.setTimeout(() => ctx.dispatchEvent({ type: 'message', data: m.data, origin: senderOrigin, source: parentWindow }), 0);
    }
    frame._delivered = store.length;
  }

  const resolve = (target) => {
    if (!target) throw new Error('nothing to act on');
    if (typeof target !== 'string') return target;
    // A bare word is an id first, then a selector.
    const byId = document.getElementById(target.charAt(0) === '#' ? target.slice(1) : target);
    const el = byId || document.querySelector(target);
    if (!el) throw new Error('no element for ' + target);
    return el;
  };

  const page = Object.assign({}, w, {
    isPage: true,
    file: full,
    text: (id) => { const el = document.getElementById(id); return el ? el.textContent : null; },
    html: (id) => { const el = document.getElementById(id); return el ? el.innerHTML : null; },
    visible: (id) => {
      const el = typeof id === 'string' ? document.getElementById(id) : id;
      if (!el) return false;
      if (el.style && el.style.display === 'none') return false;
      if (el.hidden) return false;
      return true;
    },
    has: (sel) => !!document.querySelector(sel),
    all: (sel) => document.querySelectorAll(sel),
    click: (target) => { resolve(target).click(); },
    type: (id, value) => {
      const el = resolve(id);
      el.value = String(value);
      el.dispatchEvent({ type: 'input' });
      el.dispatchEvent({ type: 'change' });
    },
    async advance(ms) { await w.clock.advance(ms); }
  });

  await w.clock.advance(opts.bootMs === undefined ? 100 : opts.bootMs);
  return page;
}

module.exports = { bootPage, ROOT };
