'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
require(path.join(root, 'app/data/ports.js'));
const { distanceNm } = require(path.join(root, 'app/router.js'));
const SOURCE = 'Signal Ocean, 19 Dec 2026';
const [, ...lines] = fs.readFileSync(path.join(root, 'validation/readings.csv'), 'utf8').trim().split(/\r?\n/);
const names = (code) => {
  const all = globalThis.SEA_PORTS.filter((p) => p[0] === code);
  return all.filter((p) => distanceNm([p[3], p[4]], [all[0][3], all[0][4]]) < 15);
};
const out = [];
let lanes = 0;
for (const line of lines) {
  const [from, to, closed, reading, , save] = line.split(',');
  if (save !== 'yes') continue;
  lanes++;
  for (const a of names(from)) {
    for (const b of names(to)) {
      out.push({ from: [a[0], a[1]], to: [b[0], b[1]], closed: closed.split('+').filter(Boolean), nm: Number(reading), source: SOURCE });
    }
  }
}
fs.writeFileSync(path.join(root, 'app/data/agreed.js'), `globalThis.SEA_AGREED=${JSON.stringify(out)};\n`);
console.log(`${lanes} lanes, ${out.length} entries`);
