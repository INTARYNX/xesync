# Les decors alternatifs

Dix decors de rechange pour la riviere de XEsync, plus la scene actuelle
prise comme reference. Chaque decor est un fichier `.glsl` separe, qui ne
contient que sa partie : ciel, terre, eau, batiments, meteo. Le bateau, le
rameur, la carpe, le fantome et la ligne d'eau restent ceux de l'app.

Rien n'a ete modifie dans l'app : `app/rowing_display.html` est lu, jamais ecrit.

## Les dix decors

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

`00-riviere-actuelle.glsl` est la scene de l'app, mot pour mot. Elle sert de
reference : `verifier-reference.js` verifie qu'elle redonne exactement
l'image du shader de l'app.

Chaque decor a son cycle complet : aube, plein jour, crepuscule, nuit, avec
ses propres couleurs. La chaine (la tenue de l'allure du rameur) fait bouger
chaque decor a sa maniere : les herbes ondulent, l'ile fume, les lucioles se
multiplient.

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

- `dayPhase()`, `nightK(tt)`, `sunHeightNow(tt)` : l'heure qu'il est.
  0 = aube, 0.25 = plein jour, 0.5 = crepuscule, 0.70 a 0.90 = nuit.
- `cielHaut`, `cielMilieu`, `cielBas` : les couleurs du ciel aux quatre
  moments de la journee, puis `cielDegrade` pour les assembler.
- `soleil`, `lune`, `etoiles`, `nuages` : le ciel.
- `vaguesEau`, `refletAstre` : l'eau.

Trois macros posent les arbres et les batiments sur un sol. Avant de s'en
servir, le decor definit :

    #define SOL(x)          la hauteur du sol a l'abscisse x
    #define BATIMENT(p, k)  la part du pixel couverte par le batiment de type k
    #define ARBRE(d, h, k)  la hauteur de l'arbre a la distance d de son tronc
    #define FORME(p, h, k)  la part du pixel couverte par l'arbre (couronne qui ne touche pas le sol)

Puis :

- `HAMEAU(SC, FREQ, DENS, TAILLE, ASPECT, PX, PY)` : un hameau, une a trois
  maisons par case. Apres l'appel, `hCover` et `hKind` disent ce qui couvre le pixel.
- `RANGEE(SC, FREQ, DENS, HAUTEUR, ASPECT, PX, PY, COULEUR, OMBRE, SOL, ARBRE)` :
  une rangee d'arbres en bosquets. Pour les sapins, les cypres etroits.
- `RANGEE_MASQUE(... memes arguments ..., SOL, FORME)` : la meme rangee, mais
  pour les arbres dont la couronne ne touche pas le sol (palmiers, acacias,
  cerisiers, cactus). Deux appels de suite, avec les memes nombres, peignent
  le tronc puis le feuillage du meme arbre.

## Integrer un decor dans l'app

Plus tard, quand un decor sera choisi. Le shader de l'app se coupe en quatre
morceaux (c'est ce que fait `assembler.js`) :

1. le prelude : les uniforms et les outils de calcul, jusqu'a `TAU` ;
2. la boite a outils : `decors/communs.glsl` puis `decors/aides.glsl` ;
3. le decor : le contenu du fichier `.glsl` choisi ;
4. le corps : la tete de `main()`, puis la queue (bateau, rameur, carpe,
   fantome) et la fin.

Entre la tete et la queue, deux appels remplacent le bloc du decor actuel :

    if (y > horizon) {
      col = decorSky(P, u, y, horizon, flow, aspect);
    } else {
      col = decorWater(P, u, y, horizon, flow, aspect);
    }

et, juste avant le bloc de la meteo :

    col = decorOver(col, P, u, y, horizon, flow);

Pour voir le shader complet d'un decor, sans toucher a l'app :

    node decors/outils/assembler.js 07-bayou.glsl

## Les outils

    node decors/outils/extraire-reference.js   # regenere communs.glsl et 00-riviere-actuelle.glsl
    node decors/outils/verifier-reference.js   # 00 doit redonne l'image de l'app, 0 octet d'ecart
    node decors/outils/images.js               # trois images empilees par decor -> videos/images/<nom>.png
    node decors/outils/images.js 07-bayou.glsl # un seul decor
    node decors/outils/planche.js              # tous les decors sur une seule image -> videos/planche.png
    node decors/outils/rendre.js               # une video mp4 par decor -> videos/<nom>.mp4
    node decors/outils/rendre.js 07-bayou.glsl # une seule video
    node decors/outils/mesure.js <image.png>   # mesure les formes d'une image de debug

`scene.js` fournit ce que le shader recoit, image par image : les memes
nombres que `app/rowing_display.js` (ligne d'eau, levee du bateau, rythme du
defilement, carpe), pour que les decors soient vus comme la scene les voit.

Les videos durent 15 secondes : plein jour (la chaine monte), crepuscule,
nuit (la carpe arrive). Elles sont rendues sans carte graphique et sans
fenetre, un decor a la fois.
