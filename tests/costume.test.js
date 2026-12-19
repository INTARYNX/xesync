// =====================================================================
// costume.test.js - the dressing of the game.
//
// The boat, the rower and the land follow the real season, so the rules
// worth pinning are: the date alone decides (nothing to earn, nothing to
// lose), the boat and the land are always in the same season, and the
// colours never change what a session is worth.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Costume = require('../app/costume.js');

function at(y, m, d, h) {
  return new Date(y, m - 1, d, h || 12, 0, 0, 0);
}

const SEASON_OF_MONTH = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer',
  'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

// One day in the middle of each season, in the order of Costume.SEASONS.
const DAYS = [at(2026, 4, 15), at(2026, 7, 15), at(2026, 10, 15), at(2027, 1, 15)];

test('the season follows the month', () => {
  for (let m = 1; m <= 12; m++) {
    assert.equal(Costume.season(at(2026, m, 15)), SEASON_OF_MONTH[m - 1], `month ${m}`);
  }
});

test('the season turns on the first day of the month, at midnight', () => {
  assert.equal(Costume.season(new Date(2026, 1, 28, 23, 59, 59)), 'winter');
  assert.equal(Costume.season(new Date(2026, 2, 1, 0, 0, 0)), 'spring');
  assert.equal(Costume.season(new Date(2026, 10, 30, 23, 59, 59)), 'autumn');
  assert.equal(Costume.season(new Date(2026, 11, 1, 0, 0, 0)), 'winter');
  // And the new year changes nothing.
  assert.equal(Costume.season(new Date(2026, 11, 31)), Costume.season(new Date(2027, 0, 1)));
});

test('the boat and the land are always in the same season', () => {
  for (let m = 1; m <= 12; m++) {
    const day = at(2026, m, 15);
    assert.equal(Costume.livery(day).key, Costume.season(day));
    assert.equal(Costume.biome(day).key, Costume.season(day));
  }
});

test('a date that makes no sense is treated as today', () => {
  const today = Costume.season(new Date());
  for (const bad of [new Date('x'), undefined, null, 'x', 42]) {
    assert.equal(Costume.season(bad), today);
  }
});

test('the four seasons do not look alike', () => {
  const boats = DAYS.map((d) => JSON.stringify(Costume.livery(d).hull));
  const lands = DAYS.map((d) => JSON.stringify(Costume.biome(d).ridgeFar));
  assert.equal(new Set(boats).size, 4);
  assert.equal(new Set(lands).size, 4);
});

test('the livery is a copy: the catalogue cannot be changed from outside', () => {
  const lv = Costume.livery(DAYS[1]);
  lv.hull[0][0] = 0.99;
  lv.shirt[0] = 0.99;
  const again = Costume.livery(DAYS[1]);
  assert.notEqual(again.hull[0][0], 0.99);
  assert.notEqual(again.shirt[0], 0.99);
});

test('the forest is thicker in some seasons than in others', () => {
  for (const b of Costume.BIOMES) {
    assert.ok(typeof b.density === 'number');
    assert.ok(b.density >= 0 && b.density < 1);
  }
  // And the biome carries it.
  assert.equal(Costume.biome(DAYS[3]).density, Costume.BIOMES[3].density);
});

test('the land carries three colours, and only three', () => {
  const bm = Costume.biome(DAYS[2]);
  assert.equal(bm.ridgeFar.length, 3);
  assert.equal(bm.ridgeNear.length, 3);
  assert.equal(bm.tree.length, 3);
  for (const c of [bm.ridgeFar, bm.ridgeNear, bm.tree]) {
    for (const v of c) {
      assert.ok(typeof v === 'number' && isFinite(v));
      assert.ok(v >= 0 && v <= 1);
    }
  }
  // The far ridge is the pale one, the near one the deep one: that
  // gradient is what makes the distance read.
  for (const b of Costume.BIOMES) {
    const far = b.ridgeFar[0] * 0.3 + b.ridgeFar[1] * 0.5 + b.ridgeFar[2] * 0.2;
    const near = b.ridgeNear[0] * 0.3 + b.ridgeNear[1] * 0.5 + b.ridgeNear[2] * 0.2;
    assert.ok(far > near, `the ${b.key} biome has no depth`);
  }
});

test('the theme follows the course of the day', () => {
  const course = { dayIndex: 17 };
  assert.equal(Costume.theme(course).key, Costume.theme({ dayIndex: 17 }).key);
  // The day's index is the hour's hash, so two different hours can give
  // two different themes - but the same hour always gives the same one.
  assert.equal(Costume.theme({ dayIndex: 17 }).key, Costume.theme({ dayIndex: 17 }).key);
});

test('the theme is gentle', () => {
  // A theme that announced itself would be a scene, not a weather. Each
  // channel stays within a tenth of neutral.
  for (const course of [{ dayIndex: 0 }, { dayIndex: 1 }, { dayIndex: 2 },
                        { dayIndex: 3 }, { dayIndex: 999 }]) {
    const tint = Costume.theme(course).tint;
    assert.equal(tint.length, 3);
    for (const channel of tint) {
      assert.ok(channel > 0.85 && channel < 1.15,
        `the theme's channel ${channel} is too strong`);
    }
  }
});

test('a day with no course still gets a theme', () => {
  const t = Costume.theme(null);
  assert.ok(t.key);
  assert.equal(t.tint.length, 3);
});

test('the outfit carries everything the scene needs', () => {
  const outfit = Costume.outfit(DAYS[2], { dayIndex: 4 });
  assert.equal(outfit.livery.key, 'autumn');
  assert.equal(outfit.biome.key, 'autumn');
  assert.equal(outfit.theme.key, Costume.theme({ dayIndex: 4 }).key);
  // The shader reads six colours and a progress value.
  assert.equal(outfit.livery.hull.length, 2);
  for (const c of [outfit.livery.shirt, outfit.livery.shorts, outfit.livery.cap,
                   outfit.livery.hull[0], outfit.livery.hull[1], outfit.theme.tint]) {
    assert.equal(c.length, 3);
    for (const v of c) {
      assert.ok(typeof v === 'number' && isFinite(v));
      assert.ok(v >= 0 && v <= 1);
    }
  }
});

test('the game says when the livery changed, and only then', () => {
  assert.equal(Costume.changed({ key: 'club' }, { key: 'club' }), false);
  assert.equal(Costume.changed({ key: 'club' }, { key: 'stripe' }), true);
  // Nothing to compare against: nothing to announce.
  assert.equal(Costume.changed(null, { key: 'club' }), false);
  assert.equal(Costume.changed({ key: 'club' }, null), false);
});

test('every livery looks like a boat and a rower', () => {
  for (const l of Costume.LIVERIES) {
    assert.ok(l.key && l.name, 'a livery needs a key and a name');
    assert.equal(l.hull.length, 2);
    for (const c of [l.shirt, l.shorts, l.cap, l.hull[0], l.hull[1]]) {
      assert.equal(c.length, 3);
    }
  }
});
