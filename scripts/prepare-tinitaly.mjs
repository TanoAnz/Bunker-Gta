import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Exact WGS84 -> UTM Zone 32N (EPSG:32632) transverse Mercator projection
function latLonToUtm32N(latDeg, lonDeg) {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);

  const phi = (latDeg * Math.PI) / 180;
  const lam = (lonDeg * Math.PI) / 180;
  const lam0 = (9.0 * Math.PI) / 180; // Zone 32N central meridian = 9 deg E

  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  const tanP = Math.tan(phi);

  const N = a / Math.sqrt(1 - e2 * sinP * sinP);
  const T = tanP * tanP;
  const C = ep2 * cosP * cosP;
  const A = cosP * (lam - lam0);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * phi));

  const easting =
    500000.0 +
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);

  const northing =
    k0 *
    (M +
      N *
        tanP *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));

  return { easting, northing };
}

// Parse Float32 GeoTIFF (supports both tiled & stripped, MM big-endian & II little-endian)
function parseFloat32GeoTiff(buf) {
  const magic = buf.toString('ascii', 0, 2);
  if (magic !== 'MM' && magic !== 'II') {
    throw new Error(`Invalid TIFF magic: ${magic}`);
  }
  const le = magic === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const f32 = (o) => (le ? buf.readFloatLE(o) : buf.readFloatBE(o));
  const f64 = (o) => (le ? buf.readDoubleLE(o) : buf.readDoubleBE(o));

  const readShortInline = (entryOff) => (le ? buf.readUInt16LE(entryOff + 8) : buf.readUInt16BE(entryOff + 8));

  const ifdOff = u32(4);
  const tagCount = u16(ifdOff);

  let width = 0;
  let height = 0;
  let bitsPerSample = 0;
  let compression = 1;
  let sampleFormat = 1;
  let tileW = 0;
  let tileH = 0;
  let tileOffsets = null;
  let tileByteCounts = null;
  let stripOffsets = null;
  let rowsPerStrip = 0;
  let modelTransform = null;
  let nodata = -9999;

  const readIntArray = (type, cnt, valOff) => {
    const out = [];
    if (cnt === 1 && type === 3) {
      return [le ? (valOff & 0xffff) : (valOff >>> 16)];
    }
    if (cnt === 1 && type === 4) {
      return [valOff];
    }
    for (let k = 0; k < cnt; k++) {
      out.push(type === 3 ? u16(valOff + k * 2) : u32(valOff + k * 4));
    }
    return out;
  };

  for (let i = 0; i < tagCount; i++) {
    const e = ifdOff + 2 + i * 12;
    const tag = u16(e);
    const type = u16(e + 2);
    const cnt = u32(e + 4);
    const valOff = u32(e + 8);

    if (tag === 256) width = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 257) height = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 258) bitsPerSample = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 259) compression = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 273) stripOffsets = readIntArray(type, cnt, valOff);
    else if (tag === 278) rowsPerStrip = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 322) tileW = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 323) tileH = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 324) tileOffsets = readIntArray(type, cnt, valOff);
    else if (tag === 325) tileByteCounts = readIntArray(type, cnt, valOff);
    else if (tag === 339) sampleFormat = type === 3 ? readShortInline(e) : valOff;
    else if (tag === 34264 && cnt === 16) {
      modelTransform = [];
      for (let k = 0; k < 16; k++) modelTransform.push(f64(valOff + k * 8));
    } else if (tag === 42113) {
      const s = buf.toString('ascii', valOff, valOff + cnt - 1).trim();
      const parsed = Number(s);
      if (Number.isFinite(parsed)) nodata = parsed;
    }
  }

  if (compression !== 1 || bitsPerSample !== 32 || sampleFormat !== 3) {
    throw new Error(`Unsupported GeoTIFF encoding: comp=${compression}, bps=${bitsPerSample}, fmt=${sampleFormat}`);
  }

  const grid = new Float32Array(width * height);

  if (tileOffsets && tileW > 0 && tileH > 0) {
    const tilesAcross = Math.ceil(width / tileW);
    for (let ty = 0; ty < Math.ceil(height / tileH); ty++) {
      for (let tx = 0; tx < tilesAcross; tx++) {
        const tIdx = ty * tilesAcross + tx;
        const tOff = tileOffsets[tIdx];
        for (let r = 0; r < tileH; r++) {
          const gy = ty * tileH + r;
          if (gy >= height) break;
          for (let c = 0; c < tileW; c++) {
            const gx = tx * tileW + c;
            if (gx >= width) break;
            grid[gy * width + gx] = f32(tOff + (r * tileW + c) * 4);
          }
        }
      }
    }
  } else if (stripOffsets && rowsPerStrip > 0) {
    for (let s = 0; s < stripOffsets.length; s++) {
      const sOff = stripOffsets[s];
      for (let r = 0; r < rowsPerStrip; r++) {
        const gy = s * rowsPerStrip + r;
        if (gy >= height) break;
        for (let gx = 0; gx < width; gx++) {
          grid[gy * width + gx] = f32(sOff + (r * width + gx) * 4);
        }
      }
    }
  } else {
    throw new Error('GeoTIFF has neither tiles nor strips');
  }

  return {
    width,
    height,
    originE: modelTransform ? modelTransform[3] : 0,
    originN: modelTransform ? modelTransform[7] : 0,
    cellSizeX: modelTransform ? modelTransform[0] : 10,
    cellSizeY: modelTransform ? modelTransform[5] : -10,
    nodata,
    grid,
  };
}

function sampleBilinear(grid, width, height, originE, originN, cellSize, nodata, e, n) {
  // Pixel-is-Area: pixel (ix, iz) center is at (originE + (ix + 0.5)*cellSize, originN - (iz + 0.5)*cellSize)
  const fx = (e - originE) / cellSize - 0.5;
  const fz = (originN - n) / cellSize - 0.5;
  const ix = Math.max(0, Math.min(width - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(height - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix));
  const tz = Math.max(0, Math.min(1, fz - iz));

  const v00 = grid[iz * width + ix];
  const v10 = grid[iz * width + ix + 1];
  const v01 = grid[(iz + 1) * width + ix];
  const v11 = grid[(iz + 1) * width + ix + 1];
  const vals = [v00, v10, v01, v11];
  if (vals.some((v) => !Number.isFinite(v) || Math.abs(v - nodata) < 1)) {
    const valid = vals.filter((v) => Number.isFinite(v) && Math.abs(v - nodata) >= 1);
    return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : NaN;
  }
  const h0 = v00 * (1 - tx) + v10 * tx;
  const h1 = v01 * (1 - tx) + v11 * tx;
  return h0 * (1 - tz) + h1 * tz;
}

async function main() {
  // Native TINITALY 1.1 pixel edges sit at 312505 + 10*k, 5222495 - 10*m
  // 6.0 km x 6.0 km square centered on Riesi (37.2814, 14.0825 -> E=950707.30, N=4138216.63)
  const minE = 947705;
  const maxE = 953705;
  const minN = 4135215;
  const maxN = 4141215;

  const wcsUrl =
    'https://tinitaly.pi.ingv.it/TINItaly_1_1/wcs?' +
    'service=WCS&version=2.0.1&request=GetCoverage' +
    '&coverageId=TINItaly_1_1__tinitaly_dem' +
    `&subset=E(${minE},${maxE})&subset=N(${minN},${maxN})` +
    '&format=image/tiff';

  console.log('Fetching TINITALY 1.1 (EPSG:32632, 10m) from INGV WCS...');
  const res = await fetch(wcsUrl, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) {
    throw new Error(`INGV WCS HTTP ${res.status}: ${await res.text()}`);
  }
  const arrayBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  console.log(`Downloaded ${buf.length} bytes.`);

  const parsed = parseFloat32GeoTiff(buf);
  console.log('Parsed GeoTIFF:', {
    width: parsed.width,
    height: parsed.height,
    originE: parsed.originE,
    originN: parsed.originN,
    cellSizeX: parsed.cellSizeX,
    cellSizeY: parsed.cellSizeY,
    nodata: parsed.nodata,
  });

  // Validate NoData and anomalies
  let nodataCount = 0;
  let outlierCount = 0;
  let minElev = Infinity;
  let maxElev = -Infinity;

  for (let i = 0; i < parsed.grid.length; i++) {
    const v = parsed.grid[i];
    if (!Number.isFinite(v) || Math.abs(v - parsed.nodata) < 1) {
      nodataCount++;
    } else if (v < 0 || v > 1500) {
      outlierCount++;
    } else {
      if (v < minElev) minElev = v;
      if (v > maxElev) maxElev = v;
    }
  }

  // If any NoData exists, fill via 3x3 valid neighbor average
  if (nodataCount > 0) {
    const copy = new Float32Array(parsed.grid);
    for (let z = 0; z < parsed.height; z++) {
      for (let x = 0; x < parsed.width; x++) {
        const idx = z * parsed.width + x;
        const v = copy[idx];
        if (!Number.isFinite(v) || Math.abs(v - parsed.nodata) < 1) {
          let sum = 0;
          let cnt = 0;
          for (let dz = -2; dz <= 2; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              const nz = z + dz;
              if (nx >= 0 && nx < parsed.width && nz >= 0 && nz < parsed.height) {
                const nv = copy[nz * parsed.width + nx];
                if (Number.isFinite(nv) && Math.abs(nv - parsed.nodata) >= 1) {
                  sum += nv;
                  cnt++;
                }
              }
            }
          }
          parsed.grid[idx] = cnt > 0 ? sum / cnt : 330;
        }
      }
    }
  }

  const refUtm = latLonToUtm32N(37.2814, 14.0825);
  const pgUtm = latLonToUtm32N(37.2844, 14.0828);
  const refElev = sampleBilinear(
    parsed.grid,
    parsed.width,
    parsed.height,
    parsed.originE,
    parsed.originN,
    parsed.cellSizeX,
    parsed.nodata,
    refUtm.easting,
    refUtm.northing
  );
  const pgElev = sampleBilinear(
    parsed.grid,
    parsed.width,
    parsed.height,
    parsed.originE,
    parsed.originN,
    parsed.cellSizeX,
    parsed.nodata,
    pgUtm.easting,
    pgUtm.northing
  );

  const outDir = path.join(ROOT, 'public', 'data');
  fs.mkdirSync(outDir, { recursive: true });

  // Write little-endian Float32Array binary raster
  const leBuf = Buffer.allocUnsafe(parsed.grid.length * 4);
  for (let i = 0; i < parsed.grid.length; i++) {
    leBuf.writeFloatLE(parsed.grid[i], i * 4);
  }
  fs.writeFileSync(path.join(outDir, 'riesi-tinitaly-1.1-10m.bin'), leBuf);

  const meta = {
    dataset: 'TINITALY 1.1 – INGV (Tarquini et al., 2023)',
    doi: '10.13127/tinitaly/1.1',
    license: 'CC BY 4.0',
    sourceUrl: 'https://tinitaly.pi.ingv.it/',
    wcsCoverageId: 'TINItaly_1_1__tinitaly_dem',
    crs: 'EPSG:32632',
    pixelInterpretation: 'PixelIsArea',
    width: parsed.width,
    height: parsed.height,
    cellSizeMeters: parsed.cellSizeX,
    originE: parsed.originE,
    originN: parsed.originN,
    maxE: parsed.originE + parsed.width * parsed.cellSizeX,
    minN: parsed.originN - parsed.height * parsed.cellSizeX,
    nodata: parsed.nodata,
    nodataCount,
    outlierCount,
    minElevationMeters: Number(minElev.toFixed(2)),
    maxElevationMeters: Number(maxElev.toFixed(2)),
    referencePoint: {
      name: 'Riesi Centro Riferimento (WGS84)',
      lat: 37.2814,
      lon: 14.0825,
      utmE: Number(refUtm.easting.toFixed(2)),
      utmN: Number(refUtm.northing.toFixed(2)),
      elevationMeters: Number(refElev.toFixed(2)),
    },
    piazzaGaribaldiAnchor: {
      name: 'Piazza Garibaldi',
      lat: 37.2844,
      lon: 14.0828,
      utmE: Number(pgUtm.easting.toFixed(2)),
      utmN: Number(pgUtm.northing.toFixed(2)),
      elevationMeters: Number(pgElev.toFixed(2)),
    },
  };
  fs.writeFileSync(
    path.join(outDir, 'riesi-tinitaly-1.1-10m.json'),
    JSON.stringify(meta, null, 2)
  );

  console.log('Saved /public/data/riesi-tinitaly-1.1-10m.bin & .json');
  console.log(meta);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
