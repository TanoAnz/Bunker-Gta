import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialHash2D, snapShadowCenter } from './spatialGrid';

test('SpatialHash2D inserts and retrieves items within radius while ignoring far items', () => {
  const grid = new SpatialHash2D<{ id: number; x: number; z: number }>(8);
  const items = [
    { id: 1, x: 2, z: 3 },
    { id: 2, x: 7.9, z: 7.9 },
    { id: 3, x: -4.5, z: 1.0 },
    { id: 4, x: 80, z: 80 },
    { id: 5, x: -95, z: -40 },
  ];

  for (const item of items) {
    grid.insert(item.x, item.z, item);
  }

  const visited: number[] = [];
  grid.forEachNearby(1, 2, 10, (item) => {
    visited.push(item.id);
  });

  assert.ok(visited.includes(1));
  assert.ok(visited.includes(2));
  assert.ok(visited.includes(3));
  assert.ok(!visited.includes(4));
  assert.ok(!visited.includes(5));
});

test('SpatialHash2D clear resets buckets without losing functionality on reuse', () => {
  const grid = new SpatialHash2D<{ id: number }>(10);
  grid.insert(5, 5, { id: 100 });
  grid.clear();

  let countAfterClear = 0;
  grid.forEachNearby(5, 5, 10, () => {
    countAfterClear++;
  });
  assert.equal(countAfterClear, 0);

  grid.insert(-12, 14, { id: 200 });
  const ids: number[] = [];
  grid.forEachNearby(-10, 12, 8, (item) => {
    ids.push(item.id);
  });
  assert.deepEqual(ids, [200]);
});

test('SpatialHash2D stops early when visitor returns false', () => {
  const grid = new SpatialHash2D<number>(10);
  grid.insert(1, 1, 1);
  grid.insert(2, 2, 2);
  grid.insert(3, 3, 3);

  let visits = 0;
  grid.forEachNearby(1, 1, 5, () => {
    visits++;
    return false;
  });
  assert.equal(visits, 1);
});

test('snapShadowCenter snaps coordinates cleanly to texel increments', () => {
  const out = { x: 0, z: 0 };
  const halfWidth = 256;
  const mapSize = 1024; // texelWorldSize = 0.5m
  snapShadowCenter(12.2, -7.7, halfWidth, mapSize, out);
  assert.equal(out.x, 12.0);
  assert.equal(out.z, -7.5);
});
