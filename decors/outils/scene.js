'use strict';
// =====================================================================
// scene.js - ce que le shader recoit, image par image.
//
// Les nombres sont ceux de app/rowing_display.js : la ligne d'eau, la
// levee du bateau, le rythme du defilement, la carpe. Le rendu des
// videos (rendre.js) et la verification (verifier-reference.js) passent
// par ici, pour que les decors soient vus comme la scene les voit.
// =====================================================================

// Les memes constantes que rowing_display.js.
const HORIZON = 0.60;
const BOAT_LIFT = 0.105;
const FLOW_RATE = 0.10;
const CHAIN_SCROLL_SCALE = 0.35;
const SHARP_MAX = 0.75;
const KOI_SCALE = 1.3;
const KOI_CLEARANCE = 0.012;
const FISH_STATION_X = 0.8;
const FISH_EDGE_MARGIN = 0.2;
const FISH_RISE_DEPTH = 0.045;

// Les uniforms, dans l'ordre du shader.
const UNIFORMS = [
  'u_time', 'u_day', 'u_speed', 'u_chain', 'u_sharp', 'u_flow', 'u_phase', 'u_spm',
  'u_scale', 'u_aspect', 'u_ghostX', 'u_ghostPhase', 'u_ghostOn',
  'u_koiOn', 'u_koiX', 'u_koiY', 'u_koiScale', 'u_koiHold', 'u_koiTough', 'u_koiFade',
  'u_koiYaw', 'u_koiSwim', 'u_koiBurst',
  'u_hullA', 'u_hullB', 'u_shirt', 'u_shorts', 'u_cap', 'u_tint', 'u_livery',
  'u_ridgeFar', 'u_ridgeNear', 'u_tree', 'u_treeDensity', 'u_saison'
];

// Les saisons : la terre, le bateau et la tenue que l'app envoie au shader.
const Costume = require('../../app/costume.js');
const SAISONS = { spring: 'printemps', summer: 'ete', autumn: 'automne', winter: 'hiver' };
function habiller(e, saison) {
  const i = Costume.SEASONS.indexOf(saison);
  const b = Costume.BIOMES[i];
  const l = Costume.LIVERIES[i];
  return Object.assign(e, {
    saison: [0, 1, 2, 3].map((n) => (n === i ? 1 : 0)),
    ridgeFar: b.ridgeFar, ridgeNear: b.ridgeNear, tree: b.tree, treeDensity: b.density,
    hullA: l.hull[0], hullB: l.hull[1], shirt: l.shirt, shorts: l.shorts, cap: l.cap
  });
}

// La livree du club et la terre de la scene actuelle.
const CLUB = {
  hullA: [0.75, 0.92, 0.70], hullB: [0.30, 0.50, 0.30],
  shirt: [0.85, 0.20, 0.15], shorts: [0.15, 0.15, 0.18], cap: [0.10, 0.25, 0.55]
};
const TERRE = {
  ridgeFar: [0.78, 0.55, 0.65], ridgeNear: [0.22, 0.18, 0.30], tree: [0.19, 0.16, 0.28]
};

function etatDefaut(aspect) {
  return {
    time: 96, day: 3, speed: 0.62, flow: 0, phase: 0, spm: 24, scale: 0.6,
    aspect: aspect || 2.16,
    chain: 0, sharp: 0,
    ghostX: 0, ghostPhase: 0.08, ghostOn: 0,
    koiOn: 0, koiX: 0, koiY: 0, koiScale: KOI_SCALE, koiHold: 0, koiTough: 0.5,
    koiFade: 0, koiYaw: 0, koiSwim: 0, koiBurst: 0,
    hullA: CLUB.hullA, hullB: CLUB.hullB, shirt: CLUB.shirt, shorts: CLUB.shorts, cap: CLUB.cap,
    tint: [1, 1, 1], livery: 0,
    ridgeFar: TERRE.ridgeFar, ridgeNear: TERRE.ridgeNear, tree: TERRE.tree, treeDensity: 0.30,
    saison: [0, 0, 1, 0],
    etiquette: null
  };
}

// La carpe, posee comme rowing_display.js la pose (memes nombres).
//   presence : 0..1, sa montee depuis les profondeurs
//   avance   : 0..1, la tenue de la chaine (0 = a sa station)
function carpe(t, aspect, presence, avance, etat) {
  const e = etat || etatDefaut(aspect);
  const bob = Math.sin(2 * Math.PI * t / 300 * 60) * 0.0035 * e.scale * 0.5;
  const originY = HORIZON * 0.5 + BOAT_LIFT + bob;
  const boatCenterY = originY + 0.012 * e.scale;
  const swim = t * 2.2;
  const station = Math.min(FISH_STATION_X, aspect * 0.5 - FISH_EDGE_MARGIN);
  const fishX = station * (1 - (avance || 0) * 0.5);
  const koiY = boatCenterY - 0.012 * e.scale - 0.044 * KOI_SCALE - KOI_CLEARANCE -
               FISH_RISE_DEPTH * (1 - presence) + Math.sin(swim * 0.55) * 0.006;
  return {
    koiOn: presence > 0.002 ? 1 : 0,
    koiX: 0.5 + fishX,
    koiY: koiY,
    koiScale: KOI_SCALE,
    koiHold: avance || 0,
    koiTough: 0.5,
    koiFade: presence,
    koiYaw: Math.sin(swim * 0.42) * 0.08,
    koiSwim: swim,
    koiBurst: 0
  };
}

// Les quatre moments d'une video : plein jour, mauvais temps, crepuscule,
// nuit. Le rameur rame a 24 coups par minute, le decor defile a son rythme
// reel, la chaine monte pendant le premier moment.
//
// Le temps qu'il fait depend du jour (u_day), par le meme tirage que le
// shader (meteo(), dans aides.glsl) : on choisit un jour sec pour le plein
// jour, et un jour de vrai mauvais temps pour le deuxieme moment.
function tirage(x, y) {
  // en simple precision, comme la carte graphique : sinon le tirage differe
  const r = Math.fround;
  const fract = (v) => r(v - Math.floor(v));
  let a = fract(r(x * r(123.34)));
  let b = fract(r(y * r(456.21)));
  const k = r(r(a * r(a + r(45.32))) + r(b * r(b + r(45.32))));
  a = r(a + k);
  b = r(b + k);
  return fract(r(a * b));
}
function jourOu(test) {
  for (let j = 1; j < 200; j++) if (test(tirage(j, 61), tirage(j, 67))) return j;
  return 3;
}
const JOUR_SEC = jourOu((present) => present > 0.85);
const JOUR_METEO = jourOu((present, force) => present < 0.45 && force > 0.85);

const MOMENTS = [
  { cle: 'jour', nom: 'plein jour', debut: 72, duree: 5, jour: JOUR_SEC, chaine: (p) => 0.9 * p },
  { cle: 'meteo', nom: 'meteo', debut: 96, duree: 5, jour: JOUR_METEO, chaine: () => 0.15 },
  { cle: 'crepuscule', nom: 'crepuscule', debut: 146, duree: 5, jour: JOUR_SEC, chaine: () => 0.35 },
  { cle: 'nuit', nom: 'nuit', debut: 240, duree: 5, jour: 3, chaine: () => 0.15, carpe: true }
];

// saison : une saison de l'app ('spring'...), ou rien pour la tenue du club.
function planVideo(nom, aspect, fps, saison) {
  const images = [];
  let flow = 0;
  let phase = 0;
  images.debuts = [];
  for (const m of MOMENTS) {
    images.debuts.push(images.length);
    const n = Math.round(m.duree * fps);
    for (let i = 0; i < n; i++) {
      const p = i / Math.max(1, n - 1);
      const t = m.debut + i / fps;
      const dt = 1 / fps;
      const chain = m.chaine(p);
      flow -= dt * 0.62 * FLOW_RATE * (1 + chain * CHAIN_SCROLL_SCALE);
      phase = (phase + 24 / 60 * dt) % 1;
      const e = etatDefaut(aspect);
      e.time = t;
      e.day = m.jour;
      if (saison) habiller(e, saison);
      e.flow = flow;
      e.phase = phase;
      e.chain = chain;
      e.sharp = chain * SHARP_MAX;
      if (m.carpe) {
        const presence = Math.min(1, i / (fps * 1.2));
        Object.assign(e, carpe(t, aspect, presence, 0.35, e));
      }
      e.etiquette = nom + ' - ' + m.nom;
      images.push(e);
    }
  }
  return images;
}

// Le code qui tourne dans la page : compile un shader, dessine une image,
// la renvoie. Une seule page, un seul canvas, un decor a la fois.
function installerPage(opts) {
  const S = (window.__scene = {});
  S.UNIFORMS = opts.uniforms;
  let gl = null;
  let prog = null;
  let canvas = null;
  let cible = null;
  let ctx = null;
  let W = 0;
  let H = 0;
  let U = {};

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || 'erreur de compilation');
    }
    return sh;
  }

  S.compiler = function (vs, fs, largeur, hauteur) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
      if (!gl) throw new Error('WebGL indisponible dans cette page');
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    }
    if (prog) gl.deleteProgram(prog);
    W = largeur;
    H = hauteur;
    canvas.width = W;
    canvas.height = H;
    prog = gl.createProgram();
    const v = compile(gl.VERTEX_SHADER, vs);
    const f = compile(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(prog, v);
    gl.attachShader(prog, f);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'erreur de liaison');
    }
    gl.deleteShader(v);
    gl.deleteShader(f);
    gl.useProgram(prog);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    U = {};
    for (const n of S.UNIFORMS) U[n] = gl.getUniformLocation(prog, n);
    if (!cible) {
      cible = document.createElement('canvas');
      ctx = cible.getContext('2d');
    }
    cible.width = W;
    cible.height = H;
    return true;
  };

  function poser(e) {
    const f = (n, v) => gl.uniform1f(U[n], v);
    const v3 = (n, v) => gl.uniform3f(U[n], v[0], v[1], v[2]);
    f('u_time', e.time);
    f('u_day', e.day);
    f('u_speed', e.speed);
    f('u_chain', e.chain);
    f('u_sharp', e.sharp);
    f('u_flow', e.flow);
    f('u_phase', e.phase);
    f('u_spm', e.spm);
    f('u_scale', e.scale);
    f('u_aspect', e.aspect);
    f('u_ghostX', e.ghostX);
    f('u_ghostPhase', e.ghostPhase);
    f('u_ghostOn', e.ghostOn);
    f('u_koiOn', e.koiOn);
    f('u_koiX', e.koiX);
    f('u_koiY', e.koiY);
    f('u_koiScale', e.koiScale);
    f('u_koiHold', e.koiHold);
    f('u_koiTough', e.koiTough);
    f('u_koiFade', e.koiFade);
    f('u_koiYaw', e.koiYaw);
    f('u_koiSwim', e.koiSwim);
    f('u_koiBurst', e.koiBurst);
    v3('u_hullA', e.hullA);
    v3('u_hullB', e.hullB);
    v3('u_shirt', e.shirt);
    v3('u_shorts', e.shorts);
    v3('u_cap', e.cap);
    v3('u_tint', e.tint);
    f('u_livery', e.livery);
    v3('u_ridgeFar', e.ridgeFar);
    v3('u_ridgeNear', e.ridgeNear);
    v3('u_tree', e.tree);
    f('u_treeDensity', e.treeDensity);
    gl.uniform4f(U.u_saison, e.saison[0], e.saison[1], e.saison[2], e.saison[3]);
  }

  function dessiner(e) {
    poser(e);
    gl.viewport(0, 0, W, H);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  // L'image, avec son etiquette, en JPEG (les videos) ou en PNG (les
  // planches et les comparaisons).
  S.rendre = function (e, format, qualite) {
    dessiner(e);
    ctx.drawImage(canvas, 0, 0);
    if (e.etiquette) {
      ctx.font = '600 ' + Math.round(H * 0.045) + 'px system-ui, sans-serif';
      const largeur = ctx.measureText(e.etiquette).width;
      ctx.fillStyle = 'rgba(8, 10, 16, 0.62)';
      ctx.fillRect(0, 0, largeur + H * 0.05, H * 0.075);
      ctx.fillStyle = '#f2f4fa';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.etiquette, H * 0.025, H * 0.039);
    }
    return cible.toDataURL(format || 'image/jpeg', qualite || 0.92);
  };

  // Le canvas, dessine : pour le recopier sans passer par un fichier.
  S.dessin = function (e) { dessiner(e); return canvas; };

  S.rendreLot = function (liste, format, qualite) {
    return liste.map((e) => S.rendre(e, format, qualite));
  };

  // Le temps d'une image, en millisecondes. Lire un pixel oblige le
  // navigateur a finir le dessin avant d'arreter le chronometre.
  S.chrono = function (e, fois) {
    const un = new Uint8Array(4);
    const debut = performance.now();
    for (let i = 0; i < fois; i++) {
      dessiner(e);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, un);
    }
    return (performance.now() - debut) / fois;
  };

  // Les pixels bruts d'une image, pour comparer deux shaders.
  S.pixels = function (e) {
    dessiner(e);
    const out = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return Array.from(out);
  };

}

module.exports = {
  UNIFORMS, HORIZON, BOAT_LIFT, FLOW_RATE, CHAIN_SCROLL_SCALE, SHARP_MAX, KOI_SCALE,
  SAISONS, habiller, CLUB, TERRE, MOMENTS, etatDefaut, carpe, planVideo, installerPage
};
