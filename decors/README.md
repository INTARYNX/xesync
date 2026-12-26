# Les decors alternatifs

Onze decors de rechange pour la riviere de XEsync, plus la scene actuelle
prise comme reference. Chaque decor est un fichier `.glsl` separe, qui ne
contient que sa partie : ciel, terre, eau, batiments, meteo. Le bateau, le
rameur, la carpe, le fantome et la ligne d'eau restent ceux de l'app.

Le rameur choisit son decor sur l'ecran de lancement (voir "Dans l'app").

## Les onze decors

| Fichier | Nom | Ce qu'on voit |
|---|---|---|
| `01-fjord.glsl` | Fjord nordique | Parois enneigees, maisons rouges, eglise blanche, phare, aurore la nuit |
| `02-canyon.glsl` | Canyon desertique | Mesas a strates, cactus, maisons d'adobe, eoliennes |
| `03-lagune.glsl` | Lagune tropicale | Ile volcanique qui fume, plage blanche, palmiers, cases a toit de chaume |
| `04-metropole.glsl` | Metropole | Immeubles, fenetres qui s'allument la nuit, mats |
| `05-cerisiers.glsl` | Riviere aux cerisiers | Mont Fuji, cerisiers en fleurs, torii, pagode, petales sur l'eau |
| `06-banquise.glsl` | Banquise arctique | Glace, icebergs, cabane rouge, aurore |
| `07-bayou.glsl` | Bayou | Cypres a la mousse pendante, cabanes sur pilotis, nenuphars, lucioles |
| `08-alpes.glsl` | Alpes | Sommets enneiges, chalets, chapelle |
| `09-mediterranee.glsl` | Cote mediterraneenne | Collines, maisons blanches, cypres, campanile |
| `10-savane.glsl` | Savane | Volcan au loin, acacias, girafes, elephants, riviere ocre |
| `11-quatre-saisons.glsl` | Riviere des quatre saisons | La riviere d'origine redessinee : champs, haies, moulins, village, et une campagne qui change avec la saison |

`00-riviere-actuelle.glsl` est la scene de l'app, mot pour mot. Elle sert de
reference : `verifier-reference.js` verifie qu'elle redonne exactement
l'image du shader de l'app.

Chaque decor a son cycle complet : aube, plein jour, crepuscule, nuit, avec
ses propres couleurs. La chaine (la tenue de l'allure du rameur) fait bouger
chaque decor a sa maniere.

## Le temps qu'il fait, et la nuit

| Decor | Mauvais temps | La nuit |
|---|---|---|
| Fjord | Neige | Aurore verte |
| Canyon | Vent de sable | Voie lactee, etoiles filantes |
| Lagune | Averse, arc-en-ciel | Plancton qui brille, Voie lactee, lueur du volcan |
| Metropole | Pluie grise, couchee | Projecteurs, avion, feux des toits |
| Cerisiers | Petales en rafales | Lanternes de papier |
| Banquise | Blizzard ou poussiere de glace | Aurore violette et rose |
| Bayou | Bruine et brume | Lucioles, anneau de lune, orage au loin |
| Alpes | Brume du matin, flocons lents | Etoiles filantes |
| Mediterranee | Averse d'ete, arc-en-ciel | Feu d'artifice |
| Savane | Poussiere, orage au loin | Grande lune rousse, Voie lactee |
| Printemps | Averse, arc-en-ciel | Etoiles filantes |
| Ete | Orage | Voie lactee, lucioles |
| Automne | Le vent emporte les feuilles | Les oies au soir, etoiles filantes |
| Hiver | Neige | Aurore |

Le mauvais temps ne vient pas tous les jours : `meteo()` tire au sort selon
`u_day`.

Le decor 11 part de la saison reelle, et passe a la suivante toutes les 30
minutes de seance, en 20 secondes (`app/decors.js`, `seasonAt`). L'uniform
`u_saison` donne la part de chaque saison.

## Le contrat d'un decor

Un fichier de decor definit trois fonctions, et rien d'autre :

    vec3 decorSky  (vec2 P, float u, float y, float horizon, float flow, float aspect)
    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect)
    vec3 decorOver (vec3 col, vec2 P, float u, float y, float horizon, float flow)

- `decorSky` : tout ce qui est au-dessus de la ligne d'eau.
- `decorWater` : tout ce qui est en dessous.
- `decorOver` : ce qui passe devant le bateau (brume, pluie, lumieres, petales).

Ce qu'elles recoivent :

| Nom | Ce que c'est |
|---|---|
| `u` | l'abscisse, de 0 a 1, de gauche a droite |
| `y` | l'ordonnee, de 0 en bas a 1 en haut |
| `P` | le meme point, mais avec les distances justes (x corrige par le format de l'ecran) |
| `horizon` | la ligne d'eau (0.60) |
| `flow` | le defilement du decor : il augmente quand le rameur tient sa cadence |
| `aspect` | largeur / hauteur de l'ecran |

Les uniforms de l'app sont tous la : `u_time` (un tour d'horloge en 300 s),
`u_chain`, `u_day`, `u_speed`...

## Les aides

`decors/aides.glsl` contient des raccourcis ecrits une fois pour tous les
decors. Les plus utiles :

- `dayPhase()`, `nightK(tt)`, `soirK`, `aubeK`, `lampesK`, `sunHeightNow` :
  l'heure qu'il est. 0 = aube, 0.25 = plein jour, 0.5 = crepuscule, 0.70 a
  0.90 = nuit. `horloge()` : un temps qui ne saute pas quand `u_time` repart a zero.
- `couleurHeure`, `cielDegrade`, `eclairage` : les couleurs selon l'heure.
- `soleil`, `lune`, `etoiles`, `voieLactee`, `filantes`, `orageLointain`,
  `nuages`, `couvrir` : le ciel.
- `vaguesEau`, `fondEau`, `pointMiroir`, `eclatEau` : l'eau. Le paysage s'y
  reflete en repassant par la meme fonction `relief()` que le ciel.
- `meteo`, `pluie`, `neige`, `poussiere`, `arcEnCiel` : le temps qu'il fait.
- `noise1`, `brise`, `fbm3`, `fbm4` : le bruit, moins cher que `noise` et `fbm`.

Deux macros posent les arbres et les batiments sur un sol. Avant de s'en
servir, le decor definit :

    #define SOL(x)          la hauteur du sol a l'abscisse x
    #define BATIMENT(p, k)  la part du pixel couverte par le batiment de type k
    #define FORME(p, h, k)  vec3 : la part du tronc, du feuillage, et de la lumiere

Puis :

- `HAMEAU(SC, FREQ, DENS, TAILLE, ASPECT, PX, PY)` : un hameau, une a trois
  maisons par case. Le decor declare `hCover`, `hKind` et `hP` ; apres
  l'appel, ils disent ce qui couvre le pixel. `facade` peint murs et fenetres.
- `ARBRES(SC, FREQ, DENS, HAUTEUR, PORTEE, ASPECT, PY, SOL, FORME)` : une
  rangee d'arbres en bosquets. Le decor declare `vec3 part`, qui recoit les
  trois parts de `FORME`.

## Le cout

`cout.js` compare chaque decor a la riviere actuelle (100 %), sur la carte
graphique du PC. Mesure du 2026-12-26 (Intel UHD 630) : de 78 a 95 %, a 5 ou
10 % pres. Le bateau et le rameur font l'essentiel du temps. Rien n'a encore
ete mesure sur un telephone.

Ne pas mesurer en rendu logiciel : il calcule aussi ce qu'un `if` fait sauter.

## Dans l'app

Apres chaque modification d'un `.glsl` :

    node decors/outils/vers-app.js              # ecrit app/decors_glsl.js
    node decors/outils/vers-app.js --vignettes  # et les images du menu

`tests/decors.test.js` echoue si on l'oublie.

- `app/decors.js` : la liste des decors (l'ordre et le nom a l'ecran), la
  coupe du shader de l'app et la mise en place du decor, le tour des saisons.
- `app/decors_view.js` : la bande de vignettes de l'ecran de lancement.
- `app/rowing_display.js`, `setDecor` : prepare le decor et le met a la place
  de l'autre. Si un telephone refuse un decor, la riviere d'origine reste.

Pour voir le shader complet d'un decor :

    node decors/outils/assembler.js 07-bayou.glsl

## Sur le site

La page d'accueil (`site/index.html`) dessine les memes decors, avec le meme
bateau. Apres chaque modification d'un `.glsl` ou du shader de l'app :

    node decors/outils/vers-site.js             # ecrit site/scene/*.json
    node decors/outils/vers-site.js --images    # et les images du site

`site/scene.js` dessine en quatre passes (ciel, eau, bateau, meteo) : Windows met
quelques secondes a preparer quatre petits shaders, et plus de 25 s a en preparer
un gros. `tests/site_scene.test.js` echoue si le site n'est plus a jour.

## Les outils

    node decors/outils/extraire-reference.js   # regenere communs.glsl et 00-riviere-actuelle.glsl
    node decors/outils/verifier-reference.js   # 00 doit redonne l'image de l'app, 0 octet d'ecart
    node decors/outils/images.js               # quatre images empilees par decor -> videos/images/<nom>.png
    node decors/outils/images.js 07-bayou.glsl # un seul decor
    node decors/outils/planche.js              # tous les decors sur une seule image -> videos/planche.png
    node decors/outils/rendre.js               # une video mp4 par decor -> videos/<nom>.mp4
    node decors/outils/rendre.js 07-bayou.glsl # une seule video
    node decors/outils/cout.js                 # le cout de chaque decor, compare a la riviere actuelle
    node decors/outils/mesure.js <image.png>   # mesure les formes d'une image de debug

`scene.js` fournit ce que le shader recoit, image par image : les memes
nombres que `app/rowing_display.js` (ligne d'eau, levee du bateau, rythme du
defilement, carpe), pour que les decors soient vus comme la scene les voit.

Les videos durent 20 secondes : plein jour (la chaine monte), mauvais temps,
crepuscule, nuit (la carpe arrive). Le decor 11 en donne une par saison. Elles sont rendues sans carte graphique et sans
fenetre, un decor a la fois.
