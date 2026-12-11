# Trous de la suite de simulation

Mesure du 2026-12-11 23:36 UTC, sur 100 defauts injectes dans l'app, un par un.

- 67 attrapes par une verification ;
- 6 attrapes seulement parce que l'app plante ;
- 27 laisses passer : ce sont les trous ci-dessous.

La suite est verte dans les 27 cas. L'app, elle, est correcte : les defauts sont injectes puis retires.
Cette mesure ne porte que sur dev/sim. Les tests unitaires (tests/*.test.js) et les tests Playwright (tests/e2e) n'ont pas ete lances.

## Comment refaire la mesure

```
node dev/sim/mutation_check.js      # les catalogues sont-ils utilisables ?
node dev/sim/mutation_par.js --jobs=6   # la mesure, six copies en parallele
node dev/sim/mutation.js --only=<id>    # un seul defaut, toute la suite
node dev/sim/mutation.js --only=<id> --group=<groupe>   # un seul defaut, un seul groupe
```

Les copies de travail sont dans .mutant-copies/ (environ 377 Mo) : a supprimer quand la mesure est finie.

## Reprendre demain

Tout est dans le worktree `d:\git\intarynx-server\xesync\.worktrees\mutation`, branche `sim/mutation` (locale, rien n'est pousse).

Pour chaque trou, dans l'ordre du tableau :

1. Ecrire la verification dans le groupe de scenarios qui couvre deja le module (la ligne "Scenarios qui declarent deja couvrir ce module" le dit).
2. `node dev/sim/mutation.js --only=<id>` doit maintenant repondre `caught`.
3. `node dev/sim/run.js --group=<groupe>` doit rester vert une fois le defaut retire.

Quand les trous sont fermes : `node dev/sim/mutation_par.js --jobs=6`, puis `node dev/sim/mutation_doc.js` pour regenerer ce fichier.
Avant de partir : `git status` ne doit montrer que les fichiers non suivis de la mesure, et `.mutant-copies` doit etre supprime.

Pieges :

- Un defaut `caught-by-crash` ne compte pas comme une verification : l'app plante, aucun test n'a vu le defaut.
- Le banc remet chaque fichier a l'identique apres chaque defaut ; apres un arret force, verifier quand meme `git status`.
- Ne pas lancer la mesure et les tests Playwright en meme temps : le PC sature.
- En PowerShell, `>` ecrit en UTF-16 : passer par node pour ecrire des fichiers.
- Ne rien pousser sur origin sans l'accord de l'utilisateur.

## Les 27 trous

| defaut | fichier | ligne |
| --- | --- | --- |
| `view-split-insufficient` | `view.js` | 308 |
| `hud-reset-ring` | `run_view.js` | 156 |
| `ghost-rate-window` | `rowing_display.js` | 401 |
| `hud-hold-clamp` | `run_view.js` | 100 |
| `course-day-ten-writes-three-digits` | `daily_course.js` | 44 |
| `ghost-uv-per-m` | `rowing_display.js` | 308 |
| `ghost-max-speed` | `rowing_display.js` | 328 |
| `bridge-ftms-min-bytes` | `bridge.js` | 27 |
| `site-viewer-modifier-click` | `site/site.js` | 279 |
| `score-excess-lost-its-divider` | `run_score.js` | 452 |
| `course-hours-are-utc-hours` | `daily_course.js` | 54 |
| `ghost-spm-field-index` | `ghost.js` | 83 |
| `scene-flow-rate` | `rowing_display.js` | 480 |
| `controller-splits-duration-arg` | `controller.js` | 1213 |
| `view-koi-count` | `view.js` | 228 |
| `modes-aria-pressed` | `game_modes_view.js` | 77 |
| `ghost-profile-phase-wrapped` | `ghost.js` | 126 |
| `bridge-double-encode` | `bridge.js` | 17 |
| `debug-sim-distance-bytes-swapped` | `debug_sim.js` | 105 |
| `coach-cadence-too-easy` | `coaching.js` | 282 |
| `score-chain-bleeds-before-the-grace` | `run_score.js` | 770 |
| `site-viewport-width-order` | `site/site.js` | 20 |
| `coach-cadence-counts-ticks` | `coaching.js` | 280 |
| `hud-away-sign` | `run_view.js` | 107 |
| `costume-sweep-when-nothing-changed` | `costume.js` | 260 |
| `ghost-carry-decay` | `rowing_display.js` | 849 |
| `api-content-type` | `api.js` | 33 |

### view-split-insufficient

- Fichier : `view.js`, ligne 308
- Code d'origine : `var distCell = r.insufficientData ? '<span class="pw-insufficient">insufficient data</span>' : escHtml(r.distance);`
- Code injecte : `var distCell = r.insufficientData ? '<span class="pw-insufficient">insufficient data</span>' : escHtml(r.pace);`
- Ce que le rameur voit : une ligne sans assez de donnees affiche l'allure au lieu du message
- A verifier : Une ligne de split sans assez de donnees doit afficher le texte "insufficient data", pas l'allure. Regarder le HTML de #pw-splits-table pour une ligne insufficientData.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### hud-reset-ring

- Fichier : `run_view.js`, ligne 156
- Code d'origine : `koiRingEl.setAttribute('stroke-dashoffset', String(RING_C));`
- Code injecte : `koiRingEl.setAttribute('stroke-dashoffset', String(0));`
- Ce que le rameur voit : l'anneau reste plein au redemarrage d'une seance
- A verifier : Apres RunView.reset(), l'anneau doit etre vide : stroke-dashoffset egal a la circonference (2 x pi x 26) et aucun transform.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### ghost-rate-window

- Fichier : `rowing_display.js`, ligne 401
- Code d'origine : `var RATE_WINDOW = 3;`
- Code injecte : `var RATE_WINDOW = 30;`
- Ce que le rameur voit : the pace the distance is carried on is read over thirty frames, so the distance the ghost is placed against lags behind the rower
- A verifier : La distance portee doit suivre la cadence recente (RATE_WINDOW). Verifier que l'ecart affiche au fantome ne traine pas derriere la distance reelle quand la cadence change.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### hud-hold-clamp

- Fichier : `run_view.js`, ligne 100
- Code d'origine : `hold = Math.max(0, Math.min(1, hold));`
- Code injecte : `hold = Math.min(1, hold);`
- Ce que le rameur voit : la jauge n'est plus bornee en dessous: une valeur negative passe telle quelle
- A verifier : Une jauge negative doit etre ramenee a 0 : avec hold = -0.5, l'anneau doit rester vide et non se dessiner a l'envers.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### course-day-ten-writes-three-digits

- Fichier : `daily_course.js`, ligne 44
- Code d'origine : `function pad2(n) { return (n < 10 ? '0' : '') + n; }`
- Code injecte : `function pad2(n) { return (n <= 10 ? '0' : '') + n; }`
- Ce que le rameur voit : the tenth of the month is written with three digits, so the day of the tenth is not the day of the tenth
- A verifier : Le jour 10 doit s'ecrire "10", pas "010". Verifier la date du parcours pour le 10 du mois.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### ghost-uv-per-m

- Fichier : `rowing_display.js`, ligne 308
- Code d'origine : `var GHOST_UV_PER_M = 0.1;`
- Code injecte : `var GHOST_UV_PER_M = 0.01;`
- Ce que le rameur voit : a metre is a hundredth of a unit instead of a tenth, so the ghost sits on the hull of the player
- A verifier : Un metre vaut 0,1 unite d'ecran (GHOST_UV_PER_M). Verifier la position du fantome pour un ecart de 10 m : 1 unite, pas 0,1.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### ghost-max-speed

- Fichier : `rowing_display.js`, ligne 328
- Code d'origine : `var GHOST_MAX_SPEED = 1.0;`
- Code injecte : `var GHOST_MAX_SPEED = 0.1;`
- Ce que le rameur voit : the ghost may only travel a tenth of a unit a second, so it crawls and stays behind the gap
- A verifier : Le fantome doit pouvoir rejoindre l'ecart a 1 unite par seconde. Verifier qu'il y arrive en moins de 2 s pour un ecart donne.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### bridge-ftms-min-bytes

- Fichier : `bridge.js`, ligne 27
- Code d'origine : `var FTMS_MIN_BYTES = 20;`
- Code injecte : `var FTMS_MIN_BYTES = 8;`
- Ce que le rameur voit : a short numeric string is accepted as a rower frame, so the session shows nonsense
- A verifier : Une chaine numerique trop courte ne doit pas etre acceptee comme trame : elle doit etre jetee, et la seance ne doit afficher aucune valeur absurde.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### site-viewer-modifier-click

- Fichier : `site/site.js`, ligne 279
- Code d'origine : `if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;`
- Code injecte : `if (event.ctrlKey) return;`
- Ce que le rameur voit : a click with a key held (the command key on a Mac) opens the viewer instead of letting the browser open the full-size picture in a new tab
- A verifier : Un clic avec une touche de modification (cmd ou ctrl) ne doit pas ouvrir la visionneuse : le navigateur doit garder son comportement.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### score-excess-lost-its-divider

- Fichier : `run_score.js`, ligne 452
- Code d'origine : `return 1 + clamp(lift, 0, pushExcessSpm) / pushExcessSpm;`
- Code injecte : `return 1 + clamp(lift, 0, pushExcessSpm);`
- Ce que le rameur voit : the excess factor is no longer divided by the push threshold: a metre in flow pays up to three and a half times instead of twice
- A verifier : Le facteur d'excedent doit rester divise par le seuil de poussee : un metre en fluidite ne doit pas payer plus de 2 fois.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### course-hours-are-utc-hours

- Fichier : `daily_course.js`, ligne 54
- Code d'origine : `return dateKey(date) + '-' + pad2(date.getHours());`
- Code injecte : `return dateKey(date) + '-' + pad2(date.getUTCHours());`
- Ce que le rameur voit : the weather changes at the UTC hour instead of the hour on the rower own clock, so the sky is a few hours out for anyone not on UTC
- A verifier : L'heure du parcours doit etre l'heure locale du rameur, pas l'heure UTC. Verifier le ciel pour une date et une heure donnees.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### ghost-spm-field-index

- Fichier : `ghost.js`, ligne 83
- Code d'origine : `return { t: s[0], d: s[1], spm: s[3] };`
- Code injecte : `return { t: s[0], d: s[1], spm: s[2] };`
- Ce que le rameur voit : the seven field samples are read with the stroke count as the stroke rate, so the ghost rows on a cycle that speeds up on every sample
- A verifier : Les echantillons doivent lire le champ cadence (spm), pas le nombre de coups. Verifier la cadence du fantome sur un profil connu.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### scene-flow-rate

- Fichier : `rowing_display.js`, ligne 480
- Code d'origine : `var FLOW_RATE = 0.10;`
- Code injecte : `var FLOW_RATE = 0.26;`
- Ce que le rameur voit : the water scrolls two and a half times too fast, so the scene reads as a blur
- A verifier : L'eau doit defiler a la vitesse prevue. Mesurer le defilement sur 1 s pour une vitesse donnee et le comparer a la valeur attendue.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### controller-splits-duration-arg

- Fichier : `controller.js`, ligne 1213
- Code d'origine : `payload.splitsTable = Splits.computeSplitsTable(session.samples, payload.summary.duration);`
- Code injecte : `payload.splitsTable = Splits.computeSplitsTable(session.samples, payload.summary.distance);`
- Ce que le rameur voit : the splits table is built from the distance instead of the duration, so the rows come out with the wrong times and the wrong paces
- A verifier : Le tableau des splits doit etre construit sur la duree, pas sur la distance. Verifier les temps et les allures des lignes.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### view-koi-count

- Fichier : `view.js`, ligne 228
- Code d'origine : `var kois = runScore.fish.count > 1 ? runScore.fish.count + ' ' : '';`
- Code injecte : `var kois = runScore.fish.count > 0 ? runScore.fish.count + ' ' : '';`
- Ce que le rameur voit : le resume dit "1 carpe landed" au lieu de "carpe landed"
- A verifier : Avec une seule carpe, le resume doit dire "X landed" sans le chiffre 1 devant.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### modes-aria-pressed

- Fichier : `game_modes_view.js`, ligne 77
- Code d'origine : `row.setAttribute('aria-pressed', selected ? 'true' : 'false');`
- Code injecte : `row.setAttribute('aria-pressed', selected ? 'false' : 'true');`
- Ce que le rameur voit : l'etat accessible du bouton dit l'inverse du choix
- A verifier : aria-pressed doit valoir true pour la facon choisie et false pour les deux autres.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### ghost-profile-phase-wrapped

- Fichier : `ghost.js`, ligne 126
- Code d'origine : `raw[j].phase = phase;`
- Code injecte : `raw[j].phase = phase % 1;`
- Ce que le rameur voit : the stroke phase is wrapped when it is stored, so the ghost stroke runs backwards once per cycle
- A verifier : La phase du coup ne doit pas etre ramenee dans [0,1) au stockage : le coup du fantome ne doit pas reculer une fois par cycle.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### bridge-double-encode

- Fichier : `bridge.js`, ligne 17
- Code d'origine : `ai.setWebViewString(payload);`
- Code injecte : `ai.setWebViewString(JSON.stringify(payload));`
- Ce que le rameur voit : the messages the app sends are encoded twice, so the AppInventor shell understands nothing
- A verifier : Les messages envoyes ne doivent etre encodes qu'une fois : la coque AppInventor doit les comprendre.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### debug-sim-distance-bytes-swapped

- Fichier : `debug_sim.js`, ligne 105
- Code d'origine : `u16(distance,           7, 6);`
- Code injecte : `u16(distance,           6, 7);`
- Ce que le rameur voit : the distance is written in the frame the wrong way round, so the app reads a distance in the thousands of metres instead of the metres really rowed
- A verifier : La distance doit etre ecrite dans le bon ordre d'octets : l'app doit lire les metres reellement rames.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### coach-cadence-too-easy

- Fichier : `coaching.js`, ligne 282
- Code d'origine : `var success = challenge.inRangeS >= CADENCE_SUCCESS_S;`
- Code injecte : `var success = challenge.inRangeS >= 1;`
- Ce que le rameur voit : une seule seconde dans la cible suffit a gagner le defi
- A verifier : Le defi de cadence se gagne a 24 s dans la cible, pas a 1 s. Verifier qu'une seule seconde ne donne pas "success".
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### score-chain-bleeds-before-the-grace

- Fichier : `run_score.js`, ligne 770
- Code d'origine : `if (state.outOfFlowSeconds >= state.tuning.flowGraceS) {`
- Code injecte : `if (state.outOfFlowSeconds <= state.tuning.flowGraceS) {`
- Ce que le rameur voit : the chain loses a tier the moment the rower eases off, and then stops bleeding altogether once the grace period is over
- A verifier : La chaine ne doit pas perdre un cran avant la fin du delai de grace, et doit continuer a saigner apres.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### site-viewport-width-order

- Fichier : `site/site.js`, ligne 20
- Code d'origine : `return document.documentElement.clientWidth || window.innerWidth;`
- Code injecte : `return window.innerWidth || document.documentElement.clientWidth;`
- Ce que le rameur voit : after the phone is turned back to portrait the canvas keeps the width of the landscape screen, so the logo is drawn off-centre and half off the screen
- A verifier : Apres un retour en portrait, le canvas doit reprendre la largeur de l'ecran portrait.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### coach-cadence-counts-ticks

- Fichier : `coaching.js`, ligne 280
- Code d'origine : `if (snap.spm >= challenge.targetSpm) challenge.inRangeS += dt;`
- Code injecte : `if (snap.spm >= challenge.targetSpm) challenge.inRangeS += 1;`
- Ce que le rameur voit : le temps dans la cible compte les images au lieu des secondes
- A verifier : Le temps dans la cible doit compter des secondes, pas des images.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### hud-away-sign

- Fichier : `run_view.js`, ligne 107
- Code d'origine : `var away = present && ring < 0;`
- Code injecte : `var away = present && ring > 0;`
- Ce que le rameur voit : l'anneau se retourne quand le bateau gagne au lieu de quand la carpe s'eloigne
- A verifier : L'anneau se retourne seulement quand l'ecart est negatif (carpe qui s'eloigne) : classe away et transform translate(0 64) scale(1 -1).
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### costume-sweep-when-nothing-changed

- Fichier : `costume.js`, ligne 260
- Code d'origine : `return previous.key !== next.key;`
- Code injecte : `return previous.key === next.key;`
- Ce que le rameur voit : the sweep of light along the hull runs on the sessions where the livery did not change, and not on the one where it did
- A verifier : Le balayage de lumiere ne doit jouer que quand la livree a change.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### ghost-carry-decay

- Fichier : `rowing_display.js`, ligne 849
- Code d'origine : `if (dtCarry > 0) ghostCarryErr *= Math.exp(-dtCarry / GHOST_EASE_S);`
- Code injecte : `if (dtCarry > 0) ghostCarryErr *= Math.exp(-dtCarry * GHOST_EASE_S);`
- Ce que le rameur voit : the carry error decays a hundredth of its rate, so the ghost never catches up with the true gap
- A verifier : L'erreur portee doit se resorber a son rythme : le fantome doit rejoindre l'ecart vrai.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

### api-content-type

- Fichier : `api.js`, ligne 33
- Code d'origine : `headers: { 'Content-Type': 'application/json' },`
- Code injecte : `headers: { 'Content-Type': 'text/plain' },`
- Ce que le rameur voit : the body is no longer sent as JSON, so the server refuses every call
- A verifier : Le corps doit etre envoye en JSON : le serveur doit accepter l'appel. Verifier l'en-tete Content-Type de la requete.
- Scenarios qui declarent deja couvrir ce module : aucun dans MATRIX.md

