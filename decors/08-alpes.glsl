// NOM : Alpes
// =====================================================================
// decors/08-alpes.glsl
//
// De grands sommets denteles, une cascade, des forets de sapins sur les
// versants, des alpages vert vif, des chalets de bois et une chapelle a
// bulbe. Un lac clair, qui reflete les cimes.
//
// Meteo : la brume du matin, puis des flocons rares et lents, au soleil.
// Nuit  : une pluie d'etoiles filantes, dans un ciel tres pur.
// Chaine : les sommets se redressent et montent, la neige s'embrase.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.011 + (sin((x) * 30.0 + 1.0) + noise1((x) * 8.0, 2.0) * 0.5) * 0.006)

    float chaletAlpes(vec2 p) {
      float mur = softEdge(0.38 - abs(p.x), 0.035) * softEdge(0.42 - p.y, 0.035);
      return max(mur, softEdge(1.55 * (0.76 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.38, 0.035));
    }
    float chapelleAlpes(vec2 p) {
      float nef = softEdge(0.32 - abs(p.x), 0.035) * softEdge(0.42 - p.y, 0.035);
      float toit = softEdge(1.40 * (0.72 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.40, 0.035);
      float x = abs(p.x - 0.30);
      float tour = softEdge(0.12 - x, 0.035) * softEdge(0.92 - p.y, 0.035);
      vec2 b = vec2(x / 0.17, (p.y - 1.02) / 0.16);
      float croix = softEdge(0.02 - x, 0.02) * softEdge(p.y - 1.12, 0.02) * softEdge(1.36 - p.y, 0.02);
      return max(max(nef, toit), max(max(tour, softEdge(1.0 - dot(b, b), 0.08)), croix));
    }
    #define BATIMENT(p, k) ((k) < 0.74 ? chaletAlpes(p) : chapelleAlpes(p))
    #define FORME(p, h, k) sapin((p), (h))

    // La crete d'un sommet : des aiguilles, plus hautes que larges.
    float creteAlpes(float sc, float base, float amp, float freq, float rang) {
      float pic = peakProfile(sc * freq + rang * 1.3, 0.70 + 0.30 * u_sharp);
      return base + (pic + (brise(sc * 17.0, rang) - 0.5) * 1.3 + (brise(sc * 61.0, rang + 4.0) - 0.5) * 0.45) *
             amp * (1.0 + u_chain * 0.5);
    }
    #define CIME(X) (horizon + creteAlpes((X) - flow * 0.007, 0.168, 0.074, 9.0, 1.0))

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas, float cime) {
      // la neige prend la couleur du soir ; la chaine l'embrase
      float feu = soirK(dayPhase()) * (0.45 + 0.45 * u_chain);
      vec3 neigeC = mix(vec3(0.97, 0.98, 1.00), vec3(1.0, 0.70, 0.58), feu);
      vec3 neigeO = mix(vec3(0.62, 0.72, 0.92), vec3(0.78, 0.50, 0.62), feu);

      float s2 = u - flow * 0.021;
      float c2 = horizon + 0.030 + (sin(s2 * 13.0 + 2.6) + noise1(s2 * 7.0, 5.0) - 0.5) * 0.017;
      float s1 = u - flow * 0.013;
      float c1 = horizon + creteAlpes(s1, 0.086, 0.050, 15.0, 3.0);
      // les hauts sommets : du rocher gris, de la neige
      if (y < cime + 0.002 && y > max(c1, c2) - 0.002) {
        float s0 = u - flow * 0.007, prof = cime - y;
        float jour = versants(s0, prof, 36.0);
        vec3 c = mix(vec3(0.42, 0.48, 0.62), vec3(0.62, 0.66, 0.76), jour);
        float limite = horizon + 0.100 + (brise(s0 * 105.0, 3.0) - 0.5) * 0.070;
        c = mix(c, mix(neigeO, neigeC, jour), smoothstep(limite - 0.003, limite + 0.003, y));
        col = mix(col, mix(c * lum, bas, 0.16 + 0.30 * smoothstep(0.11, 0.02, y - horizon)), bord(prof));
      }
      // les parois du milieu : rocher en haut, foret en bas
      if (y < c1 + 0.002 && y > c2 - 0.002) {
        float prof = c1 - y;
        float jour = versants(s1, prof, 48.0);
        vec3 c = mix(vec3(0.32, 0.38, 0.46), vec3(0.52, 0.56, 0.60), jour);
        float limN = horizon + 0.128 + (brise(s1 * 90.0, 6.0) - 0.5) * 0.040;
        c = mix(c, mix(neigeO, neigeC, jour), smoothstep(limN - 0.003, limN + 0.003, y));
        // la lisiere : des pointes de sapins
        float limF = horizon + 0.052 + noise1(s1 * 16.0, 4.0) * 0.028 + abs(fract(s1 * 170.0) - 0.5) * 0.012;
        c = mix(c, mix(vec3(0.13, 0.29, 0.25), vec3(0.23, 0.42, 0.30), jour), smoothstep(limF + 0.002, limF - 0.002, y));
        // la cascade : un filet blanc, dans la foret
        float x = (fract((s1 - 0.22) * 0.9 + 0.5) - 0.5) / 0.9 + 0.0004 * sin(y * 90.0);
        if (abs(x) < 0.006) {
          float filet = smoothstep(0.0036, 0.0010, abs(x)) * smoothstep(0.012, 0.022, prof);
          c = mix(c, vec3(0.95, 0.98, 1.00), filet * (0.65 + 0.35 * noise1(y * 160.0 + horloge() * 3.0, 3.0)));
        }
        col = mix(col, mix(c * lum, bas, 0.06 + 0.24 * smoothstep(0.05, 0.0, y - horizon)), bord(prof));
      }
      // les alpages : une colline ronde, des prairies et des bosquets
      if (y < c2 + 0.002) {
        float bois = smoothstep(0.54, 0.60, noise(vec2(s2 * 34.0, (y - horizon) * 60.0)));
        vec3 c = mix(vec3(0.34, 0.56, 0.24), vec3(0.54, 0.74, 0.32), smoothstep(0.045, 0.0, c2 - y));
        c = mix(c, vec3(0.13, 0.31, 0.20), bois * 0.9);
        col = mix(col, c * lum, bord(c2 - y));
      }
      return col;
    }

    vec3 basAlpes(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.86, 0.76), vec3(0.80, 0.91, 0.98), vec3(1.00, 0.70, 0.52), vec3(0.13, 0.19, 0.36));
    }
    const vec3 NUIT = vec3(0.24, 0.30, 0.48);

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basAlpes(tt);
      float cime = CIME(u);
      gCouvert = meteo(tt, 0.20, 0.46, 0.75) * 0.45;
      vec3 col = bas;

      if (y > cime - 0.002) {
        vec3 haut = couleurHeure(tt, vec3(0.40, 0.46, 0.76), vec3(0.12, 0.42, 0.82), vec3(0.28, 0.23, 0.54), vec3(0.01, 0.03, 0.12));
        vec3 milieu = couleurHeure(tt, vec3(0.97, 0.75, 0.75), vec3(0.42, 0.70, 0.94), vec3(0.96, 0.50, 0.48), vec3(0.05, 0.09, 0.23));
        col = cielDegrade(haut, milieu, bas, sy);
        col = voieLactee(col, P, sy, tt, vec3(0.58, 0.70, 1.00), 0.55);
        col = etoiles(col, P, sy, tt, 1.15);
        col = filantes(col, P, horizon, tt, 0.85);
        col = soleil(col, P, horizon, tt, 0.052, vec3(1.0, 0.62, 0.40), vec3(1.0, 0.97, 0.86));
        col = lune(col, P, tt, 0.030, 0.14);
        float n = nuages(u, sy, flow, 2.4, 0.55);
        col = mix(col, teinteNuage(tt, vec3(1.0), bas, vec3(0.14, 0.18, 0.32)), n * 0.75);
        col = couvrir(col, sy, vec3(0.76, 0.83, 0.90) * lum);
      }
      col = relief(col, u, y, horizon, flow, lum, bas, cime);

      // le pre au bord du lac : de l'herbe, des sapins, des chalets
      float sc = u - flow * 0.034;
      float pre = SOL(sc);
      if (y < pre + 0.002) {
        col = mix(col, mix(vec3(0.46, 0.68, 0.28), vec3(0.20, 0.38, 0.20), clamp((pre - y) / 0.014, 0.0, 1.0)) * lum, bord(pre - y));
      }
      vec3 part;
      ARBRES(sc, 26.0, 0.85, 0.048, 0.26, aspect, y, SOL, FORME)
      col = mix(col, mix(vec3(0.05, 0.18, 0.13), vec3(0.14, 0.33, 0.20), part.z) * lum, part.y);
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.42, 0.032, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        if (hKind < 0.74) {
          vec3 mur = mix(vec3(0.93, 0.90, 0.83), vec3(0.56, 0.34, 0.19), step(0.16, hP.y));
          c = facade(hP, mur, vec3(0.34, 0.21, 0.15), hP.y > 1.0 ? 0.0 : 0.44 + max(0.0, 0.30 - abs(hP.x) * 0.72) * 0.7, lum, lampesK(tt));
        } else c = facade(hP, vec3(0.96, 0.95, 0.91), vec3(0.48, 0.22, 0.17), hP.x > 0.17 ? 0.90 : 0.42, lum, lampesK(tt));
        col = mix(col, c, hCover);
      }
      col = mix(col, bas, smoothstep(horizon + 0.03, horizon, y) * 0.12);
      return col + balayage(u);
    }

    // --- l'eau : le lac --------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.20, 0.46, 0.75) * 0.45;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basAlpes(tt);

      vec3 col = fondEau(vec3(0.03, 0.24, 0.31), vec3(0.09, 0.46, 0.52), vec3(0.34, 0.68, 0.68), lum, bas, yw, 0.34);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.5);
      if (m.y < horizon + 0.34) {
        col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas, CIME(m.x)), 0.62 * smoothstep(0.38, 0.95, yw));
      }
      return eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.16, 0.23, 0.24), vec3(1.0, 0.94, 0.80), 0.14);
    }

    // --- devant le bateau : la brume du matin, les flocons ------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      vec3 lum = eclairage(tt, NUIT);
      float matin = max(1.0 - smoothstep(0.12, 0.24, tt), smoothstep(0.96, 1.0, tt));
      if (matin > 0.01 && y < horizon + 0.10) {
        float banc = smoothstep(0.36, 0.80, fbm3(vec2((u - flow * 0.05) * 2.4 + horloge() * 0.02, y * 10.0 + 2.0)));
        float ras = smoothstep(horizon + 0.10, horizon - 0.02, y) * smoothstep(0.25, 0.55, y);
        col = mix(col, vec3(0.97, 0.98, 0.99) * lum, banc * ras * 0.58 * matin);
      }
      return neige(col, P, meteo(tt, 0.20, 0.46, 0.75) * 0.55, vec2(0.018, -0.030), 1.45, vec3(0.99, 0.99, 1.0) * lum);
    }
