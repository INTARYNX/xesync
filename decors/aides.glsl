// =====================================================================
// decors/aides.glsl - les aides ajoutees pour les decors.
//
// Rien de tout cela n'existe dans le shader de l'app : ce sont des
// raccourcis, ecrits une fois, dont les decors se servent. Ils utilisent
// la boite a outils (decors/communs.glsl) et les uniforms.
//
// Le cout compte : chaque ligne tourne pour chaque pixel, a chaque image.
// Ce qui revient cher ici, c'est le bruit. D'ou noise1 (deux tirages au
// lieu de quatre), fbm3 et fbm4 (trois ou quatre couches au lieu de six),
// et les tests qui sortent avant de calculer ce qui ne se verra pas.
// =====================================================================

    const float PI = 3.14159265;

    // --- le bruit, a bon marche ----------------------------------------

    // Le bruit le long d'une ligne : exactement noise(vec2(x, rang)) quand
    // rang est un entier, pour moitie moins de calcul.
    float noise1(float x, float rang) {
      x = mod(x, 1024.0);
      float i = floor(x), f = x - i;
      f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(hash(vec2(i, rang)), hash(vec2(i + 1.0, rang)), f);
    }

    // Le meme, en lignes brisees : des cretes anguleuses, pas des bosses.
    float brise(float x, float rang) {
      x = mod(x, 1024.0);
      float i = floor(x);
      return mix(hash(vec2(i, rang)), hash(vec2(i + 1.0, rang)), x - i);
    }

    // fbm a trois ou quatre couches, ramenes a la meme moyenne que fbm.
    float fbm3(vec2 p) {
      float v = 0.5 * noise(p);
      p = p * 2.03 + 17.0; v += 0.25 * noise(p);
      p = p * 2.03 + 17.0; v += 0.125 * noise(p);
      return v * 1.125;
    }
    float fbm4(vec2 p) {
      float v = 0.5 * noise(p);
      p = p * 2.03 + 17.0; v += 0.25 * noise(p);
      p = p * 2.03 + 17.0; v += 0.125 * noise(p);
      p = p * 2.03 + 17.0; v += 0.0625 * noise(p);
      return v * 1.05;
    }

    // --- l'heure qu'il est ---------------------------------------------

    // Ou en est la journee : 0 = aube, 0.25 = plein jour, 0.5 = crepuscule,
    // 0.70 a 0.90 = nuit. L'horloge fait un tour en 300 s.
    float dayPhase() { return fract(u_time / 300.0); }

    // Le temps qui passe, en secondes, sans saut quand u_time repart a zero
    // (toutes les 300 s). Pour tout ce qui derive : neige, pluie, brume.
    float horloge() { return u_time + 300.0 * mod(u_day, 64.0); }

    // 0 en plein jour, 1 au fond de la nuit.
    float nightK(float tt) {
      return smoothstep(0.55, 0.75, tt) * (1.0 - smoothstep(0.95, 1.0, tt));
    }
    // 1 au coucher du soleil.
    float soirK(float tt) {
      return smoothstep(0.34, 0.48, tt) * (1.0 - smoothstep(0.56, 0.70, tt));
    }
    // 1 au lever du soleil.
    float aubeK(float tt) {
      return max(1.0 - smoothstep(0.03, 0.17, tt), smoothstep(0.93, 1.0, tt));
    }
    // 1 quand les lampes sont allumees.
    float lampesK(float tt) {
      return smoothstep(0.46, 0.58, tt) * (1.0 - smoothstep(0.93, 0.98, tt));
    }

    // La course du soleil : il se leve a gauche a l'aube, passe au plus
    // haut en plein jour, et se couche a droite au crepuscule.
    //   0..1 : au-dessus de l'horizon ; de part et d'autre : dessous.
    float sunT(float tt) {
      float s = fract(tt + 0.04) / 0.62;
      return s > 1.306 ? s - 1.613 : s;
    }
    float sunHeightNow(float tt) {
      float s = sunT(tt);
      if (s < 0.0) return sin(PI * s / 0.613);
      if (s > 1.0) return -sin(PI * (s - 1.0) / 0.613);
      return sin(PI * s);
    }
    vec2 sunPos(float tt, float horizon) {
      return vec2(0.5 + (sunT(tt) - 0.5) * 1.5, horizon - 0.03 + 0.34 * sunHeightNow(tt));
    }

    // La lumiere sur la terre et sur l'eau : blanche le jour, chaude au
    // soir, rosee a l'aube, et la teinte du decor la nuit.
    vec3 eclairage(float tt, vec3 nuit) {
      vec3 l = mix(vec3(1.0), vec3(1.00, 0.72, 0.62), soirK(tt) * 0.75);
      l = mix(l, vec3(0.96, 0.82, 0.84), aubeK(tt) * 0.60);
      return mix(l, nuit, nightK(tt));
    }

    // La vague de lumiere que l'app fait passer sur le monde (u_livery).
    vec3 balayage(float u) {
      if (u_livery < 0.001) return vec3(0.0);
      float x = (u - (u_livery - 0.5) * 3.0) * 4.5;
      return vec3(1.0, 0.95, 0.85) * exp(-x * x) * 0.20;
    }

    // La part du ciel cachee par le mauvais temps, 0..1. Le decor la pose
    // au debut de decorSky et de decorWater : le soleil se voile, et sa
    // trainee sur l'eau s'eteint avec lui.
    float gCouvert = 0.0;

    // --- le ciel ---------------------------------------------------------

    // Une couleur le long de la journee : quatre moments (aube, jour,
    // soir, nuit), melanges aux memes instants que la scene actuelle.
    vec3 couleurHeure(float tt, vec3 aube, vec3 jour, vec3 soir, vec3 nuit) {
      if (tt < 0.25) return mix(aube, jour, tt / 0.25);
      if (tt < 0.5) return mix(jour, soir, (tt - 0.25) / 0.25);
      if (tt < 0.90) return mix(soir, nuit, min((tt - 0.5) / 0.20, 1.0));
      return mix(nuit, aube, (tt - 0.90) / 0.10);
    }

    // Le degrade du ciel, de la ligne d'eau (sy = 0) au sommet (sy = 1).
    vec3 cielDegrade(vec3 haut, vec3 milieu, vec3 bas, float sy) {
      vec3 c = mix(bas, milieu, smoothstep(0.0, 0.45, sy));
      return mix(c, haut, smoothstep(0.40, 1.0, sy));
    }

    // Le soleil : son disque et son halo. chaud : sa couleur au ras de
    // l'horizon ; haut : a midi.
    vec3 soleil(vec3 col, vec2 P, float horizon, float tt, float rayon,
                vec3 chaud, vec3 haut) {
      float h = sunHeightNow(tt);
      float visible = smoothstep(-0.30, -0.02, h);
      if (visible <= 0.0) return col;
      float d = distance(P, sunPos(tt, horizon));
      float bas = 1.0 - smoothstep(0.10, 0.75, h);
      vec3 c = mix(haut, chaud, bas);
      float halo = smoothstep(mix(0.38, 0.75, bas), 0.0, d);
      col += c * halo * halo * mix(0.30, 0.42, bas) * visible * (1.0 - 0.75 * gCouvert);
      return mix(col, mix(c, vec3(1.0, 0.97, 0.86), 0.35 + 0.40 * bas),
                 smoothstep(rayon, rayon * 0.92, d) * (1.0 - smoothstep(0.15, 0.75, gCouvert)));
    }

    // La lune, avec la phase de la nuit (une ombre posee plus ou moins
    // loin sur le disque). halo : la force de la lueur autour.
    vec3 lune(vec3 col, vec2 P, float tt, float rayon, float halo) {
      float mt = moonTime(tt);
      if (mt <= 0.0 || mt >= 1.0) return col;
      vec2 mp = moonPos(mt);
      float md = distance(P, mp);
      if (md > 0.24) return col;
      float lueur = smoothstep(0.24, 0.0, md);
      col += vec3(0.70, 0.78, 1.00) * lueur * lueur * halo;
      if (md > rayon) return col;
      float mOff = rayon * mix(0.7, 2.2, hash(vec2(u_day, 83.0))) *
                   (hash(vec2(u_day, 89.0)) > 0.5 ? 1.0 : -1.0);
      float lit = smoothstep(rayon, rayon - 0.003, md) *
                  smoothstep(rayon - 0.003, rayon, distance(P, mp + vec2(mOff, 0.008)));
      return mix(col, vec3(0.96, 0.95, 0.88), lit);
    }

    // Les etoiles, la nuit. sy : la hauteur dans le ciel (0 = l'horizon).
    vec3 etoiles(vec3 col, vec2 P, float sy, float tt, float force) {
      float n = nightK(tt);
      if (n <= 0.0) return col;
      return col + vec3(1.0, 1.0, 0.95) * starField(P, tt) * smoothstep(0.0, 0.5, sy) * n * force;
    }

    // La Voie lactee : une bande de lumiere en biais, avec ses trous noirs
    // et sa poussiere d'etoiles.
    vec3 voieLactee(vec3 col, vec2 P, float sy, float tt, vec3 teinte, float force) {
      float n = nightK(tt) * smoothstep(0.05, 0.45, sy);
      if (n <= 0.0) return col;
      float d = (P.y - 0.84) * 0.92 - (P.x - 0.5) * 0.24;
      if (abs(d) > 0.17) return col;
      float bande = smoothstep(0.17, 0.0, abs(d));
      float f = fbm3(vec2(P.x * 5.0 + d * 3.0, d * 16.0 + 4.0));
      float trou = smoothstep(0.05, 0.0, abs(d + 0.012)) * smoothstep(0.40, 0.62, f);
      float lum = bande * bande * (0.35 + 0.95 * f) * (1.0 - 0.60 * trou);
      vec2 g = P * 130.0;
      float grain = step(0.90, hash(floor(g))) * smoothstep(0.45, 0.0, length(fract(g) - 0.5));
      return col + (mix(teinte, vec3(1.0, 0.86, 0.74), bande * 0.45) * lum * 0.34 +
                    vec3(0.9, 0.93, 1.0) * grain * bande * 0.45) * n * force;
    }

    // Des etoiles filantes. La nuit est coupee en tranches de cinq
    // secondes ; chance : la part des tranches qui en ont une.
    vec3 filantes(vec3 col, vec2 P, float horizon, float tt, float chance) {
      if (tt < 0.68 || tt > 0.94) return col;
      float tranche = floor(tt * 60.0);
      float k = fract(tt * 60.0) / 0.22;
      vec2 cle = vec2(tranche, mod(u_day, 512.0));
      if (k >= 1.0 || hash(cle + 41.0) > chance) return col;
      float cote = hash(cle + 53.0) > 0.5 ? 1.0 : -1.0;
      vec2 dir = vec2(cote * 0.912, -0.410);
      vec2 tete = vec2(0.5 + (hash(cle + 47.0) - 0.5) * u_aspect * 0.7 - cote * 0.12,
                       horizon + 0.32 + 0.08 * hash(cle + 59.0)) + dir * k * 0.30;
      float vie = sin(k * PI);
      vec2 queue = dir * (0.01 + 0.11 * vie);
      vec2 pa = P - tete + queue;
      float h = clamp(dot(pa, queue) / dot(queue, queue), 0.0, 1.0);
      float d = length(pa - queue * h);
      return col + vec3(1.0, 0.97, 0.90) * smoothstep(0.0035, 0.0, d) * h * h * vie;
    }

    // Un orage lointain, sans tonnerre : une lueur qui monte et retombe
    // derriere l'horizon. Lente et douce, jamais un flash.
    float orageLointain(vec2 P, float horizon, float chance) {
      float t = horloge() / 7.0;
      float tranche = floor(t);
      if (hash(vec2(tranche, 211.0)) > chance) return 0.0;
      float k = fract(t) * 7.0;
      float lueur = smoothstep(0.0, 0.45, k) * smoothstep(1.9, 0.6, k);
      if (lueur <= 0.0) return 0.0;
      float x = 0.5 + (hash(vec2(tranche, 223.0)) - 0.5) * u_aspect * 0.8;
      vec2 d = (P - vec2(x, horizon + 0.06)) / vec2(0.42, 0.26);
      return lueur * smoothstep(1.0, 0.0, length(d));
    }

    // Les nuages : un masque de bruit qui derive lentement.
    float nuages(float u, float sy, float flow, float echelle, float seuil) {
      if (sy < 0.06) return 0.0;
      float n = fbm3(vec2((u - flow * 0.050) * echelle + horloge() * 0.003, sy * 3.0 + 5.0));
      return smoothstep(seuil, seuil + 0.28, n) * smoothstep(0.06, 0.5, sy);
    }
    // Le ciel qui se couvre : a appeler apres le soleil et les nuages.
    vec3 couvrir(vec3 col, float sy, vec3 teinte) {
      return mix(col, teinte, gCouvert * 0.72 * smoothstep(-0.10, 0.45, sy));
    }
    // Leur couleur : ils prennent celle du bas du ciel au lever et au coucher.
    vec3 teinteNuage(float tt, vec3 jour, vec3 bas, vec3 nuit) {
      return mix(mix(jour, bas, max(soirK(tt), aubeK(tt)) * 0.70), nuit, nightK(tt));
    }

    // --- la terre --------------------------------------------------------

    // Le bord d'une crete, adouci sur un pixel : pas d'escalier.
    float bord(float d) { return smoothstep(-0.0013, 0.0013, d); }

    // Les versants d'une montagne : 1 au soleil, 0 a l'ombre. prof : la
    // distance sous la crete ; f : la finesse des aretes.
    float versants(float sc, float prof, float f) {
      return smoothstep(0.40, 0.56, brise(sc * f + prof * f * 0.80, 3.0) +
                                    (brise(sc * f * 2.7 - prof * f * 1.5, 5.0) - 0.5) * 0.45);
    }

    // --- l'eau -----------------------------------------------------------

    // Le relief de l'eau : deux bruits. Elle bouge un peu meme a l'arret.
    float vaguesEau(float u, float yw, float flow) {
      vec2 q = vec2((u - flow) * 4.0, yw * mix(2.5, 12.0, smoothstep(0.0, 1.0, yw)));
      float t = horloge() * 0.05;
      return fbm3(q + vec2(t, 0.0)) * 0.6 + fbm3(q * 2.1 + vec2(flow * 1.3 - t, t * 0.7)) * 0.4;
    }

    // La couleur de l'eau : trois teintes du bas de l'ecran a la rive,
    // eclairees par l'heure, et le ciel qui s'y reflete. miroir : 0..1.
    vec3 fondEau(vec3 proche, vec3 moyen, vec3 loin, vec3 lum, vec3 ciel, float yw, float miroir) {
      vec3 c = mix(mix(proche, moyen, smoothstep(0.0, 0.6, yw)), loin, smoothstep(0.65, 1.0, yw));
      c = mix(c * lum, ciel * vec3(0.58, 0.45, 0.92), soirK(dayPhase()) * 0.24);
      return mix(c, ciel, miroir * (0.10 + 0.90 * smoothstep(0.35, 1.0, yw)));
    }

    // Le point du paysage que l'eau reflete : retourne, et brouille par
    // les vagues, de plus en plus en venant vers nous. (x, y)
    vec2 pointMiroir(float u, float y, float horizon, float waves, float etire) {
      float d = horizon - y;
      return vec2(u + (waves - 0.5) * 0.10 * d, horizon + d * etire + (waves - 0.5) * (0.012 + 0.16 * d));
    }

    // Ce qui brille sur l'eau : les cretes, les eclats, la trainee du
    // soleil et celle de la lune.
    //   ecume   : la couleur des cretes ; densite : la part des eclats
    vec3 eclatEau(vec3 col, vec2 P, float u, float yw, float horizon, float flow, float waves,
                  float tt, vec3 ecume, vec3 cSoleil, float densite) {
      float nuit = nightK(tt);
      float depth = 1.0 - yw;
      col += ecume * pow(waves, mix(1.5, 3.5, depth)) * mix(0.3, 1.0, depth) * (1.0 - nuit * 0.65);

      // les eclats : un point au plus par case
      vec2 g = vec2((u - flow) * 80.0, yw * 60.0);
      float gh = hash(floor(g) + 5.0);
      if (gh > 1.0 - densite) {
        vec2 pos = (vec2(fract(gh * 131.0), fract(gh * 257.0)) - 0.5) * 0.6;
        float tw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(fract(gh * 71.0) * 150.0)) + gh * 9.0));
        col += mix(cSoleil, vec3(0.82, 0.90, 1.0), nuit) * depth * tw * 0.7 *
               smoothstep(0.20, 0.02, length((fract(g) - 0.5 - pos) * vec2(1.0, 2.4)));
      }

      // la trainee du soleil : des lames de lumiere, plus larges vers nous
      float h = sunHeightNow(tt);
      float sv = smoothstep(-0.05, 0.12, h) * (1.0 - smoothstep(0.10, 0.80, gCouvert));
      if (sv > 0.0) {
        float bas = 1.0 - smoothstep(0.15, 0.80, h);
        float w = mix(0.030, 0.15, depth) * mix(1.0, 1.5, bas);
        float dx = abs(P.x - sunPos(tt, horizon).x);
        if (dx < w) {
          float lames = smoothstep(0.38, 0.66, noise(vec2(P.x * 7.0, yw * 46.0 - horloge() * 0.7)));
          col = mix(col, cSoleil, smoothstep(w, w * 0.15, dx) * lames * sv *
                    mix(0.35, 0.70, bas) * smoothstep(0.0, 0.7, yw));
        }
      }
      // celle de la lune
      float mt = moonTime(tt);
      if (mt > 0.0 && mt < 1.0) {
        float w = mix(0.018, 0.075, depth);
        float dx = abs(P.x - moonPos(mt).x);
        if (dx < w) {
          float lames = smoothstep(0.36, 0.64, noise(vec2(P.x * 9.0, yw * 50.0 - horloge() * 0.6)));
          col = mix(col, vec3(0.86, 0.91, 0.99), smoothstep(w, w * 0.15, dx) * lames * 0.45 *
                    smoothstep(0.30, 0.75, sin(mt * PI)) * smoothstep(0.0, 0.7, yw));
        }
      }
      return col;
    }

    // --- la meteo ---------------------------------------------------------

    // La force du mauvais temps, 0..1 : il arrive, il passe, il s'en va,
    // entre deux heures du jour. chance : la part des jours concernes.
    float meteo(float tt, float debut, float fin, float chance) {
      if (tt < debut || tt > fin || hash(vec2(u_day, 61.0)) > chance) return 0.0;
      return sin((tt - debut) / (fin - debut) * PI) * mix(0.55, 1.0, hash(vec2(u_day, 67.0)));
    }

    // La pluie. pente : le vent la couche ; vitesse et longueur : fine ou
    // lourde. Sur l'eau, chaque goutte fait un rond.
    vec3 pluie(vec3 col, vec2 P, float horizon, float force, float pente,
               float longueur, float vitesse, vec3 teinte) {
      if (force <= 0.01) return col;
      float t = horloge();
      for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float d = 24.0 + 16.0 * fi;
        vec2 q = vec2((P.x + P.y * pente) * d + fi * 17.0, P.y * d * 0.22 / longueur + t * (vitesse + 3.0 * fi));
        q.y += hash(vec2(floor(q.x), 19.0 + fi)) * 9.0;
        float h = hash(floor(q));
        if (h > 1.0 - 0.42 * force) {
          vec2 f = fract(q) - 0.5;
          float x = abs(f.x - (fract(h * 91.0) - 0.5) * 0.7);
          col = mix(col, teinte, smoothstep(0.065, 0.015, x) * smoothstep(0.46, 0.10, abs(f.y)) *
                    (0.42 - 0.12 * fi));
        }
      }
      if (P.y < horizon - 0.01) {
        float loin = P.y / horizon;
        vec2 g = vec2(P.x * mix(16.0, 34.0, loin), P.y * mix(40.0, 90.0, loin));
        float h = hash(floor(g) + 31.0);
        float k = fract(t * 1.2 + h * 13.0);
        if (h < 0.55 * force) {
          float r = length((fract(g) - 0.5));
          col += teinte * smoothstep(0.09, 0.0, abs(r - k * 0.42)) * (1.0 - k) * 0.22;
        }
      }
      return mix(col, teinte * 0.62, force * 0.12);
    }

    // La neige : trois rideaux, du plus proche (gros, flou, rapide) au
    // plus lointain. vent : le deplacement par seconde, en ecrans.
    vec3 neige(vec3 col, vec2 P, float force, vec2 vent, float grosseur, vec3 teinte) {
      if (force <= 0.01) return col;
      float t = horloge();
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float d = 13.0 + 11.0 * fi;
        vec2 q = (P - vent * t * (1.0 - 0.25 * fi)) * d + fi * 23.0;
        q.x += sin(q.y * 0.9 + t * 0.7 + fi) * 0.22;
        float h = hash(floor(q));
        if (h > 1.0 - 0.36 * force) {
          vec2 pos = (vec2(fract(h * 97.0), fract(h * 211.0)) - 0.5) * 0.6;
          float r = grosseur * (0.10 + 0.08 * fract(h * 41.0));
          col = mix(col, teinte, smoothstep(r, r * 0.25, length(fract(q) - 0.5 - pos)) * (0.50 + 0.18 * fi));
        }
      }
      return col;
    }

    // Le sable ou la poussiere : un voile qui file au ras du sol, et des
    // grains couches par le vent.
    vec3 poussiere(vec3 col, vec2 P, float horizon, float force, float vent, vec3 teinte) {
      if (force <= 0.01) return col;
      float t = horloge();
      float bande = smoothstep(horizon + 0.10 + 0.24 * force, horizon - 0.02, P.y) *
                    smoothstep(horizon - 0.40, horizon - 0.06, P.y);
      if (bande > 0.0) {
        float v = fbm3(vec2(P.x * 2.6 - t * vent, P.y * 11.0 + 2.0));
        col = mix(col, teinte, smoothstep(0.62 - 0.30 * force, 0.92, v) * bande * (0.35 + 0.45 * force));
      }
      vec2 g = vec2(P.x * 30.0 - t * vent * 16.0, P.y * 46.0 + sin(P.x * 5.0 + t) * 0.8);
      float h = hash(floor(g));
      if (h > 1.0 - 0.30 * force) {
        vec2 f = fract(g) - 0.5 - (vec2(fract(h * 131.0), fract(h * 257.0)) - 0.5) * vec2(0.5, 0.8);
        col = mix(col, teinte * 1.15, smoothstep(0.22, 0.0, abs(f.x)) * smoothstep(0.075, 0.01, abs(f.y)) * 0.60 * force);
      }
      return col;
    }

    // L'arc-en-ciel, en face du soleil.
    vec3 arcEnCiel(vec3 col, vec2 P, float horizon, float tt, float force) {
      if (force <= 0.02 || P.y < horizon) return col;
      vec2 c = vec2(1.0 - sunPos(tt, horizon).x, horizon - 0.16);
      float k = (distance(P, c) - 0.44) / 0.07;
      if (k < 0.0 || k > 1.0) return col;
      vec3 arc = clamp(abs(fract(0.80 - k * 0.80 + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      return mix(col, mix(arc, vec3(1.0), 0.25), sin(k * PI) * force * 0.34);
    }

    // --- les batiments et les arbres --------------------------------------
    //
    // Chaque decor definit, avant de s'en servir :
    //
    //   #define SOL(x)          la hauteur du sol a l'abscisse x, dans le
    //                           defilement de la bande qui les porte
    //   #define BATIMENT(p, k)  0..1 : la part du pixel couverte par le
    //                           batiment de type k (k : un hasard stable
    //                           par batiment, 0..1). p est le point dans
    //                           le repere du batiment : une unite de large,
    //                           zero au sol, positif vers le haut
    //   #define FORME(p, h, k)  vec3, 0..1 : la part du pixel couverte par
    //                           les trois matieres de l'arbre (le tronc, le
    //                           feuillage, et ce qu'on veut : la lumiere,
    //                           la mousse...). p = (ecart au tronc, hauteur
    //                           au-dessus du sol) en unites d'ecran ; h : la
    //                           hauteur de l'arbre ; k : un hasard stable
    //
    // Les deux macros ne regardent que la case du pixel et sa plus proche
    // voisine : un batiment ou un arbre ne doit pas deborder de plus d'une
    // demi-case (sinon, baisser FREQ).
    //
    // HAMEAU pose un hameau : une case sur FREQ, vide ou habitee, un a
    // trois batiments. Le decor declare hCover, hKind et hP ; apres
    // l'appel, hCover est la part du pixel couverte, hKind le type du
    // batiment, hP le point dans son repere (pour les toits, les fenetres).
    #define HAMEAU(SC, FREQ, DENS, TAILLE, ASPECT, PX, PY) \
      { \
        float hsol = SOL((SC)); \
        if ((PY) >= hsol && (PY) < hsol + (TAILLE) * (ASPECT) * 2.1) { \
          float hx = (SC) * (FREQ); \
          float h0 = floor(hx); \
          for (int hj = 0; hj < 2; hj++) { \
            float hid = h0 + (hj == 0 ? 0.0 : (hx - h0 < 0.5 ? -1.0 : 1.0)); \
            if (abs(hx - hid - 0.5) > 0.58 + 1.08 * (TAILLE) * (FREQ)) continue; \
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
              vec2 hq = vec2(hlx, ((PY) - SOL(hbx)) / (hbw * (ASPECT))); \
              float hk = hash(vec2(hid, 82.0 + hfi)); \
              float hc = BATIMENT(hq, hk); \
              if (hc > hCover) { hCover = hc; hKind = hk; hP = hq; } \
            } \
          } \
        } \
      }

    // ARBRES plante une rangee en bosquets. Le decor declare vec3 part ;
    // apres l'appel, il contient la couverture des trois matieres. Un seul
    // passage pour tout l'arbre. PORTEE : la demi-largeur de l'arbre, en
    // part de sa hauteur (elle evite de calculer les arbres trop loin).
    #define ARBRES(SC, FREQ, DENS, HAUTEUR, PORTEE, ASPECT, PY, SOL, FORME) \
      { \
        part = vec3(0.0); \
        float asol = SOL((SC)); \
        if ((PY) > asol - 0.001 && (PY) < asol + (HAUTEUR) * 1.45) { \
          float t0 = (SC) * (FREQ) + sin((SC) * 3.0) * 0.6; \
          float s0 = floor(t0); \
          for (int ri = 0; ri < 2; ri++) { \
            float slot = s0 + (ri == 0 ? 0.0 : (t0 - s0 < 0.5 ? -1.0 : 1.0)); \
            if (abs(t0 - slot - 0.5) > 0.43 + (PORTEE) * 1.3 * (HAUTEUR) * (FREQ) / (ASPECT)) continue; \
            float tirage = hash(vec2(slot, 77.0)); \
            if (tirage < 1.0 - (DENS)) continue; \
            float centre = 0.5 + (hash(vec2(slot, 137.0)) - 0.5) * 0.85; \
            float bosquet = smoothstep(0.35, 0.65, noise1((slot + centre) / (FREQ) * 5.0, 31.0)); \
            if (tirage < 1.0 - (DENS) * bosquet) continue; \
            float h = (HAUTEUR) * (0.55 + 0.75 * hash(vec2(slot, 913.0))); \
            part = max(part, FORME(vec2((t0 - slot - centre) / (FREQ) * (ASPECT), (PY) - asol), \
                                   h, hash(vec2(slot, 307.0)))); \
          } \
        } \
      }

    // Un sapin : des etages de branches, un flanc au soleil.
    vec3 sapin(vec2 p, float h) {
      float k = p.y / h;
      float w = 0.25 * h * (1.0 - k) * (0.62 + 0.38 * fract(4.0 - k * 4.0));
      float c = softEdge(w - abs(p.x), 0.0014) * step(k, 1.0);
      return vec3(0.0, c, c * softEdge(-p.x - w * 0.15, 0.002));
    }

    // Une fenetre, dans le repere d'un batiment.
    float fenetre(vec2 p, vec2 c, vec2 r) {
      return softEdge(r.x - abs(p.x - c.x), 0.025) * softEdge(r.y - abs(p.y - c.y), 0.025);
    }

    // Une facade : un mur, un toit au-dessus de yToit, un flanc a l'ombre,
    // deux fenetres qui s'allument le soir.
    vec3 facade(vec2 p, vec3 mur, vec3 toit, float yToit, vec3 lum, float lampes) {
      vec3 c = mix(mur, toit, softEdge(p.y - yToit, 0.025)) * lum;
      c *= 1.0 - 0.16 * softEdge(p.x - 0.02, 0.05);
      float f = fenetre(vec2(abs(p.x), p.y), vec2(0.17, yToit * 0.52), vec2(0.065, 0.085));
      return mix(c, mix(c * 0.45, vec3(1.0, 0.78, 0.42), lampes), f);
    }
