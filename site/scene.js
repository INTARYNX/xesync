/* XEsync Rowing - the live scene of the home page.
   It is the app's own scene, drawn by the same shader code. site/scene/*.json
   is written by decors/outils/vers-site.js; never edit those files by hand.

   Four passes: the sky, the water, the boat over them, the weather over all. The
   shaders are prepared in the background and the picture under the canvas
   stays up until the first frame is ready - or for good, if WebGL is not
   there or takes too long. */
var XEscene = (function () {
  'use strict';

  var FLOW_RATE = 0.10, FLOW_WRAP = 240, DAY_S = 300;   // rowing_display.js
  var LOOP_CLOCK = 212, LOOP_FPS = 24;
  // The land and the sky may be drawn smaller than the screen when the graphics
  // card is slow. The boat and the rower never are, unless that is not enough.
  var MAX_PIXELS = 1100000, MIN_PIXELS = 420000;
  var MAX_SHARP = 3200000, MIN_SHARP = 900000;
  var COPY = 'precision mediump float; varying vec2 v_uv; uniform sampler2D u_back;' +
             'void main() { gl_FragColor = texture2D(u_back, v_uv); }';
  var GIVE_UP_MS = 45000;

  // How the scene moves: the clock, the stroke and the way the water goes by.
  // The loops of the home page (site/scene/*.mp4) are drawn with it too, so the
  // live scene can take over from one without a jump.
  function motion() {
    var m = { clock: 0, day: 3, phase: 0, flow: 0, spm: 24, shown: 24 };
    var surge = 1;
    m.speed = function () { return Math.min(1, Math.max(0.2, 0.62 + (m.shown - 24) * 0.026)); };
    // The rower's stroke, as rowing_display.js draws it: the drive takes a
    // larger share of the stroke as the rate goes up.
    m.pose = function () {
      var d = Math.min(0.5, Math.max(0.25, 1 / 3 + (m.shown - 24) * 0.0085));
      var s = m.phase < 1 - d ? 0.375 + m.phase * 0.625 / (1 - d) : (m.phase - 1 + d) * 0.375 / d;
      return s % 1;
    };
    m.advance = function (dt) {
      m.shown += (m.spm - m.shown) * Math.min(1, dt * 1.5);
      m.clock += dt;
      if (m.clock >= DAY_S) { m.clock -= DAY_S; m.day += 1; }
      m.phase = (m.phase + dt * m.shown / 60) % 1;                // 0 is the finish
      var pulse = 1 + 0.2 * Math.cos(2 * Math.PI * (m.phase - 0.08));
      surge += (pulse - surge) * Math.min(1, dt * 12);
      m.flow -= dt * m.speed() * FLOW_RATE * surge;
      if (m.flow < -FLOW_WRAP) m.flow += FLOW_WRAP;
    };
    // Where the page's loop is, `t` seconds after its start (from -1 s).
    m.startAt = function (t) {
      m.clock = LOOP_CLOCK - 1; m.day = 3; m.phase = 0; m.flow = 0; m.shown = 24; surge = 1;
      for (var n = Math.round((t + 1) * LOOP_FPS); n > 0; n--) m.advance(1 / LOOP_FPS);
      return m;
    };
    return m.startAt(0);
  }

  function create(canvas, opts) {
    var gl = null, par = null, common = null, lost = false;
    var boat = null, scene = null;       // what is on screen
    var files = {}, cache = {};
    var targets = [], width = 0, height = 0, pixels = 700000;
    var farW = 0, farH = 0, sharp = MAX_SHARP;
    var wanted = 0, running = false, raf = 0, last = 0;
    var slow = 0, seen = 0, average = 0;
    var move = motion();

    function getJson(name) {
      if (!files[name]) {
        files[name] = fetch('scene/' + name + '.json?v=10').then(function (r) {
          if (!r.ok) throw new Error(name + ': ' + r.status);
          return r.json();
        });
        files[name].catch(function () { delete files[name]; });
      }
      return files[name];
    }

    function open() {
      // Asking whether a shader is ready can freeze the page until it is. This
      // extension answers at once; Firefox does not have it, but its WebGL 2
      // has fences, which say the same thing.
      var want = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' };
      var probe = document.createElement('canvas').getContext('webgl');
      if (!probe) return false;
      var quick = !!probe.getExtension('KHR_parallel_shader_compile');
      var lose = probe.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      gl = (!quick && canvas.getContext('webgl2', want)) || canvas.getContext('webgl', want);
      if (!gl) return false;
      par = gl.getExtension('KHR_parallel_shader_compile');
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      canvas.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        lost = true;
        stop();
        opts.onLost();
      });
      return true;
    }
    // Starts the work and comes back at once; ready() waits for the end.
    function build(source) {
      var p = gl.createProgram();
      [[gl.VERTEX_SHADER, common.vs], [gl.FRAGMENT_SHADER, source]].forEach(function (s) {
        var sh = gl.createShader(s[0]);
        gl.shaderSource(sh, s[1]);
        gl.compileShader(sh);
        gl.attachShader(p, sh);
        gl.deleteShader(sh);
      });
      gl.bindAttribLocation(p, 0, 'a_pos');
      gl.linkProgram(p);
      if (!par && gl.fenceSync) {
        p.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
      return p;
    }
    function ready(programs) {
      var start = Date.now();
      return new Promise(function (resolve, reject) {
        (function look() {
          if (lost) return reject(new Error('context lost'));
          var done = programs.every(function (p) {
            if (par) return gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR);
            return !p.fence || gl.getSyncParameter(p.fence, gl.SYNC_STATUS) === gl.SIGNALED;
          });
          if (!done) {
            if (Date.now() - start > GIVE_UP_MS) return reject(new Error('too slow'));
            return setTimeout(look, 60);
          }
          try { resolve(programs.map(locate)); } catch (e) { reject(e); }
        })();
      });
    }
    function locate(p) {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        var why = gl.getAttachedShaders(p).map(function (s) { return gl.getShaderInfoLog(s); });
        throw new Error([gl.getProgramInfoLog(p)].concat(why).join(' ').trim() || 'the scene could not be prepared');
      }
      var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < n; i++) {
        var name = gl.getActiveUniform(p, i).name;
        u[name] = gl.getUniformLocation(p, name);
      }
      return { program: p, u: u };
    }

    // Shows a scenery. Resolves true when it is on screen, false when another
    // one was asked for in the meantime.
    function show(key, season) {
      var turn = ++wanted;
      return Promise.all([getJson('common'), getJson(key)]).then(function (r) {
        if (turn !== wanted) return false;
        common = r[0];
        if (!gl && !open()) throw new Error('no WebGL');
        if (!cache[key]) {
          var src = common.tools + r[1].scenery;
          // The season does not change on the page: said once and for all, it
          // spares the shader the three others.
          if (season) {
            src = src.replace('uniform vec4 u_saison;', 'const vec4 u_saison = vec4(' +
              common.seasons[season].saison.map(function (v) { return v.toFixed(1); }).join(',') + ');');
          }
          cache[key] = ready([build(src + common.sky), build(src + common.water), build(src + common.front)]);
          cache[key].catch(function () { delete cache[key]; });
        }
        if (!boat) {
          boat = ready([build(common.tools + common.boat), build(COPY)]);
          boat.catch(function () { boat = null; });
        }
        return Promise.all([cache[key], boat]).then(function (p) {
          if (turn !== wanted) return false;
          scene = { sky: p[0][0], water: p[0][1], front: p[0][2], boat: p[1][0], copy: p[1][1],
                    wear: season ? common.seasons[season] : common.club };
          if (!raf) { last = 0; render(0); }
          return true;
        });
      });
    }

    // The size that holds in `budget` pixels, and never more than the screen has.
    function fit(w, h, budget) {
      var full = w * h * Math.pow(Math.min(window.devicePixelRatio || 1, 2), 2);
      var k = Math.sqrt(Math.min(budget, full) / (w * h));
      return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))];
    }
    function target(i, W, H) {
      var t = targets[i] || (targets[i] = { tex: gl.createTexture(), fb: gl.createFramebuffer() });
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    }
    function resize() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return false;
      var near = fit(w, h, sharp), far = fit(w, h, Math.min(pixels, sharp));
      if (near[0] !== width || near[1] !== height) {
        width = canvas.width = near[0];
        height = canvas.height = near[1];
        target(1, width, height);
      }
      if (far[0] !== farW || far[1] !== farH) {
        farW = far[0];
        farH = far[1];
        target(0, farW, farH);
        target(2, farW, farH);
      }
      return true;
    }

    function pass(p, target, source) {
      var u = p.u, w = scene.wear;
      function one(n, v) { if (u[n]) gl.uniform1f(u[n], v); }
      function three(n, v) { if (u[n]) gl.uniform3f(u[n], v[0], v[1], v[2]); }
      gl.useProgram(p.program);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
      if (source) gl.bindTexture(gl.TEXTURE_2D, source.tex);
      if (u.u_back) gl.uniform1i(u.u_back, 0);
      one('u_time', move.clock); one('u_day', move.day); one('u_speed', move.speed()); one('u_flow', move.flow);
      one('u_phase', move.pose()); one('u_spm', move.shown);
      one('u_aspect', canvas.clientWidth / canvas.clientHeight);
      three('u_hullA', w.hullA); three('u_hullB', w.hullB);
      three('u_shirt', w.shirt); three('u_shorts', w.shorts); three('u_cap', w.cap);
      three('u_ridgeFar', w.ridgeFar); three('u_ridgeNear', w.ridgeNear); three('u_tree', w.tree);
      one('u_treeDensity', w.treeDensity);
      if (u.u_saison) gl.uniform4f(u.u_saison, w.saison[0], w.saison[1], w.saison[2], w.saison[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function render(dt) {
      if (lost || !scene || !resize()) return;
      if (dt) move.advance(dt);
      gl.bindTexture(gl.TEXTURE_2D, null);
      // The water stops at the horizon, 0.60 of the way up (the shader's own).
      var line = Math.ceil(farH * 0.60 - 0.5);
      gl.viewport(0, 0, farW, farH);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, line, farW, farH - line);
      pass(scene.sky, targets[0], null);
      gl.scissor(0, 0, farW, line);
      pass(scene.water, targets[0], null);
      // The boat and its wake, small too: nothing of them goes above 0.62.
      line = Math.ceil(farH * 0.62);
      gl.scissor(0, line, farW, farH - line);
      pass(scene.copy, targets[2], targets[0]);
      gl.scissor(0, 0, farW, line);
      pass(scene.boat, targets[2], targets[0]);
      // From here on, the screen's own size: all of it enlarged, then the hull,
      // the rower and the oars drawn again, sharp, in the box they stay in.
      gl.viewport(0, 0, width, height);
      gl.scissor(0, 0, width, height);
      pass(scene.copy, targets[1], targets[2]);
      var half = Math.ceil(height * 0.37), low = Math.floor(height * 0.31);
      gl.scissor(Math.max(0, Math.floor(width / 2) - half), low, 2 * half, Math.ceil(height * 0.55) - low);
      pass(scene.boat, targets[1], targets[0]);
      gl.disable(gl.SCISSOR_TEST);
      pass(scene.front, null, targets[1]);
    }

    // Fewer pixels when the frames come late, more when there is room.
    function pace(ms) {
      seen += 1;
      if (seen < 12 || ms > 250) return;
      average += (ms - average) * 0.05;
      if (!average) average = ms;
      if (seen % 45) return;
      if (average > 24) {
        slow += 1;
        if (pixels > MIN_PIXELS) pixels = Math.max(MIN_PIXELS, pixels * 0.6);
        else sharp = Math.max(MIN_SHARP, Math.min(sharp, width * height) * 0.75);
      } else if (average < 17.5 && slow === 0 && pixels < MAX_PIXELS) pixels = Math.min(MAX_PIXELS, pixels * 1.25);
    }
    function frame(now) {
      raf = running ? requestAnimationFrame(frame) : 0;
      var ms = last ? now - last : 0;
      last = now;
      if (ms) pace(ms);
      render(Math.min(ms, 100) / 1000);
      if (opts.onFrame) opts.onFrame(move.clock);
    }
    function play() { if (!running && !lost) { running = true; last = 0; seen = 0; average = 16; raf = requestAnimationFrame(frame); } }
    function stop() { running = false; cancelAnimationFrame(raf); raf = 0; }

    return {
      show: show, play: play, stop: stop,
      setMoment: function (seconds, dayIndex) { move.clock = seconds; move.day = dayIndex; if (!running) render(0); },
      setRate: function (v) { move.spm = v; },
      startAt: function (t) { move.startAt(t); },
      state: function () { return { width: width, height: height, far: farW + 'x' + farH, frame: average, clock: move.clock }; }
    };
  }

  return { create: create, motion: motion, LOOP_FPS: LOOP_FPS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = XEscene;
