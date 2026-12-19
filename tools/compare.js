'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
for (const f of ['network', 'ports', 'landmask']) require(path.join(root, `app/data/${f}.js`));
const { SeaRouter } = require(path.join(root, 'app/router.js'));
const router = new SeaRouter(globalThis.SEA_NETWORK, globalThis.LAND_MASK);
const file = path.join(root, 'validation/readings.csv');
const [, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
const out = ['from,to,closed,reading_nm,calculated_nm,difference_nm,difference_pct,set'];
const gaps = { tune: [], check: [] };
for (const line of lines) {
  const [from, to, closed, reading, set] = line.split(',').map((x) => x.trim());
  const at = (code) => {
    const p = globalThis.SEA_PORTS.find((x) => x[0] === code.toUpperCase());
    if (!p) throw new Error(`Unknown port code ${code}`);
    return [p[3], p[4]];
  };
  const avoid = ['northwest', 'don-volga', 'corinth', ...closed.split('+').filter(Boolean)];
  const r = router.route([at(from), at(to)], avoid);
  const ref = Number(reading);
  const nm = r ? r.nm : NaN;
  const pct = ref ? (100 * (nm - ref)) / ref : null;
  if (pct !== null) (gaps[set] ||= []).push([Math.abs(pct), Math.abs(nm - ref)]);
  out.push([from, to, closed, reading, nm.toFixed(0), ref ? (nm - ref).toFixed(0) : '', pct === null ? '' : pct.toFixed(2), set].join(','));
}
fs.writeFileSync(path.join(root, 'validation/readings_report.csv'), `${out.join('\n')}\n`);
console.log(out.join('\n'));
for (const [set, g] of Object.entries(gaps)) {
  if (!g.length) continue;
  const mean = (k) => g.reduce((sum, x) => sum + x[k], 0) / g.length;
  const within = (nm) => g.filter((x) => Math.round(x[1]) <= nm).length;
  console.log(`${set}: ${g.length} lanes, average gap ${mean(1).toFixed(0)} nm (${mean(0).toFixed(2)}%), largest ${Math.max(...g.map((x) => x[1])).toFixed(0)} nm, within 5 nm: ${within(5)}, within 10 nm: ${within(10)}`);
}
