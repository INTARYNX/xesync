'use strict';
// =====================================================================
// dev/sim/mutants/session.js - defects in the session layer:
// ftms_integration.js, controller.js, state.js, splits.js.
//
// Each entry is one realistic mistake a developer could make, and what a
// rower would see because of it. 'find' is an exact substring of the
// file on disk, occurring exactly once; 'replace' is the defective text.
// =====================================================================

module.exports = [
  {
    id: 'ftms-multibyte-256',
    file: 'app/ftms_integration.js',
    note: 'the multi-byte fields of the FTMS frame are decoded with a 256 base instead of the hardware 255, so distance, strokes and calories read slightly wrong and drift further the longer the row goes',
    find: 'b[f.hi] * 255 + b[f.lo]',
    replace: 'b[f.hi] * 256 + b[f.lo]'
  },
  {
    id: 'ftms-rolling-pace-km',
    file: 'app/ftms_integration.js',
    note: 'the rolling pace is worked out per kilometre instead of per 500 m, so the pace on screen and the pace stored with every sample read twice as slow as the rower is going',
    find: 'var averagePace = (dTime / dDist) * 500;',
    replace: 'var averagePace = (dTime / dDist) * 1000;'
  },
  {
    id: 'ftms-reset-offset-offbyone',
    file: 'app/ftms_integration.js',
    note: 'the erg counter reset is spotted with <= instead of <, so every frame where the distance did not move adds the counter once more and the distance runs away while the rower is not moving',
    find: 'if (p.distance < session.rawDist)    session.distOffset   += session.rawDist;',
    replace: 'if (p.distance <= session.rawDist)   session.distOffset   += session.rawDist;'
  },
  {
    id: 'ftms-baseline-offset',
    file: 'app/ftms_integration.js',
    note: 'a new session starts from the distance the rower had already rowed on the erg instead of zero, so the distance counter is already ahead when the first stroke lands',
    find: 'session.distOffset   = -lastPacket.distance;',
    replace: 'session.distOffset   = 0;'
  },
  {
    id: 'ftms-pause-never-resumes',
    file: 'app/ftms_integration.js',
    note: 'a paused session never comes back: the PAUSED dialog stays on screen and the session clock stays frozen even though the rower has started rowing again',
    find: "if (phase === 'IDLE' || phase === 'PAUSED') {",
    replace: "if (phase === 'IDLE') {"
  },
  {
    id: 'controller-can-start-always',
    file: 'app/controller.js',
    note: 'the session starts on the first stroke even before the rower has chosen a way to row, so the run they get is a mode they never picked and the hint to stop rowing never appears',
    find: "return ui.screen === 'ready' && ui.connected && modeChosen;",
    replace: 'return true;'
  },
  {
    id: 'controller-autoconnect-guard',
    file: 'app/controller.js',
    note: 'the app still connects to the rower it remembers even after the user has tapped a different one in the list, so the wrong machine is used',
    find: 'if (match && ui.scanning) { autoConnectTried = true; doConnect(match); }',
    replace: 'if (match) { autoConnectTried = true; doConnect(match); }'
  },
  {
    id: 'controller-score-delete-inverted',
    file: 'app/controller.js',
    note: 'the score is thrown away when the game is on and kept when it is off, so the session card shows no score in the mode that is supposed to have one',
    find: 'if (!gameFeatures().score) delete runSummary.score;',
    replace: 'if (gameFeatures().score) delete runSummary.score;'
  },
  {
    id: 'controller-splits-duration-arg',
    file: 'app/controller.js',
    note: 'the splits table is built from the distance instead of the duration, so the rows come out with the wrong times and the wrong paces',
    find: 'payload.splitsTable = Splits.computeSplitsTable(session.samples, payload.summary.duration);',
    replace: 'payload.splitsTable = Splits.computeSplitsTable(session.samples, payload.summary.distance);'
  },
  {
    id: 'controller-sprint-best-inverted',
    file: 'app/controller.js',
    note: 'the slowest sprint is kept as the personal best, so a rower never sees a new best time as a best and the recap tells them the opposite',
    find: 'if (prevBest == null || elapsedS < prevBest) {',
    replace: 'if (prevBest == null || elapsedS > prevBest) {'
  },
  {
    id: 'splits-pace-per-km',
    file: 'app/splits.js',
    note: 'the pace of every row is worked out per kilometre in a table that reads per 500 m, so every pace in the splits table is twice as slow as the rower really was',
    find: 'var pace    = (distance != null && distance > 0) ? (500 * durationS / distance) : null;',
    replace: 'var pace    = (distance != null && distance > 0) ? (1000 * durationS / distance) : null;'
  },
  {
    id: 'splits-cadence-swapped',
    file: 'app/splits.js',
    note: 'the cadence divides the wrong way round, so the strokes per minute in the splits table are not the rate the rower held',
    find: 'var cadence = (strokes  != null && durationS > 0) ? (60 * strokes / durationS)  : null;',
    replace: 'var cadence = (strokes  != null && durationS > 0) ? (60 * durationS / strokes)  : null;'
  },
  {
    id: 'splits-split-size-offbyone',
    file: 'app/splits.js',
    note: 'a session of exactly 5000 m gets 1000 m rows instead of 500 m rows, so the split size changes right at the boundary',
    find: 'if (totalDistance <= SPLIT_TABLE[i].maxDistance) return SPLIT_TABLE[i].splitMeters;',
    replace: 'if (totalDistance < SPLIT_TABLE[i].maxDistance) return SPLIT_TABLE[i].splitMeters;'
  },
  {
    id: 'state-ready-screen-id',
    file: 'app/state.js',
    note: 'the screen that waits for the first stroke is never shown: the rowing screen takes its place and the card with the ways to row stays hidden',
    find: "ready:      'screen-ready',",
    replace: "ready:      'screen-rowing',"
  },
  {
    id: 'state-reconnect-overlay-id',
    file: 'app/state.js',
    note: 'the RECONNECTING overlay never appears when the link to the rower drops, so the rower is not told that the app is trying to get the rower back',
    find: "reconnect:       'reconnect-overlay'",
    replace: "reconnect:       'reconnect'"
  }
];
