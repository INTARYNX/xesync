'use strict';
// =====================================================================
// images.js - quatre images fixes par decor, pour iterer vite.
//
// Une seule image PNG par decor : les quatre moments
// empiles (plein jour, mauvais temps, crepuscule, nuit), avec le decor, le rameur qui
// rame et, la nuit, la carpe.
//
//   node decors/outils/images.js                    # tous les decors
//   node decors/outils/images.js 03-lagune.glsl     # un seul
//
// Ecrit decors/videos/images/<nom>.png
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { assembler, listerDecors, expliquerErreur, DOSSIER } = require('./assembler');
const { UNIFORMS, installerPage, planVideo, MOMENTS, SAISONS } = require('./scene');

const LARGEUR = 844;
const HAUTEUR = 390;
const FPS = 24;
const SORTIE = path.join(DOSSIER, 'videos', 'images');

function nomDuDecor(fichier) {
  const t = fs.readFileSync(path.join(DOSSIER, fichier), 'utf8');
  const m = t.match(/^\/\/ NOM\s*:\s*(.+)$/m);
  return m ? m[1].trim() : fichier.replace(/^\d\d-/, '').replace(/\.glsl$/, '');
}

(async () => {
  const demande = process.argv.slice(2).filter((a) => /^\d\d-.*\.glsl$/.test(a));
  const decors = demande.length ? demande : listerDecors();
  fs.mkdirSync(SORTIE, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.goto('about:blank');
  await page.evaluate(installerPage, { uniforms: UNIFORMS });

  // Un decor qui suit les saisons (la ligne "// SAISONS" en tete du
  // fichier) est rendu quatre fois, une par saison.
  const rendus = decors.flatMap((fichier) => {
    const nom = nomDuDecor(fichier);
    const base = fichier.replace(/\.glsl$/, '');
    const saisons = /^\/\/ SAISONS/m.test(fs.readFileSync(path.join(DOSSIER, fichier), 'utf8'));
    if (!saisons) return [{ fichier, nom, base }];
    return Object.keys(SAISONS).map((s) => ({ fichier, saison: s, nom: nom + ' - ' + SAISONS[s], base: base + '-' + SAISONS[s] }));
  });
  let echecs = 0;
  for (const { fichier, saison, nom, base } of rendus) {
    const res = assembler(fichier);
    try {
      await page.evaluate(({ vs, fs, W, H }) => window.__scene.compiler(vs, fs, W, H),
        { vs: res.vs, fs: res.fs, W: LARGEUR, H: HAUTEUR });
    } catch (e) {
      echecs++;
      console.log('ECHEC  ' + fichier + '\n' + expliquerErreur(String(e.message || e), res));
      continue;
    }
    const images = planVideo(nom, LARGEUR / HAUTEUR, FPS, saison);
    let k = 0;
    const choix = [];
    for (const m of MOMENTS) {
      const n = Math.round(m.duree * FPS);
      choix.push(images[k + Math.floor(n * 0.6)]);
      k += n;
    }
    // Les trois images empilees, dans une seule page.
    const url = await page.evaluate(async ({ liste, W, H }) => {
      const S = window.__scene;
      const feuille = document.createElement('canvas');
      feuille.width = W;
      feuille.height = H * liste.length;
      const ctx = feuille.getContext('2d');
      for (let i = 0; i < liste.length; i++) {
        const src = S.rendre(liste[i], 'image/png');
        const img = await new Promise((ok, ko) => {
          const im = new Image();
          im.onload = () => ok(im);
          im.onerror = () => ko(new Error('image non chargee'));
          im.src = src;
        });
        ctx.drawImage(img, 0, i * H);
      }
      return feuille.toDataURL('image/png');
    }, { liste: choix, W: LARGEUR, H: HAUTEUR });
    const sortie = path.join(SORTIE, base + '.png');
    fs.writeFileSync(sortie, Buffer.from(url.split(',')[1], 'base64'));
    console.log('ok     ' + base + ' -> ' + path.relative(process.cwd(), sortie));
  }

  await browser.close();
  if (echecs) {
    console.log(echecs + ' decor(s) en echec.');
    process.exit(1);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
