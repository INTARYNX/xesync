'use strict';
// =====================================================================
// dev/sim/erg.js - the rower, as the phone sees it.
//
// An ergometer model produces the 20-byte FTMS frames the real machine
// sends: whole metres, whole seconds, at whatever interval the machine
// uses. On top of that, the ways a real session goes wrong: a stale
// first push, a duplicate frame, a frame that never arrives, a silence,
// a counter that resets, a truncated or oversized frame.
// =====================================================================

function encodeFrame(f) {
  const b = new Array(20).fill(0);
  const put = (hi, lo, v) => {
    v = Math.max(0, Math.round(v));
    b[hi] = Math.floor(v / 255);
    b[lo] = v % 255;
  };
  b[0] = 44;
  b[1] = 11;
  b[2] = Math.max(0, Math.round((f.spm || 0) * 2));
  put(4, 3, f.strokes || 0);
  put(6, 5, f.distance || 0);
  put(9, 8, f.pace || 0);
  put(11, 10, f.watts || 0);
  put(13, 12, f.cals || 0);
  b[16] = f.hr === undefined || f.hr === null ? 255 : f.hr;
  put(19, 18, f.elapsed || 0);
  return b;
}

// The default rower: 24 strokes a minute, 150 W, 3.3 m/s.
function steadyEffort(t) { return { spm: 24, watts: 150, speed: 3.3 }; }

// A rower who warms up, holds, sprints twice and cools down.
function intervalEffort(t) {
  if (t < 10) return { spm: 16 + t, watts: 60 + t * 6, speed: 1.6 + t * 0.12 };
  if (t < 40) return { spm: 24, watts: 150, speed: 3.3 };
  if (t < 55) return { spm: 30, watts: 230, speed: 4.2 };
  if (t < 75) return { spm: 24, watts: 150, speed: 3.3 };
  if (t < 90) return { spm: 32, watts: 260, speed: 4.5 };
  return { spm: 18, watts: 80, speed: 1.9 };
}

// A rower who stops: nothing moves, the machine still sends frames.
function restingEffort(t) { return { spm: 0, watts: 0, speed: 0 }; }

function ergSession(spec) {
  spec = spec || {};
  const intervalMs = spec.intervalMs || 1000;
  const effort = spec.effort || steadyEffort;
  const seconds = spec.seconds === undefined ? 60 : spec.seconds;
  const startAt = spec.startAt || 0;
  const frames = [];
  let distance = spec.startDistance || 0;
  let strokes = spec.startStrokes || 0;
  let cals = 0;
  let lastStrokeT = -1;
  for (let ms = 0; ms <= seconds * 1000; ms += intervalMs) {
    const t = ms / 1000;
    const e = effort(t);
    if (frames.length) {
      const prev = effort((ms - intervalMs) / 1000);
      distance += ((prev.speed + e.speed) / 2) * (intervalMs / 1000);
      cals += (e.watts * (intervalMs / 1000)) / 1000;
    }
    if (e.spm > 0) {
      const si = 60 / e.spm;
      if (lastStrokeT < 0) lastStrokeT = t;
      while (lastStrokeT + si <= t) { lastStrokeT += si; strokes++; }
    }
    const fields = {
      spm: e.spm,
      strokes: strokes,
      distance: Math.floor(distance),          // the machine counts whole metres
      pace: e.speed > 0 ? Math.round(500 / e.speed) : 0,
      watts: Math.round(e.watts),
      cals: Math.floor(cals),
      hr: spec.hr === undefined ? null : spec.hr,
      elapsed: Math.floor(t)                     // and whole seconds
    };
    const bytes = encodeFrame(fields);
    frames.push({ at: startAt + ms, fields: fields, bytes: bytes, csv: bytes.join(',') });
  }
  return frames;
}

// -- what goes wrong on a real machine ---------------------------------
function duplicate(frames, index) {
  const copy = Object.assign({}, frames[index], { duplicate: true });
  frames.splice(index + 1, 0, copy);
  return frames;
}

function dropFrames(frames, indexes) {
  const set = new Set(indexes);
  return frames.filter((f, i) => !set.has(i));
}

function silence(frames, fromMs, toMs) {
  return frames.filter((f) => f.at < fromMs || f.at > toMs);
}

function truncate(frames, index) {
  frames[index].bytes = frames[index].bytes.slice(0, 19);
  frames[index].csv = frames[index].bytes.join(',');
  return frames;
}

function extraBytes(frames, index) {
  frames[index].bytes = frames[index].bytes.concat([0, 0, 0, 0, 0]);
  frames[index].csv = frames[index].bytes.join(',');
  return frames;
}

// The machine's counter goes back to zero: a new piece of equipment, a
// reset mid-session. The app must not lose the distance already rowed.
function counterReset(frames, index) {
  const base = frames[index].fields.distance;
  for (let i = index; i < frames.length; i++) {
    const f = frames[i];
    f.fields = Object.assign({}, f.fields, {
      distance: Math.max(0, f.fields.distance - base),
      strokes: Math.max(0, f.fields.strokes - frames[index].fields.strokes)
    });
    f.bytes = encodeFrame(f.fields);
    f.csv = f.bytes.join(',');
  }
  return frames;
}

// The first push after subscribing: the machine's last reading, held
// from whenever it was last used.
function staleFirstFrame(frames, opts) {
  const stale = {
    at: frames[0].at - 300,
    fields: Object.assign({}, frames[0].fields, {
      spm: (opts && opts.spm) || 26,
      watts: (opts && opts.watts) || 140,
      distance: (opts && opts.distance) || 420,
      strokes: (opts && opts.strokes) || 180,
      elapsed: (opts && opts.elapsed) || 900
    })
  };
  stale.bytes = encodeFrame(stale.fields);
  stale.csv = stale.bytes.join(',');
  stale.stale = true;
  return [stale].concat(frames);
}

module.exports = {
  encodeFrame, ergSession, steadyEffort, intervalEffort, restingEffort,
  duplicate, dropFrames, silence, truncate, extraBytes, counterReset, staleFirstFrame
};
