// =====================================================================
// decors.test.js - the sceneries: the catalogue, the shader each one makes,
// and the seasons that turn every 30 minutes.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const Decors = require('../app/decors.js');
const Costume = require('../app/costume.js');
const { generer, SORTIE } = require('../decors/outils/vers-app.js');

const fsSource = fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8')
  .match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1];

test('the app carries the sceneries as they are in decors/', () => {
  assert.equal(fs.readFileSync(SORTIE, 'utf8').replace(/\r\n/g, '\n'), generer(),
    'run: node decors/outils/vers-app.js');
});

test('every scenery has its picture', () => {
  for (const d of Decors.LIST) {
    for (const s of Costume.SEASONS) {
      assert.ok(fs.existsSync(path.join(ROOT, 'app', Decors.thumbnail(d.key, s))), d.key + ' ' + s);
    }
  }
});

test('every scenery makes a whole shader, with the boat, and once each function', () => {
  global.DecorsGlsl = require('../app/decors_glsl.js');
  try {
    for (const d of Decors.LIST) {
      const s = Decors.assemble(fsSource, d.key);
      for (const f of ['vec3 decorSky(', 'vec3 decorWater(', 'vec3 decorOver(', 'void main(']) {
        assert.equal(s.split(f).length, 2, d.key + ': ' + f);
      }
      assert.ok(s.includes('ROWER ANIMATION'), d.key);
    }
    assert.equal(Decors.assemble(fsSource, 'nowhere'), null);
  } finally { delete global.DecorsGlsl; }
});

test('a shader whose lines have moved is refused, not cut anywhere', () => {
  assert.throws(() => Decors.cut('void main(){}'), /not found/);
});

test('an unknown scenery reads as the default', () => {
  assert.equal(Decors.parse('fjord'), 'fjord');
  for (const bad of [null, undefined, '', 'x', 3]) assert.equal(Decors.parse(bad), Decors.DEFAULT);
});

test('the first 30 minutes are the real season, then the next one, all around', () => {
  const at = (start, min) => Decors.seasonAt(start, min * 60);
  assert.deepEqual(at(3, 0), { from: 3, to: 3, k: 1, index: 3 });
  assert.equal(at(3, 29.99).index, 3);
  assert.equal(at(3, 31).index, 0);      // winter, then spring
  assert.equal(at(3, 61).index, 1);
  assert.equal(at(3, 91).index, 2);
  assert.equal(at(3, 121).index, 3);
  assert.equal(at(0, NaN).index, 0);
});

test('a season becomes the next one without a jump', () => {
  let before = Decors.seasonWeights(Decors.seasonAt(3, 1790));
  for (let t = 1790; t <= 1830; t += 0.1) {
    const w = Decors.seasonWeights(Decors.seasonAt(3, t));
    assert.ok(Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-9);
    w.forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 0.01, 't=' + t));
    before = w;
  }
  assert.deepEqual(before, [1, 0, 0, 0]);
});

function loadScene() {
  let now = 0;
  const sandbox = { window: { parent: { postMessage() {} } }, document: {}, performance: { now: () => now },
                    requestAnimationFrame() {}, cancelAnimationFrame() {}, console, Decors, Costume };
  vm.createContext(sandbox);
  const file = path.join(ROOT, 'app', 'rowing_display.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  return sandbox.RowingAnimation;
}

test('FOUR SEASONS: the boat and the land turn together, with the sweep of light', () => {
  const RA = loadScene(), I = RA._internals;
  RA.setCostume(Costume.outfit(new Date(2026, 11, 26), null));
  RA.setDecor('seasons');
  RA.setConsoleSpeedAndSpm(4, 24, 100, 60);
  I.followSeason();
  const winter = I.wornOutfit();
  assert.equal(winter.livery.key, 'winter');
  assert.equal(winter.biome.density, Costume.BIOMES[3].density);
  const sweep = I.liverySweep();
  RA.setConsoleSpeedAndSpm(4, 24, 7000, 1830);
  I.followSeason();
  assert.equal(I.wornOutfit().livery.key, 'spring');
  assert.deepEqual([...I.wornOutfit().weights], [1, 0, 0, 0]);
  assert.equal(I.liverySweep(), 1);
  assert.ok(sweep <= 1);
});

test('the other sceneries keep the boat of the real season for the whole session', () => {
  const RA = loadScene(), I = RA._internals;
  RA.setCostume(Costume.outfit(new Date(2026, 11, 26), null));
  RA.setDecor('fjord');
  RA.setConsoleSpeedAndSpm(4, 24, 9000, 4000);
  I.followSeason();
  assert.equal(I.wornOutfit().livery.key, 'winter');
  RA.setDecor('nowhere');
  assert.equal(I.decor(), 'fjord');
});
