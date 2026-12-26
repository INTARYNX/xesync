// NOM : Fjord nordique
// =====================================================================
// decors/01-fjord.glsl
//
// Des parois sombres qui tombent dans une eau froide, la neige au-dessus
// de la limite des neiges, des maisons rouges au bord de l'eau, une
// eglise blanche et un phare. La nuit, l'aurore.
//
// La chaine : les sommets se redressent et montent, l'aurore s'allume.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol du rivage : la bande la plus proche, celle qui porte les
    // maisons et les sapins. (x : l'abscisse dans le defilement de la bande.)
    #define SOL(x) (horizon + 0.010 + (peakProfile((x) * 34.0 + 2.0, 0.0) + \
                    noise(vec2((x) * 8.0, 7.0)) * 0.5 - 0.25) * 0.006 * (1.0 + u_chain * 0.4))

    // Une maison rouge : un mur, un toit a deux pentes.
    float maisonFjord(vec2 p) {
      float mur = softEdge(0.36 - abs(p.x), 0.035) * softEdge(0.50 - p.y, 0.035);
      float toitHW = 0.46 * (0.92 - p.y) / 0.42;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.50, 0.035) * softEdge(0.92 - p.y, 0.035);
      return max(mur, toit);
    }

    // L'eglise : une nef blanche et un clocher a fleche.
    float egliseFjord(vec2 p) {
      float nef = softEdge(0.34 - abs(p.x), 0.035) * softEdge(0.40 - p.y, 0.035);
      float toitHW = 0.44 * (0.72 - p.y) / 0.32;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.40, 0.035) * softEdge(0.72 - p.y, 0.035);
      vec2 t = p - vec2(0.30, 0.0);
      float tour = softEdge(0.13 - abs(t.x), 0.035) * softEdge(0.80 - t.y, 0.035);
      float flecheHW = 0.13 * (1.25 - t.y) / 0.45;
      float fleche = softEdge(flecheHW - abs(t.x), 0.035) *
                     softEdge(t.y - 0.80, 0.035) * softEdge(1.25 - t.y, 0.035);
      return max(max(nef, toit), max(tour, fleche));
    }

    // Le phare : un fut blanc, une lanterne, un chapeau.
    float phareFjord(vec2 p) {
      float futHW = mix(0.20, 0.13, clamp(p.y / 1.10, 0.0, 1.0));
      float fut = softEdge(futHW - abs(p.x), 0.035) * softEdge(1.10 - p.y, 0.035);
      float lanterne = softEdge(0.16 - abs(p.x), 0.035) *
                       softEdge(p.y - 1.10, 0.035) * softEdge(1.28 - p.y, 0.035);
      float chapeau = softEdge(0.20 * (1.42 - p.y) / 0.14 - abs(p.x), 0.035) *
                    softEdge(p.y - 1.28, 0.035) * softEdge(1.42 - p.y, 0.035);
      return max(max(fut, lanterne), chapeau);
    }

    #define BATIMENT(p, k) ((k) < 0.62 ? maisonFjord(p) : ((k) < 0.86 ? egliseFjord(p) : phareFjord(p)))

    // Un sapin : etroit, ses cotes se creusent ; parfois un tronc nu.
    #define ARBRE(d, h, k) ((k) < 0.85 \
      ? (h) * pow(max(0.0, 1.0 - (d) / (0.5 * 0.52 * (h))), 1.35) \
      : (h) * 1.25 * pow(max(0.0, 1.0 - (d) / (0.5 * 0.14 * (h))), 2.2))

    // La crete d'une paroi : un profil de pics, un bruit de terrain, et
    // des aretes vives par-dessus. La chaine les redresse et les monte.
    float creteParoi(float sc, float base, float amp, float freq, float phase) {
      return base + (peakProfile(sc * freq + phase, u_sharp) +
             noise(vec2(sc * 8.0, base * 5.0)) * 0.5 - 0.25 +
             (noise(vec2(sc * 31.0, base * 3.0)) - 0.5) * 0.22) * amp * (1.0 + u_chain * 0.6);
    }

    // Une paroi : la crete, la roche, la neige au-dessus de la limite.
    #define PAROI(BASE, AMP, FREQ, PHASE, SPD, TEINTE, NEIGE) \
      { \
        float sc = u - flow * SPD; \
        float crete = horizon + creteParoi(sc, BASE, AMP, FREQ, PHASE); \
        if (y < crete) { \
          float t = clamp((crete - y) / (crete - horizon + 0.001), 0.0, 1.0); \
          vec3 c = mix(TEINTE, TEINTE * 0.70, t); \
          float limite = horizon + NEIGE + (noise(vec2(sc * 24.0, 3.0)) - 0.5) * 0.035; \
          c = mix(c, cNeige, smoothstep(limite - 0.004, limite + 0.004, y) * 0.92); \
          col = mix(c, c * vec3(0.24, 0.30, 0.46), nuit); \
        } \
      }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.42, 0.48, 0.70), vec3(0.26, 0.48, 0.78),
                          vec3(0.26, 0.24, 0.50), vec3(0.02, 0.05, 0.14));
      vec3 milieu = cielMilieu(tt, vec3(0.96, 0.74, 0.70), vec3(0.66, 0.80, 0.92),
                               vec3(0.92, 0.50, 0.44), vec3(0.06, 0.13, 0.24));
      vec3 bas = cielBas(tt, vec3(1.00, 0.86, 0.70), vec3(0.90, 0.95, 0.97),
                         vec3(1.00, 0.74, 0.48), vec3(0.13, 0.26, 0.34));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      // le soleil, pale, et les astres de la nuit
      col = soleil(col, P, horizon, tt, 0.060, vec3(1.0, 0.70, 0.48), vec3(1.0, 0.97, 0.90));
      col = etoiles(col, P, sy, tt, 0.9);
      col = lune(col, P, tt, 0.030);

      // l'aurore, chaque nuit : la chaine l'allume
      float aurore = smoothstep(0.70, 0.78, tt) * (1.0 - smoothstep(0.88, 0.95, tt)) *
                     (0.55 + 0.90 * u_chain);
      if (aurore > 0.01) col += aurora(P.x, y - horizon, tt) * aurore * 0.60;

      // de grands nuages minces
      float n = nuages(u, sy, flow, 2.0, 0.52);
      vec3 cNuage = mix(vec3(0.96, 0.95, 0.96), vec3(0.20, 0.26, 0.38), nuit);
      col = mix(col, cNuage, n * 0.50);

      // la neige prend un peu la couleur du ciel
      vec3 cNeige = mix(vec3(0.94, 0.97, 1.00), bas, 0.22);

      // les parois, de la plus lointaine a la plus proche
      PAROI(0.150, 0.080, 13.0, 0.0, 0.008, vec3(0.56, 0.66, 0.78), 0.105)
      PAROI(0.100, 0.062, 19.0, 1.7, 0.013, vec3(0.32, 0.42, 0.55), 0.135)
      PAROI(0.058, 0.040, 27.0, 3.1, 0.020, vec3(0.16, 0.23, 0.33), 0.170)

      // le rivage : une bande basse, des sapins, des maisons
      float scRive = u - flow * 0.034;
      float creteRive = SOL(scRive);
      if (y < creteRive) {
        vec3 c = mix(vec3(0.16, 0.20, 0.26), vec3(0.11, 0.14, 0.19),
                     clamp((creteRive - y) / 0.03, 0.0, 1.0));
        col = mix(c, c * vec3(0.25, 0.30, 0.45), nuit);
      }
      RANGEE(scRive, 22.0, 0.60, 0.042, aspect, u, y, vec3(0.08, 0.16, 0.15), vec3(0.03, 0.06, 0.09), SOL, ARBRE)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scRive, 6.0, 0.40, 0.030, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.62 ? vec3(0.62, 0.16, 0.13) : vec3(0.92, 0.92, 0.90);
        c = mix(c, c * vec3(0.30, 0.34, 0.48), nuit);
        col = mix(col, c, hCover);
      }

      // la brume du fond de la vallee
      vec3 brume = mix(mix(bas, vec3(0.90, 0.94, 0.96), 0.35), vec3(0.10, 0.18, 0.26), nuit);
      col = mix(col, brume, smoothstep(horizon + 0.05, horizon, y) * 0.42);
      return col;
    }

    // --- l'eau -----------------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // sombre et froide, plus claire vers la rive : le limon du glacier
      vec3 proche = mix(vec3(0.04, 0.14, 0.20), vec3(0.02, 0.05, 0.10), nuit);
      vec3 moyen = mix(vec3(0.09, 0.28, 0.34), vec3(0.04, 0.11, 0.18), nuit);
      vec3 loin = mix(vec3(0.40, 0.60, 0.64), vec3(0.10, 0.20, 0.28), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir de la paroi du milieu, retourne, brouille par les vagues
      float ry = horizon + (horizon - y) * 1.6 + (waves - 0.5) * 0.03;
      float creteM = horizon + creteParoi(u - flow * 0.013, 0.100, 0.062, 19.0, 1.7);
      if (ry < creteM) {
        vec3 c = vec3(0.20, 0.28, 0.38);
        c = mix(c, vec3(0.94, 0.97, 1.00), smoothstep(horizon + 0.132, horizon + 0.138, ry) * 0.9);
        c = mix(c, c * vec3(0.24, 0.30, 0.46), nuit);
        base = mix(base, c, 0.55 * smoothstep(0.2, 1.0, yw));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.16, 0.22, 0.24) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les eclats de l'eau
      vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.88, glintH) * glintTw * depth;
      col += mix(vec3(0.95, 0.97, 1.0), vec3(0.80, 0.88, 1.0), nuit) * sparkle * 0.6;

      // le reflet du soleil, puis celui de la lune
      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.10) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.94, 0.82), f * 0.6);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.85, 0.90, 0.98), f * 0.35);
      }

      // la brume, sur la ligne d'eau
      vec3 brume = mix(vec3(0.86, 0.92, 0.94), vec3(0.10, 0.18, 0.26), nuit);
      col = mix(col, brume, smoothstep(0.75, 1.0, yw) * 0.55);
      return col;
    }

    // --- devant le bateau : la neige qui tombe ---------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      vec2 g = vec2(P.x * 46.0 + sin(P.y * 9.0 + u_time * 0.6) * 0.35, P.y * 46.0 + u_time * 1.4);
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      vec2 pos = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.7;
      float flocon = smoothstep(0.11, 0.0, length(f - pos)) * step(0.80, hash(id));
      return mix(col, vec3(0.96, 0.98, 1.0), flocon * 0.55);
    }
