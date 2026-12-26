// =====================================================================
// decors.js - the sceneries the rower can choose from.
//
// Three things live here:
//
//   THE CATALOGUE - the sceneries, in the order the start menu shows them.
//
//   THE SHADER - rowing_display.html carries the scene's fragment shader.
//   A scenery replaces its sky, land, water and weather, and keeps the boat,
//   the rower, the koi and the ghost exactly as they are: assemble() cuts the
//   shader at fixed lines and puts the scenery in. The sceneries themselves
//   come from decors_glsl.js, which decors/outils/vers-app.js writes from
//   decors/*.glsl - never edit that one by hand.
//
//   THE SEASONS - the FOUR SEASONS river starts in the real season and moves
//   to the next one every 30 minutes of the session.
//
// Pure module: no DOM, no network, no timers. See tests/decors.test.js.
// =====================================================================

var Decors = (function () {
  'use strict';

  // `key` is what the phone remembers: a scenery can be renamed on screen,
  // never here. `file` is its source in decors/.
  var LIST = [
    { key: 'seasons',       label: 'FOUR SEASONS',  file: '11-quatre-saisons', seasons: true },
    { key: 'fjord',         label: 'FJORD',         file: '01-fjord' },
    { key: 'canyon',        label: 'CANYON',        file: '02-canyon' },
    { key: 'lagoon',        label: 'LAGOON',        file: '03-lagune' },
    { key: 'city',          label: 'CITY',          file: '04-metropole' },
    { key: 'cherry',        label: 'CHERRY TREES',  file: '05-cerisiers' },
    { key: 'ice',           label: 'ICE',           file: '06-banquise' },
    { key: 'bayou',         label: 'BAYOU',         file: '07-bayou' },
    { key: 'alps',          label: 'ALPS',          file: '08-alpes' },
    { key: 'mediterranean', label: 'MEDITERRANEAN', file: '09-mediterranee' },
    { key: 'savanna',       label: 'SAVANNA',       file: '10-savane' }
  ];
  var DEFAULT = 'seasons';

  function find(key) {
    for (var i = 0; i < LIST.length; i++) if (LIST[i].key === key) return LIST[i];
    return null;
  }
  // A scenery that is not in the catalogue reads as the default.
  function parse(raw) { return find(raw) ? raw : DEFAULT; }

  // The picture of a scenery on the start menu. FOUR SEASONS shows the
  // season it is going to start in.
  function thumbnail(key, season) {
    var d = find(key) || find(DEFAULT);
    return 'decors/' + d.key + (d.seasons ? '-' + season : '') + '.jpg';
  }

  // --- the shader ------------------------------------------------------

  // The exact text at each edge of the pieces, in rowing_display.html.
  var ANCHORS = {
    tau: 'const float TAU = 6.2831853;',
    main: '    void main(){',
    background: '      // ============ BACKGROUND ============',
    rower: '      // ============ ROWER ANIMATION ============',
    weather: '      // A shower late in the morning',
    end: '      // The theme of the hour, laid over the frame'
  };

  var DRAW_BACKGROUND = [
    '      // ============ LE DECOR (ciel et terre au-dessus de la ligne d\'eau, eau en dessous) ============',
    '      if (y > horizon) {',
    '        col = decorSky(P, u, y, horizon, flow, aspect);',
    '      } else {',
    '        col = decorWater(P, u, y, horizon, flow, aspect);',
    '      }',
    ''
  ].join('\n');

  var DRAW_FRONT = [
    '',
    '      // ============ LE DECOR, DEVANT LE BATEAU (meteo, lumieres, brume) ============',
    '      col = decorOver(col, P, u, y, horizon, flow);',
    ''
  ].join('\n');

  // The app's shader, cut into what a scenery keeps. Throws when a line it
  // looks for has moved: tests/decors.test.js fails before a rower sees it.
  function cut(source) {
    var src = source.replace(/\r\n/g, '\n');
    var at = {}, last = -1;
    for (var name in ANCHORS) {
      at[name] = src.indexOf(ANCHORS[name]);
      if (at[name] < 0) throw new Error('shader line not found (' + name + '): ' + ANCHORS[name]);
      if (at[name] <= last) throw new Error('shader lines out of order at: ' + name);
      last = at[name];
    }
    return {
      prelude: src.slice(0, at.tau + ANCHORS.tau.length) + '\n',
      head: src.slice(at.main, at.background),
      boat: src.slice(at.rower, at.weather),
      end: src.slice(at.end)
    };
  }

  function join(pieces, common, helpers, scenery) {
    return [pieces.prelude, common, helpers, scenery, pieces.head,
            DRAW_BACKGROUND, pieces.boat, DRAW_FRONT, pieces.end].join('\n');
  }

  // The whole fragment shader of a scenery, or null when it cannot be made:
  // the scene then draws the app's own river.
  function assemble(source, key) {
    var d = find(key);
    if (!d || typeof DecorsGlsl === 'undefined' || !DecorsGlsl.sceneries[d.file]) return null;
    return join(cut(source), DecorsGlsl.common, DecorsGlsl.helpers, DecorsGlsl.sceneries[d.file]);
  }

  // --- the seasons -----------------------------------------------------

  var SEASON_S = 30 * 60;       // how long a season lasts, in session seconds
  var SEASON_CHANGE_S = 20;     // how long one takes to become the next

  // Where the seasons are, `elapsed` seconds into a session that started in
  // season `start` (0 spring, 1 summer, 2 autumn, 3 winter).
  //   from, to, k : the two seasons and how far along the change is, 0..1
  //   index       : the one that is worn - it turns half way through
  function seasonAt(start, elapsed) {
    var t = typeof elapsed === 'number' && isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    var n = Math.floor(t / SEASON_S);
    var k = n === 0 ? 1 : Math.min(1, (t - n * SEASON_S) / SEASON_CHANGE_S);
    k = k * k * (3 - 2 * k);
    var to = (start + n) % 4;
    var from = n === 0 ? to : (start + n - 1) % 4;
    return { from: from, to: to, k: k, index: k < 0.5 ? from : to };
  }

  // The part of each season, for the shader's u_saison.
  function seasonWeights(s) {
    var w = [0, 0, 0, 0];
    w[s.from] += 1 - s.k;
    w[s.to] += s.k;
    return w;
  }

  return {
    LIST: LIST,
    DEFAULT: DEFAULT,
    find: find,
    parse: parse,
    thumbnail: thumbnail,
    cut: cut,
    join: join,
    assemble: assemble,
    seasonAt: seasonAt,
    seasonWeights: seasonWeights,
    SEASON_S: SEASON_S,
    SEASON_CHANGE_S: SEASON_CHANGE_S
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Decors;
}
