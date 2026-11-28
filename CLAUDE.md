# XEsync

## À ne jamais faire

- Ne jamais modifier la config réseau ou système du PC (IP, cartes, pare-feu, portproxy, routes) sans un « vas-y » explicite pour la commande exacte. Diagnostiquer en lecture seule, donner la commande, laisser l'utilisateur la lancer. (2026-11-28 : une IP ajoutée a coupé son internet.)
- Aucune ligne `Co-Authored-By` ni attribution dans les commits et PR : l'utilisateur l'a désactivé dans son settings.json.
- Pas de build, d'installation sur le téléphone ni de commit sans demande explicite.
- Pas de rejeu WebGL en fenêtre, ni plusieurs navigateurs en même temps : ça sature le PC. Vérifier en headless, court, une chose à la fois. Pour regarder une séance : `node dev/viewer.js captures/<id>.json --no-open --port 4192`.

## Le jeu (carpe, anneau)

- `docs/*.md` ont été écrits par Claude pour coller au code, y compris ses bugs : ne pas s'en servir pour décider du comportement du jeu. La source, c'est l'utilisateur. Lui demander le but avec ses mots avant de coder.
- Les messages de l'utilisateur sont courts et directs. Répondre court, en français simple, et s'excuser sincèrement et brièvement d'une erreur.
- Textes affichés à l'écran : mots simples, lisibles depuis le rameur (pas à la main), pas de jargon.

## Commandes utiles

- Pile de dev : `podman machine start`, puis `podman compose -f dev/docker-compose.yml up -d`. API et pages sur http://localhost:3001, compte `test` / `test`.
- Captures du téléphone : `node dev/fetch_capture.js --list`, puis `node dev/fetch_capture.js <id>` → `captures/<id>.json`.
- `adb` du projet : `capacitor/.platform-tools-win/adb.exe` (pas dans le PATH).
- Build du téléphone : `capacitor/build-capacitor.ps1 -Capture -ApiBaseUrl http://<ip-du-PC>:3001 -SkipImageBuild` ; l'APK sort dans `capacitor/android/app/build/outputs/apk/debug/app-debug.apk`.
- Tests unitaires : `node --test "tests/*.test.js"`.
