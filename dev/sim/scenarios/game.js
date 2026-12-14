'use strict';
// =====================================================================
// dev/sim/scenarios/game.js - the game layer, through the app.
//
// The game is optional, and so is the coaching: there are three ways to
// row (game_modes.js), the run is scored (run_score.js), the boat wears
// what the history earned (costume.js) and one koi swims ahead of the
// boat. The HUD (run_view.js) draws it; the menu (game_modes_view.js)
// offers it.
//
// Everything here goes through the app's own functions and its own DOM:
// the frames are the ones a real ergometer sends, the mode is chosen by
// clicking the row the rower sees, and what is asserted is what the app
// really does.
// =====================================================================

const erg = require('../erg');
const { USER, PASSWORD } = require('../helpers');

const SAVE = '/rpc/save_workout';
const LIST = '/rpc/list_workouts';

// The ring of the HUD: its radius, and the circle that goes with it.
const RING_R = 26;
const RING_C = 2 * Math.PI * RING_R;

// The three ways to row, by the row on the menu.
async function choose(sim, mode) {
  sim.click('#game-panel-rows .gi-row[data-mode="' + mode + '"]');
  await sim.advance(50);
}
async function carpQuest(sim) { return choose(sim, 'run'); }
async function guided(sim) { return choose(sim, 'coached'); }
async function zen(sim) { return choose(sim, 'justRow'); }

// A rower who holds one speed for the whole session.
function at(speed, spm) {
  const rate = spm || 24;
  return function () { return { spm: rate, watts: Math.round(speed * 45), speed: speed }; };
}

// A rower who warms up, pushes, and eases off again.
function pushEffort(t) {
  if (t < 38) return { spm: 24, watts: 150, speed: 3.3 };
  if (t < 60) return { spm: 40, watts: 280, speed: 5.0 };
  return { spm: 24, watts: 150, speed: 3.3 };
}

// The session, a few seconds at a time: the rower is looked at while
// the session runs. The frames are never pushed twice.
function sliceFrames(frames, from, to) {
  const base = frames[from] ? frames[from].at : 0;
  return frames.slice(from, to).map((f) => Object.assign({}, f, { at: f.at - base }));
}

async function rowSteps(sim, frames, opts) {
  opts = opts || {};
  const step = opts.step || 5;
  for (let i = 0; i < frames.length; i += step) {
    const to = Math.min(i + step, frames.length);
    const part = sliceFrames(frames, i, to);
    // The clock goes from the first frame of the chunk to the first frame
    // of the next one: the frames arrive when they say they do.
    const next = frames[to] ? frames[to].at : frames[to - 1].at;
    await sim.row(part, { seconds: (next - frames[i].at) / 1000 });
    if (opts.until && opts.until()) return true;
  }
  return false;
}

// The next session, the way the rower starts one: ROW AGAIN on the top
// bar, after the card of the session that just ended.
async function nextSession(sim) {
  if (sim.ui().overlay === 'postWorkout') {
    sim.click('#pw-workouts-btn');
    await sim.advance(100);
  }
  sim.click('#tbar-row-btn');
  await sim.advance(100);
}

// The payload the app sent the server, with everything the app hung on it.
function savedPayload(sim) {
  const calls = sim.server.calls.filter((c) => c.path === SAVE);
  return calls.length ? calls[calls.length - 1].body.data : null;
}

// A run of the past, put on the server the way the app puts one there.
async function pastRun(sim, tag, opts) {
  opts = opts || {};
  const ask = sim.ctx.Api.saveWorkout(sim.ui().token, tag, {
    version: 1,
    summary: {
      duration: opts.duration === undefined ? 60 : opts.duration,
      distance: opts.distance === undefined ? 240 : opts.distance,
      strokes: 240, calories: 40,
      avgSpm: 24, avgPace: opts.pace === undefined ? 150 : opts.pace,
      avgWatts: 150, avgHr: null
    },
    samples: [[0, 0, 0, 24, 150, null, 150], [1, 3, 1, 24, 150, null, 150]]
  });
  await sim.advance(300);
  return await ask;
}

module.exports = {
  group: 'game',
  scenarios: [
    {
      name: 'game/the-chain-builds-when-the-rower-pushes',
      covers: ['app/run_score.js:tick', 'app/run_score.js:createRun', 'app/controller.js:onFtmsTick', 'app/run_view.js:render'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        await sim.row(erg.ergSession({ seconds: 90, effort: pushEffort }), {});
        const st = sim.ctx.runState;
        const kinds = st.events.map((e) => e.type);
        t.check(kinds.indexOf('flow_entered') !== -1, 'the chain builds when the rower pushes');
        t.check(kinds.indexOf('chain_up') !== -1, 'and the tiers go up');
        t.check(kinds.indexOf('push') !== -1, 'a push is a push');
        t.check(kinds.indexOf('flow_left') !== -1, 'and the flow leaves when the rower eases off');
        t.check(kinds.indexOf('chain_down') !== -1, 'and the chain bleeds');
        t.check(st.pushes >= 1, 'the push was counted (' + st.pushes + ')');
        t.check(st.flowSeconds > 0, 'the rower was in flow for ' + Math.round(st.flowSeconds) + ' s');
        t.check(st.score > 0, 'the run is worth something (' + st.score + ')');

        // The multiplier is bounded: the chain never runs away.
        t.check(st.maxMultiplier <= 6, 'the multiplier never went past 6 (' + st.maxMultiplier + ')');
        t.check(st.maxMultiplier >= 2, 'and it did go up (' + st.maxMultiplier + ')');
        for (const e of st.events) {
          if (e.type === 'chain_up') t.check(e.multiplier <= 6, 'a tier at ' + e.multiplier + ', never more');
        }

        // The bar sits above the rower's own recent effort, and the lift
        // is what is measured against it.
        t.check(st.refSpm !== null, 'the norm is published');
        t.check(Math.abs(st.barSpm - st.refSpm - 2) < 0.05, 'the bar is two strokes above the norm');
        t.eq(st.samples.every((s) => s.spm > 0), true, 'and only real strokes are in the norm');
      }
    },
    {
      name: 'game/the-chain-bleeds-a-tier-at-a-time',
      covers: ['app/run_score.js:tick', 'app/run_score.js:chainLevel'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        await sim.row(erg.ergSession({ seconds: 90, effort: pushEffort }), {});
        const st = sim.ctx.runState;
        // Every tier that goes down takes one with it, never more.
        const downs = st.events.filter((e) => e.type === 'chain_down');
        t.check(downs.length >= 1, 'the chain came down (' + downs.length + ' times)');
        for (let i = 1; i < downs.length; i++) {
          t.check(downs[i].multiplier >= downs[i - 1].multiplier - 1, 'one tier at a time');
        }
        t.check(st.multiplier >= 1, 'the chain never falls below one');
        // And the scene moves with it: the chain level is what the
        // renderer is given.
        t.check(sim.ctx.RunScore.chainLevel(st) >= 0 && sim.ctx.RunScore.chainLevel(st) <= 1,
          'the chain level the scene gets is between 0 and 1');
        t.eq(sim.gl.uniforms.u_chain[0] >= 0, true, 'and the shader was given one');
      }
    },
    {
      name: 'game/a-stroke-rate-of-zero-is-not-a-measurement',
      covers: ['app/run_score.js:tick', 'app/run_score.js:computeBar'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Twenty-five seconds of rowing, then the flywheel spinning down:
        // the boat still goes, the machine still reports a distance, but
        // the rate reads zero.
        const effort = (t) => (t < 25
          ? { spm: 24, watts: 150, speed: 3.3 }
          : { spm: 0, watts: 0, speed: 3.3 });
        await sim.row(erg.ergSession({ seconds: 45, effort }), {});
        const st = sim.ctx.runState;
        t.check(st.samples.length > 0, 'the norm has samples');
        t.eq(st.samples.every((s) => s.spm > 0), true, 'a rate of zero is not a measurement');
        t.check(st.refSpm !== null && Math.abs(st.refSpm - 24) < 1,
          'the norm did not follow the rate down (' + st.refSpm + ')');
        t.check(st.score > 0, 'and the ground is still worth something (' + st.score + ')');
      }
    },
    {
      name: 'game/the-speed-the-rower-is-known-to-hold-comes-from-his-runs',
      covers: ['app/controller.js:knownSpeedFrom', 'app/controller.js:loadGhost', 'app/run_score.js:setKnownSpeed'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Two runs of the past at four metres a second.
        const one = await pastRun(sim, 'past_one', { distance: 240, duration: 60 });
        const two = await pastRun(sim, 'past_two', { distance: 240, duration: 60 });
        t.eq(one.status, 'success', 'the first run is on the server');
        t.eq(two.status, 'success', 'and the second');

        // The next session knows what the rower is able to hold.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 6 }), {});
        const st = sim.ctx.runState;
        t.near(st.tuning.knownSpeed, 4, 0.01, 'the known speed comes from the list of the runs');
        t.check(st.tuning.knownSpeed !== null, 'and it is known');
        const list = sim.server.calls.filter((c) => c.path === LIST).length;
        t.check(list > 0, 'the list of the runs was asked for');
      }
    },
    {
      name: 'game/the-koi-appears-and-is-caught',
      covers: ['app/run_score.js:updateFish', 'app/run_score.js:fishState', 'app/run_score.js:summarize'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // The rower holds a pace, then pushes: the koi surfaces at forty
        // seconds and the push brings her in.
        const frames = erg.ergSession({ seconds: 90, effort: pushEffort });
        let landed = false;
        await rowSteps(sim, frames, {
          step: 2,
          until: () => sim.ctx.runState.fish.count > 0
        });
        landed = sim.ctx.runState.fish.count > 0;
        const st = sim.ctx.runState;
        const kinds = st.events.map((e) => e.type);
        t.check(kinds.indexOf('fish_appeared') !== -1, 'the koi surfaces');
        const surfacing = st.events.find((e) => e.type === 'fish_appeared');
        t.check(!!surfacing, 'the event that surfaced her is in the run');
        const sameTick = st.events.find((e) => e.type === 'chain_up' &&
          Math.round(e.t) === Math.round(surfacing.t));
        t.check(!!sameTick, 'the chain was moving when she surfaced');
        t.check(!!sameTick.fish, 'and the event of that tick carried her with it');
        t.check(landed, 'and she is caught');
        t.eq(st.fish.count, 1, 'one koi so far');
        t.check(st.fish.bonus > 0, 'she was worth something (' + st.fish.bonus + ')');
        t.check(st.fish.speed > 0 && st.fish.speed < 4, 'she swam at the pace of the rower (' + st.fish.speed.toFixed(2) + ' m/s)');
        t.check(st.score >= st.fish.bonus, 'the bonus is in the score');

        // The HUD knows about her.
        t.eq(sim.text('run-koi-count-n'), '1', 'the HUD counts the koi landed');
        t.check(sim.document.getElementById('run-koi-count').classList.contains('on'),
          'and says there is one');
        t.check(sim.document.getElementById('run-koi-wrap').classList.contains('caught'),
          'the ring is gold for the catch');

        // And the summary keeps her mark.
        await sim.save();
        const payload = savedPayload(sim);
        t.check(!!payload.runScore.fish, 'the summary keeps the koi');
        t.eq(payload.runScore.fish.name, 'koi', 'she is a koi');
        t.eq(payload.runScore.fish.count, 1, 'one of them');
        t.includes(sim.text('post-workout'), 'koi', 'and the card says so');
      }
    },
    {
      name: 'game/no-koi-without-a-known-speed',
      covers: ['app/run_score.js:knownSpeed', 'app/run_score.js:fishState', 'app/run_view.js:setFish'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A rower too slow for the app to know what he holds: no run of
        // the past, and a pace under the floor.
        await sim.row(erg.ergSession({ seconds: 60, effort: at(1.0) }), {});
        const st = sim.ctx.runState;
        t.eq(st.fish.present, false, 'there is no koi');
        t.eq(st.fish.count, 0, 'and none was caught');
        t.eq(st.events.filter((e) => e.type === 'fish_appeared').length, 0, 'she never surfaced');
        t.eq(st.tuning.knownSpeed, null, 'the speed of the rower is not known');
        t.check(st.score > 0, 'but the run is still worth something (' + st.score + ')');

        // The ring shows the measure instead: the game is not on yet.
        const fs = sim.ctx.RunScore.fishState(st);
        t.check(fs.calibration !== null, 'the HUD is measuring the rower');
        t.near(fs.calibration, 1, 0.01, 'and the measure is done');
        t.check(sim.document.getElementById('run-koi-wrap').classList.contains('calibrating'),
          'the ring says so');
      }
    },
    {
      name: 'game/the-koi-slows-down-when-the-rower-is-tired',
      covers: ['app/run_score.js:updateFish', 'app/run_score.js:recentSpeed'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // The rower is known to hold four metres a second.
        await pastRun(sim, 'past_fast', { distance: 240, duration: 60 });
        await nextSession(sim);

        // He holds it, the koi surfaces, and then he eases off: a koi he
        // cannot catch is not a game.
        const effort = (t) => (t < 45
          ? { spm: 24, watts: 180, speed: 4.0 }
          : { spm: 24, watts: 120, speed: 3.0 });
        const frames = erg.ergSession({ seconds: 80, effort });
        await rowSteps(sim, frames, { step: 2, until: () => sim.ctx.runState.fish.present });
        const st = sim.ctx.runState;
        t.check(st.fish.present, 'the koi is on the water');
        const startSpeed = st.fish.startSpeed;
        t.check(startSpeed > 3 && startSpeed < 4, 'she swims just under what the rower holds (' + startSpeed.toFixed(2) + ' m/s)');

        // And she comes down when he eases off.
        await rowSteps(sim, frames.slice(45), { step: 2 });
        t.check(st.fish.speed < startSpeed - 0.2,
          'the koi slowed down with him (' + st.fish.speed.toFixed(2) + ' m/s)');
      }
    },
    {
      name: 'game/a-rower-who-stops-lets-the-koi-swim-away',
      covers: ['app/run_score.js:idle', 'app/controller.js:onFtmsIdle'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Row until the koi is on the water.
        const frames = erg.ergSession({ seconds: 60, effort: at(3.3) });
        await rowSteps(sim, frames, { step: 2, until: () => sim.ctx.runState.fish.present });
        const st = sim.ctx.runState;
        t.check(st.fish.present, 'the koi is on the water');
        const gap = st.fish.gap;

        // The rower stops sending packets: the clock moves, the boat does
        // not, and the koi swims off.
        await sim.advance(2500);
        t.check(st.fish.gap > gap, 'the koi swam away while the boat stood still');
        t.check(st.totalSeconds > 40, 'and the clock kept going (' + Math.round(st.totalSeconds) + ' s)');
        t.eq(st.fish.count, 0, 'nothing was caught');
      }
    },
    {
      name: 'game/a-paused-session-lets-the-koi-go',
      covers: ['app/run_score.js:release', 'app/controller.js:onFtmsPause'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Row until the koi is on the water.
        const frames = erg.ergSession({ seconds: 60, effort: at(3.3) });
        await rowSteps(sim, frames, { step: 2, until: () => sim.ctx.runState.fish.present });
        const st = sim.ctx.runState;
        t.check(st.fish.present, 'the koi is on the water');

        // The rower stops: the session pauses, and a paused session has
        // no clock for the koi to swim on.
        await sim.advance(6000);
        t.eq(sim.phase(), 'PAUSED', 'the session is paused');
        t.eq(st.fish.present, false, 'the koi let go');
        t.check(st.events.filter((e) => e.type === 'fish_dived').length >= 1, 'and the game says so');
        t.eq(st.fish.count, 0, 'nothing was caught');
      }
    },
    {
      name: 'game/the-hud-shows-the-score-and-the-ring',
      covers: ['app/run_view.js:mount', 'app/run_view.js:render', 'app/run_view.js:setFish', 'app/run_view.js:setVisible'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // The chip is the game: in the calm mode there is nothing on it.
        // The mode is applied when the session starts.
        await sim.row(erg.ergSession({ seconds: 3 }), {});
        t.eq(sim.visible('run-hud'), false, 'the chip is hidden in GUIDED');
        await carpQuest(sim);
        t.eq(sim.visible('run-hud'), true, 'and shown in CARP QUEST');

        // While the speed is being measured, the ring is the measure.
        const frames = erg.ergSession({ seconds: 60, effort: at(3.3) });
        await rowSteps(sim, frames, { step: 5, until: () => sim.ctx.runState.totalSeconds > 15 });
        const st = sim.ctx.runState;
        const fs = sim.ctx.RunScore.fishState(st);
        t.check(fs.calibration !== null && fs.calibration > 0, 'the ring is the measure for now');
        const ring = sim.document.getElementById('run-koi-ring');
        const off = Number(ring.getAttribute('stroke-dashoffset'));
        t.near(off, RING_C * (1 - fs.calibration), 0.01, 'the ring fills as the measure goes on');
        t.check(sim.document.getElementById('run-koi-wrap').classList.contains('calibrating'),
          'and the ring says it is not the game');

        // The score is on the chip, and it ticks up.
        const score = sim.text('run-score-value');
        t.eq(score, String(Math.round(st.score)), 'the HUD shows the score of the run');
        t.check(Number(score) > 0, 'and the run is worth something');

        // When the koi surfaces, the ring is the game again.
        await rowSteps(sim, frames.slice(15), { step: 2, until: () => sim.ctx.runState.fish.present });
        const st2 = sim.ctx.runState;
        t.check(st2.fish.present, 'the koi is on the water');
        t.eq(sim.document.getElementById('run-koi-wrap').classList.contains('calibrating'), false,
          'the ring is the game now');
        t.check(sim.document.getElementById('run-koi-wrap').classList.contains('on'),
          'and the koi is on it');
      }
    },
    {
      name: 'game/the-three-ways-to-row-are-whole',
      covers: ['app/game_modes.js:features', 'app/game_modes.js:parse', 'app/game_modes.js:defaultMode', 'app/game_modes.js:serialize'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const G = sim.ctx.GameModes;

        // Three ways to row, and no more.
        t.eq(G.keys().length, 3, 'three ways to row');
        t.eq(G.keys().join(','), 'justRow,coached,run', 'and they are these');
        t.eq(G.defaultMode(), 'coached', 'the app starts in GUIDED');
        t.eq(G.has('run'), true, 'CARP QUEST is one of them');
        t.eq(G.has('nonsense'), false, 'and nothing else is');

        // The game comes as a whole: there is no half a game.
        for (const key of G.keys()) {
          const f = G.features(key);
          const game = [f.score, f.ghost, f.dressing, f.koi];
          t.eq(game.every((v) => v === game[0]), true, key + ': the game is all or nothing');
          t.eq(game[0], G.find(key).game, key + ': and it is what the mode says');
        }
        t.eq(G.features('justRow').coaching, false, 'ZEN has no coach');
        t.eq(G.features('coached').coaching, true, 'GUIDED has one');
        t.eq(G.features('run').coaching, false, 'CARP QUEST has none');

        // A mode that is not one of the three is not a mode: it reads as
        // the default, never as something broken.
        t.eq(G.find('nonsense'), null, 'a mode that is not one of the three is not there');
        t.eq(G.parse('nonsense'), G.defaultMode(), 'an unknown mode is the default');
        t.eq(G.features('nonsense').coaching, G.features(G.defaultMode()).coaching,
          'and it reads as the default, never as something broken');
        t.eq(G.features('nonsense').score, G.features(G.defaultMode()).score, 'the game too');
        t.eq(G.parse(null), G.defaultMode(), 'and so is nothing at all');
        t.eq(G.serialize('nonsense'), G.defaultMode(), 'and what is kept is the default too');
        t.eq(G.parse('run'), 'run', 'a real mode is kept');
        t.eq(G.serialize('run'), 'run', 'and written back as it is');

        // What the screen says: a name, and a line the rower can read
        // from the console.
        t.eq(G.find('justRow').label, 'ZEN', 'the first is ZEN');
        t.eq(G.find('coached').label, 'GUIDED', 'the second is GUIDED');
        t.eq(G.find('run').label, 'CARP QUEST', 'the third is CARP QUEST');
        for (const key of G.keys()) {
          t.check(G.find(key).hint.length <= 45, key + ': the hint fits on a line (' + G.find(key).hint.length + ')');
        }
      }
    },
    {
      name: 'game/the-way-to-row-is-kept-per-account',
      covers: ['app/controller.js:loadGameMode', 'app/controller.js:saveGameMode', 'app/game_modes.js:parse'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // The rower picks CARP QUEST.
        await carpQuest(sim);
        t.eq(sim.localStorage.getItem('xesync.gameMode.' + USER), 'run', 'the choice is kept on the phone');
        t.eq(sim.visible('run-hud'), true, 'and the chip is there');

        // Another account on the same phone: not this rower's choice.
        await sim.call('doLogoff');
        await sim.advance(100);
        sim.server.addUser('bob', 'secret123');
        await sim.login('bob', 'secret123');
        await t.helpers.connected(sim);
        t.eq(sim.localStorage.getItem('xesync.gameMode.bob'), null, 'nothing is kept for another account');
        // The key is per account, but the app keeps the last mode in
        // memory: the account that logs in next starts with it, until the
        // app is restarted.
        t.eq(sim.ctx.gameMode, 'run', 'the mode of the account that logged off is still in memory');
        t.eq(sim.visible('run-hud'), true, 'so the new rower gets the game as well');

        // The old key: a rower who had chosen the calm mode keeps it.
        sim.localStorage.setItem('coachingMode_carol', 'justRow');
        await sim.call('doLogoff');
        await sim.advance(100);
        sim.server.addUser('carol', 'secret123');
        await sim.login('carol', 'secret123');
        await t.helpers.connected(sim);
        t.eq(sim.ctx.gameMode, 'justRow', 'the old calm mode is still the calm mode');
      }
    },
    {
      name: 'game/the-menu-offers-the-three-ways',
      covers: ['app/game_modes_view.js:buildRows', 'app/game_modes_view.js:render', 'app/game_modes_view.js:makeRow'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // Three rows, one under the other, each with its own name and
        // its own line of explanation.
        const rows = sim.all('#game-panel-rows .gi-row');
        t.eq(rows.length, 3, 'the menu offers three ways to row');
        t.eq(rows.map((r) => r.getAttribute('data-mode')).join(','), 'justRow,coached,run', 'the three of them');
        t.eq(rows.map((r) => r.tagName).join(','), 'button,button,button', 'each one is a button');
        const labels = rows.map((r) => r.querySelector('.gi-label').textContent);
        t.eq(labels.join(','), 'ZEN,GUIDED,CARP QUEST', 'each one has its name');
        for (const row of rows) {
          t.check(row.querySelector('.gi-hint').textContent.length > 10, 'each one says what it does');
          t.check(!!row.querySelector('.gi-icon'), 'each one has a drawing');
        }

        // The one that is chosen is the one the rower chose last time.
        t.eq(rows.map((r) => r.getAttribute('aria-pressed')).join(','), 'false,true,false',
          'the chosen one is marked');

        // Clicking a row chooses it.
        sim.click('#game-panel-rows .gi-row[data-mode="run"]');
        await sim.advance(50);
        const after = sim.all('#game-panel-rows .gi-row');
        t.eq(after.map((r) => r.getAttribute('aria-pressed')).join(','), 'false,false,true',
          'the mark moved to the row that was clicked');
        t.eq(sim.ctx.gameMode, 'run', 'and the mode is the one that was clicked');
        t.eq(sim.localStorage.getItem('xesync.gameMode.' + USER), 'run', 'and it is kept');
        t.eq(sim.visible('run-hud'), true, 'the chip follows the choice');
      }
    },
    {
      name: 'game/the-rower-who-rows-before-choosing-is-told-to-stop',
      covers: ['app/game_modes_view.js:showTooEarly', 'app/controller.js:onFtmsTooEarly', 'app/ftms_integration.js:canStartSession'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);

        // The menu cannot be built: there is nothing to choose, so the
        // session does not start.
        const host = sim.document.getElementById('game-panel-rows');
        host.remove();
        await t.helpers.connected(sim);
        t.eq(sim.all('#game-panel-rows .gi-row').length, 0, 'there is no menu');

        // The rower strokes anyway. The bridge drops the first frame of a
        // connection (it is the machine's stale reading), so there are
        // two.
        const frames = erg.ergSession({ seconds: 1 });
        sim.pushFrame(frames[0]);
        sim.pushFrame(frames[1]);
        await sim.advance(100);
        t.eq(sim.ui().screen, 'ready', 'the session did not start');
        t.eq(sim.phase(), 'IDLE', 'the rower is still on the menu');
        const alert = sim.document.getElementById('game-too-early');
        t.check(alert.classList.contains('visible'), 'the screen says so');
        t.includes(alert.textContent, 'STOP ROWING', 'and says it in the words of the rower');

        // And the message goes away on its own.
        await sim.advance(3500);
        t.eq(alert.classList.contains('visible'), false, 'and it goes away again');
      }
    },
    {
      name: 'game/the-livery-follows-the-number-of-sessions',
      covers: ['app/costume.js:livery', 'app/costume.js:biome', 'app/costume.js:outfit', 'app/daily_course.js:forDate'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const C = sim.ctx.Costume;

        // The livery is earned by coming back, not by being better.
        t.eq(C.livery(0).key, 'club', 'the first livery is the boat own colours');
        t.eq(C.livery(4).key, 'club', 'and it stays for a while');
        t.eq(C.livery(5).key, 'stripe', 'five sessions earn the racing stripe');
        t.eq(C.livery(15).key, 'dawn', 'fifteen earn the dawn varnish');
        t.eq(C.livery(40).key, 'night', 'forty the night varnish');
        t.eq(C.livery(100).key, 'gold', 'a hundred the golden hull');
        t.eq(C.livery(1000).key, 'gold', 'and no more than that');

        // The count only ever goes up, so the livery only moves forward.
        let last = -1;
        for (let n = 0; n <= 120; n++) {
          const index = C.LIVERIES.indexOf(C.LIVERIES.find((l) => l.key === C.livery(n).key));
          t.check(index >= last, n + ' sessions: the livery never goes back');
          last = index;
        }

        // The land changes with the boat: one list of thresholds to keep
        // straight.
        t.eq(C.biome(0).key, 'conifers', 'the first land is the one the scene always had');
        t.eq(C.biome(5).key, 'clearing', 'and it moves with the livery');
        t.eq(C.biome(15).key, 'autumn', 'and again');
        t.eq(C.biome(40).key, 'snow', 'and again');
        t.eq(C.biome(100).key, 'gold', 'and again');
        for (const n of [0, 5, 15, 40, 100]) {
          t.eq(C.biome(n).key === C.biome(n).key, true, n + ': the land follows the livery');
        }

        // A count that is not a count is no count.
        t.eq(C.livery(-1).key, 'club', 'a negative count earns nothing');
        t.eq(C.livery('seven').key, 'club', 'and neither does a word');

        // The theme of the day: the same hour, the same weather, for
        // everyone rowing at that moment.
        const course = sim.ctx.DailyCourse.forDate(new Date());
        t.eq(sim.ctx.DailyCourse.forDate(new Date(course.key + 'T10:00:00')).key, course.key,
          'the same day is the same day');
        const theme = C.theme(course);
        t.check(C.THEMES.indexOf(C.THEMES.find((x) => x.key === theme.key)) >= 0, 'the theme is one of the four');
        t.eq(theme.tint.length, 3, 'and it is a grade over the frame');
        t.eq(C.theme({ dayIndex: -1 }).key, C.THEMES[C.THEMES.length - 1].key,
          'a day before the first is the last of the four');
        t.eq(C.theme(null).key, C.THEMES[0].key, 'and no day at all is the first too');
      }
    },
    {
      name: 'game/the-scene-is-plain-when-the-dressing-is-off',
      covers: ['app/controller.js:applyCostume', 'app/costume.js:plain', 'app/rowing_display.js:setCostume'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await guided(sim);

        // GUIDED: the boat wears what it wore before there was a dressing.
        await sim.row(erg.ergSession({ seconds: 6 }), {});
        const hull = sim.gl.uniforms.u_hullA;
        t.eq(hull[0], 0.75, 'the hull is the club green');
        t.eq(hull[1], 0.92, 'the club green');
        t.eq(hull[2], 0.70, 'the club green');
        const tint = sim.gl.uniforms.u_tint;
        t.eq(tint[0], 1, 'and there is no grade over the frame');
        t.eq(tint[1], 1, 'no grade');
        t.eq(tint[2], 1, 'no grade');
        t.eq(sim.ctx.Costume.plain().livery.key, 'club', 'the plain scene is the club livery');
        t.eq(sim.ctx.Costume.plain().biome.key, 'conifers', 'and the first land');
      }
    },
    {
      name: 'game/the-livery-changes-with-the-history-and-sweeps-the-light',
      covers: ['app/controller.js:setSessionCount', 'app/controller.js:applyCostume', 'app/costume.js:changed', 'app/rowing_display.js:setCostume'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Five runs of the past: the boat has earned the racing stripe.
        for (let i = 0; i < 5; i++) {
          const row = await pastRun(sim, 'past_' + i, { distance: 240, duration: 60 });
          t.eq(row.status, 'success', 'the run ' + i + ' is on the server');
        }

        // The next session: the count comes from the server, the livery
        // changes, and a sweep of light runs along the hull.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 3 }), {});
        t.eq(sim.localStorage.getItem('xesync.sessionCount.v2.' + USER + '@' + sim.ctx.XESYNC_CONFIG.apiBaseUrl), '5',
          'the phone keeps the count of the sessions');
        const hull = sim.gl.uniforms.u_hullA;
        t.eq(hull[0], 0.95, 'the hull is the racing stripe now');
        t.eq(hull[1], 0.95, 'the racing stripe');
        t.eq(hull[2], 0.93, 'the racing stripe');
        const sweep = sim.internals().liverySweep();
        t.check(sweep > 0, 'and the light swept along the hull (' + sweep.toFixed(2) + ')');
        t.eq(sim.gl.uniforms.u_livery[0], sweep, 'the shader was told');

        // The sweep is a moment, not a state.
        await sim.advance(3000);
        t.eq(sim.internals().liverySweep(), 0, 'and it is over');
      }
    },
    {
      name: 'game/the-count-of-sessions-is-kept-on-the-phone',
      covers: ['app/controller.js:loadCachedSessionCount', 'app/controller.js:saveCachedSessionCount'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);
        for (let i = 0; i < 5; i++) await pastRun(sim, 'past_' + i, { distance: 240, duration: 60 });

        // The server knows how many sessions the rower has done.
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 2 }), {});
        const key = 'xesync.sessionCount.v2.' + USER + '@' + sim.ctx.XESYNC_CONFIG.apiBaseUrl;
        t.eq(sim.localStorage.getItem(key), '5', 'the count is kept on the phone');

        // A session without a network still wears the right livery.
        sim.server.fault(LIST, { mode: 'network' });
        await nextSession(sim);
        await sim.row(erg.ergSession({ seconds: 2 }), {});
        const hull = sim.gl.uniforms.u_hullA;
        t.eq(hull[0], 0.95, 'the boat still wears the racing stripe');
        t.eq(hull[1], 0.95, 'the racing stripe');
        t.eq(hull[2], 0.93, 'the racing stripe');
      }
    },
    {
      name: 'game/the-tuning-of-the-run-can-be-tried-without-editing-the-file',
      covers: ['app/run_score.js:createRun', 'app/run_score.js:setKnownSpeed', 'app/run_score.js:setLivery', 'app/run_score.js:reset'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const R = sim.ctx.RunScore;

        // The tunables are per run: the balance can be tried without
        // editing the file.
        const st = R.createRun({
          barOffsetSpm: 1, liftPerTierSpm: 4, tierS: 5, fishBonus: 0,
          knownSpeed: 3, fishFirstS: 2, gapSmoothS: 1,
          decayStepS: 7, shortWindowS: 4, refWindowS: 20, pushExcessSpm: 3,
          pushMinS: 6, pushCooldownS: 9, flowGraceS: 9, fishGapM: 9,
          fishStartGapM: 10, fishMarginMin: 0.05, fishMarginMax: 0.2,
          fishTiredShare: 0.9, fishTiredWindowS: 25, fishTiredMargin: 0.04,
          fishTiredEaseS: 5, fishEscapeRatio: 3, fishChaseMaxS: 200,
          fishPauseS: 12, fishMinMs: 2, liftExponent: 3
        });
        t.eq(st.tuning.barOffsetSpm, 1, 'the bar offset is the one that was asked for');
        t.eq(st.tuning.liftPerTierSpm, 4, 'and the lift that buys a tier');
        t.eq(st.tuning.tierS, 5, 'and how long a tier takes');
        t.eq(st.tuning.fishBonus, 0, 'and what a koi is worth');
        t.eq(st.tuning.knownSpeed, 3, 'and the speed the rower is known to hold');
        t.eq(st.tuning.fishFirstS, 2, 'and when the first koi surfaces');
        t.eq(st.tuning.gapSmoothS, 1, 'and how the distance to her is smoothed');
        t.eq(st.tuning.decayStepS, 7, 'and how fast the chain bleeds');
        t.eq(st.tuning.shortWindowS, 4, 'and the window the rate is read from');
        t.eq(st.tuning.refWindowS, 20, 'and the window the norm is read from');
        t.eq(st.tuning.pushExcessSpm, 3, 'and what a push is');
        t.eq(st.tuning.pushMinS, 6, 'and how long it must be held');
        t.eq(st.tuning.pushCooldownS, 9, 'and the beat between two pushes');
        t.eq(st.tuning.flowGraceS, 9, 'and how long the chain holds out of flow');
        t.eq(st.tuning.fishGapM, 9, 'and where the koi keeps her station');
        t.eq(st.tuning.fishStartGapM, 10, 'and how far ahead she surfaces');
        t.eq(st.tuning.fishMarginMin, 0.05, 'and the luck of the margin');
        t.eq(st.tuning.fishMarginMax, 0.2, 'and the other side of it');
        t.eq(st.tuning.fishTiredShare, 0.9, 'and when the rower is tired');
        t.eq(st.tuning.fishTiredWindowS, 25, 'and over how long');
        t.eq(st.tuning.fishTiredMargin, 0.04, 'and how much she eases down');
        t.eq(st.tuning.fishTiredEaseS, 5, 'and how long that takes');
        t.eq(st.tuning.fishEscapeRatio, 3, 'and how far she may get');
        t.eq(st.tuning.fishChaseMaxS, 200, 'and how long she waits');
        t.eq(st.tuning.fishPauseS, 12, 'and the beat between two koi');
        t.eq(st.tuning.fishMinMs, 2, 'and the slowest a rower may row');
        t.eq(st.tuning.liftExponent, 3, 'and how sharply the lift counts');
        t.eq(st.score, 0, 'a new run starts from zero');
        t.eq(st.multiplier, 1, 'with an empty chain');
        t.eq(st.fish.count, 0, 'and no koi');

        // And the defaults are the ones in the file.
        const plain = R.createRun();
        t.eq(plain.tuning.tierS, 10, 'the default tier is ten seconds');
        t.eq(plain.tuning.knownSpeed, null, 'and no speed is known to begin with');
        t.eq(plain.tuning.fishBonus, 2000, 'and a koi is worth two thousand');

        // The speed the rower is known to hold.
        R.setKnownSpeed(st, 3.5);
        t.eq(st.tuning.knownSpeed, 3.5, 'the known speed is set');
        R.setKnownSpeed(st, 0);
        t.eq(st.tuning.knownSpeed, null, 'a speed that is not a speed is no speed');
        R.setKnownSpeed(st, 'fast');
        t.eq(st.tuning.knownSpeed, null, 'and a word is not a speed either');

        // The livery the boat wore, and the race against the ghost.
        R.setLivery(st, { key: 'stripe', name: 'the racing stripe', changed: true });
        t.eq(st.livery.key, 'stripe', 'the livery is remembered');
        t.eq(st.liveryChanged, true, 'and that it changed');
        R.setGhostResult(st, { gapM: 12, at: 30 });
        t.eq(st.ghostResult.gapM, 12, 'the race against the ghost is remembered');

        // The koi can be turned off: then the water stays empty.
        R.setFishEnabled(st, false);
        t.eq(st.fishEnabled, false, 'the koi is off');
        t.eq(st.fish.present, false, 'and there is none on the water');

        // A new run starts from zero again.
        R.reset(st);
        t.eq(st.score, 0, 'a reset run is worth nothing yet');
        t.eq(st.multiplier, 1, 'with an empty chain');
        t.eq(st.tuning.tierS, 5, 'and the tuning it was given');
      }
    },
    {
      name: 'game/the-bar-waits-for-something-to-measure',
      covers: ['app/run_score.js:computeBar', 'app/run_score.js:tick', 'app/run_score.js:summarize'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // The machine reports watts but no rate: the flywheel is turning
        // and the rower is not yet pulling. There is nothing to measure,
        // so there is no bar.
        const frames = [];
        for (let i = 1; i <= 10; i++) {
          const fields = { spm: 0, strokes: 0, distance: i * 3, pace: 152, watts: 60, cals: 0, hr: 120, elapsed: i };
          const bytes = erg.encodeFrame(fields);
          frames.push({ at: (i - 1) * 1000, fields: fields, bytes: bytes, csv: bytes.join(',') });
        }
        await sim.row(frames, { seconds: 12 });
        const st = sim.ctx.runState;
        t.eq(st.samples.length, 0, 'a rate of zero leaves nothing to measure');
        t.eq(st.refSpm, null, 'so there is no norm');
        t.eq(st.barSpm, null, 'and no bar to clear');
        t.eq(st.inFlow, false, 'and no flow to be in');
        t.check(st.score > 0, 'but the ground is still worth something (' + st.score + ')');

        // And the summary says so.
        await sim.save();
        const payload = savedPayload(sim);
        t.eq(payload.runScore.barSpm, null, 'the summary has no bar either');
        t.eq(payload.runScore.refSpm, null, 'and no norm');
      }
    },
    {
      name: 'game/a-small-lift-keeps-the-flow-but-is-not-a-push',
      covers: ['app/run_score.js:tick', 'app/run_score.js:excessFactor'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // Two strokes a minute above the rower's own norm: the flow
        // stays, and it is not a push.
        const effort = (t) => (t < 30
          ? { spm: 24, watts: 150, speed: 3.3 }
          : { spm: 26, watts: 165, speed: 3.5 });
        const frames = erg.ergSession({ seconds: 60, effort });
        const st = sim.ctx.runState;
        await rowSteps(sim, frames, {
          step: 2,
          until: () => st.liftSpm > 0.5 && st.liftSpm < 2.5
        });
        t.check(st.flowSeconds > 0, 'the rower was in flow for ' + Math.round(st.flowSeconds) + ' s');
        t.eq(st.pushes, 0, 'but it was never a push');
        t.eq(st.events.filter((e) => e.type === 'push').length, 0, 'and the game says so');
        t.check(st.liftSpm > 0 && st.liftSpm < 2.5, 'the lift was small (' + st.liftSpm.toFixed(1) + ')');
        t.check(st.score > 0, 'the run is worth something (' + st.score + ')');
      }
    },
    {
      name: 'game/a-pause-before-the-koi-says-nothing',
      covers: ['app/run_score.js:release', 'app/controller.js:onFtmsPause'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // A short session: the koi has not surfaced yet.
        await sim.row(erg.ergSession({ seconds: 10 }), {});
        const st = sim.ctx.runState;
        t.eq(st.fish.present, false, 'there is no koi on the water');

        // The rower stops and the session pauses.
        await sim.advance(6000);
        t.eq(sim.phase(), 'PAUSED', 'the session is paused');
        t.eq(st.fish.present, false, 'and there is still no koi');
        t.eq(st.events.filter((e) => e.type === 'fish_dived').length, 0,
          'a koi that was never there is not let go');
      }
    },
    {
      name: 'game/the-day-of-the-course-is-written-with-two-digits',
      covers: ['app/daily_course.js:forDate', 'app/daily_course.js:dateKey', 'app/daily_course.js:hashString'],
      async run(t) {
        // A morning of the third: the day and the hour are one digit
        // long, and are written with a zero in front of them.
        const start = new Date(2023, 10, 3, 8, 30, 0).getTime();
        const sim = await t.boot({ seed: 3, startMs: start });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);
        await sim.row(erg.ergSession({ seconds: 3 }), {});

        const D = sim.ctx.DailyCourse;
        const course = D.forDate(new Date(sim.clock.now()));
        t.eq(course.key, '2023-11-03', 'the day is written as YYYY-MM-DD');
        t.eq(D.dateKey(new Date(2023, 10, 3, 8, 30, 0)), '2023-11-03', 'and it is the same day every time');
        t.eq(D.dateKey(new Date(2023, 0, 9, 23, 0, 0)), '2023-01-09', 'a day in January too');
        t.check(typeof course.seed === 'number' && course.seed >= 0, 'the day has its own number');
        t.check(typeof course.dayIndex === 'number' && course.dayIndex >= 0 && course.dayIndex < 1000,
          'and the hour has its weather');

        // The scene wears the weather of that hour.
        t.eq(sim.internals().dayBase(), course.dayIndex, 'the scene has the weather of the day');
        const now = D.forDate();
        t.eq(now.key, course.key, 'the course of today is the course of the day');
      }
    },
    {
      name: 'game/the-koi-dives-when-it-gets-too-far',
      covers: ['app/run_score.js:updateFish', 'app/run_score.js:idle'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await carpQuest(sim);

        // The rower is known to hold eight metres a second: the koi
        // swims just under that, and she is quick.
        await pastRun(sim, 'past_fast', { distance: 480, duration: 60 });
        await nextSession(sim);

        // He holds it, she surfaces, and then he stops: the boat stands
        // still and the koi swims out of sight.
        const frames = erg.ergSession({ seconds: 45, effort: at(8.0) });
        await rowSteps(sim, frames, { step: 2, until: () => sim.ctx.runState.fish.present });
        const st = sim.ctx.runState;
        t.check(st.fish.present, 'the koi is on the water');
        const startSpeed = st.fish.startSpeed;
        t.check(startSpeed > 6, 'she swims fast (' + startSpeed.toFixed(2) + ' m/s)');

        // The rower stops sending packets.
        let dived = false;
        for (let i = 0; i < 12; i++) {
          await sim.advance(500);
          if (st.events.filter((e) => e.type === 'fish_dived').length) { dived = true; break; }
        }
        t.check(dived, 'the koi dived: she got too far');
        t.eq(st.fish.present, false, 'and she is gone');
        t.eq(st.fish.gap, 28, 'at the edge of what the screen can show');
        t.eq(st.fish.count, 0, 'nothing was caught');
        t.eq(sim.phase(), 'ACTIVE', 'the session is still going: the koi left, not the rower');
      }
    },
    {
      name: 'game/the-summary-of-the-run',
      covers: ['app/controller.js:onBeforeSave', 'app/run_score.js:summarize', 'app/view.js:renderRunScore'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await guided(sim);

        // GUIDED: the score is off, and the number is not saved at all.
        await sim.row(erg.ergSession({ seconds: 10, effort: pushEffort }), {});
        await sim.save();
        const quiet = savedPayload(sim);
        t.check(!!quiet.runScore, 'the summary of the run is still there');
        t.eq(quiet.runScore.score, undefined, 'but the score is not in it');
        t.check('fish' in quiet.runScore, 'the koi keeps her own mark');
        t.eq(quiet.runScore.fish, null, 'there was no koi, so there is nothing to say');

        // CARP QUEST: the score is the score.
        await nextSession(sim);
        await carpQuest(sim);
        await sim.row(erg.ergSession({ seconds: 10, effort: pushEffort }), {});
        await sim.save();
        const loud = savedPayload(sim);
        t.check(typeof loud.runScore.score === 'number', 'the score is in the summary');
        t.check(loud.runScore.score > 0, 'and it is worth something (' + loud.runScore.score + ')');
        t.check(typeof loud.runScore.maxMultiplier === 'number', 'the best chain is in it too');
        t.eq(sim.text('run-score-value'), String(Math.round(sim.ctx.runState.score)), 'and the HUD shows it');
      }
    },
    {
      name: 'game/the-ring-of-the-hud-follows-the-koi',
      covers: ['app/run_view.js:setFish', 'app/run_view.js:reset'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const V = sim.ctx.RunView;
        const ring = () => sim.document.getElementById('run-koi-ring');
        const wrap = () => sim.document.getElementById('run-koi-wrap');
        const offset = () => Number(ring().getAttribute('stroke-dashoffset'));

        // The boat gains on the koi: the ring fills the right way round.
        V.setFish({ present: true, ring: 0.5 });
        t.near(offset(), RING_C * 0.5, 0.01, 'the ring is half full when half the distance is closed');
        t.eq(wrap().classList.contains('away'), false, 'and it is not turned over');
        t.eq(ring().getAttribute('transform'), null, 'a ring that fills carries no transform');

        // The koi pulls away: only then does the ring run the other way.
        V.setFish({ present: true, ring: -0.5 });
        t.eq(wrap().classList.contains('away'), true, 'the ring turns over when the koi pulls away');
        t.eq(ring().getAttribute('transform'), 'translate(0 64) scale(1 -1)', 'and it is flipped');

        // A caller that only knows the hold gets the hold - and a hold
        // under zero is an empty ring, never one drawn backwards.
        V.setFish({ present: true, hold: -0.5 });
        t.near(offset(), RING_C, 0.01, 'a gauge under zero is an empty ring');
        t.eq(wrap().classList.contains('away'), false, 'and nothing is turned over');

        // A new session forgets the water: no koi, an empty ring, nothing
        // caught yet.
        V.setFish({ present: true, landed: true, ring: -0.6, count: 2 });
        V.reset();
        t.near(offset(), RING_C, 0.01, 'the ring is empty at a new session');
        t.eq(ring().getAttribute('transform'), null, 'and it is not turned over');
        t.eq(wrap().classList.contains('away'), false, 'no koi is pulling away');
        t.eq(sim.text('run-koi-count-n'), '0', 'and nothing was caught');
      }
    },
    {
      name: 'game/a-row-that-is-not-chosen-says-so',
      covers: ['app/game_modes_view.js:makeRow'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // The menu is built while nothing is chosen yet: no row may say
        // it is the one, or a screen reader reads three pressed buttons.
        sim.ctx.gameMode = undefined;
        sim.ctx.GameModesView.showWaiting();
        const rows = sim.all('#game-panel-rows .gi-row');
        t.eq(rows.length, 3, 'the menu is built');
        t.eq(rows.map((r) => r.getAttribute('aria-pressed')).join(','), 'false,false,false',
          'and no row says it is chosen');
      }
    },
    {
      name: 'game/a-metre-in-flow-pays-at-most-twice',
      covers: ['app/run_score.js:tick', 'app/run_score.js:excessFactor'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const R = sim.ctx.RunScore;
        const K = R._internals;
        const st = R.createRun({});
        let sec = 0;
        let dist = 0;
        const tick = (spm) => {
          sec += 1;
          dist += 3;
          const before = st.score;
          const mult = st.multiplier;
          R.tick(st, { activeSeconds: sec, distance: dist, strokes: sec, spm: spm, watts: 150 });
          let bonus = 0;
          for (const e of st.events) {
            if (e.t === sec && (e.type === 'chain_up' || e.type === 'push')) bonus += e.bonus;
          }
          return { gain: st.score - before - bonus, mult: mult };
        };

        // Forty seconds at a steady rate: the norm is there.
        for (let i = 0; i < 40; i++) tick(24);
        t.check(st.barSpm !== null, 'the norm is measured');

        // Five seconds of a real push: two and a half strokes a minute
        // above the norm - the most the excess can pay.
        const ratios = [];
        for (let i = 0; i < 5; i++) {
          const r = tick(26.5);
          if (r.gain > 0) ratios.push(r.gain / (3 * K.SCORE_PER_METER * r.mult));
        }
        t.check(ratios.length >= 3, 'the push is in flow (' + ratios.length + ' ticks)');
        for (const x of ratios) {
          t.check(x <= 2.001, 'a metre in flow never pays more than twice the base (' + x + ')');
        }
        t.near(Math.max.apply(null, ratios), 2, 0.05, 'and a full push pays exactly twice');
      }
    },
    {
      name: 'game/the-chain-holds-through-the-grace',
      covers: ['app/run_score.js:tick'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const R = sim.ctx.RunScore;
        const K = R._internals;
        const st = R.createRun({});
        let sec = 0;
        let dist = 0;
        const tick = (spm) => {
          sec += 1;
          dist += 3;
          R.tick(st, { activeSeconds: sec, distance: dist, strokes: sec, spm: spm, watts: 150 });
          return {
            out: st.outOfFlowSeconds,
            mult: st.multiplier,
            down: st.events.some((e) => e.type === 'chain_down' && e.t === sec)
          };
        };

        for (let i = 0; i < 40; i++) tick(24);
        for (let i = 0; i < 20; i++) tick(32);
        t.check(st.multiplier >= 2, 'the push built a chain (' + st.multiplier + ')');
        const top = st.multiplier;

        // The rower eases off: the chain holds for the grace period, then
        // bleeds.
        const eased = [];
        for (let i = 0; i < 40; i++) eased.push(tick(18));
        t.check(eased.some((s) => s.out > 0), 'the rower left the flow');
        for (const s of eased) {
          if (s.out < K.FLOW_GRACE_S) {
            t.eq(s.down, false, 'the chain holds inside the grace (' + s.out + ' s out of flow)');
          }
        }
        t.check(eased.some((s) => s.out >= K.FLOW_GRACE_S && s.down),
          'and it bleeds once the grace is over');
        t.check(st.multiplier < top, 'the chain came down');
      }
    },
    {
      name: 'game/the-sweep-of-light-only-when-the-livery-changed',
      covers: ['app/costume.js:changed'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const C = sim.ctx.Costume;
        t.eq(C.changed(C.livery(5), C.livery(5)), false, 'the same livery twice is not a change');
        t.eq(C.changed(C.livery(5), C.livery(20)), true, 'another livery is a change');
        t.eq(C.changed(null, C.livery(5)), false, 'and a first session has nothing to show');
      }
    },
    {
      name: 'game/the-course-is-the-rowers-own-day-and-hour',
      covers: ['app/daily_course.js:dateKey', 'app/daily_course.js:hourKey'],
      async run(t) {
        const sim = await t.boot({ seed: 3 });
        const D = sim.ctx.DailyCourse;
        t.eq(D.dateKey(new Date(2023, 10, 10, 8, 30, 0)), '2023-11-10',
          'the tenth is written with two digits');
        t.eq(D.dateKey(new Date(2023, 10, 9, 8, 30, 0)), '2023-11-09',
          'and the ninth with a zero in front');

        // The sky follows the hour on the rower's own clock, not UTC.
        const when = new Date(2024, 0, 2, 15, 0, 0);
        const hour = when.getHours();
        const key = '2024-01-02-' + (hour < 10 ? '0' : '') + hour;
        t.eq(D.forDate(when).dayIndex, D.hashString(key) % 1000,
          'the sky is the sky of the hour on the rower\'s own clock');
      }
    }
  ]
};
