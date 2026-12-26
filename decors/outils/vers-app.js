'use strict';
// =====================================================================
// vers-app.js - met les decors dans l'app.
//
//   node decors/outils/vers-app.js              # ecrit app/decors_glsl.js
//   node decors/outils/vers-app.js --vignettes  # et les vignettes du menu
//
// A relancer apres chaque modification d'un .glsl. tests/decors.test.js
// echoue si app/decors_glsl.js n'est plus a jour.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const Decors = require('../../app/decors.js');
const { assembler, DOSSIER, ROOT } = require('./assembler');

const SORTIE = path.join(ROOT, 'app', 'decors_glsl.js');
const VIGNETTES = path.join(ROOT, 'app', 'decors');

// Sans commentaires ni lignes vides : l'app n'en a pas besoin.
function alleger(t) {
  return t.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    .split('\n').map((l) => l.trim()).filter(Boolean).join('\n') + '\n';
}
function lire(nom) { return alleger(fs.readFileSync(path.join(DOSSIER, nom), 'utf8')); }

function generer() {
  const sceneries = {};
  for (const d of Decors.LIST) sceneries[d.file] = lire(d.file + '.glsl');
  const donnees = { common: lire('communs.glsl'), helpers: lire('aides.glsl'), sceneries };
  return '// Written by decors/outils/vers-app.js from decors/*.glsl - do not edit.\n' +
    'var DecorsGlsl = ' + JSON.stringify(donnees, null, 1) + ';\n' +
    "if (typeof module !== 'undefined' && module.exports) module.exports = DecorsGlsl;\n";
}

async function vignettes() {
  const { chromium } = require('@playwright/test');
  const { UNIFORMS, SAISONS, installerPage, planVideo } = require('./scene');
  const W = 844, H = 390, w = 480, h = 222;
  fs.mkdirSync(VIGNETTES, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.evaluate(installerPage, { uniforms: UNIFORMS });
  for (const d of Decors.LIST) {
    const { vs, fs: src } = assembler(d.file + '.glsl');
    await page.evaluate(({ vs, src, W, H }) => window.__scene.compiler(vs, src, W, H), { vs, src, W, H });
    for (const s of d.seasons ? Object.keys(SAISONS) : [undefined]) {
      const e = Object.assign({}, planVideo('', W / H, 24, s)[72], { etiquette: null });
      const url = await page.evaluate(async ({ e, w, h }) => {
        const im = new Image();
        im.src = window.__scene.rendre(e, 'image/png');
        await im.decode();
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(im, 0, 0, w, h);
        return c.toDataURL('image/jpeg', 0.84);
      }, { e, w, h });
      const nom = path.basename(Decors.thumbnail(d.key, s));
      fs.writeFileSync(path.join(VIGNETTES, nom), Buffer.from(url.split(',')[1], 'base64'));
      console.log('ok     app/decors/' + nom);
    }
  }
  await browser.close();
}

module.exports = { generer, SORTIE };

if (require.main === module) {
  fs.writeFileSync(SORTIE, generer());
  console.log('ok     app/decors_glsl.js');
  if (process.argv.includes('--vignettes')) vignettes().catch((e) => { console.error(e.message); process.exit(1); });
}
