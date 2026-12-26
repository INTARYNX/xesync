'use strict';
// =====================================================================
// planche.js - une seule image avec tous les decors, pour les comparer.
//
//   node decors/outils/planche.js
//
// Lit decors/videos/images/<nom>.png (les quatre moments empiles) et
// ecrit decors/videos/planche.png : quatre colonnes, un decor par case.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { listerDecors, DOSSIER } = require('./assembler');
const { SAISONS } = require('./scene');

const DOSSIER_IMAGES = path.join(DOSSIER, 'videos', 'images');
const SORTIE = path.join(DOSSIER, 'videos', 'planche.png');
const COLONNES = 4;
const LARGEUR_CASE = 460;

(async () => {
  // <nom>.png, ou <nom>-<saison>.png pour un decor qui suit les saisons
  const suffixes = [''].concat(Object.values(SAISONS).map((v) => '-' + v));
  const fichiers = listerDecors()
    .flatMap((f) => suffixes.map((x) => f.replace(/\.glsl$/, x + '.png')))
    .filter((f) => fs.existsSync(path.join(DOSSIER_IMAGES, f)));
  if (!fichiers.length) throw new Error('aucune image : lancer d\'abord images.js');

  const images = fichiers.map((f) => ({
    nom: f.replace(/\.png$/, ''),
    url: 'data:image/png;base64,' + fs.readFileSync(path.join(DOSSIER_IMAGES, f)).toString('base64')
  }));

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto('about:blank');
  const url = await page.evaluate(async ({ images, colonnes, largeur }) => {
    const chargees = [];
    for (const im of images) {
      const img = await new Promise((ok, ko) => {
        const el = new Image();
        el.onload = () => ok(el);
        el.onerror = () => ko(new Error('image non chargee : ' + im.nom));
        el.src = im.url;
      });
      chargees.push(img);
    }
    const echelle = largeur / chargees[0].width;
    const h = Math.round(chargees[0].height * echelle);
    const marge = 12;
    const lignes = Math.ceil(chargees.length / colonnes);
    const feuille = document.createElement('canvas');
    feuille.width = colonnes * largeur + (colonnes + 1) * marge;
    feuille.height = lignes * h + (lignes + 1) * marge;
    const ctx = feuille.getContext('2d');
    ctx.fillStyle = '#0d1016';
    ctx.fillRect(0, 0, feuille.width, feuille.height);
    chargees.forEach((img, i) => {
      const c = i % colonnes;
      const l = Math.floor(i / colonnes);
      const x = marge + c * (largeur + marge);
      const y = marge + l * (h + marge);
      ctx.drawImage(img, x, y, largeur, h);
    });
    return feuille.toDataURL('image/png');
  }, { images, colonnes: COLONNES, largeur: LARGEUR_CASE });
  await browser.close();

  fs.writeFileSync(SORTIE, Buffer.from(url.split(',')[1], 'base64'));
  console.log('ok     ' + path.relative(process.cwd(), SORTIE) + ' (' + fichiers.length + ' decors)');
})().catch((e) => { console.error(e.message); process.exit(1); });
