'use strict';
// =====================================================================
// dev/sim/dom.js - a DOM small enough to run in Node, faithful enough
// to catch the mistakes a permissive stub hides.
//
// The tree is the real one: app.html with rowing_display.html's body
// injected at the marker, exactly as capacitor/build-capacitor.ps1 builds
// it. So:
//
//   - getElementById returns null for an id that is not in the page, and
//     a selector like '#screen-login .btn' only finds what is really
//     inside that screen;
//   - innerHTML is parsed, so what the views build can be read back;
//   - events really travel (capture, target, bubble, once), the on<type>
//     property works, and an inline onclick in the HTML is run;
//   - classList, dataset, attributes, value, checked and disabled behave.
// =====================================================================

const fs = require('node:fs');

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
                           'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TAGS = new Set(['script', 'style']);

// The entities a page of the app and of the site writes. What the parser
// reads is the character, not the escape: a browser hands the script '×'.
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  times: '\u00d7', middot: '\u00b7', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
  hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', bull: '\u2022', dagger: '\u2020',
  laquo: '\u00ab', raquo: '\u00bb', deg: '\u00b0', sect: '\u00a7', para: '\u00b6',
  plusmn: '\u00b1', frac12: '\u00bd', sup2: '\u00b2', sup3: '\u00b3',
  euro: '\u20ac', pound: '\u00a3', yen: '\u00a5',
  larr: '\u2190', rarr: '\u2192', uarr: '\u2191', darr: '\u2193', harr: '\u2194',
  ne: '\u2260', le: '\u2264', ge: '\u2265', infin: '\u221e',
  check: '\u2713', cross: '\u2717'
};

function decodeEntities(s) {
  return String(s).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, body) => {
    if (body.charAt(0) === '#') {
      const hex = body.charAt(1) === 'x' || body.charAt(1) === 'X';
      const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, body) ? ENTITIES[body] : m;
  });
}

function escapeText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// What a browser hands back for innerHTML: the markup of what is inside,
// with the class and the style as they are now, not as they were parsed.
function serializeAttrs(el) {
  const attrs = new Map(el._attributes);
  if (el.className) attrs.set('class', el.className);
  const css = el.style && el.style.cssText;
  if (css) attrs.set('style', css);
  let out = '';
  for (const [name, value] of attrs) out += ' ' + name + '="' + String(value).replace(/"/g, '&quot;') + '"';
  return out;
}

function serializeChildren(el) {
  const raw = RAW_TAGS.has(el.tagName);
  let out = raw ? (el._text || '') : escapeText(el._text || '');
  for (const child of el.children) {
    if (child.nodeType === 3) { out += raw ? child._text : escapeText(child._text); continue; }
    const tag = child.tagName;
    if (VOID_TAGS.has(tag)) { out += '<' + tag + serializeAttrs(child) + '>'; continue; }
    out += '<' + tag + serializeAttrs(child) + '>' + serializeChildren(child) + '</' + tag + '>';
  }
  return out;
}

function bodyOf(file) {
  let src = fs.readFileSync(file, 'utf8');
  // What the built app does not receive from rowing_display.html either.
  src = src.replace(/<!--\s*APP_BUILD_STRIP_START[\s\S]*?APP_BUILD_STRIP_END\s*-->/g, '');
  const m = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(src);
  return m ? m[1] : src;
}

// -- a very small HTML parser ------------------------------------------
function parseHtml(html, doc) {
  const root = doc.createElement('#fragment');
  const stack = [root];
  let i = 0;
  const pushText = (s) => {
    if (!s) return;
    const t = doc.createTextNode(decodeEntities(s));
    stack[stack.length - 1].appendChild(t);
  };
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { pushText(html.slice(i)); break; }
    pushText(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    const gt = html.indexOf('>', lt);
    if (gt === -1) { pushText(html.slice(lt)); break; }
    const raw = html.slice(lt + 1, gt);
    i = gt + 1;
    if (raw.startsWith('!') || raw.startsWith('?')) continue;
    if (raw.startsWith('/')) {
      const name = raw.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tagName === name) { stack.length = k; break; }
      }
      continue;
    }
    const selfClose = raw.endsWith('/');
    const body = selfClose ? raw.slice(0, -1) : raw;
    const m = /^([a-zA-Z][\w:-]*)/.exec(body);
    if (!m) continue;
    const tag = m[1].toLowerCase();
    const el = doc.createElement(tag);
    el._parsed = true;   // a script of the page itself: the world loads it at boot
    const attrRe = /([a-zA-Z_:][-\w:.]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    attrRe.lastIndex = m[0].length;
    let a;
    while ((a = attrRe.exec(body))) {
      const name = a[1].toLowerCase();
      const value = a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : a[5] !== undefined ? a[5] : '';
      el.setAttribute(name, decodeEntities(value));
    }
    stack[stack.length - 1].appendChild(el);
    if (RAW_TAGS.has(tag)) {
      // The content of a script or a style is text, whatever it looks like.
      const close = html.toLowerCase().indexOf('</' + tag, i);
      const end = close === -1 ? html.length : close;
      // Into the element itself: the parent has not been left yet.
      if (end > i) el.appendChild(doc.createTextNode(html.slice(i, end)));
      i = close === -1 ? html.length : html.indexOf('>', close) + 1;
      continue;
    }
    if (!selfClose && !VOID_TAGS.has(tag)) stack.push(el);
  }
  return root;
}

// -- a very small selector engine --------------------------------------
// Supports tag, #id, .class, [attr], [attr="value"], and descendant
// combinations of those ('#screen-login .btn').
function matchesCompound(el, compound) {
  if (el.nodeType !== 1) return false;
  let rest = compound;
  const tag = /^[a-zA-Z][\w-]*/.exec(rest);
  if (tag) {
    if (el.tagName !== tag[0].toLowerCase()) return false;
    rest = rest.slice(tag[0].length);
  }
  const id = /#([\w-]+)/.exec(rest);
  if (id && el.id !== id[1]) return false;
  for (const c of rest.matchAll(/\.([\w-]+)/g)) if (!el.classList.contains(c[1])) return false;
  for (const at of rest.matchAll(/\[([^\]=]+)(?:\s*=\s*"?([^"\]]*)"?)?\]/g)) {
    const have = el.getAttribute(at[1]);
    if (at[2] === undefined) { if (have === null) return false; }
    else if (have !== at[2]) return false;
  }
  return true;
}

function matchesPath(el, parts, index) {
  if (!matchesCompound(el, parts[index])) return false;
  if (index === 0) return true;
  let parent = el.parentNode;
  while (parent && parent.nodeType === 1) {
    if (matchesPath(parent, parts, index - 1)) return true;
    parent = parent.parentNode;
  }
  return false;
}

function matches(el, selector) {
  const parts = selector.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  return matchesPath(el, parts, parts.length - 1);
}

// -- the document -------------------------------------------------------
function makeDocument(opts) {
  opts = opts || {};
  const byId = new Map();
  const listeners = new Map();     // type -> [{ fn, capture, once }]
  const created = [];
  const inlineCache = new Map();

  function descendants(el) {
    const out = [];
    const walk = (node) => {
      for (const c of (node.children || [])) { out.push(c); walk(c); }
    };
    walk(el);
    return out;
  }

  function makeElement(tagName, nodeType) {
    const el = {
      nodeType: nodeType || 1,
      tagName: String(tagName).toLowerCase(),
      id: '',
      className: '',
      value: '',
      checked: false,
      disabled: false,
      scrollTop: 0,
      scrollHeight: 0,
      clientWidth: opts.width || 904,
      clientHeight: opts.height || 406,
      children: [],
      parentNode: null,
      dataset: {},
      _text: '',
      _attributes: new Map(),
      _listeners: new Map(),
      _html: null,
      // What the pages read or set as plain properties.
      hidden: false, tabIndex: -1, width: 0, height: 0,
      type: '', name: '', placeholder: '', href: '', src: '', title: '', alt: '', htmlFor: '',
      min: '', max: '', step: '', readOnly: false, required: false
    };
    const styleTarget = {};
    const cssName = (name) => String(name).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
    const cssProp = (name) => String(name).replace(/-([a-z])/g, (m, c) => c.toUpperCase());
    // A style attribute is a set of properties: what the page reads back
    // from el.style.display is what the attribute says.
    const applyCssText = (text) => {
      for (const key of Object.keys(styleTarget)) delete styleTarget[key];
      for (const part of String(text || '').split(';')) {
        const at = part.indexOf(':');
        if (at === -1) continue;
        const name = part.slice(0, at).trim();
        if (name) styleTarget[cssProp(name)] = part.slice(at + 1).trim();
      }
    };
    const readCssText = () => Object.keys(styleTarget).map((k) => cssName(k) + ': ' + styleTarget[k]).join('; ');
    el.classList = {
      add(...names) { for (const n of names) if (!el.className.split(/\s+/).includes(n)) el.className = (el.className + ' ' + n).trim(); },
      remove(...names) { el.className = el.className.split(/\s+/).filter((c) => c && !names.includes(c)).join(' '); },
      contains(n) { return el.className.split(/\s+/).includes(n); },
      toggle(n, force) {
        const on = force === undefined ? !el.classList.contains(n) : !!force;
        if (on) el.classList.add(n); else el.classList.remove(n);
        return on;
      }
    };
    Object.defineProperty(el, 'firstChild', { get: () => el.children[0] || null });
    Object.defineProperty(el, 'textContent', {
      get() { return (el._text || '') + el.children.map((c) => c.textContent).join(''); },
      set(v) { el._text = String(v); el.children.length = 0; el._html = null; }
    });
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._html === null ? serializeChildren(el) : el._html; },
      set(v) {
        el._html = String(v);
        el._text = '';
        el.children.length = 0;
        const frag = parseHtml(String(v), doc);
        for (const child of frag.children.slice()) el.appendChild(child);
      }
    });
    Object.defineProperty(el, 'style', {
      value: new Proxy(styleTarget, {
        get(t, k) {
          if (k === 'cssText') return readCssText();
          if (k === 'setProperty') return (name, val) => { t[cssProp(name)] = String(val); };
          if (k === 'removeProperty') return (name) => { delete t[cssProp(name)]; };
          if (k === 'getPropertyValue') return (name) => { const v = t[cssProp(name)]; return v === undefined ? '' : v; };
          if (k === 'length') return Object.keys(t).length;
          if (k === 'item') return (i) => Object.keys(t)[i] || '';
          if (typeof k === 'symbol') return t[k];
          // A property that was never set reads as an empty string, as in
          // a browser - not as undefined.
          return k in t ? t[k] : '';
        },
        set(t, k, v) { if (k === 'cssText') { applyCssText(v); return true; } t[k] = v; return true; }
      })
    });
    el.setAttribute = (name, value) => {
      const n = String(name).toLowerCase();
      el._attributes.set(n, String(value));
      if (n === 'id') { el.id = String(value); byId.set(el.id, el); }
      else if (n === 'class') el.className = String(value);
      else if (n === 'value') el.value = String(value);
      else if (n === 'checked') el.checked = true;
      else if (n === 'disabled') el.disabled = true;
      else if (n === 'style') el.style.cssText = String(value);
      else if (n.startsWith('data-')) el.dataset[n.slice(5).replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = String(value);
      else if (n === 'type') el.type = String(value);
      else if (n === 'name') el.name = String(value);
      else if (n === 'placeholder') el.placeholder = String(value);
      else if (n === 'href') el.href = String(value);
      else if (n === 'src') el.src = String(value);
      else if (n === 'title') el.title = String(value);
      else if (n === 'alt') el.alt = String(value);
      else if (n === 'for') el.htmlFor = String(value);
      else if (n === 'hidden') el.hidden = true;
      else if (n === 'tabindex') el.tabIndex = Number(value);
      else if (n === 'width') el.width = Number(value);
      else if (n === 'height') el.height = Number(value);
      else if (n === 'min' || n === 'max' || n === 'step') el[n] = String(value);
      else if (n === 'readonly') el.readOnly = true;
      else if (n === 'required') el.required = true;
    };
    el.getAttribute = (name) => {
      const n = String(name).toLowerCase();
      return el._attributes.has(n) ? el._attributes.get(n) : null;
    };
    el.removeAttribute = (name) => { el._attributes.delete(String(name).toLowerCase()); };
    el.hasAttribute = (name) => el._attributes.has(String(name).toLowerCase());
    // A script the page adds itself (the koi demo loads ghost.js that way)
    // is loaded when it enters the document, as a browser does.
    const noteInsert = (node) => {
      if (!node || node.tagName !== 'script' || node._parsed) return;
      if (!(node.getAttribute('src') || node.src)) return;
      if (opts.onScript) opts.onScript(node);
    };
    el.appendChild = (child) => {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      el.children.push(child);
      if (child.id) byId.set(child.id, child);
      noteInsert(child);
      return child;
    };
    el.removeChild = (child) => {
      const i = el.children.indexOf(child);
      if (i >= 0) { el.children.splice(i, 1); child.parentNode = null; }
      if (child.id && byId.get(child.id) === child) byId.delete(child.id);
      return child;
    };
    el.insertAdjacentHTML = (where, html) => {
      const frag = parseHtml(html, doc);
      for (const child of frag.children.slice()) {
        if (where === 'afterbegin') {
          child.parentNode = el;
          el.children.unshift(child);
          if (child.id) byId.set(child.id, child);
        } else el.appendChild(child);
      }
    };
    el.addEventListener = (type, fn, options) => {
      const capture = typeof options === 'object' && options ? !!options.capture : !!options;
      const once = typeof options === 'object' && options ? !!options.once : false;
      if (!el._listeners.has(type)) el._listeners.set(type, []);
      el._listeners.get(type).push({ fn: fn, capture: capture, once: once });
    };
    el.removeEventListener = (type, fn) => {
      const list = el._listeners.get(type);
      if (list) el._listeners.set(type, list.filter((l) => l.fn !== fn));
    };
    el.dispatchEvent = (event) => dispatch(el, event);
    el.click = () => dispatch(el, { type: 'click' });
    el.focus = () => { doc.activeElement = el; dispatch(el, { type: 'focus' }); };
    el.blur = () => { if (doc.activeElement === el) doc.activeElement = doc.body; dispatch(el, { type: 'blur' }); };
    el.querySelector = (sel) => descendants(el).find((d) => matches(d, sel)) || null;
    el.querySelectorAll = (sel) => descendants(el).filter((d) => matches(d, sel));
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: el.clientWidth, bottom: el.clientHeight, width: el.clientWidth, height: el.clientHeight });
    el.getContext = (kind) => (opts.getContext ? opts.getContext(kind, el) : null);
    el.contains = (other) => { let p = other; while (p) { if (p === el) return true; p = p.parentNode; } return false; };
    el.remove = () => { if (el.parentNode) el.parentNode.removeChild(el); };
    if (el.tagName === 'dialog') {
      // What a page does with a <dialog>: open it, close it, hear it close.
      el.open = false;
      el.returnValue = '';
      el.showModal = () => { el.open = true; el.setAttribute('open', ''); };
      el.show = () => { el.open = true; el.setAttribute('open', ''); };
      el.close = (value) => {
        if (!el.open) return;
        el.open = false;
        el.removeAttribute('open');
        if (value !== undefined) el.returnValue = String(value);
        dispatch(el, { type: 'close' });
      };
    }
    if (el.tagName === 'video') {
      // A film that is asked to play, and that no simulation ever shows.
      el.paused = true;
      el.currentTime = 0;
      el.play = () => { el.paused = false; return Promise.resolve(); };
      el.pause = () => { el.paused = true; };
    }
    // -- the rest of the element API the pages use -------------------
    // What the pages ask an element for, the way a browser answers.
    el.getElementsByClassName = (cls) => descendants(el).filter((d) => d.nodeType === 1 && d.classList.contains(cls));
    el.getElementsByTagName = (tag) => descendants(el).filter((d) => d.nodeType === 1 && d.tagName === String(tag).toLowerCase());
    el.getElementsByName = (name) => descendants(el).filter((d) => d.nodeType === 1 && d.getAttribute('name') === String(name));
    el.hasChildNodes = () => el.children.length > 0;
    el.normalize = () => {};
    Object.defineProperty(el, 'innerText', {
      get() { return el.textContent; },
      set(v) { el.textContent = v; }
    });
    Object.defineProperty(el, 'childElementCount', { get: () => el.children.filter((c) => c.nodeType === 1).length });
    Object.defineProperty(el, 'firstElementChild', { get: () => el.children.find((c) => c.nodeType === 1) || null });
    Object.defineProperty(el, 'lastElementChild', { get: () => {
      for (let k = el.children.length - 1; k >= 0; k--) if (el.children[k].nodeType === 1) return el.children[k];
      return null;
    } });
    Object.defineProperty(el, 'lastChild', { get: () => el.children[el.children.length - 1] || null });
    el.closest = (sel) => { let p = el; while (p && p.nodeType === 1) { if (matches(p, sel)) return p; p = p.parentNode; } return null; };
    el.matches = (sel) => matches(el, sel);
    el.append = (...nodes) => { for (const n of nodes) el.appendChild(typeof n === 'string' ? doc.createTextNode(n) : n); };
    el.prepend = (...nodes) => { for (const n of nodes.slice().reverse()) el.insertBefore(typeof n === 'string' ? doc.createTextNode(n) : n, el.firstChild); };
    el.insertBefore = (node, ref) => {
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = el;
      const at = ref ? el.children.indexOf(ref) : -1;
      if (at < 0) el.children.push(node); else el.children.splice(at, 0, node);
      if (node.id) byId.set(node.id, node);
      noteInsert(node);
      return node;
    };
    el.replaceChildren = (...nodes) => { el.children.length = 0; el._text = ''; el._html = null; el.append(...nodes); };
    el.replaceWith = (node) => { if (el.parentNode) { el.parentNode.insertBefore(node, el); el.remove(); } };
    el.before = (node) => { if (el.parentNode) el.parentNode.insertBefore(node, el); };
    el.after = (node) => {
      if (!el.parentNode) return;
      const sibs = el.parentNode.children;
      el.parentNode.insertBefore(node, sibs[sibs.indexOf(el) + 1] || null);
    };
    el.cloneNode = (deep) => {
      const copy = el.nodeType === 3 ? doc.createTextNode(el._text) : doc.createElement(el.tagName);
      for (const [name, value] of el._attributes) copy.setAttribute(name, value);
      copy._text = el._text;
      if (deep) for (const c of el.children) copy.appendChild(c.cloneNode(true));
      return copy;
    };
    el.scrollIntoView = () => {};
    el.scrollTo = () => {};
    el.scroll = () => {};
    el.scrollBy = () => {};
    el.scrollTop = 0;
    el.scrollLeft = 0;
    el.select = () => {};
    el.setSelectionRange = () => {};
    el.setRangeText = () => {};
    el.toDataURL = () => 'data:image/png;base64,';
    el.animate = () => ({ finished: Promise.resolve(), cancel() {}, finish() {}, pause() {}, play() {}, onfinish: null, addEventListener() {}, removeEventListener() {} });
    el.getAnimations = () => [];
    Object.defineProperty(el, 'childNodes', { get: () => el.children });
    Object.defineProperty(el, 'nextSibling', { get: () => { const p = el.parentNode; if (!p) return null; return p.children[p.children.indexOf(el) + 1] || null; } });
    Object.defineProperty(el, 'previousSibling', { get: () => { const p = el.parentNode; if (!p) return null; return p.children[p.children.indexOf(el) - 1] || null; } });
    Object.defineProperty(el, 'nextElementSibling', { get: () => {
      const p = el.parentNode; if (!p) return null;
      for (let k = p.children.indexOf(el) + 1; k < p.children.length; k++) if (p.children[k].nodeType === 1) return p.children[k];
      return null;
    } });
    Object.defineProperty(el, 'previousElementSibling', { get: () => {
      const p = el.parentNode; if (!p) return null;
      for (let k = p.children.indexOf(el) - 1; k >= 0; k--) if (p.children[k].nodeType === 1) return p.children[k];
      return null;
    } });
    Object.defineProperty(el, 'parentElement', { get: () => (el.parentNode && el.parentNode.nodeType === 1 ? el.parentNode : null) });
    Object.defineProperty(el, 'nodeName', { get: () => (el.nodeType === 3 ? '#text' : el.tagName.toUpperCase()) });
    Object.defineProperty(el, 'isConnected', { get: () => { let p = el; while (p.parentNode) p = p.parentNode; return p === doc; } });
    Object.defineProperty(el, 'ownerDocument', { get: () => doc });
    Object.defineProperty(el, 'offsetWidth', { get: () => el.clientWidth });
    Object.defineProperty(el, 'offsetHeight', { get: () => el.clientHeight });
    Object.defineProperty(el, 'offsetParent', { get: () => el.parentElement });
    Object.defineProperty(el, 'attributes', { get: () => [...el._attributes.entries()].map(([name, value]) => ({ name: name, value: value })) });
    Object.defineProperty(el.classList, 'value', { get: () => el.className });
    if (el.tagName === 'iframe') {
      // A frame always has a window. Until a scenario puts a real page in
      // it, messages to it are kept so they can be read back.
      el._messages = [];
      el.contentWindow = {
        postMessage(data, origin) { el._messages.push({ data: data, origin: origin || '*' }); },
        _messages: el._messages
      };
      let frameSrc = '';
      Object.defineProperty(el, 'src', {
        get() { return frameSrc; },
        set(v) {
          frameSrc = String(v);
          if (opts.onFrameSrc) opts.onFrameSrc(el, frameSrc);
        }
      });
    }

    created.push(el);
    return el;
  }

  function pathToRoot(node) {
    const path = [];
    let n = node;
    while (n) { path.push(n); n = n.parentNode; }
    if (path[path.length - 1] !== doc) path.push(doc);
    return path;
  }

  function dispatch(target, event) {
    const ev = Object.assign({
      type: '',
      target: target,
      defaultPrevented: false,
      preventDefault() { ev.defaultPrevented = true; },
      stopPropagation() { ev.stopped = true; }
    }, event || {});
    const path = pathToRoot(target);
    const fire = (node, phase) => {
      // What a browser does: while a handler runs, currentTarget is the
      // element it is running for (a backdrop that closes itself on a
      // click outside its content compares the two).
      ev.currentTarget = node;
      const list = (node === doc ? listeners : node._listeners).get(ev.type) || [];
      for (const l of list.slice()) {
        if (l.capture !== phase) continue;
        l.fn.call(node, ev);
        if (l.once) {
          const now = (node === doc ? listeners : node._listeners).get(ev.type) || [];
          const at = now.indexOf(l);
          if (at >= 0) now.splice(at, 1);
        }
      }
      if (ev.stopped) return;
      if (phase) return;   // an on<type> or inline handler fires once, on the way up
      // The on<type> property the views assign by hand...
      const handler = node['on' + ev.type];
      if (typeof handler === 'function') { handler.call(node, ev); return; }
      // ...and the inline one the HTML carries.
      const code = node.getAttribute && node.getAttribute('on' + ev.type);
      if (code && opts.evalInline) {
        const key = node;
        let fn = inlineCache.get(key);
        if (!fn) { fn = opts.evalInline(code); inlineCache.set(key, fn); }
        fn.call(node, ev);
      }
      ev.currentTarget = null;
    };
    for (let i = path.length - 1; i >= 0 && !ev.stopped; i--) fire(path[i], true);
    for (let i = 0; i < path.length && !ev.stopped; i++) fire(path[i], false);
    return !ev.defaultPrevented;
  }

  const doc = {
    nodeType: 9,
    visibilityState: 'visible',
    activeElement: null,
    createElement: (tag) => makeElement(tag),
    createTextNode: (text) => { const t = makeElement('#text', 3); t._text = String(text); return t; },
    getElementById: (id) => (byId.has(id) ? byId.get(id) : null),
    querySelector: (sel) => descendants(doc).find((d) => matches(d, sel)) || null,
    querySelectorAll: (sel) => descendants(doc).filter((d) => matches(d, sel)),
    getElementsByClassName: (cls) => descendants(doc).filter((d) => d.classList.contains(cls)),
    addEventListener: (type, fn, options) => {
      const capture = typeof options === 'object' && options ? !!options.capture : !!options;
      const once = typeof options === 'object' && options ? !!options.once : false;
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn: fn, capture: capture, once: once });
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type);
      if (list) listeners.set(type, list.filter((l) => l.fn !== fn));
    },
    dispatchEvent: (event) => dispatch(doc, event),
    _byId: byId,
    _created: created,
    _dispatch: dispatch,
    _descendants: () => descendants(doc)
  };
  doc.body = makeElement('body');
  doc.documentElement = makeElement('html');
  doc.children = [doc.body];
  doc.body.parentNode = doc;
  doc.documentElement.parentNode = null;
  doc.activeElement = doc.body;

  // -- the rest of the document API the pages use ----------------------
  doc.head = makeElement('head');
  doc.title = '';
  doc.readyState = 'complete';
  doc.URL = 'https://localhost/';
  doc.location = null;            // the world sets it
  doc.defaultView = null;         // the world sets it
  doc.currentScript = null;
  doc.cookie = '';
  doc.scrollingElement = doc.body;
  doc.createDocumentFragment = () => makeElement('#fragment');
  doc.createComment = (text) => { const c = makeElement('#comment', 8); c._text = String(text); return c; };
  doc.getElementsByTagName = (tag) => descendants(doc).filter((d) => d.tagName === String(tag).toLowerCase());
  doc.getElementsByName = (name) => descendants(doc).filter((d) => d.getAttribute('name') === String(name));
  doc.execCommand = () => false;
  doc.hasFocus = () => true;
  doc.elementFromPoint = () => null;
  Object.defineProperty(doc, 'forms', { get: () => descendants(doc).filter((d) => d.tagName === 'form') });
  Object.defineProperty(doc, 'images', { get: () => descendants(doc).filter((d) => d.tagName === 'img') });
  Object.defineProperty(doc, 'links', { get: () => descendants(doc).filter((d) => d.tagName === 'a') });
  Object.defineProperty(doc, 'scripts', { get: () => descendants(doc).filter((d) => d.tagName === 'script') });

  // The page, built the way the APK builds it: the whole file, head
  // included, with the scene injected at the marker.
  if (opts.shell) {
    let html = fs.readFileSync(opts.shell, 'utf8');
    // The blocks of the injected page are remembered, so the world can
    // name them after the file they really come from.
    let injected = null;
    if (opts.inject) {
      const body = bodyOf(opts.inject);
      html = html.replace('<!-- ROWING_DISPLAY -->', body);
      injected = new Set();
      const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
      let m;
      while ((m = re.exec(body))) { if (!/\bsrc\s*=/i.test(m[1])) injected.add(m[2]); }
    }
    const frag = parseHtml(html, doc);
    const htmlEl = opts.full === false ? null : frag.children.find((c) => c.tagName === 'html');
    if (htmlEl) {
      doc.documentElement = htmlEl;
      doc.head = htmlEl.children.find((c) => c.tagName === 'head') || doc.head;
      doc.body = htmlEl.children.find((c) => c.tagName === 'body') || doc.body;
      htmlEl.parentNode = doc;
      doc.children = [htmlEl];
      doc.activeElement = doc.body;
      doc.scrollingElement = doc.body;
      const title = descendants(doc.head).find((d) => d.tagName === 'title');
      if (title) doc.title = title.textContent;
    } else {
      for (const child of frag.children.slice()) doc.body.appendChild(child);
    }
    if (injected) {
      for (const el of descendants(doc)) {
        if (el.tagName !== 'script' || el.getAttribute('src')) continue;
        if (injected.has(el.textContent)) el.__from = opts.inject;
      }
    }
  }
  return doc;
}

// Every script of the page, in document order: what a browser would run.
function listScripts(doc) {
  const out = [];
  for (const el of doc._descendants()) {
    if (el.tagName !== 'script') continue;
    const src = el.getAttribute('src');
    out.push({ el: el, src: src, type: el.getAttribute('type'), text: src ? '' : el.textContent });
  }
  return out;
}

module.exports = { makeDocument, parseHtml, matches, listScripts };
