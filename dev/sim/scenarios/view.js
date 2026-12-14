'use strict';
// =====================================================================
// dev/sim/scenarios/view.js - ce que l'app montre.
//
// Le coach, les splits, l'ecran de fin de seance, les ecrans et les
// boutons : tout ce que le rameur lit. Les textes qu'il lit sont
// asserts tels que l'app les ecrit, et les tableaux sont ceux que
// l'app construit.
//
// Chaque scenario passe par les vraies fonctions de l'app et son vrai
// DOM. Quand un module est pur (splits.js, coaching.js,
// coaching_text.js, daily_course.js), on l'appelle comme l'app
// l'appelle - c'est la meme fonction, avec les memes entrees.
// =====================================================================

const erg = require('../erg');
const { USER, PASSWORD } = require('../helpers');

// -- les petits outils -------------------------------------------------

// Un dialogue est-il a l'ecran ? Le double de DOM ne calcule pas le
// CSS : la classe 'visible' est ce que l'app met et enleve.
function shown(sim, id) {
  const el = sim.document.getElementById(id);
  return !!el && el.classList.contains('visible');
}

// L'ecran que l'app montre.
function active(sim, id) {
  const el = sim.document.getElementById(id);
  return !!el && el.classList.contains('active');
}

// Ce que l'app a mis comme 'display'.
function display(sim, id) {
  const el = sim.document.getElementById(id);
  return el ? el.style.display : null;
}

// Les messages que le coach a dit, dans l'ordre ou ils sont sortis.
function watchMessages(sim) {
  const said = [];
  const orig = sim.ctx.CoachingView.showMessage;
  sim.ctx.CoachingView.showMessage = function (text) {
    said.push(text);
    return orig.call(this, text);
  };
  return said;
}

// Un echantillon de seance, comme ftms_integration.js les fait.
function sample(time, distance, strokes, spm, watts, hr, pace) {
  return {
    time: time, distance: distance, strokes: strokes,
    spm: spm, watts: watts,
    hr: hr === undefined ? null : hr,
    pace: pace === undefined ? null : pace
  };
}

// Des echantillons a vitesse constante : une seconde, un echantillon.
function steadySamples(seconds, metresPerSecond, opts) {
  opts = opts || {};
  const spm = opts.spm === undefined ? 24 : opts.spm;
  const out = [];
  for (let s = 0; s <= seconds; s++) {
    out.push(sample(s, Math.round(s * metresPerSecond), Math.round(s * spm / 60),
                    spm, opts.watts === undefined ? 150 : opts.watts,
                    opts.hr === undefined ? null : opts.hr,
                    Math.round(500 / metresPerSecond)));
  }
  return out;
}

// Ce que le coach voit : une ligne de l'app, une fois par seconde.
function snap(t, distance, spm, watts) {
  return {
    activeSeconds: t, distance: distance,
    strokes: Math.round(t * spm / 60),
    spm: spm, watts: watts
  };
}

// Le coach ticke, seconde apres seconde.
function coachTick(sim, from, to, mk) {
  const events = [];
  for (let s = from; s <= to; s++) {
    const evt = sim.ctx.Coaching.tick(mk(s));
    if (evt) events.push(evt);
  }
  return events;
}

// Un rameur qui rame vite : 20 m/s, de quoi passer un kilometre vite.
function fastEffort() { return { spm: 30, watts: 200, speed: 20 }; }

// -- les scenarios -----------------------------------------------------

module.exports = {
  group: 'view',
  scenarios: [

    // =================================================================
    // Le coach
    // =================================================================

    {
      name: 'view/the-first-word-is-lets-go',
      covers: ['app/coaching.js:tick', 'app/coaching_text.js:resolve', 'app/coaching_view.js:showMessage',
               'app/controller.js:onFtmsTick'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const said = watchMessages(sim);

        const frames = erg.ergSession({ seconds: 3, intervalMs: 1000 });
        await sim.row(frames, { step: 100 });

        t.eq(said.length, 1, 'the coach says one thing when the session starts');
        t.eq(said[0], 'Let\'s go. Find your rhythm.', 'and it is the one the catalogue holds');
        t.eq(sim.text('coaching-banner'), 'Let\'s go. Find your rhythm.', 'the banner says it too');
        t.check(shown(sim, 'coaching-banner'), 'and the banner is up');
        t.eq(sim.document.getElementById('coaching-banner').parentNode.id, 'wrapper',
             'the banner is on the scene, not on the page');
      }
    },

    {
      name: 'view/the-milestones-are-said-on-the-way',
      covers: ['app/coaching.js:checkMilestones', 'app/coaching_text.js:resolve', 'app/coaching_view.js:showMessage'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const said = watchMessages(sim);

        // Un rameur rapide : le kilometre arrive en moins d'une minute.
        const frames = erg.ergSession({ seconds: 110, intervalMs: 1000, effort: fastEffort });
        await sim.row(frames, { step: 200 });

        const approach = said.filter((m) => /to go before 1 km$/.test(m));
        t.eq(approach.length, 1, 'the approach is said once');
        t.eq(approach[0], '100 m to go before 1 km', 'and it says how far is left');
        t.eq(said.indexOf(approach[0]) < said.indexOf('1 km down!'), true,
             'the approach comes before the milestone');
        t.eq(said.indexOf('1 km down!') < said.indexOf('2 km covered. Nice work!'), true,
             'and the first kilometre comes before the second');
        t.eq(said.filter((m) => /to go before 2 km$/.test(m)).length, 1,
             'the second kilometre is announced too');
        t.eq(said[said.length - 1], '2 km covered. Nice work!', 'and the second one is said');
        t.eq(said.length, 5, 'the coach said nothing else: ' + JSON.stringify(said));
      }
    },

    {
      name: 'view/the-coaching-journal-keeps-the-milestones',
      covers: ['app/coaching.js:checkMilestones', 'app/coaching.js:getSessionEvents'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        const frames = erg.ergSession({ seconds: 60, intervalMs: 1000, effort: fastEffort });
        await sim.row(frames, { step: 200 });

        const journal = sim.ctx.Coaching.getSessionEvents();
        const marks = journal.filter((e) => e.type === 'milestone');
        t.eq(marks.length, 1, 'the journal keeps the kilometre');
        t.eq(marks[0].distance, 1000, 'with the distance it was made at');
        t.check(typeof marks[0].t === 'number', 'and the moment it was reached');
      }
    },

    {
      name: 'view/the-duration-mark-comes-at-five-minutes',
      covers: ['app/coaching.js:checkDurationMarks', 'app/coaching_text.js:resolve'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        const first = C.tick(snap(0, 0, 24, 150));
        t.eq(first.textKey, 'sessionStart', 'the coach says hello first');
        t.eq(C.tick(snap(299, 0, 24, 150)), null, 'and says nothing before five minutes');
        const mark = C.tick(snap(300, 0, 24, 150));
        t.check(mark !== null, 'at five minutes it has something to say');
        t.eq(mark.type, 'encouragement', 'and it is an encouragement');
        t.eq(mark.textKey, 'durationMark', 'with its own text');
        t.eq(mark.textArgs[0], 5, 'counting the minutes');
        t.eq(sim.ctx.CoachingText.resolve(mark.textKey, mark.textArgs),
             'Already 5 minutes of rowing!', 'which says it in plain words');
        t.eq(C.tick(snap(301, 0, 24, 150)), null, 'and does not say it twice');
      }
    },

    {
      name: 'view/the-texts-of-the-coaching',
      covers: ['app/coaching_text.js:resolve', 'app/coaching_text.js:CATALOG'],
      async run(t) {
        const sim = await t.boot();
        const resolve = (k, a) => sim.ctx.CoachingText.resolve(k, a);

        t.eq(resolve('sessionStart'), 'Let\'s go. Find your rhythm.', 'the start');
        t.eq(resolve('firstKm'), '1 km down!', 'the first kilometre');
        t.eq(resolve('milestoneReached', [2000]), '2 km covered. Nice work!', 'the next one');
        t.eq(resolve('milestoneApproach', [120, 2000]), '120 m to go before 2 km', 'the approach');
        t.eq(resolve('durationMark', [5]), 'Already 5 minutes of rowing!', 'the five minutes');
        t.eq(resolve('resumeAfterPause'), 'Back to it, at your own pace.', 'the return from a pause');
        t.eq(resolve('cadenceChallengeIntro', [27, 5]),
             'Mini-challenge in 5s: push to 27+ spm for 30s', 'the cadence challenge');
        t.eq(resolve('cadenceChallengeGo'), 'Go! Pick up the cadence.', 'the cadence challenge going');
        t.eq(resolve('cadenceChallengeSuccess'), '30 seconds at a higher cadence. Nice push!',
             'the cadence challenge won');
        t.eq(resolve('cadenceChallengeNeutral'), 'Challenge over. Keep going at your pace.',
             'the cadence challenge not followed');
        t.eq(resolve('distanceChallengeIntro', [350, 10]),
             'Sprint 350 m as fast as you can \u2014 go in 10s!', 'the sprint');
        t.eq(resolve('distanceChallengeGo'), 'GO! Give it everything.', 'the sprint going');
        t.eq(resolve('distanceChallengeSuccess', [350, 35]), '350 m in 0:35!', 'the sprint won');
        t.eq(resolve('distanceChallengeNeutral'), 'Sprint over. Keep rowing at your pace.',
             'the sprint not followed');
        t.eq(resolve('sprintRecapFirst', [35]), '0:35 \u00b7 first time at this distance',
             'the first sprint at that distance');
        t.eq(resolve('sprintRecapBest', [35]), '0:35 \u00b7 new best!', 'a better sprint');
        t.eq(resolve('sprintRecapBehind', [35, 30]), '0:35 \u00b7 best: 0:30', 'a slower sprint');
        t.eq(resolve('sprintRecapIncomplete', [120, 350]), '120 / 350 m \u00b7 not completed',
             'a sprint that was not finished');
        t.eq(resolve('cadenceRecap', [26, 30, true]), '26/30s above target \u00b7 success',
             'the cadence recap');
        t.eq(resolve('cadenceRecap', [3, 30, false]), '3/30s above target', 'the cadence recap, not won');

        const keys = Object.keys(sim.ctx.CoachingText.CATALOG);
        t.eq(keys.length, 19, 'the catalogue holds every text the coach uses');
        for (const k of keys) {
          t.check(resolve(k).length > 0, 'the text of ' + k + ' is not empty');
        }
      }
    },

    {
      name: 'view/an-unknown-text-is-empty',
      covers: ['app/coaching_text.js:resolve'],
      async run(t) {
        const sim = await t.boot();
        t.eq(sim.ctx.CoachingText.resolve('nothingAtAll'), '', 'a text that does not exist says nothing');
        t.eq(sim.ctx.CoachingText.resolve('nothingAtAll', [1, 2]), '',
             'and it says nothing even with arguments');
        t.eq(sim.ctx.CoachingText.resolve(), '', 'and it says nothing when it is not even asked');
      }
    },

    {
      name: 'view/a-cadence-challenge-is-proposed',
      covers: ['app/coaching.js:tryStartCadenceChallenge', 'app/coaching.js:tryStartChallenge',
               'app/coaching.js:tick'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        // Le rameur rame mais ne bouge pas : pas de sprint possible,
        // mais la cadence, oui.
        const events = coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        const started = events.filter((e) => e.type === 'challenge_started');
        t.eq(started.length, 1, 'one challenge is proposed');
        t.eq(started[0].kind, 'cadence', 'and it is the cadence one');
        t.eq(started[0].textKey, 'cadenceChallengeIntro', 'with its own text');
        t.eq(started[0].textArgs[0], 27, 'three strokes a minute more than the rower does');
        t.eq(started[0].textArgs[1], 5, 'and five seconds to get ready');
        t.eq(sim.ctx.CoachingText.resolve(started[0].textKey, started[0].textArgs),
             'Mini-challenge in 5s: push to 27+ spm for 30s', 'the text says it in plain words');

        const ch = C.getChallenge();
        t.eq(ch.kind, 'cadence', 'the challenge is running');
        t.eq(ch.phase, 'announce', 'and it counts down first');
        t.eq(ch.reference, 24, 'against the cadence the rower holds');
        t.eq(ch.targetSpm, 27, 'which is three more');
        t.eq(ch.totalS, 0, 'and nothing is counted yet');
      }
    },

    {
      name: 'view/a-cadence-challenge-goes-and-is-won',
      covers: ['app/coaching.js:tickChallenge', 'app/coaching.js:endChallenge', 'app/coaching.js:onPause'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        t.check(C.getChallenge() !== null, 'the challenge is on');

        const announce = coachTick(sim, 121, 125, (s) => snap(s, 0, 24, 150));
        t.eq(announce.length, 1, 'the countdown ends with one word');
        t.eq(announce[0].type, 'challenge_go', 'which is the word to go');
        t.eq(announce[0].textKey, 'cadenceChallengeGo', 'with its own text');
        t.eq(sim.ctx.CoachingText.resolve(announce[0].textKey), 'Go! Pick up the cadence.',
             'which says it in plain words');
        t.eq(C.getChallenge().phase, 'active', 'and the challenge starts');

        // Le rameur monte la cadence : le chrono tourne.
        const run = coachTick(sim, 126, 155, (s) => snap(s, 0, 30, 150));
        t.eq(run.length, 1, 'the challenge ends once');
        t.eq(run[0].type, 'challenge_ended', 'with an event');
        t.eq(run[0].outcome, 'success', 'and the rower won it');
        t.eq(run[0].textKey, 'cadenceChallengeSuccess', 'with its own text');
        t.eq(C.getChallenge(), null, 'and no challenge is running any more');

        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the journal keeps the attempt');
        t.eq(journal[0].outcome, 'success', 'as a success');
        t.eq(journal[0].reference, 24, 'with the reference it was measured against');
        t.eq(journal[0].targetSpm, 27, 'and the target');
        t.check(journal[0].inRangeS >= 24, 'the seconds in range are counted (' + journal[0].inRangeS + ')');
        t.check(journal[0].totalS >= 30, 'over the whole window (' + journal[0].totalS + ')');
      }
    },

    {
      name: 'view/a-cadence-challenge-nobody-followed-is-neutral',
      covers: ['app/coaching.js:tickChallenge', 'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        coachTick(sim, 121, 125, (s) => snap(s, 0, 24, 150));
        // Le rameur continue a son rythme : la cadence ne monte pas.
        const run = coachTick(sim, 126, 155, (s) => snap(s, 0, 20, 150));

        t.eq(run.length, 1, 'the challenge ends once');
        t.eq(run[0].outcome, 'ignored', 'and it was not followed');
        t.eq(run[0].textKey, 'cadenceChallengeNeutral', 'with its own text');
        t.eq(sim.ctx.CoachingText.resolve(run[0].textKey),
             'Challenge over. Keep going at your pace.', 'which says it in plain words');
        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the journal keeps the attempt');
        t.eq(journal[0].inRangeS, 0, 'with no second in range');
      }
    },

    {
      name: 'view/a-sprint-is-proposed-and-run',
      covers: ['app/coaching.js:tryStartDistanceChallenge', 'app/coaching.js:tickChallenge',
               'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        // Le rameur avance de 3 m/s : de quoi proposer un sprint.
        const events = coachTick(sim, 0, 120, (s) => snap(s, 3 * s, 24, 150));
        const started = events.filter((e) => e.type === 'challenge_started');
        t.eq(started.length, 1, 'one challenge is proposed');
        t.eq(started[0].kind, 'distance', 'and it is the sprint');
        t.eq(started[0].textArgs[0], 350, 'the sprint is 350 m long');
        t.eq(started[0].textArgs[1], 10, 'with ten seconds to get ready');
        t.eq(sim.ctx.CoachingText.resolve(started[0].textKey, started[0].textArgs),
             'Sprint 350 m as fast as you can \u2014 go in 10s!', 'the text says it in plain words');

        const go = coachTick(sim, 121, 130, (s) => snap(s, 3 * s, 24, 150));
        t.eq(go.length, 1, 'the countdown ends with one word');
        t.eq(go[0].type, 'challenge_go', 'which is the word to go');
        t.eq(go[0].textKey, 'distanceChallengeGo', 'with its own text');

        // Le rameur appuie : 10 m/s jusqu'au bout du sprint.
        const run = coachTick(sim, 131, 200, (s) => snap(s, 390 + 10 * (s - 130), 30, 200));
        const ended = run.filter((e) => e.type === 'challenge_ended');
        t.eq(ended.length, 1, 'the sprint ends once');
        t.eq(ended[0].outcome, 'success', 'and it was made');
        t.eq(ended[0].textKey, 'distanceChallengeSuccess', 'with its own text');
        t.eq(ended[0].textArgs[0], 350, 'the sprint was 350 m');
        t.near(ended[0].textArgs[1], 35, 1, 'and it took thirty-five seconds');

        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the journal keeps the attempt');
        t.eq(journal[0].target, 350, 'with the distance it was');
        t.eq(journal[0].distanceStart, 390, 'and where it started');
        t.eq(journal[0].distanceEnd, 740, 'and where it ended');
      }
    },

    {
      name: 'view/a-challenge-that-lost-the-signal-is-interrupted',
      covers: ['app/coaching.js:tick', 'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        coachTick(sim, 121, 125, (s) => snap(s, 0, 24, 150));
        t.eq(C.getChallenge().phase, 'active', 'the challenge is running');

        // Plus de deux secondes sans donnee : le chronometre est mort.
        const lost = C.tick(snap(130, 0, 24, 150));
        t.check(lost !== null, 'the app says something');
        t.eq(lost.type, 'challenge_ended', 'and it is the end of the challenge');
        t.eq(lost.outcome, 'interrupted', 'interrupted, not won and not lost');
        t.eq(C.getChallenge(), null, 'and no challenge is running any more');

        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the journal keeps the attempt');
        t.eq(journal[0].outcome, 'interrupted', 'as interrupted');
      }
    },

    {
      name: 'view/a-pause-interrupts-the-challenge',
      covers: ['app/coaching.js:onPause', 'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        // Un challenge annonce mais pas encore parti : rien n'a ete mesure,
        // donc rien n'est note.
        coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        t.check(C.getChallenge() !== null, 'the challenge is on');
        C.onPause();
        t.eq(C.getChallenge(), null, 'the pause stops it');
        t.eq(C.getSessionEvents().filter((e) => e.type === 'challenge').length, 0,
             'and nothing is written in the journal: nothing had been measured yet');

        // Un challenge parti : la pause l'interrompt, sans le compter comme
        // un echec.
        C.reset();
        coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        coachTick(sim, 121, 125, (s) => snap(s, 0, 24, 150));
        t.eq(C.getChallenge().phase, 'active', 'the challenge is running');
        C.onPause();
        t.eq(C.getChallenge(), null, 'the pause stops it');
        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the journal keeps the attempt');
        t.eq(journal[0].outcome, 'interrupted', 'as interrupted');

        // Un sprint coupe par une pause : le journal dit ce qu'il a mesure.
        C.reset();
        coachTick(sim, 0, 130, (s) => snap(s, 3 * s, 0, 150));
        t.eq(C.getChallenge().kind, 'distance', 'the sprint is running');
        t.eq(C.getChallenge().phase, 'active', 'and it has started');
        C.onPause();
        const sprint = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(sprint.length, 1, 'the journal keeps the sprint');
        t.eq(sprint[0].outcome, 'interrupted', 'as interrupted');
        t.eq(sprint[0].kind, 'distance', 'and says which one it was');
        t.eq(sprint[0].distanceStart, 390, 'where it started');
        t.eq(sprint[0].distanceEnd, 390, 'and where it was when the pause came');
        t.eq(sprint[0].target, 350, 'and what it was aiming at');
        t.eq(sprint[0].reference, null, 'a sprint has no cadence to measure against');

        // Une pause qui arrive juste apres une reprise : le coach n'a pas
        // d'horloge a mettre dans le journal.
        C.reset();
        coachTick(sim, 0, 130, (s) => snap(s, 3 * s, 0, 150));
        t.eq(C.getChallenge().phase, 'active', 'the sprint is running');
        C.onResume();
        C.onPause();
        const resumed = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(resumed.length, 1, 'the journal keeps the sprint');
        t.eq(resumed[0].tEnd, resumed[0].tStart, 'and it says it ended when it started');
      }
    },

    {
      name: 'view/the-resume-after-a-pause-is-said',
      covers: ['app/coaching.js:onResume', 'app/coaching.js:tick'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        C.tick(snap(0, 0, 24, 150));
        C.onResume();
        const evt = C.tick(snap(10, 0, 24, 150));
        t.check(evt !== null, 'the coach says something when the rower comes back');
        t.eq(evt.type, 'encouragement', 'and it is an encouragement');
        t.eq(evt.textKey, 'resumeAfterPause', 'with its own text');
        t.eq(sim.ctx.CoachingText.resolve(evt.textKey), 'Back to it, at your own pace.',
             'which says it in plain words');
        t.eq(C.tick(snap(11, 0, 24, 150)), null, 'and it does not say it twice');
      }
    },

    {
      name: 'view/the-zen-mode-says-nothing',
      covers: ['app/coaching.js:setMode', 'app/coaching.js:tick', 'app/controller.js:chooseGameMode'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');

        // ZEN : pas de coach.
        sim.click('#game-panel-rows .gi-row[data-mode="justRow"]');
        await sim.advance(50);
        t.eq(sim.ctx.Coaching.getMode(), 'justRow', 'the coach is silent in ZEN');

        const said = watchMessages(sim);
        await t.helpers.row(sim, { seconds: 5 });
        t.eq(said.length, 0, 'and says nothing at all: ' + JSON.stringify(said));
        t.eq(sim.ctx.Coaching.getSessionEvents().length, 0, 'and writes nothing in the journal');

        // Le rower change d'avisite en pleine seance : le coach revient.
        sim.call('chooseGameMode', 'coached');
        await sim.advance(50);
        t.eq(sim.ctx.Coaching.getMode(), 'coaching', 'the coach talks again');
        const frames = erg.ergSession({ seconds: 3, intervalMs: 1000 });
        await sim.row(frames, { step: 100 });
        t.eq(said.length, 1, 'and says the one thing it had not said');
        t.eq(said[0], 'Let\'s go. Find your rhythm.', 'which is the start');
      }
    },

    {
      name: 'view/the-coaching-banner-hides-itself',
      covers: ['app/coaching_view.js:showMessage', 'app/coaching_view.js:hideMessage',
               'app/coaching_view.js:reset'],
      async run(t) {
        const sim = await t.boot();

        sim.ctx.CoachingView.showMessage('Keep going.');
        t.eq(sim.text('coaching-banner'), 'Keep going.', 'the banner says what it was given');
        t.check(shown(sim, 'coaching-banner'), 'and it is up');

        await sim.advance(4100);
        t.check(!shown(sim, 'coaching-banner'), 'it goes away after four seconds');
        t.eq(sim.text('coaching-banner'), 'Keep going.', 'but what it said is still there');

        sim.ctx.CoachingView.showMessage('Again.');
        t.check(shown(sim, 'coaching-banner'), 'a new message brings it back');
        sim.ctx.CoachingView.hideMessage();
        t.check(!shown(sim, 'coaching-banner'), 'and it can be put away at once');

        sim.ctx.CoachingView.showMessage('Once more.');
        sim.ctx.CoachingView.reset();
        t.check(!shown(sim, 'coaching-banner'), 'reset puts everything away');
      }
    },

    {
      name: 'view/the-challenge-indicator-follows-the-challenge',
      covers: ['app/coaching_view.js:renderChallenge', 'app/coaching_view.js:hideChallenge'],
      async run(t) {
        const sim = await t.boot();
        const V = sim.ctx.CoachingView;

        V.renderChallenge(null);
        t.check(!shown(sim, 'coaching-challenge'), 'with no challenge there is no indicator');

        V.renderChallenge({ kind: 'cadence', phase: 'announce', countdownS: 5 });
        t.eq(sim.text('coaching-challenge'), 'Get ready\u2026 5s', 'the countdown is on the screen');
        t.check(shown(sim, 'coaching-challenge'), 'and it is up');

        V.renderChallenge({ kind: 'cadence', phase: 'active', targetSpm: 27, totalS: 3, lastSpm: 30 });
        t.eq(sim.text('coaching-challenge'), '27+ spm \u00b7 27s', 'the target and the time left');
        t.check(sim.document.getElementById('coaching-challenge').classList.contains('status-inrange'),
                 'and the rower is told he is in range');

        V.renderChallenge({ kind: 'cadence', phase: 'active', targetSpm: 27, totalS: 3, lastSpm: 20 });
        t.eq(sim.text('coaching-challenge'), '27+ spm \u00b7 27s', 'the target is still there');
        t.check(sim.document.getElementById('coaching-challenge').classList.contains('status-outrange'),
                 'and the rower is told he is not');

        V.renderChallenge({ kind: 'distance', phase: 'active', target: 350, startDistance: 100,
                            lastDistance: 180, paceStatus: 'ahead' });
        t.eq(sim.text('coaching-challenge'), '80 / 350 m \u2191', 'the distance covered, and the way');
        t.check(sim.document.getElementById('coaching-challenge').classList.contains('status-ahead'),
                 'and the rower is told he is ahead');

        V.renderChallenge({ kind: 'distance', phase: 'active', target: 350, startDistance: 100,
                            lastDistance: 120, paceStatus: 'behind' });
        t.eq(sim.text('coaching-challenge'), '20 / 350 m \u2193', 'the distance covered, and the way');
        t.check(sim.document.getElementById('coaching-challenge').classList.contains('status-behind'),
                 'and the rower is told he is behind');

        V.renderChallenge({ kind: 'distance', phase: 'active', target: 350, startDistance: 100,
                            lastDistance: 140, paceStatus: 'onPace' });
        t.eq(sim.text('coaching-challenge'), '40 / 350 m', 'and when he is on pace, nothing is said');

        V.hideChallenge();
        t.check(!shown(sim, 'coaching-challenge'), 'the indicator can be put away');
      }
    },

    {
      name: 'view/the-coaching-summary-tells-what-happened',
      covers: ['app/controller.js:summarizeCoaching', 'app/coaching_text.js:resolve'],
      async run(t) {
        const sim = await t.boot();
        const events = [
          { type: 'milestone', t: 50, distance: 1000 },
          { type: 'milestone', t: 120, distance: 2000 },
          { type: 'challenge', kind: 'distance', outcome: 'success', tStart: 130, tEnd: 165,
            distanceStart: 360, distanceEnd: 710, target: 350 },
          { type: 'challenge', kind: 'cadence', outcome: 'success', tStart: 200, tEnd: 230,
            reference: 24, targetSpm: 27, inRangeS: 26, totalS: 30 },
          { type: 'challenge', kind: 'distance', outcome: 'interrupted', tStart: 300, tEnd: 310,
            distanceStart: 0, distanceEnd: 50, target: 350 }
        ];
        const sum = sim.ctx.summarizeCoaching(events);

        t.eq(sum.milestonesReached, 2, 'two kilometres were reached');
        t.eq(sum.challengesAttempted, 2, 'two challenges were attempted');
        t.eq(sum.challengesSucceeded, 2, 'both were won');
        t.eq(sum.challenges.length, 2, 'and two are told about');

        t.eq(sum.challenges[0].kind, 'distance', 'the first one is the sprint');
        t.eq(sum.challenges[0].title, 'Sprint \u00b7 350 m', 'named after its distance');
        t.eq(sum.challenges[0].detail, '0:35 \u00b7 first time at this distance',
             'with the time it took');
        t.eq(sum.challenges[0].outcome, 'success', 'and how it ended');

        t.eq(sum.challenges[1].kind, 'cadence', 'the second one is the cadence');
        t.eq(sum.challenges[1].title, 'Cadence \u00b7 27+ spm', 'named after its target');
        t.eq(sum.challenges[1].detail, '26/30s above target \u00b7 success',
             'with the seconds in range');
      }
    },

    {
      name: 'view/the-cadence-recap-counts-whole-seconds',
      covers: ['app/controller.js:summarizeCoaching', 'app/coaching_text.js:cadenceRecap'],
      async run(t) {
        const sim = await t.boot();
        const sum = sim.ctx.summarizeCoaching([
          { type: 'challenge', kind: 'cadence', outcome: 'success', tStart: 10, tEnd: 40,
            reference: 24, targetSpm: 27, inRangeS: 23.48200000000003, totalS: 30.021000000000132 }
        ]);
        t.eq(sum.challenges[0].inRangeS, 23, 'the seconds in range are whole seconds');
        t.eq(sum.challenges[0].totalS, 30, 'the window too');
        t.eq(sum.challenges[0].detail, '23/30s above target \u00b7 success', 'and the recap reads plainly');
        t.eq(sim.ctx.CoachingText.resolve('cadenceRecap', [23.482, 30.021, false]),
          '23/30s above target', 'the text itself rounds as well');
      }
    },
    {
      name: 'view/the-sprint-best-is-remembered',
      covers: ['app/controller.js:recordSprintResult', 'app/controller.js:loadSprintBests'],
      async run(t) {
        const sim = await t.boot();
        t.eq(sim.ctx.recordSprintResult(350, 40), null, 'the first time there is no best');
        t.eq(sim.ctx.recordSprintResult(350, 35), 40, 'the second time the old best comes back');
        t.eq(sim.ctx.recordSprintResult(350, 50), 35, 'and the best is kept, not the last one');
        t.eq(sim.ctx.recordSprintResult(500, 20), null, 'another distance has its own best');
        const kept = sim.localStorage.getItem('sprintBests_guest');
        t.check(!!kept, 'the bests are kept on the phone');
        t.eq(JSON.parse(kept)['350'], 35, 'with the best time for that distance');
      }
    },

    // =================================================================
    // Les splits
    // =================================================================

    {
      name: 'view/a-short-session-is-one-row',
      covers: ['app/splits.js:computeSplitsTable', 'app/splits.js:computePortion', 'app/splits.js:buildSplitBoundaries'],
      async run(t) {
        const sim = await t.boot();
        const samples = steadySamples(30, 3);
        const table = sim.ctx.Splits.computeSplitsTable(samples, 30);

        t.eq(table.version, 3, 'the table says which version it is');
        t.eq(table.rows.length, 1, 'a session shorter than one split is one row');
        t.eq(table.rows[0].duration, '0:30', 'the row says how long it took');
        t.eq(table.rows[0].distance, '90 m', 'and how far');
        t.eq(table.rows[0].pace, '2:46.7', 'and the pace for 500 m');
        t.eq(table.rows[0].cadence, 24, 'and the cadence');
        t.eq(table.rows[0].hr, '\u2014', 'and no heart rate without a strap');
        t.eq(table.rows[0].insufficientData, false, 'and it is not missing anything');

        t.eq(table.total.duration, '0:30', 'the total says how long the session was');
        t.eq(table.total.distance, '90 m', 'and how far');
        t.eq(table.total.pace, '2:46.7', 'and the pace for 500 m');
        t.eq(table.total.cadence, 24, 'and the cadence');
      }
    },

    {
      name: 'view/the-rows-are-every-500-metres',
      covers: ['app/splits.js:buildSplitBoundaries', 'app/splits.js:findTimeAtDistance',
               'app/splits.js:interpAt'],
      async run(t) {
        const sim = await t.boot();
        const samples = steadySamples(400, 5);
        const table = sim.ctx.Splits.computeSplitsTable(samples, 400);

        t.eq(table.rows.length, 4, 'two kilometres make four rows of 500 m');
        for (let i = 0; i < table.rows.length; i++) {
          t.eq(table.rows[i].distance, '500 m', 'row ' + (i + 1) + ' is 500 m long');
          t.eq(table.rows[i].duration, '1:40', 'row ' + (i + 1) + ' took a hundred seconds');
          t.eq(table.rows[i].pace, '1:40.0', 'row ' + (i + 1) + ' at that pace');
          t.eq(table.rows[i].cadence, 24, 'row ' + (i + 1) + ' at that cadence');
        }
        t.eq(table.total.duration, '6:40', 'the total says how long the session was');
        t.eq(table.total.distance, '2000 m', 'and how far');
        t.eq(table.total.cadence, 24, 'and the cadence');
      }
    },

    {
      name: 'view/the-split-grows-with-the-session',
      covers: ['app/splits.js:pickSplitMeters', 'app/splits.js:buildSplitBoundaries'],
      async run(t) {
        const sim = await t.boot();
        const pick = sim.ctx.Splits._internals.pickSplitMeters;
        t.eq(pick(1000), 500, 'up to 5 km, the rows are 500 m long');
        t.eq(pick(5000), 500, 'and still at 5 km');
        t.eq(pick(5001), 1000, 'past 5 km, the rows are 1000 m long');
        t.eq(pick(10000), 1000, 'and still at 10 km');
        t.eq(pick(10001), 2000, 'past 10 km, the rows are 2000 m long');
        t.eq(pick(20000), 2000, 'and still at 20 km');
        t.eq(pick(20001), 5000, 'past 20 km, the rows are 5000 m long');
        t.eq(pick(1000000), 5000, 'and they never grow further');

        // Et la table suit : six kilometres font des rows de 1000 m.
        const samples = steadySamples(1200, 5);
        const table = sim.ctx.Splits.computeSplitsTable(samples, 1200);
        t.eq(table.rows.length, 6, 'six kilometres make six rows');
        t.eq(table.rows[0].distance, '1000 m', 'the first row is 1000 m long');
        t.eq(table.rows[5].distance, '1000 m', 'and so is the last');
        t.eq(table.total.distance, '6000 m', 'the total says how far');
      }
    },

    {
      name: 'view/a-gap-makes-the-rows-unreadable',
      covers: ['app/splits.js:hasGapAt', 'app/splits.js:computePortion', 'app/splits.js:hrCoverage'],
      async run(t) {
        const sim = await t.boot();
        // Le rameur rame, puis le Bluetooth se tait neuf secondes : le
        // 500 m est passe pendant ce silence.
        const samples = [
          sample(0, 0, 0, 24, 150),
          sample(1, 100, 4, 24, 150),
          sample(10, 600, 6, 24, 150),
          sample(11, 800, 8, 24, 150)
        ];
        const table = sim.ctx.Splits.computeSplitsTable(samples, 11);

        t.eq(table.rows.length, 2, 'the 500 m row and what is left of it');
        t.eq(table.rows[0].insufficientData, true, 'the first row crosses the silence');
        t.eq(table.rows[0].distance, '\u2014', 'so it shows no distance');
        t.eq(table.rows[0].pace, '\u2014', 'no pace');
        t.eq(table.rows[0].cadence, '\u2014', 'no cadence');
        t.eq(table.rows[1].insufficientData, true, 'the second row starts inside the silence');
        t.eq(table.rows[1].distance, '\u2014', 'so it shows no distance either');

        // Le total, lui, commence et finit sur une vraie mesure.
        t.eq(table.total.distance, '800 m', 'the total still says how far the rower went');
        t.eq(table.total.duration, '0:11', 'and how long it took');
        t.check(!/NaN|undefined/.test(JSON.stringify(table)), 'and nothing in the table is broken');
      }
    },

    {
      name: 'view/without-a-heart-rate-there-is-no-average',
      covers: ['app/splits.js:hrCoverage', 'app/splits.js:computePortion', 'app/splits.js:formatIntOrDash'],
      async run(t) {
        const sim = await t.boot();
        const samples = steadySamples(30, 3);
        const table = sim.ctx.Splits.computeSplitsTable(samples, 30);
        t.eq(table.rows[0].hr, '\u2014', 'the row has no heart rate');
        t.eq(table.total.hr, '\u2014', 'and neither has the total');
      }
    },

    {
      name: 'view/with-a-heart-rate-there-is-one',
      covers: ['app/splits.js:hrCoverage', 'app/splits.js:computePortion'],
      async run(t) {
        const sim = await t.boot();
        const samples = steadySamples(30, 3, { hr: 140 });
        const table = sim.ctx.Splits.computeSplitsTable(samples, 30);
        t.eq(table.rows[0].hr, 140, 'the row has the heart rate');
        t.eq(table.total.hr, 140, 'and so does the total');
      }
    },

    {
      name: 'view/a-heart-rate-on-part-of-the-session-is-not-enough',
      covers: ['app/splits.js:hrCoverage', 'app/splits.js:HR_COVERAGE_MIN'],
      async run(t) {
        const sim = await t.boot();
        // La ceinture n'a repondu que pendant la premiere moitie.
        const samples = steadySamples(19, 3).map((s) => (s.time <= 9 ? s : Object.assign({}, s, { hr: null })));
        const table = sim.ctx.Splits.computeSplitsTable(samples, 19);
        t.eq(table.rows[0].hr, '\u2014', 'half a heart rate is no heart rate');
        t.eq(table.total.hr, '\u2014', 'not even for the whole session');
      }
    },

    {
      name: 'view/an-empty-session-has-one-empty-row',
      covers: ['app/splits.js:computeSplitsTable', 'app/splits.js:computePortion'],
      async run(t) {
        const sim = await t.boot();
        const table = sim.ctx.Splits.computeSplitsTable([], 0);
        t.eq(table.rows.length, 1, 'a session with nothing in it has one row');
        t.eq(table.rows[0].duration, '0:00', 'of no time');
        t.eq(table.rows[0].distance, '\u2014', 'and no distance');
        t.eq(table.rows[0].pace, '\u2014', 'and no pace');
        t.eq(table.rows[0].cadence, '\u2014', 'and no cadence');
        t.eq(table.rows[0].hr, '\u2014', 'and no heart rate');
        t.eq(table.rows[0].insufficientData, true, 'and it says the data was not enough');
        t.eq(table.total.distance, '\u2014', 'the total has no distance either');
      }
    },

    {
      name: 'view/the-time-of-the-session-is-read-from-the-last-sample',
      covers: ['app/splits.js:computeSplitsTable'],
      async run(t) {
        const sim = await t.boot();
        const samples = steadySamples(30, 3);
        const table = sim.ctx.Splits.computeSplitsTable(samples);
        t.eq(table.total.duration, '0:30', 'without a duration the table takes the last sample');
        t.eq(table.rows.length, 1, 'and the rows are the same');
      }
    },

    {
      name: 'view/the-time-is-read-as-minutes-and-seconds',
      covers: ['app/splits.js:formatTime'],
      async run(t) {
        const sim = await t.boot();
        const f = sim.ctx.Splits._internals.formatTime;
        t.eq(f(0), '0:00', 'zero seconds');
        t.eq(f(9), '0:09', 'nine seconds');
        t.eq(f(65), '1:05', 'a minute and five seconds');
        t.eq(f(600), '10:00', 'ten minutes');
        t.eq(f(59.6), '1:00', 'fifty-nine and a half seconds is a minute');
        t.eq(f(3600), '1:00:00', 'an hour has three numbers');
        t.eq(f(3725), '1:02:05', 'and so does an hour and a bit');
        t.eq(f(-5), '0:00', 'a negative time is no time');
      }
    },

    {
      name: 'view/the-pace-is-read-as-minutes-and-tenths',
      covers: ['app/splits.js:formatPace'],
      async run(t) {
        const sim = await t.boot();
        const f = sim.ctx.Splits._internals.formatPace;
        t.eq(f(100), '1:40.0', 'a hundred seconds for 500 m');
        t.eq(f(9.5), '0:09.5', 'nine and a half seconds');
        t.eq(f(59.96), '1:00.0', 'just under a minute is a minute');
        t.eq(f(65.5), '1:05.5', 'a minute and a bit');
        t.eq(f(0), '\u2014', 'no pace is a dash');
        t.eq(f(null), '\u2014', 'and so is a pace that is not there');
        t.eq(f(-5), '\u2014', 'and so is a pace that makes no sense');
        t.eq(f(NaN), '\u2014', 'and so is a broken one');
      }
    },

    {
      name: 'view/a-distance-that-goes-back-does-not-hang-the-table',
      covers: ['app/splits.js:buildSplitBoundaries', 'app/splits.js:findTimeAtDistance'],
      async run(t) {
        const sim = await t.boot();
        // La machine a remis son compteur a zero au milieu : la distance
        // recule. La table doit quand meme se construire.
        const samples = [
          sample(0, 0, 0, 24, 150),
          sample(1, 1000, 20, 24, 150),
          sample(2, 10, 1, 24, 150)
        ];
        const table = sim.ctx.Splits.computeSplitsTable(samples, 1.5);
        t.eq(table.rows.length, 1, 'the table is built');
        t.check(!/NaN|undefined/.test(JSON.stringify(table)), 'and holds nothing broken');
        t.eq(table.total.distance, '505 m', 'and says what it could measure');
      }
    },

    {
      name: 'view/the-splits-are-on-the-end-of-session-screen',
      covers: ['app/splits.js:computeSplitsTable', 'app/view.js:renderSplitsTable',
               'app/controller.js:onBeforeSave'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 30 });
        await sim.save();

        const el = sim.document.getElementById('pw-splits-table');
        t.eq(el.style.display, '', 'the splits are shown at the end of the session');
        t.includes(el.textContent, 'SPLITS', 'with their title');
        t.includes(el.textContent, '1 split', 'and how many rows there are');
        t.includes(el.textContent, '/500M', 'and the column that says the pace');
        t.includes(el.textContent, 'TIME', 'and the column that says the time');
        t.check(el.querySelectorAll('tr').length === 3, 'a heading, the total and the row (' +
                 el.querySelectorAll('tr').length + ')');
        t.check(el.querySelector('.pw-splits-total') !== null, 'the total is its own line');

        // Une seance plus longue : plusieurs rows, et le compte au pluriel.
        const longer = await t.boot();
        await t.helpers.loggedIn(longer);
        await t.helpers.connected(longer);
        const frames = erg.ergSession({ seconds: 200, intervalMs: 1000 });
        await longer.row(frames, { step: 100 });
        await longer.save();
        t.includes(longer.html('pw-splits-table'), '2 splits',
                   'a session of more than 500 m has two rows, and says so');
      }
    },

    // =================================================================
    // L'ecran de fin de seance
    // =================================================================

    {
      name: 'view/a-session-with-a-hole-in-it-says-so-in-the-table',
      covers: ['app/splits.js:hasGapAt', 'app/view.js:renderSplitsTable',
               'app/ftms_integration.js:recordSample'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);

        // Vingt metres par seconde, puis quatre secondes de silence : le
        // Bluetooth se tait au milieu du 500 m.
        const before = erg.ergSession({ seconds: 24, intervalMs: 1000, effort: fastEffort });
        const after = erg.ergSession({ seconds: 16, intervalMs: 1000, effort: fastEffort,
                                       startAt: 28000, startDistance: 560 });
        await sim.row(before.concat(after), { step: 100 });

        t.eq(sim.phase(), 'ACTIVE', 'the session carries on through the silence');
        const samples = sim.ctx.FtmsInternals.getSession().samples;
        let gap = 0;
        for (let i = 1; i < samples.length; i++) {
          if (samples[i].time - samples[i - 1].time > 3) gap = samples[i].time - samples[i - 1].time;
        }
        t.check(gap > 3, 'and there is a hole in the measures (' + gap.toFixed(1) + ' s)');

        await sim.save();
        const html = sim.html('pw-splits-table');
        t.includes(html, 'insufficient data', 'the table says the row cannot be read');
        t.includes(html, 'pw-insufficient', 'and says it in its own way');
        t.excludes(html, '500 m', 'and does not invent the distance it could not measure');
      }
    },

    {
      name: 'view/the-end-of-the-session-says-where-it-went',
      covers: ['app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();

        sim.call('renderPostWorkout', 'online', true, null, null, null);
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'the rower is told it is saved');
        t.eq(sim.text('pw-subtitle'), 'synced to your account', 'and that it went to the account');

        sim.call('renderPostWorkout', 'offline', true, null, null, null);
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'it is still saved');
        t.eq(sim.text('pw-subtitle'), 'stored offline, will sync on next login',
             'and it says it will go up later');

        sim.call('renderPostWorkout', 'error', true, null, null, null);
        t.eq(sim.text('pw-title'), 'SAVE FAILED', 'and it says so when it could not be saved');
        t.eq(sim.text('pw-subtitle'), 'could not store your workout', 'in plain words');

        sim.call('renderPostWorkout', null, true, null, null, null);
        t.eq(sim.text('pw-title'), 'WORKOUT ENDED', 'and when it was not saved at all');
        t.eq(sim.text('pw-subtitle'), 'not saved', 'it says so');
      }
    },

    {
      name: 'view/the-workouts-button-is-only-there-with-an-account',
      covers: ['app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderPostWorkout', 'online', true, null, null, null);
        t.eq(display(sim, 'pw-workouts-btn'), '', 'with an account the button is there');
        sim.call('renderPostWorkout', 'online', false, null, null, null);
        t.eq(display(sim, 'pw-workouts-btn'), 'none', 'without one there is nowhere to go');
      }
    },

    {
      name: 'view/the-score-is-on-the-end-of-session-screen',
      covers: ['app/view.js:renderRunScore', 'app/controller.js:onBeforeSave', 'app/run_score.js:summarize'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        // CARP QUEST : le jeu est allume, le score compte.
        sim.click('#game-panel-rows .gi-row[data-mode="run"]');
        await sim.advance(50);
        await t.helpers.row(sim, { seconds: 10 });
        await sim.save();

        const html = sim.html('pw-run-score');
        t.eq(display(sim, 'pw-run-score'), '', 'the score is shown at the end of the session');
        t.includes(html, 'SCORE', 'with its label');
        t.includes(html, 'pw-run-score-value', 'and the number of its own');
        t.check(/pw-run-score-value">[0-9]+</.test(html), 'and the number is a number: ' + html);
      }
    },

    {
      name: 'view/a-session-without-the-game-shows-no-score',
      covers: ['app/view.js:renderRunScore', 'app/controller.js:onBeforeSave'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        // GUIDED : le jeu est eteint, donc pas de score.
        await t.helpers.row(sim, { seconds: 10 });
        await sim.save();

        t.eq(display(sim, 'pw-run-score'), 'none', 'no score is shown');
        t.eq(sim.html('pw-run-score'), '', 'and nothing is written there');
      }
    },

    {
      name: 'view/the-koi-and-the-ghost-are-on-the-end-of-session-screen',
      covers: ['app/view.js:renderRunScore'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderPostWorkout', 'online', true, null, null, {
          score: 1234,
          fish: { name: 'koi', count: 2 },
          livery: { key: 'dawn', name: 'Sunrise', changed: true },
          ghost: { gapM: 42, at: 30, playerDistance: 100, ghostDistance: 58 }
        });
        const html = sim.html('pw-run-score');
        t.includes(html, '1234', 'the score is there');
        t.includes(html, 'SCORE', 'with its label');
        t.includes(html, '2 koi landed', 'the koi, and how many');
        t.includes(html, 'new livery: Sunrise', 'the livery the boat wore');
        t.includes(html, '42 m ahead of ghost', 'and the race against the ghost');

        sim.call('renderPostWorkout', 'online', true, null, null, {
          score: 10,
          fish: { name: 'koi', count: 1 },
          livery: { key: 'dawn', name: 'Sunrise', changed: false },
          ghost: { gapM: -42, at: 30, playerDistance: 58, ghostDistance: 100 }
        });
        const html2 = sim.html('pw-run-score');
        t.includes(html2, 'koi landed', 'one koi, and no number in front of it');
        t.excludes(html2, 'new livery', 'the livery that did not change is not said');
        t.includes(html2, '42 m behind ghost', 'and the race, the other way round');
      }
    },

    {
      name: 'view/the-challenges-are-shown-with-the-splits',
      covers: ['app/view.js:renderCoachingSummary', 'app/view.js:renderSplitsTable'],
      async run(t) {
        const sim = await t.boot();
        const summary = {
          milestonesReached: 1,
          challengesAttempted: 2,
          challengesSucceeded: 1,
          challenges: [
            { kind: 'distance', outcome: 'success', meters: 350, elapsedS: 35, prevBestS: null,
              title: 'Sprint \u00b7 350 m', detail: '0:35 \u00b7 first time at this distance' },
            { kind: 'cadence', outcome: 'ignored', reference: 24, targetSpm: 27,
              inRangeS: 3, totalS: 30,
              title: 'Cadence \u00b7 27+ spm', detail: '3/30s above target' }
          ]
        };
        const samples = steadySamples(30, 3);
        const table = sim.ctx.Splits.computeSplitsTable(samples, 30);

        sim.call('renderPostWorkout', 'online', true, table, summary, null);

        const coach = sim.document.getElementById('pw-coaching-summary');
        t.eq(coach.style.display, '', 'the challenges are shown');
        t.includes(coach.textContent, 'CHALLENGES', 'with their title');
        t.includes(coach.textContent, 'Sprint \u00b7 350 m', 'and the name of the first');
        t.includes(coach.textContent, 'Cadence \u00b7 27+ spm', 'and of the second');
        t.includes(coach.textContent, 'Success', 'and that the first was won');
        t.includes(coach.textContent, 'Not completed', 'and that the second was not');
        t.check(coach.querySelector('.pw-challenge-card.success') !== null,
                 'the one that was won is the one that shows it');

        const splits = sim.document.getElementById('pw-splits-table');
        t.eq(splits.style.display, '', 'the splits are shown too');
        t.includes(splits.textContent, 'SPLITS', 'with their title');
      }
    },

    {
      name: 'view/a-session-without-challenges-hides-their-section',
      covers: ['app/view.js:renderCoachingSummary', 'app/view.js:renderSplitsTable'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderPostWorkout', 'online', true, null, null, null);
        t.eq(display(sim, 'pw-coaching-summary'), 'none', 'no challenges, no section');
        t.eq(sim.html('pw-coaching-summary'), '', 'and nothing written in it');
        t.eq(display(sim, 'pw-splits-table'), 'none', 'no splits, no section either');
        t.eq(display(sim, 'pw-run-score'), 'none', 'and no score');
      }
    },

    {
      name: 'view/the-workouts-button-takes-the-rower-to-their-workouts',
      covers: ['app/controller.js:postWorkoutGoWorkouts'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });
        await sim.save();
        t.eq(sim.ui().overlay, 'postWorkout', 'the card of the end of the session is up');

        sim.click('pw-workouts-btn');
        await sim.advance(50);
        t.eq(sim.ui().overlay, null, 'the card is closed');
        t.eq(sim.ui().screen, 'home', 'and the rower is on the home screen');
      }
    },

    {
      name: 'view/the-login-button-takes-the-rower-to-the-login-screen',
      covers: ['app/controller.js:postWorkoutGoLogin'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });
        await sim.save();
        t.eq(sim.ui().overlay, 'postWorkout', 'the card of the end of the session is up');

        sim.click('#post-workout .ftms-btn.secondary');
        await sim.advance(50);
        t.eq(sim.ui().overlay, null, 'the card is closed');
        t.eq(sim.ui().screen, 'login', 'and the rower is asked to log in');
      }
    },

    {
      name: 'view/the-end-of-the-session-comes-up-over-the-app',
      covers: ['app/controller.js:onWorkoutComplete', 'app/view.js:renderPostWorkout'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });

        sim.call('onWorkoutComplete', 'online', { splitsTable: null, coachingSummary: null, runScore: null });
        t.eq(sim.ui().overlay, 'postWorkout', 'the end of the session is announced');
        t.check(shown(sim, 'post-workout'), 'and the card is up');
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'saying it was saved');
        t.check(!shown(sim, 'exit-confirm'), 'and no other card is in the way');
      }
    },

    // =================================================================
    // Les ecrans et les boutons
    // =================================================================

    {
      name: 'view/the-top-bar-is-hidden-on-the-water',
      covers: ['app/view.js:render', 'app/view.js:goScreen'],
      async run(t) {
        const sim = await t.boot();
        t.check(sim.document.getElementById('topbar').classList.contains('visible'),
                 'the top bar is there at the start');
        t.check(sim.document.body.classList.contains('with-bar'), 'and the page knows it');

        sim.call('goScreen', 'rowing');
        t.check(!sim.document.getElementById('topbar').classList.contains('visible'),
                 'on the water the top bar is gone');
        t.check(!sim.document.body.classList.contains('with-bar'), 'and the page knows it');

        sim.call('goScreen', 'login');
        t.check(sim.document.getElementById('topbar').classList.contains('visible'),
                 'and it is back on the other screens');
        t.check(sim.document.body.classList.contains('with-bar'), 'and the page knows it again');
      }
    },

    {
      name: 'view/only-one-screen-is-shown-at-a-time',
      covers: ['app/view.js:render', 'app/view.js:goScreen'],
      async run(t) {
        const sim = await t.boot();
        t.check(active(sim, 'screen-login'), 'the login screen is the one that is shown');
        t.check(!active(sim, 'screen-scan'), 'and not the others');

        sim.call('goScreen', 'scan');
        t.check(active(sim, 'screen-scan'), 'the scan screen takes its place');
        t.check(!active(sim, 'screen-login'), 'and the login screen goes away');

        sim.call('goScreen', 'connecting');
        t.check(active(sim, 'screen-connecting'), 'then the connecting screen');
        t.check(!active(sim, 'screen-scan'), 'and the scan screen goes away');
      }
    },

    {
      name: 'view/the-top-bar-buttons-follow-the-connection',
      covers: ['app/view.js:render', 'app/view.js:setDisplay'],
      async run(t) {
        const sim = await t.boot();
        t.eq(display(sim, 'tbar-scan-btn'), '', 'the scan button is there when nothing is connected');
        t.eq(display(sim, 'tbar-row-btn'), 'none', 'the row button is not');
        t.eq(display(sim, 'tbar-disconnect-btn'), 'none', 'the disconnect button is not');

        sim.call('goScreen', 'connecting');
        t.eq(display(sim, 'tbar-scan-btn'), 'none', 'the scan button goes away while connecting');

        sim.ui().connected = true;
        sim.call('render');
        t.eq(display(sim, 'tbar-disconnect-btn'), '', 'the disconnect button is there once connected');
        t.eq(display(sim, 'tbar-row-btn'), '', 'and so is the row button');

        sim.call('goScreen', 'ready');
        t.eq(display(sim, 'tbar-row-btn'), 'none', 'the row button goes away on the start menu');
        t.eq(display(sim, 'tbar-scan-btn'), 'none', 'and so does the scan button');

        // Le build de developpement a un bouton de plus.
        const dbg = await t.boot({ search: '?debug=true' });
        t.eq(dbg.ui().debug, true, 'the app knows it is a debug build');
        t.eq(display(dbg, 'tbar-debug-btn'), '', 'and offers the debug button');
        t.eq(display(dbg, 'tbar-scan-btn'), '', 'the other buttons are still there');
      }
    },

    {
      name: 'view/only-one-card-is-shown-at-a-time',
      covers: ['app/view.js:openOverlay', 'app/view.js:closeOverlay'],
      async run(t) {
        const sim = await t.boot();
        t.check(!shown(sim, 'exit-confirm'), 'no card at the start');

        sim.call('openOverlay', 'exitConfirm');
        t.eq(sim.ui().overlay, 'exitConfirm', 'the exit card is up');
        t.check(shown(sim, 'exit-confirm'), 'and it is shown');
        t.check(!shown(sim, 'post-workout'), 'the workout card is not');
        t.check(!shown(sim, 'register-success'), 'nor the registration one');
        t.check(!shown(sim, 'reconnect-overlay'), 'nor the reconnect one');

        sim.call('openOverlay', 'postWorkout');
        t.check(shown(sim, 'post-workout'), 'the workout card takes its place');
        t.check(!shown(sim, 'exit-confirm'), 'and the exit card goes away');

        sim.call('closeOverlay');
        t.check(!shown(sim, 'post-workout'), 'closing puts every card away');
        t.eq(sim.ui().overlay, null, 'and the app knows there is none');
      }
    },

    {
      name: 'view/the-scan-shows-what-it-is-doing',
      covers: ['app/view.js:render', 'app/view.js:renderScanSearching', 'app/controller.js:startScan'],
      async run(t) {
        const sim = await t.boot();
        t.eq(display(sim, 'scan-idle'), 'flex', 'the idle scan is shown');
        t.eq(display(sim, 'scan-active'), 'none', 'and the searching one is not');

        await sim.scan();
        t.eq(display(sim, 'scan-idle'), 'none', 'the idle scan goes away');
        t.eq(display(sim, 'scan-active'), 'flex', 'and the searching one comes');
        t.eq(sim.text('scan-label'), 'SCANNING...', 'the app says it is looking');
        t.eq(sim.ui().screen, 'scan', 'and it is on the scan screen');
      }
    },

    {
      name: 'view/the-scan-looks-for-the-rower-it-remembered',
      covers: ['app/view.js:renderScanSearching', 'app/controller.js:getRememberedDevice'],
      async run(t) {
        const sim = await t.boot({
          setup(w) {
            w.localStorage.setItem('xesync_last_device',
              JSON.stringify({ id: 'AA:BB:CC:DD:EE:FF', name: 'XEBEX Air' }));
          }
        });
        await sim.scan();
        t.eq(sim.text('scan-label'), 'LOOKING FOR XEBEX AIR...',
             'the app looks for the rower it knows');
      }
    },

    {
      name: 'view/a-scan-that-cannot-be-done-says-so',
      covers: ['app/view.js:renderScanError'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderScanError', 'BLUETOOTH IS OFF');
        t.eq(sim.text('scan-label'), 'BLUETOOTH', 'the app says what is wrong');
        t.includes(sim.text('device-list'), 'BLUETOOTH IS OFF', 'and says it where the list was');
        t.eq(display(sim, 'pulse-ring'), 'none', 'the searching ring goes away');

        // Un message qui ressemble a du texte ne doit pas etre lu comme du texte.
        sim.call('renderScanError', '<b>off</b>');
        t.includes(sim.html('device-list'), '&lt;b&gt;off&lt;/b&gt;', 'the message is escaped');
        t.excludes(sim.html('device-list'), '<b>off</b>', 'and it is not read as markup');
      }
    },

    {
      name: 'view/the-list-of-rowers-shows-what-was-found',
      covers: ['app/view.js:renderDeviceList'],
      async run(t) {
        const sim = await t.boot();
        let picked = null;
        sim.call('renderDeviceList', [
          { id: 'AA:BB:CC:DD:EE:FF', name: 'XEBEX Air' },
          { id: '11:22:33:44:55:66', name: 'RowErg' }
        ], (d) => { picked = d; });

        t.eq(sim.text('scan-label'), 'SELECT ROWER', 'the app asks the rower to choose');
        t.eq(sim.document.querySelectorAll('#device-list .device-item').length, 2, 'both rowers are listed');
        t.includes(sim.text('device-list'), 'XEBEX Air', 'the first one is named');
        t.includes(sim.text('device-list'), 'AA:BB:CC:DD:EE:FF', 'and carries its address');
        t.includes(sim.text('device-list'), 'RowErg', 'and so is the second');

        sim.click('#device-list .device-item');
        t.check(picked !== null, 'tapping one picks it');
        t.eq(picked.name, 'XEBEX Air', 'the one that was tapped');
      }
    },

    {
      name: 'view/an-empty-list-of-rowers-says-so',
      covers: ['app/view.js:renderDeviceList'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderDeviceList', [], () => {});
        t.includes(sim.text('device-list'), 'No rower found', 'the app says the room is empty');
        t.eq(sim.document.querySelectorAll('#device-list .device-item').length, 0, 'and lists nobody');
      }
    },

    {
      name: 'view/the-badge-shows-the-initials-of-the-rower',
      covers: ['app/view.js:setUserBadge', 'app/controller.js:setSession'],
      async run(t) {
        const sim = await t.boot();
        sim.call('setUserBadge', 'alice');
        t.eq(sim.text('tbar-user'), 'AL', 'the badge shows the first two letters');
        t.includes(sim.html('tbar-user'), 'tbar-avatar', 'in a circle');
        sim.call('setUserBadge', '');
        t.eq(sim.text('tbar-user'), '', 'and nothing at all when nobody is logged in');
      }
    },

    {
      name: 'view/the-status-lines-say-what-happened',
      covers: ['app/view.js:setLoginStatus', 'app/view.js:setRegisterStatus'],
      async run(t) {
        const sim = await t.boot();
        sim.call('setLoginStatus', 'Wrong password. Type it again.');
        t.eq(sim.text('login-status'), 'Wrong password. Type it again.',
             'the login screen says what went wrong');

        sim.call('setRegisterStatus', 'All fields required', false);
        t.eq(sim.text('register-status'), 'All fields required', 'the registration screen too');
        t.eq(sim.document.getElementById('register-status').style.color, '#f44336',
             'in red when it is a refusal');
        sim.call('setRegisterStatus', 'Account created', true);
        t.eq(sim.document.getElementById('register-status').style.color, '#00A2E8',
             'and in blue when it worked');
      }
    },

    {
      name: 'view/the-connecting-label-says-what-is-happening',
      covers: ['app/view.js:setConnectingLabel', 'app/controller.js:onConnectResult'],
      async run(t) {
        const sim = await t.boot();
        sim.call('setConnectingLabel', 'CONNECTING...');
        t.eq(sim.text('connecting-label'), 'CONNECTING...', 'the app says it is connecting');

        // Une connexion qui echoue : l'app le dit, puis rend la main.
        const failing = await t.boot();
        failing.native._setConnectError('Bluetooth off');
        await failing.scan();
        await failing.pushDevice('AA:BB:CC:DD:EE:FF', 'XEBEX Air');
        await failing.pickDevice(0);
        await failing.advance(200);
        t.eq(failing.ui().screen, 'connecting', 'the app is on the connecting screen');
        t.eq(failing.text('connecting-label'), 'Bluetooth off', 'and says what the phone said');
        await failing.advance(2000);
        t.eq(failing.ui().screen, 'scan', 'then it goes back to the scan');
      }
    },

    {
      name: 'view/the-loading-overlay-comes-and-goes',
      covers: ['app/view.js:showLoadingOverlay', 'app/view.js:hideLoadingOverlay'],
      async run(t) {
        const sim = await t.boot();
        t.check(shown(sim, 'loading-overlay'), 'the loading overlay is up when the app starts');
        sim.call('hideLoadingOverlay');
        t.check(!shown(sim, 'loading-overlay'), 'and it goes down when the scene is ready');
        sim.call('showLoadingOverlay');
        t.check(shown(sim, 'loading-overlay'), 'and comes back when the app is busy');
      }
    },

    {
      name: 'view/the-boot-splash-goes-away',
      covers: ['app/view.js:hideBootSplash', 'app/controller.js:finishBoot'],
      async run(t) {
        const sim = await t.boot({ bootMs: 0 });
        t.check(sim.document.getElementById('boot-splash'), 'the splash is up while the app starts');
        t.check(sim.document.getElementById('boot-splash').classList.contains('hidden'),
                 'and the app has already hidden it: there is no session to come back to');

        await sim.advance(400);
        t.eq(sim.document.getElementById('boot-splash'), null, 'and then taken away');

        // Le splash n'y est plus : l'app ne casse rien.
        sim.call('hideBootSplash');
        t.eq(sim.document.getElementById('boot-splash'), null, 'and hiding it again is harmless');

        const booted = await t.boot();
        t.eq(booted.document.getElementById('boot-splash'), null,
             'a normal start leaves no splash behind');
      }
    },

    {
      name: 'view/the-offline-notice-is-only-on-the-login-screen',
      covers: ['app/view.js:render', 'app/controller.js:goOffline'],
      async run(t) {
        const sim = await t.boot({ online: false });
        t.eq(sim.ui().offline, true, 'the app knows it is alone');
        t.check(sim.visible('offline-notice'), 'the login screen says so');
        t.check(sim.visible('scan-offline-msg'), 'and the scan screen has its own message ready');

        sim.call('goOffline');
        t.eq(sim.ui().screen, 'scan', 'the app goes to the scan screen');
        t.check(!sim.visible('offline-notice'), 'the login notice goes away with the screen');
        t.check(sim.visible('scan-offline-msg'), 'and the scan screen takes over');
      }
    },

    {
      name: 'view/the-capture-badge-says-what-the-server-is-doing',
      covers: ['app/view.js:setCaptureBadge'],
      async run(t) {
        const sim = await t.boot();
        sim.call('setCaptureBadge', { server: 'ok', frames: 10, sent: 10 });
        t.eq(sim.text('capture-badge'), 'REC \u00b7 server OK \u00b7 10 frames \u00b7 sent 10',
             'the badge says the server answered');
        t.eq(sim.document.getElementById('capture-badge').className, 'ok', 'and it is green');

        sim.call('setCaptureBadge', { server: 'down', frames: 10, sent: 8 });
        t.includes(sim.text('capture-badge'), 'server UNREACHABLE', 'the badge says the server is not there');
        t.eq(sim.document.getElementById('capture-badge').className, 'err', 'and it is red');

        sim.call('setCaptureBadge', { server: 'ok', frames: 12, sent: 10, queued: 2, lastError: 'timeout' });
        t.includes(sim.text('capture-badge'), '2 waiting', 'the badge says what is waiting');
        t.includes(sim.text('capture-badge'), 'timeout', 'and why');

        // Un script qui parle avant que la page ait un corps : le badge
        // attend.
        const body = sim.document.body;
        sim.document.body = null;
        sim.call('setCaptureBadge', { server: 'down', frames: 99, sent: 99 });
        t.includes(sim.text('capture-badge'), 'timeout', 'and the badge is left alone');
        sim.document.body = body;
      }
    },

    {
      name: 'view/the-text-of-the-app-is-never-read-as-code',
      covers: ['app/view.js:escHtml'],
      async run(t) {
        const sim = await t.boot();
        t.eq(sim.ctx.escHtml('<b>'), '&lt;b&gt;', 'the brackets are escaped');
        t.eq(sim.ctx.escHtml('a & b'), 'a &amp; b', 'and the ampersand');
        t.eq(sim.ctx.escHtml('plain'), 'plain', 'and plain text is left alone');
      }
    },

    // =================================================================
    // Le parcours du jour
    // =================================================================

    {
      name: 'view/the-conditions-of-the-day-are-the-same-for-everyone',
      covers: ['app/daily_course.js:forDate', 'app/daily_course.js:hashString'],
      async run(t) {
        const sim = await t.boot();
        const when = new Date(2024, 0, 2, 3, 4, 5);
        const a = sim.ctx.DailyCourse.forDate(when);
        const b = sim.ctx.DailyCourse.forDate(new Date(2024, 0, 2, 3, 4, 5));
        t.eq(a.key, '2024-01-02', 'the day is named');
        t.eq(a.seed, b.seed, 'the same day gives the same seed');
        t.eq(a.dayIndex, b.dayIndex, 'and the same sky');
        t.check(Number.isInteger(a.seed), 'the seed is a whole number');
        t.check(a.dayIndex >= 0 && a.dayIndex < 1000, 'and the sky is one of a thousand');
      }
    },

    {
      name: 'view/the-conditions-change-with-the-hour',
      covers: ['app/daily_course.js:forDate', 'app/daily_course.js:hourKey'],
      async run(t) {
        const sim = await t.boot();
        const morning = sim.ctx.DailyCourse.forDate(new Date(2024, 0, 2, 3, 4, 5));
        const afternoon = sim.ctx.DailyCourse.forDate(new Date(2024, 0, 2, 15, 4, 5));
        t.eq(morning.key, afternoon.key, 'it is the same day');
        t.eq(morning.seed, afternoon.seed, 'the day itself does not change');
        t.ne(morning.dayIndex, afternoon.dayIndex, 'but the sky does');
        t.eq(sim.ctx.DailyCourse.hashString('2024-01-02-03'),
             sim.ctx.DailyCourse.hashString('2024-01-02-03'), 'the same hour gives the same hash');
        t.ne(sim.ctx.DailyCourse.hashString('2024-01-02-03'),
             sim.ctx.DailyCourse.hashString('2024-01-02-15'), 'and another hour another');
      }
    },

    {
      name: 'view/the-day-is-the-local-day',
      covers: ['app/daily_course.js:dateKey'],
      async run(t) {
        const sim = await t.boot();
        const key = sim.ctx.DailyCourse.dateKey;
        t.eq(key(new Date(2024, 0, 2, 0, 30)), '2024-01-02', 'the first of January');
        t.eq(key(new Date(2024, 11, 31, 23, 59)), '2024-12-31', 'the last day of the year');
        t.eq(key(new Date(2024, 8, 9, 12, 0)), '2024-09-09', 'and a day in September');
      }
    },

    // =================================================================
    // Ce que le controleur pilote
    // =================================================================

    {
      name: 'view/the-start-menu-waits-for-the-first-stroke',
      covers: ['app/controller.js:enterRowing', 'app/controller.js:onFtmsSessionStart', 'app/view.js:goScreen'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        t.eq(sim.ui().screen, 'ready', 'the app waits for the first stroke');
        t.check(active(sim, 'screen-ready'), 'and the start menu is the screen that is shown');
        t.check(!active(sim, 'screen-rowing'), 'the water is not');

        await t.helpers.row(sim, { seconds: 3 });
        t.eq(sim.ui().screen, 'rowing', 'the session gets the water');
        t.check(active(sim, 'screen-rowing'), 'and the rowing screen is the one that is shown');
        t.check(!active(sim, 'screen-ready'), 'and the start menu goes away');
      }
    },

    {
      name: 'view/the-session-ends-on-the-connection-screen',
      covers: ['app/controller.js:onLeaveRowing', 'app/controller.js:onWorkoutComplete',
               'app/ftms_integration.js:exitSession'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 5 });
        t.eq(sim.ui().screen, 'rowing', 'the session is running');

        await sim.exit();
        t.eq(sim.ui().screen, 'connecting', 'the app leaves the water');
        t.eq(sim.ui().overlay, 'postWorkout', 'and says the workout ended');
        t.eq(sim.text('pw-title'), 'WORKOUT ENDED', 'saying it was not saved');
      }
    },

    {
      name: 'view/the-exit-is-asked-before',
      covers: ['app/controller.js:doExit', 'app/controller.js:hideExitConfirm'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        await t.helpers.row(sim, { seconds: 4 });

        sim.call('doExit');
        t.eq(sim.ui().overlay, 'exitConfirm', 'the app asks before it leaves');
        t.check(shown(sim, 'exit-confirm'), 'and the card is up');

        sim.call('hideExitConfirm');
        t.eq(sim.ui().overlay, null, 'the rower can change their mind');
        t.eq(sim.ui().screen, 'rowing', 'and the session is still there');
      }
    },

    {
      name: 'view/the-quit-from-the-login-screen-asks-nothing',
      covers: ['app/controller.js:doExit'],
      async run(t) {
        const sim = await t.boot();
        sim.call('doExit');
        t.eq(sim.ui().overlay, null, 'there is nothing to ask about on the login screen');
        t.eq(sim.ui().screen, 'login', 'and the rower stays where they were');
      }
    },

    // =================================================================
    // Le coach, encore : quand il parle, et quand il se tait
    // =================================================================

    {
      name: 'view/a-rower-who-fades-is-not-asked-to-sprint',
      covers: ['app/coaching.js:isTrendingDown', 'app/coaching.js:tryStartChallenge',
               'app/coaching.js:avgOf'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;

        // Sans fatigue : le coach propose un sprint a la cent vingtieme seconde.
        C.reset(); C.setMode('coaching');
        const fresh = coachTick(sim, 0, 120, (s) => snap(s, 3 * s, 24, 200));
        t.eq(fresh.filter((e) => e.type === 'challenge_started').length, 1,
             'a rower in good shape is asked to sprint');

        // La puissance tombe : le coach se tait.
        C.reset(); C.setMode('coaching');
        const tired = coachTick(sim, 0, 120, (s) => snap(s, 3 * s, 24, s < 106 ? 200 : 150));
        t.eq(tired.filter((e) => e.type === 'challenge_started').length, 0,
             'a rower whose power drops is not asked to sprint');

        // La cadence tombe : meme chose.
        C.reset(); C.setMode('coaching');
        const slow = coachTick(sim, 0, 120, (s) => snap(s, 3 * s, s < 106 ? 24 : 20, 150));
        t.eq(slow.filter((e) => e.type === 'challenge_started').length, 0,
             'a rower whose cadence drops is not asked to sprint either');
      }
    },

    {
      name: 'view/the-coach-stops-asking-after-two-challenges',
      covers: ['app/coaching.js:endChallenge', 'app/coaching.js:tryStartChallenge',
               'app/coaching.js:checkDurationMarks'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset(); C.setMode('coaching');

        // Le rameur ne suit jamais le defi : deux fois de suite.
        const mk = (s) => snap(s, 0, ((s >= 126 && s <= 155) || (s >= 461 && s <= 490)) ? 20 : 24, 150);
        const events = coachTick(sim, 0, 900, mk);
        const started = events.filter((e) => e.type === 'challenge_started');
        t.eq(started.length, 2, 'the coach asks twice');
        t.eq(C.getSessionEvents().filter((e) => e.type === 'challenge').length, 2,
             'and both attempts are in the journal');
        t.eq(C.getSessionEvents().filter((e) => e.type === 'challenge')[0].outcome, 'ignored',
             'the first one was not followed');
        t.eq(C.getSessionEvents().filter((e) => e.type === 'challenge')[1].outcome, 'ignored',
             'and neither was the second');
        t.eq(C._internals.getFlags().challengesDisabled, true,
             'after two in a row the coach stops asking');
        t.eq(C.getChallenge(), null, 'and no challenge is running');
      }
    },

    {
      name: 'view/the-coach-asks-for-a-sprint-when-the-rower-moves-without-stroking',
      covers: ['app/coaching.js:tryStartCadenceChallenge', 'app/coaching.js:tryStartChallenge',
               'app/coaching.js:tryStartDistanceChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset(); C.setMode('coaching');

        // Le rameur glisse : la distance avance, mais il ne rame pas.
        const mk = (s) => snap(s, s <= 130 ? 3 * s : 390 + 3.5 * (s - 130), 0, 150);
        const events = coachTick(sim, 0, 420, mk);
        const started = events.filter((e) => e.type === 'challenge_started');
        t.eq(started.length, 2, 'the coach asks twice');
        t.eq(started[0].kind, 'distance', 'the first one is a sprint');
        t.eq(started[0].textArgs[0], 350, 'of 350 m');
        t.eq(started[1].kind, 'distance', 'and the second one too');
        t.eq(started[1].textArgs[0], 650, 'of 650 m: the sprints do not all last the same');
        t.eq(started[1].textKey, 'distanceChallengeIntro', 'with its own text');
      }
    },

    {
      name: 'view/a-sprint-that-times-out-is-not-completed',
      covers: ['app/coaching.js:tickChallenge', 'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset(); C.setMode('coaching');

        // Le rameur part a 3 m/s, puis ralentit : le sprint ne se fait pas.
        const mk = (s) => snap(s, s <= 200 ? 3 * s : 600 + 0.3 * (s - 200), 24, 150);
        const events = coachTick(sim, 0, 200, mk);

        const started = events.filter((e) => e.type === 'challenge_started');
        t.eq(started.length, 1, 'the coach asks once');
        t.eq(started[0].textArgs[0], 350, 'for 350 m');
        t.eq(C.getChallenge().paceStatus, 'onPace', 'the rower is on pace at first');

        // Puis il ralentit : le coach le voit.
        const slower = coachTick(sim, 201, 300, mk);
        t.eq(C.getChallenge().paceStatus, 'behind', 'and the coach sees the rower slowing down');

        // Le sprint n'aboutit pas : il est abandonne au bout du temps.
        const events2 = slower.concat(coachTick(sim, 301, 500, mk));
        const ended = events2.filter((e) => e.type === 'challenge_ended');
        t.eq(ended.length, 1, 'the sprint ends once');
        t.eq(ended[0].outcome, 'ignored', 'and it was not made');
        t.eq(ended[0].textKey, 'distanceChallengeNeutral', 'with its own text');
        t.eq(sim.ctx.CoachingText.resolve(ended[0].textKey), 'Sprint over. Keep rowing at your pace.',
             'which says it in plain words');

        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the journal keeps the attempt');
        t.eq(journal[0].outcome, 'ignored', 'as a sprint that was not made');
        t.check(journal[0].distanceEnd - journal[0].distanceStart < journal[0].target,
                 'and it says how far it really went');
      }
    },

    {
      name: 'view/a-sprint-that-lost-the-signal-is-interrupted',
      covers: ['app/coaching.js:tick', 'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset(); C.setMode('coaching');

        coachTick(sim, 0, 130, (s) => snap(s, 3 * s, 0, 150));
        t.eq(C.getChallenge().kind, 'distance', 'the sprint is running');
        t.eq(C.getChallenge().phase, 'active', 'and it has started');

        const lost = C.tick(snap(135, 3 * 135, 0, 150));
        t.check(lost !== null, 'the app says something');
        t.eq(lost.type, 'challenge_ended', 'and it is the end of the sprint');
        t.eq(lost.outcome, 'interrupted', 'interrupted, not won and not lost');
        t.eq(lost.textKey, 'distanceChallengeNeutral', 'with the text of a sprint');
        t.eq(C.getChallenge(), null, 'and no challenge is running any more');
      }
    },

    {
      name: 'view/the-coach-does-not-invent-a-speed-from-two-packets',
      covers: ['app/coaching.js:recentSpeedMps', 'app/coaching.js:tryStartChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset(); C.setMode('coaching');

        // Le coach dit bonjour, puis deux paquets arrivent dans la meme seconde.
        const hello = C.tick(snap(0, 0, 24, 150));
        t.eq(hello.textKey, 'sessionStart', 'the coach says hello');
        const a = C.tick(snap(120, 0, 24, 150));
        const b = C.tick(snap(120, 0, 24, 150));
        t.eq(a, null, 'the first packet says nothing');
        t.eq(b, null, 'and the second one, in the same second, nothing either');
        t.eq(C.getChallenge(), null, 'no challenge is started out of two packets');
        t.eq(C.getSessionEvents().length, 0, 'and nothing is written in the journal');
      }
    },

    {
      name: 'view/the-median-of-an-even-number-of-measures',
      covers: ['app/coaching.js:median', 'app/coaching.js:tryStartCadenceChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset(); C.setMode('coaching');

        // Une trame perdue au milieu de la fenetre : le nombre de mesures
        // devient pair, et la mediane est la moyenne des deux du milieu.
        const events = [];
        for (let s = 0; s <= 120; s++) {
          if (s === 105) continue;
          const evt = C.tick(snap(s, 0, 24, 150));
          if (evt) events.push(evt);
        }
        const started = events.filter((e) => e.type === 'challenge_started');
        t.eq(started.length, 1, 'the coach still asks');
        t.eq(started[0].kind, 'cadence', 'for the cadence');
        const ch = C.getChallenge();
        t.eq(ch.reference, 24, 'against the cadence the rower holds');
        t.eq(ch.targetSpm, 27, 'which is three more');
      }
    },

    // =================================================================
    // Les splits, encore
    // =================================================================

    {
      name: 'view/a-session-with-no-measurements',
      covers: ['app/splits.js:computeSplitsTable', 'app/splits.js:computePortion',
               'app/splits.js:findBracket'],
      async run(t) {
        const sim = await t.boot();
        const S = sim.ctx.Splits;

        // Une duree, mais pas une seule mesure.
        const table = S.computeSplitsTable([], 5);
        t.eq(table.rows.length, 1, 'there is one row all the same');
        t.eq(table.rows[0].duration, '0:05', 'of the time there was');
        t.eq(table.rows[0].distance, '\u2014', 'and no distance');
        t.eq(table.rows[0].pace, '\u2014', 'and no pace');
        t.eq(table.rows[0].cadence, '\u2014', 'and no cadence');
        t.eq(table.rows[0].hr, '\u2014', 'and no heart rate');
        t.eq(table.total.distance, '\u2014', 'and the total has no distance either');
        t.check(!/NaN|undefined/.test(JSON.stringify(table)), 'and nothing in it is broken');

        // Pas de mesures du tout.
        const none = S.computeSplitsTable([]);
        t.eq(none.rows.length, 1, 'there is still one row');
        t.eq(none.total.duration, '0:00', 'of no time at all');

        // Pas de mesures et pas de duree.
        const empty = S.computeSplitsTable(null, 10);
        t.eq(empty.rows.length, 1, 'and the table is still built');
        t.eq(empty.rows[0].duration, '0:10', 'over the time it was given');
      }
    },

    {
      name: 'view/a-session-whose-first-measurement-is-late',
      covers: ['app/splits.js:hrCoverage', 'app/splits.js:computePortion'],
      async run(t) {
        const sim = await t.boot();
        // La premiere mesure tombe une fraction de seconde apres le depart.
        const samples = [];
        for (let s = 0; s <= 30; s++) {
          samples.push(sample(0.4 + s, Math.round((0.4 + s) * 3), Math.round((0.4 + s) * 24 / 60),
                              24, 150, 140, 167));
        }
        const table = sim.ctx.Splits.computeSplitsTable(samples, 30);
        t.eq(table.rows.length, 1, 'one row');
        t.eq(table.rows[0].hr, 140, 'and the heart rate of the measures that came');
        t.eq(table.rows[0].distance, '90 m', 'and the distance');
        t.eq(table.rows[0].pace, '2:47.0', 'and the pace');
        t.eq(table.total.hr, 140, 'and the total has the heart rate too');
      }
    },

    {
      name: 'view/the-split-table-on-a-counter-that-went-back-and-forth',
      covers: ['app/splits.js:findTimeAtDistance', 'app/splits.js:buildSplitBoundaries'],
      async run(t) {
        const sim = await t.boot();
        const S = sim.ctx.Splits;
        // Le compteur de la machine recule puis repart : le 500 m n'est
        // jamais atteint dans l'ordre.
        const samples = [
          sample(0, 600, 12, 24, 150),
          sample(1, 550, 11, 24, 150),
          sample(2, 520, 10, 24, 150),
          sample(3, 1000, 20, 24, 150)
        ];
        const table = S.computeSplitsTable(samples, 3);
        t.eq(table.rows.length, 1, 'the table is built');
        t.check(!/NaN|undefined/.test(JSON.stringify(table)), 'and holds nothing broken');
        t.eq(table.total.distance, '1000 m', 'and says how far it could measure');

        t.eq(S._internals.findTimeAtDistance(samples, 500), null,
             'the 500 m is nowhere to be found');
        t.eq(S._internals.findTimeAtDistance(samples, 0), 0,
             'and a distance of nothing is reached at once');
      }
    },

    // =================================================================
    // Encore quelques ecrans
    // =================================================================

    {
      name: 'view/the-capture-badge-before-the-server-has-answered',
      covers: ['app/view.js:setCaptureBadge'],
      async run(t) {
        const sim = await t.boot();
        sim.call('setCaptureBadge', { server: 'checking', frames: 0, sent: 0 });
        t.includes(sim.text('capture-badge'), 'checking server...',
                   'the badge says it has not heard from the server yet');
        t.eq(sim.document.getElementById('capture-badge').className, '',
             'and it is neither green nor red');
      }
    },

    {
      name: 'view/the-app-survives-a-page-that-is-missing-what-it-writes-on',
      covers: ['app/view.js:setDisplay', 'app/view.js:setUserBadge', 'app/view.js:setRegisterStatus',
               'app/view.js:renderRunScore', 'app/view.js:renderCoachingSummary',
               'app/view.js:renderSplitsTable'],
      async run(t) {
        const sim = await t.boot();
        const table = sim.ctx.Splits.computeSplitsTable(steadySamples(30, 3), 30);
        const summary = {
          milestonesReached: 0, challengesAttempted: 1, challengesSucceeded: 1,
          challenges: [{ kind: 'distance', outcome: 'success', meters: 350, elapsedS: 35,
                         prevBestS: null, title: 'Sprint \u00b7 350 m',
                         detail: '0:35 \u00b7 first time at this distance' }]
        };

        // La page n'a pas les morceaux que l'app veut ecrire.
        sim.document.getElementById('tbar-user').remove();
        sim.document.getElementById('register-status').remove();
        sim.document.getElementById('pw-run-score').remove();
        sim.document.getElementById('pw-coaching-summary').remove();
        sim.document.getElementById('pw-splits-table').remove();

        sim.call('setUserBadge', 'alice');
        sim.call('setRegisterStatus', 'All fields required', false);
        sim.call('setDisplay', 'nothing-at-all', true);
        sim.call('renderPostWorkout', 'online', true, table, summary, { score: 10 });

        t.eq(sim.errors.length, 0, 'nothing threw');
        t.eq(sim.text('pw-title'), 'WORKOUT SAVED', 'and the app still says what happened');
        t.eq(sim.document.getElementById('tbar-user'), null, 'the badge that is not there stays away');
      }
    },

    {
      name: 'view/the-coaching-indicator-with-nothing-to-say',
      covers: ['app/coaching_view.js:showMessage', 'app/coaching_view.js:renderChallenge',
               'app/coaching_view.js:cadenceWindowS'],
      async run(t) {
        const sim = await t.boot();
        const V = sim.ctx.CoachingView;

        V.showMessage('');
        t.eq(sim.document.getElementById('coaching-banner'), null, 'an empty message says nothing');
        V.showMessage(null);
        t.eq(sim.document.getElementById('coaching-banner'), null, 'and neither does nothing at all');

        V.renderChallenge({ kind: 'cadence', phase: 'announce' });
        t.eq(sim.text('coaching-challenge'), 'Get ready\u2026 s',
             'a countdown with nothing to count says nothing to count');

        V.renderChallenge({ kind: 'distance', phase: 'active', target: 350, startDistance: 100 });
        t.eq(sim.text('coaching-challenge'), '0 / 350 m',
             'a sprint with nothing covered yet shows nothing covered');

        // Sans le coach, l'indicateur compte quand meme trente secondes.
        const coach = sim.ctx.Coaching;
        sim.evalIn('Coaching = undefined');
        t.eq(typeof sim.ctx.Coaching, 'undefined', 'the coach is gone');
        V.renderChallenge({ kind: 'cadence', phase: 'active', targetSpm: 27, totalS: 0 });
        t.eq(sim.text('coaching-challenge'), '27+ spm \u00b7 30s',
             'the indicator counts thirty seconds on its own');
        sim.ctx.Coaching = coach;
      }
    },

    {
      name: 'view/the-texts-with-nothing-to-say',
      covers: ['app/coaching_text.js:fmtMinSec', 'app/coaching_text.js:resolve'],
      async run(t) {
        const sim = await t.boot();
        const resolve = (k, a) => sim.ctx.CoachingText.resolve(k, a);
        t.eq(resolve('sprintRecapFirst', [null]), '--:-- \u00b7 first time at this distance',
             'a time that is not there is dashes');
        t.eq(resolve('sprintRecapBest', [-1]), '--:-- \u00b7 new best!',
             'and so is a time that makes no sense');
        t.eq(resolve('distanceChallengeSuccess', [350, null]), '350 m in --:--!',
             'and so is the time of a sprint that was not measured');
        t.eq(resolve('sprintRecapBest', [NaN]), '--:-- \u00b7 new best!',
             'and so is a time that is not a number');
        t.eq(resolve('sprintRecapFirst', [59.6]), '1:00 \u00b7 first time at this distance',
             'a time that rounds up to a minute is a minute');
        t.eq(resolve('sprintRecapFirst', [65]), '1:05 \u00b7 first time at this distance',
             'and a short second keeps its zero');
      }
    },

    {
      name: 'view/the-conditions-of-the-day-with-no-date',
      covers: ['app/daily_course.js:forDate'],
      async run(t) {
        const sim = await t.boot();
        const now = sim.ctx.DailyCourse.forDate();
        const same = sim.ctx.DailyCourse.forDate(new sim.ctx.Date());
        t.eq(now.key, same.key, 'without a date the app uses the day it is');
        t.eq(now.seed, same.seed, 'and the same seed');
        t.eq(now.dayIndex, same.dayIndex, 'and the same sky');
        t.check(/^\d{4}-\d{2}-\d{2}$/.test(now.key), 'the day is written as YYYY-MM-DD (' + now.key + ')');
      }
    },
    {
      name: 'view/one-koi-is-not-counted-on-the-card',
      covers: ['app/view.js:renderRunScore'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderPostWorkout', 'online', true, null, null, {
          score: 1234,
          fish: { name: 'koi', count: 1 }
        });
        const html = sim.html('pw-run-score');
        t.includes(html, 'koi landed', 'the card says the koi was landed');
        t.excludes(html, '1 koi landed', 'and a single koi is not counted');
      }
    },
    {
      name: 'view/a-row-of-the-table-shows-its-own-distance',
      covers: ['app/view.js:renderSplitsTable'],
      async run(t) {
        const sim = await t.boot();
        sim.call('renderSplitsTable', {
          rows: [
            { duration: '1:45.0', distance: '500 m', pace: '2:10.5', cadence: 24, hr: 0,
              insufficientData: false },
            { duration: '0:30.0', distance: '—', pace: '—', cadence: '—', hr: 0,
              insufficientData: true }
          ],
          total: { duration: '2:15.0', distance: '700 m', pace: '2:10.5', cadence: 24, hr: 0 }
        });
        const rows = sim.document.getElementById('pw-splits-table').querySelectorAll('tr');
        t.eq(rows.length, 4, 'a heading, the total and the two rows');
        const first = rows[2].querySelectorAll('td');
        t.eq(first[2].textContent, '500 m', 'the row shows its own distance');
        t.eq(first[3].textContent, '2:10.5', 'and its own pace in the pace column');
        const second = rows[3].querySelectorAll('td');
        t.includes(second[2].textContent, 'insufficient data',
          'a row without enough data says so');
      }
    },
    {
      name: 'view/the-splits-of-the-session-are-built-on-its-duration',
      covers: ['app/controller.js:onBeforeSave', 'app/splits.js:computeSplitsTable'],
      async run(t) {
        const sim = await t.boot();
        await t.helpers.loggedIn(sim);
        await t.helpers.connected(sim);
        const frames = erg.ergSession({ seconds: 60, intervalMs: 1000 });
        await sim.row(frames, { step: 100 });
        const samples = sim.session().samples.slice();
        await sim.save();

        const calls = sim.server.calls.filter((c) => c.path === '/rpc/save_workout');
        const payload = calls[calls.length - 1].body.data;
        const table = payload.splitsTable;
        t.check(!!table && table.rows.length >= 1, 'the splits are saved with the session');

        // The table is built on the duration of the session: its total is
        // the time the rower rowed, not the metres he covered.
        const expected = sim.ctx.Splits.computeSplitsTable(samples, payload.summary.duration);
        t.eq(table.total.duration, expected.total.duration,
          'the total time is the time of the session');
        t.eq(JSON.stringify(table.rows), JSON.stringify(expected.rows),
          'and the rows are the rows of a table built on the duration');
      }
    },
    {
      name: 'view/the-cadence-challenge-counts-seconds-in-the-target',
      covers: ['app/coaching.js:tickChallenge', 'app/coaching.js:endChallenge'],
      async run(t) {
        const sim = await t.boot();
        const C = sim.ctx.Coaching;
        C.reset();
        C.setMode('coaching');

        coachTick(sim, 0, 120, (s) => snap(s, 0, 24, 150));
        t.check(C.getChallenge() !== null, 'the challenge is on');
        coachTick(sim, 121, 125, (s) => snap(s, 0, 24, 150));
        t.eq(C.getChallenge().phase, 'active', 'and it starts');

        // The rower picks up the cadence for ten seconds - the coach is
        // ticked four times a second, as it is when the machine sends its
        // frames - then lets it drop for the rest of the window.
        const fine = (from, to, spm) => {
          for (let s = from; s < to; s += 0.25) C.tick(snap(s, 0, spm, 150));
        };
        fine(125.25, 135.25, 30);
        fine(135.25, 158, 20);

        const journal = C.getSessionEvents().filter((e) => e.type === 'challenge');
        t.eq(journal.length, 1, 'the attempt is in the journal');
        t.near(journal[0].inRangeS, 10, 0.5, 'ten seconds in the target are ten seconds');
        t.eq(journal[0].outcome, 'ignored', 'and ten seconds are not enough to win it');
      }
    }
  ]
};
