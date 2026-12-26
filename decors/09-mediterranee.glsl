// NOM : Cote mediterraneenne
// =====================================================================
// decors/09-mediterranee.glsl
//
// Des montagnes bleues, une colline en terrasses avec son village
// blanc, des cypres et des pins parasols, un campanile, une villa. Une
// mer profonde, tres bleue, des voiliers au large.
//
// Meteo : une ondee d'ete, legere, en plein soleil, avec son
//         arc-en-ciel. Les jours secs, un vol de mouettes.
// Nuit  : un feu d'artifice sur le village, et ses reflets.
// Chaine : la mer se creuse, le feu d'artifice s'emballe.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.009 + (sin((x) * 26.0 + 0.5) + noise1((x) * 8.0, 9.0) * 0.5) * 0.005)

    float maisonMed(vec2 p) {
      float mur = softEdge(0.34 - abs(p.x), 0.035) * softEdge(0.58 - p.y, 0.035);
      return max(mur, softEdge(1.70 * (0.80 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.55, 0.035));
    }
    float campanileMed(vec2 p) {
      float x = abs(p.x);
      float fut = softEdge(0.15 - x, 0.035) * softEdge(1.05 - p.y, 0.035);
      float toit = softEdge(0.76 * (1.32 - p.y) - x, 0.035) * softEdge(p.y - 1.03, 0.035);
      float croix = softEdge(0.018 - x, 0.018) * softEdge(p.y - 1.28, 0.02) * softEdge(1.46 - p.y, 0.02);
      return max(max(fut, toit), croix);
    }
    float villaMed(vec2 p) {
      float mur = softEdge(0.42 - abs(p.x), 0.035) * softEdge(0.46 - p.y, 0.035);
      float toit = softEdge(2.30 * (0.66 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.44, 0.035);
      float x = abs(p.x + 0.22);
      float tour = softEdge(0.13 - x, 0.035) * softEdge(0.92 - p.y, 0.035);
      return max(max(mur, toit), max(tour, softEdge(0.82 * (1.14 - p.y) - x, 0.035) * softEdge(p.y - 0.90, 0.035)));
    }
    #define BATIMENT(p, k) ((k) < 0.60 ? maisonMed(p) : ((k) < 0.78 ? campanileMed(p) : villaMed(p)))

    // Un cypres en fuseau, ou un pin parasol.
    vec3 arbreMed(vec2 p, float h, float k) {
      vec2 q = p / h;
      if (k < 0.62) {
        float w = 0.115 * sin(PI * clamp(pow(clamp(q.y, 0.0, 1.0), 0.62), 0.0, 1.0));
        float c = softEdge(w + (noise1(q.y * 26.0, 3.0) - 0.5) * 0.022 - abs(q.x), 0.012);
        return vec3(0.0, c, c * smoothstep(0.02, -0.05, q.x));
      }
      q *= 1.35;
      float tronc = softEdge(0.026 - abs(q.x - 0.05 * sin(q.y * 4.0)), 0.012) * step(q.y, 0.80);
      vec2 a = (q - vec2(0.02, 0.84)) / vec2(0.40, 0.15);
      float m = 1.0 - dot(a, a) - 0.9 * smoothstep(0.0, -0.8, a.y);
      float c = softEdge(m + (noise(q * 16.0 + k * 40.0) - 0.5) * 0.5, 0.14);
      return vec3(tronc, c, c * smoothstep(-0.1, 0.6, a.y));
    }
    #define FORME(p, h, k) arbreMed((p), (h), (k))

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas, float lampes) {
      if (y > horizon + 0.25) return col;
      float s1 = u - flow * 0.016;
      float vallon = sin(s1 * 11.0 + 2.0);
      float c1 = horizon + 0.052 + (vallon + noise1(s1 * 8.0, 6.0) - 0.5) * 0.034;
      float s0 = u - flow * 0.007;
      float c0 = horizon + 0.094 + (peakProfile(s0 * 8.0 + 0.4, 0.25 + 0.75 * u_sharp) + brise(s0 * 14.0, 4.0) - 0.5 +
                 (brise(s0 * 44.0, 6.0) - 0.5) * 0.25) * 0.046 * (1.0 + u_chain * 0.4);
      if (y < c0 + 0.002 && y > c1 - 0.002) {
        vec3 c = mix(vec3(0.42, 0.50, 0.74), vec3(0.58, 0.64, 0.82), versants(s0, c0 - y, 34.0));
        col = mix(col, mix(c * lum, bas, 0.28 + 0.34 * smoothstep(0.09, 0.0, y - horizon)), bord(c0 - y));
      }
      // la colline : des terrasses de vigne, et un village accroche dessus
      if (y < c1 + 0.002) {
      float hy = y - horizon;
      float village = smoothstep(0.35, 0.80, vallon);
      vec2 g = vec2(s1 * 88.0, hy * 88.0);
      g.x += hash(vec2(floor(g.y), 12.0)) * 0.7;
      vec2 id = floor(g);
      float h = hash(id + 3.0);
        float pente = hy * 105.0 + s1 * 6.0;
        vec3 c = mix(vec3(0.34, 0.50, 0.25), vec3(0.54, 0.64, 0.33), smoothstep(0.25, 0.60, fract(pente)));
        c = mix(c, vec3(0.70, 0.62, 0.46), smoothstep(0.16, 0.04, fract(pente)) * 0.75);
        c = mix(c, vec3(0.17, 0.33, 0.20), smoothstep(0.62, 0.70, noise(vec2(s1 * 75.0, hy * 95.0))) * 0.85);
        c *= lum;
        if (h < village * 0.80 && hy > 0.012 && c1 - y > 0.004) {
          vec2 f = fract(g) - 0.5;
          float mur = softEdge(0.38 - abs(f.x), 0.06) * softEdge(0.36 - abs(f.y + 0.06), 0.06);
          vec3 teinte = fract(h * 91.0) < 0.55 ? vec3(0.98, 0.95, 0.90) : (fract(h * 91.0) < 0.80 ? vec3(0.95, 0.80, 0.58) : vec3(0.92, 0.68, 0.60));
          vec3 m = mix(teinte, vec3(0.80, 0.40, 0.27), softEdge(f.y - 0.12, 0.05)) * mix(1.0, 0.84, step(0.08, f.x)) * lum;
          m = mix(m, mix(m * 0.5, vec3(1.0, 0.80, 0.46), lampes), softEdge(0.09 - abs(f.x), 0.04) * softEdge(0.12 - abs(f.y + 0.14), 0.04) * step(0.35, fract(h * 53.0)));
          c = mix(c, m, mur);
        }
        col = mix(col, mix(c, bas, 0.10), bord(c1 - y));
      }
      return col;
    }

    vec3 basMed(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.87, 0.70), vec3(0.84, 0.93, 0.97), vec3(1.00, 0.70, 0.42), vec3(0.17, 0.19, 0.38));
    }
    const vec3 NUIT = vec3(0.26, 0.29, 0.49);

    // Un tir : la fusee monte, s'ouvre, et ses etincelles retombent.
    // Rend la lumiere au point P. graine : un tir independant des autres.
    vec3 bouquet(vec2 P, float horizon, float graine) {
      float t = horloge() / 4.6 + graine * 0.37;
      float tir = floor(t);
      vec2 cle = vec2(tir, graine * 17.0 + 3.0);
      if (hash(cle) > 0.62 + 0.38 * u_chain) return vec3(0.0);
      float k = fract(t);
      vec2 c = vec2(0.5 + (hash(cle + 5.0) - 0.5) * u_aspect * 0.62, horizon + 0.21 + 0.11 * hash(cle + 7.0));
      vec2 d = P - c;
      vec3 teinte = clamp(abs(fract(hash(cle + 9.0) + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      teinte = mix(teinte, vec3(1.0, 0.88, 0.66), 0.48);
      if (k < 0.22) {
        float y = c.y - (0.22 - k) * (0.22 - k) * 4.5;
        return vec3(1.0, 0.80, 0.50) * smoothstep(0.0028, 0.0, abs(d.x)) * smoothstep(0.035, 0.0, abs(P.y - y + 0.02)) * step(P.y, y) * 0.8;
      }
      k = (k - 0.22) / 0.78;
      float rayon = 0.125 * (1.0 - pow(1.0 - k, 3.0));
      d.y += 0.050 * k * k;
      float r = length(d);
      if (r > 0.17) return vec3(0.0);
      vec3 l = teinte * smoothstep(0.17, 0.0, r) * (1.0 - k) * (1.0 - k) * 0.30;
      // deux couronnes d'etincelles, avec leur queue
      float a = atan(d.y, d.x) / TAU;
      for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float n = 22.0 - 8.0 * fi;
        float ga = (a + 0.5) * n + fi * 0.5;
        float id = floor(ga);
        float rr = rayon * (1.0 - 0.42 * fi) * (0.84 + 0.22 * hash(vec2(id, tir + fi)));
        float dx = abs(fract(ga) - 0.5) / n * TAU * r;
        float queue = smoothstep(rr * (0.45 + 0.35 * k), rr, r) * step(r, rr);
        float tete = smoothstep(0.0068, 0.0, length(vec2(dx, r - rr)));
        l += (teinte * queue * smoothstep(0.0030, 0.0004, dx) * 0.90 + mix(teinte, vec3(1.0), 0.4) * tete * 1.4) * (1.0 - k * k) * (0.75 + 0.25 * sin(k * 60.0 + id * 7.0));
      }
      return l;
    }
    float heureFete(float tt) { return smoothstep(0.66, 0.70, tt) * (1.0 - smoothstep(0.88, 0.91, tt)); }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basMed(tt);
      float lampes = lampesK(tt);
      gCouvert = meteo(tt, 0.26, 0.42, 0.60) * 0.25;
      vec3 col = bas;

      if (sy > 0.10) {
        vec3 haut = couleurHeure(tt, vec3(0.42, 0.48, 0.76), vec3(0.12, 0.42, 0.84), vec3(0.30, 0.21, 0.52), vec3(0.02, 0.04, 0.15));
        vec3 milieu = couleurHeure(tt, vec3(1.00, 0.78, 0.70), vec3(0.42, 0.71, 0.95), vec3(1.00, 0.52, 0.42), vec3(0.07, 0.10, 0.27));
        col = cielDegrade(haut, milieu, bas, sy);
        col = etoiles(col, P, sy, tt, 0.8);
        col = soleil(col, P, horizon, tt, 0.056, vec3(1.0, 0.60, 0.32), vec3(1.0, 0.97, 0.82));
        col = lune(col, P, tt, 0.032, 0.16);
        float n = nuages(u, sy, flow, 3.2, 0.58);
        col = mix(col, teinteNuage(tt, vec3(1.0), bas, vec3(0.16, 0.18, 0.34)), n * 0.70);
        col = couvrir(col, sy, vec3(0.70, 0.78, 0.86) * lum);
        float fete = heureFete(tt);
        if (fete > 0.0) col += (bouquet(P, horizon, 0.0) + bouquet(P, horizon, 1.0)) * fete;
        // les mouettes, les jours secs
        if (tt > 0.18 && tt < 0.44 && gCouvert <= 0.0) {
          float k = (tt - 0.18) / 0.26;
          vec2 vol = vec2(0.5 + (k - 0.5) * (aspect + 0.5), horizon + 0.26 + 0.02 * sin(k * 11.0));
          if (abs(P.x - vol.x + 0.02) < 0.06 && abs(P.y - vol.y) < 0.05) {
            float m = 0.0;
            for (int i = 0; i < 5; i++) {
              float fi = float(i);
              float rang = floor((fi + 1.0) / 2.0);
              vec2 p = P - vol - vec2(-0.020 * rang, 0.012 * rang * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0));
              // deux ailes en arc
              float bat = sin(TAU * (u_time / 300.0 * 330.0 + fi * 0.23));
              float x = abs(p.x) / 0.010;
              m = max(m, softEdge(0.0010 - abs(p.y - (0.0035 + 0.0030 * bat) * x * (1.6 - x)), 0.0007) * step(x, 1.0));
            }
            col = mix(col, vec3(1.0, 1.0, 0.98), m * 0.95);
          }
        }
      }
      col = relief(col, u, y, horizon, flow, lum, bas, lampes);

      // le rivage : des rochers, des cypres, des maisons
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        vec3 c = mix(vec3(0.80, 0.73, 0.58), vec3(0.50, 0.45, 0.39), clamp((rive - y) / 0.012, 0.0, 1.0));
        col = mix(col, c * (0.88 + 0.20 * brise(sc * 130.0, 4.0)) * lum, bord(rive - y));
      }
      vec3 part;
      ARBRES(sc, 18.0, 0.70, 0.072, 0.34, aspect, y, SOL, FORME)
      col = mix(col, vec3(0.36, 0.26, 0.20) * lum, part.x);
      col = mix(col, mix(vec3(0.09, 0.23, 0.15), vec3(0.24, 0.41, 0.21), part.z) * lum, part.y);
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.55, 0.034, aspect, u, y)
      if (hCover > 0.0) {
        vec3 tuile = vec3(0.79, 0.39, 0.25);
        vec3 c;
        if (hKind < 0.60) c = facade(hP, hKind < 0.24 ? vec3(0.98, 0.96, 0.92) : (hKind < 0.42 ? vec3(0.95, 0.77, 0.49) : vec3(0.93, 0.65, 0.57)), tuile, 0.57, lum, lampes);
        else if (hKind < 0.78) {
          c = mix(vec3(0.93, 0.85, 0.71), tuile, softEdge(hP.y - 1.04, 0.02)) * (1.0 - 0.16 * softEdge(hP.x, 0.04)) * lum;
          c = mix(c, mix(c * 0.4, vec3(1.0, 0.80, 0.46), lampes), fenetre(hP, vec2(0.0, 0.86), vec2(0.055, 0.11)));
        } else c = facade(hP, vec3(0.98, 0.96, 0.93), tuile, abs(hP.x + 0.22) < 0.14 ? 0.91 : 0.45, lum, lampes);
        col = mix(col, c, hCover);
      }
      col = mix(col, bas, smoothstep(horizon + 0.03, horizon, y) * 0.12);
      return col + balayage(u);
    }

    // --- l'eau : la mer --------------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.26, 0.42, 0.60) * 0.25;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basMed(tt);

      vec3 col = fondEau(vec3(0.02, 0.17, 0.38), vec3(0.04, 0.34, 0.62), vec3(0.16, 0.58, 0.76), lum, bas, yw, 0.24);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.7);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas, 0.0), 0.38 * smoothstep(0.55, 0.95, yw));
      float fete = heureFete(tt);
      if (fete > 0.0) {
        vec2 q = vec2(P.x + (waves - 0.5) * 0.09, m.y);
        col += (bouquet(q, horizon, 0.0) + bouquet(q, horizon, 1.0)) * fete * 0.55 * smoothstep(0.10, 0.60, yw);
      }
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.22, 0.32, 0.38) * (1.0 + u_chain * 0.6), vec3(1.0, 0.95, 0.80), 0.20);

      // les voiliers, au large
      float g = (u - flow * 0.055) * 2.3;
      float id = floor(g);
      float hb = hash(vec2(id, 33.0));
      if (hb > 0.35 && yw > 0.84) {
        vec2 p = vec2((g - id - 0.5 - (hb - 0.65) * 0.8) / 2.3 * aspect, y - horizon * 0.925) / 0.040;
        if (abs(p.x) < 0.6 && p.y > -0.2) {
          float coque = softEdge(0.34 - abs(p.x) - max(0.0, -p.y) * 1.2, 0.03) * softEdge(0.065 - abs(p.y), 0.03);
          float voile = max(softEdge(p.x - 0.03, 0.03) * softEdge(0.34 * (1.18 - p.y) - p.x, 0.03),
                            softEdge(-p.x + 0.0, 0.03) * softEdge(0.24 * (0.98 - p.y) + p.x, 0.03)) * softEdge(p.y - 0.13, 0.03);
          col = mix(col, vec3(0.99, 0.97, 0.94) * lum, max(coque, voile));
        }
      }

      // l'ecume, contre les rochers
      float bordM = 0.012 * sin((u - flow * 0.034) * 60.0 + horloge() * 0.9) + 0.009 * sin((u - flow * 0.034) * 27.0);
      return mix(col, vec3(0.97, 1.0, 1.0) * lum, smoothstep(0.968, 0.992, yw + bordM) * 0.65);
    }

    // --- devant le bateau : l'ondee d'ete ---------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      col = arcEnCiel(col, P, horizon, tt, meteo(tt, 0.28, 0.48, 0.60));
      return pluie(col, P, horizon, meteo(tt, 0.26, 0.42, 0.60) * 0.55, -0.12, 0.90, 7.0, vec3(1.0, 0.96, 0.84));
    }
