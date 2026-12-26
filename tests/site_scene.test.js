'use strict';
// The site draws the app's own scene from files written by
// decors/outils/vers-site.js. When the shader or a scenery changes, they
// have to be written again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generer, SORTIE } = require('../decors/outils/vers-site');
const Decors = require('../app/decors.js');

const site = path.join(__dirname, '..', 'site');
const read = (f) => fs.readFileSync(path.join(site, f), 'utf8').replace(/\r\n/g, '\n');

test('site/scene is up to date (node decors/outils/vers-site.js)', () => {
  const files = generer();
  for (const name of Object.keys(files)) {
    assert.ok(fs.readFileSync(path.join(SORTIE, name), 'utf8').replace(/\r\n/g, '\n') === files[name],
              name + ' is out of date');
  }
});

test('the home page offers every scenery of the app, in the same order', () => {
  const block = read('landing.js').match(/var WATERS = \[([\s\S]*?)\n {2}\];/)[1];
  assert.deepEqual([...block.matchAll(/\['(\w+)', '([^']+)'\]/g)].map((m) => [m[1], m[2].toUpperCase()]),
                   Decors.LIST.map((d) => [d.key, d.label]));
});

test('every picture of the home page is there', () => {
  const wanted = new Set([...(read('index.html') + read('landing.css')).matchAll(/scene\/[\w-]+\.webp/g)].map((m) => m[0]));
  for (const d of Decors.LIST) {
    for (const s of d.seasons ? ['-spring', '-summer', '-autumn', '-winter'] : ['']) {
      wanted.add('scene/' + d.key + s + '.webp');
      wanted.add('scene/' + d.key + s + '-small.webp');
      wanted.add('scene/' + d.key + s + '.mp4');
    }
  }
  for (const f of wanted) assert.ok(fs.existsSync(path.join(site, f)), f);
});
