// Pull the workout the phone kept in its own storage (the one the server
// refused) out of CapacitorStorage.xml, so it can be replayed.
'use strict';
const fs = require('node:fs');
const x = fs.readFileSync('captures/phone_prefs.xml', 'utf8');
const re = new RegExp('<string name="(workout_[^"]+)">([\\s\\S]*?)</string>', 'g');
let m;
const found = [];
while ((m = re.exec(x)) !== null) {
  const raw = m[2]
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  let p;
  try { p = JSON.parse(raw); } catch (e) { console.log('unparsed', m[1], e.message); continue; }
  found.push({ tag: m[1], payload: p });
  console.log('tag', m[1]);
  console.log('summary', JSON.stringify(p.summary));
  console.log('samples', p.samples.length, 'first', JSON.stringify(p.samples.slice(0, 2)));
  console.log('last', JSON.stringify(p.samples.slice(-2)));
}
if (found.length) {
  fs.writeFileSync('captures/today_payload.json', JSON.stringify(found[found.length - 1]));
  console.log('written captures/today_payload.json');
}
