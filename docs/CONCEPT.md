# Le concept de la gamification

> Une lecture courte de ce que le jeu est aujourd'hui, après les lots 1 à 5.
> La conception détaillée, les mesures et l'historique des lots sont dans
> [GAMIFICATION.md](GAMIFICATION.md). Ce document raconte l'idée.

## L'idée, en une phrase

**Une séance libre d'aviron devient une course silencieuse.** Le score vient de
l'élévation de cadence *au-dessus de sa propre norme*, et le monde devient plus
beau quand on pousse — jamais l'inverse. Personne ne lit un mot pendant la
course, et personne ne rate rien.

## Le point de départ : Alto's Odyssey

Alto's Odyssey est un runner sans fin : on tape pour jouer, le score vient du
**style**, la **vitesse est la conséquence**, et le monde réagit quand le joueur
est en forme. Personne n'a jamais vu Alto dire « va plus vite ».

| Alto's Odyssey | XEsync Rowing |
| --- | --- |
| Le runner est infini | La séance est la course, sans ligne d'arrivée |
| On tape pour jouer | On tire : **la cadence est la manette** |
| Les figures rapportent des points | L'élévation de cadence au-dessus de sa propre norme rapporte des points |
| Le combo se perd si on plante | La chaîne se vide si on décroche, un palier à la fois |
| Le monde accélère quand on enchaîne | La scène accélère, le jour tourne plus vite, la traînée grandit |
| Le défi du jour, identique pour tous | La Course du Jour, tirée de la date |
| Le meilleur run | Le Fantôme de son propre meilleur passage |
| *(rien)* | **La carpe** que la poussée appelle |

La transposition a une seule règle de fond : **dans Alto, la vitesse est
l'effet d'un jeu, jamais son objectif déclaré.** L'inverse est un exerciseur.

---

## 1. La règle unique : votre propre norme

Tout le jeu tient dans deux nombres, et ils sont **continus** — pas de seuil,
pas de falaise :

```
NORM = médiane de la cadence des 30 dernières secondes
LIFT = cadence du moment − NORM
```

- **LIFT > 0** → la chaîne monte, d'autant plus vite que LIFT est fort ;
- **LIFT ≤ 0** → la chaîne se vide.

Trois propriétés en découlent :

1. **La norme ne demande jamais l'impossible.** Elle est tirée de ce que la
   personne vient de faire, pas d'un standard.
2. **La norme suit l'effort.** Pousser la fait monter, décrocher la fait
   redescendre : c'est un **cliquet réversible**. Plus on pousse, plus il faut
   pousser.
3. **Elle ne harcèle jamais.** Personne ne reçoit « accélère ».

La barre deux coups/min au-dessus de la norme est une **valeur de calcul**, pas une
porte à franchir (elle n'est plus affichée). La chaîne ne dépend que du LIFT, et le
LIFT n'a pas de seuil.

### Pourquoi continu, et pas binaire

Une première version utilisait une barre et une condition de flux binaire
(`cadence ≥ barre`). Mesurée sur des séances simulées, elle ne tient pas : la
cadence instantanée d'une machine réelle oscille de quelques dixièmes de
coup/min, et la décision passait de 0 % à 99 % du temps en flux selon un
demi-point de seuil. **C'est une falaise, pas un jeu** — et le bruit réel du
rameur n'est pas connu d'avance.

L'élévation supprime le seuil : un petit changement de réglage ne renverse
rien, et un seul paquet raté n'achève pas une bonne course.

---

## 2. La chaîne

Le flux produit une **chaîne** continue, comparable au combo d'Alto :

- un palier toutes les **10 secondes** d'élévation, au carré : à +3 coups/min
  au-dessus de sa norme, c'est un palier toutes les 10 s ; à +6, deux fois plus
  vite ;
- le compteur est **continu** (une « chaleur » entre 0 et 5), pas une liste de
  paliers : le travail vers un palier n'est perdu que partiellement ;
- hors élévation, la chaîne **saigne** — mais après **8 s de grâce**, puis un
  palier toutes les 6 s. Elle ne casse pas d'un coup ;
- le multiplicateur va de **×1 à ×6**.

L'exposant au carré est ce qui empêche l'échauffement de remplir la chaîne : un
échauffement est une rampe lente, la norme traîne derrière elle, et le LIFT
reste un petit peu positif pendant des minutes — intégré dans le temps, cela
bat une poussée franche. La chaîne doit récompenser l'**intensité**, pas la
durée.

---

## 3. Le score

- **Le terrain compte toujours** : 10 points par mètre, même hors élévation,
  même avant que la norme existe. Une course ne vaut jamais zéro, et un rythme
  calme n'est jamais puni.
- **En flux**, le mètre vaut le terrain × la chaîne × un coefficient
  d'excès (×1 à ×2 selon l'élévation).
- Un palier vaut **+100 × multiplicateur**, une poussée **+250 × multiplicateur**,
  une carpe **+2 000 × multiplicateur**.

Le score est **personnel** : un passage à 20 coups/min et un passage à 30
coups/min ne sont pas comparables. Tant qu'il n'y a pas de référence commune,
le classement mondial n'existe pas.

---

## 4. La poussée — la mesure qui compte

Une **poussée** est un LIFT d'au moins **2,5 coups/min tenu cinq secondes**.

La durée compte autant que le niveau : le bruit de la machine atteint 2,5 sur un
échantillon, mais ne le tient jamais cinq secondes d'affilée. Une poussée est
donc un **effort**, pas un pic.

C'est aussi ce qui la sépare du LIFT seul. Sur une rampe tenue, le bruit porte
l'élévation jusqu'à 2,7 coups/min (pire cas de la grille de simulation) ;
une vraie poussée ne dépasse pas 3,0. **L'élévation ne sait pas distinguer un
effort d'un pic ; la poussée si.**

Ce qu'elle fait :

- elle paie (250 × multiplicateur) ;
- elle **rehausse la norme** pour les trente secondes qui suivent : le risque
  est dans la mécanique, pas dans une règle cachée ;
- elle compte pour la chaîne et le par du jour ; la carpe, elle, n'en dépend plus
  (voir plus bas).

---

## 5. La carpe

**Un lièvre qui nage devant le bateau, à la vitesse de croisière du rameur.**

- Le rameur tient son rythme : la distance ne bouge pas. Il accélère un peu : il
  s'en approche, et à zéro elle est **pêchée**. Il ralentit : elle s'éloigne, et
  si elle prend trop d'avance elle s'en va. **Rien n'est dit** : une carpe qui
  n'a pas été pêchée n'est pas un échec, elle ne laisse aucune trace.
- Pêcher une carpe rend la suivante plus rapide (la croisière est devenue la
  vitesse qu'il a fallu pour la rattraper). En laisser filer une ne coûte rien :
  la suivante repart de la vitesse réelle du rameur. Pour en pêcher beaucoup, il
  faut accélérer au bon moment et ne pas trop se fatiguer : **c'est un jeu de
  rythme**.
- Elle vaut **2 000 points × la chaîne** (4 000 à ×2, 8 000 à ×4). Le terrain
  vaut ce qu'il valait avant : la carpe est un **bonus**, jamais une condition.

**Et si on n'accélère jamais ?** On n'attrape pas de carpe — et ce n'est pas un
échec, c'est **ZEN** qu'il faut. Les deux modes ne demandent pas la même chose :
CARP QUEST demande de relever son rythme, ZEN n'en demande aucun. Un compteur de
carpes à zéro n'est donc pas un manque, c'est la mesure d'un rameur qui rame
comme il veut — et le mode qui lui va est ailleurs.

**Ce qu'on voit.** Elle nage **devant** le bateau, sur la houle — et la rame du
bateau passe devant elle quand elle s'en approche — et **le rouge se réchauffe
vers l'or à mesure qu'on la rattrape** : le rameur est renseigné sans un mot, dans la langue que
la scène parle déjà. Un halo doré et quelques étincelles s'allument quand la
tenue est assez avancée pour mériter d'être annoncée.

![la carpe seule / presque pêchée](images/scene-koi-compare.png)

*À gauche la carpe à sa distance de départ ; à droite, presque pêchée : elle prend la lumière.*

**La distance se voit aussi au HUD.** Un anneau propre à la carpe dit où l'on en est
par rapport à l'endroit où elle a surgi : **vide** là, il se **remplit** (dans le sens
des aiguilles) à mesure que le bateau gagne sur elle, et il passe **or** quand elle est
pêchée. Si l'on ralentit et qu'elle s'éloigne, il **s'inverse** : il se dessine dans
l'autre sens, plus pâle, jusqu'à ce qu'elle soit partie — et il le dit même quand la
carpe est hors de l'écran. C'est la seule chose que le HUD dise, et c'est la promesse
du mode. Une carpe qui s'en va emporte son anneau : rien n'est dit de ce qui a été
manqué.

**Ce qui est dit.** Une ligne dans le bilan de fin de séance — `koi landed` —
une petite marque rouge sur la carte de séance, et le **compteur des carpes
pêchées** sur l'écran d'historique — au total, et dans le récapitulatif, celles de la
semaine, du mois et de l'année. Le compteur est une mémoire, pas une
cible : il dit combien on en a attrapé, jamais combien il en faut.

![l'historique et son compteur de carpes](images/history-koi.png)

**Ce qu'elle n'est pas** : ni une consigne, ni une cible (« koi 3/15 » n'existe
nulle part), ni une punition, ni une série — une carpe par séance, la séance
suivante repart de zéro — ni une comparaison.

---

## 6. La Course du Jour

Une course **identique pour tout le monde**, tirée de la date et de l'heure.

- Les **conditions du jour** (météo, thème de l'image) sont tirées d'une graine
  date + heure : le shader sait déjà varier par jour, la scène le suit.
- Le **par du jour** se dit en deux mots de jeu : un multiplicateur à atteindre
  (×2, ×3 ou ×4) et un nombre de poussées (1 à 3).
- Quand il est atteint, le ciel change et le bateau gonfle un instant. **Aucun mot** :
  le par est une marque, pas une récompense. (Le HUD ne le marque plus : l'anneau de
  chaîne et ses points ont été retirés de l'écran.)

---

## 7. Le Fantôme

Ramer contre son propre meilleur passage.

- Le profil vient des séances que le serveur a déjà (`list_workouts`,
  `get_workout`) : **aucune donnée nouvelle, aucune migration**. Seuil :
  1 000 m et 4 minutes.
- La comparaison est **au même temps écoulé**, pas à la même distance : le
  fantôme est là où *vous* étiez à cette seconde-là. C'est la seule comparaison
  qui veuille dire quelque chose.
- Il rame **à son propre rythme** : sa phase de rame est intégrée de sa
  propre cadence. Ce n'est pas votre double, c'est ce que vous avez fait la
  dernière fois.
- L'écart est borné à 400 m ; il est une silhouette translucide, pas un double
  opaque.
- À la fin de la séance, une seule ligne : « N m devant le fantôme » ou
  « N m derrière le fantôme ». Le résultat est réglé **au temps écoulé le plus
  court des deux courses** : personne ne rame plus longtemps pour rester devant.
- Hors ligne, le profil est **mis en cache sur le téléphone** : une séance
  commencée sans réseau porte quand même son fantôme.

---

## 8. L'habillage, et le décor qui suit

### Ce que le rameur porte

La **livrée** (la coque) et le **maillot** viennent du **nombre de séances
faites**. Une livrée se gagne en revenant, pas en étant meilleur que quelqu'un
— un rameur de loisirs et un rameur d'entraînement atteignent les mêmes coques à
la même vitesse.

| Séances | Livrée | Lieu |
| --- | --- | --- |
| 0 | les couleurs du club | les conifères |
| 5 | la rayure | la clairière |
| 15 | le vernis de l'aube | l'automne |
| 40 | le vernis de la nuit | les neiges |
| 100 | la coque d'or | la côte d'or |

Le **thème** vient de l'heure du jour : un étalonnage posé sur toute l'image,
comme un grade de cinéma, quelques pour cent par canal. C'est le même pour
tout le monde au même moment, et c'est volontairement **tendre** — un thème qui
s'imposerait serait un effet, pas une météo.

**L'habillage n'est pas un magasin, pas une barre de progression, pas un
score.** Rien ne s'achète, rien ne se configure, l'app ne dit jamais « plus que
deux séances et vous aurez la rayure ». La livrée change, et la scène le montre.

**Le changement s'annonce avec de la lumière** : un balayage qui traverse le
monde — les collines d'abord, puis la coque — et qui dure 2,2 s sur l'horloge
réelle.

![les couleurs du club / la rayure](images/scene-livery.png)

*À gauche, les couleurs du club ; à droite, la rayure — le maillot suit la coque.*

### Ce que le monde fait

Le décor change sur **la même progression que la coque** : un nouveau bateau est
aussi un nouvel endroit.

![les conifères / l'automne](images/scene-biome.png)

*Le même endroit, quinze séances plus tard : les collines, les pins, l'air.*

Et surtout, **le décor répond** :

- quand la chaîne monte, **les collines respirent** plus fort et les pins se
  penchent dans le vent ;
- la crête glisse **lentement** vers un profil triangulaire : même amplitude,
  même longueur d'onde — la montagne change de forme, pas de taille — avec une
  inertie d'une trentaine de secondes et un plafond à 75 %. La montagne change
  comme un paysage change au fil d'une matinée, pas comme un interrupteur ;
- **le village est sur les collines** : un groupe de cottages, un moulin dont les
  ailes tournent sur l'horloge, un clocher, une tour à dôme. Il est **peint par le
  shader lui-même**, dans la même passe que le relief : il n'y a plus de second
  canvas 2D posé par-dessus le WebGL, et donc plus de copie de la formule de la
  crête — une seule source de vérité, la crête que le relief peint. Il est
  réparti sur les **bandes basses** du relief — les pentes qui descendent vers
  l'eau, pas le sommet — et chaque bande a son propre village, à sa propre
  taille : plus la pente est proche, plus les maisons sont grandes. Un bâtiment
  porte **la couleur de la colline sur laquelle il se trouve** (le même mélange
  des deux couleurs de crête que le shader peint pour cette bande) et **une seule
  couleur** : murs et toits de la même teinte, sans deux-tons.
  Il est **planté**, pas posé en équilibre : son mur descend plus bas que sa
  propre base, et c'est **le sol qui le découpe**, au pixel près, le long de la
  crête — le bâtiment suit la pente au lieu de tenir sur une pointe ou de
  flotter au-dessus d'un creux. Les collines plus proches le cachent quand leur
  ligne monte devant lui : c'est l'ordre de peintre du shader, qui fait la même
  chose.
  La hauteur et le défilement sont la même formule : un village reste sur la
  crête qu'il échantillonne, à la vitesse de cette crête (0,095 à 0,200 selon
  la bande). L'échantillonner à une autre vitesse le désynchroniserait de la
  colline sous lui, et ça se voit.

- **le village n'est pas partout.** Une pente n'est pas habitée d'un bout à
  l'autre : elle l'est par **districts** — une contrée de quelques hameaux,
  puis de la campagne vide, puis une autre contrée. Chaque pente a sa propre
  part de pays habité (un cinquième, un quart, un tiers selon la pente), et
  ces parts sont toutes différentes : deux pentes toujours en unisson ne
  seraient qu'une seule pente, dessinée quatre fois. Avant, chaque
  emplacement était un tirage à pile ou face et la rive était saupoudrée de
  hamelets sans fin — on passait toujours devant un village, et il ne
  voulait rien dire. Maintenant le village est un **événement**, avec du vide
  entre deux, et une crête dépeinte ne se prend pas pour un hameau.
- et il n'y a pas **un** village mais plusieurs formes : la maison (large ou
  étroite, au toit plus ou moins pentu), la **grange** — large et basse, le
  même toit aplati —, la **meule**, ronde à la base, le **hangar**, dont le
  toit ne penche que d'un côté, le moulin, le clocher, la tour à dôme. Un
  hameau n'est pas toujours deux cottages non plus : il peut n'en avoir
  qu'un. Et le clocher reste rare — un hameau sur cinq —, le moulin plus
  courant : un hameau sur trois (il était un sur treize, et des séances
  entières passaient sans en voir tourner un : c'est ce pour quoi on regarde
  la rive). Les maisons, les granges et les meules font le furniture de la
  pente ; le moulin et le clocher sont ses landmarks.
- **les sapins de la rive sont des sapins.** Ils étaient dessinés comme des
  pyramides : larges comme leur propre emplacement — un cinquième de la
  largeur de l'écran — et hauts de quelques pixels seulement. La raison
  était une unité de travers : leur largeur était comptée dans la largeur
  de l'écran, leur hauteur dans la hauteur, et l'écran est plus large
  qu'il n'est haut. Un conifère est maintenant **beaucoup plus étroit que
  haut**, à **côtés creux**, et il finit en pointe : un épicéa, un vieux
  sapin plus large au pied, un jeune arbre bas et touffu, et de temps en
  temps un **chicot mort**, nu. Ils ne sont plus non plus alignés : chacun
  prend sa place sur la rive, et une lente déformation les regroupe et les
  espace. Les clairières, elles, existaient déjà — la forêt vient de la
  biome, et la rive garde ses trous.

![collines rondes / pics anguleux](images/scene-peaks.png)

### La scène, en mouvement

La scène n'a été regardée qu'en photos fixes jusque-là. Elle tourne maintenant :
[`tests/e2e/scene-loop.js`](../tests/e2e/scene-loop.js) charge la vraie page,
laisse tourner la vraie boucle d'animation et saisit l'image composée après
chaque dessin — le WebGL, qui porte maintenant la carpe **et** le village —
c'est l'app, en mouvement, pas une reconstitution.

![la scène qui roule](images/scene-loop.gif)

Cinq choses que ces images ont fait corriger :

- **le fantôme ramait à l'envers.** Il avait sa propre pose — un torse qui ne
  bougeait pas, une rame qui balayait dans l'autre sens — et passait pour un
  miroir du rameur plutôt que pour un rival. Il prend maintenant les **mêmes
  keyframes** que le joueur, à sa propre phase : mêmes sept articulations,
  même œillet de rame, même pale. Sa phase est remise sur la piste du joueur
  avant de partir au shader, parce que le profil compte ses tractions depuis la prise
  d'eau et le traqueur les compte depuis la fin de l'appui.
- **la carpe apparaissait de nulle part.** Elle était déjà à sa station, en
  pleine eau, à l'instant où la chaîne l'appelait. Elle **remonte des
  profondeurs** à son apparition. La capture est quelque chose qu'on regarde
  se produire, et elle se joue dans un seul sens : à mesure que la chaîne
  est tenue, l'écart se referme jusqu'à ce qu'elle arrive **exactement à la
  position du bateau** — rattrapée veut dire que le bateau l'a vraiment
  rejointe, pas juste approchée. Elle y **disparaît aussitôt**, avec un
  éclat des mêmes étincelles dorées que la tenue fait déjà briller. Si la
  chaîne casse avant, elle n'est pas prise : elle **fuit vers la droite,
  plus vite que le bateau**, en plongeant - une fuite, pas un effacement.
  Un bug de signe faisait plonger la remontée et la fuite vers le haut au
  lieu du bas (`fishDepth` était additionné à sa position au lieu d'être
  soustrait) - corrigé au passage. Sa taille suit aussi celle du bateau
  (sa pulsation comprise) plutôt qu'une taille fixe.
- **les lucioles étaient des lanternes.** Roses, bleues et blanches, avec un
  halo deux fois trop large. Elles sont **jaunes**, et le halo fait la moitié
  de la taille.
- **la carpe passait devant la rame.** Elle était un second `<canvas>` 2D
  posé par-dessus le canvas WebGL : une carpe sous un bateau se retrouvait
  donc *devant* la rame de ce bateau. Elle est revenue dans le fragment
  shader, dessinée avant la coque et avant la rame — la profondeur est
  vraie par construction, et le gif la montre.
- **le fond défilait comme le bateau.** Les huit bandes de collines
  glissaient à des vitesses trop proches les unes des autres : les
  montagnes lointaines filaient presque aussi vite que la rive proche, et
  l'ensemble lisait comme un mur de terrain qui s'enfuit. Chaque bande a
  maintenant **sa propre vitesse, selon sa distance** : la chaîne
  lointaine rampe (0,010), la rive dérive (0,040), et l'eau — le plan du
  bateau, qui n'est pas dans cette liste — file vingt-cinq fois plus vite
  que la plus proche d'entre elles. Un fond lointain ne se défile pas à la
  vitesse du bateau qu'il a devant lui, sinon la distance est un mensonge.
  Et **la montagne a été ralentie d'un facteur dix par rapport à l'eau** :
  c'est le rapport qui était en cause, pas la vitesse absolue. Chaque
  bande, les pins et les nuages passent à un dixième de la vitesse
  qu'ils avaient dans l'app (0,10 → 0,010 pour la chaîne lointaine,
  0,40 → 0,040 pour la rive, 0,25 → 0,050 pour les nuages). La rive est
  donc à un quart de la vitesse de l'eau, où elle était à deux cinquièmes.
- **le bateau lui-même filait à une vitesse de rêve.** Le coefficient de
  défilement (`FLOW_RATE`) est passé de 0,26 à **0,10** : la surface de
  l'eau traverse désormais un dixième de l'écran par seconde — le rythme
  du bateau du rameur lui-même — au lieu d'un quart, ce qui n'est pas
  de l'eau mais un flou. Mesuré sur le vrai shader, à pleine vitesse :
  **l'eau à 46 px/s, la rive à 1,8 px/s** (contre 135 et 54 dans l'app
  d'origine). À 2,2 m/s de rameur : 20 px/s et 0,8 px/s. Le rapport
  eau/montagne passe de 2,5 contre 1 à **25,6 contre 1**.

---

## 9. Les trois façons de ramer

La couche de jeu n'est pas une religion, et le coaching non plus. Il y a
**trois façons de ramer**, choisies sur le **menu de départ** — l'écran qui
attend la première rame : **1. choisir un mode, 2. commencer à ramer**. Une
séance part toujours à froid : le score, la chaîne et l'élévation recommencent à
zéro. Qui rame avant d'avoir choisi voit **STOP ROWING** : la session ne démarre pas.

C'est un menu d'app de rowing, pas un panneau de réglages : l'app est
verrouillée en paysage et le téléphone est sur le rameur, pas dans la main, alors
les trois façons de ramer sont **trois grandes lignes pleine largeur**, chacune
avec son dessin — le lotus pour ZEN, la boussole pour GUIDED, la carpe pour CARP
QUEST — son nom à 39 px et, à côté, ce qu'elle fait en une ligne à 27 px.

![le menu de départ](images/game-panel.png)

| | **ZEN** | **GUIDED** | **CARP QUEST** |
|---|---|---|---|
| Le coaching (messages, jalons, défis) | | ✓ | |
| Le score, la chaîne, le par du jour | | | ✓ |
| Le fantôme, l'habillage, la carpe | | | ✓ |
| Le jour qui tourne, la pluie, l'aurore | ✓ | ✓ | ✓ |

- **ZEN** — les mesures, l'eau, et rien d'autre. La scène reste ce
  qu'elle est, les collines restent rondes, la coque porte les couleurs
  d'avant l'habillage. C'est l'ancien mode calme : le même silence, mais
  cette fois il se lit comme un choix et pas comme un réglage.
- **GUIDED** — le coaching parle : messages, jalons, le défi « Sprint
  X m ». Le jeu, lui, est éteint. C'est le mode par défaut.
- **CARP QUEST** — le mode dont le but est la carpe : elle nage devant à
  la vitesse du rameur, il accélère pour la rattraper, et l'anneau du HUD dit la
  distance qu'il reste. Le score et le fantôme restent là, mais c'est la carpe que
  le mode annonce.

**Les clés n'ont pas bougé.** Le téléphone retient toujours `justRow`,
`coached` et `run` : les noms ont changé, pas ce qui est mémorisé, pour
qu'un rename ne coûte jamais à un rameur le mode qu'il avait choisi.

**La voix et le jeu ne coexistent pas.** Les trois choix sont exclusifs :
un rameur qui veut les deux doit en choisir un, et l'app ne demande pas
lequel — elle propose les trois et garde la réponse.

**Le jeu ne peut pas être à moitié.** Le score, le par du jour, le
fantôme, l'habillage et la carpe s'allument ensemble ou s'éteignent
ensemble : il n'y a pas six interrupteurs, il y a trois façons de ramer.

**La météo n'appartient à personne.** Le cycle jour/nuit, la pluie et
l'aurore tournent dans les trois modes : c'est la scène, pas le jeu. Seul
le *par* du jour est une marque du jeu, et il s'éteint avec lui.

Le choix est celui du téléphone (comme le mode coaching qu'il remplace) :
rien n'est synchronisé, rien n'est demandé au serveur.

## 10. Ce que le jeu ne fera jamais

- ❌ **Pas de séance d'entraînement.** Aucun intervalle, aucune pyramide, aucune
  cible de distance, aucun chronomètre de série, aucun écran de préparation. On
  configure rien avant de ramer.
- ❌ **Pas d'injonction.** Jamais « accélère », jamais « tu devrais », jamais de
  commentaire sur la technique ou l'état physique : les données ne permettent
  pas de l'évaluer.
- ❌ **Pas de culpabilisation.** Pas de série à perdre, pas de reproche, pas de
  comparaison avec les autres pendant l'effort. Ramer et s'arrêter restent des
  options neutres.
- ❌ **Pas de score non comparable.** Le score reste personnel.
- ❌ **Pas de doublon avec le coaching.** Le coaching parle, le jeu montre. Un
  seul message à la fois.
- ❌ **Pas de magasin, pas de barre de progression.**
- ❌ **Pas de mot dans la scène.** Le jeu se voit, il ne parle pas.

---

## 11. Comment c'est fait

Deux couches qui ne se connaissent pas :

```
   paquet FTMS ──► couche de jeu (run_score.js)  ──► couche de jeu calcule
        │                    │
        │                    └──► chainLevel (0..1) ──► scène (u_chain)
        └──► couche verbale (coaching) ──► coaching parle
```

- **Les règles sont pures** : `run_score.js` (score, chaîne, poussée, carpe),
  `daily_course.js` (Course du Jour), `ghost.js` (Fantôme), `costume.js`
  (habillage), `game_modes.js` (les trois façons de ramer) — cinq modules sans DOM, sans
  réseau, sans timers, testés sans navigateur (`node --test tests/*.test.js`).
- **Un seul point de contact** avec la scène : `RunScore.chainLevel(state)` →
  `setChainLevel(level)` → l'uniform `u_chain`. Le coaching ignore que la scène
  existe ; la scène ignore qu'on rame.
- **Un mode agit sur la règle, pas sur l'affichage** :
  `RunScore.setFishEnabled()`, `Costume.plain()`, et le `runScore` du payload
  sans son score. Éteint, ce n'est pas caché — c'est absent.
- **La carpe est dans le shader**, avec le bateau : elle est dessinée avant
  la coque et avant la rame, donc elle passe derrière le bateau — ce qui est
  la vérité de la scène. Les repères du décor, eux, restent en 2D, sur leur
  propre `<canvas>` : une SDF ne donne pas un clocher. La géométrie du bateau
  et de la carpe reste dans le shader.
- **Le serveur n'est jamais réécrit** : chaque nouveau chiffre est une
  **colonne additive** et une **RPC additive** (`run_score`, `daily_par_reached`,
  `koi_landed`), parce que `list_workouts` ne peut pas changer son type de
  retour. Le payload complet de la séance est archivé verbatim en JSONB.

---

## 12. Ce qui n'est pas encore vérifié

- **Le rendu animé n'a jamais été vu sur un vrai GPU.** Le sandbox de
  développement n'a pas de GPU : le shader est compilé, lié et comparé pixel
  par pixel dans un vrai contexte WebGL (`tests/e2e/shader.spec.js`), et
  `tests/e2e/scene-loop.js` en tire une animation complète (l'app réelle, à
  son propre rythme : chaque image de la boucle avance la scène de 0,13 s,
  comme sur un téléphone) — mais sur un vrai GPU, **la première chose à
  regarder sur le téléphone**. La scène ne s'est jamais vue qu'à 0,6 image
  par seconde.
- **Le bruit réel du XEBEX est inconnu.** Les constantes sont calibrées sur une
  grille simulée (`dev/sim_session.js`, `dev/calibrate.js`), pas sur une séance
  réelle : elles sont justes *à l'intérieur de la grille*, et une vraie séance
  permettrait de les corriger.
- **Le retard de l'animation est mesuré, mais pas jusqu'au bout.** Le traqueur
  accroche le cycle de rame aux ticks du rameur, qui arrivent **une fois par
  seconde** et disent seulement « une traction a eu lieu » : chaque traction est
  donc connue à la demi-seconde près, et le filtre ramène ça à environ 0,1 s de
  tremblement. `dev/phase_lag.js` le mesure : **0,09 à 0,19 s** en allure
  stable, **0,23 s** sur une rampe de tempo (le cas d'un rameur qui pousse — il
  regarde l'animation à ce moment-là). Ce qui reste **sur le bateau**, en plus,
  c'est le délai de livraison du Bluetooth, sous l'app. La seule chose que le
  logiciel ne peut pas faire, c'est devenir plus fin que le paquet.
- **Le score n'est pas comparable entre personnes**, et le fantôme n'est pas
  encore fair au-delà de 400 m d'écart.

---

## Voir aussi

- [GAMIFICATION.md](GAMIFICATION.md) — la conception, les mesures, l'historique
  des lots.
- [ARCHITECTURE.md](ARCHITECTURE.md) — où vivent les règles et la scène.
- `dev/calibrate.js` — rejouer une séance vraie contre la grille de bruit.
- `tests/e2e/shader.spec.js` — le shader compilé et comparé pixel par pixel.
