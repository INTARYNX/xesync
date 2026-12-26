'use strict';
// =====================================================================
// extraire-reference.js - tire du shader de l'app le decor actuel.
//
// Il ecrit deux fichiers, une seule fois (relancer ce script si le shader
// de l'app change) :
//
//   decors/communs.glsl              la boite a outils du decor : ce qui
//                                    sert a tous les decors (profil des
//                                    cretes, bandes de relief, etoiles,
//                                    lune, aurore, lucioles, et la table
//                                    des poses du rameur)
//   decors/00-riviere-actuelle.glsl  le decor d'aujourd'hui, mot pour mot :
//                                    villages, ciel, terre, eau, pluie,
//                                    arc-en-ciel, lucioles
//
// Le reste du shader (uniforms, outils de calcul, bateau, rameur, koi,
// fantome, teinte) reste dans l'app : voir assembler.js.
//
//   node decors/outils/extraire-reference.js
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { ANCRES, DOSSIER, ROOT } = require('./assembler');

const app = fs.readFileSync(path.join(ROOT, 'app', 'rowing_display.html'), 'utf8');
const src = app.match(/<script id="fs"[^>]*>([\s\S]*?)<\/script>/)[1].replace(/\r\n/g, '\n');

// Une ancre est une ligne entiere : on la cherche entouree de retours a la
// ligne, et une seule fois. Sans le retour a la ligne de tete, "      } else {"
// se trouve aussi dans "        } else {" (deux espaces de plus).
function ancrer(texte, ligne, nom) {
  const motif = '\n' + ligne;
  let n = texte.split(motif).length - 1;
  // la premiere ligne du texte n'a pas de retour a la ligne devant elle
  const enTete = texte.startsWith(ligne);
  if (enTete) n += 1;
  if (n !== 1) throw new Error('ancre ' + nom + ' : ' + n + ' occurrence(s) de ' + JSON.stringify(ligne));
  return enTete ? 0 : texte.indexOf(motif) + 1;
}

// Le texte entre deux ancres (la premiere incluse, la seconde exclue).
function entre(texte, debut, fin, nom) {
  const i = ancrer(texte, debut, nom + ' (debut)');
  const j = fin ? ancrer(texte, fin, nom + ' (fin)') : texte.length;
  if (j <= i) throw new Error('ancres dans le mauvais ordre : ' + nom);
  return { avant: texte.slice(0, i), bloc: texte.slice(i, j), apres: texte.slice(j) };
}

// --- le milieu : tout ce qui est entre TAU et main() ---------------------
const iTao = src.indexOf(ANCRES.tao) + ANCRES.tao.length;
const milieu = src.slice(iTao, ancrer(src, ANCRES.main, 'main'));

// le profil des cretes
const c1 = entre(milieu, '    // The shape of a range.',
  '    // ================= THE LAND, AND THE VILLAGE ON IT =================', 'profil');
// la section terre : Band + bandCrest, puis le village
const c2 = entre(c1.apres, '    struct Band {', '    // The village on a band.', 'Band');
// softEdge est un outil general : il sort du village pour aller dans les communs
const c3 = entre(c2.apres, '    float softEdge(float d, float soft) {', '    // A cottage:', 'softEdge');
const village = c3.avant + c3.apres;
// les lucioles, puis la table des poses et catmull, puis le ciel (etoiles, lune, aurore)
const c4 = entre(village, '    // One layer of fairy lights', "    // The rower's keyframes", 'lucioles');
const c5 = entre(c4.apres, "    // The rower's keyframes", '    // Stars: one fine point per cell', 'poses');

const communs = [
  c1.bloc,   // peakProfile
  c2.bloc,   // Band + bandCrest
  c3.bloc,   // softEdge
  c4.bloc,   // motes
  c5.bloc,   // KF + catmull
  c5.apres   // starField, moonTime, moonPos, auroraAmount, aurora
].join('');

// --- le bloc BACKGROUND : ciel + terre, puis eau -------------------------
const fond = src.slice(src.indexOf(ANCRES.fond), src.indexOf(ANCRES.rameur));
const cFond = entre(fond, '      if (y > horizon) {', '      } else {', 'ciel');
const cEau = entre(cFond.apres, '      } else {', null, 'eau');
const eau = cEau.bloc.slice('      } else {\n'.length).replace(/\s+$/, '');
if (!eau.endsWith('\n      }')) throw new Error('le bloc eau ne se termine pas comme prevu');
const corpsEau = eau.slice(0, eau.lastIndexOf('\n      }'));
const corpsCiel = cFond.bloc.slice('      if (y > horizon) {\n'.length).replace(/\s+$/, '');

// --- le bloc meteo : pluie, arc-en-ciel, lucioles ------------------------
const meteo = src.slice(src.indexOf(ANCRES.meteo), src.indexOf(ANCRES.fin)).replace(/\s+$/, '');

// --- ecriture ------------------------------------------------------------
const ENTETE_COMMUNS = `// =====================================================================
// decors/communs.glsl - la boite a outils du decor.
//
// Ce fichier est tire du shader de l'app (app/rowing_display.html) par
// decors/outils/extraire-reference.js : tout ce qui y figure existe deja
// dans l'app, mot pour mot, sauf les trois dernieres aides (dayPhase,
// nightK, sunHeightNow) ajoutees pour les decors.
// =====================================================================

`;

const AIDES = '';   // les aides sont dans decors/aides.glsl, ecrit a la main

const ENTETE_DECOR = `// =====================================================================
// decors/00-riviere-actuelle.glsl - LE DECOR D'AUJOURD'HUI, mot pour mot.
//
// C'est la scene actuelle de l'app, sortie du shader par
// decors/outils/extraire-reference.js : les villages, le ciel, la terre,
// l'eau, la pluie, l'arc-en-ciel et les lucioles. Rien n'a ete change,
// c'est la reference : les dix autres decors s'en inspirent, et
// decors/outils/verifier-reference.js verifie que ce fichier, reassemble,
// redonne exactement l'image du shader de l'app.
//
// Les trois fonctions du contrat : decorSky, decorWater, decorOver.
// =====================================================================

`;

const decor =
  ENTETE_DECOR +
  c4.avant +   // le village seul : la suite est dans les communs
  '\n    // ============ LE CIEL ET LA TERRE ============\n' +
  '    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {\n' +
  '      vec3 col;\n' +
  corpsCiel + '\n' +
  '      return col;\n    }\n' +
  "\n    // ============ L'EAU ============\n" +
  '    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {\n' +
  '      vec3 col;\n' +
  corpsEau + '\n' +
  '      return col;\n    }\n' +
  '\n    // ============ LA METEO, DEVANT LE BATEAU ============\n' +
  '    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {\n' +
  meteo + '\n' +
  '      return col;\n    }\n';

fs.writeFileSync(path.join(DOSSIER, 'communs.glsl'), ENTETE_COMMUNS + communs + AIDES);
fs.writeFileSync(path.join(DOSSIER, '00-riviere-actuelle.glsl'), decor);
console.log('ecrit decors/communs.glsl              ', (ENTETE_COMMUNS + communs + AIDES).length, 'octets');
console.log('ecrit decors/00-riviere-actuelle.glsl  ', decor.length, 'octets');
