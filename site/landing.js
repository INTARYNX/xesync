/* XEsync Rowing - the home page's own script: the live scene at the top, and
   the choice of water, hour and stroke rate under it. The scene is scene.js;
   the floating logo is site.js. */
(function () {
  'use strict';

  var WATERS = [
    ['seasons', 'Four Seasons'], ['fjord', 'Fjord'], ['canyon', 'Canyon'], ['lagoon', 'Lagoon'],
    ['city', 'City'], ['cherry', 'Cherry Trees'], ['ice', 'Ice'], ['bayou', 'Bayou'], ['alps', 'Alps'],
    ['mediterranean', 'Mediterranean'], ['savanna', 'Savanna']
  ];
  // Seconds into the scene's five-minute day, and which day: the weather
  // depends on the day (see decors/outils/scene.js).
  var MOMENTS = { dawn: [8, 10], day: [72, 10], dusk: [146, 10], night: [212, 3], weather: [94, 1] };

  var month = new Date().getMonth();
  var SEASON = ['winter', 'spring', 'summer', 'autumn'][Math.floor(((month + 1) % 12) / 3)];

  var poster = document.getElementById('poster');
  var canvas = document.getElementById('scene');
  var helm = document.getElementById('helm');
  var waters = document.getElementById('waters');
  var loop = document.getElementById('loop');
  var rate = document.getElementById('rate');
  var hours = helm.querySelectorAll('button');
  var loading = document.getElementById('loading');
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');
  var chosen = 'seasons', live = false, inView = true, scene = null;
  // Raised when the pictures and films are drawn again, or browsers keep the old ones.
  var DRAWN = '?v=10';

  function picture(key) { return 'scene/' + key + (key === 'seasons' ? '-' + SEASON : ''); }

  WATERS.forEach(function (w) {
    var b = document.createElement('button'), im = document.createElement('img'), s = document.createElement('span');
    b.type = 'button';
    b.dataset.water = w[0];
    im.src = picture(w[0]) + '-small.webp' + DRAWN;
    im.alt = '';
    im.width = 264;
    im.height = 122;
    s.textContent = w[1];
    b.appendChild(im);
    b.appendChild(s);
    b.addEventListener('click', function () { pageUp = true; choose(w[0]); });
    waters.appendChild(b);
  });

  function mark(waiting) {
    waters.querySelectorAll('button').forEach(function (b) {
      var on = b.dataset.water === chosen;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('waiting', on && waiting);
    });
  }
  // The ring over the water, while the chosen scenery is on its way.
  function busy(on) {
    if (on) {
      loading.querySelector('span').textContent = 'Loading ' +
        WATERS.filter(function (w) { return w[0] === chosen; })[0][1];
    }
    loading.classList.toggle('on', on);
  }
  // What is there at once, in every browser: a picture, then a short film of
  // the same scene. The live one takes over where the film is. The film weighs
  // more than the rest of the page: it is asked for once the page has loaded,
  // and only while the water is on screen.
  var shown = '', filmed = '', pageUp = false;
  function showLoop() {
    var name = picture(chosen);
    if (shown !== name) {
      shown = name;
      poster.src = name + '.webp' + DRAWN;
      loop.classList.remove('on');
      if (quiet()) busy(true);
    }
    if (pageUp && !quiet() && inView && !document.hidden) {
      if (filmed !== name) {
        filmed = name;
        busy(true);
        loop.src = name + '.mp4' + DRAWN;
      }
      var p = loop.play();
      if (p) p.catch(function () {});
    } else loop.pause();
  }
  loop.addEventListener('playing', function () {
    if (live) return;
    loop.classList.add('on');
    busy(false);
    prepare();
  });
  // No film (a phone saving its battery, say): the picture will do.
  poster.addEventListener('load', function () { if (quiet()) busy(false); });
  loop.addEventListener('error', function () { if (!live) { busy(false); prepare(); } });
  // Someone who asked for less motion, or to spare their data, gets pictures.
  function quiet() { return still.matches || !!(navigator.connection && navigator.connection.saveData); }
  function choose(key) {
    chosen = key;
    mark(live);
    if (live) busy(true); else showLoop();
    if (!scene) { mark(false); return; }
    // The scene on screen keeps going until the next one is ready.
    scene.show(key, key === 'seasons' ? SEASON : null).then(function (shown) {
      if (!shown) return;
      mark(false);
      busy(false);
      if (!live) {
        live = true;
        scene.startAt(loop.classList.contains('on') ? loop.currentTime : 0);
        setTimeout(function () { if (live) { loop.pause(); loop.classList.remove('on'); } }, 1500);
        canvas.classList.add('on');
        helm.hidden = false;
        run();
      }
    }).catch(giveUp);
  }
  // No live scene: the pictures stay, and so does the choice of water.
  function giveUp(why) {
    if (why) console.warn('XEsync scene: ' + (why.message || why));
    if (scene) scene.stop();
    scene = null;
    live = false;
    canvas.classList.remove('on');
    helm.hidden = true;
    helm.classList.add('gone');
    busy(false);
    showLoop();
    mark(false);
  }
  function run() {
    if (!live) { showLoop(); return; }
    if (inView && !document.hidden) scene.play(); else scene.stop();
  }

  function hourAt(t, clock) {
    if (t === 'weather') return false;
    return t === (clock < 40 ? 'dawn' : clock < 130 ? 'day' : clock < 195 ? 'dusk' : clock < 285 ? 'night' : 'dawn');
  }
  var held = null, shownHour = '';
  function followClock(clock) {
    if (held === 'weather' && clock > 118) held = null;
    var now = held || ['dawn', 'day', 'dusk', 'night'].filter(function (t) { return hourAt(t, clock); })[0];
    if (now === shownHour) return;
    shownHour = now;
    hours.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.moment === now)); });
  }
  hours.forEach(function (b) {
    b.addEventListener('click', function () {
      if (!scene) return;
      var m = MOMENTS[b.dataset.moment];
      held = b.dataset.moment === 'weather' ? 'weather' : null;
      scene.setMoment(m[0], m[1]);
      followClock(m[0]);
    });
  });
  rate.addEventListener('input', function () {
    document.getElementById('rate-value').textContent = rate.value + ' a minute';
    if (scene) scene.setRate(+rate.value);
  });

  document.addEventListener('visibilitychange', run);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { inView = e[0].isIntersecting; run(); }).observe(canvas);
  }

  // The live scene is prepared once the film is up: it keeps the graphics card
  // busy, and the logo and the film come first.
  var prepared = false;
  function prepare() {
    if (prepared) return;
    prepared = true;
    setTimeout(function () {
      if (quiet() || !window.fetch) { helm.classList.add('gone'); return; }
      still.addEventListener('change', function () { if (still.matches) giveUp(); });
      scene = window.xeScene = XEscene.create(canvas, { onLost: giveUp, onFrame: followClock });
      choose(chosen);
    }, 700);
  }

  // The last word of the title says what else the app is, once, and comes back
  // to the first. The logo and the rower move already: it does not go on.
  function turnWord() {
    var word = document.getElementById('makes');
    if (!word || still.matches) return;
    var first = word.textContent, words = ['useful.', 'fun.', 'yours.', first];
    (function next() {
      setTimeout(function () {
        // The place of the longest word is kept, so no line moves. Measured now:
        // the font of the page has come.
        if (word.textContent === first) {
          word.style.minWidth = word.offsetWidth / parseFloat(getComputedStyle(word).fontSize) + 'em';
        }
        word.classList.add('away');
        setTimeout(function () {
          word.textContent = words.shift();
          word.classList.remove('away');
          if (words.length) next();
        }, 300);
      }, 2000);
    })();
  }

  mark(false);
  showLoop();
  turnWord();
  var started = false;
  function start() {
    if (started) return;
    started = pageUp = true;
    if (!live) showLoop();
    setTimeout(prepare, 4000);    // the film never came
  }
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
  setTimeout(start, 5000);        // something else on the page hangs
})();
