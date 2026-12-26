// NOM : Fjord nordique
// =====================================================================
// decors/01-fjord.glsl
//
// Des parois de roche sombre qui tombent dans une eau froide, la neige
// sur les cimes, des maisons rouges au bord de l'eau, une eglise blanche
// et un phare qui tourne la nuit.
//
// Meteo : la neige, calme, a gros flocons.
// Nuit  : l'aurore verte, et son reflet dans l'eau.
// Chaine : les sommets se redressent et montent, l'aurore s'allume.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.010 + (sin((x) * 34.0 + 2.0) + noise1((x) * 8.0, 7.0) * 0.5) * 0.004)

    // Une maison, une eglise a fleche, un phare.
    float maisonFjord(vec2 p) {
      float mur = softEdge(0.36 - abs(p.x), 0.035) * softEdge(0.50 - p.y, 0.035);
      return max(mur, softEdge(1.10 * (0.92 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.50, 0.035));
    }
    float egliseFjord(vec2 p) {
      float nef = softEdge(0.34 - abs(p.x), 0.035) * softEdge(0.40 - p.y, 0.035);
      float toit = softEdge(1.375 * (0.72 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.40, 0.035);
      float x = abs(p.x - 0.30);
      float tour = softEdge(0.13 - x, 0.035) * softEdge(0.80 - p.y, 0.035);
      float fleche = softEdge(0.29 * (1.25 - p.y) - x, 0.035) * softEdge(p.y - 0.80, 0.035);
      return max(max(nef, toit), max(tour, fleche));
    }
    float phareFjord(vec2 p) {
      float x = abs(p.x);
      float fut = softEdge(mix(0.20, 0.13, clamp(p.y / 1.10, 0.0, 1.0)) - x, 0.035) * softEdge(1.28 - p.y, 0.035);
      return max(fut, softEdge(1.43 * (1.42 - p.y) - x, 0.035) * softEdge(p.y - 1.26, 0.035));
    }
    #define BATIMENT(p, k) ((k) < 0.62 ? maisonFjord(p) : ((k) < 0.86 ? egliseFjord(p) : phareFjord(p)))
    #define FORME(p, h, k) sapin((p), (h))

    // La crete d'une paroi : des pics, un bruit de terrain, des aretes.
    float creteParoi(float sc, float base, float amp, float freq, float rang) {
      return base + (peakProfile(sc * freq + rang * 1.7, 0.45 + 0.55 * u_sharp) +
             brise(sc * 13.0, rang) - 0.5 + (brise(sc * 47.0, rang + 4.0) - 0.5) * 0.42) *
             amp * (1.0 + u_chain * 0.6);
    }

    // CACHE : la crete de ce qui passe devant. En dessous, on ne peint pas.
    #define PAROI(CRETE, CACHE, SC, ROCHE, NEIGE, FIN) \
      if (y < (CRETE) + 0.002 && y > (CACHE) - 0.002) { \
        float prof = (CRETE) - y; \
        float jour = versants(SC, prof, FIN); \
        vec3 c = (ROCHE) * mix(0.72, 1.06, jour); \
        float limite = horizon + NEIGE + (brise((SC) * 95.0, 3.0) - 0.5) * 0.060 + jour * 0.012; \
        vec3 n = mix(vec3(0.66, 0.76, 0.92), vec3(0.96, 0.98, 1.00), jour); \
        c = mix(c, n, smoothstep(limite - 0.003, limite + 0.003, y)) * lum; \
        c = mix(c, bas, smoothstep(0.07, 0.0, y - horizon) * 0.38); \
        col = mix(col, c, bord(prof)); \
      }

    // Les trois parois. Le ciel les peint, l'eau les reflete.
    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas, float cime) {
      float s0 = u - flow * 0.008, s1 = u - flow * 0.013, s2 = u - flow * 0.020;
      float c1 = horizon + creteParoi(s1, 0.108, 0.060, 17.0, 2.0);
      float c2 = horizon + creteParoi(s2, 0.052, 0.040, 25.0, 6.0);
      PAROI(cime, max(c1, c2), s0, mix(vec3(0.52, 0.62, 0.74), bas, 0.25), 0.120, 34.0)
      PAROI(c1, c2, s1, vec3(0.30, 0.38, 0.49), 0.138, 42.0)
      PAROI(c2, horizon, s2, vec3(0.15, 0.21, 0.29), 0.170, 52.0)
      return col;
    }
    #define CIME(X) (horizon + creteParoi((X) - flow * 0.008, 0.160, 0.074, 11.0, 1.0))

    vec3 basFjord(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.84, 0.74), vec3(0.84, 0.92, 0.96), vec3(1.00, 0.68, 0.48), vec3(0.11, 0.23, 0.32));
    }
    const vec3 NUIT = vec3(0.24, 0.31, 0.48);

    float auroreFjord(float tt) {
      return smoothstep(0.68, 0.76, tt) * (1.0 - smoothstep(0.89, 0.95, tt)) * (0.60 + 0.90 * u_chain);
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      float lampes = lampesK(tt);
      vec3 bas = basFjord(tt);
      gCouvert = meteo(tt, 0.14, 0.46, 0.75);
      float cime = CIME(u);
      vec3 col = bas;

      if (y > cime - 0.002) {
        vec3 haut = couleurHeure(tt, vec3(0.42, 0.48, 0.70), vec3(0.30, 0.50, 0.72), vec3(0.26, 0.24, 0.50), vec3(0.02, 0.05, 0.14));
        vec3 milieu = couleurHeure(tt, vec3(0.92, 0.72, 0.74), vec3(0.62, 0.76, 0.87), vec3(0.92, 0.50, 0.46), vec3(0.05, 0.12, 0.23));
        col = cielDegrade(haut, milieu, bas, sy);
        col = etoiles(col, P, sy, tt, 0.9);
        col = soleil(col, P, horizon, tt, 0.052, vec3(1.0, 0.66, 0.44), vec3(1.0, 0.95, 0.84));
        col = lune(col, P, tt, 0.030, 0.16);
        float a = auroreFjord(tt);
        if (a > 0.01) col += aurora(P.x, y - horizon, tt) * a * 0.75;
        float n = nuages(u, sy, flow, 2.0, 0.50);
        col = mix(col, teinteNuage(tt, vec3(0.95, 0.96, 0.97), bas, vec3(0.13, 0.19, 0.30)), n * 0.60);
        col = couvrir(col, sy, vec3(0.70, 0.77, 0.84) * lum);
      }
      col = relief(col, u, y, horizon, flow, lum, bas, cime);

      // le rivage : des rochers, des sapins, des maisons
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        vec3 c = mix(vec3(0.24, 0.29, 0.27), vec3(0.12, 0.14, 0.17), clamp((rive - y) / 0.014, 0.0, 1.0));
        col = mix(col, c * lum, bord(rive - y));
      }
      vec3 part;
      ARBRES(sc, 26.0, 0.80, 0.046, 0.26, aspect, y, SOL, FORME)
      col = mix(col, mix(vec3(0.07, 0.15, 0.14), vec3(0.13, 0.25, 0.20), part.z) * lum, part.y);
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 6.0, 0.42, 0.030, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        if (hKind < 0.62) c = facade(hP, hKind < 0.40 ? vec3(0.70, 0.17, 0.13) : vec3(0.86, 0.64, 0.24), vec3(0.24, 0.24, 0.28), 0.50, lum, lampes);
        else if (hKind < 0.86) c = facade(hP, vec3(0.94, 0.94, 0.92), vec3(0.30, 0.34, 0.40), hP.x > 0.17 ? 0.80 : 0.40, lum, lampes);
        else {
          c = mix(vec3(0.94, 0.94, 0.92), vec3(0.76, 0.18, 0.14), step(0.5, fract(hP.y * 2.4)) * step(hP.y, 1.10)) * lum;
          float eclat = pow(0.5 + 0.5 * sin(u_time / 300.0 * TAU * 60.0), 6.0);
          c = mix(c, vec3(1.0, 0.92, 0.66), softEdge(0.08 - abs(hP.y - 1.17), 0.02) * lampes * (0.35 + 0.65 * eclat));
        }
        col = mix(col, c, hCover);
      }
      col = mix(col, bas, smoothstep(horizon + 0.030, horizon, y) * 0.22);
      return col + balayage(u);
    }

    // --- l'eau -----------------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.14, 0.46, 0.75);
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basFjord(tt);

      // sombre et froide, le limon du glacier vers la rive
      vec3 col = fondEau(vec3(0.03, 0.13, 0.19), vec3(0.08, 0.27, 0.33), vec3(0.26, 0.48, 0.53), lum, bas, yw, 0.42);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.5);
      if (m.y < horizon + 0.32) {
        col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas, CIME(m.x)), 0.62 * smoothstep(0.42, 0.95, yw));
      }
      float a = auroreFjord(tt);
      if (a > 0.01) col += aurora(P.x + (waves - 0.5) * 0.12, (horizon - y) * 1.15, tt) * a * 0.24 * (0.4 + waves);
      return eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.15, 0.21, 0.23), vec3(1.0, 0.92, 0.78), 0.12);
    }

    // --- devant le bateau : la neige --------------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float force = meteo(tt, 0.14, 0.46, 0.75);
      if (force <= 0.01) return col;
      vec3 teinte = vec3(0.96, 0.98, 1.0) * eclairage(tt, NUIT);
      col = mix(col, vec3(0.74, 0.81, 0.87) * eclairage(tt, NUIT), force * 0.26 * smoothstep(0.10, 0.70, y));
      return neige(col, P, force, vec2(0.012, -0.055), 1.25, teinte);
    }
