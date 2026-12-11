// =====================================================================
// daily_course.js - the conditions of the day.
//
// Alto's Odyssey gives everyone the same sky every day, and it works
// because it is short and common: everyone rowing at the same moment
// rows under the same weather. This is that idea, adapted to a rowing
// app that has no programme and no target.
//
// What the day gives:
//
//   - CONDITIONS. The sky, the weather, the light: drawn from the local
//     date and hour, so everyone rowing at the same moment sees the same
//     scene. The shader already varies per day (u_day); this is what
//     feeds it.
//
// What it is not:
//
//   - It is not a programme. Nothing is configured before you row.
//   - It is not a target. The day asks for nothing: no multiplier to
//     reach, no pushes to land, nothing to chase and nothing to miss.
//     The par that used to live here has been abandoned - the game does
//     not hand out a challenge of the day.
//   - It is not a ranking. The score stays personal.
//
// Pure module: no DOM, no network, no timers. The date goes in, the
// conditions come out - the same ones on every device, without a server.
// =====================================================================

var DailyCourse = (function () {
  'use strict';

  // FNV-1a: a small, well-mixed hash. The same string gives the same
  // number on every device, which is the whole point - the conditions of
  // a given hour must not depend on who computes them.
  function hashString(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // The local date, as YYYY-MM-DD. Local, not UTC: the day starts when
  // the rower's day starts.
  function dateKey(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  // The date and the hour: the conditions change through the day.
  function hourKey(date) {
    return dateKey(date) + '-' + pad2(date.getHours());
  }

  // The conditions of a given moment.
  //
  // key       the local date, as YYYY-MM-DD
  // seed      the day's own number: the same day, the same seed
  // dayIndex  the shader's day index: the day's weather, the same for
  //           everyone rowing at that hour
  function forDate(date) {
    var d = date || new Date();
    var key = dateKey(d);
    return {
      key: key,
      seed: hashString(key),
      // The weather. Hashed from the hour, so the sky changes through
      // the day and everyone sees the same one.
      dayIndex: hashString(hourKey(d)) % 1000
    };
  }

  return {
    forDate: forDate,
    dateKey: dateKey,
    hashString: hashString
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DailyCourse;
}
