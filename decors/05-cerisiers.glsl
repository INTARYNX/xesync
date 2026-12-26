// NOM : Riviere aux cerisiers
// =====================================================================
// decors/05-cerisiers.glsl
//
// Le mont Fuji au loin, avec sa calotte de neige ; des collines
// boisees ; sur la rive, des cerisiers en fleurs, un torii rouge, une
// pagode et une maison de the. Des petales tombent sur l'eau.
//
// La chaine : les cerisiers fleurissent davantage, les petales tombent
// plus dru.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol de la rive : la bande la plus proche.
    #define SOL(x) (horizon + 0.008 + (noise(vec2((x) * 8.0, 5.0)) - 0.5) * 0.005)

    // Un torii : deux poteaux, une barre haute, une barre basse.
    float toriiCerisiers(vec2 p) {
      float poteaux = softEdge(0.06 - abs(abs(p.x) - 0.36), 0.03) * softEdge(1.00 - p.y, 0.03);
      float haut = softEdge(0.54 - abs(p.x), 0.03) * softEdge(0.07 - abs(p.y - 1.00), 0.03);
      float bas = softEdge(0.44 - abs(p.x), 0.03) * softEdge(0.045 - abs(p.y - 0.80), 0.03);
      return max(max(poteaux, haut), bas);
    }

    // Une pagode : trois etages, chacun sous son toit, et une fleche.
    float pagodeCerisiers(vec2 p) {
      float c = 0.0;
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        vec2 q = p - vec2(0.0, fi * 0.42);
        float w = 0.34 - fi * 0.07;
        float mur = softEdge(w - abs(q.x), 0.03) * softEdge(0.30 - q.y, 0.03) * softEdge(q.y, 0.03);
        float toitHW = (w + 0.16) * (0.46 - q.y) / 0.18;
        float toit = softEdge(toitHW - abs(q.x), 0.03) *
                     softEdge(q.y - 0.28, 0.03) * softEdge(0.46 - q.y, 0.03);
        c = max(c, max(mur, toit));
      }
      float fleche = softEdge(0.03 - abs(p.x), 0.03) * softEdge(p.y - 1.26, 0.03) * softEdge(1.62 - p.y, 0.03);
      return max(c, fleche);
    }

    // Une maison de the : basse, sous un toit large.
    float maisonThe(vec2 p) {
      float mur = softEdge(0.40 - abs(p.x), 0.035) * softEdge(0.36 - p.y, 0.035);
      float toitHW = 0.56 * (0.72 - p.y) / 0.36;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.34, 0.035) * softEdge(0.72 - p.y, 0.035);
      return max(mur, toit);
    }

    #define BATIMENT(p, k) ((k) < 0.45 ? toriiCerisiers(p) : ((k) < 0.75 ? pagodeCerisiers(p) : maisonThe(p)))

    // Un cerisier : un tronc court, deux branches, une couronne en nuages.
    float troncCerisier(vec2 p, float h) {
      float largeur = h * mix(0.10, 0.055, clamp(p.y / (0.45 * h), 0.0, 1.0));
      float tronc = softEdge(largeur - abs(p.x), 0.004) * softEdge(0.50 * h - p.y, 0.004);
      float b1 = softEdge(0.030 * h - abs(p.x - (p.y - 0.42 * h) * 0.80), 0.004) *
                 softEdge(p.y - 0.40 * h, 0.004) * softEdge(0.66 * h - p.y, 0.004);
      float b2 = softEdge(0.030 * h - abs(p.x + (p.y - 0.42 * h) * 0.70), 0.004) *
                 softEdge(p.y - 0.40 * h, 0.004) * softEdge(0.66 * h - p.y, 0.004);
      return max(tronc, max(b1, b2)) * step(0.0, p.y);
    }

    float couronneCerisier(vec2 p, float h) {
      vec2 q = p - vec2(0.0, 0.70 * h);
      float c = softEdge(1.0 - length(vec2(q.x / (0.30 * h), q.y / (0.24 * h))), 0.07);
      c = max(c, softEdge(1.0 - length(vec2((q.x - 0.24 * h) / (0.24 * h), (q.y + 0.07 * h) / (0.17 * h))), 0.07));
      c = max(c, softEdge(1.0 - length(vec2((q.x + 0.24 * h) / (0.24 * h), (q.y + 0.07 * h) / (0.17 * h))), 0.07));
      c = max(c, softEdge(1.0 - length(vec2((q.x - 0.10 * h) / (0.22 * h), (q.y - 0.15 * h) / (0.15 * h))), 0.07));
      c = max(c, softEdge(1.0 - length(vec2((q.x + 0.12 * h) / (0.20 * h), (q.y - 0.13 * h) / (0.14 * h))), 0.07));
      return c;
    }

    #define FORME_TRONC(p, h, k) troncCerisier((p), (h))
    #define FORME(p, h, k) couronneCerisier((p), (h))

    // Le mont Fuji : un cone aux flancs legerement creux, un cratere.
    float creteFuji(float sc) {
      float f = fract(sc * 0.45) - 0.5;
      float cone = max(0.0, 1.0 - abs(f) * 14.0);
      return max(0.0, pow(cone, 1.25) - 0.05 * smoothstep(0.012, 0.0, abs(f)));
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.50, 0.45, 0.70), vec3(0.36, 0.58, 0.88),
                          vec3(0.30, 0.20, 0.48), vec3(0.03, 0.04, 0.14));
      vec3 milieu = cielMilieu(tt, vec3(1.00, 0.75, 0.75), vec3(0.80, 0.88, 0.95),
                               vec3(0.98, 0.45, 0.42), vec3(0.10, 0.10, 0.26));
      vec3 bas = cielBas(tt, vec3(1.00, 0.88, 0.78), vec3(0.99, 0.90, 0.90),
                         vec3(1.00, 0.70, 0.45), vec3(0.24, 0.18, 0.34));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      col = soleil(col, P, horizon, tt, 0.070, vec3(1.0, 0.60, 0.40), vec3(1.0, 0.97, 0.90));
      col = etoiles(col, P, sy, tt, 0.8);
      col = lune(col, P, tt, 0.034);

      // des nuages legers, effiles
      float n = nuages(u, sy, flow, 2.4, 0.55);
      vec3 cNuage = mix(vec3(1.0, 0.96, 0.96), vec3(0.24, 0.22, 0.36), nuit);
      col = mix(col, cNuage, n * 0.50);

      // le mont Fuji, tres loin
      float scF = u - flow * 0.004;
      float creteF = horizon + 0.020 + creteFuji(scF) * 0.215;
      if (y < creteF) {
        vec3 c = mix(vec3(0.38, 0.46, 0.64), vec3(0.28, 0.36, 0.54),
                     clamp((creteF - y) / 0.20, 0.0, 1.0));
        float f = fract(scF * 0.45) - 0.5;
        float limite = horizon + 0.165 + 0.012 * sin(f * 120.0) + 0.010 * noise(vec2(f * 60.0, 2.0));
        c = mix(c, vec3(0.97, 0.98, 1.00), smoothstep(limite - 0.004, limite + 0.004, y) * 0.95);
        col = mix(c, c * vec3(0.26, 0.28, 0.46), nuit);
      }

      // des collines boisees
      {
        float sc = u - flow * 0.016;
        float crete = horizon + 0.050 + (peakProfile(sc * 13.0 + 0.5, 0.0) +
                       noise(vec2(sc * 9.0, 6.0)) * 0.5 - 0.25) * 0.034 * (1.0 + u_chain * 0.6);
        if (y < crete) {
          vec3 c = mix(vec3(0.20, 0.34, 0.32), vec3(0.14, 0.26, 0.26),
                       clamp((crete - y) / 0.07, 0.0, 1.0));
          col = mix(c, c * vec3(0.24, 0.28, 0.44), nuit);
        }
      }

      // la rive : de l'herbe, des cerisiers, un torii, une pagode
      float scRive = u - flow * 0.034;
      float creteRive = SOL(scRive);
      if (y < creteRive) {
        vec3 c = mix(vec3(0.34, 0.46, 0.30), vec3(0.24, 0.36, 0.26),
                     clamp((creteRive - y) / 0.02, 0.0, 1.0));
        col = mix(c, c * vec3(0.26, 0.30, 0.44), nuit);
      }
      // la chaine fait fleurir : plus elle monte, plus les arbres sont couverts
      vec3 rose = mix(vec3(0.90, 0.66, 0.74), vec3(1.00, 0.74, 0.82), u_chain);
      RANGEE_MASQUE(scRive, 16.0, 0.50 + 0.35 * u_chain, 0.095, aspect, u, y, vec3(0.26, 0.18, 0.16), vec3(0.08, 0.06, 0.10), SOL, FORME_TRONC)
      RANGEE_MASQUE(scRive, 16.0, 0.50 + 0.35 * u_chain, 0.095, aspect, u, y, rose, vec3(0.30, 0.20, 0.34), SOL, FORME)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scRive, 5.0, 0.36, 0.034, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.45 ? vec3(0.80, 0.20, 0.14) :
                 (hKind < 0.75 ? vec3(0.40, 0.20, 0.18) : vec3(0.50, 0.36, 0.24));
        c = mix(c, c * vec3(0.30, 0.30, 0.46), nuit);
        col = mix(col, c, hCover);
      }

      // la brume du matin, sur la ligne d'eau
      vec3 brume = mix(bas, vec3(1.0, 0.96, 0.96), 0.3);
      col = mix(col, brume, smoothstep(horizon + 0.05, horizon, y) * 0.34 * (1.0 - nuit * 0.6));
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

      vec3 proche = mix(vec3(0.16, 0.26, 0.38), vec3(0.04, 0.06, 0.14), nuit);
      vec3 moyen = mix(vec3(0.34, 0.46, 0.60), vec3(0.08, 0.10, 0.22), nuit);
      vec3 loin = mix(vec3(0.80, 0.78, 0.84), vec3(0.20, 0.18, 0.32), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // le miroir du Fuji, retourne, brouille par les vagues
      float ry = horizon + (horizon - y) * 1.3 + (waves - 0.5) * 0.03;
      float creteF = horizon + 0.020 + creteFuji(u - flow * 0.004) * 0.215;
      if (ry < creteF) {
        vec3 c = vec3(0.32, 0.40, 0.58);
        c = mix(c, vec3(0.97, 0.98, 1.00), smoothstep(horizon + 0.160, horizon + 0.170, ry) * 0.9);
        c = mix(c, c * vec3(0.26, 0.28, 0.46), nuit);
        base = mix(base, c, 0.60 * smoothstep(0.15, 1.0, yw));
      }

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.20, 0.18, 0.20) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6);

      // les eclats de l'eau
      vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.88, glintH) * glintTw * depth;
      col += mix(vec3(1.0, 0.97, 0.95), vec3(0.85, 0.88, 1.0), nuit) * sparkle * 0.6;

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.11) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.95, 0.86), f * 0.6);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.06) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.88, 0.92, 1.0), f * 0.40);
      }

      vec3 brume = mix(vec3(0.92, 0.88, 0.90), vec3(0.16, 0.14, 0.26), nuit);
      col = mix(col, brume, smoothstep(0.78, 1.0, yw) * 0.45);
      return col;
    }

    // --- devant le bateau : les petales -----------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float nuit = nightK(dayPhase());
      vec2 g = vec2(P.x * 18.0 + P.y * 5.0 + u_time * 0.8, P.y * 18.0 + u_time * 0.6);
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      vec2 pos = (vec2(hash(id + 2.2), hash(id + 5.1)) - 0.5) * 0.6;
      float petale = smoothstep(0.16, 0.05, length((f - pos) * vec2(1.0, 1.7))) *
                     step(0.62 - 0.30 * u_chain, hash(id + 8.8));
      return mix(col, vec3(1.0, 0.72, 0.82), petale * 0.85 * (1.0 - nuit * 0.55));
    }
