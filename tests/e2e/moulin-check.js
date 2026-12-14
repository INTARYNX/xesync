'use strict';
// =====================================================================
// moulin-check.js - le shader compile, et voila le moulin.
//
// Une seule page, quelques images, pas de boucle d'animation : le
// moteur logiciel met quatre secondes a dessiner une image, et une
// boucle ici saturerait la machine.
//
//   node tests/e2e/moulin-check.js
//
// 1. Le vrai fragment shader de rowing_display.html est compile : si le
//    GLSL est casse, le jeu entier devient noir sur le telephone.
// 2. Les moulins de la simulation (dev/village_sim.js) disent a quel
//    ecoulement ils sont au milieu de l ecran : on dessine ces images-la.
//
// Ecrit dans captures/ : moulin-<n>.png
// =====================================================================

const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'captures');
const W = 904, H = 406;

function readShaders() {
  const html = fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8');
  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/);
  const fsrc = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/);
  if (!vs || !fsrc) throw new Error('blocs vs/fs introuvables');
  return { vs: vs[1], fs: fsrc[1] };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const sim = require(path.join(ROOT, 'dev', 'village_sim.js'));
  const session = sim.session({
    minutes: 10, flowRate: 0.10, density: null, district: 3.0, freq: 3.2,
    millShare: 0.70, villd: null, nearOnly: false, farMills: false,
    churchShare: 0.20, towerShare: 0.06
  });
  // Les moulins des bandes proches : ceux qu on peut voir.
  const near = session.mills.filter((m) => m.spd >= 0.03);
  console.log('moulins des bandes proches : ' + near.length +
              ' (sur ' + session.mills.length + ')');
  const flows = near.map((m) => ({
    flow: (0.5 - m.bx) / m.spd,
    band: m.band,
    t: m.t
  }));

  const shaders = readShaders();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); });
  await page.goto('about:blank');

  const out = await page.evaluate(({ vs, fs, W, H, flows }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) return { error: 'pas de contexte webgl' };
    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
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
      return { error: 'link: ' + gl.getProgramInfoLog(prog) };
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

    const px = new Uint8Array(W * H * 4);
    const frames = [];
    for (const f of flows) {
      gl.viewport(0, 0, W, H);
      gl.uniform1f(u('u_time'), 40.0);
      gl.uniform1f(u('u_day'), 3.0);
      gl.uniform1f(u('u_speed'), 0.62);
      gl.uniform1f(u('u_flow'), f.flow);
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
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      frames.push({ flow: f.flow, band: f.band, t: f.t, png: toPng(px) });
    }

    // Le PNG, sans dependance : le canevas fait la conversion.
    function toPng(data) {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(W, H);
      // readPixels donne les lignes en bas en haut.
      for (let y = 0; y < H; y++) {
        const src = (H - 1 - y) * W * 4;
        img.data.set(data.subarray(src, src + W * 4), y * W * 4);
      }
      ctx.putImageData(img, 0, 0);
      return c.toDataURL('image/png');
    }
    return { frames: frames };
  }, { vs: shaders.vs, fs: shaders.fs, W, H, flows });

  if (out.error) {
    console.error('LE SHADER NE COMPILE PAS : ' + out.error);
    await browser.close();
    process.exit(1);
  }
  console.log('le shader compile et se lie.');
  let n = 0;
  for (const f of out.frames) {
    const file = path.join(OUT, 'moulin-' + String(n).padStart(2, '0') + '.png');
    fs.writeFileSync(file, Buffer.from(f.png.split(',')[1], 'base64'));
    console.log('ecrit ' + path.relative(ROOT, file) + '  (ecoulement ' +
                f.flow.toFixed(1) + ', bande ' + f.band + ')');
    n++;
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
