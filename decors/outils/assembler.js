'use strict';
// =====================================================================
// assembler.js - fabrique un shader complet a partir d'un fichier de decor.
//
// Le shader de l'app (app/rowing_display.html, bloc <script id="fs">) est
// coupe en quatre morceaux, lus tels quels, sans rien modifier dans l'app :
//
//   prelude : uniforms + outils de calcul (bruit, distances, koi, rameur)
//   communs : decors/communs.glsl - la boite a outils du decor
//   decor   : decors/NN-nom.glsl - LE FICHIER D'UN DECOR
//   corps   : la tete de main(), la queue (bateau, rameur, koi, fantome)
//             et la fin (teinte, sortie)
//
// Un decor ne fournit que trois fonctions (voir decors/README.md) :
//
//   vec3 decorSky  (vec2 P, float u, float y, float horizon, float flow, float aspect)
//   vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect)
//   vec3 decorOver (vec3 col, vec2 P, float u, float y, float horizon, float flow)
//
// Usage :
//   const { vs, fs } = require('./assembler').assembler('03-lagune.glsl');
//   node decors/outils/assembler.js            # liste les decors
//   node decors/outils/assembler.js 03-lagune  # ecrit le shader sur la sortie standard
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const DOSSIER = path.join(ROOT, 'decors');

// Les ancres : le texte exact qui borde chaque morceau dans le shader de l'app.
const ANCRES = {
  tao: 'const float TAU = 6.2831853;',
  main: '    void main(){',
  fond: '      // ============ BACKGROUND ============',
  rameur: '      // ============ ROWER ANIMATION ============',
  meteo: '      // A shower late in the morning',
  fin: '      // The theme of the hour, laid over the frame'
};

function lireApp() {
  const html = fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8');
  const vs = html.match(/<script id="vs"[^>]*>([\s\S]*?)<\/script>/);
  const fsSrc = html.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/);
  if (!vs || !fsSrc) throw new Error('shader introuvable dans app/rowing_display.html');
  // Le fichier est peut-etre en CRLF : le shader, lui, travaille en LF.
  const norm = (s) => s.replace(/\r\n/g, '\n');
  return { vs: norm(vs[1]), fs: norm(fsSrc[1]) };
}

function position(src, ancre, nom) {
  const i = src.indexOf(ancre);
  if (i < 0) throw new Error('ancre introuvable (' + nom + ') : ' + ancre);
  return i;
}

// Les morceaux du shader de l'app, dans l'ordre du fichier.
function morceaux() {
  const app = lireApp();
  const src = app.fs;
  const iTao = position(src, ANCRES.tao, 'TAU');
  const iMain = position(src, ANCRES.main, 'main');
  const iFond = position(src, ANCRES.fond, 'fond');
  const iRameur = position(src, ANCRES.rameur, 'rameur');
  const iMeteo = position(src, ANCRES.meteo, 'meteo');
  const iFin = position(src, ANCRES.fin, 'fin');
  if (!(iTao < iMain && iMain < iFond && iFond < iRameur && iRameur < iMeteo && iMeteo < iFin)) {
    throw new Error("les ancres ne sont pas dans l'ordre attendu");
  }
  return {
    vs: app.vs,
    prelude: src.slice(0, iTao + ANCRES.tao.length) + '\n',
    tete: src.slice(iMain, iFond),
    queue: src.slice(iRameur, iMeteo),
    fin: src.slice(iFin)
  };
}

const APPEL_FOND = [
  '      // ============ LE DECOR (ciel et terre au-dessus de la ligne d\'eau, eau en dessous) ============',
  '      if (y > horizon) {',
  '        col = decorSky(P, u, y, horizon, flow, aspect);',
  '      } else {',
  '        col = decorWater(P, u, y, horizon, flow, aspect);',
  '      }',
  ''
].join('\n');

const APPEL_DEVANT = [
  '',
  '      // ============ LE DECOR, DEVANT LE BATEAU (meteo, lumieres, brume) ============',
  '      col = decorOver(col, P, u, y, horizon, flow);',
  ''
].join('\n');

function listerDecors() {
  return fs.readdirSync(DOSSIER)
    .filter((f) => /^\d\d-.*\.glsl$/.test(f))
    .sort();
}

function assembler(nom) {
  const m = morceaux();
  const communs = fs.readFileSync(path.join(DOSSIER, 'communs.glsl'), 'utf8');
  const decor = fs.readFileSync(path.join(DOSSIER, nom), 'utf8');
  const aides = fs.readFileSync(path.join(DOSSIER, 'aides.glsl'), 'utf8');
  const debut = [
    m.prelude,
    '    // ================= BOITE A OUTILS DU DECOR (decors/communs.glsl) =================',
    communs,
    '    // ================= AIDES (decors/aides.glsl) =================',
    aides,
    '    // ================= DECOR : ' + nom + ' ================='
  ].join('\n');
  const shader = [debut, decor, m.tete, APPEL_FOND, m.queue, APPEL_DEVANT, m.fin].join('\n');
  // Ou se trouve le decor dans le shader assemble : une erreur de
  // compilation donne un numero de ligne, on veut la ligne du fichier.
  const ligneDebut = debut.split('\n').length + 1;
  const ligneFin = ligneDebut + decor.split('\n').length - 1;
  return { vs: m.vs, fs: shader, nom, ligneDebut, ligneFin };
}

// Une erreur de compilation parle en lignes du shader assemble : on la
// ramene au fichier du decor, avec les lignes fautives autour.
function expliquerErreur(message, res) {
  const lignes = message.split('\n').filter((l) => /ERROR|error/.test(l));
  const details = [];
  for (const l of lignes) {
    const m = l.match(/:\s*\d+\s*:\s*(\d+)\s*:/);
    if (!m) { details.push(l.trim()); continue; }
    const n = parseInt(m[1], 10);
    if (n < res.ligneDebut || n > res.ligneFin) {
      details.push(l.trim() + '  (hors du fichier du decor)');
      continue;
    }
    const dansFichier = n - res.ligneDebut + 1;
    const src = fs.readFileSync(path.join(DOSSIER, res.nom), 'utf8').split('\n');
    const extrait = src.slice(Math.max(0, dansFichier - 3), dansFichier + 2)
      .map((t, i) => '   ' + (Math.max(0, dansFichier - 3) + i + 1) + ': ' + t);
    details.push(l.trim() + '\n   dans ' + res.nom + ' :\n' + extrait.join('\n'));
  }
  return details.length ? details.join('\n') : message;
}

module.exports = { assembler, listerDecors, morceaux, lireApp, expliquerErreur, ANCRES, DOSSIER, ROOT };

if (require.main === module) {
  const nom = process.argv[2];
  if (!nom) {
    console.log(listerDecors().join('\n'));
  } else {
    process.stdout.write(assembler(nom).fs);
  }
}
