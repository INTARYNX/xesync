// =====================================================================
// costume.js - the livery of the boat, the kit of the rower, the land,
// and the theme of the scene.
//
// Two rules:
//
//   THE BOAT, THE ROWER'S KIT AND THE LAND follow the real season: the
//   date, and nothing else - in every mode. There is nothing to earn and nothing to
//   lose; the water simply looks like the time of year.
//
//   THE THEME comes from the course of the day, so the whole frame
//   wears the weather of the hour - the same for everyone rowing at
//   that moment. Only the game asks for it.
//
// Pure module: no DOM, no network, no timers. The date goes in, the
// outfit comes out.
// =====================================================================

var Costume = (function () {
  'use strict';

  // The seasons of the northern hemisphere, by whole months: December to
  // February is winter, and so on.
  var SEASONS = ['spring', 'summer', 'autumn', 'winter'];

  // The boat and the rower of each season, in the order of SEASONS.
  var LIVERIES = [
    {
      key: 'spring',
      name: 'the blossom boat',
      hull: [[0.98, 0.80, 0.84], [0.62, 0.26, 0.42]],
      shirt: [0.95, 0.95, 0.93],
      shorts: [0.62, 0.26, 0.42],
      cap: [0.95, 0.62, 0.72]
    },
    {
      key: 'summer',
      name: 'the racing stripe',
      hull: [[0.95, 0.95, 0.93], [0.16, 0.32, 0.62]],
      shirt: [0.16, 0.32, 0.62],
      shorts: [0.93, 0.93, 0.90],
      cap: [0.93, 0.93, 0.90]
    },
    {
      key: 'autumn',
      name: 'the autumn varnish',
      hull: [[1.00, 0.78, 0.42], [0.62, 0.28, 0.24]],
      shirt: [0.96, 0.90, 0.78],
      shorts: [0.45, 0.32, 0.28],
      cap: [0.20, 0.22, 0.30]
    },
    {
      key: 'winter',
      name: 'the night varnish',
      hull: [[0.38, 0.44, 0.78], [0.12, 0.14, 0.34]],
      shirt: [0.10, 0.12, 0.20],
      shorts: [0.55, 0.58, 0.70],
      cap: [0.85, 0.88, 0.95]
    }
  ];

  // The land of each season: the two ends of the ridge - the far haze and
  // the near band - and the trees that stand on it.
  var BIOMES = [
    {
      key: 'spring',
      name: 'the blossom',
      ridgeFar: [0.92, 0.72, 0.80],
      ridgeNear: [0.24, 0.31, 0.24],
      tree: [0.22, 0.36, 0.20],
      density: 0.40
    },
    {
      key: 'summer',
      name: 'the clearing',
      ridgeFar: [0.84, 0.74, 0.60],
      ridgeNear: [0.19, 0.26, 0.22],
      tree: [0.13, 0.24, 0.16],
      density: 0.48
    },
    {
      key: 'autumn',
      name: 'the autumn',
      ridgeFar: [0.88, 0.64, 0.40],
      ridgeNear: [0.30, 0.18, 0.20],
      tree: [0.34, 0.19, 0.13],
      density: 0.28
    },
    {
      key: 'winter',
      name: 'the snow',
      ridgeFar: [0.84, 0.88, 0.96],
      ridgeNear: [0.24, 0.29, 0.38],
      tree: [0.11, 0.16, 0.24],
      density: 0.58
    }
  ];

  // -------------------------------------------------------------------
  // The themes: a grade laid over the whole frame, the way a film is
  // graded. They come from the course of the day, so the scene's mood
  // follows the same hour the par comes from.
  //
  // They are deliberately gentle - a few percent each way. A theme that
  // announced itself would be a scene, not a weather.
  // -------------------------------------------------------------------
  var THEMES = [
    { key: 'clear', name: 'a clear sky',  tint: [1.00, 1.00, 1.00] },
    { key: 'cold',  name: 'a cold morning', tint: [0.92, 0.97, 1.07] },
    { key: 'warm',  name: 'a warm afternoon', tint: [1.07, 0.99, 0.90] },
    { key: 'haze',  name: 'a hazy noon',   tint: [1.02, 0.99, 0.99] }
  ];

  function seasonIndex(date) {
    var d = date && typeof date.getMonth === 'function' ? date : new Date();
    var month = d.getMonth();                 // 0 is January
    if (isNaN(month)) month = new Date().getMonth();
    return Math.floor(((month + 10) % 12) / 3);
  }

  function season(date) { return SEASONS[seasonIndex(date)]; }

  // Copies, so that the catalogue cannot be changed from outside.
  function copyLivery(l) {
    return {
      key: l.key,
      name: l.name,
      hull: [l.hull[0].slice(), l.hull[1].slice()],
      shirt: l.shirt.slice(),
      shorts: l.shorts.slice(),
      cap: l.cap.slice()
    };
  }

  function copyBiome(b) {
    return {
      key: b.key,
      name: b.name,
      ridgeFar: b.ridgeFar.slice(),
      ridgeNear: b.ridgeNear.slice(),
      tree: b.tree.slice(),
      density: b.density
    };
  }

  function livery(date) { return copyLivery(LIVERIES[seasonIndex(date)]); }
  function biome(date) { return copyBiome(BIOMES[seasonIndex(date)]); }

  // The theme of the moment. It follows the course of the day, so two
  // people rowing at the same hour wear the same weather.
  function theme(course) {
    var index = course && typeof course.dayIndex === 'number' && isFinite(course.dayIndex)
      ? Math.floor(course.dayIndex) % THEMES.length
      : 0;
    if (index < 0) index += THEMES.length;
    var t = THEMES[index];
    return {
      key: t.key,
      name: t.name,
      tint: [t.tint[0], t.tint[1], t.tint[2]]
    };
  }

  // The whole outfit: what the boat wears, what the land looks like,
  // and the grade over the frame.
  function outfit(date, course) {
    return {
      livery: livery(date),
      biome: biome(date),
      theme: theme(course)
    };
  }

  // Whether two liveries are different outfits, and so whether the
  // scene has something to show: a sweep of light along the hull, the
  // only thing the game ever announces by itself.
  function changed(previous, next) {
    if (!previous || !next) return false;
    return previous.key !== next.key;
  }

  return {
    season: season,
    livery: livery,
    biome: biome,
    theme: theme,
    outfit: outfit,
    changed: changed,
    SEASONS: SEASONS,
    LIVERIES: LIVERIES,
    BIOMES: BIOMES,
    THEMES: THEMES
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Costume;
}
