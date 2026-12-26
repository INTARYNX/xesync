// NOM : Bayou
// =====================================================================
// decors/07-bayou.glsl
//
// Un marais du sud : des rideaux d'arbres dans la brume, des cypres aux
// troncs evases et a la mousse pendante, des cabanes sur pilotis, un
// ponton, une eglise de bois. Une eau verte et lente, des nenuphars.
//
// Meteo : une bruine tiede, toute droite, et la brume qui se leve.
// Nuit  : les lucioles, un halo autour de la lune, des lueurs d'orage
//         au loin, douces et sans eclair.
// Chaine : les lucioles se multiplient.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.004 + noise1((x) * 6.0, 8.0) * 0.005)
    #define SOL2(x) (horizon + 0.014 + noise1((x) * 5.0, 3.0) * 0.007)

    float cabaneBayou(vec2 p) {
      float x = abs(p.x);
      float corps = softEdge(0.32 - x, 0.03) * softEdge(0.24 - abs(p.y - 0.57), 0.03);
      float pilotis = softEdge(0.03 - abs(x - 0.24), 0.02) * softEdge(0.38 - p.y, 0.03);
      float plancher = softEdge(0.42 - x, 0.03) * softEdge(0.035 - abs(p.y - 0.34), 0.02);
      float toit = softEdge(1.15 * (1.16 - p.y) - x, 0.03) * softEdge(p.y - 0.76, 0.03);
      return max(max(corps, toit), max(pilotis, plancher));
    }
    float pontonBayou(vec2 p) {
      float x = abs(p.x);
      float planches = softEdge(0.52 - x, 0.03) * softEdge(0.045 - abs(p.y - 0.26), 0.02);
      float pieux = softEdge(0.03 - abs(x - 0.38), 0.02) * softEdge(0.28 - p.y, 0.03);
      float lampe = softEdge(0.022 - abs(p.x - 0.42), 0.02) * softEdge(0.76 - p.y, 0.03);
      return max(max(planches, pieux), max(lampe, softEdge(0.07 - length(p - vec2(0.42, 0.78)), 0.02)));
    }
    float egliseBayou(vec2 p) {
      float nef = softEdge(0.34 - abs(p.x), 0.03) * softEdge(0.46 - p.y, 0.03);
      float toit = softEdge(1.27 * (0.76 - p.y) - abs(p.x), 0.03) * softEdge(p.y - 0.44, 0.03);
      float x = abs(p.x + 0.24);
      float tour = softEdge(0.10 - x, 0.03) * softEdge(0.96 - p.y, 0.03);
      return max(max(nef, toit), max(tour, softEdge(0.28 * (1.36 - p.y) - x, 0.03) * softEdge(p.y - 0.94, 0.03)));
    }
    #define BATIMENT(p, k) ((k) < 0.50 ? cabaneBayou(p) : ((k) < 0.78 ? pontonBayou(p) : egliseBayou(p)))

    // Un cypres chauve : un pied evase, une cime large et plate, en
    // etages, et des voiles de mousse qui pendent dessous.
    vec3 cypres(vec2 p, float h, float k) {
      vec2 q = p / h;
      float pied = max(0.0, 1.0 - q.y * 3.2);
      float tronc = softEdge(0.030 + 0.085 * pied * pied - abs(q.x + 0.02 * sin(q.y * 7.0 + k * 9.0)), 0.010) * step(q.y, 0.80);
      float x = abs(q.x);
      if (x > 0.46) return vec3(0.0);
      float dechire = (noise(q * 21.0 + k * 60.0) - 0.5) * 0.60;
      vec2 a = q - vec2(0.03, 0.88), b = q - vec2(-0.16, 0.74), c = q - vec2(0.19, 0.71);
      float m = max(1.0 - dot(a / vec2(0.27, 0.12), a / vec2(0.27, 0.12)),
                max(1.0 - dot(b / vec2(0.24, 0.095), b / vec2(0.24, 0.095)), 1.0 - dot(c / vec2(0.23, 0.09), c / vec2(0.23, 0.09))));
      float cime = softEdge(m + dechire, 0.16);
      // la mousse : des filets de longueurs inegales, que l'air balance
      float mx = (q.x + 0.012 * sin(u_time / 300.0 * TAU * 40.0 + k * 9.0) * (0.72 - q.y) * 3.0) * 24.0;
      float filet = 0.06 + 0.24 * hash(vec2(floor(mx), 5.0 + floor(k * 37.0)));
      float mousse = smoothstep(0.42, 0.15, abs(fract(mx) - 0.5)) * softEdge(q.y - 0.70 + filet, 0.02) *
                     step(q.y, 0.74) * step(x, 0.36);
      return vec3(tronc, cime, mousse * 0.85);
    }
    #define FORME(p, h, k) cypres((p), (h), (k))

    // Les rideaux d'arbres du fond, noyes dans la brume.
    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas) {
      if (y > horizon + 0.15) return col;
      float s0 = u - flow * 0.006;
      float c0 = horizon + 0.062 + noise1(s0 * 11.0, 2.0) * 0.034 + noise1(s0 * 62.0, 1.0) * 0.022 + noise1(s0 * 190.0, 4.0) * 0.007;
      if (y < c0 + 0.002) col = mix(col, mix(vec3(0.44, 0.56, 0.46) * lum, bas, 0.55 + 0.25 * smoothstep(0.07, 0.0, y - horizon)), bord(c0 - y));
      float s1 = u - flow * 0.011;
      float c1 = horizon + 0.030 + noise1(s1 * 14.0, 6.0) * 0.030 + noise1(s1 * 70.0, 7.0) * 0.020 + noise1(s1 * 210.0, 8.0) * 0.006;
      if (y < c1 + 0.002) col = mix(col, mix(vec3(0.28, 0.42, 0.30) * lum, bas, 0.26 + 0.34 * smoothstep(0.05, 0.0, y - horizon)), bord(c1 - y));
      return col;
    }

    vec3 basBayou(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.85, 0.66), vec3(0.90, 0.90, 0.74), vec3(1.00, 0.68, 0.38), vec3(0.19, 0.29, 0.29));
    }
    // Plus claire qu'ailleurs : la lune passe a travers la brume.
    const vec3 NUIT = vec3(0.32, 0.43, 0.46);

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basBayou(tt);
      float lampes = lampesK(tt);
      gCouvert = meteo(tt, 0.16, 0.46, 0.75) * 0.8;
      vec3 col = bas;

      if (sy > 0.12) {
        vec3 haut = couleurHeure(tt, vec3(0.44, 0.48, 0.60), vec3(0.42, 0.62, 0.68), vec3(0.28, 0.23, 0.42), vec3(0.04, 0.09, 0.14));
        vec3 milieu = couleurHeure(tt, vec3(0.95, 0.75, 0.64), vec3(0.74, 0.83, 0.74), vec3(0.92, 0.50, 0.36), vec3(0.10, 0.18, 0.21));
        col = cielDegrade(haut, milieu, bas, sy);
        col = etoiles(col, P, sy, tt, 0.45);
        col = soleil(col, P, horizon, tt, 0.062, vec3(1.0, 0.66, 0.34), vec3(1.0, 0.95, 0.78));
        col = lune(col, P, tt, 0.036, 0.32);
        // l'anneau que la brume met autour de la lune
        float mt = moonTime(tt);
        if (mt > 0.0 && mt < 1.0) col += vec3(0.50, 0.62, 0.62) * smoothstep(0.016, 0.0, abs(distance(P, moonPos(mt)) - 0.125)) * 0.10 * nuit;
        float n = nuages(u, sy, flow, 1.7, 0.46);
        float orage = nuit > 0.0 ? orageLointain(P, horizon, 0.45) * nuit : 0.0;
        col = mix(col, teinteNuage(tt, vec3(0.97, 0.96, 0.89), bas, vec3(0.16, 0.23, 0.26)), n * 0.60);
        col += vec3(0.62, 0.66, 0.80) * orage * (0.16 + 0.42 * n);
        col = couvrir(col, sy, vec3(0.70, 0.75, 0.66) * lum);
      }
      col = relief(col, u, y, horizon, flow, lum, bas);

      // les cypres du milieu, a moitie dans la brume
      vec3 part;
      float s2 = u - flow * 0.019;
      vec3 voile = mix(bas, vec3(0.90, 0.92, 0.84) * lum, 0.3);
      ARBRES(s2, 9.0, 0.80, 0.105, 0.46, aspect, y, SOL2, FORME)
      col = mix(col, mix(vec3(0.36, 0.34, 0.28) * lum, voile, 0.24), part.x);
      col = mix(col, mix(vec3(0.42, 0.50, 0.40) * lum, voile, 0.24), part.z);
      col = mix(col, mix(vec3(0.21, 0.38, 0.23) * lum, voile, 0.24), part.y);
      col = mix(col, voile, smoothstep(horizon + 0.045, horizon + 0.005, y) * 0.42);

      // la rive : de la vase, de grands cypres, des cabanes
      float sc = u - flow * 0.034;
      float rive = SOL(sc) + noise1(sc * 260.0, 2.0) * 0.006;
      if (y < rive + 0.002) {
        col = mix(col, mix(vec3(0.32, 0.42, 0.20), vec3(0.13, 0.17, 0.10), clamp((rive - y) / 0.010, 0.0, 1.0)) * lum, bord(rive - y));
      }
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.40, 0.036, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        if (hKind < 0.50) {
          c = mix(vec3(0.50, 0.36, 0.25) * (0.88 + 0.12 * step(0.5, fract(hP.x * 9.0))), vec3(0.36, 0.38, 0.38), softEdge(hP.y - 0.78, 0.02)) * lum;
          c = mix(c, vec3(0.24, 0.19, 0.15) * lum, softEdge(0.33 - hP.y, 0.02));
          c = mix(c, mix(c * 0.45, vec3(1.0, 0.74, 0.36), lampes), fenetre(vec2(abs(hP.x), hP.y), vec2(0.15, 0.58), vec2(0.065, 0.09)));
        } else if (hKind < 0.78) {
          c = mix(vec3(0.40, 0.31, 0.23) * lum, mix(vec3(0.46, 0.44, 0.38) * lum, vec3(1.0, 0.80, 0.44), lampes), softEdge(hP.y - 0.70, 0.02));
        } else c = facade(hP, vec3(0.90, 0.89, 0.83), vec3(0.40, 0.42, 0.42), hP.x < -0.13 ? 0.95 : 0.46, lum, lampes);
        col = mix(col, c, hCover);
      }
      ARBRES(sc, 6.0, 0.62, 0.150, 0.46, aspect, y, SOL, FORME)
      col = mix(col, vec3(0.31, 0.26, 0.20) * lum, part.x);
      col = mix(col, vec3(0.50, 0.57, 0.42) * lum, part.z);
      col = mix(col, vec3(0.12, 0.28, 0.15) * lum, part.y);

      // la brume, au ras de l'eau
      if (y < horizon + 0.10) {
        float banc = smoothstep(0.34, 0.76, fbm3(vec2(sc * 5.0 + horloge() * 0.03, (y - horizon) * 20.0 + 1.0)));
        col = mix(col, voile, banc * smoothstep(horizon + 0.10, horizon, y) * (0.46 + 0.30 * gCouvert - 0.15 * u_chain));
      }
      return col + balayage(u);
    }

    // --- l'eau : le bayou ------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.16, 0.46, 0.75) * 0.8;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basBayou(tt);

      vec3 col = fondEau(vec3(0.12, 0.19, 0.10), vec3(0.23, 0.33, 0.16), vec3(0.42, 0.49, 0.30), lum, bas, yw, 0.36);
      vec2 m = pointMiroir(u, y, horizon, waves * 0.6 + 0.2, 1.1);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas), 0.70 * smoothstep(0.50, 0.95, yw));
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.13, 0.15, 0.08), vec3(1.0, 0.88, 0.62), 0.07);

      // les nenuphars : des feuilles fendues, en nappes, parfois une fleur.
      // Ils laissent libre le couloir du bateau et de la carpe.
      vec2 g = vec2((u - flow) * 17.0 + hash(vec2(floor(yw * 24.0), 71.0)) * 5.0, yw * 24.0);
      vec2 id = floor(g);
      float h = hash(id + 9.9);
      // tout se decide par case, pour ne jamais couper une feuille en deux
      float ycase = (id.y + 0.5) / 24.0;
      float nappe = smoothstep(0.42, 0.62, noise(vec2(id.x * 0.153, ycase * 5.0 + 20.0)));
      float couloir = smoothstep(0.42, 0.50, ycase) * (1.0 - smoothstep(0.70, 0.76, ycase));
      if (h < 0.75 * nappe * (1.0 - 0.92 * couloir)) {
        vec2 f = (fract(g) - 0.5 - (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * vec2(0.35, 0.25));
        float r = length(f * vec2(1.0, 1.35));
        float vis = smoothstep(0.0, 0.10, yw) * (1.0 - smoothstep(0.84, 0.94, yw));
        float feuille = softEdge(0.31 - r, 0.04) * (1.0 - smoothstep(0.10, 0.0, abs(f.y - f.x * 0.5)) * step(0.0, f.x));
        col = mix(col, mix(vec3(0.17, 0.37, 0.13), vec3(0.42, 0.62, 0.26), smoothstep(-0.2, 0.25, f.y - f.x * 0.4 + fract(h * 41.0) * 0.2)) * lum, feuille * vis * 0.95);
        float fleur = smoothstep(0.13, 0.07, length((f - vec2(0.0, 0.12)) * vec2(1.0, 1.2))) * step(0.84, fract(h * 71.0));
        col = mix(col, mix(vec3(0.98, 0.72, 0.84), vec3(1.0, 0.96, 0.92), smoothstep(0.10, 0.18, f.y)) * lum, fleur * vis);
      }
      return col;
    }

    // --- devant le bateau : les lucioles, la bruine, la brume --------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float lucioles = smoothstep(0.46, 0.56, tt) * (1.0 - smoothstep(0.92, 0.98, tt));
      if (lucioles > 0.01 && y < 0.80) {
        float tf = u_time / 300.0;
        float dens = 0.20 + 0.26 * u_chain;
        vec3 feu = motes(vec2(P.x - flow * 0.034, P.y), 8.0, 100.0, 0.0, dens, tf) * 0.90 +
                   motes(vec2(P.x - flow * 0.020, P.y), 14.0, 84.0, 31.0, dens * 0.9, tf) * 0.65;
        col += feu * lucioles * smoothstep(0.80, 0.55, y);
      }
      vec3 lum = eclairage(tt, NUIT);
      float force = meteo(tt, 0.16, 0.46, 0.75);
      if (y < 0.55) {
        float banc = smoothstep(0.46, 0.85, fbm3(vec2((u - flow * 0.5) * 2.2 - horloge() * 0.02, y * 9.0 + 4.0)));
        col = mix(col, mix(vec3(0.88, 0.90, 0.80) * lum, basBayou(tt), 0.4), banc * smoothstep(0.55, 0.25, y) * (0.16 + 0.24 * force));
      }
      return pluie(col, P, horizon, force * 0.8, 0.0, 0.60, 5.0, vec3(0.84, 0.89, 0.80));
    }
