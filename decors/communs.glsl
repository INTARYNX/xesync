// =====================================================================
// decors/communs.glsl - la boite a outils du decor.
//
// Ce fichier est tire du shader de l'app (app/rowing_display.html) par
// decors/outils/extraire-reference.js : tout ce qui y figure existe deja
// dans l'app, mot pour mot, sauf les trois dernieres aides (dayPhase,
// nightK, sunHeightNow) ajoutees pour les decors.
// =====================================================================

    // The shape of a range.
    //
    // A sine is round: the hills are domes, and they always have been.
    // A triangle has straight flanks and a point at the top: that is
    // what an angular peak looks like from the water.
    //
    // The two share the same rhythm and the same length of wave, so the
    // range does not change size when it changes shape - the hills can
    // go from one to the other without the land jumping under the boat.
    float peakProfile(float x, float sharp) {
      float rounded = sin(x);
      float tri = abs(fract((x + 1.5707963) / TAU + 0.5) - 0.5) * 4.0 - 1.0;
      return mix(rounded, tri, sharp);
    }

    struct Band {
        float baseY;      // the band's own line, above the horizon
        float amp;        // how much the swell moves it
        float freq;       // the shape of its crest
        float phase;
        float sharp;      // how angular the crest is
        float agitation;  // how hard the swell is working it
        float spd;        // how fast this depth scrolls
    };

    // The crest of a band, at one point of its own scroll space. The
    // one formula the land is made of: the band paints itself with it,
    // and the village standing on it is planted with it.
    float bandCrest(Band b, float sc) {
        float n = noise(vec2(sc * 8.0, b.baseY * 5.0)) * 0.5 - 0.25;
        float s = peakProfile(sc * b.freq + b.phase, b.sharp);
        return b.baseY + (s + n) * b.amp * b.agitation;
    }

    float softEdge(float d, float soft) {
        return smoothstep(-soft, soft, d);
    }

    // One layer of fairy lights: soft glowing motes drifting upward. A cell
    // holds at most one mote, kept inside the cell, so one lookup per layer
    // is enough. u_time wraps every 300 s, so everything periodic here runs
    // a whole number of cycles per wrap, and the vertical cell index wraps
    // at `rise` (the cells scrolled per wrap): no jump when the clock wraps.
    vec3 motes(vec2 p, float cells, float rise, float seed, float dens, float tt){
      vec2 g = p * cells;
      g.y -= tt * rise;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      id.y = mod(id.y, rise);
      float h  = hash(id + seed);
      float h2 = hash(id + seed + 7.31);
      float h3 = hash(id + seed + 19.7);
      vec2 pos = (vec2(h, h2) - 0.5) * 0.4 +
                 0.10 * vec2(sin(TAU * (tt * 6.0 + h * 5.0)),
                             cos(TAU * (tt * 5.0 + h2 * 5.0)));
      float d = length(f - pos);
      float tw = 0.35 + 0.65 * (0.5 + 0.5 * sin(TAU * (tt * (90.0 + floor(h2 * 90.0)) + h * 9.0)));
      // A firefly's light is small: a point with a halo around it, not
      // a lamp. The halo was twice this wide, and read as a spark of
      // confetti rather than an insect.
      float glow = exp(-d * d * 220.0) * 0.38 + smoothstep(0.025, 0.0, d);
      // Fireflies are yellow. The pink and the blue of the first
      // version were fairy lights: pretty, but not insects.
      vec3 c = vec3(1.00, 0.92, 0.42);
      return c * glow * tw * step(1.0 - dens, h3);
    }

    // The rower's keyframes: eight poses around the stroke cycle, seven
    // joints each (foot, knee, hip, shoulder, elbow, hand, head). The
    // table is read by the loops in main(), which interpolate it - the
    // player's pose, and the ghost's, come from the same table.
    vec2 KF[56];

    // Catmull-Rom through the keyframes: the joints keep their speed
    // across a keyframe instead of changing direction abruptly.
    vec2 catmull(vec2 a, vec2 b, vec2 a0, vec2 b1, float t) {
      return 0.5 * (2.0 * a + (b - a0) * t +
                    (2.0 * a0 - 5.0 * a + 4.0 * b - b1) * t * t +
                    (3.0 * a - a0 - 3.0 * b + b1) * t * t * t);
    }

    // Stars: one fine point per cell at most, each with its own size and
    // twinkle (whole cycles per u_time wrap). tt = u_time / 300.
    float starField(vec2 p, float tt){
      vec2 g = p * 70.0;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h  = hash(id + 3.0);
      float h2 = hash(id + 11.0);
      vec2 pos = (vec2(h2, fract(h2 * 13.7)) - 0.5) * 0.7;
      float size = mix(0.09, 0.22, fract(h * 17.0));
      float tw = 0.65 + 0.35 * sin(TAU * (tt * (60.0 + floor(h2 * 120.0)) + h * 5.0));
      return smoothstep(size, 0.0, length(f - pos)) * step(0.88, h) * tw;
    }

    // The moon crosses the sky over the night (0 = rising, 1 = setting).
    float moonTime(float tt){ return (tt - 0.66) / 0.32; }
    vec2 moonPos(float mt){
      return vec2(0.5 + (mt - 0.5) * 0.9, 0.60 + 0.30 * sin(mt * 3.14159265));
    }

    // How much aurora there is right now: deep in the night, for about a
    // minute, and only on some days (a different roll each day cycle, so
    // most nights stay plain). tt = u_time / 300.
    float auroraAmount(float tt){
      return smoothstep(0.72, 0.78, tt) * (1.0 - smoothstep(0.88, 0.94, tt)) *
             step(0.62, hash(vec2(u_day, 17.0))) * (0.7 + 0.5 * hash(vec2(u_day, 29.0))) *
             (0.6 + 0.4 * sin(TAU * tt * 6.0));
    }

    // Aurora curtain at horizontal position x, h above the horizon: a bright
    // wavy lower hem, fading upward into rays, green at the hem to violet on
    // top. Everything periodic runs whole cycles per u_time wrap.
    vec3 aurora(float x, float h, float tt){
      float aw = sin(x * 5.0 + 1.6 * sin(x * 2.3 + TAU * tt * 3.0) + TAU * tt * 2.0);
      float d = h - (0.22 + 0.05 * aw);
      float curtain = smoothstep(-0.025, 0.012, d) * exp(-max(d, 0.0) / 0.10);
      float patch = smoothstep(0.25, 0.60,
          noise(vec2(x * 2.2 + 3.0 + 0.6 * sin(TAU * tt * 2.0), 1.7 + u_day)));
      float rays = (0.45 + 0.75 * noise(vec2(x * 30.0 + 1.5 * aw, 7.0))) *
                   (0.85 + 0.15 * sin(TAU * tt * 40.0 + x * 12.0));
      vec3 c = mix(vec3(0.20, 1.00, 0.70), vec3(0.65, 0.45, 1.00), smoothstep(0.0, 0.16, d));
      return c * curtain * rays * patch;
    }

