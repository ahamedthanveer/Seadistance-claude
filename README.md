# Sea Distance Calculator

Port-to-port sea distances with canal options, sailing time, multi-stop voyages, a route map and CSV download. Runs in a browser with no internet connection.

## Run

Open `app/index.html`.

## Agreed distances

Press "Set agreed" beside a leg to use your own figure for that lane. It applies in both directions and only to the route shown, so a Suez figure is not used for a Cape voyage. The leg is marked "Agreed" with the calculated figure beside it, and sea margin is added on top. Figures are kept in the browser on this computer; use "Save to file" for a backup or to move them to another computer.

The calculator comes with agreed figures for the 21 checked lanes that were more than 10 nm out, each labelled with its source and date. Removing or changing one is remembered. `tools/build-agreed.js` rebuilds them from the lanes marked `yes` in `validation/readings.csv`.

## Layout

- `app/` the calculator. `router.js` is the routing engine, `app.js` the screen.
- `tools/build-data.js` rebuilds `app/data/` from `data-source/`.
- `tests/router.test.js` engine tests: `node --test tests/router.test.js`
- `tools/benchmark.js` scores the engine against NGA Pub. 151 and writes `validation/pub151_comparison.csv`. Add `--every=8` for a one-in-eight sample.
- `tools/compare.js` scores it against figures entered in `validation/readings.csv` and writes `validation/readings_report.csv`.

## Method

1. Each port joins the nearest open sea lane.
2. The shortest lane path is found, leaving out closed passages.
3. Near the coast, a 0.1 degree grid finds a direct path that prefers to stay 10 nm offshore. Shoal areas (Palk Strait, Riau islands, Spratly and Paracel reefs) are closed to shortcuts.
4. The path is straightened along great circles wherever the line stays over water, north of 56.5 S.

## Accuracy

Against 60 distances read from another distance tool. Each lane is in `validation/readings_report.csv`, which `tools/compare.js` rewrites:

| Lanes | Count | Within 10 nm | Average gap | Largest gap |
|---|---|---|---|---|
| Gulf, Oman, India, Pakistan, Bangladesh and Sri Lanka | 40 | 36 | 6 nm | 22 nm |
| All other lanes | 20 | 6 | 33 nm | 186 nm |

Twenty-one of the regional lanes were read after the last change to the engine and port positions, and 19 of those are within 10 nm. These are calculated distances, before agreed figures.

Published sources differ from each other by similar amounts. Chennai to Singapore is 1,583 nm in Pub. 151, 1,595 nm in the other tool and 1,582 nm here. Where a contract needs a fixed figure, use an agreed distance.

Against NGA Pub. 151 (2001), a one-in-eight sample of 790 port pairs:

| Distance | Pairs | Median difference | Within 2% |
|---|---|---|---|
| Under 200 nm | 61 | 3.90% | 41% |
| 200 to 1,000 nm | 364 | 1.29% | 59% |
| 1,000 to 5,000 nm | 316 | 0.49% | 88% |
| Over 5,000 nm | 49 | 0.18% | 96% |

## Known gaps

- Short coastal trips are the least accurate. River and port approaches are simplified.
- Twelve river ports more than 100 nm from a mapped lane are left out.
- The Kiel Canal is not in the lane data, so North Sea to Baltic routes go round Denmark.
- Draught limits, traffic separation schemes, emission control areas, ice, weather and war-risk areas are not considered.
- The Corinth Canal, Volga-Don Canal and Northwest Passage are closed unless switched on.
- Not for navigation.

## Sources

- Port positions for the Gulf and South Asia, and 1,073 added ports: GeoAssets workbook supplied by the firm, 19 Dec 2026 (`data-source/geoassets-ports.csv`). Check the data terms before sharing the calculator outside the firm.
- Sea lanes and ports: searoute 1.6.2, Apache 2.0, based on Eurostat SeaRoute and the ORNL Global Shipping Lane Network. Modified here: duplicate records removed, passage labels extended, Corinth Canal labelled.
- Land: Natural Earth through world-atlas 2.0.2, ISC.
- Leaflet 1.9.4, BSD 2-Clause. topojson-client 3.1.0, ISC.
- Benchmark: NGA Pub. 151, Distances Between Ports, eleventh edition, no copyright claimed under Title 17 U.S.C.
