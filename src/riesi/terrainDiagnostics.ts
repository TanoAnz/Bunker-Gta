import {
  buildLegacyProceduralTerrain,
  latLonToLocal,
  latLonToUtm32N,
  TerrainModel,
} from './geo';

export interface AltimetricControlPoint {
  name: string;
  lat: number;
  lon: number;
  utmE: number;
  utmN: number;
  localX: number;
  localY: number;
  localZ: number;
  dtmElevationMeters: number;
  gameElevationMeters: number;
  deltaMeters: number;
  slopePercent: number;
  slopeDegrees: number;
  legacyElevationMeters?: number;
  legacyErrorMeters?: number;
}

export const RIESI_VERIFICATION_POINTS: Array<{ name: string; lat: number; lon: number }> = [
  { name: 'Riferimento Iniziale (Centro)', lat: 37.2814, lon: 14.0825 },
  { name: 'Piazza Garibaldi', lat: 37.2844, lon: 14.0828 },
  { name: 'Chiesa Madre (Maria SS. Catena)', lat: 37.284364, lon: 14.082392 },
  { name: 'Municipio (Palazzo di Città)', lat: 37.28287, lon: 14.08212 },
  { name: 'Corso Vittorio Emanuele (Sud)', lat: 37.28295, lon: 14.08099 },
  { name: 'Via Roma (Farmacia Verso)', lat: 37.28381, lon: 14.08369 },
  { name: 'Chiesa SS. Crocifisso', lat: 37.2839, lon: 14.0846 },
  { name: 'Villa Comunale (Giardini)', lat: 37.2791, lon: 14.0844 },
  { name: 'Oratorio S. Giovanni Bosco', lat: 37.2796, lon: 14.0857 },
  { name: 'Belvedere Est (Verso Trabia)', lat: 37.2833, lon: 14.0872 },
  { name: 'Zona Nord (Via Mazzini / SP)', lat: 37.2882, lon: 14.0815 },
  { name: 'Valle Orientale (Direz. Trabia)', lat: 37.2830, lon: 14.0940 },
];

export function runAltimetricDiagnostics(
  terrain: TerrainModel,
  includeLegacyComparison = true
): AltimetricControlPoint[] {
  const legacy = includeLegacyComparison ? buildLegacyProceduralTerrain() : null;

  return RIESI_VERIFICATION_POINTS.map((pt) => {
    const utm = latLonToUtm32N(pt.lat, pt.lon);
    const local = latLonToLocal(pt.lat, pt.lon);
    const localY = terrain.getHeight(local.x, local.z);
    const gameElev = terrain.getAltitudeMeters(local.x, local.z);
    const dtmElev = terrain.getAltitudeMetersAtLatLon(pt.lat, pt.lon);
    const slope = terrain.getSlopeAngle(local.x, local.z);
    const slopePct = slope.magnitude * 100;
    const slopeDeg = (Math.atan(slope.magnitude) * 180) / Math.PI;

    const legacyElev = legacy ? legacy.getAltitudeMeters(local.x, local.z) : undefined;
    const legacyErr =
      legacyElev !== undefined ? Number((legacyElev - dtmElev).toFixed(2)) : undefined;

    return {
      name: pt.name,
      lat: pt.lat,
      lon: pt.lon,
      utmE: Number(utm.easting.toFixed(2)),
      utmN: Number(utm.northing.toFixed(2)),
      localX: Number(local.x.toFixed(2)),
      localY: Number(localY.toFixed(2)),
      localZ: Number(local.z.toFixed(2)),
      dtmElevationMeters: Number(dtmElev.toFixed(2)),
      gameElevationMeters: Number(gameElev.toFixed(2)),
      deltaMeters: Number((gameElev - dtmElev).toFixed(4)),
      slopePercent: Number(slopePct.toFixed(2)),
      slopeDegrees: Number(slopeDeg.toFixed(2)),
      legacyElevationMeters: legacyElev !== undefined ? Number(legacyElev.toFixed(2)) : undefined,
      legacyErrorMeters: legacyErr,
    };
  });
}

export function formatDiagnosticsMarkdownTable(rows: AltimetricControlPoint[]): string {
  const header =
    '| Punto | WGS84 (Lat, Lon) | UTM 32N EPSG:32632 (E, N) | 3D (x, y, z) | DTM TINITALY (m) | Gioco (m) | Scarto (m) | Pendenza (%) | Vecchio (m) |\n' +
    '|---|---|---|---|---:|---:|---:|---:|---:|';
  const lines = rows.map(
    (r) =>
      `| ${r.name} | ${r.lat.toFixed(5)}, ${r.lon.toFixed(5)} | ${r.utmE.toFixed(1)}, ${r.utmN.toFixed(1)} | (${r.localX.toFixed(1)}, ${r.localY.toFixed(2)}, ${r.localZ.toFixed(1)}) | ${r.dtmElevationMeters.toFixed(2)} | ${r.gameElevationMeters.toFixed(2)} | ${r.deltaMeters.toFixed(4)} | ${r.slopePercent.toFixed(1)}% (${r.slopeDegrees.toFixed(1)}°) | ${r.legacyElevationMeters?.toFixed(1) ?? '-'} (${r.legacyErrorMeters !== undefined ? (r.legacyErrorMeters >= 0 ? '+' : '') + r.legacyErrorMeters.toFixed(1) : '-'}) |`
  );
  return [header, ...lines].join('\n');
}
