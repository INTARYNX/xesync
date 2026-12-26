// NOM : Riviere des quatre saisons
// SAISONS
// =====================================================================
// decors/11-quatre-saisons.glsl
//
// La riviere d'origine, redessinee avec le detail des autres decors : les
// memes collines rondes, les memes moulins, les memes villages, le meme
// ciel chaud, et une vraie campagne qui change avec la saison.
//
// L'app dit la saison au shader : les couleurs de la terre (u_ridgeFar,
// u_ridgeNear, u_tree, voir costume.js) et u_saison, la part de chacune.
// Entre deux saisons (app/decors.js), les couleurs se melangent ; la pluie,
// la neige, les petales et les arbres s'effacent, puis ceux de la saison
// suivante arrivent : voir nette().
//
// Printemps : vergers en fleurs, herbe tendre, colza.
//             Averse et arc-en-ciel. La nuit, des etoiles filantes.
// Ete       : bles murs, arbres pleins.
//             Orage lourd et court. La nuit, la Voie lactee, les lucioles.
// Automne   : bois roux, labours, brume.
//             Le vent emporte les feuilles. Au soir, les oies passent.
// Hiver     : champs blancs, arbres nus, toits enneiges.
//             La neige. La nuit, l'aurore.
// Chaine    : les collines respirent, les moulins et la vie s'animent.
// =====================================================================

    // La part de chaque saison (x printemps, y ete, z automne, w hiver).
    // Leur somme fait 1.
    uniform vec4 u_saison;
    vec4 saisons() { return u_saison; }

    // 1 au coeur d'une saison, 0 a mi-chemin entre deux.
    float nette(vec4 s) {
      return clamp(max(max(s.x, s.y), max(s.z, s.w)) * 2.0 - 1.0, 0.0, 1.0);
    }
    vec3 selon(vec4 s, vec3 printemps, vec3 ete, vec3 automne, vec3 hiver) {
      return printemps * s.x + ete * s.y + automne * s.z + hiver * s.w;
    }

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.009 + (sin((x) * 22.0 + 2.0) + noise1((x) * 9.0, 2.0) * 0.5) * 0.005)

    // Une ferme, une eglise de village, un moulin dont les ailes tournent.
    float fermeSaisons(vec2 p) {
      float mur = softEdge(0.36 - abs(p.x), 0.035) * softEdge(0.44 - p.y, 0.035);
      float toit = softEdge(1.20 * (0.80 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.42, 0.035);
      float chem = softEdge(0.05 - abs(p.x - 0.20), 0.025) * softEdge(0.86 - p.y, 0.03) * step(0.4, p.y);
      return max(max(mur, toit), chem);
    }
    float egliseSaisons(vec2 p) {
      float nef = softEdge(0.34 - abs(p.x - 0.06), 0.035) * softEdge(0.42 - p.y, 0.035);
      float toit = softEdge(1.45 * (0.70 - p.y) - abs(p.x - 0.06), 0.035) * softEdge(p.y - 0.40, 0.035);
      float x = abs(p.x + 0.28);
      float tour = softEdge(0.13 - x, 0.035) * softEdge(0.90 - p.y, 0.035);
      return max(max(nef, toit), max(tour, softEdge(0.30 * (1.42 - p.y) - x, 0.035) * softEdge(p.y - 0.88, 0.035)));
    }
    // Les ailes : quatre voiles sur une croix, un nombre entier de tours.
    vec2 ailes(vec2 p, float k) {
      vec2 q = p - vec2(0.0, 1.02);
      float a = u_time / 300.0 * TAU * 30.0 + k * 40.0;
      float ca = cos(a), sa = sin(a);
      q = vec2(ca * q.x + sa * q.y, ca * q.y - sa * q.x);
      if (abs(q.y) > abs(q.x)) q = vec2(q.y, -q.x);
      q *= sign(q.x);
      float bras = softEdge(0.020 - abs(q.y), 0.018) * softEdge(0.66 - q.x, 0.02);
      float toile = softEdge(0.060 - abs(q.y - 0.065), 0.018) * softEdge(0.24 - abs(q.x - 0.41), 0.02);
      return vec2(bras, toile);
    }
    float moulinSaisons(vec2 p, float k) {
      float x = abs(p.x);
      float tour = softEdge(0.25 - 0.11 * p.y - x, 0.03) * softEdge(0.98 - p.y, 0.03);
      float cape = softEdge(0.17 - length(vec2(x, max(p.y - 0.98, 0.0) * 0.9)), 0.03) * step(0.94, p.y);
      vec2 a = ailes(p, k);
      return max(max(tour, cape), max(a.x, a.y));
    }
    #define BATIMENT(p, k) ((k) < 0.52 ? fermeSaisons(p) : ((k) < 0.68 ? egliseSaisons(p) : moulinSaisons((p), (k))))

    // Un arbre feuillu : tronc, branches, couronne. L'hiver, il ne reste
    // que les branches, soulignees de neige. Des sapins s'y
    // melent en ete et en hiver, quand la couleur du feuillage leur va.
    vec3 arbreSaisons(vec2 p, float h, float k) {
      bool hiver = u_saison.w > 0.5;
      if (k > (hiver ? 0.45 : (u_saison.y > 0.5 ? 0.72 : 2.0))) return sapin(p, h * 1.05);
      p.x *= fract(k * 7.0) < 0.5 ? 1.0 : -1.0;
      vec2 q = p / h;
      float tronc = softEdge(0.040 - 0.018 * q.y - abs(q.x - 0.03 * q.y), 0.012) * step(q.y, hiver ? 0.92 : 0.60);
      if (hiver) {
        // des fourches qui montent : la meme branche, repetee plus haut
        float x = abs(q.x - 0.03 * q.y);
        float b = 0.0, n = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          float portee = 0.33 - 0.07 * fi;
          float d = q.y - (0.30 + 0.19 * fi) - x * (0.95 + 0.25 * fi);
          float la = step(x, portee);
          b = max(b, softEdge(0.017 * (1.15 - x / portee) - abs(d), 0.010) * la);
          n = max(n, softEdge(0.012 - abs(d - 0.020), 0.010) * la);
        }
        return vec3(max(tronc, b), 0.0, n);
      }
      vec2 a = q - vec2(0.02, 0.72), b = q - vec2(-0.21, 0.56), c = q - vec2(0.23, 0.58);
      float m = max(1.0 - dot(a, a) / 0.075, max(1.0 - dot(b, b) / 0.036, 1.0 - dot(c, c) / 0.034));
      if (m < -0.4) return vec3(tronc, 0.0, 0.0);
      float feuilles = noise(q * 15.0 + k * 50.0);
      float cour = softEdge(m + (feuilles - 0.5) * 0.55, 0.14);
      return vec3(tronc, cour, cour * smoothstep(0.30, 0.95, feuilles * 0.7 + (q.y - q.x * 0.4 - 0.45) * 1.3));
    }
    #define FORME(p, h, k) arbreSaisons((p), (h), (k))

    // La crete d'une colline.
    float colline(float sc, float base, float amp, float freq, float rang) {
      return base + (peakProfile(sc * freq + rang * 1.3, u_sharp * 0.5) + noise1(sc * 8.0, rang) - 0.5) * amp * (1.0 + u_chain * 0.5);
    }

    // Les champs d'une colline : des parcelles, leurs sillons, des haies.
    vec3 champs(float sc, float hy, float prof, float grain, vec4 s, bool miroir) {
      vec2 g = vec2(sc * grain + hy * grain * 0.9, hy * grain * 3.1 - sc * grain * 0.12);
      vec2 id = floor(g), f = fract(g);
      float h = hash(id + 41.0);
      vec3 pre = selon(s, vec3(0.50, 0.70, 0.33), vec3(0.42, 0.59, 0.28), vec3(0.60, 0.54, 0.29), vec3(0.88, 0.92, 0.98));
      vec3 culture = selon(s, vec3(0.93, 0.83, 0.32), vec3(0.91, 0.74, 0.36), vec3(0.50, 0.34, 0.25), vec3(0.95, 0.97, 1.00));
      vec3 verger = selon(s, vec3(0.93, 0.70, 0.77), vec3(0.58, 0.66, 0.32), vec3(0.80, 0.47, 0.22), vec3(0.80, 0.86, 0.95));
      vec3 c = h < 0.46 ? pre : (h < 0.76 ? culture : verger);
      c *= 0.93 + 0.12 * smoothstep(0.2, 0.6, abs(fract(g.x * 5.0 + h * 9.0) - 0.5) * 2.0) * step(0.46, h);
      // la haie, entre deux parcelles : des buissons
      float haie = min(min(f.x, 1.0 - f.x) * 1.6, min(f.y, 1.0 - f.y) * 0.75);
      if (haie < 0.12 && !miroir) {
        vec3 cHaie = selon(s, vec3(0.27, 0.45, 0.22), vec3(0.20, 0.37, 0.18), vec3(0.62, 0.30, 0.14), vec3(0.60, 0.67, 0.79));
        c = mix(c, cHaie, (1.0 - 0.45 * s.w) * smoothstep(0.085, 0.045, haie + (noise1(sc * grain * 14.0, 3.0) - 0.5) * 0.07));
      }
      return c * mix(1.06, 0.88, smoothstep(0.0, 0.05, prof));
    }

    // La crete du fond : au-dessus, c'est le ciel.
    #define CRETE(U) (horizon + colline((U) - flow * 0.009, 0.160, 0.027, 9.0, 1.0))

    // c0 : la hauteur de CRETE. miroir : le reflet dans l'eau, ou les
    // haies et les feuillages, trop fins et brouilles, ne sont pas peints.
    // Du plus proche au plus lointain : ce qu'une colline cache n'est pas
    // calcule.
    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas, vec4 s, float c0, bool miroir) {
      float hy = y - horizon;
      float s0 = u - flow * 0.009, s1 = u - flow * 0.014, s2 = u - flow * 0.020, s3 = u - flow * 0.027;
      float c3 = horizon + colline(s3, 0.036, 0.013, 21.0, 4.0);
      float c2 = 0.0, c1 = 0.0;
      if (y > c3 - 0.002) {
        c2 = horizon + colline(s2, 0.074, 0.017, 17.0, 3.0);
        if (y > c2 - 0.002) c1 = horizon + colline(s1, 0.116, 0.021, 13.0, 2.0);
      }
      float devant = max(c2, c3);

      // au loin : deux chaines dans la brume, a la couleur de la saison
      if (y < c0 + 0.002 && y > max(c1, devant) - 0.002) {
        vec3 c = u_ridgeFar * mix(0.90, 1.05, versants(s0, c0 - y, 20.0));
        col = mix(col, mix(c * lum, bas, 0.34 + 0.25 * smoothstep(0.16, 0.06, hy)), bord(c0 - y));
      }
      if (y < c1 + 0.002 && y > devant - 0.002) {
        vec3 c = mix(u_ridgeFar, u_ridgeNear, 0.34) * mix(0.88, 1.06, versants(s1, c1 - y, 26.0));
        float bois = smoothstep(0.52, 0.60, noise(vec2(s1 * 46.0 + hy * 60.0, hy * 64.0 - s1 * 30.0)));
        c = mix(c, mix(u_ridgeFar, u_tree, 0.62), bois * 0.34);
        col = mix(col, mix(c * lum, bas, 0.20 + 0.22 * smoothstep(0.12, 0.03, hy)), bord(c1 - y));
      }
      // les collines cultivees, et les bois sur leurs cretes
      vec3 boisO = selon(s, vec3(0.26, 0.43, 0.23), vec3(0.16, 0.33, 0.17), vec3(0.58, 0.25, 0.12), vec3(0.32, 0.38, 0.48));
      vec3 boisC = selon(s, vec3(0.52, 0.68, 0.36), vec3(0.32, 0.51, 0.24), vec3(0.92, 0.56, 0.20), vec3(0.88, 0.92, 0.98));
      if (y < c2 + 0.010 && y > c3 - 0.002) {
        float lisiere = smoothstep(0.42, 0.56, noise1(s2 * 13.0, 9.0));
        float t2 = c2 + lisiere * (0.003 + 0.006 * noise1(s2 * 210.0, 6.0));
        if (y < t2 + 0.002) {
          float touffe = miroir || lisiere <= 0.0 ? 0.5 : noise(vec2(s2 * 150.0, hy * 210.0));
          vec3 c = mix(champs(s2, hy, c2 - y, 24.0, s, miroir), mix(boisO, boisC, touffe), lisiere * smoothstep(0.012, 0.008, c2 - y));
          col = mix(col, mix(c * lum, bas, 0.12 + 0.16 * smoothstep(0.08, 0.02, hy)), bord(t2 - y));
        }
      }
      if (y < c3 + 0.012) {
        float lisiere = smoothstep(0.46, 0.60, noise1(s3 * 11.0, 12.0));
        float t3 = c3 + lisiere * (0.004 + 0.007 * noise1(s3 * 170.0, 7.0));
        if (y < t3 + 0.002) {
          float touffe = miroir || lisiere <= 0.0 ? 0.5 : noise(vec2(s3 * 125.0, hy * 180.0));
          vec3 c = mix(champs(s3, hy, c3 - y, 17.0, s, miroir), mix(boisO, boisC, touffe), lisiere * smoothstep(0.016, 0.011, c3 - y));
          col = mix(col, c * lum, bord(t3 - y));
        }
      }
      return col;
    }

    // Le ciel d'origine, chaud, que chaque saison tire un peu a elle.
    vec3 basSaisons(float tt, vec4 s) {
      vec3 jour = selon(s, vec3(0.98, 0.90, 0.88), vec3(0.93, 0.93, 0.85), vec3(0.99, 0.88, 0.72), vec3(0.89, 0.93, 0.98));
      vec3 soir = selon(s, vec3(1.00, 0.68, 0.52), vec3(1.00, 0.66, 0.34), vec3(1.00, 0.60, 0.30), vec3(1.00, 0.70, 0.62));
      return couleurHeure(tt, vec3(1.00, 0.81, 0.62), jour, soir, vec3(0.25, 0.19, 0.37));
    }
    const vec3 NUIT = vec3(0.29, 0.28, 0.48);

    // Le mauvais temps de chaque saison : son heure et sa force.
    float tempsSaisons(float tt, vec4 s) {
      float n = nette(s);
      if (s.x > 0.5) return n * meteo(tt, 0.24, 0.44, 0.75);
      if (s.y > 0.5) return n * meteo(tt, 0.26, 0.42, 0.60);
      if (s.z > 0.5) return n * meteo(tt, 0.16, 0.50, 0.75);
      return n * meteo(tt, 0.12, 0.48, 0.75);
    }
    float auroreHiver(float tt, vec4 s) {
      return s.w * smoothstep(0.69, 0.77, tt) * (1.0 - smoothstep(0.88, 0.94, tt)) * (0.55 + 0.80 * u_chain);
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      vec4 s = saisons();
      float tt = dayPhase();
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basSaisons(tt, s);
      float lampes = lampesK(tt);
      gCouvert = tempsSaisons(tt, s) * (s.x * 0.55 + s.y * 0.85 + s.z * 0.50 + s.w * 0.85);
      vec3 col = bas;

      float c0 = CRETE(u);
      if (y > c0 - 0.002) {
        vec3 hautJ = selon(s, vec3(0.38, 0.62, 0.90), vec3(0.20, 0.50, 0.86), vec3(0.36, 0.55, 0.80), vec3(0.48, 0.64, 0.84));
        vec3 milieuJ = selon(s, vec3(0.74, 0.86, 0.95), vec3(0.58, 0.80, 0.94), vec3(0.80, 0.84, 0.86), vec3(0.76, 0.85, 0.94));
        vec3 haut = couleurHeure(tt, vec3(0.58, 0.42, 0.66), hautJ, vec3(0.44, 0.22, 0.50), vec3(0.05, 0.05, 0.18));
        vec3 milieu = couleurHeure(tt, vec3(1.00, 0.64, 0.54), milieuJ, vec3(1.00, 0.42, 0.34), vec3(0.13, 0.10, 0.27));
        col = cielDegrade(haut, milieu, bas, sy);
        if (s.y > 0.5) col = voieLactee(col, P, sy, tt, vec3(0.66, 0.66, 1.00), 0.90 * nette(s));
        col = etoiles(col, P, sy, tt, 0.9);
        if (s.x + s.z > 0.5) col = filantes(col, P, horizon, tt, 0.40);
        col = soleil(col, P, horizon, tt, 0.060, vec3(1.0, 0.58, 0.32), vec3(1.0, 0.95, 0.80));
        col = lune(col, P, tt, 0.032 + 0.010 * s.z, 0.16);
        float a = auroreHiver(tt, s);
        if (a > 0.01) col += aurora(P.x, y - horizon, tt) * a * 0.62;
        float n = nuages(u, sy, flow, 2.5, 0.50);
        col = mix(col, teinteNuage(tt, vec3(1.0, 0.97, 0.95), bas, vec3(0.21, 0.19, 0.35)), n * 0.65);
        col = couvrir(col, sy, selon(s, vec3(0.72, 0.76, 0.82), vec3(0.46, 0.50, 0.58), vec3(0.80, 0.74, 0.68), vec3(0.80, 0.84, 0.90)) * lum);

        // l'automne, les oies s'en vont, en V, du soir a la nuit
        if (s.z > 0.5 && tt > 0.42 && tt < 0.62) {
          float k = (tt - 0.42) / 0.20;
          vec2 vol = vec2(0.5 + (k - 0.5) * (aspect + 0.6), horizon + 0.27 + 0.02 * sin(k * 9.0));
          vec2 d = P - vol;
          if (d.x < 0.02 && d.x > -0.14 && abs(d.y) < 0.09) {
            // la case du V : une oie tous les 0.021
            float rang = clamp(floor(-d.x / 0.021 + 0.5), 0.0, 5.0);
            vec2 p = vec2(d.x + rang * 0.021, abs(d.y - 0.004) - rang * 0.0115);
            float bat = sin(TAU * (u_time / 300.0 * 420.0 + rang * 0.17));
            float corps = softEdge(0.0065 - abs(p.x) - abs(p.y) * 4.0, 0.0010);
            float aile = softEdge(0.0011 - abs(p.x + 0.001), 0.0008) * step(abs(p.y - 0.004 * bat), 0.0050);
            col = mix(col, vec3(0.20, 0.13, 0.20) * mix(1.0, 0.5, nightK(tt)), max(corps, aile) * 0.9 * nette(s));
          }
        }
      }
      if (y < c0 + 0.002) col = relief(col, u, y, horizon, flow, lum, bas, s, c0, false);

      // la berge : de l'herbe ou de la neige, le village, les arbres
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        vec3 hautB = selon(s, vec3(0.56, 0.76, 0.34), vec3(0.52, 0.66, 0.30), vec3(0.70, 0.55, 0.28), vec3(0.97, 0.98, 1.00));
        vec3 basB = selon(s, vec3(0.27, 0.42, 0.21), vec3(0.24, 0.36, 0.18), vec3(0.36, 0.24, 0.16), vec3(0.58, 0.67, 0.80));
        col = mix(col, mix(hautB, basB, clamp((rive - y) / 0.011, 0.0, 1.0)) * lum, bord(rive - y));
      }
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.48, 0.033, aspect, u, y)
      if (hCover > 0.0) {
        vec3 tuile = mix(vec3(0.66, 0.32, 0.23), vec3(0.95, 0.97, 1.00), s.w);
        vec3 ardoise = mix(vec3(0.33, 0.36, 0.44), vec3(0.95, 0.97, 1.00), s.w);
        vec3 c;
        if (hKind < 0.52) c = facade(hP, hKind < 0.28 ? vec3(0.95, 0.90, 0.80) : vec3(0.83, 0.62, 0.45), tuile, 0.43, lum, lampes);
        else if (hKind < 0.68) c = facade(hP, vec3(0.90, 0.87, 0.81), ardoise, hP.x < -0.14 ? 0.89 : 0.41, lum, lampes);
        else {
          vec2 a = ailes(hP, hKind);
          c = mix(vec3(0.93, 0.88, 0.79), vec3(0.45, 0.30, 0.24), step(0.97, hP.y)) * (1.0 - 0.18 * softEdge(hP.x, 0.05)) * lum;
          c = mix(c, vec3(0.95, 0.97, 1.0) * lum, step(1.08, hP.y) * s.w);
          c = mix(c, mix(c * 0.4, vec3(1.0, 0.78, 0.42), lampes), fenetre(hP, vec2(0.0, 0.52), vec2(0.045, 0.07)));
          c = mix(c, vec3(0.97, 0.94, 0.87) * lum, a.y);
          c = mix(c, vec3(0.34, 0.22, 0.18) * lum, a.x);
        }
        col = mix(col, c, hCover);
      }
      vec3 part;
      ARBRES(sc, 15.0, 0.80, 0.074, 0.46, aspect, y, SOL, FORME)
      part *= smoothstep(0.0, 0.25, nette(s));
      if (part.x + part.y + part.z > 0.0) {
        vec3 feuilleO = selon(s, vec3(0.86, 0.50, 0.62), vec3(0.17, 0.36, 0.17), vec3(0.66, 0.24, 0.10), vec3(0.09, 0.20, 0.21));
        vec3 feuilleC = selon(s, vec3(1.00, 0.85, 0.89), vec3(0.43, 0.61, 0.25), vec3(0.98, 0.62, 0.20), vec3(0.93, 0.96, 1.00));
        col = mix(col, vec3(0.30, 0.21, 0.18) * lum, part.x);
        col = mix(col, mix(feuilleO, feuilleC, part.z) * lum, max(part.y, part.z * s.w));
      }

      // la brume, plus epaisse en automne
      float brume = smoothstep(horizon + 0.03 + 0.05 * s.z, horizon, y) * (0.16 + 0.22 * s.z);
      col = mix(col, bas, brume);
      return col + balayage(u);
    }

    // --- l'eau : la riviere ----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      vec4 s = saisons();
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = tempsSaisons(tt, s) * (s.x * 0.55 + s.y * 0.85 + s.z * 0.50 + s.w * 0.85);
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basSaisons(tt, s);

      vec3 proche = selon(s, vec3(0.20, 0.27, 0.44), vec3(0.06, 0.24, 0.34), vec3(0.20, 0.20, 0.27), vec3(0.13, 0.22, 0.35));
      vec3 moyen = selon(s, vec3(0.42, 0.50, 0.68), vec3(0.16, 0.44, 0.52), vec3(0.40, 0.37, 0.41), vec3(0.32, 0.45, 0.60));
      vec3 loin = selon(s, vec3(0.74, 0.70, 0.78), vec3(0.44, 0.64, 0.62), vec3(0.72, 0.56, 0.43), vec3(0.68, 0.77, 0.87));
      vec3 col = fondEau(proche, moyen, loin, lum, bas, yw, 0.40);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.35);
      if (m.y < horizon + 0.23) {
        float c0 = CRETE(m.x);
        if (m.y < c0 + 0.002) col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas, s, c0, true), 0.62 * smoothstep(0.40, 0.95, yw));
      }
      float a = auroreHiver(tt, s);
      if (a > 0.01) col += aurora(P.x + (waves - 0.5) * 0.12, (horizon - y) * 1.15, tt) * a * 0.20 * (0.4 + waves);
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.20, 0.18, 0.21), vec3(1.0, 0.90, 0.74), 0.12);

      // ce qui flotte : petales, feuilles mortes, eclats de glace. En
      // nappes, et presque rien dans le couloir du bateau et de la carpe.
      if (s.y < 0.5) {
        vec2 g = vec2((u - flow) * 46.0, yw * 32.0 + (waves - 0.5));
        vec2 id = floor(g);
        float h = hash(id + 17.0);
        float yc = (id.y + 0.5) / 32.0;
        float nappe = smoothstep(0.48, 0.70, noise(vec2(id.x * 0.11, yc * 7.0 + 40.0)));
        float libre = 1.0 - 0.80 * smoothstep(0.42, 0.50, yc) * (1.0 - smoothstep(0.70, 0.76, yc));
        if (h < (0.03 + 0.36 * nappe) * libre * nette(s)) {
          vec2 f = fract(g) - 0.5 - (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * 0.45;
          float r = length(f * vec2(1.0, 1.5));
          vec3 c = selon(s, vec3(1.00, 0.80, 0.86), vec3(0.0), mix(vec3(0.72, 0.26, 0.10), vec3(0.96, 0.66, 0.22), fract(h * 71.0)), vec3(0.90, 0.95, 1.00));
          col = mix(col, c * lum, smoothstep(0.27, 0.12, r) * 0.85);
        }
      }
      return col;
    }

    // --- devant le bateau : le temps de la saison --------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      vec4 s = saisons();
      float tt = dayPhase();
      float force = tempsSaisons(tt, s);
      if (s.w > 0.5) {
        if (force <= 0.01) return col;
        return neige(col, P, force, vec2(-0.045, -0.050), 1.20, vec3(0.97, 0.98, 1.0) * eclairage(tt, NUIT));
      }
      if (s.x > 0.5) {
        col = arcEnCiel(col, P, horizon, tt, meteo(tt, 0.28, 0.50, 0.75) * nette(s));
        return pluie(col, P, horizon, force * 0.75, 0.15, 0.90, 7.0, vec3(0.88, 0.92, 0.98));
      }
      if (s.y > 0.5) {
        // les lucioles, comme dans la scene d'origine, et l'orage
        float lucioles = smoothstep(0.47, 0.55, tt) * (1.0 - smoothstep(0.80, 0.90, tt)) * nette(s);
        if (lucioles > 0.01 && y < 0.80) {
          float tf = u_time / 300.0;
          col += (motes(vec2(P.x - flow * 0.034, P.y), 8.0, 100.0, 0.0, 0.17 + 0.15 * u_chain, tf) * 0.90 +
                  motes(vec2(P.x - flow * 0.020, P.y), 14.0, 84.0, 31.0, 0.14 + 0.12 * u_chain, tf) * 0.60) *
                 lucioles * smoothstep(0.80, 0.55, y);
        }
        return pluie(col, P, horizon, force, 0.08, 1.30, 9.0, vec3(0.84, 0.90, 0.96));
      }
      // l'automne : les feuilles que le vent emporte
      float t = horloge();
      float vent = max(force, 0.6 * u_chain);
      for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float d = 7.0 + 6.0 * fi;
        vec2 q = vec2(P.x * d - t * (0.80 - 0.15 * fi) + fi * 31.0, P.y * d + t * (0.36 - 0.06 * fi));
        q.y += 0.32 * sin(q.x * 1.4 + t * 0.4);
        float h = hash(floor(q) + 8.8);
        if (h < (0.04 + 0.21 * vent) * nette(s)) {
          vec2 f = fract(q) - 0.5 - (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * 0.5;
          float a = t * (1.1 + fract(h * 71.0)) + h * 50.0;
          float ca = cos(a), sa = sin(a);
          f = vec2(ca * f.x + sa * f.y, (ca * f.y - sa * f.x) * (1.3 + 0.9 * sin(a * 1.7)));
          // une feuille : une amande, et sa nervure
          float feuille = softEdge(0.074 + 0.022 * fi - abs(f.x) - f.y * f.y * 9.0 * 0.5 - abs(f.y) * 0.9, 0.018);
          vec3 c = mix(vec3(0.76, 0.25, 0.09), vec3(0.98, 0.70, 0.22), fract(h * 41.0));
          c = mix(c, c * 0.80, smoothstep(0.012, 0.003, abs(f.y)));
          col = mix(col, c * eclairage(tt, NUIT), feuille * 0.95);
        }
      }
      return col;
    }
