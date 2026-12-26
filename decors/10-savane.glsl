// NOM : Savane
// =====================================================================
// decors/10-savane.glsl
//
// Un ciel immense, le Kilimandjaro et sa calotte de neige, des collines
// dorees, des acacias en parasol, des girafes, des elephants, des
// baobabs, de hautes herbes. Une riviere ocre, des roseaux devant.
//
// Meteo : la poussiere rouge, et au loin un orage sec avec son rideau
//         de pluie.
// Nuit  : une grosse lune rousse, la Voie lactee, des lueurs d'orage a
//         l'horizon, douces et sans eclair.
// Chaine : les herbes ondulent, la poussiere s'leve, le soleil grossit.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.007 + noise1((x) * 5.0, 6.0) * 0.005)

    // Un segment qui s'amincit, pour les pattes et les cous.
    float membre(vec2 p, vec2 a, vec2 b, float ra, float rb) {
      vec2 pa = p - a, ba = b - a;
      float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
      return mix(ra, rb, h) - length(pa - ba * h);
    }
    // Une girafe : le dos en pente, un long cou penche, une criniere.
    float girafeSavane(vec2 p) {
      if (p.y > 1.75) return 0.0;
      float pas = 0.03 * sin(u_time / 300.0 * TAU * 60.0 + floor(p.x) * 2.0);
      float d = membre(p, vec2(-0.20, 0.72), vec2(0.10, 0.86), 0.105, 0.125);
      d = max(d, membre(p, vec2(0.13, 0.90), vec2(0.36, 1.50), 0.080, 0.038));
      d = max(d, membre(p, vec2(0.34, 1.54), vec2(0.50, 1.46), 0.052, 0.026));
      d = max(d, membre(p, vec2(0.34, 1.56), vec2(0.32, 1.66), 0.016, 0.014));
      d = max(d, membre(p, vec2(0.12, 0.80), vec2(0.14 + pas, 0.0), 0.046, 0.020));
      d = max(d, membre(p, vec2(0.06, 0.80), vec2(0.04 - pas, 0.0), 0.042, 0.020));
      d = max(d, membre(p, vec2(-0.22, 0.70), vec2(-0.24 - pas, 0.0), 0.052, 0.020));
      d = max(d, membre(p, vec2(-0.17, 0.70), vec2(-0.15 + pas, 0.0), 0.046, 0.020));
      d = max(d, membre(p, vec2(-0.29, 0.74), vec2(-0.34, 0.44), 0.014, 0.018));
      return softEdge(d, 0.016);
    }
    // Un elephant : le dos rond, la tete haute, l'oreille, la trompe, la
    // defense.
    float elephantSavane(vec2 p) {
      if (p.y > 1.0) return 0.0;
      float d = 0.24 * (1.0 - length((p - vec2(-0.08, 0.56)) / vec2(0.37, 0.27)));
      d = max(d, 0.15 * (1.0 - length((p - vec2(0.29, 0.65)) / vec2(0.17, 0.19))));
      d = max(d, membre(p, vec2(0.41, 0.62), vec2(0.50, 0.30), 0.068, 0.038));
      d = max(d, membre(p, vec2(0.50, 0.30), vec2(0.56, 0.12), 0.036, 0.024));
      d = max(d, membre(p, vec2(0.14, 0.45), vec2(0.15, 0.04), 0.085, 0.066));
      d = max(d, membre(p, vec2(0.01, 0.45), vec2(0.00, 0.04), 0.076, 0.062));
      d = max(d, membre(p, vec2(-0.34, 0.48), vec2(-0.34, 0.04), 0.090, 0.066));
      d = max(d, membre(p, vec2(-0.21, 0.45), vec2(-0.20, 0.04), 0.076, 0.062));
      d = max(d, membre(p, vec2(-0.44, 0.62), vec2(-0.49, 0.30), 0.012, 0.012));
      return softEdge(d, 0.018);
    }
    // Un baobab : un tronc enorme, des branches comme des racines.
    float baobabSavane(vec2 p) {
      if (p.y > 1.5) return 0.0;
      float d = membre(p, vec2(0.0, -0.1), vec2(0.0, 0.78), 0.25, 0.16);
      d = max(d, membre(p, vec2(0.06, 0.74), vec2(0.38, 1.12), 0.085, 0.018));
      d = max(d, membre(p, vec2(-0.06, 0.74), vec2(-0.40, 1.08), 0.085, 0.018));
      d = max(d, membre(p, vec2(0.0, 0.78), vec2(0.07, 1.26), 0.075, 0.016));
      d = max(d, membre(p, vec2(0.20, 0.90), vec2(0.20, 1.22), 0.036, 0.012));
      d = max(d, membre(p, vec2(-0.20, 0.88), vec2(-0.17, 1.22), 0.036, 0.012));
      vec2 q = vec2(abs(p.x) - 0.24, p.y - 1.18);
      float f = 0.09 * (1.0 - length(q / vec2(0.20, 0.075))) + (noise(p * 15.0) - 0.5) * 0.07;
      return softEdge(max(d, f), 0.018);
    }
    #define BATIMENT(p, k) ((k) < 0.40 ? girafeSavane(p) : ((k) < 0.74 ? elephantSavane(p) : baobabSavane(p)))

    // Un acacia : un tronc qui se divise, un parasol plat en deux etages.
    vec3 acacia(vec2 p, float h, float k) {
      p.x *= k < 0.5 ? 1.0 : -1.0;
      vec2 q = p / h;
      float tronc = max(membre(q, vec2(0.0, 0.0), vec2(0.03, 0.42), 0.040, 0.026),
                    max(membre(q, vec2(0.03, 0.40), vec2(0.30, 0.80), 0.024, 0.010),
                    max(membre(q, vec2(0.03, 0.40), vec2(-0.26, 0.72), 0.024, 0.010), membre(q, vec2(0.10, 0.52), vec2(0.06, 0.84), 0.016, 0.009))));
      vec2 a = (q - vec2(0.08, 0.86)) / vec2(0.54, 0.085), b = (q - vec2(-0.24, 0.75)) / vec2(0.34, 0.060);
      float m = max(1.0 - dot(a, a), 1.0 - dot(b, b));
      if (m < -0.6) return vec3(softEdge(tronc, 0.008), 0.0, 0.0);
      float c = softEdge(m + (noise(q * vec2(22.0, 30.0) + k * 40.0) - 0.5) * 0.9, 0.18);
      return vec3(softEdge(tronc, 0.008), c, c * smoothstep(-0.2, 0.7, max(a.y, b.y - 0.2)));
    }
    #define FORME(p, h, k) acacia((p), (h), (k))

    // Le Kilimandjaro : un dome large et bas, dans l'image des le depart.
    float xVolcan(float u, float flow) { return fract((u - flow * 0.005 - 0.28) * 0.58 + 0.5) - 0.5; }

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas) {
      if (y > horizon + 0.22) return col;
      float s0 = u - flow * 0.012;
      float c0 = horizon + 0.034 + (sin(s0 * 7.0 + 1.0) + noise1(s0 * 6.0, 2.0) - 0.5) * 0.013;
      float x = xVolcan(u, flow);
      float d = abs(x) / 0.27;
      float mont = horizon + 0.196 * (1.0 - smoothstep(0.10, 1.0, d) * 0.55 - smoothstep(0.0, 1.0, d) * 0.45) + (noise1(x * 75.0, 3.0) - 0.5) * 0.008;
      if (y < mont + 0.002 && y > c0 - 0.002 && d < 1.0) {
        float jour = versants(x, mont - y, 48.0);
        vec3 c = mix(vec3(0.42, 0.42, 0.56), vec3(0.56, 0.54, 0.64), jour);
        float limite = horizon + 0.160 - 0.034 * brise(x * 130.0, 4.0) + 0.022 * noise1(x * 40.0, 7.0);
        c = mix(c, mix(vec3(0.76, 0.81, 0.93), vec3(1.0, 0.99, 0.97), jour), smoothstep(limite - 0.003, limite + 0.003, y));
        col = mix(col, mix(c * lum, bas, 0.20 + 0.66 * smoothstep(0.12, 0.02, y - horizon)), bord(mont - y));
      }
      if (y < c0 + 0.002) col = mix(col, mix(vec3(0.70, 0.60, 0.40) * lum, bas, 0.32), bord(c0 - y));
      float s1 = u - flow * 0.020;
      float c1 = horizon + 0.019 + (sin(s1 * 9.0 + 4.0) + noise1(s1 * 8.0, 4.0) - 0.5) * 0.010;
      if (y < c1 + 0.002) {
        // la plaine : de l'herbe seche, piquee d'arbres lointains
        vec3 c = mix(vec3(0.66, 0.50, 0.27), vec3(0.86, 0.70, 0.36), smoothstep(0.022, 0.0, c1 - y));
        c = mix(c, vec3(0.34, 0.38, 0.20), smoothstep(0.66, 0.74, noise(vec2(s1 * 70.0, (y - horizon) * 210.0))) * 0.75);
        col = mix(col, mix(c * lum, bas, 0.12), bord(c1 - y));
      }
      return col;
    }

    vec3 basSavane(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.84, 0.60), vec3(0.97, 0.91, 0.74), vec3(1.00, 0.63, 0.24), vec3(0.24, 0.17, 0.30));
    }
    const vec3 NUIT = vec3(0.30, 0.28, 0.46);

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basSavane(tt);
      float temps = meteo(tt, 0.18, 0.48, 0.75);
      gCouvert = temps * 0.55;
      vec3 col = bas;

      if (sy > 0.05) {
        vec3 haut = couleurHeure(tt, vec3(0.44, 0.44, 0.66), vec3(0.30, 0.56, 0.82), vec3(0.34, 0.16, 0.38), vec3(0.03, 0.03, 0.12));
        vec3 milieu = couleurHeure(tt, vec3(1.00, 0.74, 0.56), vec3(0.68, 0.81, 0.84), vec3(0.98, 0.42, 0.22), vec3(0.11, 0.08, 0.21));
        col = cielDegrade(haut, milieu, bas, sy);
        col = voieLactee(col, P, sy, tt, vec3(0.74, 0.66, 0.92), 0.70);
        col = etoiles(col, P, sy, tt, 0.9);
        col = soleil(col, P, horizon, tt, 0.088 + 0.022 * u_chain, vec3(1.0, 0.50, 0.16), vec3(1.0, 0.94, 0.72));
        // la lune, plus grosse et plus rousse qu'ailleurs
        vec3 sansLune = col;
        col = lune(col, P, tt, 0.048, 0.10);
        col = sansLune + (col - sansLune) * vec3(1.0, 0.86, 0.66);
        float n = nuages(u, sy, flow, 1.5, 0.56);
        col = mix(col, teinteNuage(tt, vec3(1.0, 0.98, 0.94), bas, vec3(0.19, 0.15, 0.26)), n * 0.55);
        col = couvrir(col, sy, vec3(0.80, 0.68, 0.54) * lum);

        // l'orage au loin : une masse sombre, et son rideau de pluie
        float lueur = nuit * orageLointain(P, horizon, 0.50) * 0.45;
        if (temps > 0.0) {
          vec2 d = vec2((P.x - 1.02) / 0.40, (y - horizon - 0.215) / 0.075);
          float masse = smoothstep(0.55, -0.35, length(d) - 0.6 - (fbm3(vec2(P.x * 6.0, y * 14.0) + horloge() * 0.01) - 0.5) * 1.1);
          float rideau = smoothstep(0.36, 0.10, abs(P.x - 1.02 + (y - horizon) * 0.35)) * step(y, horizon + 0.21) *
                         (0.55 + 0.45 * noise1((P.x + (y - horizon) * 0.35) * 60.0, 6.0));
          col = mix(col, vec3(0.44, 0.42, 0.50) * lum, max(masse * 0.85, rideau * 0.42) * temps);
          lueur += orageLointain(P - vec2(0.0, 0.10), horizon, 0.85) * masse * temps;
        }
        col += vec3(1.0, 0.84, 0.74) * lueur * 0.42;
      }
      col = relief(col, u, y, horizon, flow, lum, bas);

      // la rive : de hautes herbes, des acacias, des animaux
      float sc = u - flow * 0.034;
      float sol = SOL(sc);
      vec3 part;
      ARBRES(sc, 9.0, 0.55, 0.092, 0.66, aspect, y, SOL, FORME)
      col = mix(col, vec3(0.27, 0.19, 0.14) * lum, part.x);
      col = mix(col, mix(vec3(0.21, 0.27, 0.12), vec3(0.46, 0.52, 0.22), part.z) * lum, part.y);
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.44, 0.046, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        if (hKind < 0.40) {
          // le pelage : des taches brunes, un ventre et des pattes clairs
          float tache = smoothstep(0.40, 0.52, noise(hP * vec2(15.0, 13.0) + hKind * 50.0));
          c = mix(vec3(0.95, 0.76, 0.46), vec3(0.62, 0.35, 0.16), tache * smoothstep(0.34, 0.60, hP.y));
        } else if (hKind < 0.74) {
          c = mix(vec3(0.38, 0.35, 0.36), vec3(0.60, 0.56, 0.55), smoothstep(0.30, 0.80, hP.y));
          vec2 o = (hP - vec2(0.17, 0.62)) / vec2(0.115, 0.17);
          c = mix(c, vec3(0.44, 0.40, 0.41), smoothstep(1.15, 0.85, length(o)));
          c = mix(c, vec3(0.98, 0.95, 0.86), softEdge(membre(hP, vec2(0.40, 0.50), vec2(0.55, 0.46), 0.022, 0.008), 0.012));
          c = mix(c, vec3(0.10), softEdge(0.020 - length(hP - vec2(0.36, 0.68)), 0.010));
        } else c = mix(vec3(0.50, 0.38, 0.30) * (0.84 + 0.24 * brise(hP.x * 16.0, 3.0)), vec3(0.36, 0.44, 0.20), smoothstep(1.06, 1.12, hP.y));
        col = mix(col, c * lum, hCover);
      }
      // les herbes, devant les pattes : elles ondulent, la chaine les agite
      if (y < sol + 0.022) {
        float vent = sin(horloge() * 1.3 + sc * 26.0) * (0.25 + 0.6 * u_chain);
        float brin = brise(sc * 330.0 + vent * (y - sol) * 90.0, 1.0);
        float crete = sol + 0.003 + brin * 0.017;
        if (y < crete) {
          vec3 c = mix(vec3(0.56, 0.42, 0.20), vec3(0.95, 0.79, 0.40), clamp((y - sol + 0.006) / 0.018, 0.0, 1.0)) * (0.86 + 0.24 * brin);
          col = mix(col, c * lum, bord(crete - y));
        }
      }
      col = mix(col, bas, smoothstep(horizon + 0.03, horizon, y) * 0.12);
      return col + balayage(u);
    }

    // --- l'eau : la riviere ----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.18, 0.48, 0.75) * 0.55;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basSavane(tt);

      // ocre dans les fonds, elle prend le bleu du ciel au milieu
      vec3 col = fondEau(vec3(0.23, 0.21, 0.15), vec3(0.42, 0.38, 0.26), vec3(0.72, 0.60, 0.38), lum, bas, yw, 0.36);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.4);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas), 0.58 * smoothstep(0.42, 0.95, yw));
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.24, 0.20, 0.12), vec3(1.0, 0.86, 0.56), 0.14);

      // les roseaux, au premier plan : des brins qui plient, des epis
      if (yw < 0.24) {
        float vent = sin(horloge() * 1.1 + u * 9.0) * (0.35 + 0.5 * u_chain);
        float rx = (u - flow) * 120.0 + vent * yw * yw * 26.0;
        float id = floor(rx);
        float h = hash(vec2(id, 61.0));
        float haut = (0.06 + 0.17 * fract(h * 131.0)) * smoothstep(0.35, 0.70, noise1(id * 0.07, 14.0));
        float dx = abs(fract(rx) - 0.5 - (fract(h * 257.0) - 0.5) * 0.4);
        if (yw < haut) {
          float brin = smoothstep(0.17 * (1.0 - 0.75 * yw / haut), 0.02, dx);
          float epi = step(0.55, h) * smoothstep(0.20, 0.13, dx) * step(haut * 0.72, yw) * step(yw, haut * 0.93);
          vec3 c = mix(mix(vec3(0.22, 0.25, 0.10), vec3(0.58, 0.56, 0.24), yw / haut), vec3(0.40, 0.24, 0.13), epi);
          col = mix(col, c * lum, max(brin, epi) * 0.95);
        }
      }
      return col;
    }

    // --- devant le bateau : la poussiere ----------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float force = max(meteo(tt, 0.18, 0.48, 0.75) * 0.80, 0.30 * u_chain * (1.0 - nightK(tt)));
      return poussiere(col, P, horizon, force, 0.24, vec3(0.92, 0.66, 0.40) * eclairage(tt, NUIT));
    }
