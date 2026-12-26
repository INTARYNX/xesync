// NOM : Banquise arctique
// =====================================================================
// decors/06-banquise.glsl
//
// Un mur de glacier au loin, des montagnes de neige, des icebergs
// anguleux poses sur la ligne d'eau, des igloos, un inukshuk et une
// station. Sur l'eau noire, des plaques de glace derivent. La nuit,
// l'aurore.
//
// La chaine : les icebergs se soulevent, l'aurore s'allume.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol de la banquise : la bande la plus proche, presque plate.
    #define SOL(x) (horizon + 0.006 + (noise(vec2((x) * 6.0, 3.0)) - 0.5) * 0.004)

    // Un igloo : un dome, une entree.
    float iglooBanquise(vec2 p) {
      vec2 d = vec2(p.x / 0.40, (p.y - 0.05) / 0.52);
      float dome = softEdge(1.0 - dot(d, d), 0.035) * softEdge(p.y, 0.035);
      vec2 e = p - vec2(0.36, 0.0);
      float entree = softEdge(0.16 - abs(e.x), 0.035) * softEdge(0.22 - e.y, 0.035);
      return max(dome, entree);
    }

    // Un inukshuk : des pierres empilees, deux jambes, deux bras, une tete.
    float inukshukBanquise(vec2 p) {
      float jambes = softEdge(0.09 - abs(abs(p.x) - 0.16), 0.03) * softEdge(0.46 - p.y, 0.03);
      float corps = softEdge(0.24 - abs(p.x), 0.03) * softEdge(p.y - 0.44, 0.03) * softEdge(0.74 - p.y, 0.03);
      float bras = softEdge(0.44 - abs(p.x), 0.03) * softEdge(p.y - 0.66, 0.03) * softEdge(0.84 - p.y, 0.03);
      float tete = softEdge(0.13 - abs(p.x), 0.03) * softEdge(p.y - 0.82, 0.03) * softEdge(1.04 - p.y, 0.03);
      return max(max(jambes, corps), max(bras, tete));
    }

    // Une station : une caisse sur pilotis, un mat.
    float stationBanquise(vec2 p) {
      float caisse = softEdge(0.40 - abs(p.x), 0.035) * softEdge(p.y - 0.24, 0.035) * softEdge(0.62 - p.y, 0.035);
      float pilotis = softEdge(0.035 - abs(abs(p.x) - 0.30), 0.03) * softEdge(0.26 - p.y, 0.035);
      float mat = softEdge(0.025 - abs(p.x - 0.22), 0.03) * softEdge(p.y - 0.60, 0.03) * softEdge(1.10 - p.y, 0.03);
      return max(max(caisse, pilotis), mat);
    }

    #define BATIMENT(p, k) ((k) < 0.45 ? iglooBanquise(p) : ((k) < 0.75 ? inukshukBanquise(p) : stationBanquise(p)))

    // La crete d'un iceberg : des blocs anguleux, separes par de l'eau.
    float creteIceberg(float sc, float freq, float phase) {
      float x = sc * freq + phase;
      float id = floor(x);
      float f = abs(fract(x) - 0.5) * 2.0;
      float haut = 0.35 + 0.65 * hash(vec2(id, phase + 1.0));
      float bloc = max(0.0, 1.0 - f * (1.2 + 0.8 * hash(vec2(id, phase + 2.0))));
      return max(0.0, bloc * haut - 0.10);
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.35, 0.38, 0.66), vec3(0.30, 0.52, 0.78),
                          vec3(0.22, 0.20, 0.50), vec3(0.01, 0.03, 0.10));
      vec3 milieu = cielMilieu(tt, vec3(0.95, 0.70, 0.78), vec3(0.70, 0.84, 0.92),
                               vec3(0.85, 0.45, 0.62), vec3(0.04, 0.10, 0.20));
      vec3 bas = cielBas(tt, vec3(1.00, 0.86, 0.80), vec3(0.92, 0.96, 0.96),
                         vec3(1.00, 0.72, 0.62), vec3(0.10, 0.24, 0.30));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      col = soleil(col, P, horizon, tt, 0.055, vec3(1.0, 0.66, 0.52), vec3(1.0, 0.98, 0.94));
      col = etoiles(col, P, sy, tt, 0.9);
      col = lune(col, P, tt, 0.030);

      // l'aurore, chaque nuit : la chaine l'allume
      float aurore = smoothstep(0.70, 0.78, tt) * (1.0 - smoothstep(0.88, 0.95, tt)) *
                     (0.60 + 0.90 * u_chain);
      if (aurore > 0.01) col += aurora(P.x, y - horizon, tt) * aurore * 0.65;

      // un ciel de petit temps : de longs nuages bas
      float n = nuages(u, sy, flow, 1.8, 0.50);
      vec3 cNuage = mix(vec3(0.96, 0.97, 0.98), vec3(0.16, 0.22, 0.32), nuit);
      col = mix(col, cNuage, n * 0.45);

      // le mur du glacier, au loin
      {
        float sc = u - flow * 0.008;
        float crete = horizon + 0.055 + (noise(vec2(sc * 14.0, 2.0)) - 0.5) * 0.016;
        if (y < crete) {
          vec3 c = mix(vec3(0.78, 0.88, 0.96), vec3(0.62, 0.76, 0.90),
                       clamp((crete - y) / 0.05, 0.0, 1.0));
          // les crevasse : des lignes verticales, sombres
          c *= 0.92 + 0.08 * step(0.5, fract(sc * 60.0 + noise(vec2(sc * 20.0, 5.0))));
          col = mix(c, c * vec3(0.22, 0.30, 0.46), nuit);
        }
      }

      // des montagnes de neige
      {
        float sc = u - flow * 0.014;
        float crete = horizon + 0.045 + (peakProfile(sc * 11.0 + 2.0, u_sharp) +
                       noise(vec2(sc * 8.0, 1.0)) * 0.5 - 0.25) * 0.050 * (1.0 + u_chain * 0.5);
        if (y < crete) {
          vec3 c = mix(vec3(0.90, 0.94, 0.98), vec3(0.70, 0.80, 0.92),
                       clamp((crete - y) / 0.08, 0.0, 1.0));
          col = mix(c, c * vec3(0.22, 0.30, 0.46), nuit);
        }
      }

      // les icebergs, poses sur l'eau
      {
        float sc = u - flow * 0.024;
        float crete = horizon + 0.004 + creteIceberg(sc, 5.0, 0.3) * 0.115 * (1.0 + u_chain * 0.5);
        if (y < crete) {
          vec3 c = mix(vec3(0.96, 0.98, 1.00), vec3(0.66, 0.84, 0.94),
                       clamp((crete - y) / 0.09, 0.0, 1.0));
          // le bleu de la glace, dans les creux
          c = mix(c, vec3(0.50, 0.74, 0.90), smoothstep(0.55, 0.8, noise(vec2(sc * 30.0, y * 60.0))) * 0.5);
          col = mix(c, c * vec3(0.24, 0.32, 0.48), nuit);
        }
      }

      // la banquise : de la neige, des igloos, un inukshuk, une station
      float scBanc = u - flow * 0.034;
      float creteBanc = SOL(scBanc);
      if (y < creteBanc) {
        vec3 c = mix(vec3(0.94, 0.96, 0.99), vec3(0.82, 0.88, 0.94),
                     clamp((creteBanc - y) / 0.01, 0.0, 1.0));
        col = mix(c, c * vec3(0.24, 0.32, 0.48), nuit);
      }
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scBanc, 5.0, 0.34, 0.042, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.45 ? vec3(0.74, 0.82, 0.90) :
                 (hKind < 0.75 ? vec3(0.34, 0.36, 0.40) : vec3(0.80, 0.26, 0.20));
        c = mix(c, c * vec3(0.30, 0.34, 0.48), nuit);
        col = mix(col, c, hCover);
      }

      // la brume froide, sur la ligne d'eau
      vec3 brume = mix(bas, vec3(0.96, 0.98, 1.00), 0.3);
      col = mix(col, brume, smoothstep(horizon + 0.05, horizon, y) * 0.40);
      return col;
    }

    // --- l'eau : la mer arctique -----------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // presque noire, un peu verte
      vec3 proche = mix(vec3(0.03, 0.09, 0.14), vec3(0.01, 0.03, 0.06), nuit);
      vec3 moyen = mix(vec3(0.07, 0.20, 0.26), vec3(0.03, 0.07, 0.12), nuit);
      vec3 loin = mix(vec3(0.50, 0.66, 0.74), vec3(0.10, 0.20, 0.26), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.14, 0.20, 0.22) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les plaques de glace : blanches, plates, plus serrees vers le large
      vec2 gq = vec2((u - flow * 0.7) * 9.0, yw * 14.0);
      vec2 id = floor(gq);
      vec2 f = fract(gq) - 0.5;
      vec2 pos = (vec2(hash(id + 1.3), hash(id + 4.1)) - 0.5) * 0.5;
      vec2 taille = vec2(0.30 + 0.22 * hash(id + 7.7), 0.10 + 0.10 * hash(id + 2.9));
      float plaque = softEdge(1.0 - length((f - pos) / taille), 0.18) * step(0.52, hash(id + 9.9));
      vec3 glace = mix(vec3(0.92, 0.96, 1.00), vec3(0.30, 0.38, 0.52), nuit);
      col = mix(col, glace, plaque * smoothstep(0.10, 0.45, yw) * 0.90);

      // le reflet de l'aurore, brise par les vagues
      float aurore = smoothstep(0.70, 0.78, tt) * (1.0 - smoothstep(0.88, 0.95, tt)) *
                     (0.60 + 0.90 * u_chain);
      if (aurore > 0.01) {
        col += aurora(P.x + (waves - 0.5) * 0.05, (horizon - y) * 1.3, tt) * aurore * 0.16 * (0.5 + waves);
      }

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.09) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.96, 0.88), f * 0.6);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.85, 0.90, 0.98), f * 0.35);
      }

      vec3 brume = mix(vec3(0.90, 0.95, 0.97), vec3(0.10, 0.20, 0.26), nuit);
      col = mix(col, brume, smoothstep(0.80, 1.0, yw) * 0.50);
      return col;
    }

    // --- devant le bateau : la neige, poussee par le vent ------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      vec2 g = vec2(P.x * 40.0 + u_time * 2.2, P.y * 40.0 + u_time * 1.1 + sin(P.x * 7.0) * 0.3);
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      vec2 pos = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.7;
      float flocon = smoothstep(0.11, 0.0, length((f - pos) * vec2(1.0, 1.8))) * step(0.78, hash(id));
      return mix(col, vec3(0.97, 0.98, 1.0), flocon * 0.60);
    }
