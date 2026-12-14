'use strict';
// =====================================================================
// dev/sim/mutants/site.js - the defects of the site and of the small
// modules around it: site/site.js, config.js, debug.js, debug_sim.js.
//
// One realistic mistake per entry, and what a user would see because of
// it. 'find' is an exact substring of the file on disk, occurring
// exactly once; 'replace' is the defective text.
// =====================================================================
module.exports = [
  {
    id: 'site-canvas-height',
    file: 'site/site.js',
    note: 'the canvas is too short for the logo: the word ROWING and the graphs under it are cut off, and the logo sits too high on the page',
    find: 'canvas.height = topPad + 220;',
    replace: 'canvas.height = topPad + 120;'
  },
  {
    id: 'site-viewport-width-order',
    file: 'site/site.js',
    note: 'after the phone is turned back to portrait the canvas keeps the width of the landscape screen, so the logo is drawn off-centre and half off the screen',
    find: 'return document.documentElement.clientWidth || window.innerWidth;',
    replace: 'return window.innerWidth || document.documentElement.clientWidth;'
  },
  {
    id: 'site-viewer-zoom-label',
    file: 'site/site.js',
    note: 'the zoom button says the opposite of what it does: it offers to zoom in when the picture is already zoomed, and offers to fit it when it is not',
    find: 'zoom.textContent = expanded ? \'Fit image\' : \'Zoom in\';',
    replace: 'zoom.textContent = expanded ? \'Zoom in\' : \'Fit image\';'
  },
  {
    id: 'site-viewer-image-alt',
    file: 'site/site.js',
    note: 'the enlarged screenshot has no description any more, so a screen reader says nothing at all when the picture opens',
    find: 'fullImage.alt = link.querySelector(\'img\').alt;',
    replace: 'fullImage.alt = \'\';'
  },
  {
    id: 'site-viewer-modifier-click',
    file: 'site/site.js',
    note: 'a click with a key held (the command key on a Mac) opens the viewer instead of letting the browser open the full-size picture in a new tab',
    find: 'if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;',
    replace: 'if (event.ctrlKey) return;'
  },
  {
    id: 'site-reveal-class',
    file: 'site/site.js',
    note: 'the sections of the page never fade in: the script adds a class the stylesheet does not know, so the cards stay invisible',
    find: 'e.target.classList.add(\'in\');',
    replace: 'e.target.classList.add(\'visible\');'
  },
  {
    id: 'config-api-trailing-slash',
    file: 'app/config.js',
    note: 'the base address of the API ends in a slash, so every call goes to a doubled slash: the app cannot log in and cannot save a workout',
    find: 'apiBaseUrl: \'https://xesync.intarynx.com/api\',',
    replace: 'apiBaseUrl: \'https://xesync.intarynx.com/api/\','
  },
  {
    id: 'config-capture-always-on',
    file: 'app/config.js',
    note: 'the recording of the sessions is left on in a normal build: every row is captured and uploaded to the server without the user asking for it',
    find: 'captureSession: false,',
    replace: 'captureSession: true,'
  },
  {
    id: 'debug-fake-connect-fails',
    file: 'app/debug.js',
    note: 'the debug build never connects to its imaginary rower: the fake connection always answers that it failed',
    find: 'onResult({ success: true }); }, 800);',
    replace: 'onResult({ success: false }); }, 800);'
  },
  {
    id: 'debug-fake-scan-no-name',
    file: 'app/debug.js',
    note: 'the rower of the debug build shows up in the list as a bare address with no name, so the list has nothing readable to tap',
    find: 'id: \'DE:BU:G0:00:01 Debug Rower\'',
    replace: 'id: \'DE:BU:G0:00:01\''
  },
  {
    id: 'debug-sim-tick-interval',
    file: 'app/debug_sim.js',
    note: 'the debug rower sends its frame every second instead of every half second, so the numbers on the screen are twice as old and the session looks frozen in between',
    find: 'var TICK_MS         = 500;',
    replace: 'var TICK_MS         = 1000;'
  },
  {
    id: 'debug-sim-spm-halved',
    file: 'app/debug_sim.js',
    note: 'the stroke rate is written in the frame without the factor two, so the app reads half of it: the cadence on screen is far too low',
    find: 'b[2] = Math.max(0, Math.round(p.spm * 2));   // SPM * 2 (matches parser\'s *0.5)',
    replace: 'b[2] = Math.max(0, Math.round(p.spm));   // SPM (the parser halves it)'
  },
  {
    id: 'debug-sim-distance-bytes-swapped',
    file: 'app/debug_sim.js',
    note: 'the distance is written in the frame the wrong way round, so the app reads a distance in the thousands of metres instead of the metres really rowed',
    find: 'u16(distance,           7, 6);',
    replace: 'u16(distance,           6, 7);'
  }
];
