'use strict';
// =====================================================================
// verifier-reference.js - le decor 00 redonne-t-il l'image de l'app ?
//
// Le decor 00 est la scene actuelle, sortie du shader et remise dans un
// fichier. Ce script compile les deux shaders (celui de l'app, puis celui
// que l'assembleur fabrique avec 00), dessine les memes images avec les
// memes uniforms, et compare les pixels un a un.
//
//   node decors/outils/verifier-reference.js
// =====================================================================

const { chromium } = require('@playwright/test');
const { assembler, lireApp } = require('./assembler');
const { UNIFORMS, installerPage, etatDefaut, carpe } = require('./scene');

const W = 520;
const H = 330;
const ASPECT = W / H;

function etats() {
  const liste = [];
  const base = (time, jour) => {
    const e = etatDefaut(ASPECT);
    e.time = time;
    e.day = jour;
    return e;
  };
  // le matin : la nuée d'oiseaux
  liste.push(base(30, 3));
  // la pluie, et l'arc-en-ciel
  const pluie = base(110, 3);
  pluie.chain = 0.5;
  pluie.sharp = 0.375;
  liste.push(pluie);
  // le crépuscule : les lucioles
  const crep = base(165, 2);
  crep.chain = 1;
  crep.sharp = 0.75;
  crep.livery = 0.45;
  liste.push(crep);
  // la nuit : étoiles, lune, aurore, étoile filante
  const nuit = base(250, 7);
  nuit.ghostOn = 1;
  nuit.ghostX = 0.12;
  liste.push(nuit);
  // la carpe, de jour
  const koi = base(96, 3);
  Object.assign(koi, carpe(96, ASPECT, 1, 0.6));
  liste.push(koi);
  return liste;
}

(async () => {
  const app = lireApp();
  const ref = assembler('00-riviere-actuelle.glsl');
  const liste = etats();

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.goto('about:blank');
  await page.evaluate(installerPage, { uniforms: UNIFORMS });

  const premier = await page.evaluate(({ vs, fs, W, H, liste }) => {
    const S = window.__scene;
    S.compiler(vs, fs, W, H);
    window.__A = liste.map((e) => S.pixels(e));
    return true;
  }, { vs: app.vs, fs: app.fs, W, H, liste });

  const second = await page.evaluate(({ vs, fs, W, H, liste }) => {
    const S = window.__scene;
    S.compiler(vs, fs, W, H);
    return liste.map((e, i) => {
      const b = S.pixels(e);
      const a = window.__A[i];
      let max = 0;
      let n = 0;
      for (let k = 0; k < a.length; k++) {
        const d = Math.abs(a[k] - b[k]);
        if (d > 0) { n++; if (d > max) max = d; }
      }
      return { max, n, total: a.length };
    });
  }, { vs: ref.vs, fs: ref.fs, W, H, liste });

  await browser.close();

  let ok = true;
  second.forEach((r, i) => {
    const t = liste[i].time;
    const identique = r.n === 0;
    if (!identique) ok = false;
    console.log((identique ? 'identique  ' : 'DIFFERENT ') +
      'image ' + (i + 1) + ' (u_time ' + t + ') : ' + r.n + ' octets sur ' + r.total +
      ' different, ecart max ' + r.max);
  });
  console.log(ok ? 'OK : le decor 00 redonne exactement le shader de l\'app.'
                 : 'ECHEC : le decor 00 ne redonne pas le shader de l\'app.');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(1); });
