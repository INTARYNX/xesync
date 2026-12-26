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
  var rate = document.getElementById('rate');
  var hours = helm.querySelectorAll('button');
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');
  var chosen = 'seasons', live = false, inView = true, scene = null;

  function picture(key) { return 'scene/' + key + (key === 'seasons' ? '-' + SEASON : ''); }

  WATERS.forEach(function (w) {
    var b = document.createElement('button'), im = document.createElement('img'), s = document.createElement('span');
    b.type = 'button';
    b.dataset.water = w[0];
    im.src = picture(w[0]) + '-small.webp';
    im.alt = '';
    im.width = 264;
    im.height = 122;
    s.textContent = w[1];
    b.appendChild(im);
    b.appendChild(s);
    b.addEventListener('click', function () { choose(w[0]); });
    waters.appendChild(b);
  });
  if (SEASON !== 'winter') poster.src = picture('seasons') + '.webp';

  function mark(waiting) {
    waters.querySelectorAll('button').forEach(function (b) {
      var on = b.dataset.water === chosen;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('waiting', on && waiting);
    });
  }
  function choose(key) {
    chosen = key;
    mark(true);
    if (!live) poster.src = picture(key) + '.webp';
    if (!scene) { mark(false); return; }
    // The scene on screen keeps going until the next one is ready.
    scene.show(key, key === 'seasons' ? SEASON : null).then(function (shown) {
      if (!shown) return;
      mark(false);
      if (!live) {
        live = true;
        canvas.classList.add('on');
        helm.hidden = false;
        run();
      }
    }).catch(giveUp);
  }
  // No live scene: the pictures stay, and so does the choice of water.
  function giveUp() {
    if (scene) scene.stop();
    scene = null;
    live = false;
    canvas.classList.remove('on');
    helm.hidden = true;
    poster.src = picture(chosen) + '.webp';
    mark(false);
  }
  function run() {
    if (!scene || !live) return;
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

  mark(false);
  // Someone who asked for less motion, or to spare their data, gets pictures.
  var spare = navigator.connection && navigator.connection.saveData;
  if (still.matches || spare || !window.Promise || !window.fetch) return;
  still.addEventListener('change', function () { if (still.matches) giveUp(); });
  scene = XEscene.create(canvas, { onLost: giveUp, onFrame: followClock });
  function start() { if (scene) choose(chosen); }
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();
