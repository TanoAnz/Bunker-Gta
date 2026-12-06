import { RiesiOsmData } from './osm';
import { WorldPlaces } from './npcTypes';

export interface RiesiKnownPlace {
  id: string;
  name: string;
  aliases: string[];
  kind: 'piazza' | 'chiesa' | 'via' | 'parco' | 'servizio' | 'panorama' | 'negozio' | 'territorio';
  x: number;
  z: number;
  isWithinTownWalk: boolean;
  factScn: string;
  factIt: string;
}

export interface WorldDirectionResult {
  found: boolean;
  unknownLocationQuery: boolean;
  place?: RiesiKnownPlace;
  distanceMeters?: number;
  cardinalScn?: string;
  cardinalIt?: string;
  relativeScn?: string;
  relativeIt?: string;
  replyScn?: string;
  replyIt?: string;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`]/g, ' ')
    .trim();
}

export function collectVerifiedRiesiPlaces(
  osm?: RiesiOsmData | null,
  worldPlaces?: WorldPlaces | null
): RiesiKnownPlace[] {
  const pg = osm?.piazzaGaribaldiCenter ?? { x: 0, z: 0 };
  const sg = osm?.sagratoChiesaMadreCenter ?? { x: -20, z: 0 };
  const cm = osm?.chiesaMadreCenter ?? { x: -44, z: 0 };
  const mu = osm?.municipioCenter ?? { x: pg.x - 64, z: pg.z + 169 };
  const vc = osm?.villaComunaleCenter ?? { x: pg.x + 145, z: pg.z + 590 };
  const cr = osm?.crocifissoCenter ?? { x: pg.x + 134, z: pg.z - 52 };
  const sgb = osm?.sanGiovanniBoscoCenter ?? { x: pg.x + 261, z: pg.z + 536 };
  const bv = osm?.belvedereCenter ?? { x: pg.x + 390, z: pg.z + 120 };

  const list: RiesiKnownPlace[] = [
    {
      id: 'piazza-garibaldi',
      name: 'Piazza Garibaldi',
      aliases: ['piazza garibaldi', 'piazza principale', 'la piazza', 'chiazza', 'centro'],
      kind: 'piazza',
      x: pg.x,
      z: pg.z,
      isWithinTownWalk: true,
      factScn: 'È lu cori di Riesi, sempri chinu di genti davanti â Matrici.',
      factIt: 'È il cuore storico di Riesi, sempre animato davanti alla Chiesa Madre.',
    },
    {
      id: 'chiesa-madre',
      name: 'Chiesa Madre (Maria SS. della Catena)',
      aliases: [
        'chiesa madre',
        'chiesa matri',
        'matrici',
        'sagrato',
        'sagratu',
        'maria ss della catena',
        'catena',
        'duomo',
      ],
      kind: 'chiesa',
      x: cm.x,
      z: cm.z,
      isWithinTownWalk: true,
      factScn: 'Sta ô latu ovest di Chiazza Garibbaldi; ô Sagratu s’arrichiamanu l’anziani.',
      factIt: 'Si affaccia sul lato ovest di Piazza Garibaldi; sul Sagrato si ritrovano gli anziani.',
    },
    {
      id: 'municipio',
      name: 'Municipio',
      aliases: ['municipio', 'comune', 'cumuni', 'palazzo di citta'],
      kind: 'servizio',
      x: mu.x,
      z: mu.z,
      isWithinTownWalk: true,
      factScn: 'È lu Palazzu di Città, picca luntanu dâ Chiazza.',
      factIt: 'È il Palazzo di Città, poco distante dal centro.',
    },
    {
      id: 'villa-comunale',
      name: 'Villa Comunale',
      aliases: ['villa comunale', 'villa', 'giardini', 'parco', 'panchine'],
      kind: 'parco',
      x: vc.x,
      z: vc.z,
      isWithinTownWalk: true,
      factScn: 'Ddà c’è umbra, àrbuli e panchini pi ripusari tranquilli.',
      factIt: 'Lì ci sono alberi, ombra e panchine per riposarsi in tranquillità.',
    },
    {
      id: 'crocifisso',
      name: 'Chiesa SS. Crocifisso',
      aliases: ['crocifisso', 'crucifissu', 'ss crocifisso'],
      kind: 'chiesa',
      x: cr.x,
      z: cr.z,
      isWithinTownWalk: true,
      factScn: 'Na chiesa stòrica vicinu ô centru.',
      factIt: 'Una chiesa storica del centro di Riesi.',
    },
    {
      id: 'san-giovanni-bosco',
      name: 'S. Giovanni Bosco',
      aliases: ['san giovanni bosco', 's giovanni bosco', 'giovanni bosco', 'salesiani', 'oratorio'],
      kind: 'chiesa',
      x: sgb.x,
      z: sgb.z,
      isWithinTownWalk: true,
      factScn: 'È l’oratoriu salesianu unni pàssanu tempu tanti picciotti.',
      factIt: 'È l’oratorio salesiano frequentato dai ragazzi del paese.',
    },
    {
      id: 'belvedere',
      name: 'Belvedere',
      aliases: ['belvedere', 'panorama', 'terrazza', 'vista'],
      kind: 'panorama',
      x: bv.x,
      z: bv.z,
      isWithinTownWalk: true,
      factScn: 'Dû Belvederi si vìdinu li campagni cu uliveti e mènnuli finu a Munti Trabia.',
      factIt: 'Dal Belvedere si vedono le colline con uliveti e mandorli fino a Monte Trabia.',
    },
    {
      id: 'trabia-tallarita',
      name: 'Miniera di Trabia Tallarita',
      aliases: ['miniera', 'trabia', 'tallarita', 'trabia tallarita', 'zolfo', 'solfara'],
      kind: 'territorio',
      x: pg.x + 1950,
      z: pg.z - 900,
      isWithinTownWalk: false,
      factScn: 'È l’antica minera di sùrfaru tra Riesi e Summatinu, fora dû centru abbitatu.',
      factIt: 'È la storica miniera di zolfo del comprensorio tra Riesi e Sommatino, fuori dal centro abitato.',
    },
  ];

  if (osm) {
    for (const poi of osm.pois) {
      if (list.some((p) => normalizeText(p.name) === normalizeText(poi.name))) continue;
      list.push({
        id: poi.id,
        name: poi.name,
        aliases: [normalizeText(poi.name)],
        kind: poi.category === 'via' ? 'via' : poi.category === 'chiesa' ? 'chiesa' : 'servizio',
        x: poi.x,
        z: poi.z,
        isWithinTownWalk: true,
        factScn: poi.subtitle ? `${poi.name} (${poi.subtitle}).` : `${poi.name} a Riesi.`,
        factIt: poi.subtitle ? `${poi.name} (${poi.subtitle}).` : `${poi.name} a Riesi.`,
      });
    }
  } else {
    // Grounded baseline Corso & Via Roma if osm wasn't passed (e.g. unit tests)
    list.push(
      {
        id: 'corso-vittorio',
        name: 'Corso Vittorio Emanuele',
        aliases: ['corso vittorio emanuele', 'corso', 'cursu'],
        kind: 'via',
        x: 45,
        z: 140,
        isWithinTownWalk: true,
        factScn: 'È lu Cursu principali cu li butìghi e li bar.',
        factIt: 'È il corso principale del paese con negozi e bar.',
      },
      {
        id: 'via-roma',
        name: 'Via Roma',
        aliases: ['via roma'],
        kind: 'via',
        x: -95,
        z: 85,
        isWithinTownWalk: true,
        factScn: 'Na strata stòrica dû centru di Riesi.',
        factIt: 'Una delle direttrici storiche del centro di Riesi.',
      }
    );
  }

  // Deduplicate real nearby shops by kind so directions point to the closest real shopfront
  if (worldPlaces && worldPlaces.shops.length > 0) {
    for (const shop of worldPlaces.shops.slice(0, 40)) {
      const kindAlias =
        shop.kind === 'BAR'
          ? ['bar', 'caffe', 'caffetteria']
          : shop.kind === 'PANIFICIO'
          ? ['panificio', 'forno', 'furnu', 'pane']
          : shop.kind === 'FARMACIA'
          ? ['farmacia', 'medicine']
          : ['tabacchi', 'tabaccheria', 'sigarette'];
      list.push({
        id: shop.id,
        name: shop.name,
        aliases: [normalizeText(shop.name), ...kindAlias],
        kind: 'negozio',
        x: shop.x,
        z: shop.z,
        isWithinTownWalk: true,
        factScn: `È n’attivitati riali dû centru di Riesi (${shop.kind.toLowerCase()}).`,
        factIt: `È un esercizio del centro di Riesi (${shop.kind.toLowerCase()}).`,
      });
    }
  }

  // Ensure Sagrato alias points to exact sagrato
  list.push({
    id: 'sagrato-chiesa-madre',
    name: 'Sagrato Chiesa Madre',
    aliases: ['sagrato chiesa madre'],
    kind: 'piazza',
    x: sg.x,
    z: sg.z,
    isWithinTownWalk: true,
    factScn: 'Ccà davanti â Chiesa Matri si fèrmanu l’anziani a scanciari dui paroli.',
    factIt: 'Qui davanti alla Chiesa Madre si fermano gli anziani a fare due chiacchiere.',
  });

  return list;
}

function getCardinalDirection(dx: number, dz: number): { scn: string; it: string } {
  // +X = Est, -X = Ovest, -Z = Nord, +Z = Sud
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const norm = ((deg % 360) + 360) % 360;
  if (norm < 22.5 || norm >= 337.5) return { scn: 'versu Nord', it: 'verso Nord' };
  if (norm < 67.5) return { scn: 'versu Nord-Est', it: 'verso Nord-Est' };
  if (norm < 112.5) return { scn: 'versu Est', it: 'verso Est' };
  if (norm < 157.5) return { scn: 'versu Sud-Est', it: 'verso Sud-Est' };
  if (norm < 202.5) return { scn: 'versu Sud', it: 'verso Sud' };
  if (norm < 247.5) return { scn: 'versu Sud-Ovest', it: 'verso Sud-Ovest' };
  if (norm < 292.5) return { scn: 'versu Ovest', it: 'verso Ovest' };
  return { scn: 'versu Nord-Ovest', it: 'verso Nord-Ovest' };
}

function getRelativeTurn(dx: number, dz: number, npcYaw: number): { scn: string; it: string } {
  // NPC facing forward vector in worldEngine/pedestrians is (sin(yaw), cos(yaw))
  const fx = Math.sin(npcYaw);
  const fz = Math.cos(npcYaw);
  const rx = -fz; // right vector in XZ plane (+90 deg clockwise when viewing down)
  const rz = fx;
  const len = Math.hypot(dx, dz) || 1;
  const dotF = (dx * fx + dz * fz) / len;
  const dotR = (dx * rx + dz * rz) / len;

  if (dotF > 0.6) return { scn: 'drittu davanti a tia', it: 'dritto davanti a noi' };
  if (dotF < -0.6) return { scn: 'arrè li nostri spaddi', it: 'alle nostre spalle' };
  if (dotR >= 0) return { scn: 'a manu dritta', it: 'sulla destra' };
  return { scn: 'a manu manca', it: 'sulla sinistra' };
}

export function resolveRiesiPlaceOrDirection(
  query: string,
  npcX: number,
  npcZ: number,
  npcYaw: number,
  osm?: RiesiOsmData | null,
  worldPlaces?: WorldPlaces | null
): WorldDirectionResult {
  const normQ = normalizeText(query);
  const places = collectVerifiedRiesiPlaces(osm, worldPlaces);

  const isAskingLocation =
    /\b(dove|duv|unni|come arrivo|comu si va|strada per|strata pi|indica|vicino|lontano|luntanu|trova)\b/.test(
      normQ
    );

  // Score matching places (closest shop if generic shop keyword like "bar" or "panificio")
  let bestMatches: Array<{ place: RiesiKnownPlace; score: number; dist: number }> = [];

  for (const pl of places) {
    let bestAliasLen = 0;
    for (const al of pl.aliases) {
      if (al.length < 3) continue;
      if (normQ.includes(al)) {
        bestAliasLen = Math.max(bestAliasLen, al.length);
      }
    }
    if (bestAliasLen > 0) {
      const dist = Math.round(Math.hypot(pl.x - npcX, pl.z - npcZ));
      bestMatches.push({ place: pl, score: bestAliasLen, dist });
    }
  }

  if (bestMatches.length > 0) {
    // Prefer higher alias specificity, then closer distance
    bestMatches.sort((a, b) => b.score - a.score || a.dist - b.dist);
    const chosen = bestMatches[0];
    const pl = chosen.place;
    const dx = pl.x - npcX;
    const dz = pl.z - npcZ;
    const dist = Math.max(5, Math.round(chosen.dist / 5) * 5);
    const card = getCardinalDirection(dx, dz);
    const rel = getRelativeTurn(dx, dz, npcYaw);

    if (!pl.isWithinTownWalk) {
      return {
        found: true,
        unknownLocationQuery: false,
        place: pl,
        distanceMeters: dist,
        cardinalScn: card.scn,
        cardinalIt: card.it,
        relativeScn: rel.scn,
        relativeIt: rel.it,
        replyScn: `${pl.name}? ${pl.factScn} Dû paisi arresta ${card.scn}, fora caminannu ô spiertu.`,
        replyIt: `${pl.name}? ${pl.factIt} Dal paese rimane ${card.it}, fuori dal centro urbano.`,
      };
    }

    if (chosen.dist <= 28) {
      return {
        found: true,
        unknownLocationQuery: false,
        place: pl,
        distanceMeters: dist,
        cardinalScn: card.scn,
        cardinalIt: card.it,
        relativeScn: rel.scn,
        relativeIt: rel.it,
        replyScn: `Semu già ccà vicinu a ${pl.name}, a dui passi! ${pl.factScn}`,
        replyIt: `Siamo già proprio qui vicino a ${pl.name}, a due passi! ${pl.factIt}`,
      };
    }

    return {
      found: true,
      unknownLocationQuery: false,
      place: pl,
      distanceMeters: dist,
      cardinalScn: card.scn,
      cardinalIt: card.it,
      relativeScn: rel.scn,
      relativeIt: rel.it,
      replyScn: `Pi jiri a ${pl.name}, pigghia ${rel.scn} (${card.scn}), sunnu circa ${dist} metri a pedi. ${pl.factScn}`,
      replyIt: `Per arrivare a ${pl.name}, vai ${rel.it} (${card.it}), saranno circa ${dist} metri a piedi. ${pl.factIt}`,
    };
  }

  return {
    found: false,
    unknownLocationQuery: isAskingLocation,
  };
}

export function buildVerifiedWorldContextSummary(
  npcX: number,
  npcZ: number,
  npcYaw: number,
  osm?: RiesiOsmData | null,
  worldPlaces?: WorldPlaces | null
): string {
  const places = collectVerifiedRiesiPlaces(osm, worldPlaces)
    .filter((p) => p.kind !== 'negozio' || Math.hypot(p.x - npcX, p.z - npcZ) < 250)
    .slice(0, 10);

  const lines = places.map((pl) => {
    const dx = pl.x - npcX;
    const dz = pl.z - npcZ;
    const dist = Math.round(Math.hypot(dx, dz));
    const card = getCardinalDirection(dx, dz);
    const rel = getRelativeTurn(dx, dz, npcYaw);
    return `- ${pl.name}: ~${dist}m, ${card.it} (${rel.it}). ${pl.factIt}`;
  });
  return lines.join('\n');
}
