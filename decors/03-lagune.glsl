// NOM : Lagune tropicale
// =====================================================================
// decors/03-lagune.glsl
//
// Une ile volcanique qui fume, des collines vertes, une plage blanche,
// des palmiers, des cases a toit de chaume. Une eau turquoise et claire,
// avec ses patates de corail et ses bancs de sable.
//
// Meteo : l'averse tropicale, drue et courte, puis l'arc-en-ciel.
// Nuit  : le plancton qui s'illumine dans l'eau, la Voie lactee.
// Chaine : l'ile fume, le plancton s'allume.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.005 + noise1((x) * 7.0, 2.0) * 0.006)

    float caseLagune(vec2 p) {
      float mur = softEdge(0.32 - abs(p.x), 0.035) * softEdge(0.36 - p.y, 0.035);
      return max(mur, softEdge(0.76 * (1.00 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.32, 0.035));
    }
    float domeLagune(vec2 p) {
      vec2 d = vec2(p.x / 0.44, (p.y - 0.10) / 0.62);
      return softEdge(1.0 - dot(d, d), 0.06);
    }
    // Une barque a voile, tiree au sec.
    float barqueLagune(vec2 p) {
      float coque = softEdge(0.48 - abs(p.x), 0.035) * softEdge(0.09 - abs(p.y - 0.10 - 0.45 * p.x * p.x), 0.035);
      float mat = softEdge(0.02 - abs(p.x), 0.025) * softEdge(1.10 - p.y, 0.035);
      float voile = softEdge(p.x - 0.04, 0.02) * softEdge(0.46 * (1.05 - p.y) - p.x, 0.03) * softEdge(p.y - 0.26, 0.03);
      return max(max(coque, mat), voile);
    }
    #define BATIMENT(p, k) ((k) < 0.45 ? caseLagune(p) : ((k) < 0.72 ? domeLagune(p) : barqueLagune(p)))

    // Un palmier : un tronc courbe, sept palmes qui retombent.
    vec3 palmier(vec2 p, float h, float k) {
      float sens = k < 0.5 ? 1.0 : -1.0;
      p.x *= sens;
      float t = clamp(p.y / (0.80 * h), 0.0, 1.0);
      float tronc = softEdge(h * mix(0.032, 0.018, t) - abs(p.x - 0.16 * h * t * t), 0.0013) * softEdge(0.80 * h - p.y, 0.002);
      vec2 q = (p - vec2(0.16 * h, 0.80 * h)) / h;
      float r = length(q);
      if (r > 0.46) return vec3(tronc, 0.0, 0.0);
      float palmes = 0.0;
      float vent = sin(u_time / 300.0 * TAU * 70.0 + k * 20.0) * 0.012;
      for (int i = 0; i < 4; i++) {
        // une palme : un arc qui part du coeur et retombe
        float fi = float(i);
        float portee = 0.40 - 0.05 * fi;
        float x = abs(q.x + vent) / portee;
        float arc = (0.34 - 0.17 * fi) * x - (0.36 + 0.10 * fi) * x * x;
        float ep = 0.040 * (1.0 - x) * (0.55 + 0.45 * fract(x * 7.0));
        palmes = max(palmes, softEdge(ep - abs(q.y - arc), 0.012) * step(x, 1.0));
      }
      return vec3(tronc, palmes, palmes * smoothstep(-0.03, 0.05, q.y - 0.10 * sens * q.x));
    }
    #define FORME(p, h, k) palmier((p), (h), (k))

    // L'ile volcanique : un cone aux flancs creux, un cratere. Elle est a
    // sa place des le depart, un peu a gauche.
    float xIle(float u, float flow) { return fract((u - flow * 0.006 - 0.30) * 0.70 + 0.5) - 0.5; }
    float creteIle(float x) {
      float d = abs(x) / 0.24;
      float c = max(0.0, 1.0 - d);
      return c * c * 0.75 + c * 0.25 - 0.13 * smoothstep(0.10, 0.02, d);
    }

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas) {
      if (y > horizon + 0.22) return col;
      float sc = u - flow * 0.018;
      float crete = horizon + 0.040 + (sin(sc * 15.0 + 1.0) + noise1(sc * 9.0, 3.0) - 0.5) * 0.024 * (1.0 + u_chain * 0.4) +
                    noise1(sc * 130.0, 5.0) * 0.007;
      float x = xIle(u, flow);
      float ile = horizon + 0.006 + creteIle(x) * 0.205 + (noise1(x * 90.0, 2.0) - 0.5) * 0.008;
      if (y < ile + 0.002 && y > crete - 0.002) {
        float jour = versants(x, ile - y, 46.0);
        vec3 c = mix(vec3(0.30, 0.46, 0.52), vec3(0.42, 0.60, 0.58), jour);
        c = mix(vec3(0.24, 0.46, 0.38) * (0.85 + 0.25 * jour), c, smoothstep(0.02, 0.13, y - horizon));
        col = mix(col, mix(c * lum, bas, 0.26), bord(ile - y));
      }
      if (y < crete + 0.002) {
        float touffe = noise(vec2(sc * 95.0, (y - horizon) * 150.0));
        vec3 c = mix(vec3(0.09, 0.34, 0.22), vec3(0.28, 0.58, 0.28), touffe * smoothstep(0.07, 0.0, crete - y));
        col = mix(col, c * lum, bord(crete - y));
      }
      return col;
    }

    vec3 basLagune(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.84, 0.68), vec3(0.74, 0.93, 0.95), vec3(1.00, 0.70, 0.46), vec3(0.10, 0.25, 0.36));
    }
    const vec3 NUIT = vec3(0.23, 0.31, 0.47);

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basLagune(tt);
      gCouvert = meteo(tt, 0.24, 0.42, 0.75) * 0.60;
      vec3 col = bas;

      if (sy > 0.06) {
        vec3 haut = couleurHeure(tt, vec3(0.34, 0.52, 0.80), vec3(0.10, 0.45, 0.86), vec3(0.32, 0.24, 0.56), vec3(0.02, 0.05, 0.16));
        vec3 milieu = couleurHeure(tt, vec3(0.98, 0.74, 0.72), vec3(0.38, 0.74, 0.94), vec3(0.98, 0.50, 0.46), vec3(0.05, 0.13, 0.28));
        col = cielDegrade(haut, milieu, bas, sy);
        col = voieLactee(col, P, sy, tt, vec3(0.50, 0.78, 1.00), 0.65);
        col = etoiles(col, P, sy, tt, 0.8);
        col = soleil(col, P, horizon, tt, 0.060, vec3(1.0, 0.62, 0.36), vec3(1.0, 0.97, 0.84));
        col = lune(col, P, tt, 0.034, 0.18);
        float n = nuages(u, sy, flow, 3.0, 0.52);
        col = mix(col, teinteNuage(tt, vec3(1.0), bas, vec3(0.15, 0.22, 0.36)), n * 0.80);
        col = couvrir(col, sy, vec3(0.50, 0.62, 0.70) * lum);

        // la fumee du cratere : un panache qui monte et que le vent couche
        float x = xIle(u, flow) / 0.70 * aspect;
        vec2 s = vec2(x, y - horizon - 0.175) / 0.20;
        if (s.y > 0.0 && s.y < 1.2 && abs(s.x) < 1.8) {
          float large = 0.10 + 0.42 * s.y;
          float axe = s.x - 0.75 * s.y * s.y;
          float panache = smoothstep(large, 0.0, abs(axe)) * smoothstep(0.0, 0.08, s.y) * smoothstep(1.2, 0.30, s.y);
          if (panache > 0.0) panache *= smoothstep(0.18, 0.75, fbm3(vec2(axe * 5.0, s.y * 5.0 - horloge() * 0.22)));
          vec3 fumee = mix(teinteNuage(tt, vec3(0.90, 0.91, 0.93), bas, vec3(0.20, 0.23, 0.34)),
                           vec3(1.0, 0.46, 0.22), smoothstep(0.35, 0.0, s.y) * lampesK(tt) * 0.75);
          col = mix(col, fumee, panache * (0.55 + 0.40 * u_chain));
        }
      }
      col = relief(col, u, y, horizon, flow, lum, bas);

      // la plage : du sable blanc, des palmiers, des cases
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        col = mix(col, mix(vec3(0.99, 0.95, 0.82), vec3(0.86, 0.79, 0.62), clamp((rive - y) / 0.009, 0.0, 1.0)) * lum, bord(rive - y));
      }
      vec3 part;
      ARBRES(sc, 12.0, 0.95, 0.100, 0.57, aspect, y, SOL, FORME)
      col = mix(col, vec3(0.46, 0.36, 0.25) * lum, part.x);
      col = mix(col, mix(vec3(0.08, 0.34, 0.17), vec3(0.32, 0.64, 0.25), part.z) * lum, part.y);
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.40, 0.032, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        if (hKind < 0.45) c = facade(hP, vec3(0.62, 0.42, 0.26), vec3(0.86, 0.70, 0.42), 0.34, lum, lampesK(tt));
        else if (hKind < 0.72) {
          c = vec3(0.82, 0.66, 0.40) * (0.86 + 0.14 * step(0.5, fract(hP.y * 7.0))) * lum;
          c = mix(c, mix(c * 0.4, vec3(1.0, 0.74, 0.38), lampesK(tt)), fenetre(hP, vec2(0.0, 0.12), vec2(0.09, 0.16)));
        } else c = mix(vec3(0.62, 0.22, 0.16), vec3(0.97, 0.95, 0.90), smoothstep(0.20, 0.26, hP.y - 0.45 * hP.x * hP.x)) * lum;
        col = mix(col, c, hCover);
      }
      col = mix(col, bas, smoothstep(horizon + 0.03, horizon, y) * 0.14 * (1.0 - nuit));
      return col + balayage(u);
    }

    // --- l'eau : la lagune -----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.24, 0.42, 0.75) * 0.60;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basLagune(tt);

      // le fond, vu a travers l'eau : le corail sombre, le sable clair
      vec3 col = fondEau(vec3(0.02, 0.42, 0.56), vec3(0.06, 0.65, 0.72), vec3(0.52, 0.91, 0.86), lum, bas, yw, 0.22);
      float fond = fbm3(vec2((u - flow) * 4.2 + (waves - 0.5) * 0.35, yw * 7.0 + 3.0));
      col = mix(col, col * vec3(0.42, 0.62, 0.70), smoothstep(0.54, 0.70, fond) * smoothstep(0.10, 0.55, yw) * 0.55);
      col = mix(col, vec3(0.80, 0.97, 0.88) * lum, smoothstep(0.42, 0.26, fond) * smoothstep(0.35, 0.90, yw) * 0.40);

      vec2 m = pointMiroir(u, y, horizon, waves, 1.6);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas), 0.34 * smoothstep(0.45, 0.95, yw));
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.26, 0.33, 0.31), vec3(1.0, 0.97, 0.84), 0.20);

      // la nuit, le plancton : l'eau s'illumine en bleu la ou elle bouge
      if (nuit > 0.0) {
        float eclat = smoothstep(0.54, 0.78, waves) * (1.0 - yw * 0.7);
        vec2 g = vec2((u - flow) * 120.0, yw * 70.0);
        float gh = hash(floor(g) + 9.0);
        float point = step(0.80, gh) * smoothstep(0.40, 0.0, length(fract(g) - 0.5)) * (0.5 + 0.5 * sin(u_time / 300.0 * TAU * (90.0 + floor(gh * 60.0)) + gh * 90.0));
        col += vec3(0.10, 0.75, 0.95) * nuit * (eclat * 0.34 + point * smoothstep(0.46, 0.66, waves) * 0.9) * (0.75 + 0.6 * u_chain);
      }

      // l'ecume du ressac, contre la plage
      float ecume = smoothstep(0.955, 0.985, yw + 0.012 * sin((u - flow * 0.034) * 60.0 + horloge() * 0.8) + 0.010 * sin((u - flow * 0.034) * 23.0));
      return mix(col, vec3(0.97, 1.0, 1.0) * lum, ecume * 0.70);
    }

    // --- devant le bateau : l'averse et l'arc-en-ciel ---------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float force = meteo(tt, 0.24, 0.42, 0.75);
      col = arcEnCiel(col, P, horizon, tt, meteo(tt, 0.28, 0.48, 0.75));
      return pluie(col, P, horizon, force, 0.10, 1.35, 9.0, vec3(0.88, 0.97, 1.0));
    }
