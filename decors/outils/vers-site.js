'use strict';
// =====================================================================
// vers-site.js - met les decors sur le site vitrine.
//
//   node decors/outils/vers-site.js            # ecrit site/scene/*.json
//   node decors/outils/vers-site.js --images   # et les images du site
//                                    --seul=fjord : seulement celles-la
//
// A relancer apres chaque modification d'un .glsl ou du shader de l'app.
// tests/site_scene.test.js echoue si site/scene/ n'est plus a jour.
//
// Le site dessine la meme scene que l'app, en trois passes au lieu d'une :
// le decor, puis le bateau, puis ce qui passe devant (meteo, brume). Sous
// Windows, le navigateur prepare trois petits shaders bien plus vite qu'un
// gros, et changer de decor ne refait pas le bateau. La carpe et le fantome
// ne sont pas sur la page d'accueil : ils sont retires.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const Decors = require('../../app/decors.js');
const { assembler, morceaux, DOSSIER, ROOT } = require('./assembler');
const { CLUB, TERRE, SAISONS, habiller } = require('./scene');

const SORTIE = path.join(ROOT, 'site', 'scene');

function alleger(t) {
  return t.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    .split('\n').map((l) => l.trim()).filter(Boolean).join('\n') + '\n';
}

// Retire un bloc « if (...) { ... } » entier.
function retirer(src, debut) {
  const i = src.indexOf(debut);
  if (i < 0) throw new Error('bloc introuvable dans le shader : ' + debut);
  let n = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') n++;
    if (src[j] === '}' && --n === 0) return src.slice(0, i) + src.slice(j + 1);
  }
  throw new Error('bloc jamais ferme : ' + debut);
}

const FOND = 'uniform sampler2D u_back;\n';
const REPRENDRE = 'col = texture2D(u_back, v_uv).rgb;\n';
const RENDRE = 'gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n}\n';

function commun() {
  const m = morceaux();
  let bateau = alleger(m.boat);
  bateau = retirer(bateau, 'if (u_koiOn > 0.5) {');
  bateau = retirer(bateau, 'if (u_ghostOn > 0.002) {');
  const prelude = alleger(m.prelude);
  const tete = alleger(m.head);
  const outils = alleger(fs.readFileSync(path.join(DOSSIER, 'communs.glsl'), 'utf8')) +
    alleger(fs.readFileSync(path.join(DOSSIER, 'aides.glsl'), 'utf8'));
  return {
    vs: alleger(m.vs),
    // Un decor = tools + son fichier + back (ou front). Le bateau = tools + boat.
    tools: prelude + FOND + outils,
    back: tete + 'if (y > horizon) { col = decorSky(P, u, y, horizon, flow, aspect); }\n' +
      'else { col = decorWater(P, u, y, horizon, flow, aspect); }\n' + RENDRE,
    boat: tete + REPRENDRE + bateau + RENDRE,
    front: tete + REPRENDRE + 'col = decorOver(col, P, u, y, horizon, flow);\n' + RENDRE
  };
}

const arrondi = (v) => (Array.isArray(v) ? v.map(arrondi) : Math.round(v * 1000) / 1000);
function tenue(e) {
  const r = {};
  for (const k of ['hullA', 'hullB', 'shirt', 'shorts', 'cap', 'ridgeFar', 'ridgeNear', 'tree', 'treeDensity', 'saison']) {
    r[k] = arrondi(e[k]);
  }
  return r;
}

// Les fichiers du site : { nom: contenu }.
function generer() {
  const f = {};
  const saisons = {};
  for (const s of Object.keys(SAISONS)) saisons[s] = tenue(habiller({}, s));
  f['common.json'] = JSON.stringify(Object.assign(commun(), {
    club: tenue(Object.assign({ treeDensity: 0.3, saison: [0, 0, 1, 0] }, CLUB, TERRE)),
    seasons: saisons
  })) + '\n';
  for (const d of Decors.LIST) {
    f[d.key + '.json'] = JSON.stringify({ scenery: alleger(fs.readFileSync(path.join(DOSSIER, d.file + '.glsl'), 'utf8')) }) + '\n';
  }
  return f;
}

// Les images du site, dessinees par le meme shader, sans etiquette.
const NUIT = 212;             // l'heure ou la page d'accueil commence (site/landing.js)
async function images() {
  const { chromium } = require('@playwright/test');
  const { UNIFORMS, MOMENTS, etatDefaut, carpe, installerPage } = require('./scene');
  const meteo = MOMENTS.find((m) => m.cle === 'meteo').jour;
  const sec = MOMENTS.find((m) => m.cle === 'jour').jour;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.evaluate(installerPage, { uniforms: UNIFORMS });

  // Une image : un ou plusieurs etats, chacun dans sa tranche verticale.
  async function image(nom, cle, W, H, etats, sortie) {
    const { vs, fs: src } = assembler(Decors.find(cle).file + '.glsl');
    const o = Object.assign({ w: W, h: H, x: 0, y: 0, l: W, t: H, q: 0.82 }, sortie);
    const url = await page.evaluate(async ({ vs, src, W, H, etats, o }) => {
      window.__scene.compiler(vs, src, W, H);
      const c = document.createElement('canvas');
      c.width = o.w; c.height = o.h;
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      for (let i = 0; i < etats.length; i++) {
        const im = new Image();
        im.src = window.__scene.rendre(etats[i], 'image/png');
        await im.decode();
        const n = etats.length;
        x.drawImage(im, o.x + o.l * i / n, o.y, o.l / n, o.t, o.w * i / n, 0, o.w / n, o.h);
      }
      return c.toDataURL('image/webp', o.q);
    }, { vs, src, W, H, etats, o });
    const octets = Buffer.from(url.split(',')[1], 'base64');
    fs.writeFileSync(path.join(SORTIE, nom), octets);
    console.log('ok     site/scene/' + nom + '  ' + Math.round(octets.length / 1024) + ' Ko');
  }
  function etat(aspect, time, day, saison, plus) {
    const e = Object.assign(etatDefaut(aspect), { time, day, phase: 0.375 }, plus);
    if (saison) habiller(e, saison);
    return e;
  }

  const seul = process.argv.find((a) => a.startsWith('--seul='));
  const voulu = (n) => !seul || n.startsWith(seul.slice(7));
  for (const d of Decors.LIST) {
    for (const s of d.seasons ? Object.keys(SAISONS) : [null]) {
      const nom = d.key + (s ? '-' + s : '');
      if (!voulu(nom)) continue;
      await image(nom + '.webp', d.key, 2000, 900, [etat(2000 / 900, NUIT, 3, s)]);
      await image(nom + '-small.webp', d.key, 844, 390, [etat(844 / 390, 75, sec, s, { flow: -1.8 })],
        { w: 264, h: 122, q: 0.8 });
    }
  }
  // Une journee et une annee, en quatre tranches.
  if (voulu('strip')) {
    const A = 2400 / 800;
    await image('strip-day.webp', 'alps', 2400, 800, [8, 80, 148, 226].map((t) => etat(A, t, sec, null, { flow: -0.4 })));
    await image('strip-seasons.webp', 'seasons', 2400, 800, ['spring', 'summer', 'autumn', 'winter'].map((s) => etat(A, 80, sec, s, { flow: -1.8 })));
  }
  // Les trois facons de ramer, et le mauvais temps.
  if (voulu('mode')) {
    const B = 1600 / 900;
    await image('mode-zen.webp', 'lagoon', 1600, 900, [etat(B, 146, sec)], { x: 200, y: 60, l: 1200, t: 800, w: 960, h: 640 });
    await image('mode-guided.webp', 'mediterranean', 1600, 900, [etat(B, 60, sec, null, { chain: 0.9, sharp: 0.6, phase: 0.05 })], { x: 200, y: 60, l: 1200, t: 800, w: 960, h: 640 });
    const e = etat(B, 20, sec);
    Object.assign(e, carpe(20, B, 1, 0.3, e));
    await image('mode-carp.webp', 'cherry', 1600, 900, [e], { x: 400, y: 60, l: 1200, t: 800, w: 960, h: 640 });
  }
  if (voulu('weather')) {
    const B = 1600 / 900;
    for (const [nom, cle] of [['dust', 'canyon'], ['snow', 'ice'], ['rain', 'city']]) {
      await image('weather-' + nom + '.webp', cle, 1600, 900, [etat(B, 98, meteo)], { w: 960, h: 540 });
    }
  }
  await browser.close();
}

module.exports = { generer, SORTIE };

if (require.main === module) {
  fs.mkdirSync(SORTIE, { recursive: true });
  const f = generer();
  for (const n of Object.keys(f)) fs.writeFileSync(path.join(SORTIE, n), f[n]);
  console.log('ok     site/scene/ (' + Object.keys(f).length + ' fichiers)');
  if (process.argv.includes('--images')) images().catch((e) => { console.error(e.message); process.exit(1); });
}
