// NOM : Alpes
// =====================================================================
// decors/08-alpes.glsl
//
// De grands sommets denteles, la neige qui prend le rose du soir, une
// cascade sur la paroi du milieu, des pres verts, des sapins, des
// chalets et une chapelle a bulbe. Un lac clair, qui reflete les cimes.
//
// La chaine : les sommets se redressent et montent, la neige s'embrase.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol du pre : la bande la plus proche.
    #define SOL(x) (horizon + 0.012 + (peakProfile((x) * 30.0 + 1.0, 0.0) + \
                    noise(vec2((x) * 8.0, 2.0)) * 0.5 - 0.25) * 0.008 * (1.0 + u_chain * 0.5))

    // Un chalet : un mur de bois, un toit bas et large.
    float chaletAlpes(vec2 p) {
      float mur = softEdge(0.38 - abs(p.x), 0.035) * softEdge(0.42 - p.y, 0.035);
      float toitHW = 0.54 * (0.74 - p.y) / 0.34;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.40, 0.035) * softEdge(0.74 - p.y, 0.035);
      return max(mur, toit);
    }

    // Une chapelle : une nef, un clocher a bulbe.
    float chapelleAlpes(vec2 p) {
      float nef = softEdge(0.32 - abs(p.x), 0.035) * softEdge(0.42 - p.y, 0.035);
      float toitHW = 0.42 * (0.72 - p.y) / 0.30;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.40, 0.035) * softEdge(0.72 - p.y, 0.035);
      vec2 t = p - vec2(0.30, 0.0);
      float tour = softEdge(0.12 - abs(t.x), 0.035) * softEdge(0.92 - t.y, 0.035);
      vec2 b = vec2(t.x / 0.17, (t.y - 1.04) / 0.16);
      float bulbe = softEdge(1.0 - dot(b, b), 0.035) * softEdge(t.y - 0.90, 0.035);
      float croix = softEdge(0.02 - abs(t.x), 0.02) * softEdge(t.y - 1.18, 0.02) * softEdge(1.34 - t.y, 0.02);
      return max(max(nef, toit), max(max(tour, bulbe), croix));
    }

    #define BATIMENT(p, k) ((k) < 0.70 ? chaletAlpes(p) : chapelleAlpes(p))

    // Un sapin : etroit, ses cotes se creusent.
    #define ARBRE(d, h, k) ((k) < 0.88 \
      ? (h) * pow(max(0.0, 1.0 - (d) / (0.5 * 0.50 * (h))), 1.30) \
      : (h) * 1.25 * pow(max(0.0, 1.0 - (d) / (0.5 * 0.14 * (h))), 2.2))

    // La crete d'un sommet : un profil de pics, un bruit de terrain, des
    // aretes vives. La chaine les redresse et les monte.
    float creteAlpes(float sc, float base, float amp, float freq, float phase) {
      return base + (peakProfile(sc * freq + phase, u_sharp) +
             noise(vec2(sc * 8.0, base * 5.0)) * 0.5 - 0.25 +
             (noise(vec2(sc * 37.0, base * 3.0)) - 0.5) * 0.30) * amp * (1.0 + u_chain * 0.7);
    }

    // Un sommet : la crete, la roche, la neige au-dessus de la limite.
    #define PIC(BASE, AMP, FREQ, PHASE, SPD, TEINTE, NEIGE) \
      { \
        float sc = u - flow * SPD; \
        float crete = horizon + creteAlpes(sc, BASE, AMP, FREQ, PHASE); \
        if (y < crete) { \
          float t = clamp((crete - y) / (crete - horizon + 0.001), 0.0, 1.0); \
          vec3 c = mix(TEINTE, TEINTE * 0.66, t); \
          float limite = horizon + NEIGE + (noise(vec2(sc * 26.0, 3.0)) - 0.5) * 0.040; \
          c = mix(c, cNeige, smoothstep(limite - 0.004, limite + 0.004, y)); \
          col = mix(c, c * vec3(0.22, 0.28, 0.46), nuit); \
        } \
      }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.36, 0.42, 0.72), vec3(0.20, 0.46, 0.84),
                          vec3(0.26, 0.22, 0.52), vec3(0.02, 0.04, 0.14));
      vec3 milieu = cielMilieu(tt, vec3(0.98, 0.72, 0.70), vec3(0.62, 0.78, 0.94),
                               vec3(0.96, 0.48, 0.44), vec3(0.07, 0.11, 0.26));
      vec3 bas = cielBas(tt, vec3(1.00, 0.86, 0.70), vec3(0.88, 0.94, 0.98),
                         vec3(1.00, 0.68, 0.46), vec3(0.14, 0.20, 0.36));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      col = soleil(col, P, horizon, tt, 0.062, vec3(1.0, 0.66, 0.46), vec3(1.0, 0.97, 0.90));
      col = etoiles(col, P, sy, tt, 1.0);
      col = lune(col, P, tt, 0.032);

      // quelques nuages accroches aux cimes
      float n = nuages(u, sy, flow, 2.2, 0.56);
      vec3 cNuage = mix(vec3(1.0, 0.97, 0.96), vec3(0.20, 0.24, 0.38), nuit);
      col = mix(col, cNuage, n * 0.55);

      // la neige prend la couleur du ciel : rose au soir, et la chaine
      // l'embrase
      vec3 cNeige = mix(vec3(0.95, 0.97, 1.00), bas, 0.30 + 0.25 * u_chain);

      // les sommets, du plus lointain au plus proche
      PIC(0.165, 0.090, 11.0, 0.0, 0.008, vec3(0.52, 0.60, 0.76), 0.090)
      PIC(0.110, 0.075, 16.0, 1.2, 0.013, vec3(0.34, 0.42, 0.56), 0.120)
      PIC(0.060, 0.045, 23.0, 2.6, 0.020, vec3(0.22, 0.32, 0.34), 0.170)

      // la cascade : un filet blanc sur la paroi du milieu
      {
        float sc = u - flow * 0.013;
        float crete = horizon + creteAlpes(sc, 0.110, 0.075, 16.0, 1.2);
        float xw = (fract(sc * 0.8) - 0.5) / 0.8;
        float filet = smoothstep(0.0055, 0.0020, abs(xw)) * step(y, crete - 0.012) *
                      smoothstep(horizon + 0.004, horizon + 0.022, y);
        filet *= 0.72 + 0.28 * noise(vec2(y * 150.0 + u_time * 2.5, 3.0));
        col = mix(col, mix(vec3(0.96, 0.98, 1.00), vec3(0.30, 0.36, 0.52), nuit), filet * 0.92);
      }

      // le pre : de l'herbe, des sapins, des chalets
      float scPre = u - flow * 0.034;
      float cretePre = SOL(scPre);
      if (y < cretePre) {
        vec3 c = mix(vec3(0.28, 0.52, 0.26), vec3(0.18, 0.38, 0.22),
                     clamp((cretePre - y) / 0.02, 0.0, 1.0));
        col = mix(c, c * vec3(0.24, 0.30, 0.44), nuit);
      }
      RANGEE(scPre, 24.0, 0.65, 0.044, aspect, u, y, vec3(0.08, 0.22, 0.14), vec3(0.03, 0.07, 0.09), SOL, ARBRE)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scPre, 5.0, 0.40, 0.032, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.70 ? vec3(0.46, 0.30, 0.18) : vec3(0.92, 0.90, 0.86);
        c = mix(c, c * vec3(0.30, 0.32, 0.46), nuit);
        col = mix(col, c, hCover);
      }

      // la brume du fond de la vallee
      vec3 brume = mix(mix(bas, vec3(0.92, 0.96, 0.98), 0.3), vec3(0.10, 0.16, 0.26), nuit);
      col = mix(col, brume, smoothstep(horizon + 0.04, horizon, y) * 0.34);
      return col;
    }

    // --- l'eau : le lac --------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // claire, bleu-vert, pale pres de la rive
      vec3 proche = mix(vec3(0.05, 0.22, 0.27), vec3(0.02, 0.06, 0.10), nuit);
      vec3 moyen = mix(vec3(0.13, 0.42, 0.48), vec3(0.05, 0.12, 0.18), nuit);
      vec3 loin = mix(vec3(0.54, 0.76, 0.78), vec3(0.12, 0.22, 0.30), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir du sommet du milieu
      float ry = horizon + (horizon - y) * 1.5 + (waves - 0.5) * 0.03;
      float creteM = horizon + creteAlpes(u - flow * 0.013, 0.110, 0.075, 16.0, 1.2);
      if (ry < creteM) {
        vec3 c = vec3(0.26, 0.34, 0.46);
        c = mix(c, vec3(0.95, 0.97, 1.00), smoothstep(horizon + 0.116, horizon + 0.124, ry) * 0.9);
        c = mix(c, c * vec3(0.22, 0.28, 0.46), nuit);
        base = mix(base, c, 0.55 * smoothstep(0.2, 1.0, yw));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.16, 0.24, 0.26) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les eclats de l'eau
      vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.86, glintH) * glintTw * depth;
      col += mix(vec3(0.97, 0.98, 1.0), vec3(0.82, 0.90, 1.0), nuit) * sparkle * 0.7;

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.10) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.95, 0.84), f * 0.65);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.86, 0.92, 1.0), f * 0.40);
      }

      vec3 brume = mix(vec3(0.88, 0.94, 0.96), vec3(0.10, 0.16, 0.26), nuit);
      col = mix(col, brume, smoothstep(0.78, 1.0, yw) * 0.50);
      return col;
    }

    // --- devant le bateau : la brume du petit matin -----------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      // un banc de brume qui traine sur l'eau, le matin seulement
      float matin = smoothstep(0.0, 0.06, tt) * (1.0 - smoothstep(0.16, 0.30, tt));
      if (matin > 0.01) {
        float banc = smoothstep(0.48, 0.85, fbm(vec2(u * 2.4 - u_time * 0.05, y * 10.0 + 2.0)));
        col = mix(col, vec3(0.96, 0.97, 0.98), banc * smoothstep(0.58, 0.30, y) * 0.34 * matin);
      }
      return col;
    }
