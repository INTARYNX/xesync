// NOM : Canyon desertique
// =====================================================================
// decors/02-canyon.glsl
//
// Des mesas rouges a sommet plat, leurs strates, des eboulis a leur
// pied, des cactus, des maisons d'adobe et une eolienne. Une riviere
// verte et limoneuse, rougie par la roche.
//
// Meteo : le vent de sable.
// Nuit  : la Voie lactee, immense, et des etoiles filantes.
// Chaine : les mesas montent, le sable s'leve.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.006 + noise1((x) * 9.0, 4.0) * 0.006)

    // La hauteur d'une mesa : un sommet plat, une falaise, un eboulis en
    // pente douce a son pied.
    float creteMesa(float sc, float freq, float rang) {
      float x = sc * freq + rang * 1.3;
      float id = floor(x);
      float d = abs(fract(x) - 0.5) * 2.0;
      float large = 0.34 + 0.36 * hash(vec2(id, rang + 1.0));
      float haut = 0.42 + 0.58 * hash(vec2(id, rang + 2.0));
      d += (noise1(sc * 52.0, rang) - 0.5) * 0.09;
      float falaise = smoothstep(large, large - 0.07, d);
      float gradin = smoothstep(large + 0.10, large + 0.03, d);
      float eboulis = clamp((1.0 - d) / (1.0 - large), 0.0, 1.0);
      return max(falaise * haut, max(gradin * haut * 0.62, eboulis * eboulis * haut * 0.42));
    }

    float adobeCanyon(vec2 p) {
      float bas = softEdge(0.42 - abs(p.x), 0.035) * softEdge(0.46 - p.y, 0.035);
      return max(bas, softEdge(0.24 - abs(p.x + 0.12), 0.035) * softEdge(0.80 - p.y, 0.035));
    }
    float eolienneCanyon(vec2 p, float ang) {
      float pylone = softEdge(0.10 * (1.0 - p.y / 1.2) + 0.02 - abs(p.x), 0.03) * softEdge(1.15 - p.y, 0.035);
      vec2 q = p - vec2(0.0, 1.15);
      float r = length(q);
      if (r > 0.42) return pylone;
      float pales = smoothstep(-0.25, 0.35, cos(atan(q.y, q.x) * 8.0 + ang));
      return max(pylone, softEdge(0.36 - r, 0.03) * max(pales, softEdge(0.07 - r, 0.02)));
    }
    #define BATIMENT(p, k) ((k) < 0.68 ? adobeCanyon(p) : eolienneCanyon(p, u_time / 300.0 * TAU * 160.0))

    // Un cactus : une colonne, deux bras ; ou un buisson.
    vec3 planteCanyon(vec2 p, float h, float k) {
      if (k > 0.70) {
        vec2 q = vec2(p.x / (0.34 * h), (p.y - 0.12 * h) / (0.18 * h));
        float b = softEdge(1.0 - dot(q, q), 0.14);
        return vec3(0.0, b, b * smoothstep(0.1, 0.9, q.y - q.x * 0.6));
      }
      float w = 0.062 * h, s = 0.0016;
      float cote = k < 0.35 ? 1.0 : -1.0;
      vec2 q = vec2(p.x * cote, p.y);
      float c = softEdge(w - sdSegment(q, vec2(0.0), vec2(0.0, h * 0.94)), s);
      c = max(c, softEdge(w * 0.72 - min(sdSegment(q, vec2(0.0, 0.40 * h), vec2(-0.20 * h, 0.44 * h)),
                                         sdSegment(q, vec2(-0.20 * h, 0.44 * h), vec2(-0.20 * h, 0.72 * h))), s));
      c = max(c, softEdge(w * 0.72 - min(sdSegment(q, vec2(0.0, 0.54 * h), vec2(0.18 * h, 0.57 * h)),
                                         sdSegment(q, vec2(0.18 * h, 0.57 * h), vec2(0.18 * h, 0.82 * h))), s));
      return vec3(0.0, c, c * smoothstep(0.35, 0.65, fract(p.x / w * 0.9 + 0.3)));
    }
    #define FORME(p, h, k) planteCanyon((p), (h), (k))

    // CACHE : la crete de ce qui passe devant. En dessous, on ne peint pas.
    #define MESA(CRETE, CACHE, SC, TEINTE, CHAPEAU, VOILE) \
      if (y < (CRETE) + 0.002 && y > (CACHE) - 0.002) { \
        float prof = (CRETE) - y; \
        float hy = y - horizon; \
        float couche = noise1(hy * 150.0 + noise1((SC) * 9.0, 2.0) * 1.5, 8.0); \
        vec3 c = mix(TEINTE, CHAPEAU, smoothstep(0.35, 0.75, couche) * 0.55); \
        c *= 0.86 + 0.20 * smoothstep(0.30, 0.62, brise((SC) * 85.0, 6.0)); \
        c = mix(c, CHAPEAU * 1.08, smoothstep(0.009, 0.002, prof) * 0.7); \
        c *= mix(0.86, 1.0, smoothstep(0.0, 0.06, hy)); \
        col = mix(col, mix(c * lum, bas, VOILE), bord(prof)); \
      }

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas) {
      if (y > horizon + 0.27) return col;
      float monte = 1.0 + u_chain * 0.35;
      float s0 = u - flow * 0.008, s1 = u - flow * 0.014, s2 = u - flow * 0.022;
      float c0 = horizon + 0.020 + creteMesa(s0, 2.7, 1.0) * 0.165 * monte;
      float c1 = horizon + 0.014 + creteMesa(s1, 3.3, 4.0) * 0.128 * monte;
      float c2 = horizon + 0.008 + creteMesa(s2, 4.1, 7.0) * 0.074 * monte;
      MESA(c0, max(c1, c2), s0, vec3(0.78, 0.50, 0.44), vec3(0.92, 0.68, 0.56), 0.34)
      MESA(c1, c2, s1, vec3(0.72, 0.36, 0.25), vec3(0.90, 0.56, 0.38), 0.12)
      MESA(c2, horizon, s2, vec3(0.55, 0.24, 0.17), vec3(0.78, 0.42, 0.28), 0.0)
      return col;
    }

    vec3 basCanyon(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.82, 0.60), vec3(0.95, 0.89, 0.78), vec3(1.00, 0.64, 0.32), vec3(0.22, 0.16, 0.32));
    }
    const vec3 NUIT = vec3(0.26, 0.25, 0.46);

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basCanyon(tt);
      gCouvert = meteo(tt, 0.18, 0.48, 0.75) * 0.75;
      vec3 col = bas;

      if (sy > 0.03) {
        vec3 haut = couleurHeure(tt, vec3(0.34, 0.40, 0.68), vec3(0.16, 0.44, 0.80), vec3(0.30, 0.17, 0.44), vec3(0.02, 0.03, 0.12));
        vec3 milieu = couleurHeure(tt, vec3(0.98, 0.68, 0.56), vec3(0.54, 0.74, 0.90), vec3(0.98, 0.42, 0.28), vec3(0.09, 0.08, 0.23));
        col = cielDegrade(haut, milieu, bas, sy);
        col = voieLactee(col, P, sy, tt, vec3(0.62, 0.66, 1.00), 1.0);
        col = etoiles(col, P, sy, tt, 1.0);
        col = filantes(col, P, horizon, tt, 0.30);
        col = soleil(col, P, horizon, tt, 0.066, vec3(1.0, 0.58, 0.28), vec3(1.0, 0.95, 0.80));
        col = lune(col, P, tt, 0.028, 0.12);
        float n = nuages(u, sy, flow, 1.6, 0.60);
        col = mix(col, teinteNuage(tt, vec3(1.0, 0.97, 0.93), bas, vec3(0.17, 0.15, 0.30)), n * 0.45);
        col = couvrir(col, sy, vec3(0.88, 0.70, 0.52) * lum);
      }
      col = relief(col, u, y, horizon, flow, lum, bas);

      // la rive : du sable, des cactus, quelques maisons
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        vec3 c = mix(vec3(0.80, 0.54, 0.35), vec3(0.50, 0.30, 0.21), clamp((rive - y) / 0.011, 0.0, 1.0));
        col = mix(col, c * lum, bord(rive - y));
      }
      vec3 part;
      ARBRES(sc, 20.0, 0.60, 0.066, 0.36, aspect, y, SOL, FORME)
      col = mix(col, mix(vec3(0.16, 0.30, 0.20), vec3(0.32, 0.46, 0.27), part.z) * lum, part.y);
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.32, 0.034, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = vec3(0.34, 0.27, 0.25) * lum;
        if (hKind < 0.68) {
          c = facade(hP, vec3(0.88, 0.64, 0.45), vec3(0.96, 0.75, 0.56), hP.x < 0.12 && hP.x > -0.36 ? 0.74 : 0.40, lum, lampesK(tt));
        }
        col = mix(col, c, hCover);
      }
      col = mix(col, bas, smoothstep(horizon + 0.035, horizon, y) * 0.18);
      return col + balayage(u);
    }

    // --- l'eau : la riviere du canyon ------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.18, 0.48, 0.75) * 0.75;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basCanyon(tt);

      vec3 col = fondEau(vec3(0.12, 0.23, 0.18), vec3(0.27, 0.37, 0.27), vec3(0.62, 0.44, 0.31), lum, bas, yw, 0.30);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.4);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas), 0.60 * smoothstep(0.40, 0.95, yw));
      return eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.22, 0.19, 0.12), vec3(1.0, 0.90, 0.68), 0.16);
    }

    // --- devant le bateau : le vent de sable ------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float force = max(meteo(tt, 0.18, 0.48, 0.75), 0.30 * u_chain * (1.0 - nightK(tt)));
      if (force <= 0.01) return col;
      vec3 teinte = vec3(0.93, 0.70, 0.47) * eclairage(tt, NUIT);
      col = mix(col, teinte, force * 0.20 * smoothstep(0.25, 0.62, y));
      return poussiere(col, P, horizon, force, 0.42, teinte);
    }
