import { latLonToLocal, LocalPoint, RIESI_CENTER } from './geo';

export type BuildingStyle =
  | 'chiesa-madre'
  | 'church'
  | 'municipio'
  | 'plaster-white'
  | 'plaster-cream'
  | 'plaster-ochre'
  | 'plaster-tufo'
  | 'raw-concrete';

export type RoofShape = 'pitched' | 'flat';

export type BuildingArchetype =
  | 'palazzo-storico'
  | 'casa-vicolo'
  | 'chiesa-monumento'
  | 'bar-negozio'
  | 'cemento-tufo';

export interface BuildingOverride {
  archetype?: BuildingArchetype;
  levels?: number;
  customColor?: string;
}

export type ShopSignKind =
  | 'BAR'
  | 'CAFFÈ'
  | 'RISTORANTE'
  | 'PANIFICIO'
  | 'FARMACIA'
  | 'BANCA'
  | 'SCUOLA'
  | 'TABACCHI'
  | 'NEGOZIO';

export interface BuildingFootprint {
  id: number;
  points: LocalPoint[];
  height: number;
  levels: number;
  style: BuildingStyle;
  archetype: BuildingArchetype;
  roofShape: RoofShape;
  roofColor?: string;
  customColor?: string;
  area: number;
  isHistoricCore: boolean;
  isNarrowAlley: boolean;
  hasBalconies: boolean;
  isCommercialGround: boolean;
  commercialKind?: ShopSignKind;
  hasDehors?: boolean;
  name?: string;
  center: LocalPoint;
}

export type RoadClass =
  | 'corso'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'pedestrian'
  | 'footway'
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

export interface CommercialPoi {
  id: string;
  name: string;
  kind: ShopSignKind;
  hasDehors: boolean;
  x: number;
  z: number;
  attachedToBuildingId?: number;
}

export interface ExtraChurchSite {
  id: string;
  name: string;
  x: number;
  z: number;
}

export interface PointOfInterest {
  id: string;
  name: string;
  category: 'piazza' | 'via' | 'chiesa' | 'monumento' | 'servizio' | 'negozio' | 'panorama';
  x: number;
  z: number;
  subtitle?: string;
}

export interface WikimediaPhoto {
  pageId: number;
  title: string;
  lat: number;
  lon: number;
  x: number;
  z: number;
  thumbUrl: string;
  pageUrl: string;
  description?: string;
}

export interface RiesiOsmData {
  buildings: BuildingFootprint[];
  roads: RoadPolyline[];
  plazas: PlazaPolygon[];
  pois: PointOfInterest[];
  teleports: PointOfInterest[];
  commercialPois: CommercialPoi[];
  extraChurches: ExtraChurchSite[];
  osmTrees: LocalPoint[];
  osmLamps: LocalPoint[];
  osmBenches: LocalPoint[];
  freePoiCount: number;
  piazzaGaribaldiCenter: LocalPoint;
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
  'https://lz4.overpass-api.de/api/interpreter',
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

function sanitizeCssColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim();
  if (/^#[0-9a-fA-F]{3,6}$/.test(v)) return v;
  const named: Record<string, string> = {
    white: '#f2ece2',
    cream: '#e8dbc6',
    beige: '#dfd1b9',
    yellow: '#e2c27d',
    ochre: '#d4ab6a',
    brown: '#9c7858',
    grey: '#9b968d',
    gray: '#9b968d',
    red: '#b5634b',
    orange: '#cf8253',
  };
  return named[v.toLowerCase()];
}

function classifyCommercialTags(
  tags: Record<string, string>
): { kind: ShopSignKind; hasDehors: boolean } | null {
  const shop = (tags.shop || '').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();
  const name = (tags.name || '').toLowerCase();

  if (amenity === 'cafe' || /caff[eè]|pasticceria|gelateria/.test(name)) {
    return { kind: 'CAFFÈ', hasDehors: true };
  }
  if (amenity === 'bar' || amenity === 'pub' || /\bbar\b|lounge|birreria/.test(name)) {
    return { kind: 'BAR', hasDehors: true };
  }
  if (
    amenity === 'restaurant' ||
    amenity === 'fast_food' ||
    amenity === 'ice_cream' ||
    /ristorante|trattoria|pizzeria|osteria|tavola\s+calda/.test(name)
  ) {
    return { kind: 'RISTORANTE', hasDehors: true };
  }
  if (amenity === 'pharmacy' || shop === 'chemist' || /farmacia/.test(name)) {
    return { kind: 'FARMACIA', hasDehors: false };
  }
  if (shop === 'bakery' || shop === 'pastry' || /panificio|forno|panetteria/.test(name)) {
    return { kind: 'PANIFICIO', hasDehors: false };
  }
  if (amenity === 'bank' || /banca|credito|unicredit|intesa|monte\s+dei\s+paschi|bcc/.test(name)) {
    return { kind: 'BANCA', hasDehors: false };
  }
  if (
    amenity === 'school' ||
    amenity === 'kindergarten' ||
    tags.building === 'school' ||
    /scuola|istituto|liceo|plesso|asilo/.test(name)
  ) {
    return { kind: 'SCUOLA', hasDehors: false };
  }
  if (shop === 'tobacco' || shop === 'newsagent' || /tabacchi|ricevitoria|edicola/.test(name)) {
    return { kind: 'TABACCHI', hasDehors: false };
  }
  if (shop || amenity === 'post_office') {
    return { kind: 'NEGOZIO', hasDehors: false };
  }
  return null;
}

function classifyBuildingAuto(
  tags: Record<string, string>,
  center: LocalPoint,
  area: number,
  nearMainCorridor: boolean,
  id: number
): {
  height: number;
  levels: number;
  style: BuildingStyle;
  archetype: BuildingArchetype;
  roofShape: RoofShape;
  roofColor?: string;
  customColor?: string;
  isHistoricCore: boolean;
  isNarrowAlley: boolean;
} {
  const distFromCenter = Math.hypot(center.x, center.z);
  const isHistoricCore = distFromCenter < 540;
  const isNarrowAlley = isHistoricCore && !nearMainCorridor && area < 165;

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
    (isChurch && distFromCenter < 130 && center.x > -20 && center.z < 35);

  const commercialTag = classifyCommercialTags(tags);

  let style: BuildingStyle;
  let archetype: BuildingArchetype;
  let roofShape: RoofShape = 'pitched';

  if (isMunicipio) {
    style = 'municipio';
    archetype = 'chiesa-monumento';
  } else if (isChiesaMadreName) {
    style = 'chiesa-madre';
    archetype = 'chiesa-monumento';
  } else if (isChurch) {
    style = 'church';
    archetype = 'chiesa-monumento';
  } else if (nearMainCorridor) {
    // Zone 1: Piazza Garibaldi & Corso Vittorio Emanuele historic palazzi (2-3 floors, warm plaster, coppi roof)
    archetype = commercialTag ? 'bar-negozio' : 'palazzo-storico';
    if (rand < 0.25) style = 'plaster-white';
    else if (rand < 0.62) style = 'plaster-cream';
    else style = 'plaster-ochre';
    roofShape = 'pitched';
  } else if (isHistoricCore) {
    // Zone 2: Narrow alleys & traditional core (1-2 floors, weathered plaster or stone/tufo)
    archetype = commercialTag ? 'bar-negozio' : isNarrowAlley ? 'casa-vicolo' : 'palazzo-storico';
    if (isNarrowAlley) {
      if (rand < 0.36) style = 'plaster-tufo';
      else if (rand < 0.68) style = 'plaster-ochre';
      else if (rand < 0.88) style = 'plaster-cream';
      else style = 'plaster-white';
    } else {
      if (rand < 0.24) style = 'plaster-white';
      else if (rand < 0.54) style = 'plaster-cream';
      else if (rand < 0.78) style = 'plaster-ochre';
      else if (rand < 0.92) style = 'plaster-tufo';
      else style = 'raw-concrete';
    }
    roofShape = style === 'raw-concrete' ? 'flat' : 'pitched';
  } else {
    // Zone 3: Outer streets (alternation between plastered apartments and raw Sicilian concrete/tufo with flat terraces)
    if (rand < 0.34) {
      style = 'raw-concrete';
      archetype = 'cemento-tufo';
      roofShape = 'flat';
    } else if (rand < 0.52) {
      style = 'plaster-tufo';
      archetype = 'cemento-tufo';
      roofShape = rand < 0.44 ? 'flat' : 'pitched';
    } else if (rand < 0.72) {
      style = 'plaster-white';
      archetype = commercialTag ? 'bar-negozio' : 'palazzo-storico';
      roofShape = rand < 0.62 ? 'flat' : 'pitched';
    } else if (rand < 0.88) {
      style = 'plaster-cream';
      archetype = commercialTag ? 'bar-negozio' : 'palazzo-storico';
      roofShape = 'pitched';
    } else {
      style = 'plaster-ochre';
      archetype = 'palazzo-storico';
      roofShape = 'pitched';
    }
  }

  // Respect explicit OSM roof:shape tag if present
  const osmRoofShape = (tags['roof:shape'] || '').toLowerCase();
  if (osmRoofShape === 'flat') roofShape = 'flat';
  else if (/^(gabled|hipped|pyramidal|half-hipped|skillion)$/.test(osmRoofShape)) roofShape = 'pitched';

  const customColor = sanitizeCssColor(tags['building:colour']);
  const roofColor = sanitizeCssColor(tags['roof:colour']);

  let levels = 0;
  if (tags['building:levels']) {
    const parsed = parseFloat(tags['building:levels']);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 25) levels = Math.round(parsed);
  }

  let explicitHeight = 0;
  const hRaw = tags.height || tags['building:height'];
  if (hRaw) {
    const parsed = parseFloat(hRaw.replace(/[^\d.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 1.5 && parsed < 90) explicitHeight = parsed;
  }

  if (style === 'chiesa-madre') {
    return {
      height: Math.max(explicitHeight, 18.0),
      levels: 4,
      style,
      archetype,
      roofShape: 'pitched',
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley: false,
    };
  }
  if (style === 'municipio') {
    return {
      height: Math.max(explicitHeight, 13.5),
      levels: 3,
      style,
      archetype,
      roofShape: 'pitched',
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley: false,
    };
  }
  if (style === 'church') {
    return {
      height: Math.max(explicitHeight, 14.0 + rand * 3.0),
      levels: 3,
      style,
      archetype,
      roofShape: 'pitched',
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley: false,
    };
  }

  if (explicitHeight > 0) {
    return {
      height: explicitHeight,
      levels: levels || Math.max(1, Math.round(explicitHeight / 3.2)),
      style,
      archetype,
      roofShape,
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley,
    };
  }
  if (levels > 0) {
    return {
      height: levels * (isHistoricCore ? 3.25 : 3.05) + 0.5,
      levels,
      style,
      archetype,
      roofShape,
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley,
    };
  }

  if (nearMainCorridor) {
    const lv = rand < 0.45 ? 2 : 3;
    return {
      height: lv * 3.3 + 0.65 + rand * 0.55,
      levels: lv,
      style,
      archetype,
      roofShape,
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley: false,
    };
  }

  if (isHistoricCore) {
    const lv = isNarrowAlley ? (rand < 0.48 ? 1 : 2) : rand < 0.3 ? 1 : rand < 0.7 ? 2 : 3;
    return {
      height: lv * 3.2 + 0.55 + rand * 0.65,
      levels: lv,
      style,
      archetype,
      roofShape,
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley,
    };
  }

  const lv = distFromCenter > 950 ? (rand < 0.55 ? 1 : 2) : rand < 0.42 ? 2 : 3;
  return {
    height: lv * 3.05 + 0.5 + rand * 0.6,
    levels: lv,
    style,
    archetype,
    roofShape,
    roofColor,
    customColor,
    isHistoricCore,
    isNarrowAlley,
  };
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
      return { roadClass: 'footway', width: 3.0, isMainAxis: false };
    case 'service':
    case 'track':
      return { roadClass: 'service', width: 4.0, isMainAxis: false };
    default:
      return { roadClass: 'residential', width: 5.5, isMainAxis: false };
  }
}

export async function fetchWikimediaRiesiPhotos(): Promise<WikimediaPhoto[]> {
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch` +
      `&ggscoord=${RIESI_CENTER.lat}|${RIESI_CENTER.lon}&ggsradius=2500&ggslimit=40&ggsnamespace=6` +
      `&prop=coordinates|imageinfo&iiprop=url|extmetadata&iiurlwidth=480&format=json&origin=*`;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(url, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            pageid: number;
            title: string;
            coordinates?: Array<{ lat: number; lon: number }>;
            imageinfo?: Array<{
              thumburl?: string;
              url?: string;
              descriptionurl?: string;
              extmetadata?: { ImageDescription?: { value?: string } };
            }>;
          }
        >;
      };
    };
    const pages = data.query?.pages;
    if (!pages) return [];

    const out: WikimediaPhoto[] = [];
    for (const key of Object.keys(pages)) {
      const p = pages[key];
      const coord = p.coordinates?.[0];
      const info = p.imageinfo?.[0];
      const thumb = info?.thumburl || info?.url;
      if (!coord || !thumb) continue;
      if (!/\.(jpe?g|png|webp)$/i.test(p.title)) continue;
      const loc = latLonToLocal(coord.lat, coord.lon);
      const cleanTitle = p.title
        .replace(/^File:/i, '')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/_/g, ' ');
      const rawDesc = info.extmetadata?.ImageDescription?.value || '';
      const cleanDesc = rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
      out.push({
        pageId: p.pageid,
        title: cleanTitle,
        lat: coord.lat,
        lon: coord.lon,
        x: loc.x,
        z: loc.z,
        thumbUrl: thumb,
        pageUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}`,
        description: cleanDesc || undefined,
      });
    }
    return out;
  } catch {
    return [];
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
  node["highway"="street_lamp"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["amenity"="bench"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["place"="square"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["leisure"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["landuse"="grass"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["amenity"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["amenity"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["shop"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["shop"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["leisure"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["natural"="tree"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["historic"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  way["historic"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["tourism"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
  node["place"](around:${radius},${RIESI_CENTER.lat},${RIESI_CENTER.lon});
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
          ? 'Estrazione automatica tag architettonici, attività e strade da Overpass API...'
          : `Server lento: fallback su mirror Overpass gratuito (${i + 1}/${OVERPASS_ENDPOINTS.length})...`
      );
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 22000);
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

  onStatus?.('Assegnazione automatica stile riesino, attività al piano terra e rilievo 3D...');

  const nodeMap = new Map<number, OsmNode>();
  const wayMap = new Map<number, OsmWay>();
  const ways: OsmWay[] = [];
  const relations: OsmRelation[] = [];
  const taggedNodes: OsmNode[] = [];
  const osmTrees: LocalPoint[] = [];
  const osmLamps: LocalPoint[] = [];
  const osmBenches: LocalPoint[] = [];

  for (const el of json.elements) {
    if (el.type === 'node') {
      nodeMap.set(el.id, el);
      const tags = el.tags;
      if (tags) {
        if (tags.natural === 'tree') {
          osmTrees.push(latLonToLocal(el.lat, el.lon));
        }
        if (tags.highway === 'street_lamp') {
          osmLamps.push(latLonToLocal(el.lat, el.lon));
        }
        if (tags.amenity === 'bench') {
          osmBenches.push(latLonToLocal(el.lat, el.lon));
        }
        if (tags.name || tags.amenity || tags.shop || tags.leisure || tags.historic || tags.tourism) {
          taggedNodes.push(el);
        }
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

    const isParkWay =
      tags.leisure === 'park' ||
      tags.leisure === 'garden' ||
      tags.leisure === 'playground' ||
      tags.landuse === 'grass';
    const isSquareWay = tags.place === 'square' || tags.amenity === 'marketplace';

    if (isSquareWay || isParkWay) {
      const pts = resolveWayPoints(w.nodes);
      if (pts.length >= 3) {
        const center = computeCentroid(pts);
        const isPiazzaGaribaldi =
          /garibaldi/i.test(tags.name || '') || Math.hypot(center.x, center.z) < 65;
        const kind: PlazaPolygon['kind'] = isSquareWay
          ? isPiazzaGaribaldi
            ? 'piazza'
            : 'square'
          : 'park';
        plazas.push({ id: w.id, points: pts, kind, name: tags.name, center });
        if (tags.name) {
          registerPoi({
            id: `p-${w.id}`,
            name: tags.name,
            category: kind === 'park' ? 'monumento' : 'piazza',
            x: center.x,
            z: center.z,
            subtitle: kind === 'park' ? 'Area verde pubblica' : 'Piazza storica',
          });
        }
      }
    }
  }

  const buildings: BuildingFootprint[] = [];
  const seenBuildingWayIds = new Set<number>();
  const commercialPois: CommercialPoi[] = [];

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
    const area = polygonAreaApprox(pts);
    const nearCorso = isNearMainAxis(center);
    const classified = classifyBuildingAuto(tags, center, area, nearCorso, id);
    const {
      height,
      levels,
      style,
      archetype,
      roofShape,
      roofColor,
      customColor,
      isHistoricCore,
      isNarrowAlley,
    } = classified;

    const hasBalconies =
      style !== 'chiesa-madre' &&
      style !== 'church' &&
      style !== 'municipio' &&
      levels >= 2 &&
      (nearCorso || isHistoricCore);

    const commercialTag = classifyCommercialTags(tags);
    const isSpecial = style === 'chiesa-madre' || style === 'church' || style === 'municipio';
    const isCommercialGround = !isSpecial && (Boolean(commercialTag) || nearCorso);

    buildings.push({
      id,
      points: pts,
      height,
      levels,
      style,
      archetype,
      roofShape,
      roofColor,
      customColor,
      area,
      isHistoricCore,
      isNarrowAlley,
      hasBalconies,
      isCommercialGround,
      commercialKind: commercialTag?.kind,
      hasDehors: commercialTag?.hasDehors,
      name: tags.name,
      center,
    });

    if (commercialTag && !isSpecial) {
      commercialPois.push({
        id: `cb-${id}`,
        name: tags.name || commercialTag.kind,
        kind: commercialTag.kind,
        hasDehors: commercialTag.hasDehors,
        x: center.x,
        z: center.z,
        attachedToBuildingId: id,
      });
    }

    if (tags.name) {
      registerPoi({
        id: `b-${id}`,
        name: tags.name,
        category:
          style === 'chiesa-madre' || style === 'church'
            ? 'chiesa'
            : style === 'municipio'
            ? 'servizio'
            : commercialTag
            ? 'negozio'
            : 'monumento',
        x: center.x,
        z: center.z,
        subtitle:
          style === 'chiesa-madre'
            ? 'Chiesa Madre · Maria SS. della Catena'
            : style === 'municipio'
            ? 'Palazzo di Città'
            : style === 'church'
            ? 'Chiesa storica'
            : commercialTag
            ? commercialTag.kind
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
      .sort((a, b) => b.area - a.area);
    if (nearChurches.length > 0) {
      nearChurches[0].style = 'chiesa-madre';
      nearChurches[0].height = Math.max(nearChurches[0].height, 18);
      chiesaMadre = nearChurches[0];
    }
  }

  const rawWorshipNodes: Array<{ id: string; name: string; x: number; z: number }> = [];

  for (const n of taggedNodes) {
    const tags = n.tags || {};
    const p = latLonToLocal(n.lat, n.lon);

    const commercial = classifyCommercialTags(tags);
    if (commercial) {
      let nearestB: BuildingFootprint | undefined;
      let bestD2 = 18 * 18;
      for (const b of buildings) {
        if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
        const d2 = (b.center.x - p.x) ** 2 + (b.center.z - p.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          nearestB = b;
        }
      }
      if (nearestB && !nearestB.commercialKind) {
        nearestB.isCommercialGround = true;
        nearestB.commercialKind = commercial.kind;
        nearestB.hasDehors = commercial.hasDehors;
        nearestB.archetype = 'bar-negozio';
      }
      commercialPois.push({
        id: `cn-${n.id}`,
        name: tags.name || commercial.kind,
        kind: commercial.kind,
        hasDehors: commercial.hasDehors,
        x: p.x,
        z: p.z,
        attachedToBuildingId: nearestB?.id,
      });
    }

    if (tags.amenity === 'place_of_worship') {
      rawWorshipNodes.push({
        id: `wn-${n.id}`,
        name: tags.name || 'Chiesa',
        x: p.x,
        z: p.z,
      });
    }

    if (!tags.name) continue;
    let cat: PointOfInterest['category'] = 'servizio';
    if (tags.amenity === 'place_of_worship') cat = 'chiesa';
    else if (commercial) cat = 'negozio';
    else if (tags.historic || tags.tourism || tags.leisure) cat = 'monumento';
    else if (tags.place === 'square' || /piazza/i.test(tags.name)) cat = 'piazza';

    registerPoi({
      id: `n-${n.id}`,
      name: tags.name,
      category: cat,
      x: p.x,
      z: p.z,
      subtitle:
        tags.shop ||
        tags.amenity ||
        tags.leisure ||
        tags.historic ||
        tags.tourism ||
        'Punto di interesse',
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

  const piazzaGaribaldiCenter: LocalPoint = piazzaMatch
    ? { x: piazzaMatch.x, z: piazzaMatch.z }
    : { x: 0, z: 0 };

  const chiesaMadreCenter: LocalPoint = chiesaMadre
    ? chiesaMadre.center
    : { x: piazzaGaribaldiCenter.x + 26, z: piazzaGaribaldiCenter.z - 28 };

  const municipioCenter: LocalPoint = municipioMatch
    ? { x: municipioMatch.x, z: municipioMatch.z }
    : { x: piazzaGaribaldiCenter.x - 32, z: piazzaGaribaldiCenter.z - 12 };

  const villaComunaleCenter: LocalPoint = villaMatch
    ? { x: villaMatch.x, z: villaMatch.z }
    : { x: piazzaGaribaldiCenter.x + 175, z: piazzaGaribaldiCenter.z + 150 };

  const crocifissoCenter: LocalPoint = crocifissoMatch
    ? { x: crocifissoMatch.x, z: crocifissoMatch.z }
    : { x: piazzaGaribaldiCenter.x - 190, z: piazzaGaribaldiCenter.z - 110 };

  const sanGiovanniBoscoCenter: LocalPoint = sanGiovanniMatch
    ? { x: sanGiovanniMatch.x, z: sanGiovanniMatch.z }
    : { x: piazzaGaribaldiCenter.x + 265, z: piazzaGaribaldiCenter.z + 245 };

  const belvedereCenter: LocalPoint = {
    x: piazzaGaribaldiCenter.x + 390,
    z: piazzaGaribaldiCenter.z - 80,
  };

  const mainChurchCenters = [chiesaMadreCenter, crocifissoCenter, sanGiovanniBoscoCenter];
  const isNearMainChurch = (x: number, z: number) =>
    mainChurchCenters.some((c) => Math.hypot(c.x - x, c.z - z) < 38);

  const extraChurches: ExtraChurchSite[] = [];
  for (const b of buildings) {
    if (b.style === 'church' && !isNearMainChurch(b.center.x, b.center.z)) {
      if (!extraChurches.some((e) => Math.hypot(e.x - b.center.x, e.z - b.center.z) < 30)) {
        extraChurches.push({
          id: `ec-b-${b.id}`,
          name: b.name || 'Chiesa di Riesi',
          x: b.center.x,
          z: b.center.z,
        });
      }
    }
  }
  for (const wn of rawWorshipNodes) {
    if (
      !isNearMainChurch(wn.x, wn.z) &&
      !extraChurches.some((e) => Math.hypot(e.x - wn.x, e.z - wn.z) < 30)
    ) {
      extraChurches.push(wn);
    }
  }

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
      id: 'tp-corso-vittorio',
      name: 'Corso Vittorio Emanuele',
      category: 'via',
      x: corsoMatch ? corsoMatch.x : 45,
      z: corsoMatch ? corsoMatch.z : -110,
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

  const freePoiCount =
    pois.length +
    commercialPois.length +
    osmTrees.length +
    osmLamps.length +
    osmBenches.length;

  return {
    buildings,
    roads,
    plazas,
    pois,
    teleports,
    commercialPois,
    extraChurches,
    osmTrees,
    osmLamps,
    osmBenches,
    freePoiCount,
    piazzaGaribaldiCenter,
    chiesaMadreCenter,
    municipioCenter,
    villaComunaleCenter,
    crocifissoCenter,
    sanGiovanniBoscoCenter,
    belvedereCenter,
  };
}
