// NOM : Canyon desertique
// =====================================================================
// decors/02-canyon.glsl
//
// Des mesas rouges a sommet plat, des buttes isolees, des strates dans
// la roche, des cactus. Une riviere verte et limoneuse au fond du
// canyon. La nuit, un ciel immense et beaucoup d'etoiles.
//
// La chaine : les mesas montent, la poussiere s'leve.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Un plateau : des flancs raides, un sommet plat, un vide entre deux.
    float plateau(float x) {
      float tri = abs(fract(x) - 0.5) * 4.0 - 1.0;
      return clamp(tri * 4.0, -1.0, 1.0);
    }

    // Le sol de la rive : la bande la plus proche, basse, presque plate.
    #define SOL(x) (horizon + 0.008 + (noise(vec2((x) * 9.0, 4.0)) - 0.5) * 0.006)

    // La hauteur d'une mesa a l'abscisse x de son defilement.
    float creteMesa(float sc, float freq, float phase) {
      float m = max(0.0, plateau(sc * freq + phase) * 0.80 + plateau(sc * freq * 2.3 + phase * 1.7) * 0.20);
      // chaque mesa a sa hauteur : les plus hautes sont les plus rares
      float id = floor(sc * freq + phase + 0.5);
      m *= 0.50 + 0.50 * hash(vec2(id, phase + 3.0));
      return m + (noise(vec2(sc * 40.0, phase)) - 0.5) * 0.08 * m;
    }

    // Une maison d'adobe : deux blocs, un toit plat.
    float adobeCanyon(vec2 p) {
      float bas = softEdge(0.42 - abs(p.x), 0.035) * softEdge(0.46 - p.y, 0.035);
      vec2 q = p - vec2(-0.12, 0.0);
      float haut = softEdge(0.24 - abs(q.x), 0.035) * softEdge(0.80 - p.y, 0.035);
      return max(bas, haut);
    }

    // Une eolienne : un pylone et quatre pales qui tournent.
    float eolienneCanyon(vec2 p, float ang) {
      float pylone = softEdge(0.10 * (1.0 - p.y / 1.2) + 0.02 - abs(p.x), 0.035) *
                     softEdge(1.15 - p.y, 0.035);
      vec2 q = p - vec2(0.0, 1.12);
      float c = cos(ang), s = sin(ang);
      vec2 r = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
      float pale = max(softEdge(0.07 - abs(r.y), 0.02) * softEdge(0.50 - abs(r.x), 0.02),
                       softEdge(0.07 - abs(r.x), 0.02) * softEdge(0.50 - abs(r.y), 0.02));
      return max(pylone, pale);
    }

    #define BATIMENT(p, k) ((k) < 0.65 ? adobeCanyon(p) : eolienneCanyon(p, (u_time / 300.0) * TAU * 45.0))

    // Un cactus : une colonne, deux bras a des hauteurs differentes.
    float cactusCanyon(vec2 p, float h) {
      float w = 0.075 * h;
      float fut = softEdge(w - abs(p.x), 0.006) * softEdge(h - p.y, 0.006) * step(0.0, p.y);
      float b1 = softEdge(w * 0.8 - abs(p.y - 0.40 * h), 0.006) * softEdge(w * 2.4 - abs(p.x + w * 1.7), 0.006);
      float b1h = softEdge(w * 0.8 - abs(p.x + w * 2.4), 0.006) *
                  softEdge(p.y - 0.38 * h, 0.006) * softEdge(0.70 * h - p.y, 0.006);
      float b2 = softEdge(w * 0.8 - abs(p.y - 0.54 * h), 0.006) * softEdge(w * 2.2 - abs(p.x - w * 1.6), 0.006);
      float b2h = softEdge(w * 0.8 - abs(p.x - w * 2.2), 0.006) *
                  softEdge(p.y - 0.52 * h, 0.006) * softEdge(0.84 * h - p.y, 0.006);
      return max(max(fut, max(b1, b1h)), max(b2, b2h));
    }

    // Un buisson : une boule basse.
    float buissonCanyon(vec2 p, float h) {
      vec2 q = vec2(p.x / (0.34 * h), (p.y - 0.16 * h) / (0.20 * h));
      return softEdge(1.0 - dot(q, q), 0.12) * step(0.0, p.y);
    }

    #define FORME(p, h, k) ((k) < 0.75 ? cactusCanyon((p), (h)) : buissonCanyon((p), (h)))

    // Une mesa : la crete, les strates, la roche plus claire au sommet.
    #define MESA(BASE, AMP, FREQ, PHASE, SPD, TEINTE, CAP) \
      { \
        float sc = u - flow * SPD; \
        float crete = horizon + BASE + creteMesa(sc, FREQ, PHASE) * AMP * (1.0 + u_chain * 0.5); \
        if (y < crete) { \
          float t = clamp((crete - y) / (crete - horizon + 0.001), 0.0, 1.0); \
          vec3 c = mix(TEINTE, TEINTE * 0.62, t); \
          float strates = sin(y * 520.0 + noise(vec2(sc * 30.0, y * 60.0)) * 5.0); \
          c *= 0.93 + 0.07 * strates; \
          c = mix(c, CAP, smoothstep(0.010, 0.0, crete - y) * 0.75); \
          col = mix(c, c * vec3(0.22, 0.22, 0.42), nuit); \
        } \
      }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.30, 0.36, 0.66), vec3(0.16, 0.42, 0.82),
                          vec3(0.28, 0.16, 0.44), vec3(0.02, 0.03, 0.12));
      vec3 milieu = cielMilieu(tt, vec3(1.00, 0.66, 0.50), vec3(0.60, 0.76, 0.92),
                               vec3(0.98, 0.42, 0.30), vec3(0.10, 0.08, 0.24));
      vec3 bas = cielBas(tt, vec3(1.00, 0.84, 0.56), vec3(0.96, 0.88, 0.74),
                         vec3(1.00, 0.66, 0.34), vec3(0.24, 0.16, 0.30));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      // un soleil large, et beaucoup d'etoiles
      col = soleil(col, P, horizon, tt, 0.085, vec3(1.0, 0.62, 0.32), vec3(1.0, 0.97, 0.88));
      col = etoiles(col, P, sy, tt, 1.0);
      col = lune(col, P, tt, 0.028);

      // de rares nuages, hauts et fins
      float n = nuages(u, sy, flow, 1.6, 0.60);
      vec3 cNuage = mix(vec3(1.0, 0.94, 0.88), vec3(0.22, 0.20, 0.34), nuit);
      col = mix(col, cNuage, n * 0.35);

      // les mesas, de la plus lointaine a la plus proche
      MESA(0.012, 0.170, 2.4, 0.0, 0.008, vec3(0.84, 0.56, 0.48), vec3(0.95, 0.74, 0.62))
      MESA(0.010, 0.125, 3.4, 1.4, 0.014, vec3(0.74, 0.40, 0.30), vec3(0.90, 0.60, 0.44))
      MESA(0.008, 0.080, 4.8, 2.9, 0.022, vec3(0.58, 0.27, 0.20), vec3(0.80, 0.46, 0.32))

      // la rive : du sable, des cactus, quelques maisons
      float scRive = u - flow * 0.034;
      float creteRive = SOL(scRive);
      if (y < creteRive) {
        vec3 c = mix(vec3(0.66, 0.42, 0.28), vec3(0.48, 0.28, 0.20),
                     clamp((creteRive - y) / 0.02, 0.0, 1.0));
        col = mix(c, c * vec3(0.24, 0.22, 0.40), nuit);
      }
      RANGEE_MASQUE(scRive, 20.0, 0.45, 0.070, aspect, u, y, vec3(0.20, 0.34, 0.22), vec3(0.06, 0.10, 0.10), SOL, FORME)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scRive, 5.0, 0.30, 0.034, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.65 ? vec3(0.86, 0.66, 0.48) : vec3(0.36, 0.28, 0.24);
        c = mix(c, c * vec3(0.26, 0.24, 0.42), nuit);
        col = mix(col, c, hCover);
      }

      // la chaleur au ras de l'horizon
      vec3 chaud = mix(bas, vec3(1.0, 0.86, 0.66), 0.3);
      col = mix(col, chaud, smoothstep(horizon + 0.06, horizon, y) * 0.30 * (1.0 - nuit));
      return col;
    }

    // --- l'eau : la riviere du canyon ------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // verte et limoneuse, rouge vers la rive : elle prend la couleur des mesas
      vec3 proche = mix(vec3(0.14, 0.24, 0.18), vec3(0.04, 0.07, 0.09), nuit);
      vec3 moyen = mix(vec3(0.30, 0.36, 0.24), vec3(0.08, 0.10, 0.14), nuit);
      vec3 loin = mix(vec3(0.70, 0.48, 0.34), vec3(0.18, 0.12, 0.18), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir de la mesa la plus proche
      float ry = horizon + (horizon - y) * 1.5 + (waves - 0.5) * 0.03;
      float creteM = horizon + 0.008 + creteMesa(u - flow * 0.022, 4.8, 2.9) * 0.080 * (1.0 + u_chain * 0.5);
      if (ry < creteM) {
        vec3 c = mix(vec3(0.58, 0.27, 0.20), vec3(0.80, 0.46, 0.32), smoothstep(0.012, 0.0, creteM - ry));
        c = mix(c, c * vec3(0.22, 0.22, 0.42), nuit);
        base = mix(base, c, 0.60 * smoothstep(0.2, 1.0, yw));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.26, 0.22, 0.14) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // le soleil fait briller l'eau
      vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.84, glintH) * glintTw * depth;
      col += mix(vec3(1.0, 0.95, 0.80), vec3(0.85, 0.88, 1.0), nuit) * sparkle * 0.8;

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.14) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.92, 0.74), f * 0.7);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.85, 0.90, 0.98), f * 0.35);
      }

      vec3 brume = mix(vec3(0.94, 0.78, 0.60), vec3(0.16, 0.12, 0.20), nuit);
      col = mix(col, brume, smoothstep(0.78, 1.0, yw) * 0.50);
      return col;
    }

    // --- devant le bateau : la poussiere ----------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      // des volutes de poussiere, basses, qui filent au vent
      float v = fbm(vec2(P.x * 3.0 - u_time * 0.5, P.y * 16.0 + 2.0));
      float voile = smoothstep(0.52, 0.85, v) * smoothstep(horizon + 0.12, horizon - 0.02, y);
      col = mix(col, vec3(0.90, 0.68, 0.46), voile * (0.22 + 0.25 * u_chain) * (1.0 - nuit * 0.7));
      // des grains de sable, tres fins
      vec2 g = vec2(P.x * 60.0 - u_time * 3.0, P.y * 60.0);
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      vec2 pos = (vec2(hash(id + 1.7), hash(id + 9.2)) - 0.5) * 0.7;
      float grain = smoothstep(0.10, 0.0, length(f - pos)) * step(0.86, hash(id + 4.4));
      return mix(col, vec3(1.0, 0.88, 0.66), grain * 0.35 * (1.0 - nuit * 0.8));
    }
