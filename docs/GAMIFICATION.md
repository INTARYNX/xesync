# XEsync Rowing — Gamifier sans transformer l’app en salle de sport

> Proposition produit — 19 novembre 2026. Elle prolonge `AMELIORATIONS_PRODUIT.md` (qui
> décrit l’accompagnement et les jalons, déjà implémentés) en ajoutant une couche de jeu.
> Idées à tester, pas fonctionnalités déjà disponibles.
>
> **Pour l’état actuel du jeu, lire [CONCEPT.md](CONCEPT.md)** : une lecture courte de
> l’idée, après les lots 1 à 5. Ce document-ci garde la conception détaillée, les
> mesures de calibration et l’historique des lots.

## La contrainte qui commande tout

Le parcours actuel est déjà le bon : une séance libre, sans programme, sans durée à choisir,
sans écran de préparation. Le coaching observe et commente. Ce document ne touche pas à ça.

**Interdit :** une séance d’entraînement classique. Pas de « 6 × 500 m », pas de pyramide, pas
de cible de distance à valider, pas de chronomètre de série, pas d’écran de configuration
avant de ramer, pas de « contrat » d’entraînement. Ce qui existe déjà doit continuer à ressembler à
« je rame, l’app fait quelque chose ».

**Demandé :** lrugby d’Alto’s Odyssey. Le jeu ne dit jamais « accélère ». Le monde répond au
joueur, et le joueur veut accélérer parce que c’est plus beau.

## Alto’s Odyssey, transposé

Alto’s Odyssey est un runner sans fin, procédural, où l’on tape pour jouer. Le score vient du
**style** (figures, combos), la distance vient de la vitesse, et le monde se met à réagir quand
le joueur est en forme. Personne n’a jamais vu Alto dire « va plus vite ».

| Alto’s Odyssey | XEsync Rowing |
| --- | --- |
| Le runner est infini | La séance est la course, sans ligne d’arrivée |
| On tape pour jouer | On tire : **la cadence est la manette** |
| Les figures rapportent des points | L’élévation de cadence au-dessus de sa propre norme rapporte des points |
| Le combo se perd si on plante | La chaîne se vide si on décroche, un palier à la fois |
| Le monde accélère quand on enchaîne | La scène accélère, le ciel change plus vite, la traînée grandit |
| Le défi du jour, identique pour tous | La Course du Jour, tirée de la date |
| Le meilleur run | Le fantôme de son propre meilleur passage |

Le point important : **dans Alto, le score vient du style et la vitesse est la conséquence**.
L’inverse est un exerciseur. Il faut que la vitesse soit *l’effet* d’un jeu, pas son objectif
déclaré.

## Le cœur : votre propre norme, et l’élévation au-dessus

Tout le jeu tient dans deux nombres, et ils sont **continus** — pas de seuil, pas de falaise.

```
norme  = médiane de la cadence des 30 dernières secondes
élévation = cadence du moment − norme
```

L’élévation est la quantité qui décide de tout :

- **élévation > 0** → la chaîne monte, d’autant plus vite que l’élévation est forte ;
- **élévation ≤ 0** → la chaîne se vide.

Trois propriétés en découlent :

1. **La norme ne demande jamais l’impossible.** Elle est tirée de ce que la personne vient de faire,
   pas d’un standard.
2. **La norme suit l’effort.** Pousser la fait monter, décrocher la fait redescendre. C’est un
   **cliquet réversible** : plus on pousse, plus il faut pousser.
3. **Elle ne harcèle jamais.** Personne ne reçoit « accélère ».

C’est exactement la courbe de difficulté d’Alto : le jeu vous rejoint où vous êtes et vous
maintient au bord.

### Ce qui compte : l’élévation

- **Le terrain toujours.** Chaque mètre parcouru vaut des points, **même hors élévation**. Une
  course ne paie jamais zéro : vingt minutes à rythme tranquille valent quelque chose, elles
  construisent simplement pas de chaîne. **Un rythme calme n’est jamais puni.**
- **La chaîne.** Un palier toutes les 10 s d’élévation, et le palier arrive d’autant plus vite
  que l’élévation est forte (1,5 coup/min au-dessus de la norme = un palier toutes les 10 s).
- **Le coefficient.** Un mètre parcouru avec de l’élévation vaut jusqu’à **×2** selon
  l’élévation. Celui qui reste à sa norme marque ×1, celui qui monte à +4 au-dessus marque ×2
  sur chaque mètre — et couvre en plus de terrain par seconde.

### Le risque est dans la mécanique, pas dans une règle

Pousser fait monter la norme. La_norme suit, l’élévation rétrécit. **Maintenir une élévation
est un travail** : au bout d’une quinzaine de secondes à +6 coups/min, la norme a rattrapé et
l’élévation est retombée à zéro — la chaîne se vide alors que la cadence n’a pas bougé.

Il n’y a pas de « risque » à expliquer ni de pénalité cachée : **la poussée relève votre propre
norme**, et c’est tout. C’est le backflip d’Alto : une tentative délibérée, rémunérée, qui peut
vous laisser dans une position plus difficile qu’avant.

### Pourquoi continu et pas binaire

Une première version utilisait une **barre** et une condition de flux binaire
(`cadence ≥ barre`). Mesurée sur des séances simulées, elle ne tient pas : la cadence
instantanée d’une machine réelle oscille de quelques dixièmes de coup/min, et la décision
passait de 0 % à 99 % du temps en flux selon un demi-point de seuil. **C’est une falaise, pas un
jeu** — et le bruit réel du rameur n’est pas connu d’avance.

L’élévation supprime le seuil : plus la cadence est haute au-dessus de la norme, plus la chaîne
monte vite. Le résultat est continu, et un petit changement de réglage ne renverse rien.

## La chaîne

Le flux produit une **chaine** continue, comparable au combo d’Alto :

- Un palier toutes les **10 secondes** d’élévation, et d’autant plus vite que l’élévation est
  forte : ×1, ×2, ×3… jusqu’à ×6.
- Le compteur est **continu** (une « chaleur » entre 0 et 5), pas une liste de paliers : le
  travail vers un palier n’est pas perdu quand on décroche, seule la fraction l’est.
- Hors élévation, la chaîne **saigne** d’un palier toutes les 3 secondes. Elle ne casse pas d’un
  coup : un paquet raté ne doit pas achever une bonne course.
- Le score vient du terrain parcouru, multiplié par la chaîne et par le coefficient **quand il y
  a élévation**, et au taux de base sinon.

C’est le premier système de score de l’application : aujourd’hui il n’existe ni score, ni
combo, ni série dans le code.

## Ce que la simulation a montré

Les règles ci-dessus ne sont pas des intentions : elles ont été passées sur des séances
simulées de 10 minutes, avec la même wobble de cadence que le simulateur de l’app
(`debug_sim.js`, ±0,8 coup/min). Le script est dans `dev/balance_sim.js`.

| Profil de séance | Chaîne max | Score (base ×100) |
| --- | --- | ---: |
| Régulier à 26 coups/min | ×1 | 100 |
| Régulier à 20 coups/min | ×1 | 77 |
| Une poussée de 20 s à 32 | ×6 | **145** |
| +5 coups/min tenus 6 min | ×6 | **157** |
| Fractionné 31 / 22 | ×6 | **293** |
| Fatigue 26 → 20 | ×1 | 87 |

Ce qu’on en tire :

- **Un rameur régulier ne construit aucune chaîne.** Il garde les points de base. La chaîne se
  gagne, elle ne se reçoit pas.
- **Pousser paie** : +45 % pour une poussée de 20 s sur une séance de 10 min, +57 % pour un
  effort tenu. Le fractionné, parce qu’il recommence, paie presque triple.
- **La fatigue n’est pas une punition** : la chaîne s’éteint, les points de base restent (87 %).
- **Il n’y a pas de falaise.** Faire varier le réglage d’un palier de 1,0 à 2,5 coups/min
  déplace les ratios de 145 % à 122 %, sans discontinuité.

La version précédente, à seuil binaire, est documentée ci-dessus : elle donnait 0 % ou 99 % de
temps en flux selon un demi-point de seuil, et la chaîne ne se construisait jamais. C’est la
simulation qui l’a fait abandonner.

## L’incitation qui compte : la scène

C’est le point où Alto et une app de sport divergent, et c’est le plus important de ce
document.

Dans Alto, le joueur n’a jamais besoin qu’on lui dise d’aller plus vite : **le monde devient plus
beau quand il joue bien**. La caméra bouge, la lumière change, le monde défile.

XEsync a déjà l’infrastructure : le shader de `rowing_display.html` est procédural et expose
déjà `u_day` (cycle de 300 s qui fait varier la météo), `u_speed` (vitesse de défilement) et
`u_scale` (taille du sprite, aujourd’hui constante et inutilisée).

Il suffit d’un nouvel uniform **`u_chain`** (0..1, le niveau de chaîne) pour que :

(Attention au nom : `u_flow` existe déjà dans le shader, c’est la coordonnée de défilement du
décor. Le nouveau uniform s’appelle donc `u_chain`.)

- la scène défile plus vite quand la chaîne monte (la réactivité est déjà là via `u_speed`) ;
- **le jour avance plus vite** — plus de météo, plus de lumière, plus de Syrthes visibles ;
- la traînée et l’écume grandissent, le sprite prend un peu d.scale ;
- la caméra s’incline un peu plus sur les paliers.

**Aller plus vite doit être plus beau.** C’est là toute l’incitation, et elle ne coûte pas un
seul mot à l’écran. Personne ne reçoit une injonction : le joueur voit simplement que la course
devient plus vivante quand il pousse.

Le score, lui, reste discret, en permanence, dans le coin — comme le compteur d’Alto.

## Ce que l’on peut greffer, et où

Le code a déjà les coutures. C’est le principal enseignement de l’exploration : la couche de jeu
n’a pas besoin d’architecture nouvelle.

| Élément | Où | Comment |
| --- | --- | --- |
| Mesures par paquet | `ftms_integration.js:541-549` | Le snapshot `{activeSeconds, distance, strokes, spm, watts}` existe déjà et arrive à chaque paquet actif. |
| Règles pures, sans DOM | `coaching.js` | Le modèle est exactement le même : un module de règles qui reçoit des mesures et produit des événements. |
| Attacher un résumé à la séance | `controller.js:547-553` (`onBeforeSave`) | `payload.splitsTable` et `payload.coachingSummary` y sont déjà attachés. Un `payload.runScore` suit le même chemin. |
| Stocker sans migration | `xesync.workout_data` (JSONB) | Le payload complet est archivé **verbatim**. Une clé racine nouvelle est conservée telle quelle, **sans migration serveur**. |
| Rendu dans la scène | `rowing_display.html` (uniforms) | `u_day`, `u_speed`, `u_scale` existent déjà ; il manque `u_chain` (`u_flow` est déjà pris par le défilement). |
| Les records | `localStorage` (`sprintBests_<user>`) | Le mécanisme existe déjà pour les records de sprint, mais il n’est **pas** synchronisé. |
| Histique et détail | `home.html` | Les cartes de séance sont déjà rendues : le score a sa place sur la carte. |

### La pile de jeu

Le cœur de scoring est écrit, testé et **câblé** : **`run_score.js`** (module pur, sans DOM ni
réseau, dans le style de `splits.js`) :

- `RunScore.createRun()` → l’état d’une course ;
- `RunScore.tick(state, snapshot)` → avance la course et renvoie l’événement à afficher
  (`flow_entered`, `flow_left`, `chain_up`, `chain_down`, `push`) ;
- `RunScore.summarize(state)` → le résumé à attacher au payload ;
- `RunScore.chainLevel(state)` → **le niveau de chaîne normalisé (0..1)**, la valeur que la scène
  consomme. C’est le seul point de contact entre le jeu et le rendu.

Le câblage passe par `controller.js` (`window.onFtmsTick` → `RunScore.tick` → `setChainLevel`) :
les deux couches ne se connaissent pas, la couche de jeu ne dit rien à la couche verbale et
réciproquement.

L’habillage (**`costume.js`**, module pur comme les autres) décide de ce que la scène
porte : la livrée de la coque, le maillot du rameur, le thème de l’heure. Le nombre de
séances faites entre, l’habillage sort. Il ne touche ni au score, ni à la chaîne, ni au
par — il ne fait qu’habiller.

## Les modes — des courses, pas des entraînements

Trois façons de jouer, aucune ne demande de configurer quoi que ce soit.

### 1. La Course (mode par défaut)

La séance libre, simplement scorée. C’est ce que le prototype implémente. Aucune édition, aucun
choix, aucun écran : on appuie sur SCAN et on rame.

### 2. La Course du Jour

Une course **identique pour tout le monde**, tirée de la date. Alto le fait chaque jour, et ça
marche parce que c’est court, commun, et qu’on peut le comparer.

- Les « conditions » du jour (vent, météo, palette) sont tirées d’une graine date + heure ;
- le décor change en conséquence : **le shader sait déjà varier par jour** ;
- un « par » du jour, et le même pour tout le monde.

Sans compte ni réseau, c’est déjà une course contre soi-même et contre la date. Avec le
classement, plus tard, c’est une raison de revenir.

### 3. Le Fantôme

Ramer contre son propre meilleur passage. Les échantillons sont déjà stockés côté serveur
(`xesync.workout_strokes`, reconstructibles par `get_workout`) : le profil distance-temps du
meilleur run peut être rejoué dans la scène.

C’est la mécanique de « aller plus vite » la plus directe qui soit, et **elle n’a besoin d’aucune
donnée nouvelle** — seulement d’un tracé dans le décor.

### Et le reste, plus tard

- **Les cosmetics** :ostos de rameur, peaux de bateau, themes de décor. Alto est autant un jeu
  de costumes qu’un runner ; c’est ce qui donne envie de revenir avec le temps.
- **Les événements de saison** : une semaine spéciale, un thème, un barème.
- **Le classement** : seulement quand les scores seront comparables entre personnes (voir les
  limites).

## Ce que ce n’est pas

- ❌ **Pas de séance d’entraînement.** Aucun intervalle, aucun plan, aucune consigne à suivre.
  On ne configure rien avant de ramer.
- ❌ **Pas d’injonction.** Jamais « accélère », jamais « tu devrais », jamais de commentaire sur
  la technique ou l’état physique — les données ne permettent pas de l’évaluer.
- ❌ **Pas de culpabilisation.** Pas de série à perdre, pas de notification de reproche, pas de
  comparaison avec les autres dans l’écran d’effort. Ramer et s’arrêter restent des options
  neutres.
- ❌ **Pas de score non comparable.** Un run à 20 coups/min et un run à 30 coups/min ne sont pas
  comparables. Tant qu’il n’y a pas de référence commune, le score reste **personnel** : « ton
  meilleur run », « ton plus long flux », « ton meilleur écart ». Le classement mondial ne vient
  qu’après, et seulement si on le veut.
- ❌ **Pas de doublon avec le coaching.** Le coaching parle ; le jeu montre. Un seul message à
  la fois, la couche de jeu n’ajoute pas de bannière concurrente.

## Lot 4 — l'habillage

Le jeu s'habille. Trois familles : le bateau, la terre, l'heure.

**La coque et le maillot** (le rameur) viennent de l'**histoire** : le nombre de séances
faites. Une livrée se gagne en revenant, pas en étant meilleur que quelqu'un — un rameur
de loisirs et un rameur d'entraînement atteignent les mêmes coques à la même vitesse.

| Séances | Livrée |
|---|---|
| 0 | les couleurs du club |
| 5 | la rayure |
| 15 | le vernis de l'aube |
| 40 | le vernis de la nuit |
| 100 | la coque d'or |

**Le thème** vient du **cours du jour** : une étalonnage posé sur toute l'image, comme un
grade de cinéma. C'est le même pour tout le monde à la même heure, et c'est volontairement
tendre — quelques pour cent par canal. Un thème qui s'imposerait serait un effet, pas une
météo.

**La première livrée est celle du bateau** : la scène est exactement ce qu'elle était avant
l'habillage. Le shader ne change pas de forme, il change de couleurs.

### Le décor aussi

Alto crée son ambiance par les montagnes et les arbres. Ici, ils étaient **figés** : huit
crêtes de couleurs écrites en dur dans le shader, et des pins d'une seule couleur. Le décor
ne changeait jamais, quelle que soit l'histoire du rameur.

Il change maintenant, sur la **même progression que la coque** — parce qu'un nouveau bateau
est aussi un nouvel endroit :

| Séances | Livrée | Lieu |
|---|---|---|
| 0 | les couleurs du club | les conifères |
| 5 | la rayure | la clairière |
| 15 | le vernis de l'aube | l'automne |
| 40 | le vernis de la nuit | les neiges |
| 100 | la coque d'or | la côte d'or |

Le shader ne dessine plus huit palettes : il dessine **deux couleurs de crête** — la brume
lointaine et la bande proche — et les huit bandes entre elles s'en déduisent. Les pins
prennent la couleur du lieu, et **la forêt change de densité** : la clairière est plus
clairsemée que les conifères, les neiges plus que la côte d'or. Le premier décor est
**exactement celui d'avant** : mêmes teintes, mêmes distances, mêmes arbres.

### Et le décor répond, lui aussi

L'eau répondait déjà à la chaîne (le scroll accélère, la trace se remplit). Les montagnes,
non : elles glissaient à la même vitesse que la crête, indifférentes.

Elles **respirent** maintenant : quand la chaîne monte, les collines ondulent plus fort et
les pins se penchent dans le vent. Un test le vérifie en ne comparant que **la moitié
haute de l'image** — si les collines ne bougeaient pas, rien en haut ne changerait.

Et elles **prennent des angles**. La crête a toujours été une sinusoïde : des dômes, rien
d'autre. Maintenant elle glisse vers un profil triangulaire — mêmes crans, même longueur
d'onde, même amplitude — donc la montagne ne change pas de taille, elle change de forme.
Les pins suivent la crête sur laquelle ils poussent, ils ne se détachent jamais.

Mais **lentement**. La forme du relief n'est pas un réflexe : elle suit la chaîne avec une
constante de temps d'une trentaine de secondes, et elle ne va jamais au bout du chemin (75 %
au maximum — les pics prennent des angles, ils ne deviennent pas une scie). La montagne
change de forme comme un paysage change au fil d'une matinée, pas comme un interrupteur.

![collines rondes / pics anguleux](images/scene-peaks.png)

### Ce que l'habillage n'est pas

- **Pas un magasin.** Rien ne s'achète, rien ne se configure, il n'y a pas de menu de
  costumes. Le bateau porte ce que l'histoire lui a mérité.
- **Pas une barre de progression.** L'app ne dit jamais « plus que deux séances et vous
  aurez la rayure » : ce serait une injonction, et le jeu ne donne pas d'injonction. La
  livrée change, et la scène le montre.
- **Pas un score.** Rien de tout ça ne peut être mieux ou pire. Ça ne se perd pas, ça ne
  change jamais la valeur d'une séance, ça ne compare personne.

### Le seul mot du jeu

Quand la livrée change pendant une séance, le bilan de fin de séance le dit — une fois,
dans le vocabulaire du jeu : `new livery: the racing stripe`. Et c'est tout. Le reste du
temps, rien ne se dit : la coque change de couleur, et le rameur change de maillot.

Sur l'eau, le changement s'annonce **avec de la lumière** : un balayage qui traverse le
monde — les collines d'abord, puis la coque — et qui dure 2,2 secondes sur l'horloge réelle
(c'est un moment de la scène qui se montre, pas une partie du monde qui s'accélère avec la
chaîne).

![la coque du club / la coque de la rayure](images/scene-livery.png)

*À gauche, les couleurs du club ; à droite, la rayure — le maillot suit la coque.*

![le décor des conifères / le décor d'automne](images/scene-biome.png)

*Le même endroit, quinze séances plus tard : les collines, les pins, l'air.*

![le décor d'automne / le décor des neiges](images/scene-snow.png)

*Quarante séances : les neiges, et une forêt plus clairsemée.*

### D'où vient le nombre de séances

Du serveur, par la même liste de séances que le fantôme (`list_workouts`) : le nombre de
lignes est le nombre de séances. Il est **mis en cache sur le téléphone**, comme le
fantôme, pour qu'une séance commencée sans réseau porte quand même la bonne livrée.

Le seul endroit où l'habillage touche au score, c'est le résumé de la séance : il se
souvient de la livrée portée (`livery`), et de son changement (`livery.changed`). Rien de
plus — la livrée ne change ni le score, ni la chaîne, ni le par.

---

## Lot 5 — La Carpe ✅ livré

Le slot du lama d'Alto était vide. Le tableau de correspondance mappe tout le
runner d'Alto — le runner infini, le tape, les figures, le combo, le monde qui
s'accélère, le défi du jour, le meilleur run — mais pas la créature qu'on
attrape au passage. Ce qui s'en rapprochait le plus était la chaîne : c'est ce
qu'on pourchasse, mais c'est un compteur dans un anneau, pas un objet dans le
monde.

Il y a maintenant une carpe.

### Ce qu'elle est

**Un lièvre.** La carpe nage **devant** le bateau, à la **vitesse de croisière du
rameur**. Si le rameur tient son rythme, la distance qui les sépare ne bouge pas.
S'il accélère un peu, il s'en approche. S'il ralentit, elle s'éloigne. C'est tout :
il n'y a pas de seuil, pas de poussée à réussir, pas de chaîne à garder.

Elle surgit à **8 m** devant. Quand la distance tombe à zéro, elle est **pêchée**.
Quand elle atteint le double (16 m), elle est **partie** : rien n'est dit, rien n'est
perdu, et la suivante nage à la vitesse que le rameur a *alors*.

**Quand le rameur s'arrête, la carpe s'en va.** Elle nage à sa vitesse que le bateau
bouge ou non. Un rameur qui s'arrête n'envoie plus de paquets, et le jeu ne
tournait que sur les paquets : la carpe restait figée sur l'eau jusqu'à la pause,
cinq secondes plus tard. Maintenant, après 2 s sans paquet, le chien de garde
d'inactivité (`ftms_integration.js`) dit au jeu que le temps passe et que le bateau
ne bouge pas (`onFtmsIdle`, toutes les demi-secondes) : la carpe s'éloigne à sa
vitesse, l'anneau descend, et elle quitte l'écran en quelques secondes (4 s après le
dernier paquet sur la séance mesurée). Seule une carpe déjà là bouge : un rameur
arrêté n'en reçoit pas de nouvelle, et ni le score ni la chaîne ne changent. À la
**pause**, la carpe lâche prise dans tous les cas (`RunScore.release`).

**Le cercle du HUD est la distance qu'il reste** : il se remplit à mesure que le
bateau gagne sur elle, et passe **or** à la prise. La carpe dans la scène suit la
même distance : elle se rapproche quand le bateau gagne, sort du cadre par la
droite quand il perd.

### Un jeu de rythme

Pêcher une carpe **rend la suivante plus rapide** : la vitesse de croisière est
devenue celle qu'il a fallu pour la rattraper (la moyenne du bateau pendant la
poursuite, au plus **+4 %** par carpe — un sprint chanceux ne rend pas la suivante
hors de portée). Après la prise, le rameur a **10 s de répit** avant la carpe
suivante, et peut revenir à son ancien rythme — la carpe suivante s'éloigne alors —
ou accélérer encore.

**Ces trois chiffres (8 m, +4 %, 10 s) ont été réglés sur une vraie séance**
(2026-11-27, sur le téléphone). Avec 12 m, +8 % et 4 s de répit, la première carpe a
demandé **+10 % pendant 40 s** (2:19 → 2:07 aux 500 m) ; la deuxième aurait demandé
2:00 tenu 40 s (**+16 %**), au lendemain de cet effort, et la troisième 1:52
(**+24 %**), au-delà du meilleur 10 s de la séance (1:54) ; et la suivante surgissait
4,5 s après la prise. La difficulté s'additionnait d'une carpe à l'autre sans
temps pour souffler : le rameur a abandonné la deuxième. À 8 m, +4 % et 10 s, la
première se rattrape en 30 s à +7 %, la deuxième à +11 %, la troisième à +15 %.

Et laisser filer une carpe ne coûte rien : la suivante repart de la vitesse
**réelle** du rameur, mesurée de nouveau. Pour en pêcher beaucoup, il faut
accélérer **au bon moment** et **ne pas trop se fatiguer** : le rythme monte de
carpe en carpe jusqu'à ce que le rameur ne puisse plus le tenir, et le jeu
retombe à ce qu'il peut faire. Le jeu suit le rameur ; il ne lui impose pas un
chiffre.

### La vitesse de croisière

C'est le point délicat, parce que ce doit être la vitesse que le rameur **peut
tenir** — pas celle du dernier coup de rame (la carpe accélérerait avec lui et
on ne la rattraperait jamais), et pas un chiffre qui retarde de plusieurs minutes
sur un échauffement ou sur un rameur qui se fatigue. Ce qui est fait
(`run_score.js`, `cruiseSpeed()`) :

- **La pente de la distance sur 30 s**, par moindres carrés — pas « la distance
  d'il y a 30 s et celle d'aujourd'hui ». La distance est en mètres entiers et ses
  paquets arrivent avec ±0,5 s de gigue : deux points portent plusieurs mètres
  d'erreur, trente points quelques centimètres par seconde.
- **Pas de carpe avant 40 s** de rame : les dix premières secondes sont un départ,
  pas une croisière.
- **La carpe garde la vitesse avec laquelle elle a surgi, mais elle s'en approche
  lentement** (constante de temps 120 s) de la croisière mesurée *maintenant*.
  Mesuré sur un rameur parfaitement régulier : l'erreur de la première mesure
  (0,023 m/s sur 30 s ; 0,043 sur 20 s) s'accumule tant que la carpe nage et la
  fait dériver d'environ un dixième de sa distance par minute, soit près de 10 m
  en quatre minutes sur un rameur qui ne change rien. Avec l'adaptation, un rameur
  régulier ne la gagne ni ne la perd par hasard (0,1 fois en 20 min, contre 1,1).
  Et comme 120 s est long, une poussée ne l'entraîne pas : un sprint de 30 s ne
  déplace sa vitesse que d'un cinquième de son gain, donc le bateau s'en
  rapproche quand même.
- **La distance affichée est lissée sur 4 s** : sans cela elle tremble de ±2 m à
  chaque paquet, rien que par le Bluetooth.

Mesuré, rameur à 4 m/s (2:05 aux 500 m), écart de 8 m : une accélération de
**+5 %** (4,2 m/s) la rattrape en 44 s, **+8 %** en 31 s, **+12 %** en 22 s ; un
rameur régulier la gagne ou la perd par hasard 0,7 fois en 20 min (0,1 avec 12 m :
un écart plus petit, c'est plus de hasard). Elle ne se gagne pas sans accélérer. Les réglages (`FISH_GAP_M`,
`CRUISE_WINDOW_S`, `KOI_ADAPT_S`, `FISH_MAX_GAIN`…) sont des suppositions à régler
au feeling, comme tous les autres.

### Ce qu'on voit

La carpe nage **devant** le bateau, un peu plus bas que sa ligne de coque, sur
la houle ; quand elle passe près du bateau, la rame passe devant elle. Elle bat
de la queue — la queue est une onde, pas un drapeau : la pointe voyage plus loin
que la racine. Sa place suit la distance : sur sa station quand elle surgit, au
bateau quand elle est pêchée, au bord droit de l'écran (puis dehors) quand elle
s'éloigne. Et **le rouge se réchauffe vers l'or à mesure qu'on la rattrape** : le
rameur est renseigné sans un mot, dans la langue que la scène parle déjà.

![la carpe, seule, puis presque pêchée](images/scene-koi-compare.png)

*À gauche la carpe à sa distance de départ ; à droite, presque pêchée : elle
prend la lumière.*
*(régénérée par `node tests/e2e/koi-shot.js` - la vraie page.)*

**Sa taille et son contraste.** Elle était un corps de 30 px (9 px d'épaisseur)
sur un téléphone tenu en paysage, pour un bateau de 320 px : blanc nacré sur une
eau claire de fin de journée, avec un trait d'encre de 0,3 à 0,7 px et un voile
d'eau (20 à 42 %) remélangé par-dessus — la couleur de l'eau. Le rameur ne la
trouvait pas. Maintenant (`KOI_SCALE`) : un corps de **53 px**, un trait d'encre de
1 à 2 px, un voile de 7 à 17 %, et une **ombre sombre autour du corps** (plus
lourde dessous) qui la détache de l'eau claire. Mesuré sur la vraie scène à
904×406, en comparant une image avec la carpe et la même image sans elle (le
témoin, l'eau seule, change de 0,07 sur 255) : **388 pixels** changent de plus de
25/255 avant, **1 557** maintenant.

La carpe **est** dans le shader. Elle y a fait deux voyages.

La première fois, en SDF unionnées comme le rameur, la forme ne se laissait
pas dessiner à la main de cette façon-là (la nageoire dorsale s'est retrouvée
à l'envers deux fois de suite), et elle est partie sur un second `<canvas>` 2D
posé par-dessus le canvas WebGL. Ce canvas-là la collait **par-dessus tout** :
la rame du bateau passait derrière elle. Une carpe sous un bateau ne peut pas
être devant la rame du bateau — c'était une profondeur fausse, et elle se
voyait.

Elle est donc revenue dans le fragment shader, mais écrite comme elle avait
été écrite en 2D : les mêmes nombres, échantillonnés. Le corps est une chaîne
de cônes arrondis qui suit le même profil que l'ancienne `pathKoiBody`, la
queue est le même voile long en deux rubans miroirs (le battement et un
battement d'ourlet secondaire croissent de la racine vers la pointe, pour
qu'elle pivote contre le corps au lieu de glisser en bloc rigide), les nageoires
dorsale et pectorale sont les mêmes polygones, les taches kohaku sont les mêmes
taches à bord doux, l'œil, le halo doré qui ne s'allume qu'avec la tenue et
les quelques étincelles de la fin sont là aussi. Ce qui change, c'est
l'endroit : elle est dessinée **avant** la coque et avant la rame, donc la
rame passe devant elle. La profondeur est vraie par construction, pas par
chance.

Sa hauteur suit exactement le même calcul de centre du bateau (`origin`,
`boatCenter`, le tangage) que le shader utilise, pour qu'elle reste sur la
même ligne d'eau sans dérive — et elle nage un cheveu plus bas que le bord de
la coque, pour que la nageoire dorsale ne soit pas avalée par la coque.

Sa position ne dépend plus de la largeur de l'écran : le shader corrige le
rapport de l'image avant de dessiner (une unité de la scène vaut la hauteur
de l'écran, des deux côtés), donc la carpe garde sa station sur un écran étroit
comme sur un large (`fishTargetFor`).

### La ligne d'eau, et le HUD

Le HUD de score est en bas de l'écran, **au milieu** — et le bateau est au
milieu aussi. Sur un téléphone tenu en paysage (844×390, une vraie taille de
téléphone), la pastille de score monte à 78 px du bas du canvas : la carpe,
qui nage sous la coque, passait à 7 px de son bord supérieur, et disparaissait
derrière elle pendant qu'elle remontait des profondeurs. Le HUD cachait
précisément ce que le mode CARP QUEST est censé montrer.

La correction est faite **sur la ligne d'eau**, pas sur la carpe : la ligne
monte de 0.50 à 0.60 de la hauteur de l'écran, et la ligne du bateau avec
elle (`HORIZON` et `BOAT_LIFT`, les mêmes deux nombres des deux côtés — le
shader les place, `rowing_display.js` s'en sert pour la carpe ; s'ils
divergaient, elle nagerait ailleurs que sous le bateau). La carpe remonte
aussi moins loin des profondeurs (`FISH_RISE_DEPTH`), pour qu'elle reste
visible pendant toute sa remontée.

Mesuré à 844×390, avec le HUD réel et la carpe à sa taille actuelle : elle est à
**34 px** au-dessus de la pastille une fois en station, et à **16 px** au plus
profond de sa remontée (`FISH_RISE_DEPTH` a baissé de 0,07 à 0,045 quand elle a
grandi). Avant tout cela, c'était 7 px — et −43 px, c'est-à-dire cachée.

### La trace

- **Le bilan de fin de séance** dit « 3 koi landed » (« koi landed » s'il n'y en a
  eu qu'une), dans le vocabulaire du jeu — comme « new livery ». Il ne dit plus
  « best chain » ni « daily par reached » : rien à l'écran ne les explique, et le
  HUD ne les montre plus (le résumé enregistré les garde).
- **Le nombre de carpes est enregistré.** Les carpes se pêchent à la suite, une
  séance en pêche une ou dix : le serveur garde **combien**, pas seulement si
  l'une l'a été. Colonne `workouts.koi_count` (remplie à l'enregistrement depuis
  `runScore.fish.count`), à côté de `koi_landed`, qui reste parce que c'est ce que
  lisent les anciennes apps. Une séance enregistrée avant le compte n'avait au plus
  qu'une carpe (c'était la règle) : `koi_count` y vaut 1, et la migration le
  rétablit pour les lignes existantes. NULL quand aucune n'a été pêchée.
- **La carte de séance** porte une petite marque rouge, comme la marque dorée du
  par du jour — suivie de « ×3 » quand elle en a pêché plusieurs. Pour cela :
  la colonne ci-dessus et une RPC **additive** (`list_workout_kois`, qui renvoie
  maintenant `koi_count`) — le même schéma que le score et le par, parce que
  `list_workouts` ne peut pas changer son type de retour. (Une fonction ne peut
  pas non plus changer son type de retour sur place : la migration la supprime et
  la recrée dans le même passage ; un client qui ne connaît que `koi_landed`
  ignore le champ en plus.)
- **Le compteur des carpes pêchées**, sur l'écran d'historique : combien de
  carpes, **toutes**, de toutes les séances (la somme des `koi_count`) — et, dans le
  récapitulatif, **celles de la semaine, du mois et de l'année**, une ligne dans chacun
  des trois blocs (0 est une vraie réponse ; si le serveur ne répond pas, aucun nombre
  n'est affiché). C'est une mémoire, pas une cible — il n'y a pas de « 3/15 » nulle part. Un serveur d'avant
  le compte ne dit que « une carpe a été pêchée » : l'app compte alors une carpe
  par séance, ce qui était exact.
- **La distance se voit au HUD.** Un anneau propre à la carpe, **signé** :
  vide là où la carpe a surgi, il se remplit dans le sens des aiguilles à mesure que
  le bateau gagne sur elle (plein à la prise), et il passe **or** quand elle est
  pêchée. Quand on ralentit et qu'elle s'éloigne, il **s'inverse** — il se dessine
  dans l'autre sens, plus pâle, jusqu'à −1 là où elle est partie (`fishState().ring`
  va de −1 à 1, `run_view.js` dessine) — et il le dit même quand la carpe n'a plus
  de place dans la scène. C'est la promesse du mode, visible sans un mot. Une carpe
  qui s'en va emporte son anneau — rien n'est dit de ce qui a été manqué.

### Ce que la carpe n'est pas

- ❌ **Pas une consigne chiffrée.** L'app ne dit jamais « va à 2:00 ». La carpe
  nage à la vitesse que le rameur a déjà — donc relative à lui, jamais un « plus
  vite » en général.
- ❌ **Pas une cible.** Personne ne lit « koi 3/15 » nulle part. Le compteur
  dit combien on en a attrapé, jamais combien il en faut.
- ❌ **Pas une punition.** La rater ne coûte rien et ne se dit pas.
- ❌ **Pas une série d'une séance à l'autre.** Les carpes se pêchent à la suite
  pendant une séance (chacune plus rapide que la précédente), et la séance
  suivante repart de zéro. Le bilan et l'historique disent combien, séance par
  séance, et le compteur en fait le total : une mémoire, pas une collection à
  compléter.
- ❌ **Pas une comparaison.** La carpe est à celui qui l'a pêchée, comme le
  score.

---

---

## Le HUD ne garde que le score et la carpe ✅ livré

La puce du bas montrait cinq choses : un anneau « ×2 » (la chaîne), l'anneau de
la carpe, le score, des points (les poussées du jour) et une barre verte
(l'élévation). Personne ne pouvait dire à quoi servaient trois d'entre elles —
elles mesurent la **cadence** par rapport à sa propre moyenne, alors que la
carpe suit maintenant la **vitesse** — et aucune n'était expliquée : « chaîne »,
« poussée » et « par » sont des notions internes.

Il ne reste que **le score**, **l'anneau de la carpe** (la distance, par rapport à
l'endroit où elle a surgi) et — dès la première prise — **le nombre de carpes déjà
attrapées dans la séance**, en or, à côté du score (`×1`, `×2`…) : l'anneau ne dit
que la carpe en cours, et le rameur doit voir d'un coup d'œil qu'il en a déjà une. L'anneau de chaîne, l'encoche du par, les points et la barre sont
retirés de l'écran (`run_view.js`, `rowing_display.html`/`.css`), ainsi que « best
chain » et « daily par reached » du bilan. **Rien n'est supprimé du calcul** : la
chaîne continue de multiplier le score et d'accélérer la scène, les poussées et
le par sont toujours comptés et enregistrés. Si on veut les remontrer un jour, ce
sera avec un mot que le rameur comprend.

---

## Les trois façons de ramer ✅ livré

La couche de jeu est optionnelle, et le coaching aussi. Il y a **trois
façons de ramer**, choisies sur le menu de départ — l'écran qui attend la
première rame, parce qu'une séance part toujours à froid. C'est un menu d'app :
trois grandes lignes l'une sous l'autre, en paysage, un dessin par mode.

| | **ZEN** | **GUIDED** | **CARP QUEST** |
|---|---|---|---|
| Le coaching (messages, jalons, défis) | | ✓ | |
| Le score, la chaîne, le par du jour, le fantôme, l'habillage, la carpe | | | ✓ |
| Le jour qui tourne, la pluie, l'aurore | ✓ | ✓ | ✓ |

- **ZEN** — l'ancien mode calme, renommé pour se lire comme un vrai
  choix : les mesures, l'eau, et rien d'autre.
- **GUIDED** — le coaching parle, et le jeu est éteint. Le mode par
  défaut : le jeu est ce que le rameur allume, pas ce que l'app impose.
- **CARP QUEST** — le mode dont le but est la carpe : elle nage devant à
  la vitesse du rameur, il accélère pour la rattraper, et l'anneau du HUD dit la
  distance qu'il reste (il se remplit, puis passe or à la prise). Le score et le
  fantôme restent là, mais c'est la carpe que le mode annonce.

**Le téléphone est sur le rameur, pas dans la main.** Le menu avait un nom de 21 px
et, dessous, 11 px d'explication (« the water and nothing else », « the coach calls
your moves », « catch the koi »), plus une description de 9,9 px : ni lisible de là,
ni claire — on ne savait pas ce que chaque mode ferait. Maintenant : un **nom à
39 px**, et à côté **ce que fait le mode en une ligne à 27 px** (« Just row. No coach,
no score, no game. » / « A coach gives tips and a sprint challenge. » / « A koi swims
ahead. Speed up to catch it! »), pour **les trois modes à la fois** (on choisit en
les lisant tous), sur trois lignes pleine largeur ; plus de ligne d'objectif à part.
Un écran de 904 px de large fait environ 15 cm : un pixel est 0,17 mm, donc 27 px de
haut font 4,6 mm — lisible jusqu'à 60 cm environ (réglé pour cette distance ; plus
loin, il faudrait moins de mots, pas plus de pixels : les lignes sont pleines).
`tests/e2e/game-modes.spec.js` tient ces tailles, et `tests/game_modes.test.js` tient
les phrases à 45 caractères.

**Deux étapes, dites en grand : « 1 PICK A MODE → 2 THEN START ROWING ».**

**Ramer avant d'avoir choisi : la session ne démarre pas.** Une session démarre au
premier coup de rame ; un rameur qui rame avant d'avoir touché un mode lançait une
session dans le mode que l'app avait par hasard (le dernier, ou GUIDED), et le menu
disparaissait sous lui. Maintenant le mode se choisit sur le menu, à chaque fois :
tant qu'il ne l'est pas, le premier paquet qui montre le rameur en train de ramer ne
démarre rien (`canStartSession`, `onFtmsTooEarly` : `ftms_integration.js` demande,
`controller.js` répond) et l'écran affiche **STOP ROWING / Pick a mode first, then
start rowing**, tant qu'il rame et 3 s après. Il s'arrête, choisit, rame : la session
part, dans le mode choisi. (Une reprise après une pause n'est pas un départ : elle ne
repasse pas par le menu.)

Les noms ont changé, pas les clés : le téléphone retient toujours
`justRow`, `coached` et `run`, pour qu'un rename ne coûte jamais à un
rameur le mode qu'il avait choisi.

La voix et le jeu ne coexistent pas : les trois choix sont exclusifs. Le
jeu ne peut pas être à moitié non plus — les cinq pièces s'allument
ensemble ou s'éteignent ensemble. La météo, elle, n'appartient à personne :
le cycle jour/nuit, la pluie et l'aurore tournent dans les trois modes,
parce que c'est la scène et pas le jeu.

Le choix est celui du téléphone, comme le mode coaching qu'il remplace :
rien n'est synchronisé, rien n'est demandé au serveur.

---

## Limites à connaître avant de construire

| Limite | Conséquence | Réponse |
| --- | --- | --- |
| Le rameur n’envoie qu’un paquet par seconde environ | La cadence instantanée est bruitée de quelques dixièmes | Médiane sur 3 échantillons pour la cadence, médiane sur 30 s pour la norme ; l’élévation est continue, pas un seuil |
| L’app ne connaît pas les capacités de la personne | Aucune cible absolue possible | La norme est relative à l’effort récent, par construction |
| Pas de capteur cardiaque exploitable pour jauger la fatigue | On ne peut pas adapter à l’état | On ne prétend pas le faire : le jeu ne parle que de cadence et de distance |
| Les scores de personnes différentes ne sont pas comparables | Pas de classement global sans référence | Le score reste personnel ; le « par » du jour est le seul point de comparaison |
| Le niveau de chaîne est une abstraction | Peut sembler arbitraire | Le prototype est fait pour être réglé : tous les paramètres sont en tête de `run_score.js` |

## Phasage

### Lot 1 — La course ✅ livré

- ✅ `run_score.js` câblé sur le snapshot de `ftms_integration.js` (même source que le
  coaching, aucun couplage entre les deux couches).
- ✅ Une puce discrète en bas de l’écran de rame. Elle montrait le score, un anneau de chaîne
  (« ×2 ») et une barre d’élévation ; **plus maintenant** (voir « Le HUD ne garde que… »
  plus bas) : le score, et l'anneau de la carpe.
- ✅ `payload.runScore` attaché à la sauvegarde. Le résumé complet est archivé verbatim dans
  `workout_data` (JSONB) : **aucune migration pour le stockage**.
- ✅ Une colonne `workouts.run_score` pour le seul chiffre dont l’application a besoin, et une
  RPC **additive** `list_workout_scores` — `list_workouts` garde sa signature, parce que
  Postgres refuse de changer le type de retour d’une fonction existante.
- ✅ Le score affiché sur la carte de séance (`home.html`) et dans le bilan de fin de séance.
- ✅ **Aucun texte, aucun message.** Le jeu se voit, il ne parle pas.
- ✅ La puce est masquée en mode calme (`Just Row`), qui promet un écran réduit aux mesures. La
  course continue d’être comptée et enregistrée : seule l’affichage se tait.

Deux défauts trouvés en le câblant :

1. **Les dix premières secondes n’étaient pas scorées** : sans norme, il n’y avait pas de point
   de base non plus. Une course pouvait donc finir à zéro. Le terrain compte désormais toujours,
   même avant que la norme existe.
2. **Le premier échantillon n’a pas de delta de distance** — il n’y a rien avant lui pour
   mesurer. C’est correct (le compteur du rameur est recalé à zéro au démarrage de la séance),
   mais il faut le savoir.

Le Lot 2 (la scène qui répond) est livré : c’est lui qui fait la différence entre un jeu et
une app de fitness avec des points.

### Lot 2 — La scène qui répond ✅ livré

La scène est maintenant un **instrument de jeu** : elle ne dit rien, mais elle bouge quand le
rameur tient sa cadence au-dessus de sa propre norme.

**Le passage de relais.** `RunScore.chainLevel(state)` produit un nombre entre 0 et 1 ;
`controller.js` le transmet à chaque paquet FTMS via `setChainLevel(level)` ; la scène s’en
sert pour `u_chain`. Le coaching et le jeu restent deux couches séparées : le coaching ne sait
pas que la scène existe, la scène ne sait pas qu’on rame.

**Ce que la chaîne change dans le shader** (`rowing_display.html`, uniform `u_chain` :

| Effet | Comment | Constante |
| --- | --- | --- |
| Le monde va plus vite | `u_time` (horloge de scène) accélérée, et `u_flow` (défilement) multiplié | `CHAIN_TIME_SCALE = 0.5`, `CHAIN_SCROLL_SCALE = 0.35` |
| La traînée grandit | le sillage passe de 0,20 à 0,80 de longueur, l’écume s’élargit | via `traceFactor` |
| Le jour avance plus vite | `u_day` suit l’horloge accélérée : plus de météo, plus de lumière | idem `CHAIN_TIME_SCALE` |

La scène ne s-emballe pas : l’effet est borné (×1,35 au maximum pour le défilement, ×1,5 pour
l’horloge), et il est **réversible** — la chaîne retombe, le monde ralentit avec elle.

**Le palier.** Sur un `chain_up`, `pulseChain()` gonfle brièvement le rameur et sa coque
(`u_scale` ×1,12 pendant 0,45 s). Ce n’est pas une secousse de caméra : `u_scale` ne zoome pas
le décor, il gonfle le sprite. Le rameur se cabre un instant, puis revient. C’est le seul
moment où la scène « réagit » de façon explicite, et il dure moins d’une demi-seconde.

**Aucun mot, aucun chiffre dans la scène.** Ni « accélère », ni « palier 3 », ni popup. Le joueur
voit la traînée s’allonger et le jour tourner plus vite ; il n’a rien à lire.

**Ce qui a été vérifié, et comment.** Le sandbox de développement n’a pas de GPU : le rendu
tombe sur SwiftShader et la page cesse de répondre. La vérification a donc été faite par le
**GLSL lui-même**, dans `tests/e2e/shader.spec.js` :

1. les shaders de `rowing_display.html` sont extraits, **compilés et liés** dans un vrai contexte
   WebGL → 0 erreur, programme lié ;
2. `u_chain` est un uniform **actif** et **settable** (un uniform inutilisé serait optimisé
   silencieusement, et la scène ignorerait la chaîne) ;
3. la même scène est **dessinée deux fois**, identique sauf `u_chain` : les pixels diffèrent
   (2 077 pixels modifiés sur 171 600, delta max 18, concentrés sur la bande d’eau, y 235-265) —
   la chaîne a donc un effet **visible**, pas seulement une présence dans le code.

Le reste est vérifié par `tests/scene_chain.test.js` (le niveau arrive au renderer, il est borné
à 0..1, une valeur non numérique est ignorée, le palier déclenche la pulsation).

**Ce qui n’a pas pu être vérifié ici** : le rendu animé sur GPU, et donc le rendu des
transitions (lissage de `chainLevel`, retour à la normale après un palier). La comparaison
ci-dessous a été produite en rendant la scène hors ligne, sans le code de l’application
(`u_time`, `u_day`, `u_flow`… étant posés à la main).

![sans chaîne / avec chaîne / avec pulsation](images/scene-compare.png)

*De gauche à droite : sans chaîne, avec la chaîne au maximum, avec la chaîne et la pulsation
de palier. La traînée s’allonge et s’épaissit ; le rameur se cabre au moment du palier.*

### Le calibrage — ce que la simulation a révélé

Le réglage n’est plus une intuition : il est **mesuré**. Deux outils dans `dev/` font le
travail :

- **`dev/sim_session.js`** génère une séance synthétique **fidèle** : le jitter machine est
  **corrélé** (un processus AR(1), parce qu’un erg réel ne tremble pas comme du bruit blanc),
  la cadence est **quantifiée** comme la machine la rapporte, le flywheel a de l’inertie (la
  cadence ne saute pas), et le profil a la forme d’une vraie séance (échauffement, palier,
  **poussée en saut**, cool-down, et la queue où la roue ralentit jusqu’à zéro).
- **`dev/calibrate.js`** rejoue une séance dans le **vrai code de scoring** et dit ce que
  valent les constantes.

Quatre défauts du calibrage initial sont sortis de là, et ils n’étaient pas visibles à l’œil :

1. **Le bruit du premier simulateur était du bruit blanc.** Or le jeu lit la cadence par une
   **médiane de 3 s**, qui filtre le bruit blanc et laisse passer le bruit corrélé. Le bruit
   réel d’élévation est donc le double de ce que le premier simulateur annonçait.
2. **L’échauffement remplissait la chaîne.** La norme est une médiane traînante de 30 s : dans
   une montée lente, elle arrive toujours en retard, l’élévation reste positive pendant des
   minutes, et **intégrée dans le temps, elle dépasse celle d’une poussée**. Le jeu
   récompensait la durée, pas l’intensité. Correction : l’élévation compte **au carré**
   (`LIFT_EXPONENT = 2`), ce qui inverse la hiérarchie — une poussée de +3 spm compte neuf fois
   ce qu’une rampe de +0,4 spm compte.
3. **La chaîne mourait en six secondes.** Une poussée qui se termine coûtait son multiplicateur
   dans la même expiration. Correction : une **grâce** de 8 s hors flux avant que la chaîne ne
   commence à saigner.
4. **Le seuil de poussée attrapait le bruit.** Le pic de bruit atteint 2,75 spm mais ne le tient
   pas ; une vraie poussée le tient. Correction : le seuil est de 2,5 spm **tenus 5 secondes**.

Le résultat, sur les quatre profils simulés (`node dev/sim_session.js --sweep-lift`) :

| profil | chaîne max | poussées | temps en flux |
| --- | --- | --- | --- |
| erg (échauffement + palier + une poussée) | ×2 | 1 | 470 s |
| steady (cadence tenue constante) | ×2 | 0 | 442 s |
| sprint (course + sprint final) | ×2 | 1 | 287 s |
| short (10 min, échauffement rapide) | ×3 | 0 | 285 s |

**Ce qu’on veut voir :** le rameur à cadence constante n’a presque aucun palier, la poussée
en a un, et le score suit l’effort (sprint 46 714 > erg 43 884 > steady 38 783 > short 31 231).

**Ce qui reste à faire :** le bruit du XEBEX réel est toujours inconnu — le simulateur suppose
un écart-type de 0,8 spm et une autocorrélation de 0,6. Les constantes sont calibrées sur une
**grille** (`node dev/sim_session.js --sweep`) et non sur un point, pour rester du bon côté
quels que soient les vrais paramètres. Dès que tu auras de vraies séances, il faudra les
rejouer : `node dev/calibrate.js session.json`.

### Lot 3a — La Course du Jour ✅ livré

**Le cours du jour** (`daily_course.js`, module pur, testé) donne à chaque rameur du jour :

- **les conditions** : le ciel et la météo sont tirés de la **date et de l’heure locales**, donc
  tout le monde qui rame à la même heure rame sous le même ciel. Le shader savait déjà varier
  par jour (`u_day`) : c’est cette graine qui le nourrit maintenant ;
- **un par** : un seul objectif, dans le vocabulaire du jeu — le multiplicateur de chaîne à
  atteindre (×2 à ×4) et le nombre de poussées à placer (1 à 3).

**Ce n’est ni une séance d’entraînement, ni une injonction, ni un classement.** Rien ne se
configure avant de ramer. Le par est une **marque**, pas une consigne : l’app ne dit jamais
« x3 », ne dit jamais que tu l’as raté, ne retient pas de série, ne te relance pas demain. Si
tu rates le par du jour, il ne se passe **rien**.

**L’affichage est muet — et il n’y en a plus à l’écran :** le par se marquait par une encoche
dorée sur l’anneau de chaîne et un point par poussée attendue. Ces marques ont été retirées avec
l’anneau (voir plus bas) : le par du jour reste calculé et enregistré (`daily_par_reached`), et le
ciel suit toujours le jour, mais rien ne le montre pendant la séance. Le jour où le par est atteint,
la scène reçoit toujours la même pulsation qu’un palier — un bref gonflement du rameur.

**Le par est dans les règles, pas dans la vue.** `RunScore.setDailyPar(state, par)` donne au
moteur la cible ; c’est lui qui signale l’atteinte (`event.parReached`) et qui l’archive dans le
résumé (`dailyPar`) — donc dans la payload, donc dans la base, sans migration. La vue ne fait
que dessiner ; le contrôleur ne fait qu’orchestrer.

**La trace dans l’historique.** Le bilan de fin de séance dit « daily par reached ». Mais le
rituel ne vaut que s’il laisse une trace : la carte de séance porte donc une **petite marque
dorée** quand le cours du jour a été atteint. Pour cela, il a fallu une colonne
(`workouts.daily_par_reached`) et une RPC **additive** (`list_workout_daily_pars`) — le même
schéma que le score : `list_workouts` garde sa signature, parce que Postgres refuse de changer
le type de retour d’une fonction existante. La migration est **additive** : `ADD COLUMN IF NOT
EXISTS`, et rien n’est touché à ce qui existe.

**Ce que la Course du Jour n’est pas encore :** un classement. Le par est le même défi pour
tout le monde, mais votre performance à côté est la vôtre. Le jour où le score de la journée
sera comparable entre les gens (là, on comparera des **temps**, seuls le temps et la distance
sont comparables entre rameurs), un classement pourra s’y greffer.

### Lot 3b — Le Fantôme ✅ livré

**Ramer contre son propre meilleur passage.** C’est la mécanique d’« aller plus vite » la plus
directe qui soit, et la plus silencieuse : pas un mot, pas un chiffre, juste une silhouette sur
la même eau.

**Aucune donnée nouvelle.** Tout était déjà là :

- `list_workouts` renvoie déjà le `avg_pace_sec` de chaque séance — le 500 m de chaque course ;
- `get_workout` renvoie déjà les échantillons de l’une d’elles, `[temps, distance, spm, …]`.

**Qui est le fantôme** (`ghost.js`, module pur, testé) : la séance **la plus rapide** — le
meilleur 500 m — parmi celles qui sont assez longues pour être une séance et pas un sprint
(≥ 1000 m et ≥ 4 min). À égalité, la plus récente : un fantôme d’hier se bat mieux qu’un
fantôme d’il y a six mois.

**La comparaison est au même temps écoulé**, pas à la même distance : le fantôme est là où
*vous* étiez à cette seconde-là. C’est la seule comparaison qui veuille dire quelque chose.

**Il rame à son propre rythme.** Sa phase de rame est intégrée de son propre cadence, tirée du
même profil : ce n’est pas votre double, c’est ce que vous avez fait la dernière fois.

**Le rendu.** Une silhouette translucide bleu froid — coque, rameur, et la rame dont la pale
entre dans l’eau — posée à l’écart où le fantôme se trouve. L’écart est borné à 400 m : au-delà,
le fantôme est sorti du cadre et il n’y a plus rien à regarder. Rien n’est écrit nulle part : ni
« vous êtes devant », ni « -32 m ».

**Le résultat de la course.** Sur l’eau, le fantôme ne disait qu’une chose : être là où il était.
Une fois la séance finie, le rameur a droit au chiffre. La comparaison est **réglée au même
temps écoulé pour les deux** — le plus court des deux — pour que personne ne puisse « gagner »
en ramant plus longtemps. Le bilan de fin de séance affiche donc l’écart en mètres, dans la
langue qu’il utilise déjà (« 42 m ahead of ghost »).

**Hors ligne, il y en a quand même un.** Le profil du meilleur run connu est **gardé sur le
téléphone** en plus du serveur : une séance commencée sans réseau se trouve quand même un
fantôme à rattraper. Le profil du serveur le remplace dès qu’il répond, s’il connaît mieux.

**Quand il n’y a pas de fantôme**, il n’y a rien non plus : pas de compte, pas de réseau, pas de
passé — la scène est simplement celle qu’elle est. L’app ne dit jamais qu’il manque.

**Ce que le Fantôme n’est pas** : un classement. Le fantôme est *vous*, votre passé. Le jour où
deux personnes partagent le même parcours — le par du jour, ou une course à distance et à
temps fixes — c’est là qu’un classement aura un sens, et pas avant.

**Les limites, en clair :**

- le fantôme vient du serveur → **hors ligne, il n’y a pas de fantôme** ;
- il mesure l’écart du mieux : le profil est échantillonné à 1 Hz, donc la comparaison est
  lisse, pas exacte au mètre ;
- la silhouette est **simplifiée** par rapport à la coque du joueur (pas de visage, pas de
  couleurs) : c’est un fantôme, il doit se lire sans se prendre pour un second bateau.

### Lot 4 — L’habillage ✅ livré

- Cosmétiques, thèmes, événements. Uniquement quand la boucle de jeu tient.
- Livré : `costume.js` (module pur) décide de la livrée, du maillot et du thème ; la scène
  les porte (sept uniforms) ; la livrée se gagne en revenant ; le thème suit le cours du
  jour. Rien n’est configuré, rien n’est dit — sauf le nom de la livrée, une fois, dans le
  bilan de séance.
- Pas fait, volontairement : **aucun choix de costume** par l’utilisateur. Un menu
  d’habillage serait une configuration, et le jeu n’en a pas. Si la boucle se stabilise,
  la prochaine étape naturelle est un **événement** de scène (un passage à franchir, une
  embellie, un événement rare) — pas un magasin.

## Comment savoir si ça marche

Les mêmes questions que `AMELIORATIONS_PRODUIT.md`, mais pour le jeu :

| Question | Indicateur |
| --- | --- |
| La couche de jeu est-elle comprise sans explication ? | Utilisateurs qui décrivent spontanément le score ou la chaîne |
| La scène qui répond est-elle ressentie ? | Observation directe : « ça avance plus vite quand je pousse » |
| La norme est-elle perçue comme juste ? | Retours sur la difficulté ; pas sur la performance |
| Le jeu fait-il revenir ? | Retour dans les 7 jours après une séance scorée, comparé à la période de référence |
| La carpe sort-elle quand on pousse ? | Le rapport entre les séances qui ont une poussée et celles qui ont une carpe — il doit être proche de 1 |
| Est-ce que ça pousse à aller plus vite **sans** que l’app le dise ? | Le nombre de montées de cadence spontanées pendant une séance |

**Ne pas** prendre l’allongement des séances comme preuve : une session plus longue peut
signaler de l’ennui autant que du plaisir.

## Decision

> On rame. L’app observe, prend pour norme ce qu’on vient de faire, et rend la course plus belle
> quand on pousse. Pas de programme, pas d’injonction, pas d’écran de préparation.
