'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../app/data/network.js');
require('../app/data/ports.js');
require('../app/data/landmask.js');
const { SeaRouter, distanceNm, voyage, unwrap } = require('../app/router.js');

const router = new SeaRouter(globalThis.SEA_NETWORK, globalThis.LAND_MASK);
const port = (code) => {
  const p = globalThis.SEA_PORTS.find((x) => x[0] === code);
  assert.ok(p, `missing port ${code}`);
  return [p[3], p[4]];
};
const DEFAULT = ['northwest', 'don-volga', 'corinth'];

test('one degree of latitude is about 60 nm', () => {
  assert.ok(Math.abs(distanceNm([0, 0], [0, 1]) - 60.04) < 0.05);
});
test('same port gives zero', () => {
  assert.equal(router.route([port('SGSIN'), port('SGSIN')], DEFAULT).nm, 0);
});
test('reversing a route gives the same distance', () => {
  for (const [a, b] of [['BRSSZ', 'CNTAO'], ['NLRTM', 'SGSIN'], ['USHOU', 'JPTYO']]) {
    const x = router.route([port(a), port(b)], DEFAULT).nm;
    const y = router.route([port(b), port(a)], DEFAULT).nm;
    assert.ok(Math.abs(x - y) < 1e-6);
  }
});
test('closing Suez sends Rotterdam to Singapore round the Cape', () => {
  const open = router.route([port('NLRTM'), port('SGSIN')], DEFAULT);
  const closed = router.route([port('NLRTM'), port('SGSIN')], [...DEFAULT, 'suez']);
  assert.ok(open.passages.includes('suez'));
  assert.ok(!closed.passages.includes('suez') && closed.passages.includes('south_africa'));
  assert.ok(closed.nm > open.nm + 3000);
});
test('route options are distinct and sorted', () => {
  const o = router.options([port('NLRTM'), port('SGSIN')], DEFAULT);
  assert.ok(o.length >= 2);
  for (let i = 1; i < o.length; i++) assert.ok(o[i].nm >= o[i - 1].nm);
});
test('path length equals reported distance', () => {
  const r = router.leg(port('BRSSZ'), port('CNTAO'), DEFAULT);
  let sum = 0;
  for (let i = 1; i < r.path.length; i++) sum += distanceNm(r.path[i - 1], r.path[i]);
  assert.ok(Math.abs(sum - r.nm) < 1e-6);
});
test('Pacific path has no jump at the date line', () => {
  const u = unwrap(router.leg(port('JPTYO'), port('USLAX'), DEFAULT).path);
  for (let i = 1; i < u.length; i++) assert.ok(Math.abs(u[i][0] - u[i - 1][0]) < 180);
});
test('multi-stop distance is the sum of its legs', () => {
  const pts = ['BRSSZ', 'SGSIN', 'CNTAO'].map(port);
  const whole = router.route(pts, DEFAULT).nm;
  const parts = router.leg(pts[0], pts[1], DEFAULT).nm + router.leg(pts[1], pts[2], DEFAULT).nm;
  assert.ok(Math.abs(whole - parts) < 1e-9);
});
test('sea margin and speed', () => {
  const v = voyage(1200, { marginPct: 5, speed: 10.5 });
  assert.equal(v.nm, 1260);
  assert.equal(v.days, 5);
});
test('Mumbai to Chennai goes south of Sri Lanka', () => {
  const r = router.leg(port('INBOM'), port('INMAA'), DEFAULT);
  assert.ok(Math.min(...r.path.map((c) => c[1])) < 6.1);
  assert.ok(r.nm > 1400 && r.nm < 1560);
});
test('Cape route is labelled and can be closed', () => {
  const o = router.options([port('NLRTM'), port('SGSIN')], DEFAULT);
  assert.equal(o.filter((r) => r.passages.includes('south_africa')).length, 1);
  const r = router.route([port('BRSSZ'), port('CNTAO')], DEFAULT);
  assert.ok(r.passages.includes('south_africa'));
  const closed = router.route([port('BRSSZ'), port('CNTAO')], [...DEFAULT, 'south_africa']);
  assert.ok(!closed.passages.includes('south_africa') && closed.nm > r.nm);
});
