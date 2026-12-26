// NOM : Lagune tropicale
// =====================================================================
// decors/03-lagune.glsl
//
// Une ile volcanique au loin, des collines vertes, une plage de sable
// blanc, des palmiers et des cases a toit de chaume. Une eau turquoise,
// claire, avec des patates de corail sombre.
//
// La chaine : l'ile fume, les collines se soulevent, l'eau s'agite.
// =====================================================================

    // --- la terre --------------------------------------------------------

    // Le sol de la plage : la bande la plus proche, presque plate.
    #define SOL(x) (horizon + 0.007 + (noise(vec2((x) * 7.0, 2.0)) - 0.5) * 0.005)

    // Une case : un mur bas, un toit de chaume qui descend bas.
    float caseLagune(vec2 p) {
      float mur = softEdge(0.34 - abs(p.x), 0.035) * softEdge(0.34 - p.y, 0.035);
      float toitHW = 0.50 * (1.00 - p.y) / 0.66;
      float toit = softEdge(toitHW - abs(p.x), 0.035) *
                   softEdge(p.y - 0.34, 0.035) * softEdge(1.00 - p.y, 0.035);
      return max(mur, toit);
    }

    // Une case ronde : un dome de chaume.
    float domeLagune(vec2 p) {
      vec2 d = vec2(p.x / 0.44, (p.y - 0.10) / 0.62);
      return softEdge(1.0 - dot(d, d), 0.035) * softEdge(p.y, 0.035);
    }

    // Une barque tiree au sec : une coque, un mat, une voile ferlee.
    float barqueLagune(vec2 p) {
      vec2 q = p - vec2(0.0, 0.10);
      float coque = softEdge(0.48 - abs(q.x), 0.035) *
                    softEdge(0.10 - abs(q.y + 0.45 * q.x * q.x), 0.035);
      float mat = softEdge(0.025 - abs(q.x), 0.03) * softEdge(0.95 - q.y, 0.035) *
                  softEdge(q.y, 0.035);
      float voile = softEdge(0.05 * (0.95 - q.y) / 0.80 + 0.01 - abs(q.x - 0.06), 0.03) *
                    softEdge(q.y - 0.20, 0.035) * softEdge(0.95 - q.y, 0.035);
      return max(max(coque, mat), voile);
    }

    #define BATIMENT(p, k) ((k) < 0.45 ? caseLagune(p) : ((k) < 0.75 ? domeLagune(p) : barqueLagune(p)))

    // Un palmier : un tronc qui s'ecarte, un parasol de palmes festonne.
    float troncPalmier(vec2 p, float h) {
      float k = clamp(p.y / h, 0.0, 1.0);
      float cx = 0.12 * h * k * k;
      float largeur = h * mix(0.055, 0.030, k);
      return softEdge(largeur - abs(p.x - cx), 0.004) * softEdge(0.80 * h - p.y, 0.004) * step(0.0, p.y);
    }

    float palmesPalmier(vec2 p, float h) {
      vec2 q = vec2(p.x - 0.12 * h, p.y - 0.80 * h);
      vec2 e = vec2(q.x / (0.42 * h), q.y / (0.17 * h));
      float feston = 0.80 + 0.20 * cos(atan(q.y, q.x) * 7.0);
      return softEdge(feston - length(e), 0.12);
    }

    #define FORME_TRONC(p, h, k) troncPalmier((p), (h))
    #define FORME(p, h, k) palmesPalmier((p), (h))

    // L'ile volcanique : un cone, un cratere, de la fumee.
    float creteIle(float sc) {
      float f = sc * 1.5;
      float id = floor(f);
      float x = abs(fract(f) - 0.5) * 2.0;
      float c = pow(max(0.0, 1.0 - x * 1.25), 1.5);
      float haut = 0.55 + 0.45 * hash(vec2(id, 21.0));
      return max(0.0, c * haut - 0.035 * smoothstep(0.10, 0.0, x) * haut);
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);

      vec3 haut = cielHaut(tt, vec3(0.30, 0.52, 0.80), vec3(0.14, 0.48, 0.90),
                          vec3(0.30, 0.24, 0.55), vec3(0.02, 0.05, 0.16));
      vec3 milieu = cielMilieu(tt, vec3(0.98, 0.72, 0.70), vec3(0.42, 0.78, 0.96),
                               vec3(0.98, 0.52, 0.45), vec3(0.06, 0.14, 0.30));
      vec3 bas = cielBas(tt, vec3(1.00, 0.86, 0.66), vec3(0.74, 0.95, 0.95),
                         vec3(1.00, 0.76, 0.50), vec3(0.12, 0.28, 0.38));
      vec3 col = cielDegrade(haut, milieu, bas, sy);

      col = soleil(col, P, horizon, tt, 0.070, vec3(1.0, 0.66, 0.40), vec3(1.0, 0.98, 0.92));
      col = etoiles(col, P, sy, tt, 0.7);
      col = lune(col, P, tt, 0.032);

      // des nuages de beau temps, ronds et blancs
      float n = nuages(u, sy, flow, 3.0, 0.54);
      vec3 cNuage = mix(vec3(1.0, 1.0, 1.0), vec3(0.22, 0.28, 0.42), nuit);
      col = mix(col, cNuage, n * 0.75);

      // l'ile, au loin, et sa fumee
      float scIle = u - flow * 0.006;
      float ile = horizon + 0.015 + creteIle(scIle) * 0.170;
      if (y < ile) {
        vec3 c = mix(vec3(0.36, 0.52, 0.62), vec3(0.24, 0.40, 0.50),
                     clamp((ile - y) / 0.12, 0.0, 1.0));
        col = mix(c, c * vec3(0.22, 0.28, 0.44), nuit);
      }
      {
        // la fumee du cratere : un panache qui monte et s'etale
        float f = scIle * 1.5;
        float id = floor(f);
        float x = (fract(f) - 0.5);
        float haut = 0.55 + 0.45 * hash(vec2(id, 21.0));
        vec2 s = vec2(x * 4.0, (y - (horizon + 0.015 + (haut - 0.035) * 0.170)) / 0.170);
        float panache = smoothstep(0.16 + 0.5 * s.y, 0.0, abs(s.x + s.y * 0.35)) *
                        smoothstep(-0.02, 0.10, s.y) * smoothstep(1.1, 0.25, s.y);
        panache *= 0.55 + 0.45 * noise(vec2(s.x * 6.0 + id * 3.0, s.y * 5.0 - u_time * 0.25));
        col = mix(col, mix(vec3(0.92, 0.92, 0.94), vec3(0.20, 0.22, 0.32), nuit),
                  panache * (0.25 + 0.45 * u_chain));
      }

      // des collines vertes, derriere la plage
      {
        float sc = u - flow * 0.018;
        float crete = horizon + 0.045 + (peakProfile(sc * 15.0 + 1.0, 0.0) +
                       noise(vec2(sc * 9.0, 3.0)) * 0.5 - 0.25) * 0.030 * (1.0 + u_chain * 0.6);
        if (y < crete) {
          vec3 c = mix(vec3(0.20, 0.50, 0.30), vec3(0.12, 0.36, 0.26),
                       clamp((crete - y) / 0.06, 0.0, 1.0));
          col = mix(c, c * vec3(0.22, 0.30, 0.44), nuit);
        }
      }

      // la plage : du sable blanc, des palmiers, des cases
      float scPlage = u - flow * 0.034;
      float cretePlage = SOL(scPlage);
      if (y < cretePlage) {
        vec3 c = mix(vec3(0.96, 0.92, 0.78), vec3(0.84, 0.78, 0.62),
                     clamp((cretePlage - y) / 0.012, 0.0, 1.0));
        col = mix(c, c * vec3(0.26, 0.32, 0.46), nuit);
      }
      RANGEE_MASQUE(scPlage, 15.0, 0.85, 0.110, aspect, u, y, vec3(0.45, 0.36, 0.26), vec3(0.07, 0.07, 0.09), SOL, FORME_TRONC)
      RANGEE_MASQUE(scPlage, 15.0, 0.85, 0.110, aspect, u, y, vec3(0.20, 0.56, 0.24), vec3(0.04, 0.12, 0.14), SOL, FORME)
      float hCover = 0.0;
      float hKind = 0.0;
      HAMEAU(scPlage, 5.0, 0.38, 0.032, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c = hKind < 0.75 ? vec3(0.72, 0.58, 0.36) : vec3(0.86, 0.84, 0.80);
        c = mix(c, c * vec3(0.28, 0.32, 0.46), nuit);
        col = mix(col, c, hCover);
      }

      // la brume de chaleur, sur la ligne d'eau
      vec3 chaud = mix(bas, vec3(1.0, 1.0, 1.0), 0.25);
      col = mix(col, chaud, smoothstep(horizon + 0.04, horizon, y) * 0.30 * (1.0 - nuit));
      return col;
    }

    // --- l'eau : la lagune -----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float depth = 1.0 - yw;
      float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
      vec2 q = vec2((u - flow) * 4.0, yw * yScale);
      float waves = vaguesEau(q, flow);

      // turquoise, de plus en plus pale vers la plage
      vec3 proche = mix(vec3(0.03, 0.48, 0.60), vec3(0.02, 0.12, 0.22), nuit);
      vec3 moyen = mix(vec3(0.08, 0.68, 0.74), vec3(0.04, 0.20, 0.30), nuit);
      vec3 loin = mix(vec3(0.62, 0.94, 0.90), vec3(0.14, 0.34, 0.42), nuit);
      vec3 base = mix(proche, moyen, smoothstep(0.0, 0.6, yw));
      base = mix(base, loin, smoothstep(0.7, 1.0, yw));

      // les patates de corail : des taches sombres sous la surface
      float corail = smoothstep(0.52, 0.68, fbm(vec2((u - flow * 0.6) * 5.0, yw * 7.0 + 3.0)));
      base = mix(base, base * vec3(0.45, 0.55, 0.62), corail * smoothstep(0.15, 0.6, yw) * 0.55);

      // les bancs de sable : des taches claires
      float banc = smoothstep(0.62, 0.80, fbm(vec2((u - flow * 0.6) * 3.0 + 9.0, yw * 5.0)));
      base = mix(base, mix(base, vec3(0.85, 0.98, 0.92), 0.5), banc * smoothstep(0.5, 0.95, yw) * 0.6);

      float crest = pow(waves, mix(1.5, 3.5, depth));
      vec3 col = base + vec3(0.30, 0.36, 0.34) * crest * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.6) *
                 (1.0 + u_chain * 0.6);

      // le soleil fait etinceler l'eau
      vec2 glintG = vec2((u - flow) * 90.0, yw * 70.0);
      vec2 glintF = fract(glintG) - 0.5;
      float glintH = hash(floor(glintG) + 5.0);
      vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
      float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
      float sparkle = smoothstep(0.22, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                      step(0.80, glintH) * glintTw * depth;
      col += mix(vec3(1.0, 1.0, 0.95), vec3(0.85, 0.92, 1.0), nuit) * sparkle * 0.9;

      float h = sunHeightNow(tt);
      float visible = smoothstep(horizon + 0.12, horizon + 0.22, horizon + 0.05 + max(h, -0.3) * 0.40);
      if (visible > 0.01) {
        float f = refletAstre(P, yw, mod(0.30 + tt * 0.6, 1.0), 0.13) *
                  smoothstep(0.3, 0.7, waves) * visible;
        col = mix(col, vec3(1.0, 0.98, 0.90), f * 0.75);
      }
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float mv = smoothstep(0.40, 0.75, sin(mt * 3.14159265));
        float f = refletAstre(P, yw, moonPos(mt).x, 0.07) * smoothstep(0.3, 0.7, waves) * mv;
        col = mix(col, vec3(0.88, 0.94, 1.0), f * 0.40);
      }

      // l'ecume du ressac, tout pres de la plage
      float ecume = smoothstep(0.93, 1.0, yw + 0.02 * sin((u - flow * 0.5) * 40.0 + u_time * 0.8));
      col = mix(col, vec3(0.98, 1.0, 1.0), ecume * 0.55 * (1.0 - nuit * 0.5));
      return col;
    }

    // --- devant le bateau : rien, la lagune est claire -------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      return col;
    }
