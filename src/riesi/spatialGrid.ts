/**
 * Lightweight zero-allocation-per-query 2D spatial hash grid for fast proximity lookups
 * (vehicles <-> pedestrians, vehicles <-> parked cars, NPC awareness).
 */
export class SpatialHash2D<T> {
  readonly cellSize: number;
  private readonly buckets = new Map<number, T[]>();

  constructor(cellSize: number) {
    this.cellSize = Math.max(0.5, cellSize);
  }

  private hashCell(gx: number, gz: number): number {
    return ((gx + 2048) << 12) ^ (gz + 2048);
  }

  public clear(): void {
    for (const bucket of this.buckets.values()) {
      bucket.length = 0;
    }
  }

  public insert(x: number, z: number, item: T): void {
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    const key = this.hashCell(gx, gz);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(item);
  }

  /**
   * Visits all items in the cell neighborhood covering `radius` around (x, z).
   * Return `false` from `visitor` to stop early.
   */
  public forEachNearby(
    x: number,
    z: number,
    radius: number,
    visitor: (item: T) => boolean | void
  ): void {
    const span = Math.max(1, Math.ceil(radius / this.cellSize));
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);

    for (let ox = -span; ox <= span; ox++) {
      for (let oz = -span; oz <= span; oz++) {
        const bucket = this.buckets.get(this.hashCell(gx + ox, gz + oz));
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          if (visitor(bucket[i]) === false) return;
        }
      }
    }
  }
}

export interface ShadowSnapOut {
  x: number;
  z: number;
}

/**
 * Snaps a directional light target coordinate to shadow-map texel increments
 * to prevent sub-texel shadow shimmering when moving the camera.
 */
export function snapShadowCenter(
  targetX: number,
  targetZ: number,
  frustumHalfWidth: number,
  mapSize: number,
  out: ShadowSnapOut = { x: 0, z: 0 }
): ShadowSnapOut {
  const texelWorldSize = (frustumHalfWidth * 2) / Math.max(1, mapSize);
  out.x = Math.round(targetX / texelWorldSize) * texelWorldSize;
  out.z = Math.round(targetZ / texelWorldSize) * texelWorldSize;
  return out;
}
