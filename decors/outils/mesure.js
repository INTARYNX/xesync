const { execFileSync } = require('node:child_process');
const fichier = process.argv[2];
const W = 844, H = 390;
const brut = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', fichier, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const cible = process.argv[3] || 'rouge';
function test(r, g, b) {
  if (cible === 'rouge') return r > 180 && g < 90 && b < 90;
  if (cible === 'bleu') return b > 180 && r < 90 && g < 90;
  if (cible === 'jaune') return r > 180 && g > 180 && b < 90;
  if (cible === 'magenta') return r > 180 && b > 180 && g < 90;
  return false;
}
for (let image = 0; image < brut.length / (W * H * 3); image++) {
  const colonnes = [];
  for (let x = 0; x < W; x++) {
    let haut = -1, bas = -1;
    for (let y = 0; y < H; y++) {
      const i = (image * W * H + y * W + x) * 3;
      if (test(brut[i], brut[i + 1], brut[i + 2])) { if (haut < 0) haut = y; bas = y; }
    }
    if (haut >= 0) colonnes.push({ x, haut, bas });
  }
  // regrouper les colonnes voisines
  const groupes = [];
  let g = null;
  for (const c of colonnes) {
    if (g && c.x === g.x1 + 1) { g.x1 = c.x; g.haut = Math.min(g.haut, c.haut); g.bas = Math.max(g.bas, c.bas); }
    else { g = { x0: c.x, x1: c.x, haut: c.haut, bas: c.bas }; groupes.push(g); }
  }
  console.log('image ' + image + ' : ' + groupes.map((q) => 'x ' + q.x0 + '-' + q.x1 + ' (largeur ' + (q.x1 - q.x0 + 1) + ') y ' + q.haut + '-' + q.bas + ' (hauteur ' + (q.bas - q.haut + 1) + ')').join(' | '));
}
