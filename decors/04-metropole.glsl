// NOM : Metropole
// =====================================================================
// decors/04-metropole.glsl
//
// Trois rangees d'immeubles, de plus en plus proches : des tours a
// gradins, des fleches, des toits plats. Un quai, ses arbres et ses
// reverberes. Les fenetres s'allument au soir et coulent dans l'eau.
//
// Meteo : une pluie fine et grise, couchee par le vent.
// Nuit  : la lueur de la ville, deux projecteurs, un avion qui passe.
// Chaine : les fenetres s'allument, les projecteurs aussi.
// =====================================================================

    // --- la terre : les immeubles ----------------------------------------

    #define SOL(x) (horizon + 0.007)

    // Un arbre de quai.
    vec3 arbreQuai(vec2 p, float h) {
      float tronc = softEdge(0.05 * h - abs(p.x), 0.0013) * step(p.y, 0.5 * h);
      vec2 q = vec2(p.x / (0.34 * h), (p.y - 0.66 * h) / (0.36 * h));
      float c = softEdge(1.0 - dot(q, q), 0.12);
      return vec3(tronc, c, c * smoothstep(-0.3, 0.6, q.y - q.x));
    }
    #define FORME(p, h, k) arbreQuai((p), (h))

    // Un immeuble : sa hauteur, et le profil de son toit. x : 0 au milieu,
    // 1 au bord. Rend la hauteur du toit a cet endroit, 0 dans la rue.
    float toitImmeuble(float slot, float x, float hmin, float hmax) {
      float a = hash(vec2(slot, 13.0));
      float genre = hash(vec2(slot, 16.0));
      float large = 0.72 + 0.26 * hash(vec2(slot, 14.0));
      if (x > large) return 0.0;
      float h = mix(hmin, hmax, a * sqrt(a)) * (1.0 + u_chain * 0.12);
      if (genre > 0.70) return h * (x < large * 0.42 ? 1.18 : (x < large * 0.70 ? 1.0 : 0.80));
      if (genre > 0.52) return h * (1.0 + 0.16 * (1.0 - x / large));
      if (genre > 0.34) return h * (x < large * 0.30 ? 1.05 : 1.0);
      return h;
    }

    // Une rangee. NX, NY : le nombre de fenetres par ecran, en travers et
    // en hauteur : toutes ont la meme taille, comme dans une vraie ville.
    #define IMMEUBLES(FREQ, HMIN, HMAX, SPD, RANG, TEINTE, NX, NY, VOILE, ECLAT) \
      if (y < horizon + (HMAX) * 1.34 + 0.05) { \
        float sc = u - flow * SPD; \
        float gx = sc * FREQ; \
        float id = floor(gx); \
        float slot = id + RANG; \
        float x = (gx - id - 0.5) * 2.0; \
        float toit = horizon + toitImmeuble(slot, abs(x), HMIN, HMAX); \
        if (y < toit + 0.001) { \
          float teint = hash(vec2(slot, 18.0)); \
          vec3 c = (TEINTE) * (0.86 + 0.30 * teint) * mix(1.06, 0.86, smoothstep(-0.05, 0.05, x)); \
          c = mix(c, c * vec3(1.14, 0.98, 0.88), step(0.6, teint)) * lum; \
          vec2 g = vec2(sc * NX, (y - horizon) * NY); \
          vec2 cell = floor(g), f = fract(g); \
          float tirage = hash(cell + slot * 7.0); \
          float carreau = softEdge(0.30 - abs(f.x - 0.5), 0.10) * softEdge(0.30 - abs(f.y - 0.5), 0.10) * step(y, toit - 0.006); \
          float allume = step(1.0 - fenetres, tirage) * lampes; \
          vec3 lampe = fract(tirage * 37.0) < 0.76 ? vec3(1.0, 0.80, 0.47) : vec3(0.74, 0.88, 1.0); \
          vec3 vitre = mix(c * 0.62, bas * lum, 0.22 + 0.25 * fract(tirage * 91.0)); \
          c = mix(c, mix(vitre, lampe * (0.60 + 0.40 * fract(tirage * 53.0)), allume * ECLAT), carreau); \
          c = mix(c, bas, VOILE); \
          col = mix(col, c, bord(toit - y)); \
        } \
        float genre = hash(vec2(slot, 16.0)); \
        if (genre > 0.52 && genre < 0.80 && abs(x) < 0.06) { \
          float sommet = horizon + toitImmeuble(slot, 0.0, HMIN, HMAX); \
          float pointe = sommet + 0.040; \
          if (y > sommet && y < pointe + 0.008) { \
            float dx = abs(x) / FREQ * 0.5 * aspect; \
            col = mix(col, mix((TEINTE) * lum * 0.8, bas, VOILE), softEdge(0.0016 - dx, 0.0010) * step(y, pointe)); \
            float feu = smoothstep(0.0075, 0.0, length(vec2(dx, y - pointe))); \
            col += vec3(1.0, 0.18, 0.14) * feu * lampes * (0.55 + 0.45 * sin(u_time / 300.0 * TAU * 75.0 + slot)); \
          } \
        } \
      }

    vec3 basVille(float tt) {
      return couleurHeure(tt, vec3(1.00, 0.82, 0.66), vec3(0.84, 0.87, 0.88), vec3(1.00, 0.64, 0.40), vec3(0.31, 0.20, 0.21));
    }
    const vec3 NUIT = vec3(0.24, 0.25, 0.40);

    // --- le ciel et la terre ---------------------------------------------

    // Un projecteur : un pinceau de lumiere qui balaie le ciel.
    float projecteur(vec2 P, vec2 pied, float ang) {
      vec2 d = P - pied;
      vec2 axe = vec2(sin(ang), cos(ang));
      float l = dot(d, axe);
      if (l < 0.0) return 0.0;
      return smoothstep(0.006 + l * 0.055, 0.0, abs(d.x * axe.y - d.y * axe.x)) * smoothstep(0.62, 0.05, l);
    }

    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float nuit = nightK(tt);
      float sy = (y - horizon) / (1.0 - horizon);
      vec3 lum = eclairage(tt, NUIT);
      float lampes = lampesK(tt);
      vec3 bas = basVille(tt);
      gCouvert = meteo(tt, 0.16, 0.48, 0.75);

      vec3 haut = couleurHeure(tt, vec3(0.38, 0.42, 0.64), vec3(0.32, 0.50, 0.72), vec3(0.26, 0.19, 0.44), vec3(0.03, 0.03, 0.10));
      vec3 milieu = couleurHeure(tt, vec3(0.92, 0.70, 0.67), vec3(0.62, 0.74, 0.84), vec3(0.90, 0.45, 0.40), vec3(0.12, 0.09, 0.18));
      vec3 col = cielDegrade(haut, milieu, bas, sy);
      if (sy > 0.10) {
        col = etoiles(col, P, sy, tt, 0.35);
        col = soleil(col, P, horizon, tt, 0.056, vec3(1.0, 0.58, 0.32), vec3(1.0, 0.94, 0.82));
        col = lune(col, P, tt, 0.030, 0.14);
        float n = nuages(u, sy, flow, 2.2, 0.48);
        col = mix(col, teinteNuage(tt, vec3(0.95, 0.95, 0.95), bas, vec3(0.21, 0.16, 0.23)), n * 0.60);
        col = couvrir(col, sy, vec3(0.62, 0.67, 0.73) * lum);
        if (nuit > 0.0) {
          float force = nuit * (0.15 + 0.12 * u_chain);
          float w = u_time / 300.0 * TAU;
          float x0 = 0.5 + (fract(-flow * 0.008 + 0.30) - 0.5) * aspect;
          col += vec3(0.72, 0.82, 1.0) * force * (projecteur(P, vec2(x0, horizon + 0.05), 0.55 * sin(w * 13.0)) +
                                                  projecteur(P, vec2(x0 + 0.16, horizon + 0.05), -0.15 + 0.50 * sin(w * 11.0 + 2.0)));
          // un avion : deux feux fixes, un feu qui clignote
          float k = fract(u_time / 300.0 * 10.0);
          vec2 d = P - vec2(0.5 + (k - 0.5) * (aspect + 0.3), horizon + 0.31 + 0.03 * k);
          if (abs(d.x) < 0.02 && abs(d.y) < 0.02) {
            col += vec3(1.0, 0.30, 0.25) * smoothstep(0.0035, 0.0, length(d + vec2(0.007, 0.0))) * nuit;
            col += vec3(0.35, 1.0, 0.55) * smoothstep(0.0035, 0.0, length(d - vec2(0.007, 0.0))) * nuit;
            col += vec3(1.0) * smoothstep(0.0055, 0.0, length(d)) * nuit * smoothstep(0.6, 1.0, sin(w * 300.0));
          }
        }
      }

      float fenetres = 0.46 + 0.22 * u_chain;
      IMMEUBLES(19.0, 0.060, 0.170, 0.008, 40.0, vec3(0.50, 0.56, 0.68), 210.0, 105.0, 0.50, 0.60)
      IMMEUBLES(13.0, 0.050, 0.190, 0.014, 90.0, vec3(0.38, 0.43, 0.55), 150.0, 78.0, 0.24, 0.85)
      IMMEUBLES(9.0, 0.035, 0.165, 0.022, 10.0, vec3(0.25, 0.29, 0.40), 112.0, 58.0, 0.04, 1.0)

      // la lueur de la ville
      col += vec3(1.0, 0.62, 0.38) * smoothstep(horizon + 0.20, horizon, y) * 0.13 * nuit;

      // le quai : un muret, des arbres, des reverberes
      float sc = u - flow * 0.034;
      vec3 part;
      ARBRES(sc, 30.0, 0.70, 0.030, 0.40, aspect, y, SOL, FORME)
      col = mix(col, vec3(0.20, 0.17, 0.16) * lum, part.x);
      col = mix(col, mix(vec3(0.11, 0.23, 0.18), vec3(0.25, 0.40, 0.26), part.z) * lum, part.y);
      if (y < horizon + 0.05) {
        float gx = sc * 14.0;
        float dx = abs(fract(gx) - 0.5) / 14.0 * aspect;
        col = mix(col, vec3(0.15, 0.17, 0.22) * lum, softEdge(0.0013 - dx, 0.0008) * step(y, horizon + 0.034));
        float r = length(vec2(dx, y - horizon - 0.035));
        col += vec3(1.0, 0.76, 0.42) * (smoothstep(0.0055, 0.0015, r) + 0.30 * smoothstep(0.034, 0.0, r)) * lampes;
        col = mix(col, vec3(0.42, 0.44, 0.48) * lum, bord(horizon + 0.007 - y));
      }
      return col + balayage(u);
    }

    // --- l'eau : le fleuve -----------------------------------------------

    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      float tt = dayPhase();
      float yw = y / horizon;
      gCouvert = meteo(tt, 0.16, 0.48, 0.75);
      float waves = vaguesEau(u, yw, flow);
      vec3 lum = eclairage(tt, NUIT);
      float lampes = lampesK(tt);
      vec3 bas = basVille(tt);
      vec3 col = fondEau(vec3(0.08, 0.15, 0.23), vec3(0.17, 0.27, 0.37), vec3(0.38, 0.45, 0.52), lum, bas, yw, 0.40);

      // la ville, retournee : les silhouettes, et les lumieres qui
      // s'etirent en longues trainees verticales
      vec2 m = pointMiroir(u, y, horizon, waves, 1.1);
      float hy = m.y - horizon;
      if (hy < 0.30) {
        float s1 = m.x - flow * 0.014, s2 = m.x - flow * 0.022;
        float g1 = s1 * 13.0, g2 = s2 * 9.0;
        float t1 = toitImmeuble(floor(g1) + 90.0, abs(fract(g1) - 0.5) * 2.0, 0.050, 0.190);
        float t2 = toitImmeuble(floor(g2) + 10.0, abs(fract(g2) - 0.5) * 2.0, 0.035, 0.165);
        float force = 0.62 * smoothstep(0.35, 0.95, yw);
        col = mix(col, mix(vec3(0.38, 0.43, 0.55) * lum, bas, 0.24), smoothstep(-0.012, 0.012, t1 - hy) * force);
        col = mix(col, vec3(0.23, 0.27, 0.37) * lum, smoothstep(-0.012, 0.012, t2 - hy) * force);
        if (lampes > 0.0) {
          float cx = s2 * 112.0;
          float tirage = hash(vec2(floor(cx), 3.0));
          float trait = smoothstep(0.50, 0.10, abs(fract(cx) - 0.5)) * smoothstep(0.35, 0.95, tirage) *
                        smoothstep(max(t1, t2) * 1.25 + 0.01, 0.0, hy) * smoothstep(0.30, 0.62, noise(vec2(cx * 0.5, yw * 42.0 - horloge() * 0.8)));
          col += (fract(tirage * 37.0) < 0.76 ? vec3(1.0, 0.74, 0.40) : vec3(0.60, 0.80, 1.0)) * trait * lampes * 0.62;
        }
      }
      // les reverberes du quai, au ras de l'eau
      if (lampes > 0.0 && yw > 0.70) {
        float dx = abs(fract((m.x - flow * 0.034) * 14.0) - 0.5);
        col += vec3(1.0, 0.72, 0.38) * smoothstep(0.10, 0.0, dx) * smoothstep(0.70, 0.98, yw) * lampes * 0.55 * smoothstep(0.25, 0.60, waves);
      }
      return eclatEau(col, P, u, yw, horizon, flow, waves, tt, vec3(0.17, 0.18, 0.19), vec3(1.0, 0.90, 0.74), 0.11);
    }

    // --- devant le bateau : la pluie fine ---------------------------------

    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      float tt = dayPhase();
      float force = meteo(tt, 0.16, 0.48, 0.75);
      if (force <= 0.01) return col;
      float gris = dot(col, vec3(0.30, 0.59, 0.11));
      col = mix(col, vec3(gris) * vec3(0.90, 0.96, 1.04), force * 0.40);
      return pluie(col, P, horizon, force * 0.85, 0.34, 0.75, 7.0, vec3(0.82, 0.87, 0.94));
    }
