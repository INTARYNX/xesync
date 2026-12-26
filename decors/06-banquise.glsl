// NOM : Banquise arctique
// =====================================================================
// decors/06-banquise.glsl
//
// Un mur de glacier, des montagnes de neige, des icebergs bleus aux
// aretes vives, des igloos, un inukshuk, une station. Sur l'eau presque
// noire, des plaques de glace derivent.
//
// Meteo : le blizzard, couche par le vent. Par beau temps, la poussiere
//         de diamant : de minuscules cristaux qui scintillent.
// Nuit  : l'aurore rose et violette, avec un rideau vert derriere.
// Chaine : les icebergs se soulevent, l'aurore s'allume.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.005 + noise1((x) * 6.0, 3.0) * 0.005)

    float iglooBanquise(vec2 p) {
      vec2 d = vec2(p.x / 0.40, p.y / 0.52);
      vec2 e = vec2((p.x - 0.36) / 0.17, p.y / 0.26);
      return max(softEdge(1.0 - dot(d, d), 0.07), softEdge(1.0 - dot(e, e), 0.12));
    }
    float inukshukBanquise(vec2 p) {
      float x = abs(p.x);
      float jambes = softEdge(0.09 - abs(x - 0.16), 0.03) * softEdge(0.46 - p.y, 0.03);
      float corps = softEdge(0.24 - x, 0.03) * softEdge(0.13 - abs(p.y - 0.58), 0.02);
      float bras = softEdge(0.44 - x, 0.03) * softEdge(0.07 - abs(p.y - 0.77), 0.02);
      return max(max(jambes, corps), max(bras, softEdge(0.13 - x, 0.03) * softEdge(0.10 - abs(p.y - 0.95), 0.02)));
    }
    float stationBanquise(vec2 p) {
      float caisse = softEdge(0.42 - abs(p.x), 0.035) * softEdge(0.20 - abs(p.y - 0.43), 0.03);
      float pilotis = softEdge(0.03 - abs(abs(p.x) - 0.30), 0.025) * softEdge(0.26 - p.y, 0.03);
      float mat = softEdge(0.02 - abs(p.x - 0.22), 0.025) * softEdge(p.y - 0.60, 0.03) * softEdge(1.20 - p.y, 0.03);
      return max(max(caisse, pilotis), mat);
    }
    #define BATIMENT(p, k) ((k) < 0.45 ? iglooBanquise(p) : ((k) < 0.70 ? inukshukBanquise(p) : stationBanquise(p)))

    // Un iceberg : un bloc a sommet incline, une falaise d'un cote.
    float creteIceberg(float sc) {
      float x = sc * 4.6 + 0.3;
      float id = floor(x);
      float a = hash(vec2(id, 1.0)), b = hash(vec2(id, 2.0));
      if (a < 0.28) return 0.0;
      float f = x - id - 0.5;
      if (b < 0.5) f = -f;
      float large = 0.20 + 0.24 * b;
      float bloc = min(smoothstep(-large, -large * 0.72, f), clamp((large - f) / (large * 1.25), 0.0, 1.0));
      return max(0.0, bloc * (0.30 + 0.70 * a) + (brise(sc * 60.0, 5.0) - 0.5) * 0.12 * step(0.02, bloc));
    }

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas) {
      if (y > horizon + 0.24) return col;
      // les montagnes, au loin
      float s1 = u - flow * 0.013;
      float c1 = horizon + 0.040 + (brise(s1 * 26.0, 2.0) - 0.5) * 0.014 + (noise1(s1 * 5.0, 8.0) - 0.5) * 0.030;
      float s0 = u - flow * 0.007;
      float c0 = horizon + 0.098 + (peakProfile(s0 * 10.0 + 2.0, 0.45 + 0.55 * u_sharp) + brise(s0 * 15.0, 1.0) - 0.5 +
                 (brise(s0 * 52.0, 4.0) - 0.5) * 0.40) * 0.046 * (1.0 + u_chain * 0.5);
      if (y < c0 + 0.002 && y > c1 - 0.002) {
        float jour = versants(s0, c0 - y, 40.0);
        vec3 c = mix(vec3(0.60, 0.70, 0.88), vec3(0.95, 0.97, 1.00), jour);
        col = mix(col, mix(c * lum, bas, 0.30 + 0.35 * smoothstep(0.10, 0.0, y - horizon)), bord(c0 - y));
      }
      // le mur du glacier : une falaise, ses crevasses bleues
      if (y < c1 + 0.002) {
        float fente = brise(s1 * 120.0 + (y - horizon) * 14.0, 5.0);
        vec3 c = mix(vec3(0.48, 0.72, 0.90), vec3(0.84, 0.93, 0.99), smoothstep(0.22, 0.48, fente));
        c = mix(c, vec3(0.98, 0.99, 1.00), smoothstep(0.010, 0.005, c1 - y));
        col = mix(col, mix(c * lum, bas, 0.10), bord(c1 - y));
      }
      // les icebergs
      float s2 = u - flow * 0.024;
      float c2 = horizon + creteIceberg(s2) * 0.120 * (1.0 + u_chain * 0.4);
      if (y < c2 + 0.001 && c2 > horizon + 0.004) {
        float jour = versants(s2, c2 - y, 62.0);
        vec3 c = mix(vec3(0.42, 0.68, 0.88), vec3(0.93, 0.98, 1.00), jour);
        c = mix(c, vec3(0.26, 0.62, 0.78), smoothstep(0.014, 0.0, y - horizon) * 0.7);
        col = mix(col, c * lum, bord(c2 - y));
      }
      return col;
    }

    vec3 basBanquise(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.86, 0.82), vec3(0.87, 0.94, 0.97), vec3(1.00, 0.72, 0.64), vec3(0.13, 0.20, 0.34));
    }
    const vec3 NUIT = vec3(0.27, 0.31, 0.52);

    float forceAurore(float tt) {
      return smoothstep(0.66, 0.74, tt) * (1.0 - smoothstep(0.90, 0.96, tt)) * (0.70 + 0.90 * u_chain);
    }
    // Rose et violette : la meme aurore, d'autres couleurs.
    vec3 aurorePolaire(float x, float h, float tt) {
      vec3 a = aurora(x + 2.6, h + 0.02, tt);
      return vec3(a.g * 0.95 + a.r * 0.2, a.r * 0.75, a.g * 0.55 + a.b * 0.60);
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basBanquise(tt);
      gCouvert = meteo(tt, 0.16, 0.48, 0.75);
      vec3 col = bas;

      if (sy > 0.08) {
        vec3 haut = couleurHeure(tt, vec3(0.40, 0.42, 0.70), vec3(0.34, 0.58, 0.82), vec3(0.24, 0.22, 0.52), vec3(0.02, 0.03, 0.12));
        vec3 milieu = couleurHeure(tt, vec3(0.94, 0.73, 0.82), vec3(0.66, 0.82, 0.93), vec3(0.86, 0.47, 0.66), vec3(0.06, 0.09, 0.22));
        col = cielDegrade(haut, milieu, bas, sy);
        col = etoiles(col, P, sy, tt, 0.9);
        col = soleil(col, P, horizon, tt, 0.046, vec3(1.0, 0.64, 0.50), vec3(1.0, 0.98, 0.92));
        col = lune(col, P, tt, 0.030, 0.18);
        float a = forceAurore(tt);
        if (a > 0.01) col += aurorePolaire(P.x, y - horizon, tt) * a * 0.85 + aurora(P.x + 0.7, y - horizon - 0.07, tt) * a * 0.34;
        float n = nuages(u, sy, flow, 1.8, 0.52);
        col = mix(col, teinteNuage(tt, vec3(0.97, 0.98, 0.99), bas, vec3(0.14, 0.17, 0.32)), n * 0.50);
        col = couvrir(col, sy, vec3(0.80, 0.86, 0.91) * lum);
      }
      col = relief(col, u, y, horizon, flow, lum, bas);

      // la banquise : de la neige, des igloos, un inukshuk, une station
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        col = mix(col, mix(vec3(0.97, 0.98, 1.00), vec3(0.56, 0.76, 0.88), clamp((rive - y) / 0.008, 0.0, 1.0)) * lum, bord(rive - y));
      }
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.38, 0.036, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        float lampes = lampesK(tt);
        if (hKind < 0.45) {
          float rang = floor(hP.y * 8.0);
          float joint = max(smoothstep(0.38, 0.48, abs(fract(hP.y * 8.0) - 0.5)),
                            smoothstep(0.42, 0.49, abs(fract(hP.x * 6.0 + rang * 0.5) - 0.5)));
          c = mix(vec3(0.92, 0.96, 1.00), vec3(0.62, 0.74, 0.88), max(joint * 0.8, smoothstep(-0.1, 0.4, hP.x) * 0.4)) * lum;
          vec2 e = vec2((hP.x - 0.37) / 0.10, hP.y / 0.18);
          c = mix(c, mix(vec3(0.22, 0.32, 0.46) * lum, vec3(1.0, 0.72, 0.36), lampes), softEdge(1.0 - dot(e, e), 0.2));
        } else if (hKind < 0.70) c = vec3(0.36, 0.38, 0.42) * (0.85 + 0.3 * step(0.0, -hP.x)) * lum;
        else {
          c = mix(vec3(0.84, 0.24, 0.17), vec3(0.95, 0.95, 0.95), softEdge(hP.y - 0.56, 0.02)) * lum;
          c = mix(c, vec3(0.24, 0.24, 0.28) * lum, max(softEdge(0.24 - hP.y, 0.02), softEdge(hP.y - 0.64, 0.02)));
          float f = fenetre(vec2(abs(fract(hP.x * 4.0) - 0.5), hP.y), vec2(0.0, 0.43), vec2(0.24, 0.06)) * step(abs(hP.x), 0.36);
          c = mix(c, mix(c * 0.4, vec3(1.0, 0.82, 0.48), lampes), f);
        }
        col = mix(col, c, hCover);
      }
      col = mix(col, bas, smoothstep(horizon + 0.03, horizon, y) * 0.16);
      return col + balayage(u);
    }

    // --- l'eau : la mer arctique -----------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.16, 0.48, 0.75);
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basBanquise(tt);

      vec3 col = fondEau(vec3(0.03, 0.11, 0.17), vec3(0.06, 0.22, 0.29), vec3(0.24, 0.46, 0.55), lum, bas, yw, 0.42);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.5);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas), 0.60 * smoothstep(0.42, 0.95, yw));
      float a = forceAurore(tt);
      if (a > 0.01) col += aurorePolaire(P.x + (waves - 0.5) * 0.12, (horizon - y) * 1.15, tt) * a * 0.26 * (0.4 + waves);
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.13, 0.19, 0.21), vec3(1.0, 0.95, 0.86), 0.08);

      // les plaques : des dalles anguleuses, avec leur tranche bleue. Elles
      // s'ecartent du couloir du bateau et de la carpe.
      float rang = floor(yw * 15.0);
      vec2 g = vec2((u - flow) * mix(3.2, 8.0, yw) + hash(vec2(rang, 77.0)) * 9.0, yw * 15.0);
      vec2 id = floor(g);
      float h = hash(id + 9.9);
      float ycase = (rang + 0.5) / 15.0;
      float couloir = smoothstep(0.42, 0.50, ycase) * (1.0 - smoothstep(0.70, 0.76, ycase));
      if (h > 0.66 + 0.30 * couloir) {
        vec2 f = fract(g) - 0.5;
        float large = 0.22 + 0.20 * fract(h * 131.0);
        float dent = (brise(g.x * 9.0, id.y + 3.0) - 0.5) * 0.16;
        float dx = large - abs(f.x) - abs(f.y) * 0.35;
        float haut = softEdge(dx, 0.012) * softEdge(0.20 + dent - abs(f.y), 0.05);
        float tranche = softEdge(dx, 0.012) * softEdge(0.20 + dent - abs(f.y + 0.13), 0.05);
        float vis = smoothstep(0.02, 0.16, yw) * (1.0 - smoothstep(0.90, 0.97, yw));
        col = mix(col, vec3(0.22, 0.56, 0.72) * lum, tranche * vis * 0.85);
        col = mix(col, mix(vec3(0.86, 0.93, 0.98) * lum, bas, 0.18), haut * vis * 0.95);
      }
      return col;
    }

    // --- devant le bateau : le blizzard, ou les cristaux --------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float force = meteo(tt, 0.16, 0.48, 0.75);
      vec3 lum = eclairage(tt, NUIT);
      if (force > 0.01) {
        // le vent souleve la neige : un voile blanc qui file
        float v = fbm3(vec2(P.x * 1.8 + horloge() * 0.75, P.y * 7.0 - P.x * 0.8));
        col = mix(col, vec3(0.88, 0.93, 0.97) * lum, force * (0.16 + 0.55 * smoothstep(0.42, 0.85, v)));
        return neige(col, P, force, vec2(-0.30, -0.10), 1.15, vec3(0.98, 0.99, 1.0) * lum);
      }
      // la poussiere de diamant
      float t = horloge();
      vec2 g = vec2(P.x * 30.0 + sin(P.y * 5.0 + t * 0.3) * 0.4, P.y * 30.0 + t * 0.25);
      float h = hash(floor(g) + 6.0);
      if (h > 0.90) {
        float eclat = pow(0.5 + 0.5 * sin(t * (1.5 + 2.0 * fract(h * 71.0)) + h * 400.0), 10.0);
        vec2 f = abs(fract(g) - 0.5 - (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * 0.6);
        col += vec3(0.95, 0.98, 1.0) * lum * eclat * (smoothstep(0.09, 0.0, length(f)) + smoothstep(0.22, 0.0, f.x + f.y * 9.0) * 0.6);
      }
      return col;
    }
