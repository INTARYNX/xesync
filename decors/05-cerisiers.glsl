// NOM : Riviere aux cerisiers
// =====================================================================
// decors/05-cerisiers.glsl
//
// Le mont Fuji et sa calotte de neige ; des collines boisees dans la
// brume ; sur la rive, des cerisiers en fleurs, un torii rouge, une
// pagode, une maison de the.
//
// Meteo : les petales, poussees par des rafales.
// Nuit  : des lanternes de papier qui montent dans le ciel.
// Chaine : les cerisiers fleurissent, les petales tombent plus dru.
// =====================================================================

    // --- la terre --------------------------------------------------------

    #define SOL(x) (horizon + 0.006 + noise1((x) * 8.0, 5.0) * 0.005)

    float toriiCerisiers(vec2 p) {
      float x = abs(p.x);
      float poteaux = softEdge(0.055 - abs(x - 0.34 + 0.04 * p.y), 0.025) * softEdge(1.00 - p.y, 0.03);
      float haut = softEdge(0.56 - x, 0.03) * softEdge(0.065 - abs(p.y - 1.00 - 0.22 * x * x), 0.025);
      float barre = softEdge(0.44 - x, 0.03) * softEdge(0.040 - abs(p.y - 0.78), 0.025);
      return max(max(poteaux, haut), barre);
    }
    // Une pagode : trois etages, chacun sous un toit releve aux coins.
    float pagodeCerisiers(vec2 p) {
      float e = clamp(floor(p.y / 0.42), 0.0, 2.0);
      float x = abs(p.x), ly = p.y - e * 0.42, w = 0.32 - e * 0.07;
      float mur = softEdge(w - x, 0.03) * softEdge(0.32 - ly, 0.03);
      float toit = softEdge(w + 0.17 - x, 0.025) * softEdge(ly - 0.25 - 0.55 * x * x, 0.025) *
                   softEdge(0.44 - 0.42 * x - ly, 0.03);
      return max(max(mur, toit), softEdge(0.03 - x, 0.025) * softEdge(p.y - 1.22, 0.03) * softEdge(1.62 - p.y, 0.03));
    }
    float maisonThe(vec2 p) {
      float mur = softEdge(0.40 - abs(p.x), 0.035) * softEdge(0.38 - p.y, 0.035);
      return max(mur, softEdge(1.50 * (0.74 - p.y) - abs(p.x), 0.035) * softEdge(p.y - 0.34, 0.035) * softEdge(0.62 - p.y, 0.03));
    }
    #define BATIMENT(p, k) ((k) < 0.40 ? toriiCerisiers(p) : ((k) < 0.72 ? pagodeCerisiers(p) : maisonThe(p)))

    // Un cerisier : un tronc penche, une couronne en nuages, eclairee.
    vec3 cerisier(vec2 p, float h, float k) {
      p.x *= k < 0.5 ? 1.0 : -1.0;
      vec2 q = p / h;
      float tronc = max(softEdge(mix(0.075, 0.035, clamp(q.y * 2.0, 0.0, 1.0)) - abs(q.x - 0.10 * q.y), 0.018) * step(q.y, 0.62),
                        softEdge(0.026 - abs(q.x - 0.05 + (q.y - 0.30) * 0.75), 0.016) * step(abs(q.y - 0.44), 0.16));
      // cinq boules, fondues ensemble, au bord dechire par les fleurs
      vec2 a = q - vec2(0.05, 0.74), b = q - vec2(-0.25, 0.60), c = q - vec2(0.33, 0.62);
      vec2 d = q - vec2(-0.09, 0.84), e = q - vec2(0.20, 0.83);
      float m = max(max(1.0 - dot(a, a) / 0.060, 1.0 - dot(b, b) / 0.034), max(1.0 - dot(c, c) / 0.036, max(1.0 - dot(d, d) / 0.026, 1.0 - dot(e, e) / 0.022)));
      if (m < -0.4) return vec3(tronc, 0.0, 0.0);
      float fleurs = noise(q * 17.0 + k * 50.0);
      float cour = softEdge(m + (fleurs - 0.5) * 0.55, 0.14);
      return vec3(tronc, cour, cour * smoothstep(0.35, 0.95, fleurs * 0.7 + (q.y - 0.52) * 1.4));
    }
    #define FORME(p, h, k) cerisier((p), (h), (k))

    // Le mont Fuji : un cone aux flancs creux, le sommet tronque. Il est
    // dans l'image des le depart, a droite.
    float xFuji(float u, float flow) { return fract((u - flow * 0.004 - 0.70) * 0.62 + 0.5) - 0.5; }
    float creteFuji(float x) {
      float c = max(0.0, 1.0 - abs(x) / 0.27);
      return min(c * c * 0.80 + c * 0.24, 0.90 + 0.02 * sin(x * 260.0));
    }

    vec3 relief(vec3 col, float u, float y, float horizon, float flow, vec3 lum, vec3 bas) {
      if (y > horizon + 0.27) return col;
      float s0 = u - flow * 0.011;
      float c0 = horizon + 0.052 + (sin(s0 * 10.0 + 3.0) + noise1(s0 * 9.0, 6.0) - 0.5) * 0.026 * (1.0 + u_chain * 0.4) + noise1(s0 * 150.0, 2.0) * 0.006;
      float x = xFuji(u, flow);
      float fuji = horizon + 0.020 + creteFuji(x) * 0.262;
      if (y < fuji + 0.002 && y > c0 - 0.002) {
        float jour = mix(versants(x, fuji - y, 60.0), smoothstep(0.10, -0.10, x), 0.35);
        vec3 c = mix(vec3(0.33, 0.40, 0.60), vec3(0.46, 0.54, 0.72), jour);
        // la neige descend en langues le long des ravins
        float limite = horizon + 0.165 - 0.050 * abs(noise1(x * 120.0, 2.0) - 0.5) * 2.0 + 0.022 * noise1(x * 47.0, 4.0);
        c = mix(c, mix(vec3(0.74, 0.80, 0.94), vec3(1.0, 0.99, 0.99), jour), smoothstep(limite - 0.003, limite + 0.003, y));
        col = mix(col, mix(c * lum, bas, 0.14 + 0.62 * smoothstep(0.13, 0.02, y - horizon)), bord(fuji - y));
      }
      if (y < c0 + 0.002) col = mix(col, mix(vec3(0.36, 0.50, 0.50) * lum, bas, 0.34 + 0.30 * smoothstep(0.05, 0.0, y - horizon)), bord(c0 - y));
      float s1 = u - flow * 0.018;
      float c1 = horizon + 0.032 + (sin(s1 * 14.0 + 0.5) + noise1(s1 * 9.0, 7.0) - 0.5) * 0.020 * (1.0 + u_chain * 0.4) + noise1(s1 * 130.0, 3.0) * 0.007;
      if (y < c1 + 0.002) {
        // un versant boise, avec des taches roses : les cerisiers sauvages
        float touffe = noise(vec2(s1 * 100.0, (y - horizon) * 150.0));
        vec3 c = mix(vec3(0.16, 0.30, 0.27), vec3(0.32, 0.46, 0.34), touffe);
        c = mix(c, vec3(0.92, 0.66, 0.74), smoothstep(0.60, 0.80, touffe) * smoothstep(0.42, 0.66, noise1(s1 * 24.0, 9.0)) * 0.80);
        col = mix(col, mix(c * lum, bas, 0.10), bord(c1 - y));
      }
      return col;
    }

    vec3 basCerisiers(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.87, 0.80), vec3(0.97, 0.92, 0.92), vec3(1.00, 0.70, 0.50), vec3(0.22, 0.18, 0.34));
    }
    const vec3 NUIT = vec3(0.29, 0.29, 0.48);

    // Les lanternes de papier : une au plus par case, elles montent
    // doucement et vacillent.
    vec3 lanternes(vec2 P, float horizon, float d, float graine) {
      float t = horloge();
      vec2 g = vec2(P.x * d + 0.12 * sin(P.y * 9.0 + graine), P.y * d * 0.80 - t * 0.085);
      vec2 id = floor(g);
      float h = hash(id + graine);
      if (h < 0.70) return vec3(0.0);
      vec2 pos = (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * 0.42;
      vec2 f = (fract(g) - 0.5 - pos) * vec2(1.0, 1.25);
      float r = length(f);
      float corps = softEdge(0.050 - abs(f.x) - 0.12 * max(-f.y, 0.0), 0.012) * softEdge(0.062 - abs(f.y), 0.012);
      float feu = 0.85 + 0.15 * sin(t * 5.0 + h * 60.0);
      return (vec3(1.0, 0.62, 0.26) * corps * (0.75 + 4.0 * max(0.0, 0.05 - f.y)) +
              vec3(1.0, 0.45, 0.16) * smoothstep(0.24, 0.0, r) * smoothstep(0.24, 0.0, r) * 0.42) * feu;
    }

    // --- le ciel et la terre ---------------------------------------------

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basCerisiers(tt);
      vec3 col = bas;

      if (sy > 0.08) {
        vec3 haut = couleurHeure(tt, vec3(0.52, 0.48, 0.74), vec3(0.42, 0.62, 0.88), vec3(0.32, 0.21, 0.50), vec3(0.03, 0.04, 0.14));
        vec3 milieu = couleurHeure(tt, vec3(1.00, 0.77, 0.78), vec3(0.76, 0.86, 0.95), vec3(0.98, 0.48, 0.46), vec3(0.09, 0.09, 0.25));
        col = cielDegrade(haut, milieu, bas, sy);
        col = etoiles(col, P, sy, tt, 0.7);
        col = soleil(col, P, horizon, tt, 0.060, vec3(1.0, 0.52, 0.36), vec3(1.0, 0.94, 0.86));
        col = lune(col, P, tt, 0.038, 0.20);
        float n = nuages(u, sy, flow, 2.0, 0.54);
        col = mix(col, teinteNuage(tt, vec3(1.0, 0.98, 0.98), bas, vec3(0.19, 0.18, 0.33)), n * 0.60);
      }
      col = relief(col, u, y, horizon, flow, lum, bas);
      if (nuit > 0.0) col += (lanternes(P, horizon, 9.0, 3.0) + lanternes(P, horizon, 16.0, 40.0) * 0.55) * nuit * smoothstep(0.02, 0.12, sy);

      // la rive : de l'herbe, des cerisiers, un torii, une pagode
      float sc = u - flow * 0.034;
      float rive = SOL(sc);
      if (y < rive + 0.002) {
        vec3 c = mix(vec3(0.46, 0.58, 0.34), vec3(0.24, 0.34, 0.24), clamp((rive - y) / 0.010, 0.0, 1.0));
        c = mix(c, vec3(0.97, 0.74, 0.81), step(0.72, hash(floor(vec2(sc * 420.0, y * 420.0)))) * 0.6);
        col = mix(col, c * lum, bord(rive - y));
      }
      float hCover = 0.0, hKind = 0.0;
      vec2 hP = vec2(0.0);
      HAMEAU(sc, 5.0, 0.40, 0.036, aspect, u, y)
      if (hCover > 0.0) {
        vec3 c;
        float lampes = lampesK(tt);
        if (hKind < 0.40) c = mix(vec3(0.85, 0.20, 0.13), vec3(0.17, 0.13, 0.15), softEdge(hP.y - 1.03 - 0.22 * hP.x * hP.x, 0.02)) * lum;
        else if (hKind < 0.72) {
          float ly = hP.y - clamp(floor(hP.y / 0.42), 0.0, 2.0) * 0.42;
          c = mix(vec3(0.74, 0.28, 0.20), vec3(0.23, 0.23, 0.29), softEdge(ly - 0.25 - 0.55 * hP.x * hP.x, 0.02)) * lum;
          c = mix(c, mix(c * 0.5, vec3(1.0, 0.72, 0.36), lampes), fenetre(vec2(abs(hP.x), ly), vec2(0.09, 0.13), vec2(0.045, 0.07)));
        } else c = facade(hP, vec3(0.90, 0.84, 0.72), vec3(0.32, 0.26, 0.25), 0.36, lum, lampes);
        col = mix(col, c, hCover);
      }
      vec3 part;
      ARBRES(sc, 12.0, 0.85 + 0.15 * u_chain, 0.090, 0.58, aspect, y, SOL, FORME)
      col = mix(col, vec3(0.28, 0.19, 0.18) * lum, part.x);
      col = mix(col, mix(vec3(0.86, 0.50, 0.62), vec3(1.00, 0.84, 0.89), part.z) * lum * mix(1.0, 1.35, nuit), part.y);
      col = mix(col, bas, smoothstep(horizon + 0.04, horizon, y) * 0.20);
      return col + balayage(u);
    }

    // --- l'eau : la riviere ----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float yw = y / horizon;
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      vec3 bas = basCerisiers(tt);

      vec3 col = fondEau(vec3(0.15, 0.28, 0.40), vec3(0.32, 0.47, 0.60), vec3(0.62, 0.69, 0.77), lum, bas, yw, 0.42);
      vec2 m = pointMiroir(u, y, horizon, waves, 1.35);
      col = mix(col, relief(col, m.x, m.y, horizon, flow, lum, bas), 0.62 * smoothstep(0.38, 0.95, yw));
      if (nuit > 0.0) col += (lanternes(vec2(P.x + (waves - 0.5) * 0.05, m.y), horizon, 9.0, 3.0)) * nuit * 0.42 * smoothstep(0.15, 0.80, yw);
      col = eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.18, 0.17, 0.19), vec3(1.0, 0.93, 0.84), 0.11);

      // les petales poses sur l'eau : ils derivent en nappes, et laissent
      // l'eau libre autour du bateau et de la carpe
      vec2 g = vec2((u - flow) * 62.0, yw * 40.0 + (waves - 0.5) * 1.2);
      float h = hash(floor(g) + 17.0);
      float nappe = smoothstep(0.50, 0.70, noise(vec2((u - flow) * 5.0, yw * 7.0 + 40.0)));
      if (h < 0.04 + 0.42 * nappe) {
        vec2 pos = (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * 0.5;
        float libre = 1.0 - 0.75 * smoothstep(0.11, 0.03, abs(yw - 0.58));
        col = mix(col, vec3(1.00, 0.76, 0.84) * lum, smoothstep(0.26, 0.10, length((fract(g) - 0.5 - pos) * vec2(1.0, 1.5))) * 0.80 * libre);
      }
      return col;
    }

    // --- devant le bateau : les petales qui volent -------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float t = horloge();
      float rafale = max(meteo(tt, 0.10, 0.54, 0.75), 0.7 * u_chain);
      vec3 lum = mix(eclairage(tt, NUIT), vec3(1.0), 0.15);
      for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float d = 9.0 + 8.0 * fi;
        vec2 q = vec2(P.x * d + t * (0.55 - 0.12 * fi) + fi * 31.0, P.y * d + t * (0.42 - 0.08 * fi));
        q.x += 0.30 * sin(q.y * 1.3 + t * 0.35);
        float h = hash(floor(q) + 8.8);
        if (h < 0.12 + 0.34 * rafale) {
          vec2 pos = (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * 0.55;
          vec2 f = fract(q) - 0.5 - pos;
          // chaque petale tourne sur lui-meme : on le voit de face, puis de profil
          float a = t * (0.8 + fract(h * 71.0)) + h * 50.0;
          float ca = cos(a), sa = sin(a);
          f = vec2(ca * f.x + sa * f.y, (ca * f.y - sa * f.x) * (1.5 + 1.0 * sin(a * 1.7)));
          float r = 0.085 + 0.030 * fi;
          col = mix(col, mix(vec3(1.0, 0.68, 0.79), vec3(1.0, 0.88, 0.92), fract(h * 41.0)) * lum,
                    smoothstep(r, r * 0.55, length(f)) * 0.85);
        }
      }
      return col;
    }
