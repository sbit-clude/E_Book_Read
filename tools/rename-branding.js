'use strict';
const fs = require('node:fs');
const path = require('node:path');

function rep(file, pairs) {
  const full = path.join(__dirname, '..', file);
  let s = fs.readFileSync(full, 'utf8');
  for (const [a, b] of pairs) s = s.split(a).join(b);
  fs.writeFileSync(full, s, 'utf8');
  console.log('updated', file);
}

rep('src/renderer/panel.js', [
  ["|| 'CheatReader';", "|| 'E-Book-Read';"],
]);
rep('src/renderer/i18n.js', [
  ["'appDisguisePresetCheatReader': 'CheatReader'", "'appDisguisePresetCheatReader': 'E-Book-Read'"],
  ['"appDisguisePresetCheatReader": "CheatReader"', '"appDisguisePresetCheatReader": "E-Book-Read"'],
  ['"appTitle": "CheatReader"', '"appTitle": "E-Book-Read"'],
]);
rep('src/renderer/styles.css', [
  ['CheatReader — reading surface', 'E-Book-Read — reading surface'],
]);
