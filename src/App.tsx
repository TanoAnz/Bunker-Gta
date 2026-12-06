import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  CloudFog,
  Compass,
  Download,
  ExternalLink,
  Eye,
  Footprints,
  MapPin,
  Pencil,
  RotateCcw,
  Search,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { fetchRiesiTerrain, latLonToLocal, TerrainModel } from './riesi/geo';
import {
  BuildingArchetype,
  BuildingFootprint,
  BuildingOverride,
  fetchRiesiOsmData,
  fetchWikimediaRiesiPhotos,
  PointOfInterest,
  RiesiOsmData,
  WikimediaPhoto,
} from './riesi/osm';
import { buildStandaloneRiesiHtml } from './riesi/standaloneHtml';
import { ExploreMode, RiesiWorldEngine, TelemetrySnapshot } from './riesi/worldEngine';

const OVERRIDES_STORAGE_KEY = 'riesi_building_overrides_v1';

const ARCHETYPE_OPTIONS: Array<{ value: BuildingArchetype; label: string }> = [
  { value: 'palazzo-storico', label: 'Palazzo Storico' },
  { value: 'casa-vicolo', label: 'Casa Vicolo' },
  { value: 'chiesa-monumento', label: 'Chiesa / Monumento' },
  { value: 'bar-negozio', label: 'Bar / Negozio P.T.' },
  { value: 'cemento-tufo', label: 'Cemento / Tufo' },
];

const FACADE_SWATCHES = [
  { color: '#f2ece2', name: 'Bianco calce' },
  { color: '#e8dbc6', name: 'Crema siciliano' },
  { color: '#d9b578', name: 'Ocra caldo' },
  { color: '#c89a66', name: 'Tufo dorato' },
  { color: '#c67d63', name: 'Terracotta chiara' },
  { color: '#9c968d', name: 'Cemento grezzo' },
];

function loadSavedOverrides(): Record<number, BuildingOverride> {
  try {
    const raw = window.localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<number, BuildingOverride> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (!Number.isFinite(id) || !v || typeof v !== 'object') continue;
      const item = v as BuildingOverride;
      const entry: BuildingOverride = {};
      if (item.archetype && ARCHETYPE_OPTIONS.some((a) => a.value === item.archetype)) {
        entry.archetype = item.archetype;
      }
      if (typeof item.levels === 'number' && item.levels >= 1 && item.levels <= 4) {
        entry.levels = Math.round(item.levels);
      }
      if (typeof item.customColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.customColor)) {
        entry.customColor = item.customColor;
      }
      if (Object.keys(entry).length > 0) clean[id] = entry;
    }
    return clean;
  } catch {
    return {};
  }
}

function formatSunHour(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RiesiWorldEngine | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState(
    'Inizializzazione coordinate Piazza Garibaldi / Chiesa Madre (37.2844° N, 14.0828° E)...'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [osmData, setOsmData] = useState<RiesiOsmData | null>(null);
  const [terrainData, setTerrainData] = useState<TerrainModel | null>(null);
  const [wikiPhotos, setWikiPhotos] = useState<WikimediaPhoto[]>([]);
  const [dismissedWikiId, setDismissedWikiId] = useState<number | null>(null);
  const [failedWikiImgIds, setFailedWikiImgIds] = useState<Record<number, boolean>>({});

  const [mode, setMode] = useState<ExploreMode>('aerial');
  const [sunHour, setSunHour] = useState(10.5);
  const [fogLevel, setFogLevel] = useState(0.28);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedPoi, setSelectedPoi] = useState<PointOfInterest | null>(null);

  const [editMode, setEditMode] = useState(false);
  const [selectedBuilding, setSelectedBuilding] = useState<BuildingFootprint | null>(null);
  const [buildingOverrides, setBuildingOverrides] = useState<Record<number, BuildingOverride>>(() =>
    loadSavedOverrides()
  );
  const [editorNotice, setEditorNotice] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    lat: 37.2844,
    lon: 14.0828,
    altitudeMeters: 334,
    cameraHeightAboveGround: 135,
    nearestPlace: 'Piazza Garibaldi',
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    async function loadWorld() {
      try {
        const [terrain, osm, photos] = await Promise.all([
          fetchRiesiTerrain((msg) => {
            if (!cancelled) setLoadingStatus(msg);
          }),
          fetchRiesiOsmData((msg) => {
            if (!cancelled) setLoadingStatus(msg);
          }),
          fetchWikimediaRiesiPhotos().catch(() => [] as WikimediaPhoto[]),
        ]);

        if (cancelled) return;
        setTerrainData(terrain);
        setOsmData(osm);
        setWikiPhotos(photos);

        const mount = canvasMountRef.current;
        if (!mount) return;

        if (engineRef.current) {
          engineRef.current.dispose();
          engineRef.current = null;
        }

        const engine = new RiesiWorldEngine(mount, terrain, osm, {
          onTelemetry: (snap) => {
            if (!cancelled) setTelemetry(snap);
          },
          onSelectPoi: (poi) => {
            if (!cancelled) setSelectedPoi(poi);
          },
          onSelectBuilding: (building) => {
            if (!cancelled) setSelectedBuilding(building ? { ...building } : null);
          },
        });

        const initialOverrides = loadSavedOverrides();
        if (Object.keys(initialOverrides).length > 0) {
          engine.applyBuildingOverrides(initialOverrides);
        }

        engineRef.current = engine;
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Errore nel caricamento dei dati.');
          setLoading(false);
        }
      }
    }

    loadWorld();

    return () => {
      cancelled = true;
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, [reloadNonce]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    if (!osmData) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return osmData.pois.slice(0, 8);
    return osmData.pois.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 12);
  }, [osmData, searchQuery]);

  const nearbyWikiPhoto = useMemo(() => {
    if (wikiPhotos.length === 0 || loading) return null;
    const pos = latLonToLocal(telemetry.lat, telemetry.lon);
    let best: WikimediaPhoto | null = null;
    let bestDist = 155;
    for (const ph of wikiPhotos) {
      const d = Math.hypot(ph.x - pos.x, ph.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = ph;
      }
    }
    if (!best || best.pageId === dismissedWikiId) return null;
    return { photo: best, distanceMeters: Math.round(bestDist) };
  }, [wikiPhotos, telemetry.lat, telemetry.lon, loading, dismissedWikiId]);

  const persistAndApplyOverrides = (next: Record<number, BuildingOverride>) => {
    setBuildingOverrides(next);
    try {
      window.localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    engineRef.current?.applyBuildingOverrides(next);
    if (selectedBuilding && osmData) {
      const updated = osmData.buildings.find((b) => b.id === selectedBuilding.id);
      if (updated) setSelectedBuilding({ ...updated });
    }
  };

  const updateSelectedBuilding = (patch: Partial<BuildingOverride>) => {
    if (!selectedBuilding) return;
    const prev = buildingOverrides[selectedBuilding.id] || {};
    const merged: BuildingOverride = { ...prev, ...patch };
    const next = { ...buildingOverrides, [selectedBuilding.id]: merged };
    persistAndApplyOverrides(next);
  };

  const resetSelectedBuilding = () => {
    if (!selectedBuilding) return;
    const next = { ...buildingOverrides };
    delete next[selectedBuilding.id];
    persistAndApplyOverrides(next);
  };

  const toggleEditMode = () => {
    const next = !editMode;
    setEditMode(next);
    setEditorNotice(null);
    engineRef.current?.setEditMode(next);
    if (!next) setSelectedBuilding(null);
  };

  const handleExportMapJson = () => {
    const payload = {
      app: 'Riesi 3D Open World',
      center: { lat: 37.2814, lon: 14.0825 },
      exportedAt: new Date().toISOString(),
      overrides: buildingOverrides,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'riesi-mappa-personalizzata.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setEditorNotice('Mappa esportata in JSON.');
  };

  const handleImportMapJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawOverrides =
        parsed && typeof parsed === 'object' && parsed.overrides && typeof parsed.overrides === 'object'
          ? parsed.overrides
          : parsed;
      if (!rawOverrides || typeof rawOverrides !== 'object') {
        setEditorNotice('File JSON non valido.');
        return;
      }
      const clean: Record<number, BuildingOverride> = {};
      for (const [k, v] of Object.entries(rawOverrides)) {
        const id = Number(k);
        if (!Number.isFinite(id) || !v || typeof v !== 'object') continue;
        const item = v as BuildingOverride;
        const entry: BuildingOverride = {};
        if (item.archetype && ARCHETYPE_OPTIONS.some((a) => a.value === item.archetype)) {
          entry.archetype = item.archetype;
        }
        if (typeof item.levels === 'number' && item.levels >= 1 && item.levels <= 4) {
          entry.levels = Math.round(item.levels);
        }
        if (typeof item.customColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.customColor)) {
          entry.customColor = item.customColor;
        }
        if (Object.keys(entry).length > 0) clean[id] = entry;
      }
      persistAndApplyOverrides(clean);
      setEditorNotice(`Importati ${Object.keys(clean).length} edifici.`);
    } catch {
      setEditorNotice('Errore nella lettura del file JSON.');
    }
  };

  const handleModeChange = (next: ExploreMode) => {
    setMode(next);
    engineRef.current?.setMode(next);
  };

  const handleTeleport = (poi: PointOfInterest) => {
    setSelectedPoi(poi);
    if (poi.category === 'panorama') {
      setMode('aerial');
    }
    engineRef.current?.flyTo(poi);
    setSearchFocused(false);
  };

  const handleSunChange = (val: number) => {
    setSunHour(val);
    engineRef.current?.setSunHour(val);
  };

  const handleFogChange = (val: number) => {
    setFogLevel(val);
    engineRef.current?.setFogLevel(val);
  };

  const handleDownloadStandaloneHtml = () => {
    const html = buildStandaloneRiesiHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'riesi-3d-open-world.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const overrideCount = Object.keys(buildingOverrides).length;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-stone-950 text-stone-100">
      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* Minimal Top Bar */}
      <header className="fixed top-4 left-4 right-4 z-20 flex flex-wrap items-start justify-between gap-4 pointer-events-none">
        {/* Zone 1: Brand & Clean Unboxed Telemetry */}
        <div className="pointer-events-auto bg-stone-950/88 border border-white/12 rounded-xl px-4 py-2.5 shadow-lg">
          <h1 className="font-display text-lg font-bold tracking-tight text-stone-50 whitespace-nowrap">
            Riesi 3D Open World
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-400 font-mono-tabular mt-0.5">
            <span>
              {telemetry.lat.toFixed(4)}° N, {telemetry.lon.toFixed(4)}° E
            </span>
            <span aria-hidden="true">·</span>
            <span>{telemetry.altitudeMeters} m s.l.m.</span>
            <span aria-hidden="true">·</span>
            <span className="text-stone-300 font-sans truncate max-w-[200px]">
              {telemetry.nearestPlace}
            </span>
          </div>
          {osmData && terrainData && (
            <div className="flex items-center gap-2 text-[11px] text-stone-500 mt-0.5 font-mono-tabular">
              <span>{osmData.buildings.length} edifici</span>
              <span aria-hidden="true">·</span>
              <span>{osmData.roads.length} strade</span>
              <span aria-hidden="true">·</span>
              <span>
                {terrainData.source !== 'procedural-fallback' ? 'DEM reale' : 'Rilievo locale'}
              </span>
            </div>
          )}
        </div>

        {/* Zone 2 & 3: Search, Building Editor Toggle & Standalone HTML Export */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="relative w-56 sm:w-72">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Cerca via, piazza o chiesa..."
              className="w-full bg-stone-950/90 border border-white/14 focus:border-amber-500 rounded-xl pl-9 pr-3 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 outline-none transition-colors"
            />
            {searchFocused && searchResults.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1.5 max-h-64 overflow-y-auto bg-stone-950/96 border border-white/14 rounded-xl shadow-2xl divide-y divide-white/6">
                {searchResults.map((poi) => (
                  <button
                    key={poi.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearchQuery(poi.name);
                      handleTeleport(poi);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-amber-500/15 transition-colors cursor-pointer"
                  >
                    <span className="text-sm text-stone-100 truncate">{poi.name}</span>
                    <span className="text-xs text-stone-400 capitalize shrink-0">
                      {poi.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleEditMode}
            className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer border shadow-lg ${
              editMode
                ? 'bg-amber-500 text-stone-950 border-amber-400'
                : 'bg-stone-950/90 text-stone-100 hover:bg-stone-900 border-white/14'
            }`}
            title="Attiva modalità Clicca e Personalizza sugli edifici 3D"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Modifica Edificio</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadStandaloneHtml}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg"
            title="Scarica file HTML autonomo con Three.js via CDN"
          >
            <Download className="w-4 h-4" />
            <span>Scarica HTML</span>
          </button>
        </div>
      </header>

      {/* Active Landmark Selection Banner */}
      {selectedPoi && !loading && (
        <div className="fixed top-24 left-4 z-10 pointer-events-auto bg-stone-950/88 border border-white/12 rounded-lg px-3 py-1.5 text-xs text-stone-300 flex items-center gap-2">
          <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-medium text-stone-100">{selectedPoi.name}</span>
          {selectedPoi.subtitle && (
            <>
              <span aria-hidden="true" className="text-stone-600">·</span>
              <span className="text-stone-400">{selectedPoi.subtitle}</span>
            </>
          )}
        </div>
      )}

      {/* Wikimedia Commons Nearby Free/Historical Photo Corner Box */}
      {nearbyWikiPhoto && (
        <aside className="fixed left-4 bottom-40 sm:bottom-44 z-10 w-64 pointer-events-auto bg-stone-950/92 border border-white/14 rounded-xl overflow-hidden shadow-2xl">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/8">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-400">
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Foto Wikimedia · {nearbyWikiPhoto.distanceMeters} m</span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedWikiId(nearbyWikiPhoto.photo.pageId)}
              aria-label="Chiudi scheda foto"
              className="text-stone-400 hover:text-stone-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {!failedWikiImgIds[nearbyWikiPhoto.photo.pageId] ? (
            <img
              src={nearbyWikiPhoto.photo.thumbUrl}
              alt={nearbyWikiPhoto.photo.title}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedWikiImgIds((prev) => ({
                  ...prev,
                  [nearbyWikiPhoto.photo.pageId]: true,
                }))
              }
              className="w-full h-32 object-cover bg-stone-900"
            />
          ) : (
            <div className="w-full h-24 bg-stone-900 flex flex-col items-center justify-center text-stone-500 text-xs gap-1">
              <Camera className="w-5 h-5" />
              <span>Anteprima disponibile su Commons</span>
            </div>
          )}
          <div className="p-2.5 flex flex-col gap-1">
            <div className="text-xs font-medium text-stone-100 line-clamp-2">
              {nearbyWikiPhoto.photo.title}
            </div>
            {nearbyWikiPhoto.photo.description && (
              <div className="text-[11px] text-stone-400 line-clamp-2">
                {nearbyWikiPhoto.photo.description}
              </div>
            )}
            <a
              href={nearbyWikiPhoto.photo.pageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-medium"
            >
              <span>Apri su Wikimedia Commons</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </aside>
      )}

      {/* Click & Customize Building Editor Panel */}
      {editMode && !loading && (
        <aside className="fixed top-20 right-4 z-20 w-72 sm:w-80 max-h-[calc(100vh-190px)] overflow-y-auto pointer-events-auto bg-stone-950/94 border border-white/14 rounded-2xl p-3.5 shadow-2xl flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Personalizza Edificio
              </h2>
              <p className="text-[11px] text-stone-400 mt-0.5">
                {overrideCount > 0
                  ? `${overrideCount} edifici salvati in locale`
                  : 'Clicca un edificio 3D per modificarlo'}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleEditMode}
              className="text-stone-400 hover:text-stone-100 cursor-pointer"
              aria-label="Chiudi modalità modifica"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!selectedBuilding ? (
            <div className="text-xs text-stone-300 leading-relaxed bg-white/5 border border-white/8 rounded-xl p-3">
              Fai clic su qualsiasi edificio nella scena 3D di Riesi per cambiare{' '}
              <span className="text-stone-100 font-medium">tipologia</span>,{' '}
              <span className="text-stone-100 font-medium">numero di piani</span> e{' '}
              <span className="text-stone-100 font-medium">colore della facciata</span>.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-stone-100">
                    {selectedBuilding.name || `Edificio #${selectedBuilding.id}`}
                  </div>
                  <div className="text-[11px] text-stone-400 font-mono-tabular">
                    {selectedBuilding.isHistoricCore
                      ? 'Centro Storico'
                      : selectedBuilding.isNarrowAlley
                      ? 'Vicolo Storico'
                      : 'Tessuto Urbano'}{' '}
                    · {Math.round(selectedBuilding.area)} m²
                  </div>
                </div>
                {buildingOverrides[selectedBuilding.id] && (
                  <button
                    type="button"
                    onClick={resetSelectedBuilding}
                    className="text-[11px] text-amber-400 hover:text-amber-300 underline cursor-pointer shrink-0"
                  >
                    Ripristina
                  </button>
                )}
              </div>

              <div>
                <div className="text-[11px] font-medium text-stone-400 mb-1.5">Tipologia</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ARCHETYPE_OPTIONS.map((opt) => {
                    const active = selectedBuilding.archetype === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updateSelectedBuilding({ archetype: opt.value })}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-left transition-colors cursor-pointer border ${
                          active
                            ? 'bg-amber-500 text-stone-950 border-amber-400 font-semibold'
                            : 'bg-white/6 text-stone-200 hover:bg-white/12 border-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-medium text-stone-400 mb-1.5">Piani</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((lv) => {
                    const active = selectedBuilding.levels === lv;
                    return (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => updateSelectedBuilding({ levels: lv })}
                        className={`py-1.5 rounded-lg text-xs font-mono-tabular transition-colors cursor-pointer border ${
                          active
                            ? 'bg-amber-500 text-stone-950 border-amber-400 font-bold'
                            : 'bg-white/6 text-stone-200 hover:bg-white/12 border-white/10'
                        }`}
                      >
                        {lv}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-medium text-stone-400">Colore facciata</span>
                  <input
                    type="color"
                    value={selectedBuilding.customColor || '#e8dbc6'}
                    onChange={(e) => updateSelectedBuilding({ customColor: e.target.value })}
                    className="w-7 h-5 rounded border border-white/20 bg-transparent cursor-pointer"
                    title="Scegli colore personalizzato"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {FACADE_SWATCHES.map((sw) => {
                    const active = selectedBuilding.customColor?.toLowerCase() === sw.color;
                    return (
                      <button
                        key={sw.color}
                        type="button"
                        onClick={() => updateSelectedBuilding({ customColor: sw.color })}
                        title={sw.name}
                        style={{ backgroundColor: sw.color }}
                        className={`w-7 h-7 rounded-lg border cursor-pointer transition-transform ${
                          active ? 'border-amber-400 scale-110 ring-2 ring-amber-400/50' : 'border-white/25'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* JSON Export / Import */}
          <div className="pt-2.5 border-t border-white/10 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleExportMapJson}
                className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-white/8 hover:bg-white/14 border border-white/12 rounded-lg text-[11px] font-medium text-stone-200 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Esporta JSON</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-white/8 hover:bg-white/14 border border-white/12 rounded-lg text-[11px] font-medium text-stone-200 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importa JSON</span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportMapJson}
                className="hidden"
              />
            </div>
            {editorNotice && <div className="text-[11px] text-amber-300">{editorNotice}</div>}
          </div>
        </aside>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`fixed bottom-5 left-1/2 z-20 w-[min(1080px,96vw)] flex flex-col items-center transition-transform duration-200 ease-out ${
          dockCollapsed
            ? '-translate-x-1/2 translate-y-[calc(100%-34px)]'
            : '-translate-x-1/2 translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-stone-950/92 border border-white/12 border-b-0 rounded-t-xl text-xs font-medium text-stone-300 hover:text-stone-100 transition-colors cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Mostra Controlli</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Nascondi Controlli</span>
            </>
          )}
        </button>

        <div className="w-full bg-stone-950/92 border border-white/12 rounded-2xl p-4 shadow-2xl flex flex-col gap-3.5">
          {/* Row 1: Teleports & Exploration Mode */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(osmData?.teleports || []).map((tp) => {
                const isActive = selectedPoi?.id === tp.id;
                return (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => handleTeleport(tp)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-amber-500 text-stone-950 font-semibold'
                        : 'bg-white/7 text-stone-200 hover:bg-white/14 border border-white/10'
                    }`}
                  >
                    {tp.category === 'panorama' ? (
                      <Compass className="w-3.5 h-3.5" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5" />
                    )}
                    <span>{tp.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 p-1 bg-white/6 border border-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => handleModeChange('aerial')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'aerial'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Vista Aerea</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('street')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'street'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Footprints className="w-3.5 h-3.5" />
                <span>Vista Strada</span>
              </button>
            </div>
          </div>

          {/* Row 2: Atmosphere Sliders & Controls Help */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/8">
            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2.5 text-xs text-stone-300 whitespace-nowrap">
                <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Sole</span>
                <span className="font-mono-tabular text-stone-100 w-11">
                  {formatSunHour(sunHour)}
                </span>
                <input
                  type="range"
                  min={5.5}
                  max={21.5}
                  step={0.25}
                  value={sunHour}
                  onChange={(e) => handleSunChange(parseFloat(e.target.value))}
                  className="riesi-slider w-28"
                />
              </label>

              <label className="flex items-center gap-2.5 text-xs text-stone-300 whitespace-nowrap">
                <CloudFog className="w-4 h-4 text-stone-400 shrink-0" />
                <span>Nebbia</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={fogLevel}
                  onChange={(e) => handleFogChange(parseFloat(e.target.value))}
                  className="riesi-slider w-24"
                />
              </label>
            </div>

            <div className="text-[11px] text-stone-400 font-mono-tabular">
              WASD / Frecce: muovi · Q/E o Spazio/Shift: quota · Mouse: orbita/guarda · H: HUD
            </div>
          </div>
        </div>
      </div>

      {/* Loading / Error Overlay */}
      {(loading || errorMsg) && (
        <div className="fixed inset-0 z-50 bg-stone-950 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md w-full flex flex-col items-center gap-4">
            {!errorMsg ? (
              <div className="w-10 h-10 rounded-full border-2 border-amber-500/25 border-t-amber-500 animate-spin" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 font-bold">
                !
              </div>
            )}
            <h2 className="font-display text-2xl font-bold text-stone-50">
              {errorMsg ? 'Connessione OpenStreetMap non riuscita' : 'Costruzione di Riesi in 3D'}
            </h2>
            <p className="text-sm text-stone-400 leading-relaxed">
              {errorMsg ? errorMsg : loadingStatus}
            </p>
            {errorMsg && (
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="mt-2 flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 text-sm font-semibold rounded-xl transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Riprova caricamento</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
