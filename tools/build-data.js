'use strict';
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'data-source');
const out = path.join(__dirname, '..', 'app', 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
const write = (f, name, value) =>
  fs.writeFileSync(path.join(out, f), `globalThis.${name}=${JSON.stringify(value)};\n`);
const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const round = (x, d) => Number(x.toFixed(d));

const lanes = read('marnet_searoute.geojson');
const nodes = [];
const index = new Map();
const passages = [];
const edges = [];
const seen = new Set();
const nodeId = ([lon, lat]) => {
  const c = [round(wrap(lon), 4), round(lat, 4)];
  const key = c.join(',');
  if (!index.has(key)) {
    index.set(key, nodes.length);
    nodes.push(c);
  }
  return index.get(key);
};
for (const f of lanes.features) {
  const g = f.geometry;
  const name = f.properties.passage || null;
  let tag = 0;
  if (name) {
    if (!passages.includes(name)) passages.push(name);
    tag = passages.indexOf(name) + 1;
  }
  for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
    for (let i = 1; i < line.length; i++) {
      const a = nodeId(line[i - 1]);
      const b = nodeId(line[i]);
      const key = `${Math.min(a, b)}-${Math.max(a, b)}-${tag}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      edges.push([a, b, tag]);
    }
  }
}
const gates = [[20, -33.5, 'south_africa'], [-68, -51.5, 'chili']];
for (const e of edges) {
  if (e[2]) continue;
  const [a, b] = [nodes[e[0]], nodes[e[1]]];
  for (const [lon, north, name] of gates) {
    const da = wrap(a[0] - lon);
    const db = wrap(b[0] - lon);
    if (Math.abs(da - db) < 180 && (da < 0) !== (db < 0) && (a[1] + b[1]) / 2 < north) {
      e[2] = passages.indexOf(name) + 1;
    }
  }
}
passages.push('corinth');
const isthmus = [[23.0201, 37.909], [22.9472, 37.9605]].map(nodeId);
for (const e of edges) if (isthmus.includes(e[0]) && isthmus.includes(e[1])) e[2] = passages.length;
const SHALLOWS = [
  [[79.25, 9.35], [80.0, 8.95]],
  [[103.15, 0.95], [103.95, 1.02], [104.5, 1.0], [104.6, 0.0], [104.5, -0.4], [104.0, -1.0]],
  [[111.6, 7.4], [112.2, 8.9], [114.3, 11.5], [116.6, 12.0]],
  [[111.2, 15.8], [112.8, 16.9]],
];
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const crosses = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
for (const e of edges) {
  const [a, b] = [nodes[e[0]], nodes[e[1]]];
  if (Math.abs(a[0] - b[0]) < 180 && SHALLOWS.some((l) => l.some((p, i) => i && crosses(a, b, l[i - 1], p)))) e[3] = 1;
}
write('network.js', 'SEA_NETWORK', { nodes, edges, passages });

const title = (s) =>
  s.replace(/_/g, ' ').replace(/\w\S*/g, (w) =>
    ['of', 'and', 'the'].includes(w.toLowerCase()) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1));
const ports = [];
const portKeys = new Set();
for (const f of read('ports.geojson').features) {
  const p = f.properties;
  const [lon, lat] = f.geometry.coordinates;
  const key = `${p.port}|${p.name}`;
  if (portKeys.has(key)) continue;
  portKeys.add(key);
  ports.push([p.port, p.name.trim(), title(p.cty), round(lon, 5), round(lat, 5), p.t ? 1 : 0]);
}
const { SeaRouter, distanceNm } = require('../app/router.js');
const REGION = ['AE', 'SA', 'KW', 'QA', 'BH', 'IQ', 'OM', 'PK', 'IN', 'BD', 'LK'];
const plainName = (x) => x.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
const extra = fs.readFileSync(path.join(src, 'geoassets-ports.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((line) => {
  const c = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
  return { id: c[0], code: c[1], name: c[2], country: c[3], lat: round(Number(c[4]), 5), lon: round(Number(c[5]), 5) };
});
const countryOf = new Map(ports.map((p) => [p[0].slice(0, 2), p[2]]));
const known = ports.slice();
const lanesOnly = new SeaRouter({ nodes, edges, passages });
let moved = 0;
let added = 0;
let skipped = 0;
for (const e of extra) {
  const at = [e.lon, e.lat];
  let same = known.filter((p) => e.code && p[0] === e.code);
  if (!same.length) same = known.filter((p) => plainName(p[1]) === plainName(e.name) && distanceNm([p[3], p[4]], at) < 60);
  if (same.length) {
    if (REGION.includes(same[0][0].slice(0, 2))) {
      for (const p of same) {
        if (distanceNm([p[3], p[4]], at) > 40) continue;
        [p[3], p[4]] = at;
        moved++;
      }
    }
    continue;
  }
  if (lanesOnly.snap(at, new Set()).nm > 100) {
    skipped++;
    continue;
  }
  ports.push([e.code || `P${e.id}`, e.name, countryOf.get(e.code.slice(0, 2)) || e.country, e.lon, e.lat, 0]);
  added++;
}
console.log(`positions updated ${moved}, ports added ${added}, too far from lanes ${skipped}`);
ports.sort((a, b) => a[1].localeCompare(b[1], 'en'));
write('ports.js', 'SEA_PORTS', ports);
write('land.js', 'LAND_TOPOLOGY', read('countries-50m.json'));
console.log(`${nodes.length} nodes, ${edges.length} edges, ${ports.length} ports, passages: ${passages.join(', ')}`);

const topojson = require('../app/vendor/topojson-client.min.js');
const topology = read('countries-50m.json');
const land = topojson.feature(topology, topology.objects.land);
const W = 7200;
const H = 3600;
const STEP = 360 / W;
const mask = new Uint8Array((W * H) / 8);
const mark = (x, y) => {
  if (y < 0 || y >= H) return;
  const i = y * W + (((x % W) + W) % W);
  mask[i >> 3] |= 1 << (i & 7);
};
const { unwrapRing } = require('../app/router.js');
const polygons = land.features.flatMap((f) =>
  f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
  .map((rings) => rings.map(unwrapRing));
for (const rings of polygons) {
  let lo = 90;
  let hi = -90;
  for (const r of rings) for (const c of r) { lo = Math.min(lo, c[1]); hi = Math.max(hi, c[1]); }
  const y0 = Math.max(0, Math.floor((lo + 90) / STEP));
  const y1 = Math.min(H - 1, Math.floor((hi + 90) / STEP));
  for (let y = y0; y <= y1; y++) {
    const lat = -90 + (y + 0.5) * STEP;
    const xs = [];
    for (const r of rings) {
      for (let i = 1; i < r.length; i++) {
        const [ax, ay] = r[i - 1];
        const [bx, by] = r[i];
        if ((ay > lat) !== (by > lat)) xs.push(ax + ((lat - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.ceil((xs[i] + 180) / STEP - 0.5);
      const to = Math.floor((xs[i + 1] + 180) / STEP - 0.5);
      for (let x = from; x <= to; x++) mark(x, y);
    }
  }
  for (const r of rings) {
    for (let i = 1; i < r.length; i++) {
      const [ax, ay] = r[i - 1];
      const [bx, by] = r[i];
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / (STEP / 2)));
      for (let k = 0; k <= n; k++) {
        mark(Math.floor((ax + ((bx - ax) * k) / n + 180) / STEP), Math.floor((ay + ((by - ay) * k) / n + 90) / STEP));
      }
    }
  }
}
for (const line of SHALLOWS) {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (STEP / 2));
    for (let k = 0; k <= n; k++) {
      const x = Math.floor((a[0] + ((b[0] - a[0]) * k) / n + 180) / STEP);
      const y = Math.floor((a[1] + ((b[1] - a[1]) * k) / n + 90) / STEP);
      for (let d = -1; d <= 1; d++) mark(x, y + d);
    }
  }
}
write('landmask.js', 'LAND_MASK', { width: W, height: H, bits: Buffer.from(mask).toString('base64') });
console.log(`land mask ${W}x${H}`);
