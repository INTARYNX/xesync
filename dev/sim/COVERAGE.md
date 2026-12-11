# Couverture mesuree des modules de l application

Mesuree par V8 pendant une execution complete des scenarios
(node dev/sim/run.js --coverage). Les lignes comptees sont celles du
code reellement execute, pas une declaration d intention. Un module
compile a chaque demarrage, les executions de tous les scenarios sont
fusionnees : une ligne compte comme executee si un scenario l a executee.

Total : 98.8 % (399364 / 404380 unites).

| module | couvert | lignes non couvertes | ou (numeros de ligne) |
| --- | --- | --- | --- |
| analytics.html#inline-bd395c58 | 98.7 % | 0 | - |
| api.js | 98.4 % | 7 | 29-30, 35, 60, 91, 93, 96 |
| bridge.js | 93.1 % | 8 | 15-17, 29, 47, 66, 68-69 |
| capacitor/bridge.src.js | 96.5 % | 19 | 42-43, 49, 53, 55-59, 91, 99, 104, 116, 148, 173, 194, 220, 232, 234 |
| capture.js | 99.6 % | 3 | 352-354 |
| coaching.js | 99.8 % | 3 | 111, 118, 236 |
| coaching_text.js | 100.0 % | 0 | - |
| coaching_view.js | 99.6 % | 1 | 22 |
| config.js | 100.0 % | 0 | - |
| controller.js | 97.5 % | 68 | 50, 98, 119, 126, 147, 165, 174, 180, 183, 194, 209, 225, 227, 248, 299, 327, 358, 421, 455, 472-473, 475, 533, 649, 659, 682, 684, 713, 740, 759, 779, 784, 815, 853-855, 868, 880, 889, 906-911, 962, 971, 975, 989-990, 994-996, 1000, 1056, 1072, 1075, 1078, 1090, 1123, 1242, 1253, 1272, 1275-1278, 1294 |
| costume.js | 99.3 % | 5 | 222, 229, 276-278 |
| daily_course.js | 98.2 % | 3 | 82-84 |
| debug.js | 100.0 % | 0 | - |
| debug_sim.js | 99.1 % | 2 | 48, 73 |
| ftms_integration.js | 99.7 % | 9 | 156, 212, 302, 307, 442, 466-468, 478 |
| game_modes.js | 99.0 % | 3 | 153-155 |
| game_modes_view.js | 97.8 % | 6 | 57, 75, 77, 82, 142-143 |
| ghost.js | 99.2 % | 11 | 164, 173, 182, 185, 212, 217, 221-222, 280-282 |
| home.html#inline-836282f7 | 98.4 % | 0 | - |
| rowing_display.html#inline-c756d799 | 99.3 % | 0 | - |
| rowing_display.js | 99.8 % | 11 | 141-143, 426, 444, 802, 900-902, 1120, 1278 |
| run_score.js | 99.6 % | 12 | 188, 233, 235, 242, 386, 394, 547, 551, 615, 898-900 |
| run_view.js | 99.3 % | 7 | 58, 93-95, 99, 140-141 |
| site/login.html#inline-3a215297 | 98.6 % | 0 | - |
| site/register.html#inline-594991e | 97.9 % | 0 | - |
| site/reset_password.html#inline-fbde279e | 91.4 % | 0 | - |
| site/reset_request.html#inline-9cc9cc27 | 93.3 % | 0 | - |
| site/site.js | 99.0 % | 6 | 20, 140, 143, 199, 202, 244 |
| site/verify.html#inline-8f454465 | 93.0 % | 0 | - |
| splits.js | 99.1 % | 7 | 58-60, 70, 73, 89, 144 |
| state.js | 100.0 % | 0 | - |
| test_app.html#inline-40983d6c | 90.6 % | 0 | - |
| view.js | 100.0 % | 0 | - |
