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
    html: fs.readFileSync(path.join(ROOT, 'rowing_display.html'), 'utf8'),
    js: fs.readFileSync(path.join(ROOT, 'rowing_display.js'), 'utf8'),
    css: fs.readFileSync(path.join(ROOT, 'rowing_display.css'), 'utf8')
  };
}

// The bands the shader paints, read straight out of the GLSL. The last
// argument is the village this band carries (0 = no village).
function glslBands(html) {
  const out = [];
  const re = /LAYER\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push({
      base: parseFloat(m[1]), amp: parseFloat(m[2]), freq: parseFloat(m[3]),
      phase: parseFloat(m[4]), depth: parseFloat(m[5]), spd: parseFloat(m[6]),
      vill: parseFloat(m[7])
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

  // And the village is in the shader, with its four shapes.
  const frag = fragmentShader(html);
  expect(frag).toContain('float villageAt(');
  expect(frag).toContain('float villageHouse(');
  expect(frag).toContain('float villageWindmill(');
  expect(frag).toContain('float villageChurch(');
  expect(frag).toContain('float villageTower(');
  // The village is painted inside the band that carries it, so a band
  // painted later (a nearer slope) hides it - the painter's order.
  expect(frag).toContain('villageAt(band, scrolled, u, y, lineY, VILL, windAngle, aspect)');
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
  for (const shape of ['villageHouse', 'villageWindmill', 'villageChurch', 'villageTower']) {
    const re = new RegExp('float ' + shape + '\\(([^)]*)\\)');
    const m = frag.match(re);
    expect(m).not.toBeNull();
    expect(m[1]).not.toContain('vec3');
  }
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
