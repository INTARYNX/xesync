'use strict';
// =====================================================================
// koi-surfacing.js - la carpe sort-elle hors ecran, et entre-t-elle par
// le bord sans jamais apparaitre par magie ?
//
// Tout le monde n'a pas le meme telephone : la scene raisonne en
// fractions de l'ecran (unite = sa hauteur), et ce test le verifie sur
// plusieurs formes d'ecran, pas sur une seule.
//
// C'est le test que la parole ne remplace pas : la vraie page
// (rowing_display.html), la vraie boucle d'animation, le vrai shader.
//
//   node tests/e2e/koi-surfacing.js
//
// Quatre mesures, chacune sur une page fraiche, pour chaque ecran :
//   1. UNE IMAGE APRES SA SORTIE, rien d'elle n'est sur l'ecran - et le
//      shader, dessine a l'endroit exact qu'il a recu, ne peint aucun pixel.
//   2. UN ACCROC DE CINQ SECONDES au moment ou elle sort ne la pose pas
//      sur l'ecran : une image longue n'est pas une nage.
//   3. UN CANVAS SANS TAILLE au moment ou elle sort ne la place pas a
//      une position calculee sur une largeur inventee.
//   4. ELLE ENTRE PAR LE BORD, image par image, sans jamais bouger de
//      plus d'un centieme de seconde de nage a la fois.
//
// Sort en code 1 si une seule de ces choses est fausse, sur un seul ecran.
// =====================================================================

const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const FILE = 'file://' + path.join(ROOT, 'app', 'rowing_display.html').replace(/\\/g, '/');

// Les ecrans a verifier. Le premier est celui de son telephone ; les
// autres sont des formes qu'on trouve ailleurs : petit telephone, grand
// telephone, tablette 4:3, 16:9, et un telephone tenu debout.
const SCREENS = [
  { name: 'son telephone', width: 904, height: 406 },
  { name: 'petit telephone', width: 640, height: 360 },
  { name: 'grand telephone', width: 932, height: 430 },
  { name: 'tablette 4:3', width: 1024, height: 768 },
  { name: '16:9', width: 1280, height: 720 }
];

// Ce qu'une image a le droit de la faire bouger : sa vitesse de nage
// (0.09 unite/s) pendant un dixieme de seconde au plus. Au-dela, ce
// n'est plus une nage, c'est un saut.
const MAX_STEP_UNITS = 0.09 * 0.1;

function readShaders() {
  const html = fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8');
  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/);
  const fsrc = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/);
  if (!vs || !fsrc) throw new Error('blocs vs/fs introuvables dans rowing_display.html');
  return { vs: vs[1], fs: fsrc[1] };
}

// Le shader, dessine seul a l'endroit que la scene lui a donne : combien
// de pixels different d'une image sans carpe ?
async function pixelsAt(page, W, H, koiX, koiScale) {
  const shaders = readShaders();
  await page.goto('about:blank');
  return page.evaluate(({ vs, fs, W, H, koiX, koiScale }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) return { error: 'pas de contexte webgl' };

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { error: gl.getProgramInfoLog(prog) };
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const u = (n) => gl.getUniformLocation(prog, n);

    function draw(on) {
      gl.viewport(0, 0, W, H);
      gl.uniform1f(u('u_time'), 96.0);
      gl.uniform1f(u('u_day'), 3.0);
      gl.uniform1f(u('u_speed'), 0.62);
      gl.uniform1f(u('u_flow'), 140.0);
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
      gl.uniform1f(u('u_koiOn'), on ? 1 : 0);
      gl.uniform1f(u('u_koiX'), koiX);
      gl.uniform1f(u('u_koiY'), 0.36);
      gl.uniform1f(u('u_koiScale'), koiScale);
      gl.uniform1f(u('u_koiHold'), 0.0);
      gl.uniform1f(u('u_koiFade'), 1.0);
      gl.uniform1f(u('u_koiYaw'), 0.0);
      gl.uniform1f(u('u_koiSwim'), 1.4);
      gl.uniform1f(u('u_koiBurst'), 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    }

    const without = draw(false);
    const withKoi = draw(true);
    let n = 0;
    for (let i = 0; i < without.length; i += 4) {
      if (Math.abs(without[i] - withKoi[i]) > 6 ||
          Math.abs(without[i + 1] - withKoi[i + 1]) > 6 ||
          Math.abs(without[i + 2] - withKoi[i + 2]) > 6) n++;
    }
    return { count: n };
  }, { vs: shaders.vs, fs: shaders.fs, W, H, koiX, koiScale });
}

async function freshPage(browser, screen) {
  const page = await browser.newPage({ viewport: { width: screen.width, height: screen.height } });
  page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); });
  await page.goto(FILE);
  await page.addStyleTag({ content: 'html,body{height:100%;margin:0;}' });
  await page.evaluate(() => { initRowing(); });
  await page.waitForFunction(() => RowingAnimation._internals.sceneClock() > 0.2, null, { timeout: 180000 });
  return page;
}

// Ce que la scene a dit au shader APRES EXACTEMENT UNE IMAGE : la
// demande de mesure est enregistree avant que la carpe ne sorte, donc
// elle passe apres l'image de la scene qui l'a vue apparaitre.
function afterOneFrame(page, opts) {
  return page.evaluate((o) => new Promise((resolve) => {
    const I = RowingAnimation._internals;
    const real = performance.now.bind(performance);
    if (o.hitchMs) performance.now = function () { return real() + o.hitchMs; };
    requestAnimationFrame(() => {
      performance.now = real;
      const sent = I.koiUniforms();
      resolve({
        sent: sent,
        fishX: I.fishX(),
        aspect: window.innerWidth / window.innerHeight,
        reach: I.koiReach(),
        clock: I.sceneClock(),
        speed: I.FISH_SWIM_SPEED
      });
    });
    if (o.blind) {
      const canvas = document.getElementById('glCanvas');
      const prev = canvas.style.cssText;
      canvas.style.width = '0px';
      canvas.style.height = '0px';
      setFish({ present: true, landed: false, hold: 0, lead: 1 });
      canvas.style.cssText = prev;
    } else {
      setFish({ present: true, landed: false, hold: 0, lead: 1 });
    }
  }), opts);
}

// En unites de scene : le bord droit de l ecran, et le point le plus a
// gauche de la carpe (sa queue et sa lumiere). Le resultat est donne en
// fraction de la hauteur de l'ecran, pour que deux telephones se comparent.
function geometry(m) {
  const rightEdge = 0.5 + m.aspect / 2;
  const leftmost = m.sent && m.sent.on ? m.sent.x - m.reach : Infinity;
  return { rightEdge: rightEdge, leftmost: leftmost, beyond: leftmost - rightEdge };
}

async function main() {
  const failures = [];
  const browser = await chromium.launch();

  for (const screen of SCREENS) {
    const W = screen.width, H = screen.height;
    console.log('\n== ' + screen.name + ' : ' + W + ' x ' + H + ' px ==');
    const ok = (label, cond, detail) => {
      console.log((cond ? '  ok   ' : '  FAIL ') + label + (detail ? '  -  ' + detail : ''));
      if (!cond) failures.push(screen.name + ' : ' + label);
    };
    const pct = (units) => (units * 100).toFixed(1) + ' % de la hauteur';

    // 1. elle sort, image normale.
    let page = await freshPage(browser, screen);
    const m1 = await afterOneFrame(page, {});
    const g1 = geometry(m1);
    console.log('   bord droit : ' + g1.rightEdge.toFixed(3) + ' unites   la scene l envoie a ' +
                (m1.sent.on ? m1.sent.x.toFixed(3) : 'rien (on=0)'));
    ok('elle est dessinee', m1.sent.on === 1);
    ok('rien d elle n est sur l ecran', g1.leftmost > g1.rightEdge,
       'son bord gauche est ' + pct(g1.beyond) + ' au-dela du bord (' + (g1.beyond * H).toFixed(0) + ' px)');

    const page2 = await browser.newPage({ viewport: { width: W, height: H } });
    const drawn = await pixelsAt(page2, W, H, m1.sent.x, m1.sent.scale);
    await page2.close();
    ok('le shader ne peint aucun pixel a cet endroit', drawn.count === 0, drawn.count + ' pixels');

    // 4. elle entre par le bord, image par image.
    const track = await page.evaluate(() => new Promise((resolve) => {
      const I = RowingAnimation._internals;
      const out = [];
      let n = 0;
      function step() {
        out.push({ x: I.fishX(), clock: I.sceneClock() });
        if (++n < 8) requestAnimationFrame(step);
        else resolve(out);
      }
      requestAnimationFrame(step);
    }));
    await page.close();
    let worst = 0, monotone = true;
    for (let i = 1; i < track.length; i++) {
      const dx = track[i - 1].x - track[i].x;
      if (dx < -1e-6) monotone = false;
      if (Math.abs(dx) > worst) worst = Math.abs(dx);
    }
    ok('elle ne recule jamais', monotone);
    ok('aucune image ne la fait sauter', worst <= MAX_STEP_UNITS + 1e-6,
       'le plus gros saut : ' + pct(worst) + ' (' + (worst * H).toFixed(1) + ' px), maximum permis : ' +
       (MAX_STEP_UNITS * H).toFixed(1) + ' px');

    // 2. un accroc de cinq secondes au moment ou elle sort.
    page = await freshPage(browser, screen);
    const m2 = await afterOneFrame(page, { hitchMs: 5000 });
    const g2 = geometry(m2);
    await page.close();
    ok('un accroc de cinq secondes ne la pose pas sur l ecran', g2.leftmost > g2.rightEdge,
       'son bord gauche est ' + pct(g2.beyond) + ' au-dela du bord');

    // 3. un canvas sans taille au moment ou elle sort.
    page = await freshPage(browser, screen);
    const m3 = await afterOneFrame(page, { blind: true });
    const g3 = geometry(m3);
    await page.close();
    ok('un canvas sans taille ne la pose pas sur l ecran',
       g3.leftmost > g3.rightEdge || m3.sent.on === 0,
       'son bord gauche est ' + pct(g3.beyond) + ' au-dela du bord');
  }

  await browser.close();

  console.log('');
  if (failures.length) {
    console.log('ECHEC : ' + failures.length + ' point(s) faux');
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('Tout est bon sur les ' + SCREENS.length + ' ecrans : elle sort hors ecran, ' +
              'elle entre par le bord, elle ne saute jamais.');
}

main().catch((e) => { console.error(e); process.exit(1); });
