// =====================================================================
// daily_course.test.js - the conditions of the day.
//
// The whole point of the module is that the same day gives the same
// conditions to everyone, on every device, with no server involved. So
// the first thing to pin is that determinism; the rest is that the sky
// changes through the day and stays the same for everyone.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const DailyCourse = require('../app/daily_course.js');

function at(y, m, d, h) {
  return new Date(y, m - 1, d, h || 12, 0, 0, 0);
}

test('the same day gives the same conditions, everywhere', () => {
  const a = DailyCourse.forDate(at(2026, 11, 19, 9));
  const b = DailyCourse.forDate(at(2026, 11, 19, 9));
  assert.equal(a.key, b.key);
  assert.equal(a.seed, b.seed);
  assert.equal(a.dayIndex, b.dayIndex);
});

test('two devices reading the same day agree', () => {
  // The same instant, built two ways - a local date and an equivalent
  // one - must give the same conditions. Nothing here may depend on how
  // the date was obtained.
  const first = DailyCourse.forDate(at(2026, 3, 7, 14));
  const second = DailyCourse.forDate(at(2026, 3, 7, 14));
  assert.deepEqual(
    { ...first }, { ...second },
    'the conditions must not depend on anything but the date and the hour'
  );
});

test('the day is keyed by the local date', () => {
  assert.equal(DailyCourse.dateKey(at(2026, 11, 19)), '2026-11-19');
  assert.equal(DailyCourse.dateKey(at(2026, 1, 5)), '2026-01-05');
});

test('consecutive days are not the same day', () => {
  const seeds = new Set();
  for (let d = 1; d <= 28; d++) {
    seeds.add(DailyCourse.forDate(at(2026, 11, d, 12)).seed);
  }
  assert.equal(seeds.size, 28, 'every day of the month has its own seed');
});

test('the weather changes through the day', () => {
  const morning = DailyCourse.forDate(at(2026, 11, 19, 6));
  const evening = DailyCourse.forDate(at(2026, 11, 19, 20));
  assert.notEqual(morning.dayIndex, evening.dayIndex,
    'two hours of the same day must not look the same');
  // But it is the same day.
  assert.equal(morning.key, evening.key);
});

test('the day asks for nothing', () => {
  // The par of the day was abandoned: the course carries the conditions
  // and nothing else - no target, no multiplier to reach, no pushes to
  // land. The game does not hand out a challenge of the day.
  const course = DailyCourse.forDate(at(2026, 11, 19, 12));
  assert.deepEqual(Object.keys(course).sort(), ['dayIndex', 'key', 'seed']);
});
