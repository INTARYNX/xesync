'use strict';
// =====================================================================
// cout.js - combien coute chaque decor, compare a la riviere actuelle.
//
//   node decors/outils/cout.js                    # tous les decors
//   node decors/outils/cout.js 07-bayou.glsl      # un seul (et la reference)
//
// La mesure se fait sur la vraie carte graphique du PC, sans fenetre. Le
// rendu logiciel (celui des images et des videos) ne convient pas : il
// calcule aussi ce qu'un if fait sauter, et donne donc le meme cout a un
// decor econome et a un decor gourmand.
//
// Vulkan, et pas Direct3D : celui-ci met plus de 25 s a compiler le shader.
//
// Les millisecondes ne sont pas celles d'un telephone. Ce qui compte, c'est
// la comparaison : un decor a 100 % coute autant que la riviere actuelle,
// qui tourne deja sur les telephones. Le bateau et le rameur sont compris
// dans chaque mesure.
// Le decor des saisons est mesure dans chacune des quatre.
// =====================================================================

const { chromium } = require('@playwright/test');
const { assembler, listerDecors } = require('./assembler');
const { UNIFORMS, SAISONS, habiller, installerPage, planVideo, MOMENTS } = require('./scene');

const W = 1266;
const H = 585;
const REFERENCE = '00-riviere-actuelle.glsl';
const TOURS = 2;

(async () => {
  const demande = process.argv.slice(2).filter((a) => /^\d\d-.*\.glsl$/.test(a) && a !== REFERENCE);
  const fichiers = [REFERENCE].concat(demande.length ? demande : listerDecors().filter((f) => f !== REFERENCE));
  const decors = [];
  for (const f of fichiers) {
    if (/quatre-saisons/.test(f)) for (const s of Object.keys(SAISONS)) decors.push({ f, saison: s });
    else decors.push({ f, saison: null });
  }
  const plan = planVideo('', W / H, 24);
  const choix = MOMENTS.map((m, i) => Object.assign({}, plan[plan.debuts[i] + 72], { etiquette: null }));

  const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan']
  });
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.goto('about:blank');
  await page.evaluate(installerPage, { uniforms: UNIFORMS });

  const carte = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const x = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return gl ? gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'aucune';
  });
  console.log('carte : ' + carte);
  if (/swiftshader|aucune/i.test(carte)) {
    await browser.close();
    throw new Error('pas de carte graphique : la mesure ne voudrait rien dire');
  }

  const mesures = decors.map(() => MOMENTS.map(() => []));
  // Plusieurs tours, tous les decors a chaque tour : si le PC ralentit un
  // instant, tous en souffrent, pas un seul. On garde la meilleure mesure.
  for (let t = 0; t < TOURS; t++) {
    for (let d = 0; d < decors.length; d++) {
      const { vs, fs } = assembler(decors[d].f);
      const pret = d > 0 && decors[d - 1].f === decors[d].f;
      const liste = decors[d].saison ? choix.map((e) => habiller(Object.assign({}, e), decors[d].saison)) : choix;
      const ms = await page.evaluate(({ vs, fs, W, H, liste, pret }) => {
        const S = window.__scene;
        if (!pret) S.compiler(vs, fs, W, H);
        S.chrono(liste[0], 3);
        return liste.map((e) => S.chrono(e, 8));
      }, { vs, fs, W, H, liste, pret });
      ms.forEach((v, i) => mesures[d][i].push(v));
    }
  }
  await browser.close();

  const mieux = mesures.map((m) => m.map((v) => Math.min(...v)));
  const total = mieux.map((m) => m.reduce((a, b) => a + b, 0));
  console.log('decor'.padEnd(30) + MOMENTS.map((m) => m.cle.padStart(12)).join('') + '     moyenne');
  decors.forEach(({ f, saison }, d) => {
    console.log((f.replace(/\.glsl$/, '') + (saison ? '-' + SAISONS[saison] : '')).padEnd(30) +
      mieux[d].map((v) => (v.toFixed(1) + ' ms').padStart(12)).join('') +
      (Math.round(100 * total[d] / total[0]) + ' %').padStart(12));
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
