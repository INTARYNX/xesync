// =====================================================================
// decors_view.js - the sceneries on the start menu: a strip of pictures
// that slides under the thumb.
//
// The picture in the middle is the chosen one. The rower slides the strip
// and lets go, or taps a picture. The strip goes round: the list is there
// three times, and the strip always comes to rest on the middle one. One is always chosen (the one of last
// time), so nobody has to touch the strip to start rowing.
//
// Decides nothing itself: it tells controller.js (chooseDecor), and shows
// what controller.js hands it.
// =====================================================================

var DecorsView = (function () {
  'use strict';

  var SETTLE_MS = 160;      // the strip has stopped when it is still this long
  var settleTimer = null;
  var touching = false;
  var shown = null;

  function strip() { return document.getElementById('decor-strip'); }

  function makeTile(d, copy) {
    var tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'ds-tile';
    tile.setAttribute('data-decor', d.key);
    tile.setAttribute('aria-pressed', 'false');
    if (copy) { tile.setAttribute('aria-hidden', 'true'); tile.tabIndex = -1; }
    var img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.src = Decors.thumbnail(d.key, Costume.season(new Date()));
    tile.appendChild(img);
    var name = document.createElement('span');
    name.className = 'ds-name';
    name.textContent = d.label;
    tile.appendChild(name);
    tile.addEventListener('click', function () {
      chooseDecor(d.key);
      center(tile, true);
    });
    return tile;
  }

  function center(tile, smooth) {
    var host = strip();
    if (!host || !tile) return;
    var left = tile.offsetLeft + tile.offsetWidth / 2 - host.clientWidth / 2;
    if (smooth && host.scrollTo) host.scrollTo({ left: left, behavior: 'smooth' });
    else host.scrollLeft = left;
  }

  // From a copy back to the same picture of the middle list: nothing moves
  // on the screen, the pictures are the same.
  function backToMiddleList(host, tiles, i) {
    var n = Decors.LIST.length;
    var j = n + i % n;
    if (i === j) return;
    host.scrollLeft += tiles[j].offsetLeft - tiles[i].offsetLeft;
  }

  // The strip has stopped: the picture nearest the middle is the choice.
  function settle() {
    settleTimer = null;
    var host = strip();
    if (!host || touching || !host.clientWidth) return;
    var middle = host.scrollLeft + host.clientWidth / 2;
    var best = -1, bestD = Infinity;
    var tiles = host.getElementsByClassName('ds-tile');
    for (var i = 0; i < tiles.length; i++) {
      var d = Math.abs(tiles[i].offsetLeft + tiles[i].offsetWidth / 2 - middle);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) return;
    var key = tiles[best].getAttribute('data-decor');
    if (key !== shown) chooseDecor(key);
    backToMiddleList(host, tiles, best);
  }
  function settleSoon() {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
  }

  function render(key) {
    var host = strip();
    if (!host) return;
    shown = key;
    var tiles = host.getElementsByClassName('ds-tile');
    for (var i = 0; i < tiles.length; i++) {
      var on = tiles[i].getAttribute('data-decor') === key;
      tiles[i].classList.toggle('selected', on);
      tiles[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  // The start menu opens: the pictures, with the chosen one in the middle.
  function show(key) {
    var host = strip();
    if (!host || typeof Decors === 'undefined') return;
    host.innerHTML = '';
    var chosen = null;
    for (var turn = 0; turn < 3; turn++) {
      for (var i = 0; i < Decors.LIST.length; i++) {
        var tile = makeTile(Decors.LIST[i], turn !== 1);
        host.appendChild(tile);
        if (turn === 1 && Decors.LIST[i].key === key) chosen = tile;
      }
    }
    render(key);
    center(chosen, false);
    host.onscroll = settleSoon;
    host.ontouchstart = function () { touching = true; };
    host.ontouchend = host.ontouchcancel = function () { touching = false; settleSoon(); };
  }

  return { show: show, render: render };
})();
