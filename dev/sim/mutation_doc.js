'use strict';
// dev/sim/mutation_doc.js - writes dev/sim/TROUS.md from the last
// measurement: every defect the suite let through, where it is, and the
// check that has to be written to close it.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(__dirname, 'mutants');

const A_VERIFIER = {
  'view-split-insufficient': 'Une ligne de split sans assez de donnees doit afficher le texte "insufficient data", pas l\'allure. Regarder le HTML de #pw-splits-table pour une ligne insufficientData.',
  'hud-reset-ring': 'Apres RunView.reset(), l\'anneau doit etre vide : stroke-dashoffset egal a la circonference (2 x pi x 26) et aucun transform.',
  'ghost-rate-window': 'La distance portee doit suivre la cadence recente (RATE_WINDOW). Verifier que l\'ecart affiche au fantome ne traine pas derriere la distance reelle quand la cadence change.',
  'hud-hold-clamp': 'Une jauge negative doit etre ramenee a 0 : avec hold = -0.5, l\'anneau doit rester vide et non se dessiner a l\'envers.',
  'course-day-ten-writes-three-digits': 'Le jour 10 doit s\'ecrire "10", pas "010". Verifier la date du parcours pour le 10 du mois.',
  'ghost-uv-per-m': 'Un metre vaut 0,1 unite d\'ecran (GHOST_UV_PER_M). Verifier la position du fantome pour un ecart de 10 m : 1 unite, pas 0,1.',
  'ghost-max-speed': 'Le fantome doit pouvoir rejoindre l\'ecart a 1 unite par seconde. Verifier qu\'il y arrive en moins de 2 s pour un ecart donne.',
  'bridge-ftms-min-bytes': 'Une chaine numerique trop courte ne doit pas etre acceptee comme trame : elle doit etre jetee, et la seance ne doit afficher aucune valeur absurde.',
  'site-viewer-modifier-click': 'Un clic avec une touche de modification (cmd ou ctrl) ne doit pas ouvrir la visionneuse : le navigateur doit garder son comportement.',
  'score-excess-lost-its-divider': 'Le facteur d\'excedent doit rester divise par le seuil de poussee : un metre en fluidite ne doit pas payer plus de 2 fois.',
  'course-hours-are-utc-hours': 'L\'heure du parcours doit etre l\'heure locale du rameur, pas l\'heure UTC. Verifier le ciel pour une date et une heure donnees.',
  'ghost-spm-field-index': 'Les echantillons doivent lire le champ cadence (spm), pas le nombre de coups. Verifier la cadence du fantome sur un profil connu.',
  'scene-flow-rate': 'L\'eau doit defiler a la vitesse prevue. Mesurer le defilement sur 1 s pour une vitesse donnee et le comparer a la valeur attendue.',
  'controller-splits-duration-arg': 'Le tableau des splits doit etre construit sur la duree, pas sur la distance. Verifier les temps et les allures des lignes.',
  'view-koi-count': 'Avec une seule carpe, le resume doit dire "X landed" sans le chiffre 1 devant.',
  'modes-aria-pressed': 'aria-pressed doit valoir true pour la facon choisie et false pour les deux autres.',
  'ghost-profile-phase-wrapped': 'La phase du coup ne doit pas etre ramenee dans [0,1) au stockage : le coup du fantome ne doit pas reculer une fois par cycle.',
  'bridge-double-encode': 'Les messages envoyes ne doivent etre encodes qu\'une fois : la coque AppInventor doit les comprendre.',
  'debug-sim-distance-bytes-swapped': 'La distance doit etre ecrite dans le bon ordre d\'octets : l\'app doit lire les metres reellement rames.',
  'coach-cadence-too-easy': 'Le defi de cadence se gagne a 24 s dans la cible, pas a 1 s. Verifier qu\'une seule seconde ne donne pas "success".',
  'score-chain-bleeds-before-the-grace': 'La chaine ne doit pas perdre un cran avant la fin du delai de grace, et doit continuer a saigner apres.',
  'site-viewport-width-order': 'Apres un retour en portrait, le canvas doit reprendre la largeur de l\'ecran portrait.',
  'coach-cadence-counts-ticks': 'Le temps dans la cible doit compter des secondes, pas des images.',
  'hud-away-sign': 'L\'anneau se retourne seulement quand l\'ecart est negatif (carpe qui s\'eloigne) : classe away et transform translate(0 64) scale(1 -1).',
  'costume-sweep-when-nothing-changed': 'Le balayage de lumiere ne doit jouer que quand la livree a change.',
  'ghost-carry-decay': 'L\'erreur portee doit se resorber a son rythme : le fantome doit rejoindre l\'ecart vrai.',
  'api-content-type': 'Le corps doit etre envoye en JSON : le serveur doit accepter l\'appel. Verifier l\'en-tete Content-Type de la requete.'
};

const report = JSON.parse(fs.readFileSync(path.join(__dirname, 'MUTATION.json'), 'utf8'));
const mutants = {};
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js')).sort()) {
  const mod = require(path.join(DIR, f));
  for (const m of (Array.isArray(mod) ? mod : (mod.mutants || []))) mutants[m.id] = m;
}

const matrix = new Map();
for (const line of fs.readFileSync(path.join(__dirname, 'MATRIX.md'), 'utf8').split('\n')) {
  if (line.indexOf('| ') !== 0) continue;
  const cells = line.split(' | ');
  if (cells.length < 4) continue;
  const mod = cells[0].replace(/^\| /, '').trim();
  const names = cells[2].split(',').map((s) => s.trim()).filter(Boolean);
  matrix.set(mod, [...new Set(names)]);
}

const escaped = report.filter((r) => r.status === 'escaped');
const count = (s) => report.filter((r) => r.status === s).length;

const out = [];
out.push('# Trous de la suite (simulation + tests unitaires)');
out.push('');
out.push('Mesure du ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, sur ' + report.length + ' defauts injectes dans l\'app, un par un.');
out.push('');
const caughtUnit = report.filter((r) => r.status === 'caught' && r.by === 'unit').length;
const caughtSim = count('caught') - caughtUnit;
out.push('- ' + caughtSim + ' attrapes par la suite de simulation ;');
out.push('- ' + caughtUnit + ' attrapes par les tests unitaires (la simulation les laissait passer) ;');
out.push('- ' + count('caught-by-crash') + ' attrapes seulement parce que l\'app plante ;');
out.push('- ' + count('escaped') + ' laisses passer : ce sont les trous ci-dessous.');
out.push('');
out.push(count('escaped') === 0 ? 'Aucun trou : la suite attrape chaque defaut par une verification ou un crash.' : 'La suite est verte dans les ' + count('escaped') + ' cas. L\'app, elle, est correcte : les defauts sont injectes puis retires.');
out.push('Chaque defaut est joue contre dev/sim (dev/sim/run.js) ; s\'il passe, il est rejoue contre les tests unitaires purs (tests/*.test.js, hors sim.test.js qui rejoue la simulation). Les tests Playwright (tests/e2e) ne sont pas lances.');
out.push('');
out.push('## Comment refaire la mesure');
out.push('');
out.push('```');
out.push('node dev/sim/mutation_check.js      # les catalogues sont-ils utilisables ?');
out.push('node dev/sim/mutation_par.js --jobs=6   # la mesure, six copies en parallele');
out.push('node dev/sim/mutation.js --only=<id>    # un seul defaut, toute la suite');
out.push('node dev/sim/mutation.js --only=<id> --group=<groupe>   # un seul defaut, un seul groupe');
out.push('node dev/sim/mutation.js --only=<id> --unit-only  # un seul defaut, tests unitaires seuls');
out.push('```');
out.push('');
out.push('Les copies de travail sont dans .mutant-copies/ (environ 377 Mo) : a supprimer quand la mesure est finie.');
out.push('');
out.push('## Reprendre demain');
out.push('');
out.push('Pour chaque trou, dans l\'ordre du tableau :');
out.push('');
out.push('1. Ecrire la verification dans le groupe de scenarios qui couvre deja le module (la ligne "Scenarios qui declarent deja couvrir ce module" le dit), ou dans un test unitaire.');
out.push('2. `node dev/sim/mutation.js --only=<id>` doit maintenant repondre `caught` (simulation ou tests unitaires).');
out.push('3. `node dev/sim/run.js --group=<groupe>` doit rester vert une fois le defaut retire.');
out.push('');
out.push('Quand les trous sont fermes : `node dev/sim/mutation_par.js --jobs=6`, puis `node dev/sim/mutation_doc.js` pour regenerer ce fichier.');
out.push('Avant de partir : supprimer `.mutant-copies/`.');
out.push('');
out.push('Pieges :');
out.push('');
out.push('- Un defaut `caught-by-crash` ne compte pas comme une verification : l\'app plante, aucun test n\'a vu le defaut.');
out.push('- Le banc remet chaque fichier a l\'identique apres chaque defaut ; apres un arret force, verifier quand meme `git status`.');
out.push('- Ne pas lancer la mesure et les tests Playwright en meme temps : le PC sature.');
out.push('- En PowerShell, `>` ecrit en UTF-16 : passer par node pour ecrire des fichiers.');
out.push('- Ne rien pousser sur origin sans l\'accord de l\'utilisateur.');
out.push('');
out.push('## Les ' + escaped.length + ' trous');
out.push('');
out.push('| defaut | fichier | ligne |');
out.push('| --- | --- | --- |');
const where = {};
for (const e of escaped) {
  const m = mutants[e.id] || {};
  const text = fs.readFileSync(path.join(ROOT, e.file), 'utf8');
  const at = m.find ? text.indexOf(m.find) : -1;
  const line = at < 0 ? '?' : text.slice(0, at).split('\n').length;
  where[e.id] = line;
  out.push('| `' + e.id + '` | `' + e.file + '` | ' + line + ' |');
}
out.push('');
for (const e of escaped) {
  const m = mutants[e.id] || {};
  out.push('### ' + e.id);
  out.push('');
  out.push('- Fichier : `' + e.file + '`, ligne ' + where[e.id]);
  if (m.find) out.push('- Code d\'origine : `' + m.find.trim() + '`');
  if (m.replace) out.push('- Code injecte : `' + m.replace.trim() + '`');
  out.push('- Ce que le rameur voit : ' + (m.note || e.note || ''));
  out.push('- A verifier : ' + (A_VERIFIER[e.id] || 'a ecrire'));
  const known = matrix.get(e.file) || [];
  if (known.length) out.push('- Scenarios qui declarent deja couvrir ce module : ' + known.slice(0, 5).join(', ') + (known.length > 5 ? ' (+' + (known.length - 5) + ')' : ''));
  else out.push('- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md');
  out.push('');
}

fs.writeFileSync(path.join(__dirname, 'TROUS.md'), out.join('\n') + '\n');
process.stdout.write('TROUS.md written: ' + escaped.length + ' holes, ' + report.length + ' defects\n');
