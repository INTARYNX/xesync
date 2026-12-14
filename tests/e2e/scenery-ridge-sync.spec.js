// =====================================================================
// scenery-ridge-sync.spec.js - the village, the land it stands on, and
// the shader that draws them.
//
// The village used to be drawn by a 2D canvas stacked over the WebGL
// one (drawScenery() in rowing_display.js), which re-derived the
// shader's own crest with a hand-ported twin of the GLSL hash / noise
// / peakProfile. That twin was the reason this file existed: nothing
// enforced that the two sides stayed identical, and a tuning change on
// one side only would silently unstick every building from the hill it
// was supposed to stand on.
//
// The village is now drawn by the fragment shader itself, in the same
// pass as the land. There is no twin any more: one formula, one
// drawing, no second canvas. So the checks here are about the things
// that can still go wrong, and about the rules the village has to keep:
//
//  - the shader compiles (a GLSL error takes the whole scene down, and
//    it is invisible until the page is opened);
//  - the land scrolls by depth - the far range crawls, the shore
//    drifts, the water runs far ahead of both;
//  - the village stands on the LOW bands, in the colour of the band it
//    stands on, in ONE colour per building, at a size that follows the
//    distance;
//  - a building is PLANTED: the ground cuts it off along the crest,
//    so it follows the slope instead of balancing on a peak;
//  - the mills turn, and their sails are thick enough to be seen.
// =====================================================================

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

function readSources() {
  return {
    html: fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8'),
    js: fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.js'), 'utf8'),
    css: fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.css'), 'utf8')
  };
}

// The bands the shader paints, read straight out of the GLSL. The last
// argument is the village this band carries (0 = no village), and the
// one before it is how much of the band's length is lived on at all.
function glslBands(html) {
  const out = [];
  const re = /LAYER\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push({
      base: parseFloat(m[1]), amp: parseFloat(m[2]), freq: parseFloat(m[3]),
      phase: parseFloat(m[4]), depth: parseFloat(m[5]), spd: parseFloat(m[6]),
      vill: parseFloat(m[7]),
      villD: m[8] !== undefined ? parseFloat(m[8]) : 0
    });
  }
  return out;
}

// The fragment shader, out of the page.
function fragmentShader(html) {
  const m = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/);
  expect(m).not.toBeNull();
  return m[1];
}

test('the village is drawn by the shader: the second canvas is gone', () => {
  const { html, js, css } = readSources();

  // Nothing left of the 2D layer: no canvas, no context, no draw call.
  expect(js).not.toContain('sceneryCanvas');
  expect(js).not.toContain('sceneryCtx');
  expect(js).not.toContain('drawScenery');
  expect(html).not.toContain('id="sceneryCanvas"');
  expect(css).not.toContain('#sceneryCanvas');

  // And the village is in the shader, with its shapes.
  const frag = fragmentShader(html);
  expect(frag).toContain('float villageAt(');
  expect(frag).toContain('float villageHouse(');
  expect(frag).toContain('float villageWindmill(');
  expect(frag).toContain('float villageChurch(');
  expect(frag).toContain('float villageTower(');
  // The village is painted inside the band that carries it, so a band
  // painted later (a nearer slope) hides it - the painter's order.
  expect(frag).toContain('villageAt(band, scrolled, u, y, lineY, VILL, VILLD, windAngle, aspect)');
});

test('the real fragment shader compiles', async ({ page }) => {
  await page.goto('about:blank');
  const html = readSources().html;
  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/)[1];
  const frag = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1];

  const errors = await page.evaluate(({ vs, frag }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1; canvas.height = 1;
    const gl = canvas.getContext('webgl');
    if (!gl) return ['no webgl context'];
    const out = [];
    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        out.push((type === gl.VERTEX_SHADER ? 'vertex: ' : 'fragment: ') +
                 gl.getShaderInfoLog(sh));
        return null;
      }
      return sh;
    }
    const v = compile(gl.VERTEX_SHADER, vs);
    const f = compile(gl.FRAGMENT_SHADER, frag);
    if (v && f) {
      const prog = gl.createProgram();
      gl.attachShader(prog, v);
      gl.attachShader(prog, f);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        out.push('link: ' + gl.getProgramInfoLog(prog));
      }
    }
    return out;
  }, { vs, frag });

  expect(errors).toEqual([]);
});

test('the land scrolls by depth: the far range crawls, the shore drifts, and the water runs far ahead of both', () => {
  const { html } = readSources();
  const bands = glslBands(html);

  expect(bands.length).toBe(8);
  // The bands are painted far to near: the higher the band on the
  // screen, the further away.
  for (let i = 1; i < bands.length; i++) {
    expect(bands[i].base).toBeLessThan(bands[i - 1].base);
  }
  // Far to near, each band is a little faster than the one behind it.
  for (let i = 1; i < bands.length; i++) {
    expect(bands[i].spd).toBeGreaterThan(bands[i - 1].spd);
  }
  // The nearest land is still slow compared with the water the boat
  // sits on. The water's wave field slides at one flow unit (it is
  // sampled four times per unit, but the pattern moves at flow), so
  // the nearest band has to stay well under that: a background that
  // slides past as fast as the boat in front of it is not a distance.
  const waterSpeed = 1.0;
  for (const b of bands) {
    expect(b.spd).toBeLessThan(waterSpeed / 4);
  }
  // And the far range is far slower than the shore: the depth has to
  // read, not just the motion.
  expect(bands[bands.length - 1].spd / bands[0].spd).toBeGreaterThanOrEqual(4);

  // The pines stand on the shore band, so they scroll at its pace.
  const shore = bands[bands.length - 1];
  expect(html).toContain('float sc = u - flow * ' + shore.spd.toFixed(3) + ';');
});

test('the mountain is a tenth of its speed against the water, and the water keeps its own pace', () => {
  const { html, js } = readSources();
  const bands = glslBands(html);

  // The water's own pace, in flow units per second. The complaint was
  // never about the water's speed first: it was about the land against
  // it, so the land's SPDs were divided by ten. Then the boat itself
  // was found to be going at a speed no lake has ever had - a quarter
  // of the screen a second - which no eye can read as water. So this
  // is 0.10: the surface crosses a tenth of the screen in a second,
  // the pace of the rower's own boat.
  const flowRate = js.match(/var\s+FLOW_RATE\s*=\s*([\d.]+)\s*;/);
  expect(flowRate).not.toBeNull();
  expect(parseFloat(flowRate[1])).toBeCloseTo(0.10, 5);

  // Every band of the mountain runs at a tenth of the pace the app
  // used to run: the far range at 0.010 (it was 0.10), the near shore
  // at 0.040 (it was 0.40), against the water's 1.0.
  expect(bands[0].spd).toBeCloseTo(0.010, 5);
  expect(bands[bands.length - 1].spd).toBeCloseTo(0.040, 5);
  for (const b of bands) {
    expect(b.spd).toBeLessThanOrEqual(0.040);
  }

  // The land is a quarter of the water's pace now, where it used to be
  // two fifths of it: the ratio is what was complained about.
  expect(1.0 / bands[bands.length - 1].spd).toBeCloseTo(25, 5);

  // And the clouds, which are part of the same backdrop, drift slowly
  // too: they are not the water, so they must not race past it.
  const cloud = html.match(/float\s+cloudScroll\s*=\s*flow\s*\*\s*([\d.]+)\s*;/);
  expect(cloud).not.toBeNull();
  expect(parseFloat(cloud[1])).toBeCloseTo(0.050, 5);
});

test('the village stands on the low bands, in the colour of the band, at a size that follows the distance', () => {
  const { html } = readSources();
  const bands = glslBands(html);
  const frag = fragmentShader(html);

  // The bands that carry a village: the low ones, the slopes that come
  // down near the water - and never the shore itself, whose colour is
  // the pines' own.
  const withVillage = bands.filter((b) => b.vill > 0);
  expect(withVillage.length).toBeGreaterThan(0);
  for (const b of withVillage) {
    expect(b.base).toBeLessThanOrEqual(0.09);
  }
  // The shore band (the last one, the lowest) carries no village.
  expect(bands[bands.length - 1].vill).toBe(0);

  // The size follows the distance: the nearer the band, the bigger the
  // buildings on it. Far to near (the slowest band is the farthest).
  const villageBands = bands.filter((b) => b.vill > 0);
  const byNearness = villageBands.slice().sort((a, b) => a.spd - b.spd);
  for (let i = 1; i < byNearness.length; i++) {
    expect(byNearness[i].vill).toBeGreaterThan(byNearness[i - 1].vill);
  }
  // The whole spread is visible: the nearest slope's village is a third
  // bigger than the farthest one's.
  expect(byNearness[byNearness.length - 1].vill / byNearness[0].vill).toBeGreaterThan(1.15);

  // The colour of the hill it stands on: the same mix of the two ridge
  // colours, at the same depth, that the shader paints that band with -
  // and ONE colour for the whole building, walls and roof alike.
  expect(frag).toContain('mix(u_ridgeFar, u_ridgeNear, DEPTH)');
  expect(frag).toContain('vec3 villageCol = topC');
  // The shapes carry no colour of their own: they return a coverage,
  // and the band paints them in the band's colour.
  for (const shape of ['villageHouse', 'villageWindmill', 'villageChurch',
                       'villageTower', 'villageBarn', 'villageHaystack',
                       'villageShed']) {
    const re = new RegExp('float ' + shape + '\\(([^)]*)\\)');
    const m = frag.match(re);
    expect(m).not.toBeNull();
    expect(m[1]).not.toContain('vec3');
  }
});

test('the shore is not all villages: a slope is lived on, and then it is not', () => {
  const { html } = readSources();
  const bands = glslBands(html);
  const frag = fragmentShader(html);

  // Every slope that carries a village says how much of its length is
  // inhabited - and no slope is inhabited all the way through.
  const villageBands = bands.filter((b) => b.vill > 0);
  expect(villageBands.length).toBeGreaterThan(0);
  for (const b of villageBands) {
    expect(b.villD).toBeGreaterThan(0);
    expect(b.villD).toBeLessThan(1);
  }
  // The slopes do not all live the same life: two of them must differ,
  // or the land is one slope drawn four times.
  const densities = villageBands.map((b) => b.villD);
  expect(new Set(densities).size).toBeGreaterThan(1);
  // And the far ranges carry no village at all: a village belongs to a
  // slope that comes down to the water.
  for (const b of bands.filter((x) => x.base > 0.09)) {
    expect(b.vill).toBe(0);
  }

  // The presence is decided by the district - a stretch of the slope,
  // not a single slot - so the rower passes empty country as well as
  // inhabited country.
  expect(frag).toContain('#define VILLAGE_DISTRICT');
  expect(frag).toContain('float district = floor(slot / VILLAGE_DISTRICT);');
  expect(frag).toContain('if (hash(vec2(districtId, 1201.0)) > density) return 0.0;');

  // And the hamlet is not always the same hamlet: the number of
  // buildings varies, and the landmark is rare.
  expect(frag).toMatch(/float n = 1\.0 \+ step\([^)]*\) \+ step\([^)]*\) \+ step\([^)]*\)/);
  expect(frag).toContain('float landmark = -1.0;');
});

test('the village has more than one shape', () => {
  const { html } = readSources();
  const frag = fragmentShader(html);

  // A house, a mill, a church, a tower - and a barn, a haystack and a
  // shed, because a village of one shape is a row of the same thing.
  const shapes = ['villageHouse', 'villageWindmill', 'villageChurch',
                  'villageTower', 'villageBarn', 'villageHaystack',
                  'villageShed'];
  for (const shape of shapes) {
    expect(frag).toContain('float ' + shape + '(');
  }
  // And the house is not always the same house: it comes in three
  // sizes, and the roof's pitch is what varies.
  expect(frag).toContain('float villageHouse(vec2 p, float variant)');
  expect(frag).toContain('villageHouse(p, hash(');
  // The mill is still the landmark of a slope, and the church is still
  // rarer than a house.
  expect(frag).toContain('kind < 1.5 ? 0.030');
});

test('a building is planted on the band it stands on, and never in the water', () => {
  const { html } = readSources();
  const frag = fragmentShader(html);

  // Its base is that band's own crest, read at the building's own x.
  expect(frag).toContain('float base = bandCrest(b, bx);');
  // The ground cuts it off along the crest of the band at THIS pixel:
  // the slope, not the building, decides where its bottom is.
  expect(frag).toContain('if (py < crestY) continue;');
  // The shapes have no lower bound, so the wall goes on down below the
  // building's own base - which is what lets the ground cut it.
  expect(frag).not.toContain('if (p.y < 0.0) return 0.0;');
  // And the ground is the crest of the band the building stands on, not
  // an approximation of it.
  expect(frag).toContain('float lineY = bandCrest(band, scrolled);');

  // The village never goes below the horizon: the bands it stands on
  // are all above the waterline, and the ground cuts it.
  expect(frag).toContain('if (py < low) return 0.0;');
});

test('the mills turn on the real clock, with sails the screen can resolve', () => {
  const { html } = readSources();
  const frag = fragmentShader(html);

  // The sails turn on the clock the whole scene runs on, and they turn
  // a whole number of times every time it wraps (u_time wraps every
  // 300 s), so they never jump.
  const m = frag.match(/float windAngle\s*=\s*\(u_time\s*\/\s*([\d.]+)\)\s*\*\s*TAU\s*\*\s*([\d.]+)\s*;/);
  expect(m).not.toBeNull();
  const wrap = parseFloat(m[1]);
  const turns = parseFloat(m[2]);
  expect(wrap).toBe(300.0);
  expect(Number.isInteger(turns)).toBe(true);
  expect(turns).toBeGreaterThan(0);

  // The sails are drawn in the frame that turns with them.
  expect(frag).toContain('vec2 r = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);');

  // A sail thin enough to fall under a pixel is a mill with no sails.
  // The thinnest sail is on the farthest slope: the smallest scale, the
  // smallest size jitter, at 520 px wide.
  const bands = glslBands(html);
  const scales = bands.filter((b) => b.vill > 0).map((b) => b.vill);
  const arm = parseFloat(frag.match(/float arm\s*=\s*([\d.]+)\s*;/)[1]);
  const millWidth = parseFloat(frag.match(/kind < 1\.5 \? ([\d.]+)/)[1]);
  const sizeJit = parseFloat(frag.match(/bw \*= scale \* \(([\d.]+)/)[1]);
  const px = 2 * arm * millWidth * Math.min.apply(null, scales) * sizeJit * 520;
  // The farthest slope's mill: at least a pixel of sail.
  expect(px).toBeGreaterThan(0.9);
});

test('the trees on the shore are conifers, not a wall of pyramids', async ({ page }) => {
  // The complaint: the trees on the near shore were as wide as the
  // stretch of shore they stood on - a fifth of the screen - and only a
  // few pixels high. A row of pyramids, not a forest.
  //
  // Measured on the picture: just above the shore's own line, where
  // nothing but the tops of the trees can be, the trees must not close
  // the sky over. There are trees, and the sky shows between them.
  test.setTimeout(120000);
  const { html } = readSources();
  const frag = fragmentShader(html);
  const horizon = parseFloat(frag.match(/float horizon\s*=\s*([\d.]+)\s*;/)[1]);

  // The trees are a share of their own height, not of their slot, and
  // the slot is counted in the width of the screen: the change of
  // units is the whole correction.
  expect(frag).toContain('float halfW = (0.5 * wide * h / aspect) * 24.0;');
  expect(frag).toContain('treeH = h * pow(max(0.0, 1.0 - k), hollow);');
  // Their sides are hollow: they end in a point, like a spruce.
  expect(frag).toContain('wide = 0.58; hollow = 1.45;');
  // And they are not a rank: each tree takes its own place.
  expect(frag).toContain('float centre = 0.5 + (hash(vec2(slot, 137.0)) - 0.5) * 0.85;');

  const W = 520, H = 330;
  // The strip just above the shore's own line: the trees' tops, and
  // nothing else. The shore's line moves up and down with the swell,
  // so the strip starts above the highest it can reach and ends above
  // the lowest - below that, the shore's own dark band would answer
  // for the trees.
  const shore = horizon + 0.01;
  const row0 = Math.floor((1 - (shore + 0.007 * 1.25 + 0.040)) * H);
  const row1 = Math.floor((1 - (shore - 0.007 * 1.25)) * H) - 1;

  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/)[1];
  await page.goto('about:blank');
  const cover = await page.evaluate(({ vs, frag, W, H, row0, row1, flows }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) return { error: 'no webgl context' };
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
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag));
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
    const pixels = new Uint8Array(W * H * 4);
    // The colour of the trees: the biome's own.
    const treeCol = [0.19, 0.16, 0.28].map((c) => Math.round(255 * c));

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
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

      let trees = 0, total = 0;
      for (let y = 0; y < H; y++) {
        const fromTop = H - 1 - y;
        if (fromTop < row0 || fromTop > row1) continue;
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          total++;
          if (Math.abs(pixels[i] - treeCol[0]) <= 3 &&
              Math.abs(pixels[i + 1] - treeCol[1]) <= 3 &&
              Math.abs(pixels[i + 2] - treeCol[2]) <= 3) trees++;
        }
      }
      return { trees, total };
    }

    const out = [];
    for (const flow of flows) out.push(draw(flow));
    return { out };
  }, { vs, frag, W, H, row0, row1, flows: [0, 60, 120, 180] });

  expect(cover.error).toBeUndefined();
  for (const f of cover.out) {
    const share = f.trees / f.total;
    // There are trees...
    expect(f.trees).toBeGreaterThan(20);
    // ...and the sky shows between them: they are not a wall.
    expect(share).toBeLessThan(0.6);
  }
});

test('the rower passes villages, and passes empty country too', async ({ page }) => {
  // The complaint: you are always passing a village, and it is always
  // the same village. The land has to have inhabited stretches and
  // empty ones.
  //
  // This is measured on the picture, not on the source: the real GLSL
  // is drawn at two dozen points of the scroll, and the buildings are
  // counted where they stand - in the band's own colour, above the
  // crest of the slope they are planted on.
  test.setTimeout(180000);
  const { html } = readSources();
  const bands = glslBands(html);
  const horizon = parseFloat(
    fragmentShader(html).match(/float horizon\s*=\s*([\d.]+)\s*;/)[1]);
  // The nearest slope that carries a village: the biggest buildings,
  // and the easiest to tell from the slope behind them.
  const band = bands.filter((b) => b.vill > 0).sort((a, b) => a.base - b.base)[0];
  const W = 520, H = 330;
  // The colour of that band, which is the colour of its buildings:
  // the band is painted with it, the village with it too.
  const ridgeFar = [0.78, 0.55, 0.65];
  const ridgeNear = [0.22, 0.18, 0.30];
  const villageCol = ridgeFar.map((f, i) =>
    Math.round(255 * (f * (1 - band.depth) + ridgeNear[i] * band.depth)));
  // The rows, from the top of the frame, where the buildings stand:
  // above the highest crest their own slope can reach (the crest itself
  // is painted in the same colour as the village, and it is always
  // there - it is the slope, not the houses).
  const crestTop = horizon + band.base + band.amp * 1.25;
  const row0 = Math.floor((1 - (crestTop + 0.05)) * H);
  const row1 = Math.floor((1 - crestTop) * H) - 1;

  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/)[1];
  const frag = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1];
  await page.goto('about:blank');
  const counts = await page.evaluate(({ vs, frag, W, H, row0, row1, villageCol, flows }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) return { error: 'no webgl context' };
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
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag));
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
    const pixels = new Uint8Array(W * H * 4);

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
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

      // The buildings, counted in the rows they stand in. readPixels
      // gives the bottom row first, so the rows are counted from the
      // bottom of the frame.
      let n = 0;
      for (let y = 0; y < H; y++) {
        const fromTop = H - 1 - y;
        if (fromTop < row0 || fromTop > row1) continue;
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (Math.abs(pixels[i] - villageCol[0]) <= 4 &&
              Math.abs(pixels[i + 1] - villageCol[1]) <= 4 &&
              Math.abs(pixels[i + 2] - villageCol[2]) <= 4) n++;
        }
      }
      return n;
    }

    const out = [];
    for (const flow of flows) out.push(draw(flow));
    return { counts: out };
  }, { vs, frag, W, H, row0, row1, villageCol,
       flows: Array.from({ length: 24 }, (_, i) => i * 137) });

  expect(counts.error).toBeUndefined();
  const c = counts.counts;
  // Some frames have a village on that slope, and some have none: the
  // shore is lived on, and then it is not.
  const withVillage = c.filter((n) => n > 0);
  const without = c.filter((n) => n === 0);
  expect(withVillage.length).toBeGreaterThan(1);
  expect(without.length).toBeGreaterThan(5);
  // And a village is a few buildings, not a smear over the slope.
  for (const n of withVillage) expect(n).toBeLessThan(W * 6);
});
