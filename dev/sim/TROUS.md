# Trous de la suite (simulation + tests unitaires)

Mesure du 2026-12-14 19:45 UTC, sur 100 defauts injectes dans l'app, un par un.

- 94 attrapes par la suite de simulation ;
- 0 attrapes par les tests unitaires (la simulation les laissait passer) ;
- 6 attrapes seulement parce que l'app plante ;
- 0 laisses passer : ce sont les trous ci-dessous.

Aucun trou : la suite attrape chaque defaut par une verification ou un crash.
Chaque defaut est joue contre dev/sim (dev/sim/run.js) ; s'il passe, il est rejoue contre les tests unitaires purs (tests/*.test.js, hors sim.test.js qui rejoue la simulation). Les tests Playwright (tests/e2e) ne sont pas lances.

## Comment refaire la mesure

```
node dev/sim/mutation_check.js      # les catalogues sont-ils utilisables ?
node dev/sim/mutation_par.js --jobs=6   # la mesure, six copies en parallele
node dev/sim/mutation.js --only=<id>    # un seul defaut, toute la suite
node dev/sim/mutation.js --only=<id> --group=<groupe>   # un seul defaut, un seul groupe
node dev/sim/mutation.js --only=<id> --unit-only  # un seul defaut, tests unitaires seuls
```

Les copies de travail sont dans .mutant-copies/ (environ 377 Mo) : a supprimer quand la mesure est finie.

## Reprendre demain

Pour chaque trou, dans l'ordre du tableau :

1. Ecrire la verification dans le groupe de scenarios qui couvre deja le module (la ligne "Scenarios qui declarent deja couvrir ce module" le dit), ou dans un test unitaire.
2. `node dev/sim/mutation.js --only=<id>` doit maintenant repondre `caught` (simulation ou tests unitaires).
3. `node dev/sim/run.js --group=<groupe>` doit rester vert une fois le defaut retire.

Quand les trous sont fermes : `node dev/sim/mutation_par.js --jobs=6`, puis `node dev/sim/mutation_doc.js` pour regenerer ce fichier.
Avant de partir : supprimer `.mutant-copies/`.

Pieges :

- Un defaut `caught-by-crash` ne compte pas comme une verification : l'app plante, aucun test n'a vu le defaut.
- Le banc remet chaque fichier a l'identique apres chaque defaut ; apres un arret force, verifier quand meme `git status`.
- Ne pas lancer la mesure et les tests Playwright en meme temps : le PC sature.
- En PowerShell, `>` ecrit en UTF-16 : passer par node pour ecrire des fichiers.
- Ne rien pousser sur origin sans l'accord de l'utilisateur.

## Les 0 trous

| defaut | fichier | ligne |
| --- | --- | --- |

