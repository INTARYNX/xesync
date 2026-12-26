// NOM : Bayou
// =====================================================================
// decors/07-bayou.glsl
//
// Un marais du sud : une ligne d'arbres dans la brume, des cypres aux
// troncs evases et a la mousse pendante, des cabanes sur pilotis, un
// ponton, une eglise de bois. Une eau verte et lente, des nenuphars.
// Au soir, les lucioles.
//
// La chaine : les lucioles se multiplient, la brume se leve.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol de la rive, tout pres de l'eau.
    #define SOL(x) (horizon + 0.006 + (noise(vec2((x) * 6.0, 8.0)) - 0.5) * 0.004)
    // Le sol de la bande du milieu, un peu plus haut.
    #define SOL2(x) (horizon + 0.020 + (noise(vec2((x) * 5.0, 3.0)) - 0.5) * 0.006)

    // Une cabane sur pilotis, sous un toit a deux pans.
    float cabaneBayou(vec2 p) {
      float corps = softEdge(0.32 - abs(p.x), 0.03) * softEdge(p.y - 0.34, 0.03) * softEdge(0.80 - p.y, 0.03);
      float pilotis = softEdge(0.035 - abs(abs(p.x) - 0.22), 0.025) * softEdge(0.38 - p.y, 0.03);
      float toitHW = 0.46 * (1.16 - p.y) / 0.40;
      float toit = softEdge(toitHW - abs(p.x), 0.03) * softEdge(p.y - 0.76, 0.03);
      return max(max(corps, pilotis), toit);
    }

    // Un ponton : des planches sur des pieux, un poteau d'amarrage.
    float pontonBayou(vec2 p) {
      float planches = softEdge(0.50 - abs(p.x), 0.03) * softEdge(0.05 - abs(p.y - 0.30), 0.025);
      float pieux = softEdge(0.03 - abs(abs(p.x) - 0.38), 0.025) * softEdge(0.32 - p.y, 0.03);
      float poteau = softEdge(0.03 - abs(p.x - 0.42), 0.025) * softEdge(0.70 - p.y, 0.03);
      return max(max(planches, pieux), poteau);
    }

    // Une eglise de bois : une nef, un clocher a fleche.
    float egliseBayou(vec2 p) {
      float nef = softEdge(0.34 - abs(p.x), 0.03) * softEdge(0.46 - p.y, 0.03);
      float toitHW = 0.38 * (0.76 - p.y) / 0.30;
      float toit = softEdge(toitHW - abs(p.x), 0.03) * softEdge(p.y - 0.44, 0.03);
      vec2 t = p - vec2(-0.24, 0.0);
      float tour = softEdge(0.10 - abs(t.x), 0.03) * softEdge(0.96 - t.y, 0.03);
      float flecheHW = 0.10 * (1.36 - t.y) / 0.40;
      float fleche = softEdge(flecheHW - abs(t.x), 0.03) * softEdge(t.y - 0.94, 0.03);
      return max(max(nef, toit), max(tour, fleche));
    }

    #define BATIMENT(p, k) ((k) < 0.50 ? cabaneBayou(p) : ((k) < 0.80 ? pontonBayou(p) : egliseBayou(p)))

    // Un cypres : un tronc evase au pied, une couronne en boule aplatie,
    // des voiles de mousse qui pendent dessous.
    float troncCypres(vec2 p, float h) {
      float largeur = h * mix(0.17, 0.035, clamp(p.y / (0.32 * h), 0.0, 1.0));
      return softEdge(largeur - abs(p.x), 0.004) * softEdge(0.70 * h - p.y, 0.004) * step(0.0, p.y);
    }

    float couronneCypres(vec2 p, float h) {
      vec2 q = vec2(p.x / (0.40 * h), (p.y - 0.72 * h) / (0.24 * h));
      return softEdge(1.0 - dot(q, q), 0.10);
    }

    float mousseCypres(vec2 p, float h, float k) {
      float pas = 0.075 * h;
      float id = floor(p.x / pas);
      float langeur = (0.08 + 0.20 * hash(vec2(id, 5.0 + k * 37.0))) * h;
      return softEdge(0.020 * h - abs(fract(p.x / pas) - 0.5) * pas, 0.004) *
             softEdge(p.y - (0.62 * h - langeur), 0.006) * softEdge(0.66 * h - p.y, 0.006) *
             softEdge(0.36 * h - abs(p.x), 0.01);
    }

    #define FORME_TRONC(p, h, k) troncCypres((p), (h))
    #define FORME(p, h, k) couronneCypres((p), (h))
    #define FORME_MOUSSE(p, h, k) mousseCypres((p), (h), (k))

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.40, 0.42, 0.55), vec3(0.42, 0.58, 0.66),
                          vec3(0.24, 0.22, 0.40), vec3(0.02, 0.05, 0.08));
      vec3 milieu = cielMilieu(tt, vec3(0.95, 0.72, 0.60), vec3(0.80, 0.84, 0.70),
                               vec3(0.90, 0.50, 0.34), vec3(0.06, 0.12, 0.12));
      vec3 bas = cielBas(tt, vec3(1.00, 0.84, 0.62), vec3(0.92, 0.88, 0.66),
                         vec3(1.00, 0.70, 0.36), vec3(0.14, 0.22, 0.16));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      // un soleil voile, toujours un peu brumeux
      col = soleil(col, P, horizon, tt, 0.075, vec3(1.0, 0.70, 0.40), vec3(1.0, 0.96, 0.84));
      col = etoiles(col, P, sy, tt, 0.5);
      col = lune(col, P, tt, 0.032);

      float n = nuages(u, sy, flow, 1.7, 0.46);
      vec3 cNuage = mix(vec3(0.96, 0.94, 0.88), vec3(0.14, 0.18, 0.18), nuit);
      col = mix(col, cNuage, n * 0.55);

      // la ligne d'arbres du fond : une haie continue, dans la brume
      float scFond = u - flow * 0.008;
      float creteFond = horizon + 0.030 + noise(vec2(scFond * 45.0, 1.0)) * 0.018 +
                        noise(vec2(scFond * 12.0, 2.0)) * 0.014;
      if (y < creteFond) {
        vec3 c = mix(vec3(0.44, 0.58, 0.44), vec3(0.30, 0.44, 0.34),
                     clamp((creteFond - y) / 0.04, 0.0, 1.0));
        col = mix(c, c * vec3(0.22, 0.30, 0.30), nuit);
      }

      // les cypres du milieu
      float scMil = u - flow * 0.018;
      RANGEE_MASQUE(scMil, 9.0, 0.70, 0.085, aspect, u, y, vec3(0.30, 0.30, 0.26), vec3(0.06, 0.08, 0.08), SOL2, FORME_TRONC)
      RANGEE_MASQUE(scMil, 9.0, 0.70, 0.085, aspect, u, y, vec3(0.26, 0.42, 0.28), vec3(0.05, 0.10, 0.09), SOL2, FORME)

      // la rive : de la vase, de grands cypres, des cabanes
      float scRive = u - flow * 0.034;
      float creteRive = SOL(scRive);
      if (y < creteRive) {
        vec3 c = mix(vec3(0.20, 0.24, 0.14), vec3(0.14, 0.17, 0.10),
                     clamp((creteRive - y) / 0.015, 0.0, 1.0));
        col = mix(c, c * vec3(0.24, 0.30, 0.28), nuit);
      }
      RANGEE_MASQUE(scRive, 6.0, 0.50, 0.130, aspect, u, y, vec3(0.34, 0.28, 0.22), vec3(0.07, 0.07, 0.08), SOL, FORME_TRONC)
      RANGEE_MASQUE(scRive, 6.0, 0.50, 0.130, aspect, u, y, vec3(0.14, 0.30, 0.18), vec3(0.03, 0.07, 0.06), SOL, FORME)
      RANGEE_MASQUE(scRive, 6.0, 0.50, 0.130, aspect, u, y, vec3(0.46, 0.52, 0.42), vec3(0.09, 0.11, 0.11), SOL, FORME_MOUSSE)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scRive, 5.0, 0.36, 0.036, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.80 ? vec3(0.42, 0.32, 0.24) : vec3(0.88, 0.86, 0.80);
        c = mix(c, c * vec3(0.28, 0.32, 0.30), nuit);
        col = mix(col, c, hCover);
      }

      // la brume : des bancs qui flottent au ras de l'eau
      vec3 brume = mix(mix(bas, vec3(0.90, 0.90, 0.80), 0.4), vec3(0.08, 0.14, 0.12), nuit);
      float banc = smoothstep(0.42, 0.80, fbm(vec2(u * 3.0 + u_time * 0.04, (y - horizon) * 22.0 + 1.0)));
      col = mix(col, brume, banc * smoothstep(horizon + 0.10, horizon, y) * (0.55 - 0.20 * u_chain));
      col = mix(col, brume, smoothstep(horizon + 0.03, horizon, y) * 0.35);
      return col;
    }

    // --- l'eau : le bayou ------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // verte, trouble, presque immobile
      vec3 proche = mix(vec3(0.14, 0.20, 0.11), vec3(0.03, 0.05, 0.04), nuit);
      vec3 moyen = mix(vec3(0.26, 0.34, 0.17), vec3(0.05, 0.09, 0.07), nuit);
      vec3 loin = mix(vec3(0.52, 0.58, 0.38), vec3(0.10, 0.16, 0.12), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir de la ligne d'arbres du fond
      float ry = horizon + (horizon - y) * 1.6 + (waves - 0.5) * 0.02;
      float scFond = u - flow * 0.008;
      float creteFond = horizon + 0.030 + noise(vec2(scFond * 45.0, 1.0)) * 0.018 +
                        noise(vec2(scFond * 12.0, 2.0)) * 0.014;
      if (ry < creteFond) {
        vec3 c = mix(vec3(0.30, 0.44, 0.34), vec3(0.06, 0.10, 0.08), nuit);
        base = mix(base, c, 0.60 * smoothstep(0.2, 1.0, yw));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.16, 0.18, 0.10) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les nenuphars : des disques verts, parfois une fleur
      vec2 gq = vec2((u - flow * 0.8) * 14.0, yw * 22.0);
      vec2 id = floor(gq);
      vec2 f = fract(gq) - 0.5;
      vec2 pos = (vec2(hash(id + 1.3), hash(id + 4.1)) - 0.5) * 0.5;
      float disque = softEdge(0.30 - length((f - pos) * vec2(1.0, 1.6)), 0.06) * step(0.58, hash(id + 9.9));
      float visible = smoothstep(0.0, 0.30, yw) * (1.0 - smoothstep(0.55, 0.80, yw));
      vec3 vert = mix(vec3(0.26, 0.50, 0.20), vec3(0.05, 0.12, 0.08), nuit);
      col = mix(col, vert, disque * visible * 0.90);
      float fleur = smoothstep(0.10, 0.04, length((f - pos) * vec2(1.0, 1.6))) * step(0.86, hash(id + 3.3));
      col = mix(col, mix(vec3(0.98, 0.86, 0.90), vec3(0.40, 0.34, 0.40), nuit), fleur * visible * disque);

      // le reflet du soleil, puis celui de la lune
      float h = sunHeightNow(tt);
      float visible2 = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible2 > 0.01) {
        float fl = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.10) *
                   smoothstep(0.3, 0.7, waves) * visible2;
        col = mix(col, vec3(1.0, 0.92, 0.74), fl * 0.55);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float fl = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.85, 0.90, 0.92), fl * 0.30);
      }

      vec3 brume = mix(vec3(0.84, 0.84, 0.72), vec3(0.08, 0.14, 0.12), nuit);
      col = mix(col, brume, smoothstep(0.80, 1.0, yw) * 0.45);
      return col;
    }

    // --- devant le bateau : les lucioles, et la brume ---------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      // les lucioles : au soir et la nuit, plus nombreuses quand la chaine monte
      float lucioles = smoothstep(0.42, 0.52, tt) * (1.0 - smoothstep(0.94, 1.0, tt));
      if (lucioles > 0.01) {
        float tf = u_time / 300.0;
        float dens = 0.16 + 0.26 * u_chain;
        vec3 feu = motes(vec2(P.x - flow * 0.01, P.y), 8.0, 100.0, 0.0, dens, tf) * 0.90 +
                   motes(vec2(P.x - flow * 0.02, P.y), 14.0, 84.0, 31.0, dens * 0.8, tf) * 0.60;
        col += feu * lucioles * smoothstep(0.82, 0.50, y);
      }
      // un banc de brume, qui passe devant le bateau
      float banc = smoothstep(0.50, 0.85, fbm(vec2(u * 2.2 - u_time * 0.06, y * 9.0 + 4.0)));
      vec3 brume = mix(vec3(0.90, 0.90, 0.80), vec3(0.08, 0.14, 0.12), nuit);
      col = mix(col, brume, banc * smoothstep(0.55, 0.25, y) * 0.30 * (1.0 - 0.5 * u_chain));
      return col;
    }
