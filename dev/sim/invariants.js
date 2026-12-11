'use strict';
// =====================================================================
// dev/sim/invariants.js - what must be true whatever the scenario did.
//
// These run after every scenario that boots a page. They are not the
// point of a scenario (its own checks are); they are the things that
// must never happen, in any scenario at all. A scenario that means to
// provoke one of them says so (opts.skip).
// =====================================================================

const H_PX = 406;
const JUMP_PX = 8;

function problems(sim, opts) {
  opts = opts || {};
  const skip = new Set(opts.skip || []);
  const out = [];

  // Nothing threw, and no promise went uncaught.
  if (!skip.has('errors')) {
    for (const e of sim.errors) out.push('error at ' + e.at + ': ' + e.message + (e.where ? ' (' + e.where + ')' : ''));
  }

  // Nothing on the screen says NaN, Infinity or undefined. A block that
  // holds a script or a style (the scene's shader is one) is source, not
  // something the rower reads: it is left out.
  const holdsSource = (el) => el.tagName === 'script' || el.tagName === 'style' ||
    (el.children || []).some(holdsSource);
  if (!skip.has('text')) {
    for (const el of sim.document._descendants()) {
      if (!el.id || el.nodeType !== 1 || holdsSource(el)) continue;
      const t = String(el.textContent || '');
      if (/\bNaN\b|Infinity|undefined|null/.test(t)) out.push('text of #' + el.id + ' reads "' + t.slice(0, 60) + '"');
    }
  }

  // Nothing sent to the shader was not a number.
  if (!skip.has('uniforms')) {
    for (const u of sim.gl.nonFinite) out.push('uniform ' + u.name + ' was sent ' + JSON.stringify(u.values));
    for (const [canvas, c2d] of (sim.contexts2d || new Map())) {
      for (const u of c2d.nonFinite) out.push('canvas 2d ' + u.name + ' was given ' + JSON.stringify(u.values));
    }
  }

  const track = sim.track || [];

  // The ghost never leapt.
  if (!skip.has('ghost') && track.length > 1) {
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1], b = track[i];
      if (!a.on || !b.on) continue;
      const step = Math.abs(b.offset - a.offset) * H_PX;
      if (step > JUMP_PX) {
        out.push('the ghost moved ' + step.toFixed(1) + ' px in one picture at ' + b.at);
        break;
      }
    }
  }

  // The session clock and the distance never went backwards on the water.
  if (!skip.has('monotonic')) {
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1], b = track[i];
      if (a.session !== b.session) continue;   // another session: the clock starts again
      if (b.distance < a.distance - 0.001) { out.push('the distance went back from ' + a.distance + ' to ' + b.distance); break; }
      if (b.elapsed < a.elapsed - 0.001) { out.push('the session clock went back from ' + a.elapsed + ' to ' + b.elapsed); break; }
    }
  }

  // The token never ended up in what the capture sends.
  if (!skip.has('token')) {
    const ui = typeof sim.ui === 'function' ? sim.ui() : null;
    const token = ui && ui.token;
    if (token && sim.server.captures) {
      const text = JSON.stringify(sim.server.captures());
      if (text.indexOf(token) !== -1) out.push('the session token is in a capture chunk');
    }
  }

  return out;
}

module.exports = { problems, H_PX, JUMP_PX };
