'use strict';
// =====================================================================
// dev/village-strip.js - the land, at several points of the scroll.
//
// The village has to change: sometimes a slope is lived on, sometimes
// it is empty country, and the buildings themselves have to be more
// than one shape. This draws the same scene at a dozen points of the
// scroll and stacks the land, so all of it can be looked at at once.
//
//   node dev/village-strip.js
// =====================================================================

const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'village-strip.png');
const W = 520, H = 330;
// The land: from the top of the hills down to the water.
const CROP = { x: 0, y: 55, w: 520, h: 85 };
const ZOOM = 1;
// Where to look closely: a window on one slope, magnified.
const ZOOM_CROP = { x: 60, y: 72, w: 180, h: 64 };
const ZOOM_AT = 3;

(async () => {
  const html = fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8');
  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/)[1];
  const fs_ = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1];

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto('about:blank');
  const sheetUrl = await page.evaluate(({ vs, fs, W, H, CROP, ZOOM, ZOOM_CROP, ZOOM_AT }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) throw new Error('no webgl context');
    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh));
      }
      return sh;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('link: ' + gl.getProgramInfoLog(prog));
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const u = (n) => gl.getUniformLocation(prog, n);

    function draw(flow) {
      gl.viewport(0, 0, W, H);
      gl.uniform1f(u('u_time'), 96.0);
      gl.uniform1f(u('u_day'), 3.0);
      gl.uniform1f(u('u_speed'), 0.62);
      gl.uniform1f(u('u_flow'), flow);
      gl.uniform1f(u('u_phase'), 0.18);
      gl.uniform1f(u('u_spm'), 25.0);
      gl.uniform1f(u('u_scale'), 0.6);
      gl.uniform1f(u('u_aspect'), W / H);
      gl.uniform1f(u('u_chain'), 0.0);
      gl.uniform1f(u('u_sharp'), 0.0);
      gl.uniform1f(u('u_ghostX'), 0.0);
      gl.uniform1f(u('u_ghostPhase'), 0.08);
      gl.uniform1f(u('u_ghostOn'), 0.0);
      gl.uniform3f(u('u_hullA'), 0.75, 0.92, 0.70);
      gl.uniform3f(u('u_hullB'), 0.30, 0.50, 0.30);
      gl.uniform3f(u('u_shirt'), 0.85, 0.20, 0.15);
      gl.uniform3f(u('u_shorts'), 0.15, 0.15, 0.18);
      gl.uniform3f(u('u_cap'), 0.10, 0.25, 0.55);
      gl.uniform3f(u('u_tint'), 1, 1, 1);
      gl.uniform1f(u('u_livery'), 0);
      gl.uniform3f(u('u_ridgeFar'), 0.78, 0.55, 0.65);
      gl.uniform3f(u('u_ridgeNear'), 0.22, 0.18, 0.30);
      gl.uniform3f(u('u_tree'), 0.19, 0.16, 0.28);
      gl.uniform1f(u('u_treeDensity'), 0.30);
      gl.uniform1f(u('u_koiOn'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      // readPixels gives the bottom row first: flip it into a canvas.
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const cx = c.getContext('2d');
      const img = cx.createImageData(W, H);
      for (let y = 0; y < H; y++) {
        const src = (H - 1 - y) * W * 4;
        img.data.set(px.subarray(src, src + W * 4), y * W * 4);
      }
      cx.putImageData(img, 0, 0);
      return c;
    }

    // Twelve points of the scroll, stacked.
    const flows = [];
    for (let i = 0; i < 12; i++) flows.push(i * 26);
    const cw = CROP.w * ZOOM, ch = CROP.h * ZOOM;
    const sheet = document.createElement('canvas');
    sheet.width = cw;
    sheet.height = ch * flows.length;
    const sx = sheet.getContext('2d');
    sx.fillStyle = '#12101a';
    sx.fillRect(0, 0, sheet.width, sheet.height);
    for (let i = 0; i < flows.length; i++) {
      const img = draw(flows[i]);
      sx.drawImage(img, CROP.x, CROP.y, CROP.w, CROP.h,
                  0, i * ch, cw, ch);
    }

    // And the same land, magnified, so the buildings can be looked at.
    const zw = ZOOM_CROP.w * ZOOM_AT, zh = ZOOM_CROP.h * ZOOM_AT;
    const zoom = document.createElement('canvas');
    zoom.width = zw;
    zoom.height = zh * 6;
    const zx = zoom.getContext('2d');
    zx.fillStyle = '#12101a';
    zx.fillRect(0, 0, zoom.width, zoom.height);
    for (let i = 0; i < 6; i++) {
      const img = draw(i * 52 + 13);
      zx.drawImage(img, ZOOM_CROP.x, ZOOM_CROP.y, ZOOM_CROP.w, ZOOM_CROP.h,
                   0, i * zh, zw, zh);
    }
    return { strip: sheet.toDataURL('image/png'), zoom: zoom.toDataURL('image/png') };
  }, { vs, fs: fs_, W, H, CROP, ZOOM, ZOOM_CROP, ZOOM_AT });

  fs.writeFileSync(OUT, Buffer.from(sheetUrl.strip.split(',')[1], 'base64'));
  fs.writeFileSync(path.join(__dirname, 'village-zoom.png'),
    Buffer.from(sheetUrl.zoom.split(',')[1], 'base64'));
  console.log('écrit', path.relative(ROOT, OUT));
  await browser.close();
})();