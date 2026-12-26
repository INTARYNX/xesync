/* XEsync Rowing - the floating logo of the home page: a wave, a bloom, a
   chromatic sheen and scanlines, in memory of the Amiga demos.
   It is the first thing on the page, so this file is loaded right after its
   canvas, before anything else, and waits for nothing. */
(function () {
  'use strict';

  // Courier Prime Bold (SIL Open Font License), only the letters XEsyncROWING.
  var LETTERS = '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';

  /* ── LOGO ANIMATION ─────────────────────────────────────── */
  var LOGO_FONT_SPEC = '700 120px "XEsync logo", "Courier Prime", "Courier New", Courier, monospace';

  var canvas = document.getElementById('bg');
  if (canvas && canvas.getContext) {
    // Firefox shows this canvas through the same thread as the live scene, which
    // is busy for seconds while the scene is prepared: the logo would stop. Said
    // to be read often, it is drawn without the graphics card. Chrome does not
    // need it, and is slower with it.
    var firefox = 'mozInnerScreenX' in window;
    var ctx = canvas.getContext('2d', firefox ? { willReadFrequently: true } : undefined);

    function viewportWidth() {
      // On some mobile browsers innerWidth can briefly retain the landscape
      // value after rotating back to portrait. clientWidth tracks the layout
      // viewport, which is what the canvas must match.
      return document.documentElement.clientWidth || window.innerWidth;
    }

    function sizeCanvas() {
      var width = viewportWidth();
      canvas.width = width;
      var topPad = width < 900 ? 80 : 100;
      canvas.height = topPad + 220;
    }
    sizeCanvas();
    function syncCanvasSize() {
      sizeCanvas();
    }
    window.addEventListener('resize', syncCanvasSize);
    window.addEventListener('orientationchange', syncCanvasSize);

    var t = 0;
    var logoCanvas = null;
    var animationStarted = false;
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var frame = 0;
    var lastTime = 0;
    var logoVisible = true;
    // The home page floats the logo over the live scene: no graphs behind it,
    // and a dark edge around the letters, for a noon sky as white as they are.
    var overScene = canvas.hasAttribute('data-plain');

    // Decorative telemetry, inspired by the rowing screen's metric palette.
    // All signals are procedural: no workout data is represented here.
    function drawGraphs(topPad) {
      var width = Math.min(canvas.width - 24, 1100);
      var left = (canvas.width - width) / 2;
      var top = topPad + 8;
      var height = 182;
      var colors = ['0, 212, 255', '169, 132, 255', '255, 104, 176', '255, 199, 48'];
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, width, height);
      ctx.clip();

      var fade = ctx.createLinearGradient(left, 0, left + width, 0);
      fade.addColorStop(0, 'rgba(0, 212, 255, 0)');
      fade.addColorStop(0.15, 'rgba(0, 212, 255, 0.09)');
      fade.addColorStop(0.85, 'rgba(0, 212, 255, 0.09)');
      fade.addColorStop(1, 'rgba(0, 212, 255, 0)');
      ctx.strokeStyle = fade;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var gx = left - (t * 9 % 36); gx < left + width; gx += 36) {
        ctx.moveTo(gx, top); ctx.lineTo(gx, top + height);
      }
      for (var gy = top + 16; gy < top + height; gy += 30) {
        ctx.moveTo(left, gy); ctx.lineTo(left + width, gy);
      }
      ctx.stroke();

      for (var channel = 0; channel < colors.length; channel++) {
        var trace = ctx.createLinearGradient(left, 0, left + width, 0);
        trace.addColorStop(0, 'rgba(' + colors[channel] + ', 0)');
        trace.addColorStop(0.12, 'rgba(' + colors[channel] + ', 0.42)');
        trace.addColorStop(0.4, 'rgba(' + colors[channel] + ', 0.12)');
        trace.addColorStop(0.6, 'rgba(' + colors[channel] + ', 0.12)');
        trace.addColorStop(0.88, 'rgba(' + colors[channel] + ', 0.42)');
        trace.addColorStop(1, 'rgba(' + colors[channel] + ', 0)');
        ctx.strokeStyle = trace;
        ctx.lineWidth = channel === 0 ? 1.6 : 1;
        ctx.beginPath();
        for (var x = 0; x <= width; x += 3) {
          var phase = x * 0.022 + t * 0.8 + channel * 2.1;
          var stroke = Math.pow((Math.sin(phase * 1.8) + 1) / 2, 8);
          var signal = Math.sin(phase) * 10 + Math.sin(phase * 0.43 + channel) * 14;
          var y = top + 43 + channel * 32 + signal - stroke * (channel === 2 ? 28 : 12);
          if (x === 0) ctx.moveTo(left + x, y);
          else ctx.lineTo(left + x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    function buildLogo() {
      logoCanvas = document.createElement('canvas');
      logoCanvas.width = 700;
      logoCanvas.height = 180;
      var lc = logoCanvas.getContext('2d');
      lc.imageSmoothingEnabled = false;

      var grad = lc.createLinearGradient(0, 0, 0, logoCanvas.height);
      grad.addColorStop(0,   '#00d4ff');
      grad.addColorStop(0.5, '#0099ff');
      grad.addColorStop(1,   '#0066cc');

      lc.font = LOGO_FONT_SPEC;
      lc.textAlign = 'left';
      lc.textBaseline = 'middle';

      var cx = logoCanvas.width / 2;
      var cy = 72;
      var wXE  = lc.measureText('XE').width;
      var wSyn = lc.measureText('sync').width;
      var x0 = cx - (wXE + wSyn) / 2;

      if (overScene) {
        lc.strokeStyle = '#0b0d2b';
        lc.lineJoin = 'round';
        lc.lineWidth = 12;
        lc.strokeText('XE', x0, cy);
        lc.strokeText('sync', x0 + wXE, cy);
      }
      lc.fillStyle = '#c3e1fa';
      lc.fillText('XE', x0, cy);
      lc.fillStyle = grad;
      lc.fillText('sync', x0 + wXE, cy);

      // Second line, drawn letter by letter so the spacing does not depend
      // on canvas letterSpacing support
      lc.font = '700 28px "XEsync logo", "Courier Prime", "Courier New", Courier, monospace';
      lc.fillStyle = '#7fb4de';
      var word = 'ROWING', gap = 16, wordW = -gap;
      for (var i = 0; i < word.length; i++) wordW += lc.measureText(word[i]).width + gap;
      var lx = cx - wordW / 2;
      lc.lineWidth = 7;
      for (var j = 0; j < word.length; j++) {
        if (overScene) lc.strokeText(word[j], lx, 158);
        lc.fillText(word[j], lx, 158);
        lx += lc.measureText(word[j]).width + gap;
      }
    }

    function draw(now) {
      frame = 0;
      if (now && lastTime && !reducedMotion.matches) t += Math.min(now - lastTime, 50) * 0.0024;
      lastTime = now || 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!logoCanvas) return;

      var width = viewportWidth();
      var drawW = Math.min(logoCanvas.width, width * 0.78);
      var scale = drawW / logoCanvas.width;
      var drawH = logoCanvas.height * scale;
      var cx = canvas.width / 2 - drawW / 2;
      var topPad = width < 900 ? 80 : 100;
      var ty = topPad + (200 - drawH) / 2;
      if (!overScene) drawGraphs(topPad);

      // Wave position (0..1) — same math as the original
      var wp = Math.sin(t * 0.4) * 0.5 + 0.5;

      /* Pass 1 — main wave (the original animation, intact) */
      for (var y = 0; y < logoCanvas.height; y++) {
        var yN  = y / logoCanvas.height;
        var wi  = Math.max(0, 1 - Math.abs(yN - wp) * 3);
        var amp = 6 + 15 * wi;
        var off = amp * Math.sin(y * 0.025 + t);

        ctx.drawImage(
          logoCanvas,
          0, y, logoCanvas.width, 1,
          cx + off, ty + y * scale, drawW, scale + 0.5
        );
      }

      /* Pass 2 — bloom: a brighter copy of the logo, only on the lines
         where the wave is near its peak. By reusing the logo canvas as the
         bloom source, the glow is clipped to the text shape — no more
         solid cyan bar leaking through the empty space between letters. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var by = 0; by < logoCanvas.height; by++) {
        var byN = by / logoCanvas.height;
        var bwi = Math.max(0, 1 - Math.abs(byN - wp) * 3);
        if (bwi < 0.35) continue;
        var bamp = 6 + 15 * bwi;
        var boff = bamp * Math.sin(by * 0.025 + t);
        var bintensity = (bwi - 0.35) / 0.65 * 0.55;
        ctx.globalAlpha = bintensity;
        ctx.drawImage(
          logoCanvas,
          0, by, logoCanvas.width, 1,
          cx + boff, ty + by * scale, drawW, scale + 0.5
        );
      }
      ctx.restore();

      /* Pass 3 — chromatic sheen: ghosted copies of the wave-peak rows
         offset ±1.5px, additive. Approximates an RGB split without
         fighting the cyan/blue palette. */
      var peakLineY = Math.round(wp * logoCanvas.height);
      for (var dy = -2; dy <= 2; dy++) {
        var yy = peakLineY + dy;
        if (yy < 0 || yy >= logoCanvas.height) continue;
        var yN2 = yy / logoCanvas.height;
        var wi2 = Math.max(0, 1 - Math.abs(yN2 - wp) * 3);
        if (wi2 < 0.25) continue;
        var amp2 = 6 + 15 * wi2;
        var off2 = amp2 * Math.sin(yy * 0.025 + t);
        var intensity = wi2 * 0.22;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = intensity;
        ctx.drawImage(logoCanvas, 0, yy, logoCanvas.width, 1,
          cx + off2 + 1.5, ty + yy * scale, drawW, scale + 0.5);
        ctx.drawImage(logoCanvas, 0, yy, logoCanvas.width, 1,
          cx + off2 - 1.5, ty + yy * scale, drawW, scale + 0.5);
        ctx.restore();
      }

      /* Pass 4 — subtle scanlines (CRT hint, 1px every 3px, alpha 0.06) */
      ctx.save();
      ctx.globalAlpha = overScene ? 0.12 : 0.06;
      if (overScene) ctx.globalCompositeOperation = 'source-atop';   // on the letters only
      ctx.fillStyle = '#000';
      for (var sy = 0; sy < drawH; sy += 3) {
        ctx.fillRect(cx, ty + sy, drawW, 1);
      }
      ctx.restore();

      if (!reducedMotion.matches && !document.hidden && logoVisible) frame = requestAnimationFrame(draw);
    }

    function refreshAnimation() {
      cancelAnimationFrame(frame);
      lastTime = 0;
      if (animationStarted) draw();
    }
    reducedMotion.addEventListener('change', refreshAnimation);
    document.addEventListener('visibilitychange', refreshAnimation);
    window.addEventListener('resize', refreshAnimation);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        logoVisible = entries[0].isIntersecting;
        refreshAnimation();
      }).observe(canvas);
    }

    function start() {
      if (animationStarted) return;
      animationStarted = true;
      buildLogo();
      draw();
      // The scene behind waits for this (landing.css).
      document.documentElement.classList.add('logo-up');
    }

    // Its letters come with this file: nothing to wait for.
    if (typeof FontFace === 'function' && document.fonts) {
      var face = new FontFace('XEsync logo', 'url(data:font/woff2;base64,' + LETTERS + ')', { weight: '700' });
      document.fonts.add(face);
      face.load().then(start, start);
      setTimeout(start, 300);
    } else start();
  }
})();
