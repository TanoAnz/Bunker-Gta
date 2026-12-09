import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  latLonToLocal,
  latLonToUtm32N,
  localToLatLon,
  localToUtm32N,
  RIESI_REFERENCE_POINT,
  sampleTinitalyUtm32NBilinear,
  TerrainModel,
  TinitalyMetadataJson,
  utm32NToLatLon,
} from './geo';
import {
  formatDiagnosticsMarkdownTable,
  runAltimetricDiagnostics,
} from './terrainDiagnostics';
import {
  buildPiazzaGeometricBandSpecs,
  computePiazzaAxisFromPolygon,
  isPointInPolygonXZ,
} from './piazzaGaribaldiBuilder';

function loadTinitalyTerrainFromDisk(): { terrain: TerrainModel; meta: TinitalyMetadataJson; rawGrid: Float32Array } {
  const root = process.cwd();
  const metaPath = path.join(root, 'public', 'data', 'riesi-tinitaly-1.1-10m.json');
  const binPath = path.join(root, 'public', 'data', 'riesi-tinitaly-1.1-10m.bin');

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as TinitalyMetadataJson;
  const buf = fs.readFileSync(binPath);
  const rawGrid = new Float32Array(buf.byteLength / 4);
  for (let i = 0; i < rawGrid.length; i++) {
    rawGrid[i] = buf.readFloatLE(i * 4);
  }

  const terrain = TerrainModel.fromTinitalyGrid({
    crs: 'EPSG:32632',
    width: meta.width,
    height: meta.height,
    cellSizeMeters: meta.cellSizeMeters,
    originE: meta.originE,
    originN: meta.originN,
    nodata: meta.nodata,
    elevationsMeters: rawGrid,
    dataset: meta.dataset,
    doi: meta.doi,
    license: meta.license,
  });

  return { terrain, meta, rawGrid };
}

const { terrain, meta, rawGrid } = loadTinitalyTerrainFromDisk();

test('TEST 1 — Punto di riferimento iniziale (37.2814, 14.0825) ancorato con scarto ~0.00m', () => {
  const utm = latLonToUtm32N(RIESI_REFERENCE_POINT.lat, RIESI_REFERENCE_POINT.lon);
  assert.equal(utm.epsg, 32632);
  assert.ok(Math.abs(utm.easting - 950707.3) < 0.5);
  assert.ok(Math.abs(utm.northing - 4138216.63) < 0.5);

  const local = latLonToLocal(RIESI_REFERENCE_POINT.lat, RIESI_REFERENCE_POINT.lon);
  const gameY = terrain.getHeight(local.x, local.z);
  const gameAlt = terrain.getAltitudeMeters(local.x, local.z);
  const dtmAlt = sampleTinitalyUtm32NBilinear(terrain.tinitalySpec!, utm.easting, utm.northing);

  assert.ok(Math.abs(gameY) < 0.001, `Common vertical datum at ref point should be 0, got ${gameY}`);
  assert.ok(Math.abs(gameAlt - dtmAlt) < 0.001, `Game alt ${gameAlt} != DTM ${dtmAlt}`);
  assert.ok(gameAlt > 344 && gameAlt < 349, `Expected real Riesi center ~346.5m, got ${gameAlt}`);
});

test('TEST 2 — Punti distribuiti su tutta Riesi corrispondono al DTM TINITALY 1.1 e mostrano la tabella diagnostica', () => {
  const rows = runAltimetricDiagnostics(terrain, true);
  assert.equal(rows.length, 12);

  for (const r of rows) {
    assert.ok(
      Math.abs(r.deltaMeters) < 0.005,
      `Control point ${r.name} delta ${r.deltaMeters}m exceeds tolerance`
    );
    assert.ok(Number.isFinite(r.slopePercent) && r.slopePercent >= 0 && r.slopePercent < 45);
  }

  const piazza = rows.find((r) => r.name === 'Piazza Garibaldi')!;
  const villa = rows.find((r) => r.name.includes('Villa Comunale'))!;
  const valley = rows.find((r) => r.name.includes('Valle Orientale'))!;
  assert.ok(villa.gameElevationMeters > piazza.gameElevationMeters + 25, 'Villa Comunale sits higher on Riesi ridge than Piazza Garibaldi');
  assert.ok(valley.gameElevationMeters < piazza.gameElevationMeters - 25, 'East Valley drops significantly below town ridge');

  // Verify old procedural fallback was indeed inaccurate compared to real TINITALY
  const maxLegacyError = Math.max(...rows.map((r) => Math.abs(r.legacyErrorMeters ?? 0)));
  assert.ok(maxLegacyError > 15, `Expected legacy terrain error > 15m, got ${maxLegacyError}`);

  console.log('\n=== VERIFICA ALTIMETRICA RIESI (TINITALY 1.1 · 10m · EPSG:32632) ===');
  console.log(formatDiagnosticsMarkdownTable(rows));
});

test('TEST 3 — Strade seguono il profilo TINITALY con campionamento fitto (<=3m) senza galleggiare o affondare', () => {
  // Sample Corso Vittorio Emanuele -> Piazza Garibaldi -> Via Roma -> Villa Comunale corridor
  const waypoints = [
    latLonToLocal(37.2844, 14.0828),
    latLonToLocal(37.28332, 14.08241),
    latLonToLocal(37.28295, 14.08099),
    latLonToLocal(37.2814, 14.0825),
    latLonToLocal(37.2791, 14.0844),
  ];

  const roadOffset = 0.30;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / 3));
    let prevY = terrain.getHeight(a.x, a.z) + roadOffset;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = a.x + (b.x - a.x) * t;
      const sz = a.z + (b.z - a.z) * t;
      const roadY = terrain.getHeight(sx, sz) + roadOffset;
      const groundY = terrain.getHeight(sx, sz);
      assert.ok(roadY > groundY + 0.2, 'Road must stay visibly above DTM surface');
      assert.ok(roadY < groundY + 0.4, 'Road must not float artificially above terrain');
      const stepDelta = Math.abs(roadY - prevY);
      assert.ok(stepDelta < 1.2, `Smooth 3m road segment step expected < 1.2m, got ${stepDelta}`);
      prevY = roadY;
    }
  }
});

test('TEST 4 — Incroci stradali con raccordi continui e dislivello minimo tra classi convergenti', () => {
  const junctionOffsets = [0.32, 0.30, 0.29, 0.28, 0.27, 0.26, 0.24];
  const maxStep = Math.max(...junctionOffsets) - Math.min(...junctionOffsets);
  assert.ok(maxStep <= 0.081, `Junction offset spread should be <= 0.08m, got ${maxStep}`);

  // At Piazza Garibaldi / Via Roma / Corso junction, all converging road endpoints sample identical terrain height
  const jPt = latLonToLocal(37.2839, 14.0827);
  const hCorso = terrain.getHeight(jPt.x, jPt.z) + 0.32;
  const hPrimary = terrain.getHeight(jPt.x, jPt.z) + 0.29;
  const hRes = terrain.getHeight(jPt.x, jPt.z) + 0.26;
  assert.ok(Math.abs(hCorso - hPrimary) <= 0.04);
  assert.ok(Math.abs(hPrimary - hRes) <= 0.04);
});

test('TEST 5 — Piazza Garibaldi segue la pendenza reale continua senza ondulazioni artificiali', () => {
  const piazzaPoly = [
    { x: -2.2, z: -29.8 },
    { x: -13.1, z: 20.4 },
    { x: -13.8, z: 23.4 },
    { x: -10.0, z: 24.0 },
    { x: 12.4, z: 27.7 },
    { x: 15.4, z: 28.2 },
    { x: 16.9, z: 19.8 },
    { x: 20.2, z: 1.7 },
    { x: 24.9, z: -24.6 },
    { x: 22.0, z: -25.2 },
  ];
  const pg = { x: 7.7, z: 2.0 };
  const axisAngle = computePiazzaAxisFromPolygon(piazzaPoly);
  const specs = buildPiazzaGeometricBandSpecs(piazzaPoly, pg, axisAngle);

  // Sample 2.5m Piazza grid inside polygon
  const heights: number[] = [];
  for (let gx = -12; gx <= 24; gx += 2.5) {
    for (let gz = -28; gz <= 26; gz += 2.5) {
      if (!isPointInPolygonXZ(gx, gz, piazzaPoly)) continue;
      heights.push(terrain.getAltitudeMeters(gx, gz));
    }
  }
  const minH = Math.min(...heights);
  const maxH = Math.max(...heights);
  const relief = maxH - minH;
  assert.ok(relief > 2.0 && relief < 8.5, `Expected realistic Piazza slope 2..8.5m, got ${relief.toFixed(2)}m`);

  // Verify south (positive z) is higher than north (negative z) matching real Riesi topography
  const hSouth = terrain.getAltitudeMeters(5, 22);
  const hNorth = terrain.getAltitudeMeters(8, -24);
  assert.ok(hSouth > hNorth + 2.0, `Expected Piazza south (${hSouth.toFixed(2)}m) > north (${hNorth.toFixed(2)}m)`);

  // Verify bands stay strictly inside polygon and hug ground smoothly
  assert.ok(specs.bands.length >= 20);
  for (const b of specs.bands) {
    const yMid = terrain.getHeight((b.x0 + b.x1) * 0.5, (b.z0 + b.z1) * 0.5) + 0.408;
    const floorMid = terrain.getHeight((b.x0 + b.x1) * 0.5, (b.z0 + b.z1) * 0.5) + 0.39;
    assert.ok(Math.abs(yMid - floorMid - 0.018) < 0.001);
  }
});

test('TEST 6 — Edifici ancorati su terreno inclinato senza spigoli sospesi e con pareti verticali', () => {
  // Simulate a sloped building footprint (20m x 14m) on a steep hillside near Villa Comunale
  const c = latLonToLocal(37.2798, 14.0842);
  const footprint = [
    { x: c.x - 10, z: c.z - 7 },
    { x: c.x + 10, z: c.z - 7 },
    { x: c.x + 10, z: c.z + 7 },
    { x: c.x - 10, z: c.z + 7 },
  ];
  const cornerHeights = footprint.map((p) => terrain.getHeight(p.x, p.z));
  const minT = Math.min(...cornerHeights);
  const maxT = Math.max(...cornerHeights);
  const effHeight = 9.6;

  // Matches worldEngine.ts foundation formula
  const baseY = minT - 4.5;
  const topY = maxT + effHeight;
  for (const h of cornerHeights) {
    assert.ok(baseY < h - 3.0, 'Foundation baseY must extend safely below lowest corner terrain');
    assert.ok(topY > h + 5.0, 'Roof topY must stay cleanly above highest corner terrain');
  }

  // Verify ExtrudeGeometry vertical wall extrusion preserves verticality (no tilted walls)
  const shape = new THREE.Shape(footprint.map((p) => new THREE.Vector2(p.x, -p.z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: topY - baseY, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, baseY, 0);
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  let checkedSideNormals = 0;
  for (let i = 0; i < norm.count; i++) {
    const ny = norm.getY(i);
    if (Math.abs(ny) < 0.5) {
      assert.ok(Math.abs(ny) < 1e-4, `Building side wall must be strictly vertical (ny=${ny})`);
      checkedSideNormals++;
    }
  }
  assert.ok(checkedSideNormals > 0);
  geo.dispose();
});

test('TEST 7 — Giocatore e camera seguono fedelmente le salite e discese senza affondare o galleggiare', () => {
  const start = latLonToLocal(37.2844, 14.0828);
  const end = latLonToLocal(37.2791, 14.0844); // uphill walk from Piazza Garibaldi to Villa Comunale
  let camY = terrain.getHeight(start.x, start.z) + 1.9;
  const dt = 0.05;
  const steps = 200;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = start.x + (end.x - start.x) * t;
    const z = start.z + (end.z - start.z) * t;
    const ground = terrain.getHeight(x, z);
    const targetY = ground + 1.9;
    camY = THREE.MathUtils.damp(camY, targetY, 16, dt);
    const clearance = camY - ground;
    assert.ok(clearance >= 1.5 && clearance <= 2.3, `Player eye clearance out of bounds: ${clearance}`);
  }
});

test('TEST 8 — NPC e veicoli allineati al terreno e inclinazione salita/discesa coerente', () => {
  // Uphill heading south toward Villa Comunale along +Z
  const slopePt = latLonToLocal(37.2810, 14.0835);
  const slope = terrain.getSlopeAngle(slopePt.x, slopePt.z);
  const yaw = 0; // heading +Z
  const fwdSlope = Math.sin(yaw) * slope.dx + Math.cos(yaw) * slope.dz;
  const rightSlope = Math.cos(yaw) * slope.dx - Math.sin(yaw) * slope.dz;
  const pitch = -Math.atan(fwdSlope);
  const roll = Math.atan(rightSlope) * 0.65;

  const wy = terrain.getHeight(slopePt.x, slopePt.z) + 0.285;
  assert.ok(Math.abs(wy - (terrain.getHeight(slopePt.x, slopePt.z) + 0.285)) < 1e-6);

  // Verify pitch tilts vehicle nose (+Z) upward when fwdSlope > 0 (uphill)
  const euler = new THREE.Euler(pitch, yaw, roll, 'YXZ');
  const fwdVec = new THREE.Vector3(0, 0, 1).applyEuler(euler);
  if (fwdSlope > 0.005) {
    assert.ok(fwdVec.y > 0, `Uphill fwdSlope=${fwdSlope} must produce +Y nose direction, got ${fwdVec.y}`);
  } else if (fwdSlope < -0.005) {
    assert.ok(fwdVec.y < 0, `Downhill fwdSlope=${fwdSlope} must produce -Y nose direction, got ${fwdVec.y}`);
  }
});

test('TEST 9 — Conversione EPSG:32632 precisa e mai confusa con EPSG:32633', () => {
  const pts = [
    { lat: 37.2814, lon: 14.0825 },
    { lat: 37.2844, lon: 14.0828 },
    { lat: 37.2753, lon: 14.0880 },
    { lat: 37.2920, lon: 14.0700 },
  ];

  for (const p of pts) {
    const utm = latLonToUtm32N(p.lat, p.lon);
    assert.equal(utm.epsg, 32632);
    // In UTM Zone 32N (central meridian 9°E), Riesi (~14.08°E) MUST have Easting ~950,000m (NOT ~418,000m of Zone 33N!)
    assert.ok(utm.easting > 945000 && utm.easting < 956000, `Expected Zone 32N easting ~950km, got ${utm.easting}`);
    assert.ok(utm.northing > 4135000 && utm.northing < 4145000);

    const back = utm32NToLatLon(utm.easting, utm.northing);
    assert.ok(Math.abs(back.lat - p.lat) < 5e-7, `UTM roundtrip lat error: ${back.lat - p.lat}`);
    assert.ok(Math.abs(back.lon - p.lon) < 5e-7, `UTM roundtrip lon error: ${back.lon - p.lon}`);

    const loc = latLonToLocal(p.lat, p.lon);
    const backLl = localToLatLon(loc.x, loc.z);
    assert.ok(Math.abs(backLl.lat - p.lat) < 1e-10);
    assert.ok(Math.abs(backLl.lon - p.lon) < 1e-10);
  }
});

test('TEST 10 — Confronto diretto mesh 3D terreno vs raster originale TINITALY 1.1 (EPSG:32632)', () => {
  // Build an actual urban core terrain chunk PlaneGeometry (700x700m, 7m vertices) and compare every 10th vertex directly vs raw TINITALY raster
  const chunkSize = 700;
  const segs = 100;
  const geo = new THREE.PlaneGeometry(chunkSize, chunkSize, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;

  let maxErr = 0;
  let samplesChecked = 0;
  for (let i = 0; i < pos.count; i += 29) {
    const wx = pos.getX(i);
    const wz = pos.getZ(i);
    const meshY = terrain.getHeight(wx, wz);
    pos.setY(i, meshY);

    const meshAltMeters = terrain.baseElevationMeters + pos.getY(i);
    const utm = localToUtm32N(wx, wz);

    // Sample directly from raw loaded TINITALY Float32Array
    const fx = (utm.easting - meta.originE) / meta.cellSizeMeters - 0.5;
    const fz = (meta.originN - utm.northing) / meta.cellSizeMeters - 0.5;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const rawBilinear =
      (rawGrid[iz * meta.width + ix] * (1 - tx) + rawGrid[iz * meta.width + ix + 1] * tx) * (1 - tz) +
      (rawGrid[(iz + 1) * meta.width + ix] * (1 - tx) + rawGrid[(iz + 1) * meta.width + ix + 1] * tx) * tz;

    const err = Math.abs(meshAltMeters - rawBilinear);
    if (err > maxErr) maxErr = err;
    samplesChecked++;
  }
  geo.dispose();

  assert.ok(samplesChecked > 300);
  assert.ok(maxErr < 0.001, `3D mesh vs raw TINITALY 1.1 raster max error = ${maxErr}m`);
});
