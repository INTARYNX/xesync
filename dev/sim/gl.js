'use strict';
// =====================================================================
// dev/sim/gl.js - a WebGL context that says yes to everything and
// remembers everything. The scene's shader is not run here (that needs
// a GPU); what this catches is what reaches the shader: a uniform that
// is NaN, a program that was never linked, a frame that was never drawn.
// =====================================================================

function makeGL(canvas) {
  const state = {
    uniforms: {},          // name -> last values sent
    nonFinite: [],         // every uniform value that was not a finite number
    draws: 0,
    programs: [],
    shaders: [],
    viewport: null,
    calls: []
  };
  const locNames = new WeakMap();

  function record(name, values) {
    state.uniforms[name] = values;
    for (const v of values) {
      if (typeof v !== 'number' || !Number.isFinite(v)) state.nonFinite.push({ name, values: values.slice() });
    }
  }

  const gl = {
    canvas: canvas,
    VERTEX_SHADER: 0x8B31, FRAGMENT_SHADER: 0x8B30,
    COMPILE_STATUS: 0x8B81, LINK_STATUS: 0x8B82,
    ARRAY_BUFFER: 0x8892, STATIC_DRAW: 0x88E4, FLOAT: 0x1406, TRIANGLES: 0x0004,
    createShader(type) { const s = { type: type, source: '' }; state.shaders.push(s); return s; },
    shaderSource(sh, src) { sh.source = src; },
    compileShader(sh) { sh.compiled = true; },
    getShaderParameter() { return true; },
    getShaderInfoLog() { return ''; },
    createProgram() { const p = { shaders: [], linked: false }; state.programs.push(p); return p; },
    attachShader(p, s) { p.shaders.push(s); },
    getAttachedShaders(p) { return p.shaders.slice(); },
    linkProgram(p) { p.linked = true; },
    getProgramParameter() { return true; },
    getProgramInfoLog() { return ''; },
    getUniformLocation(p, name) { const loc = { name: name }; locNames.set(loc, name); return loc; },
    getAttribLocation() { return 0; },
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    createBuffer() { return {}; },
    bindBuffer() {},
    bufferData() {},
    useProgram(p) { state.program = p; },
    viewport(x, y, wd, ht) { state.viewport = [x, y, wd, ht]; },
    uniform1f(loc, v) { record(locNames.get(loc) || '?', [v]); },
    uniform3f(loc, a, b, c) { record(locNames.get(loc) || '?', [a, b, c]); },
    uniform4f(loc, a, b, c, d) { record(locNames.get(loc) || '?', [a, b, c, d]); },
    drawArrays() { state.draws++; }
  };
  // What the simulation reads back: the numbers, not the functions.
  Object.defineProperty(gl, 'draws', { get: () => state.draws });
  Object.defineProperty(gl, 'uniforms', { get: () => state.uniforms });
  Object.defineProperty(gl, 'nonFinite', { get: () => state.nonFinite });
  Object.defineProperty(gl, 'programs', { get: () => state.programs });
  Object.defineProperty(gl, 'calls', { get: () => state.calls });
  // The viewport is a method of the context: what it was last set to is
  // read from gl._state.viewport.
  gl._state = state;

  // Anything else the scene asks for is recorded and answered with nothing.
  return new Proxy(gl, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return (...args) => { state.calls.push({ name: String(prop), args: args }); return undefined; };
    }
  });
}

// A 2D context for the pages that draw graphs: it says yes to everything
// and remembers what was asked, so a page that draws can be checked for
// having drawn, and one that passes NaN to the canvas is caught.
function make2D(canvas) {
  const state = { canvas: canvas, calls: [], nonFinite: [] };
  const note = (name, args) => {
    state.calls.push({ name: name, args: args });
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) state.nonFinite.push({ name: name, values: args.slice() });
    }
  };
  const target = {
    canvas: canvas,
    calls: state.calls,
    nonFinite: state.nonFinite,
    measureText: (text) => ({ width: String(text).length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, (w || 1) * (h || 1) * 4)), width: w, height: h }),
    isPointInPath: () => false
  };
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (prop === 'then') return undefined;
      return (...args) => { note(String(prop), args); return undefined; };
    },
    set(t, prop, value) { t[prop] = value; return true; }
  });
}

module.exports = { makeGL, make2D };
