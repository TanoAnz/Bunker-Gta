import { latLonToLocal, LocalPoint, RIESI_CENTER } from './geo';

export type BuildingStyle =
  | 'chiesa-madre'
  | 'church'
  | 'municipio'
  | 'plaster-cream'
  | 'plaster-ochre'
  | 'plaster-sand'
  | 'raw-tufo';

export interface BuildingFootprint {
  id: number;
  points: LocalPoint[];
  height: number;
  levels: number;
  style: BuildingStyle;
  isHistoricCore: boolean;
  hasBalconies: boolean;
  isCommercialGround: boolean;
  name?: string;
  center: LocalPoint;
}

export type RoadClass =
  | 'corso'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'pedestrian'
  | 'steps'
  | 'residential'
  | 'service';

export interface RoadPolyline {
  id: number;
  points: LocalPoint[];
  roadClass: RoadClass;
  width: number;
  oneway: boolean;
  isMainAxis: boolean;
  name?: string;
}

export interface PlazaPolygon {
  id: number;
  points: LocalPoint[];
  kind: 'piazza' | 'square' | 'park';
  name?: string;
  center: LocalPoint;
}

export interface PointOfInterest {
  id: string;
  name: string;
  category: 'piazza' | 'via' | 'chiesa' | 'monumento' | 'servizio' | 'panorama';
  x: number;
  z: number;
  subtitle?: string;
}

export interface RiesiOsmData {
  buildings: BuildingFootprint[];
  roads: RoadPolyline[];
  plazas: PlazaPolygon[];
  pois: PointOfInterest[];
  teleports: PointOfInterest[];
  piazzaGaribaldiCenter: LocalPoint;
  piazzaGaribaldiPolygon: LocalPoint[] | null;
  sagratoChiesaMadreCenter: LocalPoint;
  chiesaMadreCenter: LocalPoint;
  municipioCenter: LocalPoint;
  villaComunaleCenter: LocalPoint;
  crocifissoCenter: LocalPoint;
  sanGiovanniBoscoCenter: LocalPoint;
  belvedereCenter: LocalPoint;
}

interface OsmNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

interface OsmWay {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

interface OsmRelation {
  type: 'relation';
  id: number;
  members?: Array<{ type: string; ref: number; role: string }>;
  tags?: Record<string, string>;
}

type OsmElement = OsmNode | OsmWay | OsmRelation;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

function deterministicHash(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function computeCentroid(pts: LocalPoint[]): LocalPoint {
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    sx += p.x;
    sz += p.z;
  }
  const n = Math.max(1, pts.length);
  return { x: sx / n, z: sz / n };
}

function polygonAreaApprox(pts: LocalPoint[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.z - b.x * a.z;
  }
  return Math.abs(area) * 0.5;
}

function pointToSegmentDistSq(p: LocalPoint, a: LocalPoint, b: LocalPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 0.0001) return (p.x - a.x) ** 2 + (p.z - a.z) ** 2;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  return (p.x - px) ** 2 + (p.z - pz) ** 2;
}

function classifyBuildingStyleAndHeight(
  tags: Record<string, string>,
  center: LocalPoint,
  id: number
): {
  height: number;
  levels: number;
  style: BuildingStyle;
  isHistoricCore: boolean;
} {
  const distFromCenter = Math.hypot(center.x, center.z);
  const isHistoricCore = distFromCenter < 540;
  const bType = tags.building || 'yes';
  const amenity = tags.amenity || '';
  const name = tags.name || '';
  const rand = deterministicHash(id);

  const isMunicipio =
    amenity === 'townhall' ||
    /municipio|palazzo\s+di\s+citt|comune\s+di\s+riesi/i.test(name);

  const isChurch =
    bType === 'church' ||
    bType === 'cathedral' ||
    bType === 'chapel' ||
    amenity === 'place_of_worship' ||
    /chiesa|santuario|cappella|crocifisso|bosco/i.test(name);

  const isChiesaMadreName =
    /catena|chiesa\s+madre|matrice/i.test(name) ||
    (isChurch && distFromCenter < 90 && center.x < 10 && Math.abs(center.z) < 55);

  let style: BuildingStyle;
  if (isMunicipio) {
    style = 'municipio';
  } else if (isChiesaMadreName) {
    style = 'chiesa-madre';
  } else if (isChurch) {
    style = 'church';
  } else if (isHistoricCore) {
    if (rand < 0.34) style = 'plaster-cream';
    else if (rand < 0.64) style = 'plaster-ochre';
    else if (rand < 0.88) style = 'plaster-sand';
    else style = 'raw-tufo';
  } else {
    if (rand < 0.32) style = 'raw-tufo';
    else if (rand < 0.58) style = 'plaster-cream';
    else if (rand < 0.8) style = 'plaster-sand';
    else style = 'plaster-ochre';
  }

  let levels = 0;
  if (tags['building:levels']) {
    const parsed = parseFloat(tags['building:levels']);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 25) levels = parsed;
  }

  let explicitHeight = 0;
  const hRaw = tags.height || tags['building:height'];
  if (hRaw) {
    const parsed = parseFloat(hRaw.replace(/[^\d.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 1.5 && parsed < 90) explicitHeight = parsed;
  }

  if (style === 'chiesa-madre') {
    return { height: Math.max(explicitHeight, 18.0), levels: 4, style, isHistoricCore };
  }
  if (style === 'municipio') {
    return { height: Math.max(explicitHeight, 13.5), levels: 3, style, isHistoricCore };
  }
  if (style === 'church') {
    return { height: Math.max(explicitHeight, 14.0 + rand * 3.0), levels: 3, style, isHistoricCore };
  }
  if (explicitHeight > 0) {
    return {
      height: explicitHeight,
      levels: levels || Math.max(1, Math.round(explicitHeight / 3.2)),
      style,
      isHistoricCore,
    };
  }
  if (levels > 0) {
    return {
      height: levels * (isHistoricCore ? 3.25 : 3.05) + 0.5,
      levels,
      style,
      isHistoricCore,
    };
  }

  // Alternate 1-2 story historic homes with 3-story palazzine
  if (isHistoricCore) {
    const lv = rand < 0.3 ? 1 : rand < 0.68 ? 2 : 3;
    return { height: lv * 3.25 + 0.6 + rand * 0.7, levels: lv, style, isHistoricCore };
  }

  const lv = distFromCenter > 950 ? (rand < 0.55 ? 1 : 2) : rand < 0.42 ? 2 : 3;
  return { height: lv * 3.05 + 0.5 + rand * 0.6, levels: lv, style, isHistoricCore };
}

function classifyRoad(
  tags: Record<string, string>
): { roadClass: RoadClass; width: number; isMainAxis: boolean } {
  const hw = tags.highway || '';
  const name = tags.name || '';
  const isCorsoOrPiazza = /corso\s+vittorio\s+emanuele|piazza\s+garibaldi/i.test(name);
  const isViaRoma = /via\s+roma/i.test(name);

  if (hw === 'steps') {
    return { roadClass: 'steps', width: 3.4, isMainAxis: false };
  }
  if (isCorsoOrPiazza) {
    return { roadClass: 'corso', width: 10.2, isMainAxis: true };
  }
  if (isViaRoma) {
    return { roadClass: 'primary', width: 9.2, isMainAxis: true };
  }

  switch (hw) {
    case 'primary':
    case 'primary_link':
    case 'trunk':
      return { roadClass: 'primary', width: 9.2, isMainAxis: true };
    case 'secondary':
    case 'secondary_link':
      return { roadClass: 'secondary', width: 7.8, isMainAxis: false };
    case 'tertiary':
    case 'tertiary_link':
      return { roadClass: 'tertiary', width: 6.6, isMainAxis: false };
    case 'pedestrian':
    case 'living_street':
      return { roadClass: 'pedestrian', width: 6.0, isMainAxis: false };
    case 'footway':
    case 'path':
    case 'cycleway':
      return { roadClass: 'service', width: 3.2, isMainAxis: false };
    case 'service':
    case 'track':
      return { roadClass: 'service', width: 4.0, isMainAxis: false };
    default:
      return { roadClass: 'residential', width: 5.5, isMainAxis: false };
  }
}

export async function fetchRiesiOsmData(
  onStatus?: (msg: string) => void
): Promise<RiesiOsmData> {
  const radius = 1650;
  const query = `
[out:json][timeout:30];
(
  way["building"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  relation["building"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["highway"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["place"="square"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["leisure"="park"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["leisure"="garden"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["landuse"="grass"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["amenity"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["historic"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["tourism"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["place"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["amenity"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["historic"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
);
out body;
>;
out skel qt;
  `.trim();

  let json: { elements?: OsmElement[] } | null = null;
  let lastErr: unknown = null;

  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    const endpoint = OVERPASS_ENDPOINTS[i];
    try {
      onStatus?.(
        i === 0
          ? 'Scaricamento rete stradale, piazze ed edifici reali di Riesi da OpenStreetMap...'
          : `Connessione al mirror OpenStreetMap (${i + 1}/${OVERPASS_ENDPOINTS.length})...`
      );
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 24000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = (await res.json()) as { elements?: OsmElement[] };
      if (json && Array.isArray(json.elements) && json.elements.length > 0) break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!json || !Array.isArray(json.elements)) {
    throw new Error(
      `Impossibile scaricare i dati OpenStreetMap (${lastErr instanceof Error ? lastErr.message : 'rete non disponibile'})`
    );
  }

  onStatus?.('Generazione nastri stradali 3D e luoghi storici di Riesi...');

  const nodeMap = new Map<number, OsmNode>();
  const wayMap = new Map<number, OsmWay>();
  const ways: OsmWay[] = [];
  const relations: OsmRelation[] = [];
  const poiNodes: OsmNode[] = [];

  for (const el of json.elements) {
    if (el.type === 'node') {
      nodeMap.set(el.id, el);
      if (el.tags && (el.tags.name || el.tags.amenity || el.tags.historic || el.tags.tourism)) {
        poiNodes.push(el);
      }
    } else if (el.type === 'way') {
      wayMap.set(el.id, el);
      ways.push(el);
    } else if (el.type === 'relation') {
      relations.push(el);
    }
  }

  const resolveWayPoints = (nodeIds: number[]): LocalPoint[] => {
    const pts: LocalPoint[] = [];
    for (const nid of nodeIds) {
      const n = nodeMap.get(nid);
      if (n) pts.push(latLonToLocal(n.lat, n.lon));
    }
    return pts;
  };

  const roads: RoadPolyline[] = [];
  const plazas: PlazaPolygon[] = [];
  const pois: PointOfInterest[] = [];
  const seenPoiKeys = new Set<string>();
  const mainAxisSegments: Array<{ a: LocalPoint; b: LocalPoint }> = [];

  const registerPoi = (poi: PointOfInterest) => {
    const key = `${poi.category}:${poi.name.toLowerCase()}`;
    if (seenPoiKeys.has(key)) return;
    seenPoiKeys.add(key);
    pois.push(poi);
  };

  for (const w of ways) {
    const tags = w.tags || {};
    if (tags.highway) {
      const pts = resolveWayPoints(w.nodes);
      if (pts.length >= 2) {
        const { roadClass, width, isMainAxis } = classifyRoad(tags);
        const oneway = tags.oneway === 'yes' || tags.oneway === '1';
        roads.push({
          id: w.id,
          points: pts,
          roadClass,
          width,
          oneway,
          isMainAxis,
          name: tags.name,
        });
        if (isMainAxis) {
          for (let i = 0; i < pts.length - 1; i++) {
            mainAxisSegments.push({ a: pts[i], b: pts[i + 1] });
          }
        }
        if (tags.name) {
          const mid = pts[Math.floor(pts.length / 2)];
          registerPoi({
            id: `r-${w.id}`,
            name: tags.name,
            category: tags.place === 'square' || /piazza/i.test(tags.name) ? 'piazza' : 'via',
            x: mid.x,
            z: mid.z,
            subtitle: oneway ? 'Senso unico · Strada urbana' : 'Strada urbana',
          });
        }
      }
    }

    if (
      tags.place === 'square' ||
      tags.leisure === 'park' ||
      tags.leisure === 'garden' ||
      tags.landuse === 'grass'
    ) {
      const pts = resolveWayPoints(w.nodes);
      if (pts.length >= 3) {
        const center = computeCentroid(pts);
        const isPiazzaGaribaldi =
          /garibaldi/i.test(tags.name || '') || Math.hypot(center.x, center.z) < 65;
        const kind: PlazaPolygon['kind'] =
          tags.place === 'square' ? (isPiazzaGaribaldi ? 'piazza' : 'square') : 'park';
        plazas.push({ id: w.id, points: pts, kind, name: tags.name, center });
        if (tags.name) {
          registerPoi({
            id: `p-${w.id}`,
            name: tags.name,
            category: kind === 'park' ? 'monumento' : 'piazza',
            x: center.x,
            z: center.z,
            subtitle: kind === 'park' ? 'Giardino pubblico' : 'Piazza storica',
          });
        }
      }
    }
  }

  const buildings: BuildingFootprint[] = [];
  const seenBuildingWayIds = new Set<number>();

  const isNearMainAxis = (c: LocalPoint): boolean => {
    if (Math.hypot(c.x, c.z) < 95) return true;
    for (const seg of mainAxisSegments) {
      if (pointToSegmentDistSq(c, seg.a, seg.b) < 28 * 28) return true;
    }
    return false;
  };

  const addBuilding = (id: number, pts: LocalPoint[], tags: Record<string, string>) => {
    if (pts.length < 3) return;
    const center = computeCentroid(pts);
    const { height, levels, style, isHistoricCore } = classifyBuildingStyleAndHeight(tags, center, id);
    const nearCorso = isNearMainAxis(center);
    const hasBalconies =
      style !== 'chiesa-madre' &&
      style !== 'church' &&
      style !== 'municipio' &&
      levels >= 2 &&
      (nearCorso || isHistoricCore);
    const isCommercialGround =
      style !== 'chiesa-madre' && style !== 'church' && style !== 'municipio' && nearCorso;

    buildings.push({
      id,
      points: pts,
      height,
      levels,
      style,
      isHistoricCore,
      hasBalconies,
      isCommercialGround,
      name: tags.name,
      center,
    });

    if (tags.name) {
      registerPoi({
        id: `b-${id}`,
        name: tags.name,
        category:
          style === 'chiesa-madre' || style === 'church' ? 'chiesa' : style === 'municipio' ? 'servizio' : 'monumento',
        x: center.x,
        z: center.z,
        subtitle:
          style === 'chiesa-madre'
            ? 'Chiesa Madre · Maria SS. della Catena'
            : style === 'municipio'
            ? 'Palazzo di Città'
            : style === 'church'
            ? 'Chiesa storica'
            : 'Edificio',
      });
    }
  };

  for (const rel of relations) {
    if (!rel.tags?.building || !rel.members) continue;
    for (const mem of rel.members) {
      if (mem.type === 'way' && (mem.role === 'outer' || mem.role === '')) {
        const w = wayMap.get(mem.ref);
        if (!w) continue;
        seenBuildingWayIds.add(w.id);
        addBuilding(w.id, resolveWayPoints(w.nodes), { ...w.tags, ...rel.tags });
      }
    }
  }

  for (const w of ways) {
    if (w.tags?.building && !seenBuildingWayIds.has(w.id)) {
      addBuilding(w.id, resolveWayPoints(w.nodes), w.tags);
    }
  }

  let chiesaMadre = buildings.find((b) => b.style === 'chiesa-madre');
  if (!chiesaMadre) {
    const nearChurches = buildings
      .filter((b) => b.style === 'church' && Math.hypot(b.center.x, b.center.z) < 220)
      .sort((a, b) => polygonAreaApprox(b.points) - polygonAreaApprox(a.points));
    if (nearChurches.length > 0) {
      nearChurches[0].style = 'chiesa-madre';
      nearChurches[0].height = Math.max(nearChurches[0].height, 18);
      chiesaMadre = nearChurches[0];
    }
  }

  for (const n of poiNodes) {
    const tags = n.tags || {};
    if (!tags.name) continue;
    const p = latLonToLocal(n.lat, n.lon);
    let cat: PointOfInterest['category'] = 'servizio';
    if (tags.amenity === 'place_of_worship') cat = 'chiesa';
    else if (tags.historic || tags.tourism) cat = 'monumento';
    else if (tags.place === 'square' || /piazza/i.test(tags.name)) cat = 'piazza';

    registerPoi({
      id: `n-${n.id}`,
      name: tags.name,
      category: cat,
      x: p.x,
      z: p.z,
      subtitle: tags.amenity || tags.historic || tags.tourism || 'Punto di interesse',
    });
  }

  const findBestMatch = (pattern: RegExp): PointOfInterest | undefined =>
    pois.find((p) => pattern.test(p.name));

  const piazzaMatch = findBestMatch(/piazza\s+garibaldi/i);
  const corsoMatch = findBestMatch(/corso\s+vittorio\s+emanuele/i);
  const viaRomaMatch = findBestMatch(/^via\s+roma$/i) || findBestMatch(/via\s+roma/i);
  const municipioMatch = findBestMatch(/municipio|palazzo\s+di\s+citt|comune\s+di\s+riesi/i);
  const villaMatch =
    findBestMatch(/villa\s+comunale|giardini\s+pubblici/i) ||
    (plazas.find((pl) => pl.kind === 'park')
      ? {
          id: 'park-main',
          name: 'Villa Comunale',
          category: 'monumento' as const,
          x: plazas.find((pl) => pl.kind === 'park')!.center.x,
          z: plazas.find((pl) => pl.kind === 'park')!.center.z,
        }
      : undefined);
  const crocifissoMatch = findBestMatch(/crocifisso/i);
  const sanGiovanniMatch = findBestMatch(/giovanni\s+bosco|salesian/i);

  const piazzaGaribaldiPlaza = plazas.find((pl) => /garibaldi/i.test(pl.name || ''));
  const piazzaGaribaldiCenter: LocalPoint = piazzaGaribaldiPlaza
    ? piazzaGaribaldiPlaza.center
    : piazzaMatch
    ? { x: piazzaMatch.x, z: piazzaMatch.z }
    : { x: 0, z: 0 };
  const piazzaGaribaldiPolygon: LocalPoint[] | null = piazzaGaribaldiPlaza
    ? piazzaGaribaldiPlaza.points
    : null;

  // Real Chiesa Madre (Maria SS. della Catena) sits on the western edge of Piazza Garibaldi (~37.28440, 14.08231)
  const chiesaMadreCenter: LocalPoint = chiesaMadre
    ? chiesaMadre.center
    : { x: piazzaGaribaldiCenter.x - 44, z: piazzaGaribaldiCenter.z };

  // Sagrato right between Chiesa Madre east facade and Piazza Garibaldi
  const sagratoChiesaMadreCenter: LocalPoint = {
    x: chiesaMadreCenter.x + (piazzaGaribaldiCenter.x - chiesaMadreCenter.x) * 0.56,
    z: chiesaMadreCenter.z + (piazzaGaribaldiCenter.z - chiesaMadreCenter.z) * 0.56,
  };

  const municipioCenter: LocalPoint = municipioMatch
    ? { x: municipioMatch.x, z: municipioMatch.z }
    : { x: piazzaGaribaldiCenter.x - 64, z: piazzaGaribaldiCenter.z + 169 };

  // Real relative positions in Riesi when not explicitly tagged in OSM
  const villaComunaleCenter: LocalPoint = villaMatch
    ? { x: villaMatch.x, z: villaMatch.z }
    : { x: piazzaGaribaldiCenter.x + 145, z: piazzaGaribaldiCenter.z + 590 };

  const crocifissoCenter: LocalPoint = crocifissoMatch
    ? { x: crocifissoMatch.x, z: crocifissoMatch.z }
    : { x: piazzaGaribaldiCenter.x + 134, z: piazzaGaribaldiCenter.z - 52 };

  const sanGiovanniBoscoCenter: LocalPoint = sanGiovanniMatch
    ? { x: sanGiovanniMatch.x, z: sanGiovanniMatch.z }
    : { x: piazzaGaribaldiCenter.x + 261, z: piazzaGaribaldiCenter.z + 536 };

  // Belvedere panoramic overlook on the eastern/southeastern edge of the Riesi ridge facing countryside & Trabia
  const belvedereCenter: LocalPoint = {
    x: piazzaGaribaldiCenter.x + 390,
    z: piazzaGaribaldiCenter.z + 120,
  };

  registerPoi({
    id: 'poi-sagrato-chiesa-madre',
    name: 'Sagrato Chiesa Madre',
    category: 'piazza',
    x: sagratoChiesaMadreCenter.x,
    z: sagratoChiesaMadreCenter.z,
    subtitle: 'Piazza Garibaldi · Ritrovo anziani davanti alla Chiesa Madre',
  });
  registerPoi({
    id: 'poi-chiesa-madre',
    name: 'Chiesa Madre',
    category: 'chiesa',
    x: chiesaMadreCenter.x,
    z: chiesaMadreCenter.z,
    subtitle: 'Maria SS. della Catena · Piazza Garibaldi',
  });
  registerPoi({
    id: 'poi-municipio',
    name: 'Municipio',
    category: 'servizio',
    x: municipioCenter.x,
    z: municipioCenter.z,
    subtitle: 'Palazzo di Città · Piazza Garibaldi',
  });
  registerPoi({
    id: 'poi-villa-comunale',
    name: 'Villa Comunale',
    category: 'monumento',
    x: villaComunaleCenter.x,
    z: villaComunaleCenter.z,
    subtitle: 'Giardini Pubblici di Riesi',
  });
  registerPoi({
    id: 'poi-crocifisso',
    name: 'Chiesa SS. Crocifisso',
    category: 'chiesa',
    x: crocifissoCenter.x,
    z: crocifissoCenter.z,
    subtitle: 'Chiesa storica di Riesi',
  });
  registerPoi({
    id: 'poi-san-giovanni-bosco',
    name: 'S. Giovanni Bosco',
    category: 'chiesa',
    x: sanGiovanniBoscoCenter.x,
    z: sanGiovanniBoscoCenter.z,
    subtitle: 'Oratorio Salesiano di Riesi',
  });
  registerPoi({
    id: 'poi-belvedere',
    name: 'Belvedere',
    category: 'panorama',
    x: belvedereCenter.x,
    z: belvedereCenter.z,
    subtitle: 'Terrazza panoramica sulle colline e Trabia',
  });

  const teleports: PointOfInterest[] = [
    {
      id: 'tp-piazza-garibaldi',
      name: 'Piazza Garibaldi',
      category: 'piazza',
      x: piazzaGaribaldiCenter.x,
      z: piazzaGaribaldiCenter.z,
      subtitle: 'Cuore storico di Riesi',
    },
    {
      id: 'tp-sagrato-chiesa-madre',
      name: 'Sagrato Chiesa Madre',
      category: 'chiesa',
      x: sagratoChiesaMadreCenter.x,
      z: sagratoChiesaMadreCenter.z,
      subtitle: 'Piazza Garibaldi · Basilica Maria SS. della Catena',
    },
    {
      id: 'tp-corso-vittorio',
      name: 'Corso Vittorio Emanuele',
      category: 'via',
      x: corsoMatch ? corsoMatch.x : 45,
      z: corsoMatch ? corsoMatch.z : 140,
      subtitle: 'Corso principale con balconi e negozi',
    },
    {
      id: 'tp-via-roma',
      name: 'Via Roma',
      category: 'via',
      x: viaRomaMatch ? viaRomaMatch.x : -95,
      z: viaRomaMatch ? viaRomaMatch.z : 85,
      subtitle: 'Direttrice storica urbana',
    },
    {
      id: 'tp-municipio',
      name: 'Municipio',
      category: 'servizio',
      x: municipioCenter.x,
      z: municipioCenter.z,
      subtitle: 'Palazzo di Città',
    },
    {
      id: 'tp-villa-comunale',
      name: 'Villa Comunale',
      category: 'monumento',
      x: villaComunaleCenter.x,
      z: villaComunaleCenter.z,
      subtitle: 'Giardini Pubblici',
    },
    {
      id: 'tp-crocifisso',
      name: 'Chiesa SS. Crocifisso',
      category: 'chiesa',
      x: crocifissoCenter.x,
      z: crocifissoCenter.z,
      subtitle: 'Chiesa storica',
    },
    {
      id: 'tp-belvedere',
      name: 'Belvedere',
      category: 'panorama',
      x: belvedereCenter.x,
      z: belvedereCenter.z,
      subtitle: 'Affaccio panoramico verso Monte Trabia',
    },
    {
      id: 'tp-panorama',
      name: 'Vista Panoramica',
      category: 'panorama',
      x: 0,
      z: 0,
      subtitle: 'Sorvolo completo su Riesi',
    },
  ];

  for (const tp of teleports) {
    if (tp.id !== 'tp-panorama') registerPoi(tp);
  }

  pois.sort((a, b) => a.name.localeCompare(b.name, 'it'));

  return {
    buildings,
    roads,
    plazas,
    pois,
    teleports,
    piazzaGaribaldiCenter,
    piazzaGaribaldiPolygon,
    sagratoChiesaMadreCenter,
    chiesaMadreCenter,
    municipioCenter,
    villaComunaleCenter,
    crocifissoCenter,
    sanGiovanniBoscoCenter,
    belvedereCenter,
  };
}
