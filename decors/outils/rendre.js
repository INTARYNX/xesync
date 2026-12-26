'use strict';
// =====================================================================
// rendre.js - une video par decor, rendue sans carte graphique.
//
// Chaque video dure 15 secondes : plein jour, crepuscule, nuit. Le
// rameur rame, le decor defile au rythme reel de l'app, la chaine monte
// pendant le premier moment, la carpe arrive pendant le dernier.
//
//   node decors/outils/rendre.js                       # tous les decors
//   node decors/outils/rendre.js 03-lagune.glsl        # un seul
//   node decors/outils/rendre.js --largeur 640 --hauteur 296 --fps 20
//
// Ecrit decors/videos/<nom>.mp4 et decors/videos/images/<nom>-<moment>.png
// =====================================================================

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { assembler, listerDecors, expliquerErreur, DOSSIER } = require('./assembler');
const { UNIFORMS, installerPage, planVideo, MOMENTS, SAISONS } = require('./scene');

function arg(nom, defaut) {
  const i = process.argv.indexOf(nom);
  return i >= 0 ? process.argv[i + 1] : defaut;
}

const LARGEUR = parseInt(arg('--largeur', '844'), 10);
const HAUTEUR = parseInt(arg('--hauteur', '390'), 10);
const FPS = parseInt(arg('--fps', '24'), 10);
const SORTIE = path.join(DOSSIER, 'videos');
const LOT = 12;

function nomDuDecor(fichier) {
  const t = fs.readFileSync(path.join(DOSSIER, fichier), 'utf8');
  const m = t.match(/^\/\/ NOM\s*:\s*(.+)$/m);
  return m ? m[1].trim() : fichier.replace(/^\d\d-/, '').replace(/\.glsl$/, '');
}

function ffmpeg(sortie) {
  const p = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', sortie
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const fini = new Promise((resolve, reject) => {
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg a rendu la main avec le code ' + code))));
  });
  return { p, fini };
}

function ecrire(flux, buf) {
  return new Promise((resolve, reject) => {
    flux.write(buf, (err) => (err ? reject(err) : resolve()));
  });
}

(async () => {
  const demande = process.argv.slice(2).filter((a) => /^\d\d-.*\.glsl$/.test(a));
  const decors = demande.length ? demande : listerDecors();
  fs.mkdirSync(path.join(SORTIE, 'images'), { recursive: true });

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
    const debut = Date.now();
    try {
      await page.evaluate(({ vs, fs, W, H }) => window.__scene.compiler(vs, fs, W, H),
        { vs: res.vs, fs: res.fs, W: LARGEUR, H: HAUTEUR });
    } catch (e) {
      echecs++;
      console.log('ECHEC  ' + fichier + '\n' + expliquerErreur(String(e.message || e), res));
      continue;
    }

    const images = planVideo(nom, LARGEUR / HAUTEUR, FPS, saison);
    const video = path.join(SORTIE, base + '.mp4');
    const ff = ffmpeg(video);
    for (let i = 0; i < images.length; i += LOT) {
      const lot = images.slice(i, i + LOT);
      const urls = await page.evaluate(({ liste, f, q }) => window.__scene.rendreLot(liste, f, q),
        { liste: lot, f: 'image/jpeg', q: 0.93 });
      for (const u of urls) {
        await ecrire(ff.p.stdin, Buffer.from(u.split(',')[1], 'base64'));
      }
    }
    ff.p.stdin.end();
    await ff.fini;

    // une image fixe par moment, pour la planche
    let k = 0;
    for (const m of MOMENTS) {
      const n = Math.round(m.duree * FPS);
      const milieu = images[k + Math.floor(n * 0.6)];
      const url = await page.evaluate((e) => window.__scene.rendre(e, 'image/png'),
        Object.assign({}, milieu, { etiquette: nom + ' - ' + m.nom }));
      fs.writeFileSync(path.join(SORTIE, 'images', base + '-' + m.cle + '.png'),
        Buffer.from(url.split(',')[1], 'base64'));
      k += n;
    }

    const secondes = ((Date.now() - debut) / 1000).toFixed(1);
    console.log('ok     ' + base + ' -> ' + path.relative(process.cwd(), video) +
      ' (' + images.length + ' images, ' + secondes + ' s)');
  }

  await browser.close();
  if (echecs) {
    console.log(echecs + ' decor(s) en echec.');
    process.exit(1);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
