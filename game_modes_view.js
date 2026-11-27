// =====================================================================
// game_modes_view.js - the three ways to row, on the start menu.
//
// That screen has a job of its own: the rower is asked not to row yet,
// because a session always starts cold - the score, the chain and the
// lift all begin at zero whatever was done before. And it holds the
// choice.
//
// It is a screen of its own, not a card over the scene: the rowing
// screen belongs to the session, and the rower should not have to look
// at a panel of choices to reach the water.
//
// The app is landscape-locked, and the phone is on the rower's console,
// not in the hand: the three ways to row are three big rows, one under the
// other, each with its own drawing, its name at about 40 px and what it
// does in a line at about 26 px. A choice that has to be read is a choice
// that gets missed - and a line that cannot be read from the rower is not
// read.
//
// Reads what controller.js hands it, decides nothing itself - same
// contract as coaching_view.js.
// =====================================================================

var GameModesView = (function () {
  'use strict';

  // The drawings of the three tiles. One per mode, in the mode's own
  // colours - the accent is applied by the CSS (--acc), so the drawing
  // only has to carry the shape.
  var ICONS = {
    // ZEN - the lotus: still water, nothing to do but be there.
    zen:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"' +
      ' stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 4.2c2.1 2.3 3.2 4.2 3.2 6 0 1.7-1.4 3-3.2 3s-3.2-1.3-3.2-3c0-1.8 1.1-3.7 3.2-6z"/>' +
      '<path d="M8.6 12.6c-2.4-1-4-.6-5.2.7 1 3.1 3.4 4.8 8.6 4.8s7.6-1.7 8.6-4.8' +
      'c-1.2-1.3-2.8-1.7-5.2-.7"/>' +
      '<path d="M6.6 20.4h10.8"/>' +
      '</svg>',
    // GUIDED - the compass: someone else is holding the direction.
    compass:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"' +
      ' stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="8.6"/>' +
      '<path d="M16.2 7.8l-2.3 6.1-6.1 2.3 2.3-6.1 6.1-2.3z"/>' +
      '</svg>',
    // CARP QUEST - the koi: the thing that has to be caught.
    koi:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"' +
      ' stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M2.4 12c3.7-4.5 11.8-4.5 15.5 0-3.7 4.5-11.8 4.5-15.5 0z"/>' +
      '<path d="M17.9 12l3.7-3.4v6.8L17.9 12z"/>' +
      '<circle cx="7.2" cy="10.6" r="0.5" fill="currentColor" stroke="none"/>' +
      '</svg>'
  };

  function panel() { return document.getElementById('game-panel'); }
  function rowsHost() { return document.getElementById('game-panel-rows'); }
  function tooEarlyHost() { return document.getElementById('game-too-early'); }

  // The rower has started to row before choosing a mode: the session does not
  // start (it would start in a mode they never chose, and the menu would vanish
  // under them) and the screen says so, as big as it can.
  function showTooEarly(on) {
    var host = tooEarlyHost();
    if (host) host.classList.toggle('visible', !!on);
  }

  // One choice: a drawing, a name, a line of explanation, and the mark
  // that says this is the one. The explanation is not decoration - a
  // choice nobody understands is a choice nobody makes.
  function makeRow(mode, selected, onClick) {
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'gi-row gi-' + mode.key + (selected ? ' selected' : '');
    row.setAttribute('data-mode', mode.key);
    row.setAttribute('aria-pressed', selected ? 'true' : 'false');

    var icon = document.createElement('span');
    icon.className = 'gi-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = ICONS[mode.icon] || '';
    row.appendChild(icon);

    var text = document.createElement('span');
    text.className = 'gi-text';

    var name = document.createElement('span');
    name.className = 'gi-label';
    name.textContent = mode.label;
    text.appendChild(name);

    var sub = document.createElement('span');
    sub.className = 'gi-hint';
    sub.textContent = mode.hint;
    text.appendChild(sub);

    row.appendChild(text);

    var mark = document.createElement('span');
    mark.className = 'gi-mark';
    mark.setAttribute('aria-hidden', 'true');
    row.appendChild(mark);

    row.addEventListener('click', onClick);
    return row;
  }

  // The rows are built once - the ways to row do not change while the
  // app runs - and only the selected one is refreshed afterwards.
  function buildRows() {
    var host = rowsHost();
    if (!host || typeof GameModes === 'undefined') return;
    host.innerHTML = '';

    for (var i = 0; i < GameModes.MODES.length; i++) {
      (function (mode) {
        host.appendChild(makeRow(mode, false, function () {
          chooseGameMode(mode.key);
        }));
      })(GameModes.MODES[i]);
    }
  }

  // The state of every choice, as the game sees it.
  function render(selected) {
    var host = rowsHost();
    if (!host || !selected || typeof GameModes === 'undefined') return;
    var rows = host.getElementsByClassName('gi-row');
    for (var i = 0; i < rows.length && i < GameModes.MODES.length; i++) {
      var on = GameModes.MODES[i].key === selected;
      rows[i].classList.toggle('selected', on);
      rows[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  // The start menu: the choices are built and show what the rower
  // chose last time.
  function showWaiting() {
    buildRows();
    showTooEarly(false);
    if (typeof renderGameModes === 'function') renderGameModes();
    else render(GameModes.defaultMode());
  }

  // The session has started: the screen goes away with it, and the game
  // keeps whatever the rower chose.
  function hideWaiting() { showTooEarly(false); }

  return {
    showWaiting: showWaiting,
    hideWaiting: hideWaiting,
    showTooEarly: showTooEarly,
    render: render
  };
})();
