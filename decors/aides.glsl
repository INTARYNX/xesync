// =====================================================================
// decors/aides.glsl - les aides ajoutees pour les decors.
//
// Rien de tout cela n'existe dans le shader de l'app : ce sont des
// raccourcis, ecrits une fois, dont les decors se servent. Ils utilisent
// la boite a outils (decors/communs.glsl) et les uniforms.
// =====================================================================

    // --- l'heure qu'il est ---------------------------------------------

    // Ou en est la journee : 0 = aube, 0.25 = plein jour, 0.5 = crepuscule,
    // 0.70 a 0.90 = nuit. L'horloge fait un tour en 300 s.
    float dayPhase() { return fract(u_time / 300.0); }

    // 0 en plein jour, 1 au fond de la nuit.
    float nightK(float tt) {
      return smoothstep(0.55, 0.75, tt) * (1.0 - smoothstep(0.95, 1.0, tt));
    }

    // La hauteur du soleil : -1 a minuit, 1 a midi.
    float sunHeightNow(float tt) { return sin(tt * 6.2831853 - 1.57); }

    // --- le ciel ---------------------------------------------------------

    // Les couleurs du ciel le long de la journee : quatre moments (aube,
    // jour, soir, nuit), melanges aux memes instants que la scene actuelle.
    // Le decor appelle les trois, avec ses couleurs : haut, milieu, bas.
    // (Trois fonctions, et non une seule a douze couleurs : le compilateur
    // WebGL refuse treize arguments suivis de trois sorties.)
    vec3 cielHaut(float tt, vec3 aube, vec3 jour, vec3 soir, vec3 nuit) {
      if (tt < 0.25) return mix(aube, jour, tt / 0.25);
      if (tt < 0.5) return mix(jour, soir, (tt - 0.25) / 0.25);
      if (tt < 0.90) return mix(soir, nuit, min((tt - 0.5) / 0.20, 1.0));
      return mix(nuit, aube, (tt - 0.90) / 0.10);
    }
    vec3 cielMilieu(float tt, vec3 aube, vec3 jour, vec3 soir, vec3 nuit) {
      if (tt < 0.25) return mix(aube, jour, tt / 0.25);
      if (tt < 0.5) return mix(jour, soir, (tt - 0.25) / 0.25);
      if (tt < 0.90) return mix(soir, nuit, min((tt - 0.5) / 0.20, 1.0));
      return mix(nuit, aube, (tt - 0.90) / 0.10);
    }
    vec3 cielBas(float tt, vec3 aube, vec3 jour, vec3 soir, vec3 nuit) {
      if (tt < 0.25) return mix(aube, jour, tt / 0.25);
      if (tt < 0.5) return mix(jour, soir, (tt - 0.25) / 0.25);
      if (tt < 0.90) return mix(soir, nuit, min((tt - 0.5) / 0.20, 1.0));
      return mix(nuit, aube, (tt - 0.90) / 0.10);
    }

    // Le degrade du ciel, de la ligne d'eau (sy = 0) au sommet (sy = 1).
    vec3 cielDegrade(vec3 haut, vec3 milieu, vec3 bas, float sy) {
      vec3 c = mix(bas, milieu, smoothstep(0.0, 0.45, sy));
      return mix(c, haut, smoothstep(0.45, 1.0, sy));
    }

    // Le soleil : son disque et son halo, a la place que le cycle lui
    // donne. chaud : sa couleur au ras de l'horizon ; haut : a midi.
    vec3 soleil(vec3 col, vec2 P, float horizon, float tt, float rayon,
                vec3 chaud, vec3 haut) {
      float h = sunHeightNow(tt);
      float sy = horizon + 0.05 + max(h, -0.3) * 0.40;
      float sx = mod(0.30 + tt * 0.6, 1.0);
      float d = distance(P, vec2(sx, sy));
      float chaleur = 1.0 - abs(h - 0.5) * 0.8;
      vec3 c = mix(chaud, haut, 1.0 - chaleur);
      // Il s'en va sous l'horizon : plus de disque, seulement le halo.
      float visible = smoothstep(-0.30, -0.05, h);
      col += c * smoothstep(0.40, 0.0, d) * 0.32 * visible;
      return mix(col, c, smoothstep(rayon, rayon * 0.82, d) * visible);
    }

    // La lune, avec la phase de la nuit (une ombre posee plus ou moins
    // loin sur le disque).
    vec3 lune(vec3 col, vec2 P, float tt, float rayon) {
      float mt = moonTime(tt);
      if (mt <= 0.0 || mt >= 1.0) return col;
      vec2 mp = moonPos(mt);
      float md = distance(P, mp);
      float mOff = rayon * mix(0.7, 2.2, hash(vec2(u_day, 83.0))) *
                   (hash(vec2(u_day, 89.0)) > 0.5 ? 1.0 : -1.0);
      float lit = smoothstep(rayon, rayon - 0.003, md) *
                  smoothstep(rayon - 0.003, rayon, distance(P, mp + vec2(mOff, 0.008)));
      col += vec3(0.70, 0.78, 1.00) * smoothstep(0.20, 0.0, md) * 0.10;
      return mix(col, vec3(0.96, 0.95, 0.88), lit);
    }

    // Les etoiles, la nuit. sy : la hauteur dans le ciel (0 = l'horizon).
    vec3 etoiles(vec3 col, vec2 P, float sy, float tt, float force) {
      float n = nightK(tt);
      if (n <= 0.0) return col;
      return col + vec3(1.0, 1.0, 0.95) * starField(P, tt) * smoothstep(0.0, 0.6, sy) * n * force;
    }

    // Les nuages : un masque de bruit qui derive lentement.
    float nuages(float u, float sy, float flow, float echelle, float seuil) {
      float n = fbm(vec2((u - flow * 0.050) * echelle, sy * 3.0 + 5.0));
      return smoothstep(seuil, seuil + 0.28, n) * smoothstep(0.0, 0.5, sy);
    }

    // --- la terre --------------------------------------------------------

    // La crete d'une bande, a l'endroit ou le defilement l'a amenee.
    float creteBande(Band b, float u, float flow) {
      return bandCrest(b, u - flow * b.spd);
    }

    // --- l'eau -----------------------------------------------------------

    // Le relief de l'eau : deux bruits, comme la scene actuelle.
    float vaguesEau(vec2 q, float flow) {
      return fbm(q) * 0.6 + fbm(q * 2.1 + vec2(flow * 1.3, 0.0)) * 0.4;
    }

    // La forme d'un reflet d'astre sur l'eau : une colonne qui
    // s'elargit vers le bas. yw : 0 tout en bas, 1 sur la ligne d'eau.
    float refletAstre(vec2 P, float yw, float ax, float largeur) {
      float w = mix(0.015, largeur, 1.0 - yw);
      return smoothstep(w, w * 0.2, abs(P.x - ax)) * smoothstep(0.0, 0.8, yw);
    }

    // --- les batiments et les arbres --------------------------------------
    //
    // Deux macros, que chaque decor definit avant de s'en servir :
    //
    //   #define SOL(x)          la hauteur du sol a l'abscisse x, dans le
    //                           defilement de la bande qui les porte
    //   #define BATIMENT(p, k)  0..1 : la part du pixel couverte par le
    //                           batiment de type k (k : un hasard stable
    //                           par batiment, 0..1). p est le point dans
    //                           le repere du batiment : une unite de large,
    //                           zero au sol, positif vers le haut
    //   #define ARBRE(d, h, k)  la hauteur de l'arbre a la distance d de
    //                           son tronc, pour un arbre de hauteur h et
    //                           de type k
    //
    // HAMEAU pose un hameau sur le sol : une case sur FREQ, vide ou
    // habitee, un a trois batiments. Avant l'appel, le decor declare
    //   float hCover = 0.0; float hKind = 0.0;
    // et apres, hCover est la part du pixel couverte, hKind le type du
    // batiment qui la couvre.
    #define HAMEAU(SC, FREQ, DENS, TAILLE, ASPECT, PX, PY) \
      { \
        float h0 = floor((SC) * (FREQ)); \
        if ((PY) < SOL((SC)) + (TAILLE) * (ASPECT) * 2.1) { \
          for (int hj = -1; hj <= 1; hj++) { \
            float hid = h0 + float(hj); \
            if (hash(vec2(hid, 71.0)) >= (DENS)) continue; \
            float hn = 1.0 + step(0.55, hash(vec2(hid, 72.0))) + step(0.85, hash(vec2(hid, 73.0))); \
            for (int hi = 0; hi < 3; hi++) { \
              float hfi = float(hi); \
              if (hfi >= hn) break; \
              float hbx = (hid + 0.5 + (hfi - (hn - 1.0) * 0.5) * 0.5 + \
                           (hash(vec2(hid, 74.0 + hfi)) - 0.5) * 0.16) / (FREQ); \
              float hbw = (TAILLE) * (0.8 + 0.4 * hash(vec2(hid, 78.0 + hfi))); \
              float hlx = ((SC) - hbx) / hbw; \
              if (abs(hlx) > 0.9) continue; \
              if ((PY) < SOL((SC))) continue; \
              vec2 hp = vec2(hlx, ((PY) - SOL(hbx)) / (hbw * (ASPECT))); \
              float hk = hash(vec2(hid, 82.0 + hfi)); \
              float hc = BATIMENT(hp, hk); \
              if (hc > hCover) { hCover = hc; hKind = hk; } \
            } \
          } \
        } \
      }

    // RANGEE pose des arbres sur un sol, en bosquets. Elle peint le pixel
    // de la couleur de l'arbre (COULEUR le jour, OMBRE la nuit) : le decor
    // doit avoir `col` et `nuit` sous la main.
    //
    // Les deux derniers arguments sont les noms des macros du decor :
    // son sol (SOL, ou un autre) et sa forme d'arbre (ARBRE, ou une
    // autre). Deux RANGEE de suite, avec les memes nombres et deux
    // formes differentes, peignent le tronc puis le feuillage du meme
    // arbre.
    #define RANGEE(SC, FREQ, DENS, HAUTEUR, ASPECT, PX, PY, COULEUR, OMBRE, SOL, ARBRE) \
      { \
        float sol = SOL((SC)); \
        if ((PY) < sol + (HAUTEUR) * 1.7) { \
          float t0 = (SC) * (FREQ) + sin((SC) * 3.0) * 0.6; \
          float s0 = floor(t0); \
          float haut = 0.0; \
          for (int ri = -1; ri <= 1; ri++) { \
            float slot = s0 + float(ri); \
            float centre = 0.5 + (hash(vec2(slot, 137.0)) - 0.5) * 0.85; \
            float bosquet = smoothstep(0.35, 0.65, noise(vec2((slot + centre) / (FREQ) * 5.0, 31.0))); \
            if (hash(vec2(slot, 77.0)) >= 1.0 - (DENS) * bosquet) { \
              float d = abs(t0 - (slot + centre)) / (FREQ) * (ASPECT); \
              float h = (HAUTEUR) * (0.55 + 0.75 * hash(vec2(slot, 913.0))); \
              haut = max(haut, ARBRE(d, h, hash(vec2(slot, 307.0)))); \
            } \
          } \
          if (haut > 0.0 && (PY) >= sol - 0.001 && (PY) < sol + haut) { \
            col = mix((COULEUR), (OMBRE), nuit); \
          } \
        } \
      }

    // RANGEE_MASQUE : la meme rangee, mais la forme est une fonction de
    // couverture, pas une hauteur. Elle sert aux arbres dont la couronne
    // ne touche pas le sol : palmiers, acacias, cypres, cactus.
    //
    //   #define FORME(p, h, k)  0..1 : la part du pixel couverte par
    //                           l'arbre. p = (ecart horizontal au tronc,
    //                           hauteur au-dessus du sol), tous deux en
    //                           unites d'ecran (les memes que y) ; h : la
    //                           hauteur de l'arbre ; k : un hasard stable
    //                           par arbre, 0..1
    //
    // Deux appels de suite, avec les memes nombres et deux formes
    // differentes, peignent le tronc puis le feuillage du meme arbre.
    #define RANGEE_MASQUE(SC, FREQ, DENS, HAUTEUR, ASPECT, PX, PY, COULEUR, OMBRE, SOL, FORME) \
      { \
        float sol = SOL((SC)); \
        if ((PY) < sol + (HAUTEUR) * 1.7) { \
          float t0 = (SC) * (FREQ) + sin((SC) * 3.0) * 0.6; \
          float s0 = floor(t0); \
          float part = 0.0; \
          for (int ri = -1; ri <= 1; ri++) { \
            float slot = s0 + float(ri); \
            float centre = 0.5 + (hash(vec2(slot, 137.0)) - 0.5) * 0.85; \
            float bosquet = smoothstep(0.35, 0.65, noise(vec2((slot + centre) / (FREQ) * 5.0, 31.0))); \
            if (hash(vec2(slot, 77.0)) >= 1.0 - (DENS) * bosquet) { \
              float dx = (t0 - (slot + centre)) / (FREQ) * (ASPECT); \
              float h = (HAUTEUR) * (0.55 + 0.75 * hash(vec2(slot, 913.0))); \
              part = max(part, FORME(vec2(dx, (PY) - sol), h, hash(vec2(slot, 307.0)))); \
            } \
          } \
          if (part > 0.0) { \
            col = mix(col, mix((COULEUR), (OMBRE), nuit), part); \
          } \
        } \
      }
