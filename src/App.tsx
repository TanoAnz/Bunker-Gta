import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Download,
  Eye,
  Footprints,
  MapPin,
  Search,
  Sun,
  CloudFog,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Pencil,
  Store,
  Home,
  X,
} from 'lucide-react';
import { fetchRiesiTerrain, TerrainModel } from './riesi/geo';
import { fetchRiesiOsmData, PointOfInterest, RiesiOsmData, ShopKind } from './riesi/osm';
import { buildStandaloneRiesiHtml } from './riesi/standaloneHtml';
import {
  BuildingEditSelection,
  ExploreMode,
  RiesiWorldEngine,
  TelemetrySnapshot,
} from './riesi/worldEngine';

function formatSunHour(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RiesiWorldEngine | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState(
    'Inizializzazione coordinate Piazza Garibaldi / Chiesa Madre (37.2844° N, 14.0828° E)...'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [osmData, setOsmData] = useState<RiesiOsmData | null>(null);
  const [terrainData, setTerrainData] = useState<TerrainModel | null>(null);

  const [mode, setMode] = useState<ExploreMode>('aerial');
  const [sunHour, setSunHour] = useState(10.5);
  const [fogLevel, setFogLevel] = useState(0.28);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedPoi, setSelectedPoi] = useState<PointOfInterest | null>(null);

  const [editMode, setEditMode] = useState(false);
  const [editSelection, setEditSelection] = useState<BuildingEditSelection | null>(null);
  const [shopNameInput, setShopNameInput] = useState('');
  const [shopKindInput, setShopKindInput] = useState<ShopKind>('bar');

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
    setEditMode(false);
    setEditSelection(null);

    async function loadWorld() {
      try {
        const [terrain, osm] = await Promise.all([
          fetchRiesiTerrain((msg) => {
            if (!cancelled) setLoadingStatus(msg);
          }),
          fetchRiesiOsmData((msg) => {
            if (!cancelled) setLoadingStatus(msg);
          }),
        ]);

        if (cancelled) return;
        setTerrainData(terrain);
        setOsmData(osm);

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
          onSelectBuildingForEdit: (sel) => {
            if (cancelled) return;
            setEditSelection(sel);
            if (sel) {
              setShopNameInput(sel.activeShop?.name ?? '');
              setShopKindInput(sel.activeShop?.kind ?? 'bar');
            }
          },
        });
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

  const handleToggleEditMode = () => {
    setEditMode((prev) => {
      const next = !prev;
      engineRef.current?.setEditMode(next);
      if (!next) setEditSelection(null);
      return next;
    });
  };

  const handleSaveShopEdit = () => {
    if (!editSelection) return;
    const trimmed = shopNameInput.trim();
    if (!trimmed) return;
    engineRef.current?.applyBuildingEdit(editSelection.building.id, {
      action: 'shop',
      name: trimmed,
      tipo: shopKindInput,
      edgeIdx: editSelection.edgeIdx,
    });
    const updated = engineRef.current?.getActiveShopForBuilding(editSelection.building) ?? {
      name: trimmed,
      kind: shopKindInput,
      source: 'custom',
      edgeIdx: editSelection.edgeIdx,
    };
    setEditSelection({ ...editSelection, activeShop: updated });
  };

  const handleSetResidentialEdit = () => {
    if (!editSelection) return;
    engineRef.current?.applyBuildingEdit(editSelection.building.id, {
      action: 'residential',
    });
    setShopNameInput('');
    setEditSelection({ ...editSelection, activeShop: null });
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

        {/* Zone 2 & 3: Search & Standalone HTML Export */}
        <div className="pointer-events-auto flex items-center gap-2.5">
          <div className="relative w-64 sm:w-80">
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
            onClick={handleDownloadStandaloneHtml}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg"
            title="Scarica file HTML autonomo con Three.js via CDN"
          >
            <Download className="w-4 h-4" />
            <span>Scarica HTML</span>
          </button>
        </div>
      </header>

      {/* Active Landmark Selection Banner (subtle, non-intrusive) */}
      {selectedPoi && !loading && !editMode && (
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

      {/* Building Edit Mode Banner */}
      {editMode && !loading && (
        <div className="fixed top-24 left-4 z-20 pointer-events-auto bg-amber-500/95 text-stone-950 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-lg flex items-center gap-2">
          <Pencil className="w-3.5 h-3.5 shrink-0" />
          <span>
            Modalità Modifica Edificio: clicca su un edificio per aggiungere o rimuovere un negozio
          </span>
        </div>
      )}

      {/* Building Edit Modal Card */}
      {editMode && editSelection && !loading && (
        <div className="fixed top-36 left-4 z-30 w-[min(370px,calc(100vw-2rem))] bg-stone-950/96 border border-amber-500/40 rounded-2xl p-4 shadow-2xl text-stone-100 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-amber-400">
                Piano Terra Edificio
              </div>
              <div className="text-sm font-semibold text-stone-50 mt-0.5">
                {editSelection.activeShop
                  ? `Attività attuale: ${editSelection.activeShop.name}`
                  : 'Abitazione residenziale'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditSelection(null)}
              className="p-1 text-stone-400 hover:text-stone-100 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Chiudi scheda edificio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <label className="flex flex-col gap-1 text-xs text-stone-300">
            <span>Nome reale sull&apos;insegna</span>
            <input
              type="text"
              value={shopNameInput}
              onChange={(e) => setShopNameInput(e.target.value)}
              placeholder="Es. Bar Naif, Farmacia Verso..."
              className="w-full bg-stone-900 border border-white/15 focus:border-amber-500 rounded-lg px-3 py-2 text-sm text-stone-100 placeholder:text-stone-500 outline-none"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-stone-300">Tipologia attività</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'bar', label: 'Bar con tavolini' },
                  { id: 'negozio', label: 'Negozio / Vetrina' },
                  { id: 'panificio', label: 'Panificio / Alimentari' },
                  { id: 'farmacia', label: 'Farmacia / Servizi' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setShopKindInput(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                    shopKindInput === opt.id
                      ? 'bg-amber-500 text-stone-950 font-semibold'
                      : 'bg-white/7 text-stone-200 hover:bg-white/14 border border-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!shopNameInput.trim()}
              onClick={handleSaveShopEdit}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:pointer-events-none text-stone-950 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              <Store className="w-3.5 h-3.5" />
              <span>Salva Negozio</span>
            </button>
            <button
              type="button"
              onClick={handleSetResidentialEdit}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-white/8 hover:bg-white/15 border border-white/12 text-stone-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Rimuovi (Abitazione)</span>
            </button>
          </div>
        </div>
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleEditMode}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  editMode
                    ? 'bg-amber-500 text-stone-950 border-amber-400 font-semibold'
                    : 'bg-white/7 text-stone-200 hover:bg-white/14 border-white/10'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Modifica Edifici</span>
              </button>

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
