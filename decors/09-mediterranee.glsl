// NOM : Cote mediterraneenne
// =====================================================================
// decors/09-mediterranee.glsl
//
// Des montagnes bleues au loin, une colline en terrasses, des cypres,
// des maisons blanches, ocre et roses, un campanile, une villa. Une mer
// profonde, tres bleue, qui etincelle. Le jour, des mouettes.
//
// La chaine : la mer se creuse, les terrasses se soulevent.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol du rivage : la bande la plus proche.
    #define SOL(x) (horizon + 0.010 + (peakProfile((x) * 26.0 + 0.5, 0.0) + \
                    noise(vec2((x) * 8.0, 9.0)) * 0.5 - 0.25) * 0.007)

    // Une maison : un mur, un toit de tuiles.
    float maisonMed(vec2 p) {
      float mur = softEdge(0.34 - abs(p.x), 0.035) * softEdge(0.56 - p.y, 0.035);
      float toitHW = 0.44 * (0.80 - p.y) / 0.24;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.54, 0.035) * softEdge(0.80 - p.y, 0.035);
      return max(mur, toit);
    }

    // Un campanile : un fut, un toit a quatre pans, une croix.
    float campanileMed(vec2 p) {
      float fut = softEdge(0.15 - abs(p.x), 0.035) * softEdge(1.05 - p.y, 0.035);
      float toitHW = 0.20 * (1.32 - p.y) / 0.27;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 1.03, 0.035) * softEdge(1.32 - p.y, 0.035);
      float croix = max(softEdge(0.02 - abs(p.x), 0.02) * softEdge(p.y - 1.30, 0.02) * softEdge(1.46 - p.y, 0.02),
                        softEdge(0.07 - abs(p.x), 0.02) * softEdge(0.02 - abs(p.y - 1.40), 0.02));
      return max(max(fut, toit), croix);
    }

    // Une villa : une maison, et une tour carree.
    float villaMed(vec2 p) {
      float mur = softEdge(0.40 - abs(p.x), 0.035) * softEdge(0.46 - p.y, 0.035);
      float toitHW = 0.48 * (0.66 - p.y) / 0.20;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.44, 0.035) * softEdge(0.66 - p.y, 0.035);
      vec2 t = p - vec2(-0.22, 0.0);
      float tour = softEdge(0.13 - abs(t.x), 0.035) * softEdge(0.92 - t.y, 0.035);
      float toitTour = softEdge(0.18 * (1.14 - t.y) / 0.22 - abs(t.x), 0.035) *
                       softEdge(t.y - 0.90, 0.035) * softEdge(1.14 - t.y, 0.035);
      return max(max(mur, toit), max(tour, toitTour));
    }

    #define BATIMENT(p, k) ((k) < 0.58 ? maisonMed(p) : ((k) < 0.78 ? campanileMed(p) : villaMed(p)))

    // Un cypres : une fusee etroite.
    #define ARBRE(d, h, k) ((h) * sqrt(max(0.0, 1.0 - pow((d) / (0.5 * 0.30 * (h)), 2.0))))

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.40, 0.44, 0.72), vec3(0.18, 0.46, 0.88),
                          vec3(0.28, 0.20, 0.50), vec3(0.02, 0.04, 0.15));
      vec3 milieu = cielMilieu(tt, vec3(1.00, 0.76, 0.66), vec3(0.58, 0.78, 0.96),
                               vec3(1.00, 0.52, 0.40), vec3(0.08, 0.11, 0.28));
      vec3 bas = cielBas(tt, vec3(1.00, 0.88, 0.64), vec3(0.92, 0.92, 0.88),
                         vec3(1.00, 0.72, 0.40), vec3(0.18, 0.18, 0.34));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      col = soleil(col, P, horizon, tt, 0.068, vec3(1.0, 0.62, 0.36), vec3(1.0, 0.98, 0.90));
      col = etoiles(col, P, sy, tt, 0.9);
      col = lune(col, P, tt, 0.032);

      // de petits nuages blancs, loin
      float n = nuages(u, sy, flow, 3.2, 0.60);
      vec3 cNuage = mix(vec3(1.0, 0.99, 0.97), vec3(0.22, 0.24, 0.38), nuit);
      col = mix(col, cNuage, n * 0.55);

      // les montagnes bleues, au loin
      {
        float sc = u - flow * 0.008;
        float crete = horizon + 0.085 + (peakProfile(sc * 9.0 + 0.4, u_sharp) +
                       noise(vec2(sc * 8.0, 4.0)) * 0.5 - 0.25) * 0.055 * (1.0 + u_chain * 0.6);
        if (y < crete) {
          vec3 c = mix(vec3(0.52, 0.60, 0.82), vec3(0.40, 0.50, 0.74),
                       clamp((crete - y) / 0.10, 0.0, 1.0));
          col = mix(c, c * vec3(0.22, 0.26, 0.46), nuit);
        }
      }

      // la colline en terrasses : des rangs de vigne, horizontaux
      {
        float sc = u - flow * 0.016;
        float crete = horizon + 0.050 + (peakProfile(sc * 12.0 + 2.0, 0.0) +
                       noise(vec2(sc * 8.0, 6.0)) * 0.5 - 0.25) * 0.036 * (1.0 + u_chain * 0.6);
        if (y < crete) {
          vec3 c = mix(vec3(0.36, 0.54, 0.30), vec3(0.26, 0.42, 0.26),
                       clamp((crete - y) / 0.08, 0.0, 1.0));
          float rang = step(0.5, fract((y - horizon) * 190.0 + sc * 3.0));
          c *= 0.90 + 0.10 * rang;
          col = mix(c, c * vec3(0.22, 0.28, 0.44), nuit);
        }
      }

      // le rivage : des rochers, des cypres, des maisons
      float scRive = u - flow * 0.034;
      float creteRive = SOL(scRive);
      if (y < creteRive) {
        vec3 c = mix(vec3(0.62, 0.56, 0.46), vec3(0.46, 0.42, 0.36),
                     clamp((creteRive - y) / 0.02, 0.0, 1.0));
        col = mix(c, c * vec3(0.24, 0.28, 0.44), nuit);
      }
      RANGEE(scRive, 18.0, 0.45, 0.075, aspect, u, y, vec3(0.10, 0.24, 0.16), vec3(0.03, 0.07, 0.08), SOL, ARBRE)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scRive, 5.0, 0.55, 0.034, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.58 ? (hKind < 0.22 ? vec3(0.96, 0.94, 0.90) :
                                (hKind < 0.42 ? vec3(0.92, 0.74, 0.46) : vec3(0.90, 0.62, 0.56))) :
                 (hKind < 0.78 ? vec3(0.88, 0.80, 0.66) : vec3(0.97, 0.95, 0.92));
        c = mix(c, c * vec3(0.28, 0.30, 0.46), nuit);
        col = mix(col, c, hCover);
      }

      // la brume de chaleur, sur la ligne d'eau
      vec3 chaud = mix(bas, vec3(1.0, 0.96, 0.88), 0.25);
      col = mix(col, chaud, smoothstep(horizon + 0.05, horizon, y) * 0.32 * (1.0 - nuit));
      return col;
    }

    // --- l'eau : la mer --------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // profonde, tres bleue, plus claire vers le rivage
      vec3 proche = mix(vec3(0.03, 0.16, 0.34), vec3(0.01, 0.05, 0.13), nuit);
      vec3 moyen = mix(vec3(0.07, 0.32, 0.58), vec3(0.03, 0.10, 0.22), nuit);
      vec3 loin = mix(vec3(0.38, 0.66, 0.82), vec3(0.10, 0.20, 0.32), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // la chaine creuse la mer
      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.26, 0.34, 0.40) * crest * mix(0.3, 1.0, depth) *
                 (1.0 - nuit * 0.6) * (1.0 + u_chain * 0.9);

      // le soleil fait etinceler la mer
      vec2 glintG = vec2((u - flow) * 90.0, yw * 70.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.22, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.78, glintH) * glintTw * depth;
      col += mix(vec3(1.0, 0.99, 0.94), vec3(0.85, 0.92, 1.0), nuit) * sparkle * 1.0;

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.14) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.96, 0.84), f * 0.75);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.07) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.88, 0.94, 1.0), f * 0.40);
      }

      // l'ecume, au bord
      float ecume = smoothstep(0.93, 1.0, yw + 0.02 * sin((u - flow * 0.5) * 40.0 + u_time * 0.8));
      col = mix(col, vec3(0.98, 1.0, 1.0), ecume * 0.50 * (1.0 - nuit * 0.5));
      return col;
    }

    // --- devant le bateau : les mouettes ----------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      // un vol de mouettes traverse le ciel, le jour
      if (tt > 0.20 && tt < 0.45) {
        float bt = (tt - 0.20) / 0.25;
        vec2 vol = vec2(0.5 + (bt - 0.5) * 2.6, horizon + 0.26 + 0.02 * sin(bt * 11.0));
        float masque = 0.0;
        for (int i = 0; i < 5; i++) {
          float fi = float(i);
          float rang = floor((fi + 1.0) / 2.0);
          float cote = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
          vec2 p = vol + vec2(-0.024 * rang, 0.013 * rang * cote);
          float battement = sin(TAU * (u_time / 300.0 * 500.0 + fi * 0.23));
          float aile = 0.002 + 0.004 * battement;
          float d = min(sdSegment(P, p, p + vec2(-0.009, aile)), sdSegment(P, p, p + vec2(0.009, aile)));
          masque = max(masque, smoothstep(0.0020, 0.0008, d));
        }
        col = mix(col, vec3(0.97, 0.97, 0.95), masque * 0.85);
      }
      return col;
    }
