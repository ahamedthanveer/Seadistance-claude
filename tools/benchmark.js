'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
require(path.join(root, 'app/data/network.js'));
require(path.join(root, 'app/data/landmask.js'));
const { SeaRouter, distanceNm } = require(path.join(root, 'app/router.js'));
const lines = fs.readFileSync(path.join(root, 'data-source/pub151-text.txt'), 'latin1').split(/\r?\n/);

const coord = /^\((\d+)\D+(\d+)\D+(\d+)\D*([NS])\D*?(\d+)\D+(\d+)\D+(\d+)\D*([EW])/;
const norm = (s) => s.toUpperCase().replace(/\s+/g, ' ').replace(/[^A-Z ,()'.-]/g, '').trim();
const places = new Map();
const entries = [];
let current = null;
let buffer = '';
for (let i = 0; i < lines.length; i++) {
  const line = lines[i].trim();
  const m = line.match(coord);
  if (m) {
    let name = lines[i - 1].trim();
    for (let k = i - 2; k >= i - 3 && k >= 0; k--) {
      const up = lines[k].trim();
      if (!/^[A-Z][A-Z ,.'()-]+$/.test(up) || /\d/.test(up)) break;
      name = `${up} ${name}`;
    }
    const dms = (d, mi, s, h) => (Number(d) + mi / 60 + s / 3600) * (h === 'S' || h === 'W' ? -1 : 1);
    current = norm(name);
    places.set(current, [dms(m[5], m[6], m[7], m[8]), dms(m[1], m[2], m[3], m[4])]);
    buffer = '';
    continue;
  }
  if (!current) continue;
  if (/^(Junction Points|Ports)/.test(line)) { buffer = ''; continue; }
  buffer = buffer ? `${buffer} ${line}` : line;
  const e = buffer.match(/^(.*\D),\s*(\d{1,3}(?:,\d{3})*)$/);
  if (e) {
    entries.push([current, norm(e[1]), Number(e[2].replace(/,/g, ''))]);
    buffer = '';
  } else if (buffer.length > 120) buffer = '';
}

const router = new SeaRouter(globalThis.SEA_NETWORK, process.argv.includes('--raw') ? null : globalThis.LAND_MASK);
const avoid = ['northwest', 'don-volga', 'corinth'];
const listed = new Map();
for (const [a, b, nm] of entries) listed.set(`${a}|${b}`, nm);
const rows = [];
const seen = new Set();
const every = Number((process.argv.find((x) => x.startsWith('--every=')) || '--every=1').slice(8));
let count = 0;
for (const [from, to, ref] of entries) {
  if (/\(/.test(to) || !places.has(to) || from === to) continue;
  const key = [from, to].sort().join('|');
  if (seen.has(key)) continue;
  seen.add(key);
  const back = listed.get(`${to}|${from}`);
  if (!back || Math.abs(back - ref) > 0.01 * ref + 1) continue;
  if (count++ % every) continue;
  const a = places.get(from);
  const b = places.get(to);
  if (distanceNm(a, b) > ref * 1.02 + 2) continue;
  const r = router.leg(a, b, avoid);
  if (!r) continue;
  rows.push({ from, to, ref, nm: r.nm, diff: r.nm - ref, pct: (100 * (r.nm - ref)) / ref, via: r.passages.join('+') });
}
const csv = (v) => (/[",]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
fs.writeFileSync(path.join(root, 'validation/pub151_comparison.csv'),
  'from,to,pub151_nm,calculated_nm,difference_nm,difference_pct,passages\n' +
  rows.map((r) => [r.from, r.to, r.ref, r.nm.toFixed(0), r.diff.toFixed(0), r.pct.toFixed(2), r.via].map(csv).join(',')).join('\n') + '\n');

const q = (arr, p) => [...arr].sort((x, y) => x - y)[Math.floor(p * (arr.length - 1))];
for (const [label, lo, hi] of [['all', 0, 1e9], ['<200', 0, 200], ['200-1000', 200, 1000], ['1000-5000', 1000, 5000], ['5000+', 5000, 1e9]]) {
  const s = rows.filter((r) => r.ref >= lo && r.ref < hi);
  const ab = s.map((r) => Math.abs(r.pct));
  const share = (t) => ((100 * ab.filter((x) => x <= t).length) / s.length).toFixed(0);
  console.log(`${label.padEnd(10)} n=${s.length} bias=${q(s.map((r) => r.pct), 0.5).toFixed(2)}% median=${q(ab, 0.5).toFixed(2)}% p90=${q(ab, 0.9).toFixed(2)}% within1%=${share(1)}% within2%=${share(2)}% within5%=${share(5)}%`);
}
if (process.argv.includes('--worst')) {
  rows.filter((r) => r.ref > 1000).sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct)).slice(0, 40)
    .forEach((r) => console.log(`${r.from} > ${r.to} ref ${r.ref} got ${r.nm.toFixed(0)} (${r.pct.toFixed(1)}%) ${r.via}`));
}
