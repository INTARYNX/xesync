// NOM : Savane
// =====================================================================
// decors/10-savane.glsl
//
// Un ciel immense, un volcan a calotte de neige au loin, des collines
// dorees, des acacias en parasol, de hautes herbes, des girafes, des
// elephants et un baobab. Une riviere ocre, des roseaux au premier plan.
//
// La chaine : les herbes ondulent, la poussiere s'leve, le soleil grossit.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol de la rive : la bande la plus proche, presque plate.
    #define SOL(x) (horizon + 0.008 + (noise(vec2((x) * 5.0, 6.0)) - 0.5) * 0.004)

    // Une girafe : un corps, des pattes, un long cou, une tete.
    float girafeSavane(vec2 p) {
      float corps = softEdge(0.22 - abs(p.x + 0.05), 0.03) * softEdge(0.15 - abs(p.y - 0.64), 0.03);
      float pattes = softEdge(0.035 - abs(abs(p.x + 0.05) - 0.15), 0.025) * softEdge(0.52 - p.y, 0.03);
      float cou = softEdge(0.055 - abs(p.x - 0.17 - (p.y - 0.70) * 0.35), 0.03) *
                  softEdge(p.y - 0.66, 0.03) * softEdge(1.56 - p.y, 0.03);
      float tete = softEdge(0.10 - abs(p.x - 0.52), 0.03) * softEdge(0.05 - abs(p.y - 1.57), 0.03);
      return max(max(corps, pattes), max(cou, tete));
    }

    // Un elephant : un corps, des pattes, une tete, une trompe, une oreille.
    float elephantSavane(vec2 p) {
      float corps = softEdge(1.0 - length(vec2((p.x + 0.02) / 0.36, (p.y - 0.52) / 0.28)), 0.04);
      float pattes = softEdge(0.07 - abs(abs(p.x + 0.02) - 0.20), 0.03) * softEdge(0.40 - p.y, 0.03);
      float tete = softEdge(1.0 - length(vec2((p.x - 0.34) / 0.17, (p.y - 0.60) / 0.19)), 0.04);
      float trompe = softEdge(0.05 - abs(p.x - 0.50 - (0.62 - p.y) * 0.15), 0.03) *
                     softEdge(0.62 - p.y, 0.03) * softEdge(p.y - 0.18, 0.03);
      float oreille = softEdge(1.0 - length(vec2((p.x - 0.24) / 0.10, (p.y - 0.66) / 0.16)), 0.04);
      return max(max(max(corps, pattes), max(tete, trompe)), oreille);
    }

    // Un baobab : un tronc enorme, quelques branches, un feuillage rare.
    float baobabSavane(vec2 p) {
      float tronc = softEdge(0.22 - abs(p.x) + 0.05 * p.y, 0.035) * softEdge(0.80 - p.y, 0.035);
      float branches = softEdge(0.34 - abs(p.x), 0.035) * softEdge(0.06 - abs(p.y - 0.84), 0.03);
      float feuillage = softEdge(1.0 - length(vec2(p.x / 0.44, (p.y - 0.98) / 0.20)), 0.04);
      return max(max(tronc, branches), feuillage);
    }

    // Les animaux marchent : un petit pas, sur leur propre rythme.
    #define BATIMENT(p, k) ((k) < 0.40 ? girafeSavane(p + vec2(0.0, 0.02 * sin(u_time * 1.6 + (k) * 40.0))) : \
                          ((k) < 0.72 ? elephantSavane(p + vec2(0.0, 0.015 * sin(u_time * 1.1 + (k) * 40.0))) : baobabSavane(p)))

    // Un acacia : un tronc qui se divise en deux branches, un parasol plat.
    float troncAcacia(vec2 p, float h) {
      float largeur = h * mix(0.075, 0.04, clamp(p.y / (0.40 * h), 0.0, 1.0));
      float tronc = softEdge(largeur - abs(p.x), 0.004) * softEdge(0.46 * h - p.y, 0.004);
      float b1 = softEdge(0.026 * h - abs(p.x - (p.y - 0.40 * h) * 0.85), 0.004) *
                 softEdge(p.y - 0.38 * h, 0.004) * softEdge(0.74 * h - p.y, 0.004);
      float b2 = softEdge(0.026 * h - abs(p.x + (p.y - 0.40 * h) * 0.75), 0.004) *
                 softEdge(p.y - 0.38 * h, 0.004) * softEdge(0.74 * h - p.y, 0.004);
      return max(tronc, max(b1, b2)) * step(0.0, p.y);
    }

    float couronneAcacia(vec2 p, float h) {
      vec2 q = vec2(p.x / (0.62 * h), (p.y - 0.78 * h) / (0.13 * h));
      return softEdge(1.0 - dot(q, q), 0.12);
    }

    #define FORME_TRONC(p, h, k) troncAcacia((p), (h))
    #define FORME(p, h, k) couronneAcacia((p), (h))

    // Le volcan : un dome large, une calotte de neige.
    float creteVolcan(float sc) {
      float f = fract(sc * 0.4) - 0.5;
      return pow(max(0.0, 1.0 - abs(f) * 9.0), 0.8);
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.40, 0.40, 0.62), vec3(0.42, 0.60, 0.84),
                          vec3(0.30, 0.16, 0.36), vec3(0.03, 0.03, 0.12));
      vec3 milieu = cielMilieu(tt, vec3(1.00, 0.72, 0.52), vec3(0.86, 0.86, 0.74),
                               vec3(0.98, 0.40, 0.24), vec3(0.12, 0.08, 0.22));
      vec3 bas = cielBas(tt, vec3(1.00, 0.84, 0.56), vec3(0.98, 0.90, 0.68),
                         vec3(1.00, 0.66, 0.26), vec3(0.26, 0.16, 0.26));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      // un soleil enorme, qui grossit avec la chaine
      col = soleil(col, P, horizon, tt, 0.100 + 0.030 * u_chain, vec3(1.0, 0.56, 0.22), vec3(1.0, 0.97, 0.86));
      col = etoiles(col, P, sy, tt, 1.0);
      col = lune(col, P, tt, 0.034);

      // de grands nuages plats, tres haut
      float n = nuages(u, sy, flow, 1.5, 0.58);
      vec3 cNuage = mix(vec3(1.0, 0.96, 0.90), vec3(0.22, 0.18, 0.28), nuit);
      col = mix(col, cNuage, n * 0.40);

      // le volcan, au loin
      float scV = u - flow * 0.005;
      float creteV = horizon + 0.020 + creteVolcan(scV) * 0.150;
      if (y < creteV) {
        vec3 c = mix(vec3(0.56, 0.52, 0.62), vec3(0.44, 0.42, 0.54),
                     clamp((creteV - y) / 0.14, 0.0, 1.0));
        float f = fract(scV * 0.4) - 0.5;
        float limite = horizon + 0.138 + 0.010 * sin(f * 160.0);
        c = mix(c, vec3(0.97, 0.97, 1.00), smoothstep(limite - 0.004, limite + 0.004, y) * 0.95);
        col = mix(c, c * vec3(0.24, 0.24, 0.44), nuit);
      }

      // des collines dorees
      {
        float sc = u - flow * 0.014;
        float crete = horizon + 0.040 + (peakProfile(sc * 8.0 + 1.0, 0.0) +
                       noise(vec2(sc * 7.0, 2.0)) * 0.5 - 0.25) * 0.022 * (1.0 + u_chain * 0.6);
        if (y < crete) {
          vec3 c = mix(vec3(0.78, 0.64, 0.36), vec3(0.62, 0.48, 0.28),
                       clamp((crete - y) / 0.05, 0.0, 1.0));
          col = mix(c, c * vec3(0.24, 0.24, 0.42), nuit);
        }
      }

      // la rive : de hautes herbes, des acacias, des animaux
      float scRive = u - flow * 0.034;
      // les herbes ondulent : la chaine les fait bouger davantage
      float herbes = noise(vec2(scRive * 110.0 + sin(u_time * 1.5 + scRive * 30.0) * (0.5 + 1.2 * u_chain), 1.0));
      float creteRive = SOL(scRive) + herbes * 0.010;
      if (y < creteRive) {
        vec3 c = mix(vec3(0.84, 0.70, 0.34), vec3(0.62, 0.50, 0.26),
                     clamp((creteRive - y) / 0.02, 0.0, 1.0));
        c *= 0.90 + 0.10 * step(0.5, fract(scRive * 400.0 + y * 200.0));
        col = mix(c, c * vec3(0.24, 0.24, 0.42), nuit);
      }
      RANGEE_MASQUE(scRive, 9.0, 0.40, 0.080, aspect, u, y, vec3(0.24, 0.18, 0.14), vec3(0.06, 0.05, 0.07), SOL, FORME_TRONC)
      RANGEE_MASQUE(scRive, 9.0, 0.40, 0.080, aspect, u, y, vec3(0.30, 0.36, 0.16), vec3(0.07, 0.08, 0.09), SOL, FORME)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scRive, 5.0, 0.42, 0.046, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.72 ? vec3(0.20, 0.16, 0.14) : vec3(0.42, 0.32, 0.24);
        c = mix(c, c * vec3(0.26, 0.26, 0.44), nuit);
        col = mix(col, c, hCover);
      }

      // la chaleur au ras de l'horizon
      vec3 chaud = mix(bas, vec3(1.0, 0.88, 0.62), 0.3);
      col = mix(col, chaud, smoothstep(horizon + 0.06, horizon, y) * 0.32 * (1.0 - nuit));
      return col;
    }

    // --- l'eau : la riviere ----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // ocre, chaude, doree vers la rive
      vec3 proche = mix(vec3(0.20, 0.16, 0.10), vec3(0.05, 0.04, 0.07), nuit);
      vec3 moyen = mix(vec3(0.40, 0.31, 0.18), vec3(0.10, 0.08, 0.12), nuit);
      vec3 loin = mix(vec3(0.84, 0.66, 0.38), vec3(0.20, 0.14, 0.20), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir du volcan
      float ry = horizon + (horizon - y) * 1.4 + (waves - 0.5) * 0.03;
      float creteV = horizon + 0.020 + creteVolcan(u - flow * 0.005) * 0.150;
      if (ry < creteV) {
        vec3 c = vec3(0.44, 0.42, 0.54);
        c = mix(c, vec3(0.97, 0.97, 1.00), smoothstep(horizon + 0.134, horizon + 0.142, ry) * 0.9);
        c = mix(c, c * vec3(0.24, 0.24, 0.44), nuit);
        base = mix(base, c, 0.55 * smoothstep(0.2, 1.0, yw));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.28, 0.22, 0.12) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les eclats de l'eau
      vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.85, glintH) * glintTw * depth;
      col += mix(vec3(1.0, 0.94, 0.74), vec3(0.85, 0.88, 1.0), nuit) * sparkle * 0.8;

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.16) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.90, 0.66), f * 0.75);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.86, 0.90, 0.98), f * 0.35);
      }

      // les roseaux, au premier plan : des brins fins, de hauteurs inegales
      float rx = (u - flow * 0.9) * 260.0;
      float rid = floor(rx);
      float rdx = abs(fract(rx) - 0.5);
      float rh = 0.05 + 0.13 * hash(vec2(rid, 61.0));
      float brin = smoothstep(0.30, 0.12, rdx) * smoothstep(rh, rh * 0.55, yw) *
                   step(0.62, hash(vec2(rid, 67.0)));
      col = mix(col, mix(vec3(0.34, 0.38, 0.16), vec3(0.07, 0.08, 0.08), nuit), brin * 0.85);

      vec3 brume = mix(vec3(0.96, 0.82, 0.56), vec3(0.16, 0.12, 0.20), nuit);
      col = mix(col, brume, smoothstep(0.78, 1.0, yw) * 0.50);
      return col;
    }

    // --- devant le bateau : la poussiere ----------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float nuit = nightK(dayPhase());
      float v = fbm(vec2(P.x * 3.0 - u_time * 0.4, P.y * 15.0 + 5.0));
      float voile = smoothstep(0.52, 0.85, v) * smoothstep(horizon + 0.10, horizon - 0.02, y);
      col = mix(col, vec3(0.96, 0.76, 0.44), voile * (0.20 + 0.28 * u_chain) * (1.0 - nuit * 0.7));
      return col;
    }
