import { latLonToLocal, LocalPoint } from './geo';
import { RiesiOsmData } from './osm';

export interface RealPhotoPoint {
  id: string;
  title: string;
  description: string;
  lat: number;
  lon: number;
  x: number;
  z: number;
  thumbUrl: string;
  pageUrl: string;
  source: 'wikimedia-geosearch' | 'wikimedia-category' | 'wikipedia-it';
  sampledColor?: string;
  gpsExact: boolean;
}

const RIESI_PHOTO_CENTER = { lat: 37.2814, lon: 14.0825 };

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function stripHtmlToPlainText(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  } catch {
    return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

function cleanPhotoTitle(rawTitle: string): string {
  return rawTitle
    .replace(/^File:/i, '')
    .replace(/\.(jpe?g|png|webp|gif)$/i, '')
    .replace(/_/g, ' ')
    .trim();
}

function isUsablePhotoTitle(title: string): boolean {
  if (!/\.(jpe?g|png|webp)$/i.test(title)) return false;
  if (/stemma|gonfalone|map of comune|iss0\d\d|seengen-riesi|panorama/i.test(title) && /svg|iss0/i.test(title)) {
    return false;
  }
  if (/^File:ISS\d+/i.test(title)) return false;
  if (/^File:KAAG/i.test(title)) return false;
  return true;
}

function parseDmsOrDecimalCoord(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  const num = Number(cleaned);
  if (Number.isFinite(num) && Math.abs(num) <= 180) return num;
  const parts = cleaned.match(/[\d.]+/g);
  if (!parts || parts.length === 0) return null;
  const deg = parseFloat(parts[0]) || 0;
  const min = parseFloat(parts[1]) || 0;
  const sec = parseFloat(parts[2]) || 0;
  let val = deg + min / 60 + sec / 3600;
  if (/[SW]/i.test(cleaned)) val = -val;
  return Number.isFinite(val) ? val : null;
}

function matchLandmarkCoords(
  title: string,
  osm: RiesiOsmData,
  fallbackIndex: number
): { x: number; z: number; lat: number; lon: number } {
  const t = title.toLowerCase();
  const findPoi = (re: RegExp) => osm.pois.find((p) => re.test(p.name));

  let pt: LocalPoint | null = null;
  let lat = RIESI_PHOTO_CENTER.lat;
  let lon = RIESI_PHOTO_CENTER.lon;

  if (/catena|chiesa madre|matrice|piazza garibaldi/i.test(t)) {
    pt = /piazza/i.test(t) ? osm.piazzaGaribaldiCenter : osm.chiesaMadreCenter;
  } else if (/municipio|comune|palazzo di citt/i.test(t)) {
    pt = osm.municipioCenter;
  } else if (/don bosco|salesian/i.test(t)) {
    pt = osm.sanGiovanniBoscoCenter;
  } else if (/crocifisso/i.test(t)) {
    pt = osm.crocifissoCenter;
  } else if (/rosario/i.test(t)) {
    const p = findPoi(/rosario/i);
    pt = p ? { x: p.x, z: p.z } : { x: osm.piazzaGaribaldiCenter.x + 115, z: osm.piazzaGaribaldiCenter.z - 88 };
  } else if (/san giuseppe/i.test(t)) {
    lat = 37.283694;
    lon = 14.086369;
    pt = latLonToLocal(lat, lon);
  } else if (/waldenser|valdese/i.test(t)) {
    const p = findPoi(/valdese|evangelica/i);
    pt = p ? { x: p.x, z: p.z } : { x: osm.piazzaGaribaldiCenter.x + 185, z: osm.piazzaGaribaldiCenter.z + 110 };
  } else if (/monte degli ulivi/i.test(t)) {
    lat = 37.275308;
    lon = 14.088003;
    pt = latLonToLocal(lat, lon);
  } else if (/trabia|tallarita|miniera/i.test(t)) {
    lat = 37.2945;
    lon = 14.054;
    pt = latLonToLocal(lat, lon);
  } else if (/minatori/i.test(t)) {
    const p = findPoi(/minator|senatore|d'antona/i);
    pt = p ? { x: p.x, z: p.z } : { x: osm.piazzaGaribaldiCenter.x + 70, z: osm.piazzaGaribaldiCenter.z + 240 };
  } else if (/senatore|d'antona|antona/i.test(t)) {
    const p = findPoi(/antona/i);
    pt = p ? { x: p.x, z: p.z } : { x: osm.piazzaGaribaldiCenter.x + 170, z: osm.piazzaGaribaldiCenter.z + 45 };
  } else if (/torre|veronica|panorama|grotte/i.test(t)) {
    pt = osm.belvedereCenter;
  } else {
    const angle = (fallbackIndex * 2.39996) % (Math.PI * 2);
    const radius = 28 + (fallbackIndex % 5) * 18;
    pt = {
      x: osm.piazzaGaribaldiCenter.x + Math.cos(angle) * radius,
      z: osm.piazzaGaribaldiCenter.z + Math.sin(angle) * radius,
    };
  }

  return { x: pt.x, z: pt.z, lat, lon };
}

interface CommonsPageRaw {
  pageid?: number;
  ns?: number;
  title?: string;
  coordinates?: Array<{ lat?: number; lon?: number }>;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    extmetadata?: {
      ImageDescription?: { value?: string };
      ObjectName?: { value?: string };
      GPSLatitude?: { value?: string | number };
      GPSLongitude?: { value?: string | number };
    };
  }>;
}

interface WikiPageRaw {
  pageid?: number;
  title?: string;
  fullurl?: string;
  extract?: string;
  coordinates?: Array<{ lat?: number; lon?: number }>;
  thumbnail?: { source?: string };
}

export async function fetchRiesiRealPhotos(osm: RiesiOsmData): Promise<RealPhotoPoint[]> {
  const collected = new Map<string, RealPhotoPoint>();
  let fallbackCounter = 0;

  const registerCommonsPage = (
    page: CommonsPageRaw,
    source: RealPhotoPoint['source'],
    overrideCoord?: { lat: number; lon: number }
  ) => {
    const rawTitle = page.title || '';
    if (!isUsablePhotoTitle(rawTitle)) return;
    const info = page.imageinfo?.[0];
    const thumbUrl = isSafeHttpsUrl(info?.thumburl)
      ? info!.thumburl
      : isSafeHttpsUrl(info?.url)
      ? info!.url
      : null;
    if (!thumbUrl) return;

    const cleanTitle = cleanPhotoTitle(rawTitle);
    const dedupKey = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (collected.has(dedupKey)) return;

    const meta = info?.extmetadata;
    let lat = page.coordinates?.[0]?.lat ?? overrideCoord?.lat ?? parseDmsOrDecimalCoord(meta?.GPSLatitude?.value);
    let lon = page.coordinates?.[0]?.lon ?? overrideCoord?.lon ?? parseDmsOrDecimalCoord(meta?.GPSLongitude?.value);
    let gpsExact = typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon);

    let x: number;
    let z: number;
    if (gpsExact && lat !== null && lon !== null) {
      const local = latLonToLocal(lat, lon);
      x = local.x;
      z = local.z;
    } else {
      const matched = matchLandmarkCoords(cleanTitle, osm, fallbackCounter++);
      x = matched.x;
      z = matched.z;
      lat = matched.lat;
      lon = matched.lon;
      gpsExact = false;
    }

    const rawDesc = stripHtmlToPlainText(meta?.ImageDescription?.value || meta?.ObjectName?.value || '');
    const pageUrl = isSafeHttpsUrl(info?.descriptionurl)
      ? info!.descriptionurl!
      : `https://commons.wikimedia.org/wiki/${encodeURIComponent(rawTitle.replace(/ /g, '_'))}`;

    collected.set(dedupKey, {
      id: `cw-${page.pageid ?? dedupKey}`,
      title: cleanTitle,
      description: rawDesc.slice(0, 260) || `Fotografia reale di ${cleanTitle} (Wikimedia Commons)`,
      lat: lat!,
      lon: lon!,
      x,
      z,
      thumbUrl,
      pageUrl,
      source,
      gpsExact,
    });
  };

  // 1) Wikimedia Commons Geosearch around 37.2814° N, 14.0825° E (both exact 2km and 6km territory)
  const geosearchTasks = [
    'https://commons.wikimedia.org/w/api.php?action=query&list=geosearch&gscoord=37.2814|14.0825&gsradius=2000&gslimit=50&format=json&origin=*',
    'https://commons.wikimedia.org/w/api.php?action=query&list=geosearch&gscoord=37.2814|14.0825&gsradius=6000&gslimit=50&gsnamespace=6&format=json&origin=*',
  ];

  await Promise.allSettled(
    geosearchTasks.map(async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) return;
      const data = (await res.json()) as {
        query?: { geosearch?: Array<{ pageid: number; ns: number; title: string; lat: number; lon: number }> };
      };
      const items = data?.query?.geosearch || [];
      if (items.length === 0) return;

      const fileIds = items.filter((it) => it.ns === 6).map((it) => it.pageid);
      if (fileIds.length > 0) {
        const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&pageids=${fileIds
          .slice(0, 40)
          .join('|')}&prop=coordinates|imageinfo&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*`;
        const ir = await fetch(infoUrl, { signal: AbortSignal.timeout(9000) });
        if (ir.ok) {
          const idata = (await ir.json()) as { query?: { pages?: Record<string, CommonsPageRaw> } };
          const geoById = new Map(items.map((it) => [it.pageid, { lat: it.lat, lon: it.lon }]));
          for (const page of Object.values(idata?.query?.pages || {})) {
            registerCommonsPage(page, 'wikimedia-geosearch', page.pageid ? geoById.get(page.pageid) : undefined);
          }
        }
      }
    })
  );

  // 2) Wikimedia Commons Riesi architectural categories (Chiesa Madre, San Giuseppe, Monte degli Ulivi, Miniera Trabia)
  const categories: Array<{ title: string; fallbackCoord?: { lat: number; lon: number } }> = [
    { title: 'Category:Santa_Maria_della_Catena_(Riesi)', fallbackCoord: { lat: 37.284364, lon: 14.082392 } },
    { title: 'Category:Churches_in_Riesi' },
    { title: 'Category:San_Giuseppe_(Riesi)', fallbackCoord: { lat: 37.283694, lon: 14.086369 } },
    { title: 'Category:Riesi' },
    { title: 'Category:Monte_degli_Ulivi_(Riesi)', fallbackCoord: { lat: 37.275308, lon: 14.088003 } },
    { title: 'Category:Miniera_Trabia_Tallarita', fallbackCoord: { lat: 37.299334, lon: 14.03559 } },
  ];

  await Promise.allSettled(
    categories.map(async (cat) => {
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=${encodeURIComponent(
        cat.title
      )}&gcmtype=file&gcmlimit=25&prop=coordinates|imageinfo&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*`;
      const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) return;
      const data = (await res.json()) as { query?: { pages?: Record<string, CommonsPageRaw> } };
      for (const page of Object.values(data?.query?.pages || {})) {
        registerCommonsPage(page, 'wikimedia-category', cat.fallbackCoord);
      }
    })
  );

  // 3) Italian Wikipedia geosearch + Riesi article photos/descriptions
  const wpExtractMap = new Map<string, string>();
  try {
    const wpGeoUrl =
      'https://it.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=37.2814|14.0825&gsradius=2500&gslimit=25&format=json&origin=*';
    const wpRes = await fetch(wpGeoUrl, { signal: AbortSignal.timeout(7500) });
    if (wpRes.ok) {
      const wpGeo = (await wpRes.json()) as {
        query?: { geosearch?: Array<{ pageid: number; title: string; lat: number; lon: number }> };
      };
      const geoList = wpGeo?.query?.geosearch || [];
      if (geoList.length > 0) {
        const pIds = geoList.slice(0, 20).map((g) => g.pageid).join('|');
        const detailUrl = `https://it.wikipedia.org/w/api.php?action=query&pageids=${pIds}&prop=coordinates|pageimages|extracts|info&piprop=thumbnail&pithumbsize=640&exintro=1&explaintext=1&exsentences=3&inprop=url&format=json&origin=*`;
        const dr = await fetch(detailUrl, { signal: AbortSignal.timeout(7500) });
        if (dr.ok) {
          const dd = (await dr.json()) as { query?: { pages?: Record<string, WikiPageRaw> } };
          for (const p of Object.values(dd?.query?.pages || {})) {
            if (!p.title) continue;
            if (p.extract) wpExtractMap.set(p.title.toLowerCase(), p.extract.trim());
            if (isSafeHttpsUrl(p.thumbnail?.source) && p.coordinates?.[0]) {
              const coord = p.coordinates[0];
              if (typeof coord.lat === 'number' && typeof coord.lon === 'number') {
                const local = latLonToLocal(coord.lat, coord.lon);
                const key = `wp-${p.pageid}`;
                if (!collected.has(key)) {
                  collected.set(key, {
                    id: key,
                    title: p.title,
                    description: (p.extract || '').slice(0, 260) || `${p.title} (Wikipedia Italia)`,
                    lat: coord.lat,
                    lon: coord.lon,
                    x: local.x,
                    z: local.z,
                    thumbUrl: p.thumbnail!.source!,
                    pageUrl: isSafeHttpsUrl(p.fullurl)
                      ? p.fullurl!
                      : `https://it.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
                    source: 'wikipedia-it',
                    gpsExact: true,
                  });
                }
              }
            }
          }
        }
      }
    }
  } catch {
    // Fall back to direct Riesi article metadata below
  }

  // Fallback & enrichment from Italian Wikipedia "Riesi" article images & summary
  try {
    const wpRiesiUrl =
      'https://it.wikipedia.org/w/api.php?action=query&titles=Riesi&prop=extracts|info&exintro=1&explaintext=1&exsentences=3&inprop=url&format=json&origin=*';
    const wpImgUrl =
      'https://it.wikipedia.org/w/api.php?action=query&titles=Riesi&generator=images&gimlimit=35&prop=imageinfo|coordinates&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*';
    const [rSummary, rImgs] = await Promise.all([
      fetch(wpRiesiUrl, { signal: AbortSignal.timeout(7500) }),
      fetch(wpImgUrl, { signal: AbortSignal.timeout(7500) }),
    ]);

    let riesiExtract = '';
    if (rSummary.ok) {
      const sd = (await rSummary.json()) as { query?: { pages?: Record<string, WikiPageRaw> } };
      const firstPage = Object.values(sd?.query?.pages || {})[0];
      if (firstPage?.extract) riesiExtract = firstPage.extract.trim();
    }

    if (rImgs.ok) {
      const idata = (await rImgs.json()) as { query?: { pages?: Record<string, CommonsPageRaw> } };
      for (const page of Object.values(idata?.query?.pages || {})) {
        registerCommonsPage(page, 'wikipedia-it');
      }
    }

    if (riesiExtract) {
      collected.forEach((pt) => {
        if (pt.source === 'wikipedia-it' && pt.description.startsWith('Fotografia reale')) {
          pt.description = riesiExtract.slice(0, 240);
        }
      });
    }
  } catch {
    // Non-fatal if Wikipedia is slow
  }

  // Keep points within 5km of Riesi center so countryside markers stay relevant
  return Array.from(collected.values())
    .filter((p) => Math.hypot(p.x, p.z) < 5200)
    .slice(0, 42);
}

/**
 * Loads a photo into a hidden <canvas> and computes its dominant architectural plaster/stone tint,
 * ignoring blue sky, bright white sky/clouds, and deep shadows.
 */
export function sampleDominantFacadeColor(imageUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (!isSafeHttpsUrl(imageUrl)) {
      resolve(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 7000);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let totalW = 0;

        for (let y = 0; y < size; y++) {
          // Lower 75% of photo is much richer in buildings/ground than sky
          const yWeight = y < size * 0.25 ? 0.55 : 1.15;
          for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            if (a < 200) continue;

            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;

            // Skip deep black shadows and blown-out white sky/clouds
            if (lum < 42 || (r > 234 && g > 234 && b > 234)) continue;

            // Skip blue/cyan sky pixels
            if (b > r + 14 && b > g + 4) continue;
            if (b > 150 && b >= r && b >= g && maxC - minC > 12) continue;

            // Down-weight strong green foliage
            const isGreenFoliage = g > r + 18 && g > b + 15;
            if (isGreenFoliage) continue;

            // Favor Sicilian warm stone/ochre/cream/terracotta masonry tones
            const warmth = r >= g && g >= b - 10 ? 1.45 : 1.0;
            const w = yWeight * warmth;
            sumR += r * w;
            sumG += g * w;
            sumB += b * w;
            totalW += w;
          }
        }

        if (totalW < 20) {
          resolve(null);
          return;
        }

        // Normalize into natural luminous architectural tint so vertex color blends gracefully with plaster PBR texture
        let avgR = sumR / totalW;
        let avgG = sumG / totalW;
        let avgB = sumB / totalW;
        const avgLum = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
        const targetLum = Math.max(175, Math.min(228, avgLum * 1.15));
        const boost = avgLum > 1 ? targetLum / avgLum : 1;
        avgR = Math.max(115, Math.min(248, Math.round(avgR * boost)));
        avgG = Math.max(105, Math.min(244, Math.round(avgG * boost)));
        avgB = Math.max(92, Math.min(238, Math.round(avgB * boost)));

        const hex = `#${avgR.toString(16).padStart(2, '0')}${avgG.toString(16).padStart(2, '0')}${avgB
          .toString(16)
          .padStart(2, '0')}`;
        resolve(hex);
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = imageUrl;
  });
}
