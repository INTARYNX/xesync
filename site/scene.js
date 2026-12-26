/* XEsync Rowing - the live scene of the home page.
   It is the app's own scene, drawn by the same shader code. site/scene/*.json
   is written by decors/outils/vers-site.js; never edit those files by hand.

   Three passes: the scenery, the boat over it, the weather over both. The
   shaders are prepared in the background and the picture under the canvas
   stays up until the first frame is ready - or for good, if WebGL is not
   there or takes too long. */
var XEscene = (function () {
  'use strict';

  var FLOW_RATE = 0.10, FLOW_WRAP = 240, DAY_S = 300;   // rowing_display.js
  var MAX_PIXELS = 1100000, MIN_PIXELS = 260000;
  var GIVE_UP_MS = 45000;

  function create(canvas, opts) {
    var gl = null, par = null, common = null, lost = false;
    var boat = null, scene = null;       // what is on screen
    var files = {}, cache = {};
    var targets = [], width = 0, height = 0, pixels = 900000;
    var wanted = 0, running = false, raf = 0, last = 0;
    var slow = 0, seen = 0, average = 0;
    var clock = 212, day = 3, phase = 0, flow = 0, surge = 1;
    var spm = 24, shownSpm = 24;

    function getJson(name) {
      if (!files[name]) {
        files[name] = fetch('scene/' + name + '.json').then(function (r) {
          if (!r.ok) throw new Error(name + ': ' + r.status);
          return r.json();
        });
        files[name].catch(function () { delete files[name]; });
      }
      return files[name];
    }

    function open() {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false,
                                        powerPreference: 'high-performance' });
      if (!gl) return false;
      // Without it, preparing a shader on Windows freezes the whole page.
      par = gl.getExtension('KHR_parallel_shader_compile');
      if (!par && isDirect3D()) return false;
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
    function isDirect3D() {
      var info = gl.getExtension('WEBGL_debug_renderer_info');
      return !!info && /Direct3D/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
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
      return p;
    }
    function ready(programs) {
      var start = Date.now();
      return new Promise(function (resolve, reject) {
        (function look() {
          if (lost) return reject(new Error('context lost'));
          var done = !par || programs.every(function (p) {
            return gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR);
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
          cache[key] = ready([build(src + common.back), build(src + common.front)]);
          cache[key].catch(function () { delete cache[key]; });
        }
        if (!boat) {
          boat = ready([build(common.tools + common.boat)]);
          boat.catch(function () { boat = null; });
        }
        return Promise.all([cache[key], boat]).then(function (p) {
          if (turn !== wanted) return false;
          scene = { back: p[0][0], front: p[0][1], boat: p[1][0],
                    wear: season ? common.seasons[season] : common.club };
          if (!raf) { last = 0; render(0); }
          return true;
        });
      });
    }

    function resize() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return false;
      var full = w * h * Math.pow(Math.min(window.devicePixelRatio || 1, 2), 2);
      var k = Math.sqrt(Math.min(pixels, full) / (w * h));
      var W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
      if (W === width && H === height) return true;
      width = canvas.width = W;
      height = canvas.height = H;
      for (var i = 0; i < 2; i++) {
        var t = targets[i] || (targets[i] = { tex: gl.createTexture(), fb: gl.createFramebuffer() });
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      }
      gl.viewport(0, 0, W, H);
      return true;
    }

    // The rower's stroke, as rowing_display.js draws it: the drive takes a
    // larger share of the stroke as the rate goes up.
    function pose() {
      var d = Math.min(0.5, Math.max(0.25, 1 / 3 + (shownSpm - 24) * 0.0085));
      var s = phase < 1 - d ? 0.375 + phase * 0.625 / (1 - d) : (phase - 1 + d) * 0.375 / d;
      return s % 1;
    }
    function advance(dt) {
      shownSpm += (spm - shownSpm) * Math.min(1, dt * 1.5);
      clock += dt;
      if (clock >= DAY_S) { clock -= DAY_S; day += 1; }
      phase = (phase + dt * shownSpm / 60) % 1;                  // 0 is the finish
      var pulse = 1 + 0.2 * Math.cos(2 * Math.PI * (phase - 0.08));
      surge += (pulse - surge) * Math.min(1, dt * 12);
      flow -= dt * speed() * FLOW_RATE * surge;
      if (flow < -FLOW_WRAP) flow += FLOW_WRAP;
    }
    function speed() { return Math.min(1, Math.max(0.2, 0.62 + (shownSpm - 24) * 0.026)); }

    function pass(p, target, source) {
      var u = p.u, w = scene.wear;
      function one(n, v) { if (u[n]) gl.uniform1f(u[n], v); }
      function three(n, v) { if (u[n]) gl.uniform3f(u[n], v[0], v[1], v[2]); }
      gl.useProgram(p.program);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
      if (source) gl.bindTexture(gl.TEXTURE_2D, source.tex);
      if (u.u_back) gl.uniform1i(u.u_back, 0);
      one('u_time', clock); one('u_day', day); one('u_speed', speed()); one('u_flow', flow);
      one('u_phase', pose()); one('u_spm', shownSpm); one('u_scale', opts.scale || 0.6);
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
      advance(dt);
      gl.bindTexture(gl.TEXTURE_2D, null);
      pass(scene.back, targets[0], null);
      pass(scene.boat, targets[1], targets[0]);
      pass(scene.front, null, targets[1]);
    }

    // Fewer pixels when the frames come late, more when there is room.
    function pace(ms) {
      seen += 1;
      if (seen < 12 || ms > 250) return;
      average += (ms - average) * 0.05;
      if (!average) average = ms;
      if (seen % 45) return;
      if (average > 24 && pixels > MIN_PIXELS) { pixels = Math.max(MIN_PIXELS, pixels * 0.7); slow += 1; }
      else if (average < 17.5 && slow === 0 && pixels < MAX_PIXELS) pixels = Math.min(MAX_PIXELS, pixels * 1.25);
    }
    function frame(now) {
      raf = running ? requestAnimationFrame(frame) : 0;
      var ms = last ? now - last : 0;
      last = now;
      if (ms) pace(ms);
      render(Math.min(ms, 100) / 1000);
      if (opts.onFrame) opts.onFrame(clock);
    }
    function play() { if (!running && !lost) { running = true; last = 0; seen = 0; average = 16; raf = requestAnimationFrame(frame); } }
    function stop() { running = false; cancelAnimationFrame(raf); raf = 0; }

    return {
      show: show, play: play, stop: stop,
      setMoment: function (seconds, dayIndex) { clock = seconds; day = dayIndex; if (!running) render(0); },
      setRate: function (v) { spm = v; },
      state: function () { return { width: width, height: height, frame: average, clock: clock }; }
    };
  }

  return { create: create };
})();
