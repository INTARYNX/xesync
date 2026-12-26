var RowingAnimation = (function() {
    var gl = null;
    var uniforms = {};
    var t0 = 0;
    var lastT = 0;
    var flow = 0;
    var animPhase = 0;
    var currentSpeed = 0;
    var currentSpm = 0;
    // The rate the wake is drawn with: it follows currentSpm smoothly, or the
    // blades' rings on the water would jump at every change of rate.
    var wakeSpm = 0;
    var spriteScale = 0.6;
    var rafId = null;
    var loadingEl = null;
    var shaderReadySent = false;
    // The GL objects of the current scene, kept so a new initRowing can let
    // the previous ones go instead of leaking them on every reconnect. The
    // resize listener is bound once, not once per scene.
    var glProgram = null;
    var glBuffer = null;
    var resizeBound = false;

    // -- the chain, the scene's half of the game layer ------------------
    //
    // The chain is the game layer's state (run_score.js): how well the
    // rower is holding above their own recent pace, as a 0..1 level.
    // controller.js feeds it in; the scene answers it.
    //
    // The answer is never a number and never a word. It is the world
    // moving: the scenery scrolls faster, the day turns sooner, the
    // weather changes more often, and the boat's trace grows fuller. A
    // good run LOOKS like a good run - that is the whole incentive, and
    // it costs the rower nothing.
    var chainLevel = 0;
    var chainPulse = 0;
    var sceneClock = 0;
    // The day's weather. The course of the day (daily_course.js) draws
    // this from the local date and hour, so everyone rowing at the same
    // moment starts under the same sky. The session's own day counter
    // then runs on top of it, faster while the chain is up.
    var dayBase = 0;

    // The ghost: your own best run, replayed on the same water. The
    // profile is the distance-time curve of that run; the ghost is
    // placed against the player at the same elapsed time.
    var ghostProfile = null;
    var ghostOn = 0;
    var ghostOffset = 0;
    var ghostPhase = 0;

    // The koi: the creature the chain calls. The game layer
    // (run_score.js) says whether it is there and how close it is to
    // being landed; the scene swims it, and says nothing.
    var fishOn = 0;
    var fishHold = 0;
    // How hard she is, 0 easy .. 1 hard (see fishTough): the shader colours her.
    var fishTough = 0.5;
    // How far she is from the boat, as a share of where she surfaced: 1 at her
    // station, 0 caught, more than 1 while she pulls away.
    var fishLead = 1;
    var fishFade = 0;
    var fishExit = 0;          // counts down while it goes transparent
    var fishDive = 0;          // nonzero while fleeing right, off the fish's own position check
    var fishLandedSeen = false;
    // Where she is on the water. Set when she surfaces (setFish): she comes in
    // from the right edge, so there is no meaningful value before that.
    var fishX = 0;
    // Elle vient de sortir et sa place n'est pas encore decidee : elle le
    // sera sur l'image qui la dessine, avec la taille reelle de l'ecran.
    var fishPending = false;
    // La forme de l'ecran a la derniere image, pour savoir si elle a change.
    var lastAspect = 0;
    // How deep it is below its station. A koi surfaces: it comes up
    // from the depths, it does not appear in mid-water.
    var fishDepth = 0;
    // Where she keeps her station while the chain holds: this far AHEAD of
    // the boat, in scene units (about the screen's height). The boat's hull
    // is ~0.8 long, so this is a little past its bow - clear of it, where she
    // can be followed. It used to be 0.02, which is under the hull: she swam
    // in from the right and was under the boat 3 seconds later, for the rest
    // of her time, almost hidden - measured on a real session. And the hold
    // moves her from here to FISH_CATCH_X as the chain holds ("you watch it
    // come in"), which from 0.02 to 0 is nothing to watch.
    var FISH_STATION_X = 0.8;
    // How far she is still out of sight. She is not a dot: her tail reaches
    // back KOI_REACH_BACK of her own length, and the light around her
    // further still (the shader's own box, -0.240 of her length). Parking
    // her just past the frame's edge - which is what used to happen - left
    // her tail on the water from the very moment she surfaced: the rower
    // saw a tail at the edge of the screen, and then the whole of her
    // arrived at once, as if by magic. She is out of sight only when all of
    // her is past the edge.
    var KOI_REACH_BACK = 0.24;
    // How fast she swims, at most, in scene units a second - to her station when she
    // surfaces, and after it as the hold brings her in. She used to glide with a plain
    // easing (a fixed share of the distance a second), which from the screen's edge to
    // her station took two seconds: she rushed at the boat, and there was nothing to
    // catch up with. Capped, she crosses in several seconds and is chased.
    var FISH_SWIM_SPEED = 0.09;
    // How far short of the screen's right edge her station stays, on a narrow
    // screen, so she is never out of the frame she is meant to be followed in.
    var FISH_EDGE_MARGIN = 0.2;
    // The scene's water line, and the boat's own lift above the middle
    // of it. These are the same two numbers as the shader's (see
    // rowing_display.html's "float horizon" and its "vec2 origin") -
    // kept identical on both sides, or the koi would swim away from the
    // boat.
    //
    // The line was raised from 0.50 to 0.60 because the score HUD sits
    // at the bottom of the screen, in the middle, and the boat and the
    // koi were in the chip's way on a phone held sideways (844x390):
    // the chip's top edge is 78px from the bottom of the canvas, and
    // the koi swims 0.085 below the boat's own line - 7px above the
    // chip, and gone behind it while she surfaced. The boat's line is
    // now 0.405, and the koi swims under it, in the clear.
    var HORIZON = 0.60;
    var BOAT_LIFT = 0.105;
    // How close it comes when it is being caught: zero, the boat's own
    // position - caught means the boat has actually reached it.
    var FISH_CATCH_X = 0;
    // How deep it starts, below its station, when it surfaces. It has
    // to stay shallow enough that she is still clear of the score HUD
    // while she comes up - the water she rises through is the water
    // the chip sits over (on a phone held sideways, 844x390).
    var FISH_RISE_DEPTH = 0.045;
    // How long the catch's vanish takes - quick, not lingered over.
    var FISH_EXIT_S = 0.5;
    // How fast it flees to the right, past the boat's own pace, when
    // the chain breaks before it is caught. How long the flight takes
    // is not a fixed duration - she stays present until this carries
    // her past the screen's own right edge (see the fishDive branch).
    var FISH_FLEE_RATE = 0.6;

    // How far her own body reaches back from her middle, in scene units:
    // her tail, and the light around her. She is out of sight only when
    // all of that is past the frame's edge.
    function koiReach() {
        return KOI_REACH_BACK * KOI_SCALE * (1 + PULSE_SCALE);
    }

    // The point past which she is not on the screen at all - not even her
    // tail. It is where she waits while the boat is far behind her, and
    // where she comes in from.
    function outOfSightX(aspect) {
        return aspect * 0.5 + 0.1 + koiReach();
    }

    // Where the koi keeps its station. The scene is only as wide as
    // the screen is tall times its aspect, so on a narrow screen the
    // koi swims closer to the boat: it never leaves the frame.
    function fishStation() {
        return stationFor(sceneAspect());
    }

    // The station for a screen of this aspect (width over height): the usual
    // one, or - on a screen too narrow for it - a margin inside its right edge.
    function stationFor(aspect) {
        return Math.min(FISH_STATION_X, aspect * 0.5 - FISH_EDGE_MARGIN);
    }

    // Une image qui a dure plus que ca n'est pas une nage, c'est un
    // accroc : la carpe ne doit pas traverser l'ecran en une seule image
    // parce que le telephone a ete occupe. Mesure : sans ce plafond, un
    // accroc de cinq secondes la posait 161 px sur l'ecran.
    var FISH_MAX_STEP_S = 0.1;

    // One image of her swimming from x toward a target: the easing as before, but no faster
    // than FISH_SWIM_SPEED, and never further in one image than FISH_MAX_STEP_S of swimming.
    function fishStep(x, target, dt) {
        var step = Math.min(Math.max(dt, 0), FISH_MAX_STEP_S);
        var eased = (target - x) * Math.min(1.0, step * 1.5);
        var limit = FISH_SWIM_SPEED * step;
        return x + Math.max(-limit, Math.min(limit, eased));
    }

    // The box the scene is drawn in. In the WebGL renderer it is the canvas
    // itself; in the shader-free 'phases' build the canvas is hidden and the
    // visible box is the wrapper that holds it. They are the same size on
    // screen, so the geometry reads the same in both modes.
    function sceneBox() {
        if (gl && gl.canvas && gl.canvas.clientWidth > 0 && gl.canvas.clientHeight > 0) return gl.canvas;
        // Only the shader-free 'phases' build hides the canvas on purpose;
        // its visible box is then the wrapper that holds it. In WebGL an
        // empty canvas means the screen really has no size yet.
        if (renderMode() === 'phases') {
            var w = (typeof document !== 'undefined') ? document.getElementById('wrapper') : null;
            if (w && w.clientWidth > 0 && w.clientHeight > 0) return w;
        }
        return null;
    }

    // L'ecran a-t-il une taille ? Tant qu'il n'en a pas, la carpe n'est
    // pas dessinee : sa place hors ecran serait calculee sur une largeur
    // inventee, et elle apparaitrait sur l'ecran. Mesure : sans cette
    // garde, elle sortait 125 px sur l'ecran.
    function hasCanvasSize() {
        return !!sceneBox();
    }

    // Where she swims for a given distance to the boat, on a screen of this
    // aspect. `lead` is that distance as a share of where she surfaced: at 1
    // she is on her station, at 0 she is under the boat, and above 1 she is
    // pulling away - out of the frame, past its right edge, once it is more
    // than the screen has room for.
    //
    // The far end is where she is entirely out of sight, tail included: past
    // that she waits, and she swims in from there when the boat comes close
    // enough. Parking her at the frame's own edge instead left her tail on
    // the water the whole time she was "out of sight".
    function fishTargetFor(aspect, lead) {
        var station = stationFor(aspect);
        return Math.min(FISH_CATCH_X + (station - FISH_CATCH_X) * Math.max(0, lead),
                         outOfSightX(aspect));
    }

    function sceneAspect() {
        var box = sceneBox();
        return box ? box.clientWidth / box.clientHeight : 1.5;
    }

    // How far right counts as off screen - shared by the surfacing
    // entrance (she swims in from here) and the flee exit (she is
    // gone once she is past it), so arriving and leaving cross the
    // same line instead of two independently-guessed ones. It is past
    // the frame's own edge by her own length: out of sight means all
    // of her, tail included.
    function offscreenRightX() {
        return outOfSightX(sceneAspect());
    }

    // -- small helpers the decor and the koi's numbers share ----------
    //
    function smoothstep01(edge0, edge1, x) {
        var t = clamp01((x - edge0) / (edge1 - edge0));
        return t * t * (3 - 2 * t);
    }
    function lerp(a, b, t) { return a + (b - a) * t; }

    // -- the koi: the numbers the shader draws her with ------------
    //
    // She lives in the scene now, in the fragment shader: she is under
    // the boat, so the boat and its oar are in front of her - the truth
    // of the scene. She used to be a 2D canvas stacked over the WebGL
    // one, which put her in front of everything, the oar included (see
    // the koi's block in rowing_display.html's fragment shader).
    //
    // The math below is the one the 2D canvas used, so the shader draws
    // her exactly where she used to swim, and how big she used to be.

    // How big she is, in her own units: a body 0.1 long, drawn at 1.3
    // of the boat's own scale. She was 0.75 - a body of 30 px on a phone
    // held sideways, 9 px thick, against a boat 320 px long - and the
    // rower could not find her; this is a body of 53 px.
    var KOI_SCALE = 1.3;

    // The water between the hull's edge and her dorsal fin. Without it
    // the hull swallows the fin and she loses her back.
    var KOI_CLEARANCE = 0.012;

    // How big she is: one of her own units - a body 0.1 long - in scene
    // units. It follows the boat's own scale, pulse included, so she
    // stays proportional to the boat she swims under.
    function koiScaleNow() {
        return KOI_SCALE * (1.0 + chainPulse * PULSE_SCALE);
    }

    // What the shader was last told about the koi. Kept so a test can
    // check the scene hands it the numbers it means to.
    var koiSent = null;

    // Where she is, right now, and how she looks. The shader draws her
    // before the boat and its oar, so the depth is right by itself.
    function sendKoi(timeWrapped) {
        var fade = clamp01(fishFade);
        if (fade <= 0.002) {
            gl.uniform1f(uniforms.u_koiOn, 0);
            koiSent = { on: 0 };
            return;
        }
        var uScaleNow = spriteScale * (1.0 + chainPulse * PULSE_SCALE);
        var idle = 1 - smoothstep01(0, 8, currentSpm);
        var bob = Math.sin(2 * Math.PI * timeWrapped / 300 * 60) *
                  0.0035 * uScaleNow * lerp(0.5, 1.0, idle);
        // HORIZON and BOAT_LIFT match the shader's own numbers exactly
        // (rowing_display.html's "float horizon" and its "vec2 origin" -
        // kept identical on both sides, or the koi would swim away from
        // the boat).
        var originY = HORIZON * 0.5 + BOAT_LIFT + bob;
        var boatCenterY = originY + 0.012 * uScaleNow;
        var swim = timeWrapped * 2.2;
        var hold = clamp01(fishHold);
        // Where the boat's own hull ends (sdEllipse(hp, vec2(0.55, 0.012)
        // * u_scale) in the shader - see "hullShape") and the koi's own
        // top (the dorsal fin, local y = 0.044) meet: she swims just
        // under the hull, with a hair of water between the fin and the
        // boat's edge, so the fin is not swallowed by the hull. Both
        // numbers come from geometry that already exists, not from a
        // new one.
        var hullHalfHeight = 0.012 * uScaleNow;
        var koiHalfHeight = 0.044 * koiScaleNow();
        var koiY = boatCenterY - hullHalfHeight - koiHalfHeight - KOI_CLEARANCE -
                   fishDepth + Math.sin(swim * 0.55) * 0.006;
        gl.uniform1f(uniforms.u_koiOn, 1);
        gl.uniform1f(uniforms.u_koiX, 0.5 + fishX);
        gl.uniform1f(uniforms.u_koiY, koiY);
        gl.uniform1f(uniforms.u_koiScale, koiScaleNow());
        gl.uniform1f(uniforms.u_koiHold, hold);
        gl.uniform1f(uniforms.u_koiTough, fishTough);
        gl.uniform1f(uniforms.u_koiFade, fade);
        gl.uniform1f(uniforms.u_koiYaw, Math.sin(swim * 0.42) * 0.08);
        gl.uniform1f(uniforms.u_koiSwim, swim);
        // The catch's one flourish: the gold motes thrown outward as
        // she vanishes.
        gl.uniform1f(uniforms.u_koiBurst, fishExit > 0 ? 1 - fade : 0);
        koiSent = {
            on: 1,
            x: 0.5 + fishX,
            y: koiY,
            scale: koiScaleNow(),
            hold: hold,
            fade: fade,
            burst: fishExit > 0 ? 1 - fade : 0
        };
    }

    // How far, in metres, the ghost can be and still be drawn. Beyond
    // that it has left the screen, and there is nothing to look at.
    var GHOST_MAX_GAP_M = 400;
    // How many metres make one unit of the screen. The boat is 0.66
    // units long and eight metres of water, so a tenth of a unit a metre
    // is the true size of things on this water: the ghost is drawn at the
    // distance it really is at. The distance is NOT squeezed and NOT
    // capped: a boat that is further away is further away, and it leaves
    // the picture instead of sticking to its edge.
    var GHOST_UV_PER_M = 0.1;
    // Half the length of the ghost's boat, in scene units. The ghost has
    // left the screen once its hull has passed the edge.
    var GHOST_BOAT_HALF = 0.35;
    // How long the ghost takes to fade out at the edge of the picture, in
    // scene units. It used to be cut off in one frame: the ghost and the
    // trace he left on the water vanished together, and the water looked
    // like it had forgotten him. Now he fades out, and the water keeps
    // his trace until the last of it is gone.
    var GHOST_FADE_M = 0.6;
    // The same when its run comes to an end while it is still in the picture:
    // it fades over its last seconds instead of vanishing where it is.
    var GHOST_END_FADE_S = 2;
    // The start: a rower gets up to speed, a recorded run is at speed from
    // its first second. The ghost starts beside the boat, and the gap between
    // them opens to its true size over these seconds.
    var GHOST_START_S = 30;
    var ghostStartS = GHOST_START_S;    // the tests of the drawing set it to 0
    // The picture when it has no size yet: a phone held sideways.
    var GHOST_ASPECT = 2.2;
    // How fast the ghost may travel on the screen, in units a second. The
    // erg sends its distance as whole metres, at uneven intervals (0.6 to
    // 1.6 s), and the scene carries the distance on between two frames: at
    // each new frame the carried distance was out by 4 m in the middle and
    // 9 m at the worst, which moved the ghost 161 px in one picture. It is
    // now a boat on water, not a marker: it slides to where the gap says
    // it is, at 0.5 units a second (about 200 px a second, 3 px a picture).
    var GHOST_MAX_SPEED = 1.0;
    // And the most one single picture may move it, whatever the time since
    // the last one. A phone that hiccups (the page was busy for 200 ms) must
    // not turn a late picture into a leap: 0.05 units is 20 px.
    var GHOST_MAX_STEP = 0.05;
    // Where the ghost is drawn, and when that was last decided. The gap
    // says where it should be; this is where it has got to.
    var ghostShown = 0;
    var ghostShownAt = 0;
    // How long the ghost takes to make up what the scene's carried distance
    // got wrong when a frame arrives. Half a second: the mistake is gone
    // before the rower has finished the stroke, and the ghost is never more
    // than a stroke behind the truth.
    var GHOST_EASE_S = 0.5;
    // What the ghost still has to make up on the last frames' corrections, in
    // metres, and the frame it was looking at when it last looked.
    var ghostCarryErr = 0;
    var ghostPrevDistance = 0;
    var ghostPrevRate = 0;
    var ghostPrevPacketAt = -1;

    // The gap in metres, as a place on the screen: true distance, a tenth
    // of a unit a metre. The ghost keeps the distance it really is at.
    function ghostOffsetFor(gapM) {
      return gapM * GHOST_UV_PER_M;
    }
    // How far the picture reaches from the boat, in scene units. The boat
    // sits in the middle of it and the shader stretches the screen by its
    // aspect, so half of the aspect is the distance to the edge.
    function sceneHalfWidth() {
      var box = sceneBox();
      var w = box ? box.clientWidth : 0;
      var h = box ? box.clientHeight : 0;
      var aspect = (w > 0 && h > 0) ? (w / h) : GHOST_ASPECT;
      return aspect / 2;
    }
    // The dressing. The livery of the boat and the kit of the rower
    // come from costume.js, which reads them off the date;
    // the theme is the grade of the hour. The scene only wears them.
    //
    // The scene is dressed as soon as it loads, not when the GL program
    // is linked: a WebGL uniform starts at zero, and a theme of zero
    // would multiply the whole frame by nothing - a black picture. The
    // 'phases' renderer never links a program at all, and still has to
    // know what the boat wears.
    var costume = defaultCostume();
    var costumeKey = costume.livery.key;
    // The sweep of light that runs along the hull when the livery
    // changes. It is the only thing the game says by itself, and it
    // says it with light rather than with words.
    var liverySweep = 0;
    var liverySweepT = 0;
    var LIVERY_SWEEP_S = 2.2;

    // The player's own distance and session clock, for the ghost to be
    // measured against.
    var currentDistance = 0;
    var sessionElapsed = 0;

    // The rower sends one frame a second; the scene draws sixty. The session
    // clock and the distance only change when a frame arrives, so the ghost -
    // placed from them - was FROZEN between frames and jumped at the next one:
    // measured on a real session, its stroke pose changed once a second, by 41%
    // of a cycle (149 degrees) at the median, against 2 degrees per image if it
    // moved with the frames. So between two frames the scene carries both on
    // itself - the clock by the time that has passed, the distance by the pace
    // the last few frames showed - and takes the real values back at the next
    // frame. The carrying is capped: past a frame and a half with nothing new,
    // the rower has stopped, and the ghost stops waiting for them.
    var packetAt = 0;               // when the last frame arrived (the scene's clock, seconds)
    var distanceRate = 0;           // metres a second, over the last few frames
    var havePacket = false;
    var EXTRAPOLATE_MAX_S = 1.5;
    // The pace the distance is carried on with is taken over the last
    // RATE_WINDOW frames, not the last two: the erg counts whole metres at
    // uneven intervals, so one frame's increment says more about the count
    // than about the rower. Measured on two real sessions, the mistake made
    // at the next frame falls from 1.8 m to 1.0 m in the middle, and from
    // 9.6 m to 4.2 m at the worst.
    var RATE_WINDOW = 3;
    var frameHistory = [];          // the last frames: { t: elapsed, d: distance }

    // How much faster the world runs at a full chain.
    var CHAIN_TIME_SCALE = 0.5;     // the day turns, the water moves
    var CHAIN_SCROLL_SCALE = 0.35;  // the scenery scrolls
    // A tier up gives the scene a short bump: a surge of the boat, not
    // an earthquake.
    var PULSE_S = 0.45;
    var PULSE_SCALE = 0.12;
    // How quickly the shape of the range follows the chain. The land is
    // not a reflex: the peaks take their angles over about a minute, and
    // they give them back just as slowly.
    var SHARP_SLEW = 1 / 30;
    // How far the peaks ever go. They take angles, they do not turn into
    // a saw blade: the range keeps some of its softness.
    var SHARP_MAX = 0.75;
    var sharpLevel = 0;

    function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

    // The outfit the scene starts in: the season's, and no grade over the
    // frame - the controller adds the hour's when the game is on. Without
    // costume.js (the standalone page), the boat's own colours.
    function defaultCostume() {
        if (typeof Costume !== 'undefined') return Costume.outfit(new Date(), null);
        return {
            livery: { key: 'club', hull: [[0.75, 0.92, 0.70], [0.30, 0.50, 0.30]],
                      shirt: [0.85, 0.20, 0.15], shorts: [0.15, 0.15, 0.18],
                      cap: [0.10, 0.25, 0.55] },
            biome: { key: 'conifers', ridgeFar: [0.78, 0.55, 0.65],
                     ridgeNear: [0.22, 0.18, 0.30], tree: [0.19, 0.16, 0.28],
                     density: 0.3 },
            theme: { key: 'clear', tint: [1, 1, 1] }
        };
    }

    // --- The scenery ---------------------------------------------------
    //
    // decors.js holds the sceneries; the controller says which one with
    // setDecor(). Without it (the standalone page) the scene is the river
    // of rowing_display.html, and it is also what is drawn if a phone
    // refuses the shader of a scenery: never a black screen.
    var decorKey = null;
    // A scenery chosen while the scene runs is compiled aside, and takes
    // the place of the current one when it is ready: { prog, key }.
    var nextProgram = null;
    // The scenery the current program draws. Building one can hold the
    // screen for a while, so it waits until the rower has stopped sliding
    // from one picture to the next.
    var programKey = null;
    var decorChosenAt = 0;
    var DECOR_REST_S = 0.7;
    var parallelExt = null;
    // The season worn by FOUR SEASONS: the real one at the start, the next
    // one every 30 minutes of the session (Decors.seasonAt).
    var seasonWorn = -1;

    function followsSeasons() {
        var d = typeof Decors !== 'undefined' && typeof Costume !== 'undefined' &&
                decorKey ? Decors.find(decorKey) : null;
        return !!(d && d.seasons);
    }
    function seasonNow() {
        var start = Math.max(0, Costume.SEASONS.indexOf(costume.livery.key));
        // The session clock comes once a second: carried on in between.
        var since = havePacket
            ? clamp01((performance.now() / 1000 - packetAt) / EXTRAPOLATE_MAX_S) * EXTRAPOLATE_MAX_S
            : 0;
        return Decors.seasonAt(start, sessionElapsed + since);
    }
    // The boat changes with the season, half way through the change, and a
    // sweep of light says so - as for any change of livery.
    function followSeason() {
        if (!followsSeasons()) { seasonWorn = -1; return; }
        var index = seasonNow().index;
        if (seasonWorn >= 0 && index !== seasonWorn && sessionElapsed >= Decors.SEASON_S) {
            liverySweepT = 1;
            liverySweep = 1;
        }
        seasonWorn = index;
    }
    function mix3(a, b, k) {
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
    // What the scene wears right now: the outfit it was given, or the one
    // of the season FOUR SEASONS has reached.
    function wornOutfit() {
        if (!followsSeasons()) return { livery: costume.livery, biome: costume.biome, weights: null };
        var s = seasonNow();
        var a = Costume.BIOMES[s.from], b = Costume.BIOMES[s.to];
        return {
            livery: Costume.LIVERIES[s.index],
            biome: {
                ridgeFar: mix3(a.ridgeFar, b.ridgeFar, s.k),
                ridgeNear: mix3(a.ridgeNear, b.ridgeNear, s.k),
                tree: mix3(a.tree, b.tree, s.k),
                density: a.density + (b.density - a.density) * s.k
            },
            weights: Decors.seasonWeights(s)
        };
    }

    // Put the outfit on the GPU: the colours of the livery, the colours
    // of the land, and the theme's grade. Called when the program is
    // linked - a WebGL uniform starts at zero, and a tint of zero would
    // make the whole frame black - and then every frame, which is cheap
    // and cannot go stale.
    function dressScene() {
        if (!gl || !uniforms || !costume) return;
        var worn = wornOutfit();
        var lv = worn.livery;
        var bm = worn.biome;
        var th = costume.theme;
        gl.uniform3f(uniforms.uHullA,  lv.hull[0][0], lv.hull[0][1], lv.hull[0][2]);
        gl.uniform3f(uniforms.uHullB,  lv.hull[1][0], lv.hull[1][1], lv.hull[1][2]);
        gl.uniform3f(uniforms.uShirt,  lv.shirt[0], lv.shirt[1], lv.shirt[2]);
        gl.uniform3f(uniforms.uShorts, lv.shorts[0], lv.shorts[1], lv.shorts[2]);
        gl.uniform3f(uniforms.uCap,    lv.cap[0], lv.cap[1], lv.cap[2]);
        gl.uniform3f(uniforms.uTint,   th.tint[0], th.tint[1], th.tint[2]);
        if (bm) {
            gl.uniform3f(uniforms.uRidgeFar,  bm.ridgeFar[0], bm.ridgeFar[1], bm.ridgeFar[2]);
            gl.uniform3f(uniforms.uRidgeNear, bm.ridgeNear[0], bm.ridgeNear[1], bm.ridgeNear[2]);
            gl.uniform3f(uniforms.uTree,      bm.tree[0], bm.tree[1], bm.tree[2]);
            gl.uniform1f(uniforms.uTreeDensity, typeof bm.density === 'number' ? bm.density : 0.3);
        }
        if (worn.weights) {
            gl.uniform4f(uniforms.uSaison, worn.weights[0], worn.weights[1], worn.weights[2], worn.weights[3]);
        }
    }

    var SPEED_NORMALIZE = 5.0;
    var TIME_WRAP = 300.0;
    var FLOW_WRAP = 1000.0;

    // The pace of the scroll, in flow units per second at full speed.
    // This is the water's pace: the shader's water field slides at one
    // flow unit, and the mountain bands each slide at their own SPD
    // (a hundredth to a fortieth of that - see the LAYER table in
    // rowing_display.html).
    //
    // The land used to run ten times too fast against the water it
    // stands next to, so its SPDs were divided by ten. That fixed the
    // ratio, and left the boat itself going at a speed no lake has
    // ever had: the surface crossed a quarter of the screen every
    // second, which no eye can read as water - it reads as a blur.
    // So this went from 0.26 to 0.10: the surface now crosses a tenth
    // of the screen in a second, which is the pace of the rower's own
    // boat, and the whole scene can be looked at.
    var FLOW_RATE = 0.10;

    // One stroke is a 0..1 cycle, linear in time, with the finish (end of
    // the drive) pinned at FINISH_PHASE. The drive is the driveFraction of
    // the cycle leading up to it and the recovery is the rest, so the catch
    // sits at FINISH_PHASE - driveFraction. DRIVE_FRACTION is the reference
    // drive:recovery of 1:2, at 24 spm.
    var DRIVE_FRACTION = 1.0 / 3.0;

    // The drive takes a larger share of the stroke as the rate goes up
    // (about 1:2.5 at 18 spm, 1:2 at 24, 1:1.5 at 32, towards 1:1 flat out).
    var DRIVE_REF_SPM      = 24.0;
    var DRIVE_PER_SPM      = 0.0085;
    var DRIVE_FRACTION_MIN = 0.25;
    var DRIVE_FRACTION_MAX = 0.5;
    var DRIVE_EASE_RATE    = 0.5;   // 1/s, so a rate change never jerks the pose
    var driveFraction = DRIVE_FRACTION;

    function driveFractionForSpm(spm) {
        if (!(spm > 0)) return DRIVE_FRACTION;
        return Math.min(DRIVE_FRACTION_MAX, Math.max(DRIVE_FRACTION_MIN,
            DRIVE_FRACTION + (spm - DRIVE_REF_SPM) * DRIVE_PER_SPM));
    }

    // Where those two landmarks sit on the shader's u_phase pose track (8
    // keyframes over 0..1, see rowing_display.html): keyframe 3 is the
    // finish (hands at the chest, full lay-back, hands move away from
    // keyframe 4 on); keyframe 7 repeats the catch of keyframe 0, so
    // 0.875..1.0 holds the catch.
    var FINISH_RENDER_PHASE = 0.375;

    // Boat surge: the hull speeds up through the drive, is fastest just
    // after the finish and slows down over the recovery. Averages 1 over a
    // stroke, so the scenery still covers the same distance.
    var SURGE_AMOUNT     = 0.2;
    var SURGE_PEAK_PHASE = DRIVE_FRACTION + 0.08;   // FINISH_PHASE + 0.08
    // The scenery speed follows a slew-limited copy of the surge, not the
    // raw value: animPhase itself can jump (a frame-gap snap, or the first
    // tick of a fresh lock chasing a still-unverified guess), and without
    // this the whole scene's scroll speed would jump with it. 12/s settles
    // in ~0.2s, fast next to a stroke period (>=1s) so the intended pulse
    // still comes through, slow next to one frame so a phase jump is felt
    // as a brief smooth ramp instead of a jerk.
    var SURGE_SLEW_RATE  = 12.0;   // 1/s
    var displaySurge = 1.0;

    function surgeFactor(a) {
        return 1.0 + SURGE_AMOUNT * Math.cos(2.0 * Math.PI * (a - SURGE_PEAK_PHASE));
    }

    function toRenderPhase(a, drive) {
        var d = drive === undefined ? DRIVE_FRACTION : drive;
        var recovery = 1.0 - d;
        var s = a - FINISH_PHASE;          // cycles since the finish
        s -= Math.floor(s);
        return s < recovery
            ? FINISH_RENDER_PHASE + s * ((1.0 - FINISH_RENDER_PHASE) / recovery)
            : (s - recovery) * (FINISH_RENDER_PHASE / d);
    }

    // ---------------------------------------------------------------------
    // Rowing phases
    //
    // The stroke cycle is made of four phases, in this order:
    //
    //   1. Prise d'eau (ou attaque) / Catch     / transition avant
    //   2. Propulsion (ou appui)    / Drive     / phase motrice
    //   3. Dégagement               / Finish    / transition arrière
    //   4. Replacement (ou retour)  / Recovery  / phase de glisse
    //
    // Catch and Finish are landmarks - the instant the blade enters the
    // water and the instant it leaves it. The table gives them a transition
    // character of their own, so each gets a short window on the pose
    // track. Drive is the effort between the two; Recovery is the glide
    // back to the next catch.
    //
    // The pose track (see toRenderPhase) runs 0..1 with the catch at 0 and
    // the finish at FINISH_RENDER_PHASE - which is exactly the order the
    // four phases appear in. So the phase of a frame is read straight off
    // the pose track, the same value the shader is fed: no second clock to
    // keep in sync with the first.
    // ---------------------------------------------------------------------
    var PHASES = [
        {
            order:    1,
            name:     'Prise d\'eau (ou attaque)',
            english:  'Catch',
            type:     'Transition avant',
            role:     'Immerger la palette',
            segments: 'Tibias verticaux, tronc penché, bras tendus',
            action:   'Relever les mains pour entrer la pelle à la verticale (au carré)'
        },
        {
            order:    2,
            name:     'Propulsion (ou appui)',
            english:  'Drive',
            type:     'Phase motrice',
            role:     'Faire avancer le bateau',
            segments: 'Jambes -> Tronc -> Bras',
            action:   'Pousser sur les cale-pieds, ouvrir le buste, tirer les poignées aux côtés'
        },
        {
            order:    3,
            name:     'Dégagement',
            english:  'Finish',
            type:     'Transition arrière',
            role:     'Sortir la palette',
            segments: 'Jambes tendues, tronc incliné en arrière',
            action:   'Abaisser les mains vers les cuisses et mettre la pelle à plat'
        },
        {
            order:    4,
            name:     'Replacement (ou retour)',
            english:  'Recovery',
            type:     'Phase de glisse',
            role:     'Revenir à l\'attaque et récupérer',
            segments: 'Bras -> Tronc -> Jambes',
            action:   'Tendre les bras, basculer le buste en avant, fléchir les genoux'
        }
    ];

    var PHASE_CATCH = 0, PHASE_DRIVE = 1, PHASE_FINISH = 2, PHASE_RECOVERY = 3;

    // Width of the two transition windows on the pose track, as a share of
    // it. Catch and finish are instants; the windows are what makes them
    // readable as phases of their own instead of single frames.
    var CATCH_WINDOW  = 0.06;
    var FINISH_WINDOW = 0.06;

    // Which phase a pose track position falls in.
    function phaseAt(pose) {
        var p = pose - Math.floor(pose);        // 0..1
        if (p < CATCH_WINDOW) return PHASE_CATCH;
        if (p < FINISH_RENDER_PHASE) return PHASE_DRIVE;
        if (p < FINISH_RENDER_PHASE + FINISH_WINDOW) return PHASE_FINISH;
        return PHASE_RECOVERY;
    }

    // ---------------------------------------------------------------------
    // Stroke sync
    //
    // The rower only reports that a stroke happened (its counter ticks),
    // and only in the next packet, ~1 Hz, so each tick is known to within
    // about a second. Driving the animation from spm alone free-runs it
    // with no tie to the real stroke; snapping it to each packet would be
    // late and jittery. So the tracker locks the cycle onto the ticks: it
    // filters tick times into a finish time and a stroke period, and the
    // animation follows that clock. The finish pose then lands on the real
    // finish even though the packet reporting it arrives afterwards.
    //
    // A tick pins the FINISH, not the catch: the counter increments at the
    // flywheel peak, which is the end of the drive. Checked on the capture
    // in tools/ftms_data.js: the tick packet is the maximum of the decaying
    // flywheel field (bytes 14-15) in 16 of 16 strokes, and the following
    // packet is never higher. The catch is derived, one recovery later.
    // ---------------------------------------------------------------------
    var FINISH_PHASE      = DRIVE_FRACTION;
    var MAX_GAP_S         = 1.5;   // cap on the packet gap used to place a tick
    var PERIOD_MIN_S      = 1.0;   // 60 spm
    var PERIOD_MAX_S      = 8.0;
    var DEFAULT_PERIOD_S  = 2.5;   // first tick, no usable spm
    // Steady-state share of a tick's timing error taken into the finish time
    // (ALPHA) and the period (BETA); both start higher, see stroke(). Tuned
    // on simulated 1 Hz packets, and measured by dev/phase_lag.js: the drawn
    // rower is 0.09-0.19 s from the real one at a steady rate, and 0.23 s
    // on an 18->30 spm ramp (peaks 0.33 s and 0.55 s). BETA was raised from
    // 0.15 to 0.20 for the ramp - a rower who changes tempo is the one who
    // is watching the animation - at the cost of 0.02 s of wobble when the
    // rate is steady. Lower BETA is quieter when steady but lags a tempo
    // change more; higher is the reverse.
    var ALPHA             = 0.3;
    var BETA              = 0.2;
    var OUTLIER_FRACTION  = 0.4;   // tick timing error clamp, as a share of the period
    var AGREE_FRACTION    = 0.3;   // measured period within this of the spm guess: blend
    var GUESS_WEIGHT      = 0.7;   // ... weighting the guess this much
    var STALE_PERIODS     = 2.5;   // no tick for this long: the lock is dropped
    var STALE_SLACK_S     = 1.0;
    var LOCK_SPM_RATIO    = 0.85;  // spm under this share of its tick value = winding down
    var PHASE_PULL        = 5.0;   // 1/s, how fast the drawn phase chases the clock
    var MIN_RATE_FACTOR   = 0.3;   // the drawn phase is never allowed to go backwards
    var MAX_RATE_FACTOR   = 2.5;
    var SNAP_DT_S         = 0.25;  // frame gap (tab was hidden): jump instead of chase

    function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
    function wrap01(x)        { return x - Math.floor(x); }
    function wrapHalf(x)      { return x - Math.round(x); }

    function createPhaseTracker() {
        var lock = null;

        function isStale(now) {
            return now - lock.finishT > STALE_PERIODS * lock.period + STALE_SLACK_S;
        }

        // Falling spm means ftms_integration.js's inactivity watchdog is
        // winding the rower down (it scales spm toward 0 after 1 s of
        // silence). The free-running path winds down with it; a lock would
        // keep rowing at the old period.
        function isLocked(now, spm) {
            return !!lock && !isStale(now) &&
                lock.spmRef > 0 && spm >= LOCK_SPM_RATIO * lock.spmRef;
        }

        return {
            // `count` strokes were counted by the packet arriving at `now`
            // (seconds); `gapS` is the time since the previous packet. The
            // stroke is somewhere in that gap, so its best single guess is
            // the middle of it. The filter averages the rest of the
            // quantisation noise away over the next few strokes.
            stroke: function (now, count, gapS, spm) {
                var z = now - Math.min(gapS, MAX_GAP_S) / 2;

                if (!lock || isStale(now)) {
                    lock = {
                        finishT: z,
                        period:  clamp(spm > 0 ? 60.0 / spm : DEFAULT_PERIOD_S,
                                       PERIOD_MIN_S, PERIOD_MAX_S),
                        ticks:   1,
                        spmRef:  spm,
                        gapS:    Math.min(gapS, MAX_GAP_S)
                    };
                    return;
                }

                if (lock.ticks === 1) {
                    // Second tick: the period so far is only a guess from
                    // spm, and spm is not always the real stroke interval
                    // (it is smoothed and can lag).
                    //
                    // The interval between two ticks is NOT precise either:
                    // each tick is placed in the middle of its packet gap,
                    // so each is good to half a gap and their interval to
                    // about one gap (`tol`). On a real machine the first two
                    // strokes of a row came a packet apart (1.0 s measured)
                    // when the rower rowed every 2.1 s - 60 strokes a minute
                    // drawn for six seconds. So the measured interval does
                    // not replace the guess, it BOUNDS it: the guess is kept
                    // where the ticks allow it, and brought to the nearest
                    // end of what they allow where they do not. Where the
                    // two roughly agree, the guess is the less noisy, so
                    // lean on it - the current spm, not the first tick's:
                    // it has had a stroke longer to settle.
                    var measured = (z - lock.finishT) / count;
                    var guess = spm > 0 ? 60.0 / spm : lock.period;
                    var tol = (lock.gapS + Math.min(gapS, MAX_GAP_S)) / 2.0 / count;
                    var agrees = Math.abs(measured - guess) < AGREE_FRACTION * guess;
                    lock.period = clamp(agrees ? GUESS_WEIGHT * guess + (1.0 - GUESS_WEIGHT) * measured
                                               : clamp(guess, measured - tol, measured + tol),
                                        PERIOD_MIN_S, PERIOD_MAX_S);
                    lock.finishT = z;
                    lock.ticks += count;
                    lock.spmRef = spm;
                    return;
                }

                var predicted = lock.finishT + count * lock.period;
                var limit = OUTLIER_FRACTION * lock.period;
                var err = clamp(z - predicted, -limit, limit);
                // Corrections start big and settle to the steady ALPHA/BETA.
                var alpha = Math.max(ALPHA, 1.0 / (lock.ticks + 1));
                var beta  = Math.max(BETA, 0.5 / lock.ticks);
                lock.finishT = predicted + alpha * err;
                lock.period  = clamp(lock.period + beta * err / count,
                                     PERIOD_MIN_S, PERIOD_MAX_S);
                lock.ticks  += count;
                lock.spmRef  = spm;
            },

            // Next value of the cycle phase for a frame `dt` seconds long.
            advance: function (phase, dt, now, spm) {
                if (!isLocked(now, spm)) return (phase + dt * spm / 60.0) % 1.0;

                var f = 1.0 / lock.period;
                var target = wrap01(FINISH_PHASE + (now - lock.finishT) * f);
                if (dt > SNAP_DT_S) return target;

                // The very first tick of a fresh lock has only a guessed
                // period (from spm, or DEFAULT_PERIOD_S), not a measured
                // one, and the phase it's chasing from is wherever the
                // free-run happened to be (often frozen at the start, since
                // spm reads 0 until the machine has something to average).
                // Chasing that guess at full strength is a one-off, ~1 s
                // lurch every time a rowing bout starts. Keep free-running
                // until the second tick lands and lock.period is a real
                // measured interval; that correction is milder and already
                // covered by the settling window the tracker is tuned for.
                if (lock.ticks < 2) return (phase + dt * spm / 60.0) % 1.0;

                // Chase the clock rather than jump to it: each tick nudges
                // the clock a little, and the drawn rower should absorb
                // that as a brief speed-up or slow-down, never a snap.
                var rate = clamp(f + PHASE_PULL * wrapHalf(target - phase),
                                 MIN_RATE_FACTOR * f, MAX_RATE_FACTOR * f);
                return (phase + dt * rate) % 1.0;
            },

            isLocked: isLocked,
            period:   function () { return lock ? lock.period : null; },
            // The time of the last stroke, as the tracker believes it.
            // The harness reads it to see how far the belief drifts from
            // the real stroke (dev/phase_lag.js).
            finishT:  function () { return lock ? lock.finishT : null; },
            reset:    function () { lock = null; }
        };
    }

    var tracker = createPhaseTracker();

    // Sizes a canvas's backing buffer to its CSS box at the current
    // device pixel ratio. The one canvas of the scene (glCanvas) has
    // to be sized this way, or the picture is drawn at the wrong scale.
    function resizeCanvasToDisplaySize(canvas, dpr) {
        if (!canvas) return;
        var w = Math.floor(canvas.clientWidth * dpr);
        var h = Math.floor(canvas.clientHeight * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
    }

    function resize() {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        resizeCanvasToDisplaySize(gl.canvas, dpr);
        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    }

    // Where the ghost is, right now. Its distance at this moment of the
    // session, against the player's distance at the same moment - the
    // only comparison that means anything.
    function updateGhost() {
      if (!ghostProfile) {
        ghostOn = 0;
        return;
      }
      // The session clock and the distance, carried on from the last frame by
      // the time that has passed since (see packetAt) - not the frame's own,
      // which would hold still for a second and then jump.
      var now = performance.now() / 1000;
      var since = havePacket ? clamp01((now - packetAt) / EXTRAPOLATE_MAX_S) * EXTRAPOLATE_MAX_S : 0;
      var elapsed = sessionElapsed + since;
      var carried = currentDistance + distanceRate * since;
      // What the scene would have carried at this instant if no frame had come
      // in since the last picture: the same distance, run on by the same pace.
      // The difference with what it does carry is the jump a new frame makes -
      // the erg counts whole metres at uneven intervals, so it is usually not
      // nothing. The ghost absorbs it and lets it go over GHOST_EASE_S, instead
      // of taking it in one picture.
      var jump = 0;
      if (ghostPrevPacketAt >= 0) {
        var prevSince = clamp01((now - ghostPrevPacketAt) / EXTRAPOLATE_MAX_S) * EXTRAPOLATE_MAX_S;
        jump = carried - (ghostPrevDistance + ghostPrevRate * prevSince);
      }
      if (!ghostOn) {
        // It was not on the water: it appears where it is, and it sees the
        // rower exactly as the rower is.
        ghostCarryErr = 0;
      } else {
        var dtCarry = now - ghostShownAt;
        if (dtCarry > 0) ghostCarryErr *= Math.exp(-dtCarry / GHOST_EASE_S);
        ghostCarryErr -= jump;
      }
      ghostPrevDistance = currentDistance;
      ghostPrevRate = distanceRate;
      ghostPrevPacketAt = havePacket ? packetAt : -1;
      var distance = carried + ghostCarryErr;
      // The ghost rows on the session clock: it is a replay of a run, and
      // a run goes on. If the rower stops, the gap opens - and at the true
      // distance, the ghost goes on rowing and leaves the picture.
      var gap = Ghost.gapMetres(ghostProfile, elapsed, distance);
      var opening = ghostStartS > 0 ? smoothstep01(0, ghostStartS, elapsed) : 1;
      var target = ghostOffsetFor(gap * opening);
      // How far the picture reaches: the ghost is out of it once its own
      // hull has passed the edge.
      var half = sceneHalfWidth() + GHOST_BOAT_HALF;
      if (!ghostOn || Math.abs(ghostShown) > half) {
        // It is not on the water, or it has left the picture: it is where
        // the gap says it is. Nobody can see where it is out there.
        ghostShown = target;
      } else {
        // It slides towards where the gap says it is, as fast as a boat
        // may: no picture ever moves it further than the speed allows.
        var dtG = now - ghostShownAt;
        var stepG = dtG > 0 ? Math.min(GHOST_MAX_SPEED * dtG, GHOST_MAX_STEP) : 0;
        var diffG = target - ghostShown;
        if (Math.abs(diffG) <= stepG) ghostShown = target;
        else ghostShown += diffG > 0 ? stepG : -stepG;
      }
      ghostShownAt = now;
      // It is drawn while it is in the picture - and it does not leave it
      // in one frame: it fades out over the last of it, so the water keeps
      // his trace and the rower sees him go, not disappear. The fade is
      // over the last GHOST_FADE_M of the picture: past the edge there is
      // nothing left to look at, and he comes back when the rower catches
      // up.
      var edge = sceneHalfWidth() + GHOST_BOAT_HALF;
      var alpha = 0;
      if (Ghost.isVisible(ghostProfile, elapsed, gap, GHOST_MAX_GAP_M)) {
        alpha = clamp01((edge - Math.abs(ghostShown)) / GHOST_FADE_M) *
                clamp01((ghostProfile.duration - elapsed) / GHOST_END_FADE_S);
      }
      if (alpha > 0) {
        ghostOn = alpha;
        ghostPhase = Ghost.phaseAt(ghostProfile, elapsed);
      } else {
        ghostOn = 0;
      }
      // Where it is, drawn or not: the place the gap says.
      ghostOffset = ghostShown;
    }

    // One step of the scene's state, run once per frame. Both renderers call
    // it: the WebGL one draws with what it leaves behind, and the shader-free
    // one shows the stroke strip from the same state - so the koi's swim, the
    // ghost's slide and the chain's speed behave the same in the test build as
    // on the water. Returns the phase to draw.
    function advanceScene(now, dt) {
        updateGhost();
        followSeason();

        // The scene's own clock. It runs faster while the chain is up, so
        // the water moves, the day turns and the weather changes more
        // often. The stroke tracker below keeps using the real clock:
        // the animation's sync with the rower must not be a game effect.
        sceneClock += dt * (1.0 + chainLevel * CHAIN_TIME_SCALE);
        chainPulse = Math.max(0, chainPulse - dt / PULSE_S);
        // The sweep runs on the real clock: it is a moment of the game
        // showing off, not part of the world that speeds up with the
        // chain.
        if (liverySweepT > 0) {
            liverySweepT = Math.max(0, liverySweepT - dt / LIVERY_SWEEP_S);
            liverySweep = liverySweepT;
        } else if (liverySweep !== 0) {
            liverySweep = 0;
        }

        // The koi. It keeps its station ahead of the boat, with a slow
        // sway. Caught, the chain held it long enough that the boat has
        // actually reached it - it goes under the boat's own position
        // and vanishes there, quickly. Missed, the chain broke first and
        // it flees right past the boat's own pace, diving as it goes.
        if (fishExit > 0) {
            fishExit = Math.max(0, fishExit - dt);
            fishFade = fishExit / FISH_EXIT_S;
        } else if (fishDive > 0) {
            // The chain broke before it was caught. It flees right,
            // faster than the boat, sinking as it goes - fully visible
            // the whole way, since fleeing is a thing you watch happen,
            // not a fade to transparent while still on screen. It stays
            // present until it is actually past the right edge, not for
            // a fixed duration - a timer could clear her while she is
            // still clearly on screen on a narrower one.
            fishFade = 1;
            fishDepth += (FISH_RISE_DEPTH - fishDepth) * Math.min(1.0, dt * 1.6);
            fishX += FISH_FLEE_RATE * dt;
            if (fishX > offscreenRightX()) fishDive = 0;
        } else if (fishOn) {
            var fishAspect = sceneAspect();
            // Elle sort : sa place est decidee sur l'image qui la dessine,
            // avec la taille que l'ecran a vraiment. Tant que le canvas
            // n'a pas de taille, elle n'est pas dessinee du tout.
            if (fishPending) {
                if (hasCanvasSize()) {
                    fishX = outOfSightX(fishAspect);
                    fishDepth = FISH_RISE_DEPTH;
                    fishPending = false;
                }
            } else if (lastAspect > 0 && Math.abs(fishAspect - lastAspect) > 1e-6) {
                // L'ecran a change de forme (rotation, barre du navigateur) :
                // une carpe qui attendait hors ecran y reste hors ecran.
                if (fishX > stationFor(lastAspect)) {
                    fishX = Math.max(fishX, outOfSightX(fishAspect));
                }
            }
            lastAspect = fishAspect;
            fishFade = fishPending ? 0 : 1;
            // The game layer says how far she is from the boat, and the
            // boat's speed against hers moves her: faster and she comes in,
            // slower and she pulls away, off the edge of the screen. You
            // watch the distance close.
            var hold = clamp01(fishHold);
            var target = fishTargetFor(fishAspect, fishLead) +
                         Math.sin(sceneClock * 0.31) * 0.025 * (1.0 - hold);
            fishX = fishStep(fishX, target, dt);
            // It comes up from the depths when it surfaces.
            fishDepth += (0 - fishDepth) * Math.min(1.0, dt * 1.2);
        } else {
            fishFade = 0;
        }

        var targetSurge = currentSpm > 0 ? surgeFactor(animPhase) : 1.0;
        displaySurge += (targetSurge - displaySurge) * Math.min(1.0, dt * SURGE_SLEW_RATE);
        flow -= dt * currentSpeed * FLOW_RATE * displaySurge *
                (1.0 + chainLevel * CHAIN_SCROLL_SCALE);
        if (flow < -FLOW_WRAP) flow += FLOW_WRAP;
        if (flow >  FLOW_WRAP) flow -= FLOW_WRAP;

        wakeSpm = currentSpm > 0 ? wakeSpm + (currentSpm - wakeSpm) * Math.min(1.0, dt * 1.5) : 0;
        animPhase = tracker.advance(animPhase, dt, now, currentSpm);
        driveFraction += (driveFractionForSpm(currentSpm) - driveFraction) *
            Math.min(1.0, dt * DRIVE_EASE_RATE);
        var renderPhase = toRenderPhase(animPhase, driveFraction);
        sharpLevel += (chainLevel - sharpLevel) * Math.min(1, dt * SHARP_SLEW);
        return renderPhase;
    }

    function frame() {
        swapProgramWhenReady();
        resize();
        var now = performance.now() / 1000;
        var dt = now - lastT;
        lastT = now;

        var renderPhase = advanceScene(now, dt);

        var timeWrapped = sceneClock % TIME_WRAP;

        gl.uniform1f(uniforms.uTime,   timeWrapped);
        gl.uniform1f(uniforms.uDay,    dayBase + Math.floor(sceneClock / TIME_WRAP) % 1000);
        gl.uniform1f(uniforms.uSpeed,  currentSpeed);
        gl.uniform1f(uniforms.uChain,  chainLevel);
        // The peaks answer the chain too: the hills are round while the
        // rower is at their own pace, and they take angles when they
        // hold above it. The shape of the land is not a reflex, though -
        // it moves on a long leash, so the range evolves over a minute
        // rather than jumping from one shape to the next.
        gl.uniform1f(uniforms.uSharp,  sharpLevel * SHARP_MAX);
        gl.uniform1f(uniforms.uFlow,   flow);
        gl.uniform1f(uniforms.uPhase,  renderPhase);
        gl.uniform1f(uniforms.uSpm,    wakeSpm);
        gl.uniform1f(uniforms.uScale,  spriteScale * (1.0 + chainPulse * PULSE_SCALE));
        gl.uniform1f(uniforms.uAspect, gl.canvas.clientWidth / gl.canvas.clientHeight);
        gl.uniform1f(uniforms.uGhostX,     ghostOffset);
        // The ghost's phase is put on the same track as the player's
        // before it reaches the shader: the profile counts its strokes
        // from the catch, the tracker counts them from the finish, and
        // the render maps the cycle the same way for both. Without this
        // the ghost rows a third of a cycle out of step - and a third of
        // a cycle is enough to make it look like a mirror.
        gl.uniform1f(uniforms.uGhostPhase,
                     toRenderPhase(wrap01(ghostPhase + FINISH_PHASE), driveFraction));
        gl.uniform1f(uniforms.uGhostOn,    ghostOn);
        sendKoi(timeWrapped);
        dressScene();
        gl.uniform1f(uniforms.uLivery, liverySweep);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        if (!shaderReadySent) {
            shaderReadySent = true;
            window.parent.postMessage({ type: 'shaderReady' }, '*');
        }

        if (loadingEl) {
            var el = loadingEl;
            loadingEl = null;
            el.classList.add('fade-out');
            el.addEventListener('transitionend', function() {
                if (el.parentNode) el.parentNode.removeChild(el);
            }, { once: true });
        }

        rafId = requestAnimationFrame(frame);
    }

    // ---------------------------------------------------------------------
    // Phase strip - the shader-free renderer
    //
    // renderMode 'phases' replaces the WebGL scene with the stroke cycle
    // itself: the same tracker, the same pose track, the same surge and
    // drive-fraction easing, drawn as the four phases instead of pixels.
    // Everything the animation decides is still decided here; only the
    // rasterization is gone. That is what lets the end-to-end suite run on
    // a machine with no GPU (CI, a container, a software rasterizer) where
    // the fragment shader is expensive enough to starve the event loop.
    // ---------------------------------------------------------------------
    var stripEl = null;
    var stripCards = [];
    var stripDetail = null;
    var stripPhase = -1;

    function buildPhaseStrip() {
        stripEl = document.getElementById('phase-strip');
        if (!stripEl) return;

        // The strip is display:none in CSS: it only exists in 'phases'
        // mode, and the canvas is hidden in the same breath.
        stripEl.style.display = 'flex';

        var cards = '';
        for (var i = 0; i < PHASES.length; i++) {
            var p = PHASES[i];
            cards += '<div class="phase-card" data-phase-order="' + p.order + '"' +
                     ' data-phase="' + p.english.toLowerCase() + '">' +
                     '<div class="phase-order">' + p.order + '</div>' +
                     '<div class="phase-name">' + p.name + '</div>' +
                     '<div class="phase-english">' + p.english + '</div>' +
                     '<div class="phase-type">' + p.type + '</div>' +
                     '</div>';
        }
        stripEl.innerHTML = '<div class="phase-cards">' + cards + '</div>' +
            '<div class="phase-detail" id="phase-detail"></div>';

        stripCards = stripEl.querySelectorAll('.phase-card');
        stripDetail = document.getElementById('phase-detail');
    }

    function renderPhaseStrip(index) {
        if (!stripEl || index === stripPhase) return;
        stripPhase = index;

        for (var i = 0; i < stripCards.length; i++) {
            if (i === index) stripCards[i].classList.add('active');
            else stripCards[i].classList.remove('active');
        }

        var p = PHASES[index];
        stripEl.setAttribute('data-phase', p.english.toLowerCase());
        stripEl.setAttribute('data-phase-order', String(p.order));
        if (stripDetail) {
            stripDetail.innerHTML =
                '<span class="phase-detail-role">' + p.role + '</span>' +
                '<span class="phase-detail-segments">' + p.segments + '</span>' +
                '<span class="phase-detail-action">' + p.action + '</span>';
        }
    }

    // Which renderer the page should use. 'webgl' is the real scene;
    // 'phases' is the shader-free stand-in used by the test build.
    function renderMode() {
        if (typeof XESYNC_CONFIG !== 'undefined' && XESYNC_CONFIG.renderMode) {
            return XESYNC_CONFIG.renderMode;
        }
        return 'webgl';
    }

    function initPhases() {
        var canvas = document.getElementById('glCanvas');
        if (canvas) canvas.style.display = 'none';

        buildPhaseStrip();

        t0 = performance.now() / 1000;
        lastT = t0;
        flow = 0;
        animPhase = 0;
        driveFraction = DRIVE_FRACTION;
        displaySurge = 1.0;
        tracker.reset();
        currentSpeed = 0;
        currentSpm = 0;
        shaderReadySent = false;
        loadingEl = document.getElementById('gl-loading');

        framePhases();
    }

    function framePhases() {
        var now = performance.now() / 1000;
        var dt = now - lastT;
        lastT = now;

        advanceScene(now, dt);
        renderPhaseStrip(phaseAt(toRenderPhase(animPhase, driveFraction)));

        if (!shaderReadySent) {
            shaderReadySent = true;
            window.parent.postMessage({ type: 'shaderReady' }, '*');
        }

        if (loadingEl) {
            var el = loadingEl;
            loadingEl = null;
            el.classList.add('fade-out');
            el.addEventListener('transitionend', function() {
                if (el.parentNode) el.parentNode.removeChild(el);
            }, { once: true });
        }

        rafId = requestAnimationFrame(framePhases);
    }

    // Starts building the program of a scenery (null: the app's own river)
    // and does not wait for it: asking for the result is what waits.
    function startProgram(key) {
        var source = document.getElementById('fs').textContent;
        if (key && typeof Decors !== 'undefined') {
            try {
                source = Decors.assemble(source, key) || source;
            } catch (e) {
                console.error('Scenery not assembled:', e.message);
            }
        }
        var prog = gl.createProgram();
        var sources = [[gl.VERTEX_SHADER, document.getElementById('vs').textContent],
                       [gl.FRAGMENT_SHADER, source]];
        for (var i = 0; i < 2; i++) {
            var sh = gl.createShader(sources[i][0]);
            gl.shaderSource(sh, sources[i][1]);
            gl.compileShader(sh);
            gl.attachShader(prog, sh);
            // Released with the program: a linked program keeps what it needs.
            gl.deleteShader(sh);
        }
        // The same place in every program, so changing the program does not
        // have to set the buffer again.
        gl.bindAttribLocation(prog, 0, 'a_pos');
        gl.linkProgram(prog);
        return prog;
    }

    // This phone cannot draw that scenery: say why, and draw the river.
    function refuseScenery(prog) {
        reportProgram(prog);
        gl.deleteProgram(prog);
        decorKey = null;
        var river = startProgram(null);
        reportProgram(river);
        return river;
    }

    // What went wrong with a program, if anything did.
    function reportProgram(prog) {
        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
        (gl.getAttachedShaders(prog) || []).forEach(function (sh) {
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
                console.error('Shader compile error:', gl.getShaderInfoLog(sh));
            }
        });
        console.error('Shader link error:', gl.getProgramInfoLog(prog));
    }

    // A scenery chosen on the start menu: compiled while the current one
    // goes on being drawn, then swapped in.
    function swapProgramWhenReady() {
        if (nextProgram && nextProgram.key !== decorKey) {
            gl.deleteProgram(nextProgram.prog);     // changed their mind
            nextProgram = null;
        }
        if (decorKey === programKey) return;
        if (!nextProgram) {
            if (performance.now() / 1000 - decorChosenAt < DECOR_REST_S) return;
            nextProgram = { prog: startProgram(decorKey), key: decorKey };
            return;
        }
        if (parallelExt) {
            if (!gl.getProgramParameter(nextProgram.prog, parallelExt.COMPLETION_STATUS_KHR)) return;
        }
        var prog = nextProgram.prog;
        var ready = gl.getProgramParameter(prog, gl.LINK_STATUS);
        nextProgram = null;
        if (!ready) prog = refuseScenery(prog);
        var old = glProgram;
        glProgram = prog;
        programKey = decorKey;
        gl.useProgram(prog);
        uniforms = locateUniforms(prog);
        if (old) gl.deleteProgram(old);
    }

    function locateUniforms(prog) {
        return {
            uTime:   gl.getUniformLocation(prog, 'u_time'),
            uDay:    gl.getUniformLocation(prog, 'u_day'),
            uSpeed:  gl.getUniformLocation(prog, 'u_speed'),
            uChain:  gl.getUniformLocation(prog, 'u_chain'),
            uSharp:  gl.getUniformLocation(prog, 'u_sharp'),
            uFlow:   gl.getUniformLocation(prog, 'u_flow'),
            uPhase:  gl.getUniformLocation(prog, 'u_phase'),
            uSpm:    gl.getUniformLocation(prog, 'u_spm'),
            uScale:  gl.getUniformLocation(prog, 'u_scale'),
            uAspect: gl.getUniformLocation(prog, 'u_aspect'),
            uGhostX:     gl.getUniformLocation(prog, 'u_ghostX'),
            uGhostPhase: gl.getUniformLocation(prog, 'u_ghostPhase'),
            uGhostOn:    gl.getUniformLocation(prog, 'u_ghostOn'),
            u_koiOn:     gl.getUniformLocation(prog, 'u_koiOn'),
            u_koiX:      gl.getUniformLocation(prog, 'u_koiX'),
            u_koiY:      gl.getUniformLocation(prog, 'u_koiY'),
            u_koiScale:  gl.getUniformLocation(prog, 'u_koiScale'),
            u_koiHold:   gl.getUniformLocation(prog, 'u_koiHold'),
            u_koiTough:  gl.getUniformLocation(prog, 'u_koiTough'),
            u_koiFade:   gl.getUniformLocation(prog, 'u_koiFade'),
            u_koiYaw:    gl.getUniformLocation(prog, 'u_koiYaw'),
            u_koiSwim:   gl.getUniformLocation(prog, 'u_koiSwim'),
            u_koiBurst:  gl.getUniformLocation(prog, 'u_koiBurst'),
            uHullA:      gl.getUniformLocation(prog, 'u_hullA'),
            uHullB:      gl.getUniformLocation(prog, 'u_hullB'),
            uShirt:      gl.getUniformLocation(prog, 'u_shirt'),
            uShorts:     gl.getUniformLocation(prog, 'u_shorts'),
            uCap:        gl.getUniformLocation(prog, 'u_cap'),
            uTint:       gl.getUniformLocation(prog, 'u_tint'),
            uLivery:     gl.getUniformLocation(prog, 'u_livery'),
            uRidgeFar:   gl.getUniformLocation(prog, 'u_ridgeFar'),
            uRidgeNear:  gl.getUniformLocation(prog, 'u_ridgeNear'),
            uTree:       gl.getUniformLocation(prog, 'u_tree'),
            uTreeDensity: gl.getUniformLocation(prog, 'u_treeDensity'),
            uSaison:     gl.getUniformLocation(prog, 'u_saison')
        };
    }

    function initRowing() {
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }

        if (renderMode() === 'phases') {
            initPhases();
            return;
        }

        // Let the previous scene's program and buffer go: every reconnect
        // built new ones and kept the old ones alive.
        if (gl) {
            try { if (glProgram) gl.deleteProgram(glProgram); } catch (e) {}
            try { if (glBuffer) gl.deleteBuffer(glBuffer); } catch (e) {}
        }
        if (gl && nextProgram) {
            try { gl.deleteProgram(nextProgram.prog); } catch (e) {}
        }
        nextProgram = null;
        glProgram = null;
        glBuffer = null;

        var canvas = document.getElementById('glCanvas');
        gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
        if (!gl) {
            document.getElementById('wrapper').innerHTML =
                '<p style="color:#fff;padding:20px">WebGL not supported</p>';
            return;
        }

        parallelExt = gl.getExtension('KHR_parallel_shader_compile');
        var prog = startProgram(decorKey);
        if (!decorKey) reportProgram(prog);
        else if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) prog = refuseScenery(prog);
        glProgram = prog;
        programKey = decorKey;
        gl.useProgram(prog);

        glBuffer = gl.createBuffer();
        var buf = glBuffer;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
            -1,-1,  1,-1,  -1, 1,
            -1, 1,  1,-1,   1, 1
        ]), gl.STATIC_DRAW);

        gl.enableVertexAttribArray(0);        // a_pos, see startProgram
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        uniforms = locateUniforms(prog);

        // The scene never waits to be dressed: it shows the boat as it
        // always was, and changes when the history says so.
        dressScene();

        t0 = performance.now() / 1000;
        lastT = t0;
        sceneClock = 0;
        flow = 0;
        animPhase = 0;
        driveFraction = DRIVE_FRACTION;
        displaySurge = 1.0;
        tracker.reset();
        currentSpeed = 0;
        currentSpm = 0;
        shaderReadySent = false;
        loadingEl = document.getElementById('gl-loading');

        if (!resizeBound) {
            window.addEventListener('resize', resize);
            resizeBound = true;
        }
        resize();
        frame();
    }

    return {
        setConsoleValues: function(distance, watts, elapsedtime, pace, spm, heartrate, cals, _delay, strokes) {
            document.getElementById('distance').textContent = distance;
            document.getElementById('watts').textContent = watts;
            document.getElementById('elapsedtime').textContent = elapsedtime;
            document.getElementById('pace').textContent = pace;
            document.getElementById('spm').textContent = spm;
            document.getElementById('heartrate').textContent = heartrate;
            document.getElementById('cals').textContent = cals;
            document.getElementById('strokes').textContent = strokes;
        },
        setConsoleSpeedAndSpm: function(speed, spm, distance, elapsedSeconds) {
            var hasDistance = typeof distance === 'number' && isFinite(distance);
            var hasElapsed = typeof elapsedSeconds === 'number' && isFinite(elapsedSeconds);
            // A real frame carries both: this is what the scene carries on from.
            if (hasDistance && hasElapsed) {
                var now = performance.now() / 1000;
                if (!havePacket || elapsedSeconds < sessionElapsed) {
                    distanceRate = 0;       // a first frame, or a new session: no pace yet
                    frameHistory.length = 0;
                    // A new session is a new race: the ghost comes back onto
                    // the water where it is, it does not slide in from where
                    // the last one left it.
                    ghostOn = 0;
                    ghostShownAt = 0;
                }
                // Every frame with a later clock is kept, the first one too:
                // the pace is read over the last RATE_WINDOW frames.
                if (frameHistory.length === 0 || elapsedSeconds > frameHistory[frameHistory.length - 1].t) {
                    frameHistory.push({ t: elapsedSeconds, d: distance });
                    while (frameHistory.length > RATE_WINDOW + 1) frameHistory.shift();
                }
                if (frameHistory.length >= 2) {
                    var oldest = frameHistory[0];
                    var newest = frameHistory[frameHistory.length - 1];
                    var span = newest.t - oldest.t;
                    var rate = span > 0 ? (newest.d - oldest.d) / span : 0;
                    distanceRate = (isFinite(rate) && rate > 0) ? Math.min(rate, 10) : 0;
                }
                packetAt = now;
                havePacket = true;
            }
            if (hasDistance) currentDistance = distance;
            if (hasElapsed) sessionElapsed = elapsedSeconds;
            currentSpeed = Math.min(speed / SPEED_NORMALIZE, 1.0);
            currentSpm = spm;
        },
        // `count` strokes were just counted by the rower; `gapS` is the time
        // since the packet before. Call after setConsoleSpeedAndSpm, so the
        // spm it is paired with is the one reported alongside the stroke.
        noteStroke: function(count, gapS) {
            tracker.stroke(performance.now() / 1000, count, gapS, currentSpm);
        },
        // The chain level, 0..1. Called by controller.js on every packet,
        // from the game layer's state (run_score.js).
        setChainLevel: function(level) {
            chainLevel = (typeof level === 'number' && isFinite(level))
                ? clamp01(level)
                : 0;
        },
        // A tier up: a short surge of the boat.
        pulseChain: function() {
            chainPulse = 1;
        },
        // The ghost of the best run. The profile comes from ghost.js,
        // built from the samples the server already has.
        setGhostProfile: function(profile) {
            ghostProfile = profile || null;
            ghostOn = 0;
            ghostOffset = 0;
            ghostShown = 0;
            ghostShownAt = 0;
            ghostCarryErr = 0;
            ghostPrevPacketAt = -1;
        },
        // The koi. The game layer says whether it is there and how
        // close it is to being landed; the scene swims it, and says
        // nothing. A koi that was caught goes transparent where the boat
        // caught it; a koi that dived goes back down into the depths.
        setFish: function(st) {
            var present = !!(st && st.present);
            var landed = !!(st && st.landed);
            if (st && typeof st.tough === 'number' && isFinite(st.tough)) fishTough = clamp01(st.tough);
            fishHold = (st && typeof st.hold === 'number' && isFinite(st.hold))
                ? clamp01(st.hold)
                : 0;
            // Without a lead of its own (the demo panel, older callers), the
            // hold is the whole story: the distance left is what it has not closed.
            fishLead = (st && typeof st.lead === 'number' && isFinite(st.lead))
                ? Math.max(0, st.lead)
                : 1 - fishHold;
            if (present) {
                if (!fishOn) {
                    // She swims in from the right - the same edge the
                    // flee exit uses - rather than appearing already
                    // in place; the existing swim-toward-target easing
                    // in the fishOn branch below carries her the rest
                    // of the way in.
                    // Sa place n'est pas decidee ici : elle est decidee
                    // sur l'image qui la dessine, avec la taille que
                    // l'ecran a vraiment a ce moment-la.
                    fishPending = true;
                    fishDive = 0;
                }
                fishOn = 1;
                fishExit = 0;
            } else if (fishOn) {
                fishOn = 0;
                if (landed && !fishLandedSeen) fishExit = FISH_EXIT_S;
                else if (!fishLandedSeen) fishDive = 1;
            }
            fishLandedSeen = landed;
        },
        // The day's conditions: the index the shader uses to pick the
        // weather. The day's own index, so the sky is the same for
        // everyone rowing at this hour.
        setSceneDay: function(index) {
            dayBase = (typeof index === 'number' && isFinite(index))
                ? Math.floor(index)
                : 0;
        },
        // The dressing. The outfit comes from costume.js: the livery of
        // the boat, the kit of the rower, and the theme of the hour.
        // When the livery is a different one from the one the scene was
        // already wearing, a sweep of light runs along the hull - the
        // only announcement the game makes by itself.
        setCostume: function(outfit) {
            if (!outfit || !outfit.livery || !outfit.theme) return;
            var wasKey = costumeKey;
            costume = outfit;
            costumeKey = outfit.livery.key;
            if (wasKey !== null && wasKey !== costumeKey) {
                liverySweepT = 1;
                liverySweep = 1;
            }
        },
        // The scenery (see decors.js). Before initRowing() it is only noted;
        // while the scene runs, frame() builds it aside and swaps it in.
        setDecor: function(key) {
            if (typeof Decors === 'undefined' || !Decors.find(key) || key === decorKey) return;
            decorKey = key;
            decorChosenAt = performance.now() / 1000;
            seasonWorn = -1;
        },
        // Exposed for tests: the scene's half of the game layer, so a
        // test can check that the chain really reaches the renderer.
        _internals: {
            chainLevel: function () { return chainLevel; },
            chainPulse: function () { return chainPulse; },
            sceneClock: function () { return sceneClock; },
            dayBase: function () { return dayBase; },
            ghostOn: function () { return ghostOn; },
            ghostOffset: function () { return ghostOffset; },
            sceneHalfWidth: function () { return sceneHalfWidth(); },
            ghostPhase: function () { return ghostPhase; },
            ghostProfile: function () { return ghostProfile; },
            fishOn: function () { return fishOn; },
            fishX: function () { return fishX; },
            stationFor: stationFor,
            fishStep: fishStep,
            fishTargetFor: fishTargetFor,
            // How far she reaches back, and where she is entirely out of
            // sight: the tests use them to check that nothing of her is
            // on the screen when she surfaces.
            koiReach: koiReach,
            outOfSightX: outOfSightX,
            offscreenRightX: offscreenRightX,
            FISH_SWIM_SPEED: FISH_SWIM_SPEED,
            FISH_MAX_STEP_S: FISH_MAX_STEP_S,
            fishPending: function () { return fishPending; },
            hasCanvasSize: hasCanvasSize,
            fishHold: function () { return fishHold; },
            fishLead: function () { return fishLead; },
            fishFade: function () { return fishFade; },
            fishExit: function () { return fishExit; },
            // The koi, as the shader last received her.
            koiUniforms: function () { return koiSent; },
            // Drops her straight to "gone", bypassing the catch/flee
            // sequences - for the koiDemo panel's "Faire apparaître",
            // so clicking it always replays the surfacing from
            // scratch instead of doing nothing when she is already on
            // screen. Nothing in the real app calls this.
            forceFishGone: function () {
                fishOn = 0; fishExit = 0; fishDive = 0; fishLandedSeen = false;
                fishPending = false; lastAspect = 0;
            },
            FISH_STATION_X: FISH_STATION_X,
            // The scene's own geometry: the water's line, the boat's
            // lift on it, and how deep the koi starts when she
            // surfaces. The tests use them to check that she swims in
            // the clear - see tests/e2e/koi.spec.js.
            HORIZON: HORIZON,
            BOAT_LIFT: BOAT_LIFT,
            FISH_RISE_DEPTH: FISH_RISE_DEPTH,
            costume: function () { return costume; },
            decor: function () { return decorKey; },
            decorPending: function () { return decorKey !== programKey; },
            wornOutfit: wornOutfit,
            followSeason: followSeason,
            costumeKey: function () { return costumeKey; },
            liverySweep: function () { return liverySweep; },
            updateGhost: updateGhost,
            setGhostStart: function (s) { ghostStartS = s; },
            sessionElapsed: function () { return sessionElapsed; },
            currentDistance: function () { return currentDistance; },
            CHAIN_TIME_SCALE: CHAIN_TIME_SCALE,
            CHAIN_SCROLL_SCALE: CHAIN_SCROLL_SCALE,
            PULSE_S: PULSE_S,
            PULSE_SCALE: PULSE_SCALE
        },
        // Exposed for tests/rowing_sync.test.js.
        createPhaseTracker: createPhaseTracker,
        toRenderPhase: toRenderPhase,
        surgeFactor: surgeFactor,
        driveFractionForSpm: driveFractionForSpm,
        FINISH_PHASE: FINISH_PHASE,
        DRIVE_EASE_RATE: DRIVE_EASE_RATE,
        DRIVE_FRACTION: DRIVE_FRACTION,
        // The four phases of the stroke, and which one a pose track
        // position falls in. Exposed for tests/rowing_phases.test.js.
        PHASES: PHASES,
        phaseAt: phaseAt,
        PHASE_CATCH: PHASE_CATCH,
        PHASE_DRIVE: PHASE_DRIVE,
        PHASE_FINISH: PHASE_FINISH,
        PHASE_RECOVERY: PHASE_RECOVERY,
        FINISH_RENDER_PHASE: FINISH_RENDER_PHASE,
        initRowing: initRowing,
        stopAllAnimations: function() {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
        }
    };
})();

var initRowing = RowingAnimation.initRowing;
var setConsoleValues = RowingAnimation.setConsoleValues;
var setConsoleSpeedAndSpm = RowingAnimation.setConsoleSpeedAndSpm;
var noteStroke = RowingAnimation.noteStroke;
var setChainLevel = RowingAnimation.setChainLevel;
var pulseChain = RowingAnimation.pulseChain;
var setSceneDay = RowingAnimation.setSceneDay;
var setGhostProfile = RowingAnimation.setGhostProfile;
var setCostume = RowingAnimation.setCostume;
var setDecor = RowingAnimation.setDecor;
var setFish = RowingAnimation.setFish;
