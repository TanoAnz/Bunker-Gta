import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPiazzaGeometricBandSpecs,
  CircleCollider2D,
  classifyPiazzaPalazzoSlot,
  computePiazzaAxisFromPolygon,
  isPointInPolygonXZ,
  makePolygonCollider,
  piazzaLocalToWorld,
  resolveCircleVsPolygon,
  resolvePlayerCollision,
  worldToPiazzaLocal,
} from './piazzaGaribaldiBuilder';
import { BuildingFootprint } from './osm';

const SAMPLE_PIAZZA_POLY = [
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

const PIAZZA_CENTER = { x: 7.7, z: 2.0 };
const CHIESA_CENTER = { x: -41.3, z: 0.8 };

test('isPointInPolygonXZ detects points inside and outside a polygon', () => {
  assert.equal(isPointInPolygonXZ(7.7, 2.0, SAMPLE_PIAZZA_POLY), true);
  assert.equal(isPointInPolygonXZ(-40, 0, SAMPLE_PIAZZA_POLY), false);
  assert.equal(isPointInPolygonXZ(35, -10, SAMPLE_PIAZZA_POLY), false);
});

test('resolveCircleVsPolygon pushes player cleanly outside building footprint and supports diagonal wall slide', () => {
  const wallBox = makePolygonCollider('chiesa-wall', [
    { x: -48, z: -10 },
    { x: -34, z: -10 },
    { x: -34, z: 10 },
    { x: -48, z: 10 },
  ]);

  // Direct penetration against east facade (x = -34)
  const hit = resolveCircleVsPolygon(-33.7, 2.5, 0.55, wallBox);
  assert.equal(hit.hit, true);
  assert.ok(hit.x >= -33.46, `Expected x pushed outside >= -33.45, got ${hit.x}`);
  assert.ok(Math.abs(hit.z - 2.5) < 0.01, 'Wall push along east facade should preserve z slide');

  // Outside clearance should not alter position
  const miss = resolveCircleVsPolygon(-32.0, 2.5, 0.55, wallBox);
  assert.equal(miss.hit, false);
  assert.equal(miss.x, -32.0);
  assert.equal(miss.z, 2.5);
});

test('resolvePlayerCollision resolves polygons, furniture circles, and simultaneous corner contacts', () => {
  const palazzi = [
    makePolygonCollider('palazzo-east', [
      { x: 24, z: -12 },
      { x: 34, z: -12 },
      { x: 34, z: 12 },
      { x: 24, z: 12 },
    ]),
    makePolygonCollider('palazzo-north', [
      { x: 0, z: -22 },
      { x: 34, z: -22 },
      { x: 34, z: -12 },
      { x: 0, z: -12 },
    ]),
  ];

  const furniture: CircleCollider2D[] = [
    { x: 10, z: 0, r: 0.42, kind: 'lamp' },
    { x: 14, z: 3, r: 0.65, kind: 'parasol' },
  ];

  // Push out of streetlamp circle
  const lampPush = resolvePlayerCollision(10.3, 0.1, 0.55, palazzi, furniture);
  assert.equal(lampPush.collided, true);
  const lampDist = Math.hypot(lampPush.x - 10, lampPush.z);
  assert.ok(lampDist >= 0.96, `Expected clearance >= 0.97m from lamp center, got ${lampDist}`);

  // Push cleanly out of intersecting corner of two perpendicular buildings
  const cornerPush = resolvePlayerCollision(23.8, -11.8, 0.55, palazzi, furniture);
  assert.equal(cornerPush.collided, true);
  assert.equal(isPointInPolygonXZ(cornerPush.x, cornerPush.z, palazzi[0].points), false);
  assert.equal(isPointInPolygonXZ(cornerPush.x, cornerPush.z, palazzi[1].points), false);
});

test('buildPiazzaGeometricBandSpecs produces bands, central Stemma diamond, and east medallion strictly inside WAY 1310267563', () => {
  const axisAngle = computePiazzaAxisFromPolygon(SAMPLE_PIAZZA_POLY);
  const specs = buildPiazzaGeometricBandSpecs(SAMPLE_PIAZZA_POLY, PIAZZA_CENTER, axisAngle);

  assert.ok(specs.bands.length >= 20, `Expected rich geometric bands, got ${specs.bands.length}`);
  assert.equal(specs.perimeterLoop.length, SAMPLE_PIAZZA_POLY.length);
  assert.ok(specs.stemmaHalfAlong > 3 && specs.stemmaHalfAcross > 3);
  assert.equal(
    isPointInPolygonXZ(specs.stemmaCenter.x, specs.stemmaCenter.z, SAMPLE_PIAZZA_POLY),
    true,
    'Central Riesi stemma center must lie inside Piazza Garibaldi polygon'
  );
  assert.equal(
    isPointInPolygonXZ(specs.medallionCenter.x, specs.medallionCenter.z, SAMPLE_PIAZZA_POLY),
    true,
    'East rosone medallion center must lie inside Piazza Garibaldi polygon'
  );
  for (const band of specs.bands) {
    const midX = (band.x0 + band.x1) * 0.5;
    const midZ = (band.z0 + band.z1) * 0.5;
    assert.equal(
      isPointInPolygonXZ(midX, midZ, SAMPLE_PIAZZA_POLY),
      true,
      `Band midpoint (${midX.toFixed(1)}, ${midZ.toFixed(1)}) must stay inside Piazza polygon`
    );
  }
});

test('piazzaLocalToWorld and worldToPiazzaLocal are exact inverses', () => {
  const axisAngle = computePiazzaAxisFromPolygon(SAMPLE_PIAZZA_POLY);
  const wp = piazzaLocalToWorld(6.5, -4.2, PIAZZA_CENTER, axisAngle);
  const back = worldToPiazzaLocal(wp.x, wp.z, PIAZZA_CENTER, axisAngle);
  assert.ok(Math.abs(back.along - 6.5) < 1e-6);
  assert.ok(Math.abs(back.across - -4.2) < 1e-6);
});

test('classifyPiazzaPalazzoSlot maps exact OSM buildings and excludes distant town buildings', () => {
  const makeBuilding = (id: number, x: number, z: number, style: BuildingFootprint['style'] = 'plaster-cream'): BuildingFootprint => ({
    id,
    points: [
      { x: x - 5, z: z - 5 },
      { x: x + 5, z: z - 5 },
      { x: x + 5, z: z + 5 },
      { x: x - 5, z: z + 5 },
    ],
    height: 10,
    levels: 3,
    style,
    isHistoricCore: true,
    hasBalconies: true,
    defaultShop: null,
    center: { x, z },
  });

  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(1309343021, -41, 1, 'chiesa-madre'), PIAZZA_CENTER, CHIESA_CENTER), 'chiesa-madre');
  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(1309343001, -46, 6, 'church'), PIAZZA_CENTER, CHIESA_CENTER), 'campanile');
  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(1309338517, 26, -3), PIAZZA_CENTER, CHIESA_CENTER), 'east-caracas');
  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(1309338465, 25, 11), PIAZZA_CENTER, CHIESA_CENTER), 'east-caracas-food');
  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(1309337394, 18, -36), PIAZZA_CENTER, CHIESA_CENTER), 'north-east-veranda');
  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(1309338459, -32, -24), PIAZZA_CENTER, CHIESA_CENTER), 'nw-blush-palazzo');
  assert.equal(classifyPiazzaPalazzoSlot(makeBuilding(999999999, 250, 250), PIAZZA_CENTER, CHIESA_CENTER), null);
});
