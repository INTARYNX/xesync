// NOM : Metropole
// =====================================================================
// decors/04-metropole.glsl
//
// Trois rangees d'immeubles, de plus en plus proches, avec leurs
// fenetres qui s'allument au soir. Un ciel de ville, brumeux le jour,
// orange et violet au crepuscule, jamais tout a fait noir la nuit.
//
// La chaine : les fenetres s'allument, les enseignes se multiplient.
// =====================================================================

    // --- la terre : les immeubles ----------------------------------------

    // La hauteur d'un immeuble : la case, sa hauteur, sa largeur.
    float hauteurImmeuble(float slot, float hmin, float hmax) {
      return mix(hmin, hmax, pow(hash(vec2(slot, 13.0)), 1.7));
    }

    // Une rangee d'immeubles. Le pixel est dans l'immeuble si x est dans
    // sa largeur ; les fenetres sont une grille, allumees la nuit.
    // Renvoie la couverture ; la couleur des fenetres passe par les
    // variables locales du decor (voir IMMEUBLES).
    #define IMMEUBLES(FREQ, HMIN, HMAX, SPD, TEINTE, FENETRES, GRAIN) \
      { \
        float sc = u - flow * SPD; \
        float slot = floor(sc * FREQ); \
        float x = fract(sc * FREQ); \
        float h = hauteurImmeuble(slot, HMIN, HMAX) * (1.0 + u_chain * 0.25); \
        float bord = 0.08 + 0.10 * hash(vec2(slot, 14.0)); \
        float mur = softEdge(0.5 - bord - abs(x - 0.5), 0.02) * step(y, horizon + h); \
        if (mur > 0.0) { \
          vec3 c = mix(TEINTE, TEINTE * 0.72, clamp((horizon + h - y) / (h + 0.001), 0.0, 1.0)); \
          vec2 g = vec2((x - bord) / (1.0 - 2.0 * bord) * (4.0 + floor(5.0 * hash(vec2(slot, 15.0)))), \
                        (y - horizon) / h * (5.0 + floor(10.0 * h / HMAX))); \
          vec2 cell = floor(g); \
          vec2 f = fract(g); \
          float allume = step(1.0 - FENETRES, hash(cell + slot * 7.0)); \
          float carreau = softEdge(0.30 - abs(f.x - 0.5), 0.06) * softEdge(0.32 - abs(f.y - 0.5), 0.06); \
          vec3 lumiere = mix(vec3(1.0, 0.82, 0.50), vec3(0.75, 0.90, 1.0), step(0.7, hash(cell + slot * 3.0 + 1.0))); \
          c = mix(c, lumiere, carreau * allume * GRAIN); \
          c = mix(c, vec3(0.16, 0.20, 0.28), carreau * (1.0 - allume) * 0.35 * (1.0 - nuit)); \
          c = mix(c, c * vec3(0.30, 0.30, 0.46), nuit * (1.0 - carreau * allume)); \
          col = mix(col, c, mur); \
        } \
        /* un mat sur les plus grands, et son feu rouge qui clignote */ \
        if (hash(vec2(slot, 16.0)) > 0.62) { \
          float haut = horizon + h + 0.030; \
          float mat = softEdge(0.02 - abs(x - 0.5), 0.012) * step(y, haut) * step(horizon + h, y); \
          col = mix(col, mix(TEINTE * 0.7, vec3(0.20, 0.20, 0.28), nuit), mat); \
          vec2 dp = vec2((x - 0.5) / FREQ * aspect, y - haut); \
          float feu = smoothstep(0.007, 0.0, length(dp)) * (0.5 + 0.5 * sin(u_time / 300.0 * TAU * 90.0 + slot)); \
          col = mix(col, vec3(1.0, 0.25, 0.20), feu * (0.35 + 0.65 * nuit)); \
        } \
      }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.30, 0.36, 0.60), vec3(0.30, 0.48, 0.72),
                          vec3(0.24, 0.18, 0.42), vec3(0.03, 0.03, 0.09));
      vec3 milieu = cielMilieu(tt, vec3(0.92, 0.66, 0.62), vec3(0.68, 0.76, 0.84),
                               vec3(0.88, 0.44, 0.40), vec3(0.11, 0.07, 0.15));
      vec3 bas = cielBas(tt, vec3(1.00, 0.82, 0.62), vec3(0.88, 0.86, 0.82),
                         vec3(1.00, 0.66, 0.40), vec3(0.34, 0.20, 0.15));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      // le soleil, voile ; la nuit, quelques etoiles percent la brume
      col = soleil(col, P, horizon, tt, 0.075, vec3(1.0, 0.60, 0.36), vec3(1.0, 0.96, 0.88));
      col = etoiles(col, P, sy, tt, 0.25);
      col = lune(col, P, tt, 0.030);

      // une brume de ville, et des nuages bas
      float n = nuages(u, sy, flow, 2.2, 0.48);
      vec3 cNuage = mix(vec3(0.94, 0.92, 0.90), vec3(0.24, 0.18, 0.22), nuit);
      col = mix(col, cNuage, n * 0.45);

      // combien de fenetres sont allumees : un peu le jour, beaucoup la nuit,
      // et plus encore quand la chaine monte
      float fenetres = mix(0.06, 0.50, nuit) + 0.22 * u_chain;
      float grain = mix(0.25, 1.0, smoothstep(0.0, 0.5, nuit));

      // les trois rangees, de la plus lointaine a la plus proche
      IMMEUBLES(20.0, 0.050, 0.120, 0.008, vec3(0.62, 0.66, 0.76), fenetres * 0.7, grain * 0.55)
      IMMEUBLES(13.0, 0.075, 0.175, 0.014, vec3(0.40, 0.44, 0.56), fenetres * 0.9, grain * 0.8)
      IMMEUBLES(8.0, 0.100, 0.240, 0.022, vec3(0.22, 0.25, 0.36), fenetres, grain)

      // le halo des lumieres de la ville, au ras des toits
      vec3 halo = mix(vec3(1.0, 0.72, 0.42), vec3(0.90, 0.55, 0.45), 0.3);
      col += halo * smoothstep(horizon + 0.16, horizon, y) * 0.20 * nuit;
      return col;
    }

    // --- l'eau : le canal ------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      vec3 proche = mix(vec3(0.10, 0.16, 0.24), vec3(0.03, 0.04, 0.09), nuit);
      vec3 moyen = mix(vec3(0.20, 0.28, 0.38), vec3(0.07, 0.07, 0.14), nuit);
      vec3 loin = mix(vec3(0.50, 0.54, 0.60), vec3(0.26, 0.16, 0.14), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir de la rangee la plus proche : les immeubles, et leurs
      // fenetres allumees, en colonnes qui tremblent
      float ry = horizon + (horizon - y) * 1.25 + (waves - 0.5) * 0.05;
      float sc = (u - flow * 0.022) + (waves - 0.5) * 0.012;
      float slot = floor(sc * 8.0);
      float x = fract(sc * 8.0);
      float h = hauteurImmeuble(slot, 0.100, 0.240) * (1.0 + u_chain * 0.25);
      float bord = 0.08 + 0.10 * hash(vec2(slot, 14.0));
      if (ry < horizon + h && abs(x - 0.5) < 0.5 - bord) {
        vec3 c = vec3(0.14, 0.16, 0.24);
        vec2 g = vec2((x - bord) / (1.0 - 2.0 * bord) * (4.0 + floor(5.0 * hash(vec2(slot, 15.0)))), \
                      (ry - horizon) / h * (5.0 + floor(10.0 * h / 0.240)));
        vec2 cell = floor(g);
        float allume = step(1.0 - (mix(0.06, 0.50, nuit) + 0.22 * u_chain), hash(cell + slot * 7.0));
        vec3 lumiere = mix(vec3(1.0, 0.82, 0.50), vec3(0.75, 0.90, 1.0), step(0.7, hash(cell + slot * 3.0 + 1.0)));
        c = mix(c, lumiere, allume * smoothstep(0.1, 0.6, nuit));
        base = mix(base, c, 0.70 * smoothstep(0.1, 0.9, yw) * (0.35 + 0.65 * nuit));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.20, 0.20, 0.20) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les eclats de l'eau
      vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.88, glintH) * glintTw * depth;
      col += mix(vec3(0.95, 0.95, 0.95), vec3(1.0, 0.86, 0.60), nuit) * sparkle * 0.5;

      float hS = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(hS, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.11) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.92, 0.78), f * 0.6);
      }

      vec3 brume = mix(vec3(0.80, 0.80, 0.82), vec3(0.24, 0.15, 0.14), nuit);
      col = mix(col, brume, smoothstep(0.80, 1.0, yw) * 0.45);
      return col;
    }

    // --- devant le bateau : rien -----------------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      return col;
    }
