(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SeaRouter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EARTH_RADIUS_NM = 6371.0088 / 1.852;
  const KM_PER_NM = 1.852;
  const RAD = Math.PI / 180;
  const ALWAYS_OFFERED = ['suez', 'panama', 'south_africa'];

  const wrapLon = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

  function distanceNm(a, b) {
    const dLat = (b[1] - a[1]) * RAD;
    const dLon = (b[0] - a[0]) * RAD;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function projectOnSegment(p, a, b) {
    const k = Math.cos(p[1] * RAD);
    const ax = wrapLon(a[0] - p[0]) * k;
    const ay = a[1] - p[1];
    const dx = wrapLon(b[0] - a[0]) * k;
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    return [wrapLon(a[0] + wrapLon(b[0] - a[0]) * t), a[1] + dy * t];
  }

  class Heap {
    constructor() { this.items = []; }
    push(cost, id) {
      const h = this.items;
      let i = h.push([cost, id]) - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (h[parent][0] <= h[i][0]) break;
        [h[parent], h[i]] = [h[i], h[parent]];
        i = parent;
      }
    }
    pop() {
      const h = this.items;
      const top = h[0];
      const last = h.pop();
      if (h.length) {
        h[0] = last;
        let i = 0;
        for (;;) {
          let m = i;
          const l = 2 * i + 1;
          if (l < h.length && h[l][0] < h[m][0]) m = l;
          if (l + 1 < h.length && h[l + 1][0] < h[m][0]) m = l + 1;
          if (m === i) break;
          [h[m], h[i]] = [h[i], h[m]];
          i = m;
        }
      }
      return top;
    }
    get size() { return this.items.length; }
  }

  class LandMask {
    constructor(data, southLimit, offing, penalty) {
      this.offing = offing;
      this.penalty = penalty;
      this.shore = new Uint8Array(data.width * data.height);
      this.width = data.width;
      this.height = data.height;
      this.southLimit = southLimit;
      if (typeof Buffer !== 'undefined') this.bits = new Uint8Array(Buffer.from(data.bits, 'base64'));
      else {
        const raw = atob(data.bits);
        this.bits = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) this.bits[i] = raw.charCodeAt(i);
      }
      this.coast = this.findCoast();
    }
    blocked(lon, lat) {
      if (lat < this.southLimit) return true;
      const x = Math.min(this.width - 1, Math.floor(((wrapLon(lon) + 180) * this.width) / 360));
      const y = Math.min(this.height - 1, Math.max(0, Math.floor(((lat + 90) * this.height) / 180)));
      const i = y * this.width + x;
      return (this.bits[i >> 3] & (1 << (i & 7))) !== 0;
    }
    nearShore(lon, lat) {
      const x = Math.min(this.width - 1, Math.floor(((wrapLon(lon) + 180) * this.width) / 360));
      const y = Math.min(this.height - 1, Math.max(0, Math.floor(((lat + 90) * this.height) / 180)));
      const i = y * this.width + x;
      if (!this.shore[i]) {
        let near = this.blocked(lon, lat);
        const cLat = ((y + 0.5) * 180) / this.height - 90;
        const cLon = ((x + 0.5) * 360) / this.width - 180;
        const k = Math.max(0.1, Math.cos(cLat * RAD));
        for (let ring = 1; ring <= 3 && !near; ring++) {
          const r = (this.offing * ring) / 180;
          for (let d = 0; d < 12 && !near; d++) {
            near = this.blocked(cLon + (r * Math.cos((d * Math.PI) / 6)) / k, cLat + r * Math.sin((d * Math.PI) / 6));
          }
        }
        this.shore[i] = near ? 2 : 1;
      }
      return this.shore[i] === 2;
    }
    cost(a, b, nm, limit) {
      const steps = Math.max(1, Math.ceil(nm / 2));
      const va = toVector(a);
      const vb = toVector(b);
      const at = (t) => slerp(va, vb, nm / EARTH_RADIUS_NM, t);
      for (let stride = 64; stride >= 1; stride /= 2) {
        for (let k = stride; k < steps; k += stride * (stride === 64 ? 1 : 2)) {
          const p = at(k / steps);
          if (this.blocked(p[0], p[1])) return Infinity;
        }
      }
      const parts = Math.max(1, Math.ceil(nm / 4));
      let near = 0;
      for (let k = 0; k < parts; k++) {
        const p = at((k + 0.5) / parts);
        if (this.nearShore(p[0], p[1])) near++;
        if (nm * (1 + (this.penalty * near) / parts) >= limit) return Infinity;
      }
      return nm * (1 + (this.penalty * near) / parts);
    }
    laneCost(a, b, nm) {
      const p = slerp(toVector(a), toVector(b), nm / EARTH_RADIUS_NM, 0.5);
      return nm * (this.nearShore(p[0], p[1]) ? 1 + this.penalty : 1);
    }
    coastal(lon, lat) {
      const x = Math.floor(wrapLon(lon) + 180);
      const y = Math.floor(lat + 90);
      return this.coast[Math.min(179, Math.max(0, y)) * 360 + (x % 360)] === 1;
    }
    findCoast() {
      const land = new Uint8Array(360 * 180);
      const sx = this.width / 360;
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          const i = y * this.width + x;
          if (this.bits[i >> 3] & (1 << (i & 7))) land[Math.floor(y / sx) * 360 + Math.floor(x / sx)] = 1;
        }
      }
      const out = new Uint8Array(360 * 180);
      for (let y = 0; y < 180; y++) {
        for (let x = 0; x < 360; x++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const yy = y + dy;
              if (yy >= 0 && yy < 180 && land[yy * 360 + ((x + dx + 360) % 360)]) out[y * 360 + x] = 1;
            }
          }
        }
      }
      return out;
    }
  }

  function toVector(p) {
    const c = Math.cos(p[1] * RAD);
    return [c * Math.cos(p[0] * RAD), c * Math.sin(p[0] * RAD), Math.sin(p[1] * RAD)];
  }

  function slerp(a, b, angle, t) {
    const s = Math.sin(angle);
    const f = s ? Math.sin((1 - t) * angle) / s : 1 - t;
    const g = s ? Math.sin(t * angle) / s : t;
    const z = a[2] * f + b[2] * g;
    return [Math.atan2(a[1] * f + b[1] * g, a[0] * f + b[0] * g) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
  }

  function interpolate(a, b, maxNm) {
    const nm = distanceNm(a, b);
    const n = Math.max(1, Math.ceil(nm / maxNm));
    const out = [];
    const va = toVector(a);
    const vb = toVector(b);
    for (let k = 0; k < n; k++) out.push(k ? slerp(va, vb, nm / EARTH_RADIUS_NM, k / n) : a);
    return out;
  }

  function straighten(pts, mask, reach) {
    const n = pts.length;
    const cost = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    cost[0] = 0;
    for (let j = 1; j < n; j++) {
      cost[j] = cost[j - 1] + mask.laneCost(pts[j - 1], pts[j], distanceNm(pts[j - 1], pts[j]));
      prev[j] = j - 1;
      for (let i = Math.max(0, j - reach); i < j - 1; i++) {
        const nm = distanceNm(pts[i], pts[j]);
        const room = cost[j] - 0.01 - cost[i];
        if (nm >= room) continue;
        const c = mask.cost(pts[i], pts[j], nm, room);
        if (c < room) {
          cost[j] = cost[i] + c;
          prev[j] = i;
        }
      }
    }
    const out = [];
    for (let i = n - 1; i !== -1; i = prev[i]) out.push(pts[i]);
    return out.reverse();
  }

  const GRID = 10;
  const GRID_W = 360 * GRID;
  const gridPoint = (id) => [((id % GRID_W) + 0.5) / GRID - 180, (Math.floor(id / GRID_W) + 0.5) / GRID - 90];

  function coastalPath(path, mask, width) {
    const lane = resample(path, 8);
    const nodes = lane.slice();
    const local = new Map();
    let since = Infinity;
    for (let i = 0; i < lane.length; i++) {
      since += i ? distanceNm(lane[i - 1], lane[i]) : 0;
      if (since < 25) continue;
      since = 0;
      const [lon, lat] = lane[i];
      if (!mask.coastal(lon, lat) && !mask.coastal(lon + width, lat) && !mask.coastal(lon - width, lat)) continue;
      const wide = width / Math.max(0.2, Math.cos(lat * RAD));
      for (let y = Math.floor((lat - width + 90) * GRID); y <= (lat + width + 90) * GRID; y++) {
        if (y < 0 || y >= 180 * GRID) continue;
        for (let x = Math.floor((lon - wide + 180) * GRID); x <= (lon + wide + 180) * GRID; x++) {
          const id = y * GRID_W + (((x % GRID_W) + GRID_W) % GRID_W);
          if (local.has(id)) continue;
          const p = gridPoint(id);
          const open = mask.coastal(p[0], p[1]) && !mask.blocked(p[0], p[1]);
          local.set(id, open ? nodes.length : -1);
          if (open) nodes.push(p);
        }
      }
    }
    const beside = new Map();
    lane.forEach((p, i) => {
      const x = Math.floor((wrapLon(p[0]) + 180) * GRID);
      const y = Math.floor((p[1] + 90) * GRID);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const k = local.get((y + dy) * GRID_W + ((x + dx + GRID_W) % GRID_W));
          if (k === undefined || k < 0) continue;
          if (!beside.has(k)) beside.set(k, []);
          if (!beside.has(i)) beside.set(i, []);
          beside.get(k).push(i);
          beside.get(i).push(k);
        }
      }
    });
    const goal = lane.length - 1;
    const cost = new Float64Array(nodes.length).fill(Infinity);
    const prev = new Int32Array(nodes.length).fill(-1);
    const done = new Uint8Array(nodes.length);
    const heap = new Heap();
    cost[0] = 0;
    heap.push(distanceNm(nodes[0], nodes[goal]), 0);
    const visit = (from, to, isLane) => {
      if (done[to]) return;
      const nm = distanceNm(nodes[from], nodes[to]);
      const room = cost[to] - cost[from];
      if (nm >= room) return;
      const c = isLane ? mask.laneCost(nodes[from], nodes[to], nm) : mask.cost(nodes[from], nodes[to], nm, room);
      if (c < room) {
        cost[to] = cost[from] + c;
        prev[to] = from;
        heap.push(cost[to] + distanceNm(nodes[to], nodes[goal]), to);
      }
    };
    while (heap.size) {
      const n = heap.pop()[1];
      if (n === goal) break;
      if (done[n]) continue;
      done[n] = 1;
      if (n < lane.length) {
        if (n > 0) visit(n, n - 1, true);
        visit(n, n + 1, true);
      } else {
        const p = nodes[n];
        const x = Math.floor((p[0] + 180) * GRID);
        const y = Math.floor((p[1] + 90) * GRID);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const k = local.get((y + dy) * GRID_W + ((x + dx + GRID_W) % GRID_W));
            if (k !== undefined && k >= 0) visit(n, k, false);
          }
        }
      }
      for (const k of beside.get(n) || []) visit(n, k, false);
    }
    const out = [];
    for (let n = goal; n !== -1; n = prev[n]) out.push(nodes[n]);
    return out.reverse();
  }

  function resample(path, spacing) {
    const out = [];
    for (let i = 1; i < path.length; i++) {
      if (distanceNm(path[i - 1], path[i]) > 1e-6) out.push(...interpolate(path[i - 1], path[i], spacing));
    }
    out.push(path[path.length - 1]);
    return out;
  }

  function refine(path, mask) {
    const local = straighten(coastalPath(path, mask, 1.5), mask, 40);
    let best = local;
    for (let pass = 0; pass < 2; pass++) {
      const length = pathLength(best);
      best = straighten(resample(best, Math.max(15, length / 220)), mask, Infinity);
    }
    return best;
  }

  function pathLength(path) {
    let nm = 0;
    for (let i = 1; i < path.length; i++) nm += distanceNm(path[i - 1], path[i]);
    return nm;
  }

  class SeaRouter {
    constructor(network, landMask, tuning) {
      const { offing, penalty } = { offing: 10, penalty: 0.3, ...tuning };
      this.mask = landMask ? new LandMask(landMask, -56.5, offing, penalty) : null;
      this.cache = new Map();
      this.nodes = network.nodes;
      this.passages = network.passages;
      this.edges = network.edges.map(([a, b, tag, shoal]) => ({
        a, b, tag, extra: shoal ? 400 : 0, nm: distanceNm(network.nodes[a], network.nodes[b]),
      }));
      this.adjacent = this.nodes.map(() => []);
      this.edges.forEach((e) => {
        this.adjacent[e.a].push([e.b, e]);
        this.adjacent[e.b].push([e.a, e]);
      });
    }

    blockedTags(avoid) {
      return new Set((avoid || []).map((n) => this.passages.indexOf(n) + 1).filter((t) => t > 0));
    }

    snap(point, blocked) {
      let best = null;
      for (const e of this.edges) {
        if (blocked.has(e.tag)) continue;
        const a = this.nodes[e.a];
        const b = this.nodes[e.b];
        const at = projectOnSegment(point, a, b);
        const nm = distanceNm(point, at);
        if (!best || nm < best.nm) best = { edge: e, at, nm };
      }
      return best;
    }

    leg(from, to, avoid) {
      const key = JSON.stringify([from, to, [...(avoid || [])].sort()]);
      if (!this.cache.has(key)) {
        if (this.cache.size > 500) this.cache.clear();
        const swap = from[0] > to[0] || (from[0] === to[0] && from[1] > to[1]);
        let leg = swap ? this.computeLeg(to, from, avoid) : this.computeLeg(from, to, avoid);
        if (leg && swap) {
          leg = {
            ...leg,
            path: [...leg.path].reverse(),
            passages: [...leg.passages].reverse(),
            accessNm: [...leg.accessNm].reverse(),
          };
        }
        this.cache.set(key, leg);
      }
      return this.cache.get(key);
    }

    computeLeg(from, to, avoid, quick) {
      if (distanceNm(from, to) < 0.05) {
        return { nm: 0, path: [from], passages: [], accessNm: [0, 0] };
      }
      const blocked = this.blockedTags(avoid);
      const s = this.snap(from, blocked);
      const t = this.snap(to, blocked);
      if (!s || !t) return null;

      const cost = new Float64Array(this.nodes.length).fill(Infinity);
      const prev = new Int32Array(this.nodes.length).fill(-1);
      const via = new Array(this.nodes.length);
      const heap = new Heap();
      for (const n of [s.edge.a, s.edge.b]) {
        const c = s.nm + distanceNm(s.at, this.nodes[n]);
        if (c < cost[n]) {
          cost[n] = c;
          via[n] = s.edge;
          heap.push(c, n);
        }
      }
      let total = Infinity;
      let last = -1;
      if (s.edge === t.edge) total = s.nm + distanceNm(s.at, t.at) + t.nm;
      while (heap.size) {
        const [c, n] = heap.pop();
        if (c > cost[n]) continue;
        if (c >= total) break;
        if (n === t.edge.a || n === t.edge.b) {
          const end = c + distanceNm(this.nodes[n], t.at) + t.nm;
          if (end < total) {
            total = end;
            last = n;
          }
        }
        for (const [m, e] of this.adjacent[n]) {
          if (blocked.has(e.tag)) continue;
          const next = c + e.nm + e.extra;
          if (next < cost[m]) {
            cost[m] = next;
            prev[m] = n;
            via[m] = e;
            heap.push(next, m);
          }
        }
      }
      if (!Number.isFinite(total)) return null;

      const middle = [];
      const used = [t.edge.tag];
      for (let n = last; n !== -1; n = prev[n]) {
        middle.push(this.nodes[n]);
        used.push(via[n].tag);
      }
      used.reverse();
      const path = [from, s.at, ...middle.reverse(), t.at, to];
      const passages = [];
      for (const tag of used) {
        const name = tag ? this.passages[tag - 1] : null;
        if (name && !passages.includes(name)) passages.push(name);
      }
      const accessNm = [s.nm, t.nm];
      if (!this.mask || quick) return { nm: total, path, passages, accessNm };
      const refined = refine(path, this.mask);
      return { nm: pathLength(refined), path: refined, passages, accessNm, laneNm: total };
    }

    route(points, avoid) {
      const legs = [];
      for (let i = 1; i < points.length; i++) {
        const leg = this.leg(points[i - 1], points[i], avoid);
        if (!leg) return null;
        legs.push(leg);
      }
      const passages = [];
      legs.forEach((l) => l.passages.forEach((p) => passages.includes(p) || passages.push(p)));
      return { nm: legs.reduce((sum, l) => sum + l.nm, 0), legs, passages, avoid: [...(avoid || [])] };
    }

    lanes(points, avoid) {
      let nm = 0;
      const passages = new Set();
      for (let i = 1; i < points.length; i++) {
        const leg = this.computeLeg(points[i - 1], points[i], avoid, true);
        if (!leg) return null;
        nm += leg.nm;
        leg.passages.forEach((p) => passages.add(p));
      }
      return { nm, passages: [...passages] };
    }

    options(points, avoid, limit) {
      const found = [];
      const tried = new Set();
      const queue = [[...(avoid || [])]];
      let cap = Infinity;
      while (queue.length) {
        const closed = queue.shift();
        const key = [...closed].sort().join('|');
        if (tried.has(key)) continue;
        tried.add(key);
        const r = this.lanes(points, closed);
        if (!r) continue;
        if (cap === Infinity) cap = r.nm * 1.7 + 500;
        if (r.nm > cap) continue;
        const name = [...r.passages].sort().join();
        if (!found.some((f) => f.name === name)) found.push({ nm: r.nm, name, closed });
        for (const p of ALWAYS_OFFERED) {
          if (r.passages.includes(p) && !closed.includes(p)) queue.push([...closed, p]);
        }
      }
      return found.sort((x, y) => x.nm - y.nm).slice(0, limit || 4)
        .map((f) => this.route(points, f.closed)).sort((x, y) => x.nm - y.nm);
    }
  }

  function voyage(nm, opts) {
    const distance = nm * (1 + (opts.marginPct || 0) / 100);
    const hours = opts.speed > 0 ? distance / opts.speed : null;
    return { nm: distance, km: distance * KM_PER_NM, hours, days: hours === null ? null : hours / 24 };
  }

  function unwrap(path) {
    const out = [];
    for (const [lon, lat] of path) {
      const ref = out.length ? out[out.length - 1][0] : lon;
      out.push([ref + wrapLon(lon - ref), lat]);
    }
    return out;
  }

  function densify(path, maxNm) {
    const out = [];
    for (let i = 1; i < path.length; i++) out.push(...interpolate(path[i - 1], path[i], maxNm));
    out.push(path[path.length - 1]);
    return out;
  }

  function unwrapRing(ring) {
    const out = unwrap(ring);
    const turn = out[out.length - 1][0] - out[0][0];
    if (Math.abs(turn) > 180) {
      const pole = out[0][1] < 0 ? -90 : 90;
      out.push([out[out.length - 1][0], pole], [out[0][0], pole], out[0]);
    }
    return out;
  }

  return { unwrapRing, densify, SeaRouter, distanceNm, voyage, unwrap, wrapLon, KM_PER_NM };
});
