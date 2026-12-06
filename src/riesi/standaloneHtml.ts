export function buildStandaloneRiesiHtml(): string {
  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Riesi 3D Open World — Dati OpenStreetMap ed Elevazione Gratuiti</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #0c0a09; color: #f5f5f4; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    #canvas-wrap { position: fixed; inset: 0; }
    #hud-top { position: fixed; top: 14px; left: 14px; right: 14px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; pointer-events: none; z-index: 20; }
    .brand-box { pointer-events: auto; background: rgba(12, 10, 9, 0.9); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 10px 14px; }
    .brand-title { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; color: #fafaf9; }
    .brand-meta { font-size: 12px; color: #d6d3d1; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .brand-stats { font-size: 11px; color: #a8a29e; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .top-actions { pointer-events: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .search-box { position: relative; width: min(300px, 46vw); }
    .search-input { width: 100%; background: rgba(12, 10, 9, 0.92); border: 1px solid rgba(255,255,255,0.16); border-radius: 10px; padding: 9px 12px; color: #fafaf9; font-size: 13px; outline: none; }
    .search-input:focus { border-color: #f59e0b; }
    .search-results { position: absolute; top: calc(100% + 6px); left: 0; right: 0; max-height: 240px; overflow-y: auto; background: rgba(15, 13, 12, 0.96); border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; display: none; }
    .search-item { display: flex; justify-content: space-between; align-items: center; width: 100%; text-align: left; background: none; border: none; border-bottom: 1px solid rgba(255,255,255,0.06); padding: 9px 12px; color: #e7e5e4; font-size: 13px; cursor: pointer; }
    .search-item:hover { background: rgba(245, 158, 11, 0.14); }
    .search-cat { font-size: 11px; color: #a8a29e; text-transform: capitalize; }
    .btn { background: rgba(255,255,255,0.07); color: #e7e5e4; border: 1px solid rgba(255,255,255,0.14); border-radius: 8px; padding: 7px 11px; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; }
    .btn:hover { background: rgba(255,255,255,0.14); }
    .btn.active { background: #f59e0b; color: #1c1917; border-color: #f59e0b; font-weight: 600; }
    #wiki-card { position: fixed; left: 14px; bottom: 162px; width: 256px; z-index: 18; background: rgba(12, 10, 9, 0.93); border: 1px solid rgba(255,255,255,0.15); border-radius: 12px; overflow: hidden; display: none; box-shadow: 0 14px 30px rgba(0,0,0,0.45); }
    .wiki-head { display: flex; justify-content: space-between; align-items: center; padding: 7px 10px; font-size: 11px; color: #fbbf24; font-weight: 600; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .wiki-close { background: none; border: none; color: #a8a29e; cursor: pointer; font-size: 14px; line-height: 1; }
    #wiki-img { width: 100%; height: 124px; object-fit: cover; display: block; background: #1c1917; }
    #wiki-fallback { width: 100%; height: 76px; display: none; align-items: center; justify-content: center; background: #1c1917; color: #78716c; font-size: 11px; }
    .wiki-body { padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
    #wiki-title { font-size: 12px; font-weight: 600; color: #fafaf9; line-height: 1.3; }
    #wiki-desc { font-size: 11px; color: #a8a29e; line-height: 1.35; max-height: 32px; overflow: hidden; }
    #wiki-link { font-size: 11px; color: #fbbf24; text-decoration: none; font-weight: 500; margin-top: 2px; }
    #editor-panel { position: fixed; top: 72px; right: 14px; width: 292px; max-height: calc(100vh - 200px); overflow-y: auto; z-index: 22; background: rgba(12, 10, 9, 0.94); border: 1px solid rgba(255,255,255,0.15); border-radius: 14px; padding: 12px; display: none; flex-direction: column; gap: 10px; box-shadow: 0 18px 40px rgba(0,0,0,0.55); }
    .ed-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px; }
    .ed-title { font-size: 12px; font-weight: 700; color: #fbbf24; text-transform: uppercase; letter-spacing: 0.04em; }
    .ed-sub { font-size: 11px; color: #a8a29e; margin-top: 2px; }
    .ed-label { font-size: 11px; color: #a8a29e; margin-bottom: 5px; display: block; }
    .ed-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
    .ed-grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
    .ed-btn { background: rgba(255,255,255,0.06); color: #e7e5e4; border: 1px solid rgba(255,255,255,0.12); border-radius: 7px; padding: 6px 8px; font-size: 11px; cursor: pointer; text-align: left; }
    .ed-btn.active { background: #f59e0b; color: #1c1917; border-color: #fbbf24; font-weight: 700; }
    .ed-swatches { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .swatch { width: 24px; height: 24px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.28); cursor: pointer; }
    .swatch.active { border: 2px solid #fbbf24; transform: scale(1.08); }
    .ed-foot { border-top: 1px solid rgba(255,255,255,0.1); padding-top: 8px; display: flex; flex-direction: column; gap: 6px; }
    #ed-notice { font-size: 11px; color: #fcd34d; min-height: 14px; }
    #dock-wrap { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); width: min(1080px, 96vw); z-index: 20; display: flex; flex-direction: column; align-items: center; transition: transform 220ms ease; }
    #dock-wrap.collapsed { transform: translate(-50%, calc(100% - 34px)); }
    #toggle-dock { background: rgba(12, 10, 9, 0.94); color: #d6d3d1; border: 1px solid rgba(255,255,255,0.14); border-bottom: none; border-radius: 10px 10px 0 0; padding: 6px 14px; font-size: 12px; cursor: pointer; }
    #dock { width: 100%; background: rgba(12, 10, 9, 0.94); border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; padding: 12px 15px; display: flex; flex-direction: column; gap: 10px; }
    .dock-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .btn-group { display: flex; flex-wrap: wrap; gap: 6px; }
    .sliders { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; font-size: 12px; color: #d6d3d1; }
    .slider-label { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
    input[type="range"] { accent-color: #f59e0b; cursor: pointer; width: 104px; }
    .keys-hint { font-size: 11px; color: #a8a29e; }
    #loader { position: fixed; inset: 0; background: #0c0a09; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; z-index: 50; padding: 24px; text-align: center; }
    .spinner { width: 38px; height: 38px; border: 3px solid rgba(245,158,11,0.2); border-top-color: #f59e0b; border-radius: 50%; animation: spin 0.9s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    #loader-title { font-size: 20px; font-weight: 700; }
    #loader-status { font-size: 13px; color: #a8a29e; max-width: 480px; line-height: 1.45; }
    #retry-btn { display: none; margin-top: 8px; background: #f59e0b; color: #1c1917; border: none; border-radius: 8px; padding: 9px 18px; font-weight: 600; cursor: pointer; }
  </style>
  <script type="importmap">
    {
      "imports": {
        "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
        "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
      }
    }
  </script>
</head>
<body>
  <div id="canvas-wrap"></div>

  <div id="hud-top">
    <div class="brand-box">
      <div class="brand-title">Riesi 3D Open World</div>
      <div class="brand-meta" id="telemetry">37.2814° N, 14.0825° E · Piazza Garibaldi</div>
      <div class="brand-stats" id="api-stats">Caricamento dati gratuiti OpenStreetMap...</div>
    </div>
    <div class="top-actions">
      <div class="search-box">
        <input id="search-input" class="search-input" type="text" placeholder="Cerca via, piazza, chiesa o negozio..." autocomplete="off" />
        <div id="search-results" class="search-results"></div>
      </div>
      <button id="edit-toggle" class="btn">Modifica Edificio</button>
    </div>
  </div>

  <aside id="wiki-card">
    <div class="wiki-head">
      <span id="wiki-dist">Foto Wikimedia</span>
      <button id="wiki-close" class="wiki-close" aria-label="Chiudi">×</button>
    </div>
    <img id="wiki-img" alt="Foto Wikimedia Commons" referrerpolicy="no-referrer" />
    <div id="wiki-fallback">Anteprima disponibile su Wikimedia Commons</div>
    <div class="wiki-body">
      <div id="wiki-title"></div>
      <div id="wiki-desc"></div>
      <a id="wiki-link" target="_blank" rel="noopener noreferrer">Apri su Wikimedia Commons →</a>
    </div>
  </aside>

  <aside id="editor-panel">
    <div class="ed-head">
      <div>
        <div class="ed-title">Personalizza Edificio</div>
        <div class="ed-sub" id="ed-count">Clicca un edificio 3D per modificarlo</div>
      </div>
      <button id="ed-close" class="wiki-close" aria-label="Chiudi">×</button>
    </div>
    <div id="ed-empty" style="font-size:12px;color:#d6d3d1;line-height:1.4;background:rgba(255,255,255,0.04);padding:9px;border-radius:9px;">
      Clicca un qualsiasi edificio nella mappa 3D per cambiare tipologia, piani (1–4) e colore facciata.
    </div>
    <div id="ed-fields" style="display:none;flex-direction:column;gap:9px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
        <div>
          <div id="ed-bname" style="font-size:13px;font-weight:700;color:#fafaf9;"></div>
          <div id="ed-bmeta" style="font-size:11px;color:#a8a29e;"></div>
        </div>
        <button id="ed-reset" style="background:none;border:none;color:#fbbf24;font-size:11px;text-decoration:underline;cursor:pointer;">Ripristina</button>
      </div>
      <div>
        <span class="ed-label">Tipologia</span>
        <div class="ed-grid2" id="ed-types"></div>
      </div>
      <div>
        <span class="ed-label">Piani</span>
        <div class="ed-grid4" id="ed-levels"></div>
      </div>
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
          <span class="ed-label" style="margin:0;">Colore facciata</span>
          <input id="ed-color" type="color" value="#e8dbc6" style="width:28px;height:20px;border:none;background:none;cursor:pointer;" />
        </div>
        <div class="ed-swatches" id="ed-swatches"></div>
      </div>
    </div>
    <div class="ed-foot">
      <div class="ed-grid2">
        <button id="ed-export" class="ed-btn" style="text-align:center;">Esporta JSON</button>
        <button id="ed-import" class="ed-btn" style="text-align:center;">Importa JSON</button>
      </div>
      <input id="ed-file" type="file" accept="application/json,.json" style="display:none;" />
      <div id="ed-notice"></div>
    </div>
  </aside>

  <div id="dock-wrap">
    <button id="toggle-dock">▾ Nascondi Controlli</button>
    <div id="dock">
      <div class="dock-row">
        <div class="btn-group" id="teleport-btns"></div>
        <div class="btn-group">
          <button class="btn active" id="mode-aerial">Vista Aerea / Libera</button>
          <button class="btn" id="mode-street">Vista Strada</button>
        </div>
      </div>
      <div class="dock-row">
        <div class="sliders">
          <label class="slider-label">
            <span>Ora del sole: <strong id="sun-val">10:30</strong></span>
            <input id="sun-slider" type="range" min="5.5" max="21.5" step="0.25" value="10.5" />
          </label>
          <label class="slider-label">
            <span>Nebbia / Orizzonte</span>
            <input id="fog-slider" type="range" min="0" max="1" step="0.05" value="0.24" />
          </label>
        </div>
        <div class="keys-hint">WASD / Frecce: muovi · Q/E o Spazio/Shift: quota · Mouse: guarda/orbita · H: HUD</div>
      </div>
    </div>
  </div>

  <div id="loader">
    <div class="spinner"></div>
    <div id="loader-title">Ricostruzione 3D di Riesi</div>
    <div id="loader-status">Inizializzazione coordinate Piazza Garibaldi (37.2814° N, 14.0825° E)...</div>
    <button id="retry-btn">Riprova caricamento</button>
  </div>

  <script type="module">
    import * as THREE from 'three';
    import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
    import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
    import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

    const LAT0 = 37.2814, LON0 = 14.0825, M_LAT = 110946, M_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);
    const STORAGE_KEY = 'riesi_building_overrides_v1';
    const latLonToLocal = (lat, lon) => ({ x: (lon - LON0) * M_LON, z: -(lat - LAT0) * M_LAT });
    const localToLatLon = (x, z) => ({ lat: LAT0 - z / M_LAT, lon: LON0 + x / M_LON });

    const loaderEl = document.getElementById('loader'), statusEl = document.getElementById('loader-status'), retryBtn = document.getElementById('retry-btn');
    const apiStatsEl = document.getElementById('api-stats');
    const setStatus = msg => { statusEl.textContent = msg; };

    async function fetchWithTimeout(url, options, timeoutMs) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try { return await fetch(url, { ...options, signal: ctrl.signal }); }
      finally { clearTimeout(timer); }
    }

    function fallbackElevation(x, z) {
      const r = Math.hypot(x, z);
      return 314 + Math.exp(-(r * r) / 2402500) * 28 + Math.exp(-((x + 560) ** 2 + (z + 490) ** 2) / 518400) * 26 - Math.exp(-((x - 1200) ** 2 + (z - 180) ** 2) / 902500) * 48 + Math.exp(-((x - 1950) ** 2 + (z + 900) ** 2) / 640000) * 55 - (Math.max(0, z) / 1800) * 20 + Math.sin(x * 0.0028) * Math.cos(z * 0.0024) * 5;
    }

    async function fetchTerrain() {
      const half = 2400, grid = 25, step = (half * 2) / (grid - 1);
      const lats = [], lons = [], coords = [];
      for (let iz = 0; iz < grid; iz++) for (let ix = 0; ix < grid; ix++) {
        const x = -half + ix * step, z = -half + iz * step, ll = localToLatLon(x, z);
        lats.push(ll.lat.toFixed(5)); lons.push(ll.lon.toFixed(5)); coords.push({ x, z });
      }
      let heights = new Float32Array(coords.length), baseElev = 334, activeGrid = grid, sourceLabel = 'DEM Copernicus';
      try {
        setStatus('Scaricamento rilievo gratuito di Riesi (Copernicus DEM / Open-Meteo)...');
        const reqs = [];
        for (let i = 0; i < lats.length; i += 100) {
          const u = 'https://api.open-meteo.com/v1/elevation?latitude=' + lats.slice(i, i + 100).join(',') + '&longitude=' + lons.slice(i, i + 100).join(',');
          reqs.push(fetchWithTimeout(u, {}, 8000).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }));
        }
        const raw = (await Promise.all(reqs)).flatMap(r => r.elevation || []);
        if (raw.length !== coords.length || raw.some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new Error('Incompleto');
        baseElev = raw[12 * grid + 12];
        for (let i = 0; i < raw.length; i++) heights[i] = raw[i] - baseElev;
      } catch {
        try {
          setStatus('Fallback su Open-Elevation gratuito per il profilo collinare...');
          const sg = 13, ss = (half * 2) / (sg - 1), locs = [];
          for (let iz = 0; iz < sg; iz++) for (let ix = 0; ix < sg; ix++) {
            const ll = localToLatLon(-half + ix * ss, -half + iz * ss);
            locs.push({ latitude: Number(ll.lat.toFixed(5)), longitude: Number(ll.lon.toFixed(5)) });
          }
          const res = await fetchWithTimeout('https://api.open-elevation.com/api/v1/lookup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locations: locs })
          }, 8000);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const json = await res.json();
          if (!json?.results || json.results.length !== locs.length) throw new Error('Incompleto');
          activeGrid = sg; baseElev = json.results[6 * sg + 6].elevation; heights = new Float32Array(json.results.length);
          for (let i = 0; i < json.results.length; i++) heights[i] = json.results[i].elevation - baseElev;
          sourceLabel = 'Open-Elevation';
        } catch {
          setStatus('Fallback automatico su pendenza collinare locale di Riesi...');
          baseElev = fallbackElevation(0, 0);
          for (let i = 0; i < coords.length; i++) heights[i] = fallbackElevation(coords[i].x, coords[i].z) - baseElev;
          sourceLabel = 'Pendenza locale';
        }
      }
      const gStep = (half * 2) / (activeGrid - 1);
      return {
        baseElev, sourceLabel,
        getHeight(x, z) {
          const fx = (x + half) / gStep, fz = (z + half) / gStep;
          const ix = Math.max(0, Math.min(activeGrid - 2, Math.floor(fx))), iz = Math.max(0, Math.min(activeGrid - 2, Math.floor(fz)));
          const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
          return (heights[iz * activeGrid + ix] * (1 - tx) + heights[iz * activeGrid + ix + 1] * tx) * (1 - tz) + (heights[(iz + 1) * activeGrid + ix] * (1 - tx) + heights[(iz + 1) * activeGrid + ix + 1] * tx) * tz;
        },
        getSlope(x, z) {
          const e = 3; return { dx: (this.getHeight(x + e, z) - this.getHeight(x - e, z)) / 6, dz: (this.getHeight(x, z + e) - this.getHeight(x, z - e)) / 6 };
        }
      };
    }

    async function fetchWikimediaPhotos() {
      try {
        const u = 'https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggscoord=' + LAT0 + '|' + LON0 + '&ggsradius=1800&ggslimit=30&ggsnamespace=6&prop=coordinates|imageinfo&iiprop=url|extmetadata&iiurlwidth=480&format=json&origin=*';
        const res = await fetchWithTimeout(u, {}, 6500);
        if (!res.ok) return [];
        const json = await res.json();
        const pages = json?.query?.pages;
        if (!pages) return [];
        const out = [];
        for (const p of Object.values(pages)) {
          const coord = p.coordinates?.[0], info = p.imageinfo?.[0];
          if (!coord || !info) continue;
          const thumb = info.thumburl || info.url;
          if (!thumb || /\\.svg$/i.test(thumb)) continue;
          const loc = latLonToLocal(coord.lat, coord.lon);
          const rawDesc = String(info.extmetadata?.ImageDescription?.value || '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
          out.push({ pageId: p.pageid, title: String(p.title || '').replace(/^File:/i, '').replace(/\\.[^.]+$/, '').replace(/_/g, ' '), x: loc.x, z: loc.z, thumbUrl: thumb, pageUrl: info.descriptionurl || ('https://commons.wikimedia.org/?curid=' + p.pageid), desc: rawDesc.slice(0, 120) });
        }
        return out;
      } catch { return []; }
    }

    function ptSegDistSq(p, a, b) {
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
      if (l2 < 0.0001) return (p.x - a.x) ** 2 + (p.z - a.z) ** 2;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
      return (p.x - (a.x + t * dx)) ** 2 + (p.z - (a.z + t * dz)) ** 2;
    }

    function sanitizeColor(raw) {
      if (!raw) return null;
      const v = raw.trim();
      if (/^#[0-9a-fA-F]{3,6}$/.test(v)) return v;
      const map = { white: '#f2ece2', cream: '#e8dbc6', beige: '#dfd1b9', yellow: '#e2c27d', ochre: '#d4ab6a', brown: '#9c7858', grey: '#9b968d', gray: '#9b968d', red: '#b5634b', orange: '#cf8253' };
      return map[v.toLowerCase()] || null;
    }

    function classifyCommercial(tags) {
      const shop = (tags.shop || '').toLowerCase(), am = (tags.amenity || '').toLowerCase(), name = (tags.name || '').toLowerCase();
      if (am === 'cafe' || /caff[eè]|pasticceria|gelateria/.test(name)) return { kind: 'CAFFÈ', dehors: true };
      if (am === 'bar' || am === 'pub' || /\\bbar\\b|lounge|birreria/.test(name)) return { kind: 'BAR', dehors: true };
      if (am === 'restaurant' || am === 'fast_food' || am === 'ice_cream' || /ristorante|trattoria|pizzeria|osteria|tavola\\s+calda/.test(name)) return { kind: 'RISTORANTE', dehors: true };
      if (am === 'pharmacy' || shop === 'chemist' || /farmacia/.test(name)) return { kind: 'FARMACIA', dehors: false };
      if (shop === 'bakery' || shop === 'pastry' || /panificio|forno|panetteria/.test(name)) return { kind: 'PANIFICIO', dehors: false };
      if (am === 'bank' || /banca|credito|unicredit|intesa/.test(name)) return { kind: 'BANCA', dehors: false };
      if (am === 'school' || am === 'kindergarten' || tags.building === 'school' || /scuola|istituto|liceo/.test(name)) return { kind: 'SCUOLA', dehors: false };
      if (shop === 'tobacco' || shop === 'newsagent' || /tabacchi|ricevitoria|edicola/.test(name)) return { kind: 'TABACCHI', dehors: false };
      if (shop || am === 'post_office') return { kind: 'NEGOZIO', dehors: false };
      return null;
    }

    async function fetchOsm() {
      const endpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
      ];
      const r = 1650;
      const q = '[out:json][timeout:30];(' +
        'way["building"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'relation["building"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["highway"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["highway"="street_lamp"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["amenity"="bench"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["place"="square"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["leisure"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["landuse"="grass"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["amenity"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["amenity"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["shop"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["shop"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["leisure"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["natural"="tree"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["historic"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["historic"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["tourism"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["place"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        ');out body;>;out skel qt;';

      let data = null;
      for (let i = 0; i < endpoints.length; i++) {
        try {
          setStatus(i === 0 ? 'Scaricamento tag architettonici, vie, negozi, alberi e panchine da Overpass API...' : 'Server lento — fallback Overpass (' + (i + 1) + '/' + endpoints.length + ')...');
          const res = await fetchWithTimeout(endpoints[i], {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'data=' + encodeURIComponent(q)
          }, 22000);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          data = await res.json();
          if (data?.elements?.length) break;
        } catch (e) { console.warn(e); }
      }
      if (!data?.elements) throw new Error('Impossibile contattare Overpass API gratuita.');

      setStatus('Classificazione automatica stile Riesi, strade 3D, chiese e attività...');
      const nodes = new Map(), waysMap = new Map(), ways = [], rels = [], taggedNodes = [], osmTrees = [], osmLamps = [], osmBenches = [];
      for (const el of data.elements) {
        if (el.type === 'node') {
          nodes.set(el.id, el);
          const t = el.tags;
          if (t) {
            if (t.natural === 'tree') osmTrees.push(latLonToLocal(el.lat, el.lon));
            if (t.highway === 'street_lamp') osmLamps.push(latLonToLocal(el.lat, el.lon));
            if (t.amenity === 'bench') osmBenches.push(latLonToLocal(el.lat, el.lon));
            if (t.name || t.amenity || t.shop || t.leisure || t.historic || t.tourism) taggedNodes.push(el);
          }
        } else if (el.type === 'way') { waysMap.set(el.id, el); ways.push(el); }
        else if (el.type === 'relation') rels.push(el);
      }
      const resolvePts = ids => ids.map(id => nodes.get(id)).filter(Boolean).map(n => latLonToLocal(n.lat, n.lon));
      const centroid = pts => pts.reduce((a, p) => ({ x: a.x + p.x / pts.length, z: a.z + p.z / pts.length }), { x: 0, z: 0 });
      const areaApprox = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.z - q.x * p.z; } return Math.abs(a) * 0.5; };
      const hash = id => { const s = Math.sin(id * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };

      const buildings = [], roads = [], plazas = [], pois = [], commercialPois = [], seenPoi = new Set(), seenWays = new Set(), mainSegs = [];
      const addPoi = (name, cat, x, z) => {
        const k = cat + ':' + name.toLowerCase();
        if (seenPoi.has(k)) return;
        seenPoi.add(k); pois.push({ name, category: cat, x, z });
      };

      for (const w of ways) {
        const t = w.tags || {};
        if (t.highway) {
          const pts = resolvePts(w.nodes);
          if (pts.length >= 2) {
            const hw = t.highway, name = t.name || '';
            const isCorso = /corso\\s+vittorio\\s+emanuele|piazza\\s+garibaldi/i.test(name);
            const isRoma = /via\\s+roma/i.test(name);
            const isSteps = hw === 'steps';
            const isMain = isCorso || isRoma || hw === 'primary' || hw === 'primary_link' || hw === 'trunk';
            const cls = isSteps ? 'steps' : isCorso ? 'corso' : (isRoma || hw === 'primary' || hw === 'primary_link' || hw === 'trunk') ? 'primary' : (hw === 'secondary' || hw === 'secondary_link') ? 'secondary' : (hw === 'tertiary' || hw === 'tertiary_link') ? 'tertiary' : (hw === 'pedestrian' || hw === 'living_street') ? 'pedestrian' : (hw === 'footway' || hw === 'path' || hw === 'cycleway') ? 'footway' : (hw === 'service' || hw === 'track') ? 'service' : 'residential';
            const width = isSteps ? 3.4 : isCorso ? 10.2 : cls === 'primary' ? 9.2 : cls === 'secondary' ? 7.8 : cls === 'tertiary' ? 6.6 : cls === 'pedestrian' ? 6.0 : cls === 'footway' ? 3.0 : cls === 'service' ? 4.0 : 5.5;
            roads.push({ pts, width, cls, isMain, oneway: t.oneway === 'yes' || t.oneway === '1' });
            if (isMain) for (let i = 0; i < pts.length - 1; i++) mainSegs.push({ a: pts[i], b: pts[i + 1] });
            if (name) { const mid = pts[Math.floor(pts.length / 2)]; addPoi(name, /piazza/i.test(name) ? 'piazza' : 'via', mid.x, mid.z); }
          }
        }
        const isParkWay = t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'playground' || t.landuse === 'grass';
        const isSqWay = t.place === 'square' || t.amenity === 'marketplace';
        if (isSqWay || isParkWay) {
          const pts = resolvePts(w.nodes);
          if (pts.length >= 3) {
            const c = centroid(pts);
            plazas.push({ pts, park: isParkWay && !isSqWay, center: c, name: t.name || '' });
            if (t.name) addPoi(t.name, isParkWay && !isSqWay ? 'parco' : 'piazza', c.x, c.z);
          }
        }
      }

      const nearMain = c => Math.hypot(c.x, c.z) < 95 || mainSegs.some(s => ptSegDistSq(c, s.a, s.b) < 784);
      const pushBuilding = (id, pts, tags) => {
        if (pts.length < 3) return;
        const c = centroid(pts), area = areaApprox(pts);
        if (area < 2.5) return;
        const d = Math.hypot(c.x, c.z), r = hash(id), name = tags.name || '', am = tags.amenity || '';
        const near = nearMain(c);
        const isHistoricCore = d < 540;
        const isNarrowAlley = isHistoricCore && !near && area < 195;
        const isMun = am === 'townhall' || /municipio|palazzo\\s+di\\s+citt|comune\\s+di\\s+riesi/i.test(name);
        const isChurch = tags.building === 'church' || tags.building === 'cathedral' || tags.building === 'chapel' || am === 'place_of_worship' || /chiesa|santuario|cappella|crocifisso|bosco/i.test(name);
        const isMadre = /catena|chiesa\\s+madre|matrice/i.test(name) || (isChurch && d < 130 && c.x > -20 && c.z < 35);
        const comm = classifyCommercial(tags);
        const special = isChurch || isMadre || isMun;
        const explicitRoof = (tags['roof:shape'] || '').toLowerCase();
        const customColor = sanitizeColor(tags['building:colour'] || tags.colour);
        const roofColor = sanitizeColor(tags['roof:colour']);

        let style = 'cream', archetype = 'palazzo-storico', roofShape = 'pitched';
        if (isMun) { style = 'municipio'; archetype = 'chiesa-monumento'; }
        else if (isMadre) { style = 'chiesa-madre'; archetype = 'chiesa-monumento'; }
        else if (isChurch) { style = 'church'; archetype = 'chiesa-monumento'; }
        else if (near) {
          style = r < 0.25 ? 'white' : r < 0.62 ? 'cream' : 'ochre';
          archetype = comm ? 'bar-negozio' : 'palazzo-storico';
        } else if (isHistoricCore) {
          style = r < 0.34 ? 'tufo' : r < 0.7 ? 'ochre' : 'cream';
          archetype = comm ? 'bar-negozio' : (isNarrowAlley ? 'casa-vicolo' : 'palazzo-storico');
        } else {
          const raw = r < 0.52;
          style = raw ? (r < 0.28 ? 'concrete' : 'tufo') : (r < 0.72 ? 'white' : r < 0.88 ? 'cream' : 'ochre');
          archetype = comm ? 'bar-negozio' : (raw ? 'cemento-tufo' : 'palazzo-storico');
          if (raw || explicitRoof === 'flat') roofShape = 'flat';
        }
        if (explicitRoof === 'flat') roofShape = 'flat';
        else if (explicitRoof === 'gabled' || explicitRoof === 'hipped' || explicitRoof === 'pitched') roofShape = 'pitched';

        let lv = parseFloat(tags['building:levels'] || '0') || 0;
        let h = parseFloat((tags.height || tags['building:height'] || '').replace(/[^\\d.]/g, '')) || 0;
        if (style === 'chiesa-madre') { lv = 4; h = Math.max(h, 18.0); }
        else if (style === 'municipio') { lv = 3; h = Math.max(h, 13.5); }
        else if (style === 'church') { lv = 3; h = Math.max(h, 14.0 + r * 3.0); }
        else if (!h && lv > 0) h = lv * (isHistoricCore ? 3.22 : 3.05) + 0.5;
        else if (!h) {
          lv = near ? (r < 0.48 ? 2 : 3) : isNarrowAlley ? (r < 0.52 ? 1 : 2) : isHistoricCore ? (r < 0.55 ? 2 : 3) : (r < 0.45 ? 1 : r < 0.84 ? 2 : 3);
          h = lv * (isHistoricCore ? 3.22 : 3.05) + 0.55 + r * 0.55;
        }
        buildings.push({
          id, pts, h, lv: Math.max(1, Math.min(4, Math.round(lv || h / 3.2))),
          style, archetype, roofShape, roofColor, customColor, area, isHistoricCore, isNarrowAlley,
          center: c, name, balconies: !special && (lv || 2) >= 2 && (near || isHistoricCore),
          shop: !special && (Boolean(comm) || near), commKind: comm ? comm.kind : null, hasDehors: comm ? comm.dehors : false
        });
        if (comm && !special) commercialPois.push({ name: name || comm.kind, kind: comm.kind, dehors: comm.dehors, x: c.x, z: c.z, bId: id });
        if (name) addPoi(name, (isChurch || isMadre) ? 'chiesa' : isMun ? 'servizio' : comm ? 'negozio' : 'edificio', c.x, c.z);
      };

      for (const rel of rels) {
        if (!rel.tags?.building || !rel.members) continue;
        for (const m of rel.members) if (m.type === 'way' && (m.role === 'outer' || !m.role)) {
          const w = waysMap.get(m.ref);
          if (w) { seenWays.add(w.id); pushBuilding(w.id, resolvePts(w.nodes), { ...w.tags, ...rel.tags }); }
        }
      }
      for (const w of ways) if (w.tags?.building && !seenWays.has(w.id)) pushBuilding(w.id, resolvePts(w.nodes), w.tags);

      let cmBuilding = buildings.find(b => b.style === 'chiesa-madre');
      if (!cmBuilding) {
        const nearCh = buildings.filter(b => b.style === 'church' && Math.hypot(b.center.x, b.center.z) < 220).sort((a, b) => b.area - a.area);
        if (nearCh.length) { nearCh[0].style = 'chiesa-madre'; nearCh[0].h = Math.max(nearCh[0].h, 18); cmBuilding = nearCh[0]; }
      }

      const worshipNodes = [];
      for (const n of taggedNodes) {
        const t = n.tags || {}, p = latLonToLocal(n.lat, n.lon);
        const comm = classifyCommercial(t);
        if (comm) {
          let nearB = null, bestD2 = 324;
          for (const b of buildings) {
            if (b.style === 'church' || b.style === 'chiesa-madre' || b.style === 'municipio') continue;
            const d2 = (b.center.x - p.x) ** 2 + (b.center.z - p.z) ** 2;
            if (d2 < bestD2) { bestD2 = d2; nearB = b; }
          }
          if (nearB && !nearB.commKind) { nearB.shop = true; nearB.commKind = comm.kind; nearB.hasDehors = comm.dehors; nearB.archetype = 'bar-negozio'; }
          commercialPois.push({ name: t.name || comm.kind, kind: comm.kind, dehors: comm.dehors, x: p.x, z: p.z, bId: nearB ? nearB.id : null });
        }
        if (t.amenity === 'place_of_worship') worshipNodes.push({ name: t.name || 'Chiesa', x: p.x, z: p.z });
        if (t.name) addPoi(t.name, t.amenity === 'place_of_worship' ? 'chiesa' : comm ? 'negozio' : 'luogo', p.x, p.z);
      }

      const findPoi = re => pois.find(p => re.test(p.name));
      const pgCenter = findPoi(/piazza\\s+garibaldi/i) || { x: 0, z: 0 };
      const cmCenter = cmBuilding ? cmBuilding.center : { x: pgCenter.x + 26, z: pgCenter.z - 28 };
      const munMatch = findPoi(/municipio|palazzo\\s+di\\s+citt|comune\\s+di\\s+riesi/i);
      const munCenter = munMatch ? { x: munMatch.x, z: munMatch.z } : { x: pgCenter.x - 32, z: pgCenter.z - 12 };
      const parkObj = plazas.find(pl => pl.park);
      const villaMatch = findPoi(/villa\\s+comunale|giardini\\s+pubblici/i) || (parkObj ? parkObj.center : null);
      const villaCenter = villaMatch ? { x: villaMatch.x, z: villaMatch.z } : { x: pgCenter.x + 175, z: pgCenter.z + 150 };
      const crocMatch = findPoi(/crocifisso/i);
      const crocCenter = crocMatch ? { x: crocMatch.x, z: crocMatch.z } : { x: pgCenter.x - 190, z: pgCenter.z - 110 };
      const sgbMatch = findPoi(/giovanni\\s+bosco|salesian/i);
      const sgbCenter = sgbMatch ? { x: sgbMatch.x, z: sgbMatch.z } : { x: pgCenter.x + 265, z: pgCenter.z + 245 };
      const belvedereCenter = { x: pgCenter.x + 390, z: pgCenter.z - 80 };

      const mainChurchCenters = [cmCenter, crocCenter, sgbCenter];
      const nearMainCh = (x, z) => mainChurchCenters.some(c => Math.hypot(c.x - x, c.z - z) < 38);
      const extraChurches = [];
      for (const b of buildings) if (b.style === 'church' && !nearMainCh(b.center.x, b.center.z) && !extraChurches.some(e => Math.hypot(e.x - b.center.x, e.z - b.center.z) < 30)) extraChurches.push({ x: b.center.x, z: b.center.z });
      for (const wn of worshipNodes) if (!nearMainCh(wn.x, wn.z) && !extraChurches.some(e => Math.hypot(e.x - wn.x, e.z - wn.z) < 30)) extraChurches.push({ x: wn.x, z: wn.z });

      addPoi('Chiesa Madre (Maria SS. della Catena)', 'chiesa', cmCenter.x, cmCenter.z);
      addPoi('Municipio (Palazzo di Città)', 'servizio', munCenter.x, munCenter.z);
      addPoi('Villa Comunale', 'parco', villaCenter.x, villaCenter.z);
      addPoi('Chiesa SS. Crocifisso', 'chiesa', crocCenter.x, crocCenter.z);
      addPoi('Chiesa S. Giovanni Bosco', 'chiesa', sgbCenter.x, sgbCenter.z);
      addPoi('Belvedere (Affaccio su Trabia)', 'panorama', belvedereCenter.x, belvedereCenter.z);
      addPoi('Monumento ai Caduti', 'monumento', pgCenter.x - 10, pgCenter.z + 6);
      pois.sort((a, b) => a.name.localeCompare(b.name, 'it'));

      const freePoiCount = pois.length + commercialPois.length + osmTrees.length + osmLamps.length + osmBenches.length;
      return { buildings, roads, plazas, pois, commercialPois, extraChurches, osmTrees, osmLamps, osmBenches, freePoiCount, pgCenter, cmCenter, munCenter, villaCenter, crocCenter, sgbCenter, belvedereCenter };
    }

    function ensureColor(geo, hex) {
      const cnt = geo.attributes.position.count, c = new THREE.Color(hex), arr = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }

    function safeMerge(geos, preserveColor = false) {
      if (!geos.length) return null;
      const hasCol = preserveColor && geos.some(g => Boolean(g.attributes.color));
      const norm = geos.map(g => {
        const ni = g.index ? g.toNonIndexed() : g;
        if (!ni.attributes.uv) ni.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ni.attributes.position.count * 2), 2));
        if (!ni.attributes.normal) ni.computeVertexNormals();
        if (hasCol && !ni.attributes.color) ensureColor(ni, '#ffffff');
        for (const k of Object.keys(ni.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(hasCol && k === 'color')) ni.deleteAttribute(k);
        return ni;
      });
      const m = mergeGeometries(norm, false); norm.forEach(g => g.dispose()); return m;
    }

    function buildRoadStrip(pts, width, terrain, yOff) {
      if (pts.length < 2) return null;
      const dense = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 6));
        for (let s = 1; s <= steps; s++) { const t = s / steps; dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); }
      }
      const pos = [], uvs = [], hw = width * 0.5, skirt = 0.75; let acc = 0;
      for (let i = 0; i < dense.length - 1; i++) {
        const p0 = dense[i], p1 = dense[i + 1], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = (-dz / len) * hw, nz = (dx / len) * hw;
        const x0L = p0.x + nx, z0L = p0.z + nz, x0R = p0.x - nx, z0R = p0.z - nz, x1L = p1.x + nx, z1L = p1.z + nz, x1R = p1.x - nx, z1R = p1.z - nz;
        const y0L = terrain.getHeight(x0L, z0L) + yOff, y0R = terrain.getHeight(x0R, z0R) + yOff, y1L = terrain.getHeight(x1L, z1L) + yOff, y1R = terrain.getHeight(x1R, z1R) + yOff;
        const v0 = acc / 10; acc += len; const v1 = acc / 10;
        pos.push(x0L,y0L,z0L, x1L,y1L,z1L, x0R,y0R,z0R, x1L,y1L,z1L, x1R,y1R,z1R, x0R,y0R,z0R); uvs.push(0,v0, 0,v1, 1,v0, 0,v1, 1,v1, 1,v0);
        pos.push(x0L,y0L,z0L, x0L,y0L-skirt,z0L, x1L,y1L,z1L, x1L,y1L,z1L, x0L,y0L-skirt,z0L, x1L,y1L-skirt,z1L); uvs.push(0,v0, 0,v0, 0,v1, 0,v1, 0,v0, 0,v1);
        pos.push(x0R,y0R,z0R, x1R,y1R,z1R, x0R,y0R-skirt,z0R, x1R,y1R,z1R, x1R,y1R-skirt,z1R, x0R,y0R-skirt,z0R); uvs.push(1,v0, 1,v1, 1,v0, 1,v1, 1,v1, 1,v0);
      }
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.computeVertexNormals(); return g;
    }

    function buildCurbStrip(pts, roadWidth, terrain) {
      if (pts.length < 2) return null;
      const dense = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 8));
        for (let s = 1; s <= steps; s++) { const t = s / steps; dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); }
      }
      const pos = [], uvs = [], iOff = roadWidth * 0.5, oOff = iOff + 1.45, topO = 0.44, botO = -0.35;
      for (const side of [-1, 1]) for (let i = 0; i < dense.length - 1; i++) {
        const p0 = dense[i], p1 = dense[i + 1], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
        if (len < 0.2) continue;
        const nx = (-dz / len) * side, nz = (dx / len) * side;
        const x0i = p0.x + nx * iOff, z0i = p0.z + nz * iOff, x0o = p0.x + nx * oOff, z0o = p0.z + nz * oOff;
        const x1i = p1.x + nx * iOff, z1i = p1.z + nz * iOff, x1o = p1.x + nx * oOff, z1o = p1.z + nz * oOff;
        const y0i = terrain.getHeight(x0i, z0i), y0o = terrain.getHeight(x0o, z0o), y1i = terrain.getHeight(x1i, z1i), y1o = terrain.getHeight(x1o, z1o);
        pos.push(x0i,y0i+topO,z0i, x1i,y1i+topO,z1i, x0o,y0o+topO,z0o, x1i,y1i+topO,z1i, x1o,y1o+topO,z1o, x0o,y0o+topO,z0o); uvs.push(0,0, 0,1, 1,0, 0,1, 1,1, 1,0);
        pos.push(x0i,y0i+botO,z0i, x0i,y0i+topO,z0i, x1i,y1i+botO,z1i, x1i,y1i+botO,z1i, x0i,y0i+topO,z0i, x1i,y1i+topO,z1i); uvs.push(0,0, 0,1, 1,0, 1,0, 0,1, 1,1);
      }
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.computeVertexNormals(); return g;
    }

    function heightToNormal(heights, w, h, str, rx, ry, aniso) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
      for (let y = 0; y < h; y++) {
        const ym = (y - 1 + h) % h, yp = (y + 1) % h;
        for (let x = 0; x < w; x++) {
          const xm = (x - 1 + w) % w, xp = (x + 1) % w;
          const dx = (heights[y * w + xp] - heights[y * w + xm]) * str, dy = (heights[yp * w + x] - heights[ym * w + x]) * str;
          const inv = 1 / Math.hypot(-dx, -dy, 1), idx = (y * w + x) * 4;
          d[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255); d[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255); d[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255); d[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso; return t;
    }

    function makeWallPbr(variant, aniso) {
      const w = 512, h = 512, c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
      const rc = document.createElement('canvas'); rc.width = w; rc.height = h; const rctx = rc.getContext('2d');
      const hts = new Float32Array(w * h);
      const pal = { white: [[243,238,228],214], cream: [[236,224,202],212], ochre: [[224,190,138],218], tufo: [[198,168,126],238], concrete: [[154,150,143],244] }[variant];
      const [br, bg, bb] = pal[0], baseR = pal[1];
      let s = variant === 'white' ? 11 : variant === 'cream' ? 23 : variant === 'ochre' ? 37 : variant === 'tufo' ? 53 : 71;
      const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      ctx.fillStyle = 'rgb(' + br + ',' + bg + ',' + bb + ')'; ctx.fillRect(0, 0, w, h);
      rctx.fillStyle = 'rgb(' + baseR + ',' + baseR + ',' + baseR + ')'; rctx.fillRect(0, 0, w, h);
      if (variant === 'tufo') {
        const rh = 32, cw = 64;
        for (let y = 0; y < h; y += rh) {
          const off = ((y / rh) % 2) * (cw * 0.5);
          for (let x = -cw; x < w + cw; x += cw) {
            const tn = (rnd() - 0.5) * 26;
            ctx.fillStyle = 'rgb(' + Math.max(0,Math.min(255,Math.round(br+tn))) + ',' + Math.max(0,Math.min(255,Math.round(bg+tn*0.88))) + ',' + Math.max(0,Math.min(255,Math.round(bb+tn*0.72))) + ')';
            ctx.fillRect(x + off + 2, y + 2, cw - 4, rh - 4);
          }
          ctx.fillStyle = 'rgba(115,102,86,0.58)'; ctx.fillRect(0, y, w, 3);
        }
        for (let y = 0; y < h; y += rh) { const off = ((y / rh) % 2) * (cw * 0.5); for (let x = -cw; x < w + cw; x += cw) { ctx.fillStyle = 'rgba(115,102,86,0.52)'; ctx.fillRect(x + off, y, 3, rh); } }
        for (let i = 0; i < 6000; i++) { const px = (rnd() * w) | 0, py = (rnd() * h) | 0, dk = rnd() > 0.38; ctx.fillStyle = dk ? 'rgba(92,74,52,0.16)' : 'rgba(255,244,224,0.12)'; ctx.fillRect(px, py, 2, 2); hts[py * w + px] += dk ? -0.35 : 0.25; }
        for (let py = 0; py < h; py++) { const rm = py % rh, off = (((py / rh) | 0) % 2) * (cw * 0.5); for (let px = 0; px < w; px++) hts[py * w + px] += (rm < 3 || ((px + off) % cw) < 3) ? -0.75 : 0.25; }
      } else if (variant === 'concrete') {
        for (let y = 0; y < h; y += 64) { ctx.fillStyle = 'rgba(55,52,48,0.24)'; ctx.fillRect(0, y, w, 3); for (let px = 0; px < w; px++) { hts[y * w + px] -= 0.45; hts[((y + 1) % h) * w + px] -= 0.45; } }
        for (let i = 0; i < 10000; i++) { const px = (rnd() * w) | 0, py = (rnd() * h) | 0; ctx.fillStyle = rnd() > 0.5 ? 'rgba(225,222,216,0.12)' : 'rgba(50,48,45,0.16)'; ctx.fillRect(px, py, 2, 2); hts[py * w + px] += (rnd() - 0.5) * 0.65; }
      } else {
        for (let i = 0; i < 100; i++) {
          const cx = rnd() * w, cy = rnd() * h, rad = 22 + rnd() * 52, gr = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad), wm = rnd() > 0.45;
          gr.addColorStop(0, wm ? 'rgba(175,146,108,0.08)' : 'rgba(255,250,240,0.09)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = gr; ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
          const rg = Math.min(255, Math.max(165, Math.round(baseR + (wm ? 18 : -16))));
          rctx.fillStyle = 'rgba(' + rg + ',' + rg + ',' + rg + ',0.22)'; rctx.beginPath(); rctx.arc(cx, cy, rad * 0.8, 0, Math.PI * 2); rctx.fill();
        }
        for (const by of [0, 170, 340]) { ctx.fillStyle = 'rgba(138,120,96,0.16)'; ctx.fillRect(0, by, w, 5); for (let px = 0; px < w; px++) { hts[by * w + px] += 0.35; hts[((by + 2) % h) * w + px] += 0.25; } }
        for (let i = 0; i < 65; i++) { ctx.fillStyle = 'rgba(110,92,70,0.055)'; ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 28 + rnd() * 90); }
        for (let i = 0; i < 12000; i++) { const px = (rnd() * w) | 0, py = (rnd() * h) | 0, dk = rnd() > 0.48; ctx.fillStyle = dk ? 'rgba(105,86,62,0.06)' : 'rgba(255,252,245,0.07)'; ctx.fillRect(px, py, 2, 2); hts[py * w + px] += dk ? -0.18 : 0.18; }
      }
      const rep = 0.11;
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(rep, rep); map.anisotropy = aniso;
      const roughnessMap = new THREE.CanvasTexture(rc); roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.repeat.set(rep, rep); roughnessMap.anisotropy = aniso;
      return { map, normalMap: heightToNormal(hts, w, h, (variant === 'tufo' || variant === 'concrete') ? 2.4 : 1.35, rep, rep, aniso), roughnessMap };
    }

    function makeRoofPbr(aniso) {
      const w = 512, h = 512, c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
      const rc = document.createElement('canvas'); rc.width = w; rc.height = h; const rctx = rc.getContext('2d');
      const hts = new Float32Array(w * h); let s = 91; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      const pal = [[186,92,58],[168,82,50],[199,114,72],[152,74,46],[176,98,62],[136,78,52]], tw = 16, th = 32;
      for (let ty = 0; ty < h; ty += th) for (let tx = 0; tx < w; tx += tw) {
        const cl = pal[(rnd() * pal.length) | 0], sh = (rnd() - 0.5) * 18;
        const r = Math.max(0,Math.min(255,Math.round(cl[0]+sh))), g = Math.max(0,Math.min(255,Math.round(cl[1]+sh*0.7))), b = Math.max(0,Math.min(255,Math.round(cl[2]+sh*0.5)));
        const gr = ctx.createLinearGradient(tx, 0, tx + tw, 0);
        gr.addColorStop(0, 'rgb(' + Math.max(0,r-34) + ',' + Math.max(0,g-22) + ',' + Math.max(0,b-16) + ')');
        gr.addColorStop(0.35, 'rgb(' + Math.min(255,r+18) + ',' + Math.min(255,g+14) + ',' + Math.min(255,b+10) + ')');
        gr.addColorStop(0.68, 'rgb(' + r + ',' + g + ',' + b + ')');
        gr.addColorStop(1, 'rgb(' + Math.max(0,r-40) + ',' + Math.max(0,g-26) + ',' + Math.max(0,b-18) + ')');
        ctx.fillStyle = gr; ctx.fillRect(tx, ty, tw, th); ctx.fillStyle = 'rgba(42,14,6,0.36)'; ctx.fillRect(tx, ty + th - 3, tw, 3);
        const rg = Math.round(170 + rnd() * 55); rctx.fillStyle = 'rgb(' + rg + ',' + rg + ',' + rg + ')'; rctx.fillRect(tx + 1, ty + 1, tw - 2, th - 3);
        for (let py = 0; py < th; py++) { const yf = 1 - (py / th) * 0.35; for (let px = 0; px < tw; px++) hts[(ty + py) * w + (tx + px)] = Math.sin((px / tw) * Math.PI) * yf; }
      }
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(0.24, 0.24); map.anisotropy = aniso;
      const roughnessMap = new THREE.CanvasTexture(rc); roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.repeat.set(0.24, 0.24); roughnessMap.anisotropy = aniso;
      return { map, normalMap: heightToNormal(hts, w, h, 2.8, 0.24, 0.24, aniso), roughnessMap };
    }

    function makePavingPbr(kind, aniso) {
      const w = 512, h = 512, c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
      const rc = document.createElement('canvas'); rc.width = w; rc.height = h; const rctx = rc.getContext('2d');
      const hts = new Float32Array(w * h); let s = kind === 'piazza' ? 101 : kind === 'basolato' ? 202 : 303;
      const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      if (kind === 'asphalt') {
        ctx.fillStyle = '#2d3138'; ctx.fillRect(0, 0, w, h); rctx.fillStyle = 'rgb(214,214,214)'; rctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 9000; i++) { const px = (rnd() * w) | 0, py = (rnd() * h) | 0, lt = rnd() > 0.5; ctx.fillStyle = lt ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.09)'; ctx.fillRect(px, py, 2, 2); hts[py * w + px] = lt ? 0.16 : -0.16; }
        ctx.fillStyle = 'rgba(248,248,245,0.78)'; ctx.fillRect(247, 20, 18, 164); ctx.fillRect(247, 276, 18, 164);
        rctx.fillStyle = 'rgb(165,165,165)'; rctx.fillRect(247, 20, 18, 164); rctx.fillRect(247, 276, 18, 164);
        ctx.fillStyle = 'rgba(235,235,230,0.38)'; ctx.fillRect(10, 0, 7, h); ctx.fillRect(w - 17, 0, 7, h);
      } else {
        ctx.fillStyle = kind === 'piazza' ? '#cfc4ae' : '#bdb39d'; ctx.fillRect(0, 0, w, h); rctx.fillStyle = 'rgb(220,220,220)'; rctx.fillRect(0, 0, w, h);
        const rh = kind === 'piazza' ? 32 : 28, cw = kind === 'piazza' ? 48 : 42;
        for (let y = 0; y < h; y += rh) {
          const off = (Math.floor(y / rh) % 2) * (cw * 0.5);
          for (let x = -cw; x < w + cw; x += cw) {
            const v = (kind === 'piazza' ? 204 : 185) + Math.floor(rnd() * 22);
            ctx.fillStyle = 'rgb(' + v + ',' + (v - 8) + ',' + (v - 19) + ')'; ctx.fillRect(x + off + 2, y + 2, cw - 4, rh - 4);
            const rg = Math.round(178 + rnd() * 44); rctx.fillStyle = 'rgb(' + rg + ',' + rg + ',' + rg + ')'; rctx.fillRect(x + off + 2, y + 2, cw - 4, rh - 4);
          }
        }
        for (let py = 0; py < h; py++) { const rm = py % rh, off = (((py / rh) | 0) % 2) * (cw * 0.5); for (let px = 0; px < w; px++) hts[py * w + px] = (rm < 3 || ((px + off) % cw) < 3) ? -0.65 : 0.25 + (rnd() - 0.5) * 0.1; }
      }
      const rep = kind === 'piazza' ? 0.09 : kind === 'basolato' ? 0.18 : 1;
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(rep, rep); map.anisotropy = aniso;
      const roughnessMap = new THREE.CanvasTexture(rc); roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.repeat.set(rep, rep); roughnessMap.anisotropy = aniso;
      return { map, normalMap: heightToNormal(hts, w, h, kind === 'asphalt' ? 1.2 : 2.1, rep, rep, aniso), roughnessMap };
    }

    function makeAoTex(aniso) {
      const c = document.createElement('canvas'); c.width = 64; c.height = 128; const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, 'rgba(18,14,11,0)'); g.addColorStop(0.55, 'rgba(18,14,11,0.34)'); g.addColorStop(0.86, 'rgba(12,9,7,0.56)'); g.addColorStop(1, 'rgba(12,9,7,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 128);
      const t = new THREE.CanvasTexture(c); t.anisotropy = aniso; return t;
    }

    function makeShopSignTex(label) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64; const ctx = c.getContext('2d');
      const pal = {
        BAR: { bg: '#3f2214', fg: '#fbbf24', bd: '#d97706' },
        CAFFÈ: { bg: '#451a03', fg: '#fde68a', bd: '#f59e0b' },
        RISTORANTE: { bg: '#7f1d1d', fg: '#fef2f2', bd: '#f87171' },
        TABACCHI: { bg: '#1e3a8a', fg: '#ffffff', bd: '#93c5fd' },
        PANIFICIO: { bg: '#78350f', fg: '#fef3c7', bd: '#f59e0b' },
        FARMACIA: { bg: '#14532d', fg: '#ffffff', bd: '#4ade80' },
        BANCA: { bg: '#0f172a', fg: '#f8fafc', bd: '#38bdf8' },
        SCUOLA: { bg: '#1e3a8a', fg: '#fef08a', bd: '#facc15' },
        NEGOZIO: { bg: '#1f2937', fg: '#f3f4f6', bd: '#d1d5db' }
      }[label];
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, 256, 64); ctx.strokeStyle = pal.bd; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 248, 56);
      ctx.fillStyle = pal.fg; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 128, 33);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    }

    function makeStreetSignTex(kind) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128; const ctx = c.getContext('2d');
      if (kind === 'oneway') {
        ctx.fillStyle = '#1d4ed8'; ctx.fillRect(12, 12, 104, 104); ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.strokeRect(16, 16, 96, 96);
        ctx.fillStyle = '#fff'; ctx.fillRect(54, 48, 20, 48); ctx.beginPath(); ctx.moveTo(64, 26); ctx.lineTo(90, 54); ctx.lineTo(38, 54); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(26, 54, 76, 20);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    }

    function addChurchMonument(scene, terrain, pos, lookAt, scale, towerSide, domed) {
      const g = new THREE.Group();
      g.position.set(pos.x, terrain.getHeight(pos.x, pos.z), pos.z);
      g.rotation.y = Math.atan2(lookAt.x - pos.x, lookAt.z - pos.z);
      g.scale.setScalar(scale);
      const sMat = new THREE.MeshStandardMaterial({ color: '#efe3cd', roughness: 0.74 });
      const tMat = new THREE.MeshStandardMaterial({ color: '#d8c5a8', roughness: 0.68 });
      const dMat = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.74 });
      const gMat = new THREE.MeshStandardMaterial({ color: '#1e2c3a', emissive: '#ffb85c', emissiveIntensity: 0.2, roughness: 0.14, metalness: 0.75 });
      const rMat = new THREE.MeshStandardMaterial({ color: '#b45a3c', roughness: 0.72 });

      for (let s = 0; s < 3; s++) { const st = new THREE.Mesh(new THREE.BoxGeometry(11.6 - s * 0.8, 0.35, 1.45), tMat); st.position.set(0, 0.18 + s * 0.32, 7.65 - s * 0.65); st.receiveShadow = true; g.add(st); }
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.35, 2.3), tMat); plinth.position.set(0, 0.68, 5.8);
      const fac = new THREE.Mesh(new THREE.BoxGeometry(15.2, 18.8, 2.0), sMat); fac.position.set(0, 9.4, 5.8); fac.castShadow = fac.receiveShadow = true; g.add(plinth, fac);
      for (const px of [-6.4, -2.6, 2.6, 6.4]) {
        const pb = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.85, 0.72), tMat); pb.position.set(px, 1.7, 6.86);
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.95, 16.2, 0.55), tMat); p.position.set(px, 10.1, 6.86);
        const pc = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.7, 0.76), tMat); pc.position.set(px, 18.1, 6.88);
        g.add(pb, p, pc);
      }
      const ent = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.92, 2.45), tMat); ent.position.set(0, 18.8, 5.95); g.add(ent);
      const pedSh = new THREE.Shape([new THREE.Vector2(-7.8,0), new THREE.Vector2(7.8,0), new THREE.Vector2(0,4.2)]);
      const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(pedSh, { depth: 1.6, bevelEnabled: false }), sMat); ped.position.set(0, 19.25, 5.05); ped.castShadow = true; g.add(ped);
      const cv = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), tMat); cv.position.set(0, 24.3, 5.9);
      const ch = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.26, 0.28), tMat); ch.position.set(0, 24.6, 5.9);
      const pf = new THREE.Mesh(new THREE.BoxGeometry(4.1, 5.8, 0.65), tMat); pf.position.set(0, 3.7, 6.75);
      const ph = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.55, 0.9), tMat); ph.position.set(0, 6.75, 6.88);
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.6, 0.48), dMat); door.position.set(0, 3.2, 6.72);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.2, 8, 20), tMat); ring.position.set(0, 13.6, 6.9);
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 0.35, 16), gMat); rose.rotation.x = Math.PI / 2; rose.position.set(0, 13.6, 6.76);
      g.add(cv, ch, pf, ph, door, ring, rose);

      const tx = 9.4 * towerSide, tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 26.5, 4.4), sMat); tower.position.set(tx, 13.25, 3.4); tower.castShadow = true; g.add(tower);
      const ba1 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.8, 4.55), dMat); ba1.position.set(tx, 24.2, 3.4);
      const ba2 = new THREE.Mesh(new THREE.BoxGeometry(4.55, 2.8, 1.7), dMat); ba2.position.set(tx, 24.2, 3.4);
      const bcap = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.7, 4.95), tMat); bcap.position.set(tx, 26.55, 3.4);
      const spire = domed ? new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), rMat) : new THREE.Mesh(new THREE.ConeGeometry(3.1, 4.4, 4), rMat);
      if (!domed) spire.rotation.y = Math.PI / 4;
      spire.position.set(tx, domed ? 28.0 : 29.0, 3.4);
      const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.2, 16), new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.4 }));
      clock.rotation.x = Math.PI / 2; clock.position.set(tx, 20.5, 5.65);
      g.add(ba1, ba2, bcap, spire, clock); scene.add(g);
    }

    function loadSavedOverrides() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch { return {}; }
    }

    async function init() {
      retryBtn.style.display = 'none';
      try {
        const [terrain, osm, wikiPhotos] = await Promise.all([fetchTerrain(), fetchOsm(), fetchWikimediaPhotos()]);
        loaderEl.style.display = 'none';
        apiStatsEl.textContent = osm.buildings.length + ' edifici · ' + osm.roads.length + ' strade · ' + osm.freePoiCount + ' POI gratuiti · ' + terrain.sourceLabel;

        const wrap = document.getElementById('canvas-wrap');
        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        wrap.appendChild(renderer.domElement);

        const scene = new THREE.Scene(), fog = new THREE.FogExp2('#cde0ee', 0.00038);
        scene.fog = fog;
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environmentIntensity = 0.65; pmrem.dispose();

        const maxAniso = renderer.capabilities.getMaxAnisotropy();
        const pg = osm.pgCenter, startY = terrain.getHeight(pg.x, pg.z);
        const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.35, 8500);
        camera.position.set(pg.x - 58, startY + 48, pg.z + 78);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.488;
        controls.target.set(pg.x + 12, startY + 6, pg.z - 12); controls.update();

        const hemi = new THREE.HemisphereLight('#c4dff7', '#9b8264', 0.96); scene.add(hemi);
        const sun = new THREE.DirectionalLight('#fff3db', 2.45);
        sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = sun.shadow.camera.bottom = -420; sun.shadow.camera.right = sun.shadow.camera.top = 420; sun.shadow.camera.far = 1700;
        sun.shadow.bias = -0.00042; sun.shadow.normalBias = 0.025; sun.shadow.radius = 2.6;
        scene.add(sun); scene.add(sun.target);

        const piazzaLights = [[pg.x-18,pg.z-12],[pg.x+18,pg.z-12],[pg.x-16,pg.z+14],[pg.x+16,pg.z+14],[pg.x+28,pg.z-42]].map(([lx, lz]) => {
          const pl = new THREE.PointLight('#ffae52', 0, 56, 1.65); pl.position.set(lx, terrain.getHeight(lx, lz) + 5.6, lz); scene.add(pl); return pl;
        });

        const skyMat = new THREE.ShaderMaterial({
          side: THREE.BackSide, depthWrite: false,
          uniforms: { topColor: { value: new THREE.Color('#2767b0') }, horizonColor: { value: new THREE.Color('#cde0ee') } },
          vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
          fragmentShader: 'uniform vec3 topColor; uniform vec3 horizonColor; varying vec3 vW; void main(){ float h=clamp(normalize(vW).y,0.0,1.0); gl_FragColor=vec4(mix(horizonColor,topColor,pow(h,0.5)),1.0); }'
        });
        const sky = new THREE.Mesh(new THREE.SphereGeometry(6200, 24, 14), skyMat); scene.add(sky);

        // Terrain + Monte Trabia Tallarita horizon ridges
        const tGeo = new THREE.PlaneGeometry(5000, 5000, 150, 150); tGeo.rotateX(-Math.PI / 2);
        const tPos = tGeo.attributes.position, tCol = new Float32Array(tPos.count * 3), cA = new THREE.Color(), cB = new THREE.Color();
        for (let i = 0; i < tPos.count; i++) {
          const x = tPos.getX(i), z = tPos.getZ(i), d = Math.hypot(x, z);
          let h = terrain.getHeight(x, z); if (d > 2300) h -= (d - 2300) * 0.02; tPos.setY(i, h);
          cB.set(Math.sin(x * 0.007) * Math.cos(z * 0.007) > 0.25 ? '#cec4aa' : '#969a6b');
          cA.set('#bfb5a0').lerp(cB, Math.min(1, Math.max(0, (d - 620) / 700)));
          tCol[i * 3] = cA.r; tCol[i * 3 + 1] = cA.g; tCol[i * 3 + 2] = cA.b;
        }
        tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3)); tGeo.computeVertexNormals();
        const tMesh = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 })); tMesh.receiveShadow = true; scene.add(tMesh);

        const ridgeMat = new THREE.MeshStandardMaterial({ color: '#9c9582', roughness: 0.95 });
        for (const [rx, rz, sx, sy, sz, mine] of [[2950,-1450,1200,235,760,true],[3250,650,1250,185,850,false],[-2900,-1800,1300,195,900,false],[400,-3400,1600,215,950,false]]) {
          const mg = new THREE.ConeGeometry(1, 1, 7); mg.scale(sx, sy, sz);
          const mm = new THREE.Mesh(mg, ridgeMat), bh = terrain.getHeight(rx, rz) + sy * 0.25 - 35;
          mm.position.set(rx, bh, rz); scene.add(mm);
          if (mine) {
            const tm = new THREE.MeshStandardMaterial({ color: '#5c534a', roughness: 0.85 });
            const hf = new THREE.Mesh(new THREE.BoxGeometry(18, 42, 18), tm); hf.position.set(rx - 120, bh + sy * 0.35, rz + 80);
            const ch = new THREE.Mesh(new THREE.CylinderGeometry(4, 7, 52, 8), tm); ch.position.set(rx - 70, bh + sy * 0.36, rz + 100);
            scene.add(hf, ch);
          }
        }

        // Plazas + 3D Roads + Curbs + Staircases
        const piazzaPbr = makePavingPbr('piazza', maxAniso), basolatoPbr = makePavingPbr('basolato', maxAniso), aspPbr = makePavingPbr('asphalt', maxAniso);
        const piazzaGeos = [], parkGeos = [];
        for (const pl of osm.plazas) {
          const sp = [];
          for (const p of pl.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.3) sp.push(new THREE.Vector2(p.x, -p.z));
          if (sp.length < 3) continue;
          const g = new THREE.ShapeGeometry(new THREE.Shape(sp)); g.rotateX(-Math.PI / 2);
          const pos = g.attributes.position, yo = pl.park ? 0.22 : 0.32;
          for (let i = 0; i < pos.count; i++) pos.setY(i, terrain.getHeight(pos.getX(i), pos.getZ(i)) + yo);
          g.computeVertexNormals();
          if (pl.park) parkGeos.push(g); else piazzaGeos.push(g);
        }
        const pgPlane = new THREE.PlaneGeometry(58, 44, 14, 14); pgPlane.rotateX(-Math.PI / 2);
        const pgPos = pgPlane.attributes.position;
        for (let i = 0; i < pgPos.count; i++) { const wx = pgPos.getX(i) + pg.x, wz = pgPos.getZ(i) + pg.z; pgPos.setXYZ(i, wx, terrain.getHeight(wx, wz) + 0.33, wz); }
        pgPlane.computeVertexNormals(); piazzaGeos.push(pgPlane);
        const mPiaz = safeMerge(piazzaGeos);
        if (mPiaz) { const m = new THREE.Mesh(mPiaz, new THREE.MeshStandardMaterial({ map: piazzaPbr.map, normalMap: piazzaPbr.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: piazzaPbr.roughnessMap, color: '#e5dbc9', roughness: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); m.receiveShadow = true; scene.add(m); }
        const mPark = safeMerge(parkGeos);
        if (mPark) { const m = new THREE.Mesh(mPark, new THREE.MeshStandardMaterial({ color: '#637e49', roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m); }

        const roadBuckets = { corso: [], pedestrian: [], footway: [], primary: [], secondary: [], tertiary: [], residential: [], service: [] };
        const curbGeos = [], cwSpots = [], parkSpots = [], stairSteps = [];
        for (const r of osm.roads) {
          const yOff = r.cls === 'corso' ? 0.34 : r.cls === 'pedestrian' ? 0.31 : r.cls === 'primary' ? 0.30 : r.cls === 'secondary' ? 0.28 : r.cls === 'tertiary' ? 0.26 : r.cls === 'residential' ? 0.24 : r.cls === 'footway' ? 0.23 : 0.21;
          if (r.cls !== 'steps') { const g = buildRoadStrip(r.pts, r.width, terrain, yOff); if (g) roadBuckets[r.cls].push(g); }
          if (r.isMain || r.cls === 'secondary') { const cg = buildCurbStrip(r.pts, r.width, terrain); if (cg) curbGeos.push(cg); }
          for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i], b = r.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
            if (len < 1.5) continue;
            const ang = Math.atan2(dx, dz), grade = Math.abs(terrain.getHeight(b.x, b.z) - terrain.getHeight(a.x, a.z)) / len;
            if ((r.cls === 'steps' || ((r.cls === 'service' || r.cls === 'pedestrian' || r.cls === 'footway') && grade > 0.13 && Math.hypot(a.x, a.z) < 550)) && stairSteps.length < 700) {
              const cnt = Math.min(28, Math.max(4, Math.floor(len / 0.8)));
              for (let s = 0; s < cnt; s++) { const t = (s + 0.5) / cnt, sx = a.x + dx * t, sz = a.z + dz * t; stairSteps.push({ x: sx, y: terrain.getHeight(sx, sz) + 0.28, z: sz, ang, w: Math.min(3.6, r.width) }); }
            }
            if ((r.isMain || r.cls === 'secondary') && len > 12 && i % 2 === 0 && cwSpots.length < 95) cwSpots.push({ x: a.x + dx * (4.5 / len), z: a.z + dz * (4.5 / len), ang, w: r.width * 0.78 });
            if (len > 18 && r.cls !== 'service' && r.cls !== 'pedestrian' && r.cls !== 'footway' && r.cls !== 'steps' && parkSpots.length < 260) {
              const mx = (a.x + b.x) * 0.5 + (-dz / len) * (r.width * 0.36), mz = (a.z + b.z) * 0.5 + (dx / len) * (r.width * 0.36);
              parkSpots.push({ x: mx, z: mz, ang, blue: r.isMain || Math.hypot(mx, mz) < 280 });
            }
          }
        }
        for (const [k, col, pbr, ro] of [['corso','#e2d8c6',basolatoPbr,0.78],['pedestrian','#d8ceba',basolatoPbr,0.8],['footway','#d0c6b2',basolatoPbr,0.84],['primary','#424750',aspPbr,0.86],['secondary','#4c515a',aspPbr,0.88],['tertiary','#585c65',aspPbr,0.89],['residential','#61666f',aspPbr,0.91],['service','#918879',basolatoPbr,0.92]]) {
          const m = safeMerge(roadBuckets[k]);
          if (m) { const mesh = new THREE.Mesh(m, new THREE.MeshStandardMaterial({ map: pbr.map, normalMap: pbr.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: pbr.roughnessMap, color: col, roughness: ro, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); mesh.receiveShadow = true; scene.add(mesh); }
        }
        const mCurb = safeMerge(curbGeos);
        if (mCurb) { const m = new THREE.Mesh(mCurb, new THREE.MeshStandardMaterial({ color: '#d8cfbd', roughness: 0.82, side: THREE.DoubleSide })); m.receiveShadow = true; scene.add(m); }

        const dummy = new THREE.Object3D(), colTmp = new THREE.Color();
        if (stairSteps.length) {
          const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.28, 0.65), new THREE.MeshStandardMaterial({ color: '#cfc5b2', roughness: 0.84 }), stairSteps.length);
          stairSteps.forEach((st, i) => { dummy.position.set(st.x, st.y, st.z); dummy.rotation.set(0, st.ang, 0); dummy.scale.set(st.w, 1, 1); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
          inst.instanceMatrix.needsUpdate = true; inst.computeBoundingSphere(); scene.add(inst);
        }
        if (cwSpots.length) {
          const sg = new THREE.PlaneGeometry(0.55, 2.6); sg.rotateX(-Math.PI / 2);
          const inst = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.72, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5 }), cwSpots.length * 5);
          let idx = 0;
          for (const cw of cwSpots) {
            const px = Math.cos(cw.ang), pz = -Math.sin(cw.ang);
            for (let s = -2; s <= 2; s++) {
              const sx = cw.x + px * (s * (cw.w / 5)), sz = cw.z + pz * (s * (cw.w / 5)), sl = terrain.getSlope(sx, sz);
              dummy.position.set(sx, terrain.getHeight(sx, sz) + 0.36, sz); dummy.rotation.set(-sl.dz * 0.7, cw.ang, sl.dx * 0.7); dummy.scale.setScalar(1); dummy.updateMatrix();
              inst.setMatrixAt(idx++, dummy.matrix);
            }
          }
          inst.instanceMatrix.needsUpdate = true; inst.computeBoundingSphere(); scene.add(inst);
        }
        if (parkSpots.length) {
          const pg2 = new THREE.PlaneGeometry(0.16, 4.6); pg2.rotateX(-Math.PI / 2);
          const inst = new THREE.InstancedMesh(pg2, new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5 }), parkSpots.length);
          parkSpots.forEach((ps, i) => { dummy.position.set(ps.x, terrain.getHeight(ps.x, ps.z) + 0.33, ps.z); dummy.rotation.set(0, ps.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); inst.setColorAt(i, colTmp.set(ps.blue ? '#2563eb' : '#f8fafc')); });
          inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true; inst.computeBoundingSphere(); scene.add(inst);
        }

        // Shared Materials & Cached PBR Textures for Dynamic Buildings Rebuild
        const pbrWhite = makeWallPbr('white', maxAniso), pbrCream = makeWallPbr('cream', maxAniso), pbrOchre = makeWallPbr('ochre', maxAniso), pbrTufo = makeWallPbr('tufo', maxAniso), pbrConcrete = makeWallPbr('concrete', maxAniso);
        const roofPbr = makeRoofPbr(maxAniso), aoTex = makeAoTex(maxAniso), shopTexCache = {};
        const glassLitMat = new THREE.MeshStandardMaterial({ color: '#1b2632', emissive: '#ffbe66', emissiveIntensity: 0, roughness: 0.08, metalness: 0.85, envMapIntensity: 1.45 });
        const vitrineMat = new THREE.MeshStandardMaterial({ color: '#18222c', emissive: '#ffb85c', emissiveIntensity: 0.25, roughness: 0.14, metalness: 0.72, envMapIntensity: 1.35 });
        const lampMat = new THREE.MeshStandardMaterial({ color: '#fff4d4', emissive: '#ffaa38', emissiveIntensity: 0.15, roughness: 0.25 });

        const buildingsGroup = new THREE.Group(); scene.add(buildingsGroup);
        const buildingById = new Map(), baseBuildingMap = new Map(), buildingTriMap = new Map();
        let buildingHitMeshes = [], selectedHighlight = null, selectedBuildingId = null, editMode = false;
        let overrides = loadSavedOverrides();

        for (const b of osm.buildings) {
          buildingById.set(b.id, b);
          baseBuildingMap.set(b.id, { style: b.style, archetype: b.archetype, lv: b.lv, h: b.h, roofShape: b.roofShape, customColor: b.customColor, balconies: b.balconies, shop: b.shop });
        }

        function applyOverridesToData() {
          for (const b of osm.buildings) {
            const base = baseBuildingMap.get(b.id), ov = overrides[b.id];
            if (!ov) { Object.assign(b, base); continue; }
            const arch = ov.archetype || base.archetype;
            b.archetype = arch;
            b.lv = ov.levels || base.lv;
            b.h = ov.levels ? Math.max(3.4, ov.levels * 3.18) : base.h;
            b.customColor = ov.customColor || base.customColor;
            if (arch === 'palazzo-storico') { b.style = (base.style === 'ochre' || base.style === 'cream' || base.style === 'white') ? base.style : 'cream'; b.roofShape = 'pitched'; b.balconies = true; b.shop = base.shop; }
            else if (arch === 'casa-vicolo') { b.style = base.style === 'tufo' ? 'tufo' : 'ochre'; b.roofShape = 'pitched'; b.balconies = true; b.shop = false; }
            else if (arch === 'chiesa-monumento') { b.style = (base.style === 'chiesa-madre' || base.style === 'municipio') ? base.style : 'church'; b.roofShape = 'pitched'; b.balconies = false; b.shop = false; }
            else if (arch === 'bar-negozio') { b.style = base.style === 'concrete' ? 'cream' : base.style; b.roofShape = base.roofShape; b.balconies = true; b.shop = true; if (!b.commKind) b.commKind = 'BAR'; }
            else if (arch === 'cemento-tufo') { b.style = b.id % 2 === 0 ? 'concrete' : 'tufo'; b.roofShape = 'flat'; b.balconies = false; b.shop = false; }
          }
        }

        function buildBuildingsMesh() {
          const keep = new Set([glassLitMat, vitrineMat, lampMat]);
          while (buildingsGroup.children.length) {
            const ch = buildingsGroup.children[0]; buildingsGroup.remove(ch);
            ch.traverse(o => { if (o.isMesh || o.isInstancedMesh) { o.geometry.dispose(); if (o.material && !keep.has(o.material)) o.material.dispose(); } });
          }
          buildingHitMeshes = []; buildingTriMap.clear();
          const buckets = { white: [], cream: [], ochre: [], tufo: [], concrete: [], church: [], 'chiesa-madre': [], municipio: [] };
          const roofs = [], flatRoofs = [], cornices = [], aoPos = [], aoUv = [], balSpots = [], winSpots = [], doorSpots = [], wallLampSpots = [], shopSpots = [], osmDehorsSpots = [];
          const fallbackSigns = ['BAR', 'TABACCHI', 'PANIFICIO', 'FARMACIA', 'BANCA'], awCols = ['#993d2b','#2f4f4f','#b45309','#3f6212','#1e3a5f'], shutCols = ['#2d4d36','#5b3a24','#3b4a54','#4a3525'];

          for (const b of osm.buildings) {
            const sp = [];
            for (const p of b.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.25) sp.push(new THREE.Vector2(p.x, -p.z));
            if (sp.length < 3 || Math.abs(THREE.ShapeUtils.area(sp)) < 2) continue;
            let minY = Infinity, maxY = -Infinity;
            for (const p of b.pts) { const h = terrain.getHeight(p.x, p.z); if (h < minY) minY = h; if (h > maxY) maxY = h; }
            const ch = terrain.getHeight(b.center.x, b.center.z); minY = Math.min(minY, ch); maxY = Math.max(maxY, ch);
            const baseY = minY - 3.2, topY = maxY + b.h, shape = new THREE.Shape(sp);
            const wg = new THREE.ExtrudeGeometry(shape, { depth: Math.max(2.6, topY - baseY), bevelEnabled: false, curveSegments: 1 });
            wg.rotateX(-Math.PI / 2); wg.translate(0, baseY, 0);
            if (b.customColor) ensureColor(wg, b.customColor);
            const tgt = (b.customColor && b.style !== 'tufo' && b.style !== 'concrete') ? 'white' : b.style;
            buckets[tgt].push({ geo: wg, id: b.id });

            const cg = new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.24, bevelSegments: 1, curveSegments: 1 });
            cg.rotateX(-Math.PI / 2); cg.translate(0, topY - 0.12, 0); cornices.push(cg);

            if (b.roofShape === 'flat') {
              const fg = new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.1, bevelSegments: 1, curveSegments: 1 });
              fg.rotateX(-Math.PI / 2); fg.translate(0, topY + 0.14, 0);
              if (b.roofColor) ensureColor(fg, b.roofColor);
              flatRoofs.push(fg);
            } else {
              const rg = new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: true, bevelThickness: (b.style === 'church' || b.style === 'chiesa-madre') ? 1.85 : 1.25, bevelSize: -0.62, bevelSegments: 2, curveSegments: 1 });
              rg.rotateX(-Math.PI / 2); rg.translate(0, topY + 0.16, 0);
              if (b.roofColor) ensureColor(rg, b.roofColor);
              roofs.push(rg);
            }

            if (aoPos.length < 320000) {
              for (let i = 0; i < b.pts.length; i++) {
                const p0 = b.pts[i], p1 = b.pts[(i + 1) % b.pts.length], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
                if (len < 0.8) continue;
                let nx = -dz / len, nz = dx / len;
                if (nx * ((p0.x + p1.x) * 0.5 - b.center.x) + nz * ((p0.z + p1.z) * 0.5 - b.center.z) < 0) { nx = -nx; nz = -nz; }
                const y0 = terrain.getHeight(p0.x, p0.z) + 0.12, y1 = terrain.getHeight(p1.x, p1.z) + 0.12;
                const gx0 = p0.x + nx * 0.58, gz0 = p0.z + nz * 0.58, gx1 = p1.x + nx * 0.58, gz1 = p1.z + nz * 0.58;
                const wx0 = p0.x + nx * 0.04, wz0 = p0.z + nz * 0.04, wx1 = p1.x + nx * 0.04, wz1 = p1.z + nz * 0.04;
                aoPos.push(wx0,y0+0.14,wz0, gx0,y0+0.12,gz0, wx1,y1+0.14,wz1, wx1,y1+0.14,wz1, gx0,y0+0.12,gz0, gx1,y1+0.12,gz1); aoUv.push(0,0.25, 0,1, 1,0.25, 1,0.25, 0,1, 1,1);
                aoPos.push(wx0,y0+0.92,wz0, wx0,y0+0.14,wz0, wx1,y1+0.92,wz1, wx1,y1+0.92,wz1, wx0,y0+0.14,wz0, wx1,y1+0.14,wz1); aoUv.push(0,0, 0,0.25, 1,0, 1,0, 0,0.25, 1,0.25);
              }
            }

            const isSpecial = b.style === 'church' || b.style === 'chiesa-madre' || b.style === 'municipio';
            if (!isSpecial && b.pts.length >= 3) {
              let bestI = 0, bestL = 0; const edges = [];
              for (let i = 0; i < b.pts.length; i++) {
                const p0 = b.pts[i], p1 = b.pts[(i + 1) % b.pts.length], l = Math.hypot(p1.x - p0.x, p1.z - p0.z);
                if (l > 4.2) { edges.push({ i, l }); if (l > bestL) { bestL = l; bestI = i; } }
              }
              const sCol = shutCols[b.id % shutCols.length];
              for (let fe = 0; fe < Math.min(2, edges.length) && winSpots.length < 4400; fe++) {
                const ed = edges[fe], p0 = b.pts[ed.i], p1 = b.pts[(ed.i + 1) % b.pts.length], ex = p1.x - p0.x, ez = p1.z - p0.z;
                let nx = -ez / ed.l, nz = ex / ed.l;
                if (nx * ((p0.x + p1.x) * 0.5 - b.center.x) + nz * ((p0.z + p1.z) * 0.5 - b.center.z) < 0) { nx = -nx; nz = -nz; }
                const ang = Math.atan2(nx, nz), wRow = Math.min(4, Math.max(1, Math.floor((ed.l - 1.4) / 3.1)));
                for (let fl = 0; fl < Math.min(4, b.lv); fl++) {
                  if (fl === 0 && fe === 0) continue;
                  const wy = maxY + fl * 3.15 + 1.48;
                  if (wy > topY - 1.25) continue;
                  for (let wi = 0; wi < wRow && winSpots.length < 4400; wi++) {
                    const t = (wi + 1) / (wRow + 1);
                    winSpots.push({ x: p0.x + ex * t + nx * 0.09, y: wy, z: p0.z + ez * t + nz * 0.09, ang, lit: ((b.id * 7 + fl * 5 + wi * 3) % 100) < 38, sCol });
                  }
                }
              }
              if (bestL > 4.2) {
                const p0 = b.pts[bestI], p1 = b.pts[(bestI + 1) % b.pts.length], ex = p1.x - p0.x, ez = p1.z - p0.z;
                const mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
                let nx = -ez / bestL, nz = ex / bestL;
                if (nx * (mx - b.center.x) + nz * (mz - b.center.z) < 0) { nx = -nx; nz = -nz; }
                const ang = Math.atan2(nx, nz);
                if (b.balconies && balSpots.length < 1800) {
                  for (let fl = 1; fl <= Math.min(3, b.lv - 1); fl++) {
                    const fy = maxY + fl * 3.15 + 0.15;
                    if (fy < topY - 1) balSpots.push({ x: mx + nx * 0.42, y: fy, z: mz + nz * 0.42, ang, narrow: b.archetype === 'casa-vicolo' });
                  }
                }
                if (b.shop && shopSpots.length < 240) {
                  const sx = mx + nx * 0.45, sz = mz + nz * 0.45, kind = b.commKind || fallbackSigns[b.id % 5];
                  const hasDehors = Boolean(b.hasDehors || kind === 'BAR' || kind === 'CAFFÈ' || kind === 'RISTORANTE');
                  shopSpots.push({ x: sx, y: terrain.getHeight(sx, sz), z: sz, ang, col: awCols[b.id % 5], kind });
                  if (hasDehors && osmDehorsSpots.length < 120) {
                    const dx = sx + nx * 2.4, dz = sz + nz * 2.4;
                    osmDehorsSpots.push({ x: dx, y: terrain.getHeight(dx, dz) + 0.32, z: dz, col: (kind === 'BAR' || kind === 'CAFFÈ') ? '#b45309' : '#f5efe2' });
                  }
                } else if (doorSpots.length < 2200) {
                  const dx = mx + nx * 0.12, dz = mz + nz * 0.12, dy = terrain.getHeight(dx, dz);
                  doorSpots.push({ x: dx, y: dy, z: dz, ang, hasStep: b.isNarrowAlley || b.archetype === 'casa-vicolo' });
                  if ((b.isNarrowAlley || b.archetype === 'casa-vicolo') && b.id % 2 === 0 && wallLampSpots.length < 480) {
                    wallLampSpots.push({ x: dx + nx * 0.12, y: dy + 3.45, z: dz + nz * 0.12, ang });
                  }
                }
              }
            }
          }

          for (const cp of osm.commercialPois) {
            if (cp.bId || shopSpots.length >= 260) continue;
            shopSpots.push({ x: cp.x, y: terrain.getHeight(cp.x, cp.z), z: cp.z, ang: Math.atan2(-cp.x, -cp.z), col: '#b45309', kind: cp.kind });
            if (cp.dehors && osmDehorsSpots.length < 130) osmDehorsSpots.push({ x: cp.x + 2.1, y: terrain.getHeight(cp.x + 2.1, cp.z + 2.1) + 0.32, z: cp.z + 2.1, col: '#f5efe2' });
          }

          for (const [st, pbr, col, ns, ro] of [['white',pbrWhite,'#ffffff',0.55,0.85],['cream',pbrCream,'#ffffff',0.6,0.84],['ochre',pbrOchre,'#ffffff',0.65,0.86],['tufo',pbrTufo,'#ffffff',0.95,0.92],['concrete',pbrConcrete,'#ffffff',0.9,0.95],['church',pbrCream,'#f3e7d1',0.6,0.78],['chiesa-madre',pbrCream,'#f5ead6',0.65,0.74],['municipio',pbrCream,'#efe2cb',0.6,0.76]]) {
            const items = buckets[st]; if (!items.length) continue;
            const ranges = [], geos = []; let cur = 0;
            for (const it of items) {
              const g = it.geo.index ? it.geo.toNonIndexed() : it.geo, tc = g.attributes.position.count / 3;
              ranges.push({ startTri: cur, endTri: cur + tc, id: it.id }); cur += tc; geos.push(g);
            }
            const m = safeMerge(geos, true);
            if (m) {
              const mesh = new THREE.Mesh(m, new THREE.MeshStandardMaterial({ map: pbr.map, normalMap: pbr.normalMap, normalScale: new THREE.Vector2(ns, ns), roughnessMap: pbr.roughnessMap, color: col, vertexColors: true, roughness: ro, metalness: 0.02 }));
              mesh.castShadow = mesh.receiveShadow = true; buildingsGroup.add(mesh);
              buildingHitMeshes.push(mesh); buildingTriMap.set(mesh.uuid, ranges);
            }
          }
          const mCorn = safeMerge(cornices);
          if (mCorn) { const m = new THREE.Mesh(mCorn, new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.78 })); m.castShadow = m.receiveShadow = true; buildingsGroup.add(m); }
          const mRoofs = safeMerge(roofs, true);
          if (mRoofs) { const m = new THREE.Mesh(mRoofs, new THREE.MeshStandardMaterial({ map: roofPbr.map, normalMap: roofPbr.normalMap, normalScale: new THREE.Vector2(1.05, 1.05), roughnessMap: roofPbr.roughnessMap, color: '#d4744c', vertexColors: true, roughness: 0.75 })); m.castShadow = m.receiveShadow = true; buildingsGroup.add(m); }
          const mFlat = safeMerge(flatRoofs, true);
          if (mFlat) { const m = new THREE.Mesh(mFlat, new THREE.MeshStandardMaterial({ map: pbrConcrete.map, normalMap: pbrConcrete.normalMap, normalScale: new THREE.Vector2(0.75, 0.75), roughnessMap: pbrConcrete.roughnessMap, color: '#c9c1b3', vertexColors: true, roughness: 0.9 })); m.castShadow = m.receiveShadow = true; buildingsGroup.add(m); }

          if (aoPos.length) {
            const aoG = new THREE.BufferGeometry(); aoG.setAttribute('position', new THREE.Float32BufferAttribute(aoPos, 3)); aoG.setAttribute('uv', new THREE.Float32BufferAttribute(aoUv, 2));
            buildingsGroup.add(new THREE.Mesh(aoG, new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6 })));
          }

          if (winSpots.length) {
            const ft = new THREE.BoxGeometry(1.16, 0.1, 0.18).translate(0, 0.74, 0.02), fb = new THREE.BoxGeometry(1.24, 0.1, 0.26).translate(0, -0.74, 0.06);
            const fl = new THREE.BoxGeometry(0.1, 1.44, 0.16).translate(-0.53, 0, 0.02), fr = new THREE.BoxGeometry(0.1, 1.44, 0.16).translate(0.53, 0, 0.02), fm = new THREE.BoxGeometry(0.05, 1.38, 0.08).translate(0, 0, 0.02);
            const wfG = safeMerge([ft, fb, fl, fr, fm]), glG = new THREE.BoxGeometry(0.96, 1.38, 0.06).translate(0, 0, -0.01);
            const sL = new THREE.BoxGeometry(0.45, 1.38, 0.05).translate(-0.225, 0, 0); sL.rotateY(-0.42); sL.translate(-0.56, 0, 0.08);
            const sR = new THREE.BoxGeometry(0.45, 1.38, 0.05).translate(0.225, 0, 0); sR.rotateY(0.42); sR.translate(0.56, 0, 0.08);
            const wfI = new THREE.InstancedMesh(wfG, new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.8 }), winSpots.length);
            const shI = new THREE.InstancedMesh(safeMerge([sL, sR]), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 }), winSpots.length);
            const glassDarkMat = new THREE.MeshStandardMaterial({ color: '#16202a', roughness: 0.08, metalness: 0.85, envMapIntensity: 1.45 });
            winSpots.forEach((ws, i) => { dummy.position.set(ws.x, ws.y, ws.z); dummy.rotation.set(0, ws.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); wfI.setMatrixAt(i, dummy.matrix); shI.setMatrixAt(i, dummy.matrix); shI.setColorAt(i, colTmp.set(ws.sCol)); });
            wfI.instanceMatrix.needsUpdate = shI.instanceMatrix.needsUpdate = true; if (shI.instanceColor) shI.instanceColor.needsUpdate = true; wfI.computeBoundingSphere(); shI.computeBoundingSphere(); buildingsGroup.add(wfI, shI);
            for (const [list, mat] of [[winSpots.filter(w => w.lit), glassLitMat], [winSpots.filter(w => !w.lit), glassDarkMat]]) {
              if (!list.length) continue;
              const gi = new THREE.InstancedMesh(glG, mat, list.length);
              list.forEach((ws, i) => { dummy.position.set(ws.x, ws.y, ws.z); dummy.rotation.set(0, ws.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); gi.setMatrixAt(i, dummy.matrix); });
              gi.instanceMatrix.needsUpdate = true; gi.computeBoundingSphere(); buildingsGroup.add(gi);
            }
          }

          if (doorSpots.length) {
            const jL = new THREE.BoxGeometry(0.2, 2.38, 0.28).translate(-0.62, 1.19, 0.05), jR = new THREE.BoxGeometry(0.2, 2.38, 0.28).translate(0.62, 1.19, 0.05);
            const li = new THREE.BoxGeometry(1.52, 0.24, 0.34).translate(0, 2.46, 0.08), th = new THREE.BoxGeometry(1.48, 0.12, 0.36).translate(0, 0.06, 0.08);
            const dL = new THREE.BoxGeometry(0.5, 2.24, 0.12).translate(-0.26, 1.18, -0.02), dR = new THREE.BoxGeometry(0.5, 2.24, 0.12).translate(0.26, 1.18, -0.02);
            const dfI = new THREE.InstancedMesh(safeMerge([jL, jR, li, th]), new THREE.MeshStandardMaterial({ color: '#d8ceb9', roughness: 0.8 }), doorSpots.length);
            const dpI = new THREE.InstancedMesh(safeMerge([dL, dR]), new THREE.MeshStandardMaterial({ color: '#462b19', roughness: 0.72 }), doorSpots.length);
            const dhI = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.08, 0.06).translate(0, 1.15, 0.06), new THREE.MeshStandardMaterial({ color: '#c49a45', roughness: 0.35, metalness: 0.85 }), doorSpots.length);
            doorSpots.forEach((ds, i) => { dummy.position.set(ds.x, ds.y + (ds.hasStep ? 0.24 : 0.15), ds.z); dummy.rotation.set(0, ds.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); dfI.setMatrixAt(i, dummy.matrix); dpI.setMatrixAt(i, dummy.matrix); dhI.setMatrixAt(i, dummy.matrix); });
            dfI.instanceMatrix.needsUpdate = dpI.instanceMatrix.needsUpdate = dhI.instanceMatrix.needsUpdate = true; buildingsGroup.add(dfI, dpI, dhI);
            const stepDoors = doorSpots.filter(d => d.hasStep);
            if (stepDoors.length) {
              const stI = new THREE.InstancedMesh(new THREE.BoxGeometry(1.75, 0.28, 0.72).translate(0, 0.14, 0.34), new THREE.MeshStandardMaterial({ color: '#cfc4af', roughness: 0.88 }), stepDoors.length);
              stepDoors.forEach((ds, i) => { dummy.position.set(ds.x, ds.y, ds.z); dummy.rotation.set(0, ds.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); stI.setMatrixAt(i, dummy.matrix); });
              stI.instanceMatrix.needsUpdate = true; buildingsGroup.add(stI);
            }
          }

          if (wallLampSpots.length) {
            const armG = new THREE.BoxGeometry(0.08, 0.08, 0.44).translate(0, 0, 0.22), hoodG = new THREE.ConeGeometry(0.22, 0.16, 6).translate(0, 0.08, 0.42);
            const armI = new THREE.InstancedMesh(safeMerge([armG, hoodG]), new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.42, metalness: 0.8 }), wallLampSpots.length);
            const bulbI = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 6).translate(0, -0.04, 0.42), lampMat, wallLampSpots.length);
            wallLampSpots.forEach((wl, i) => { dummy.position.set(wl.x, wl.y, wl.z); dummy.rotation.set(0, wl.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); armI.setMatrixAt(i, dummy.matrix); bulbI.setMatrixAt(i, dummy.matrix); });
            armI.instanceMatrix.needsUpdate = bulbI.instanceMatrix.needsUpdate = true; buildingsGroup.add(armI, bulbI);
          }

          if (balSpots.length) {
            const slabMain = new THREE.BoxGeometry(2.34, 0.16, 0.92), cL = new THREE.BoxGeometry(0.18, 0.32, 0.72).translate(-0.85, -0.22, -0.08), cR = new THREE.BoxGeometry(0.18, 0.32, 0.72).translate(0.85, -0.22, -0.08);
            const rf = new THREE.BoxGeometry(2.34, 0.06, 0.06).translate(0, 0.94, 0.43), rm = new THREE.BoxGeometry(2.3, 0.035, 0.035).translate(0, 0.52, 0.43);
            const rl = new THREE.BoxGeometry(0.055, 0.06, 0.88).translate(-1.14, 0.94, 0), rr = new THREE.BoxGeometry(0.055, 0.06, 0.88).translate(1.14, 0.94, 0), bars = [rf, rm, rl, rr];
            for (let bx = -1.04; bx <= 1.05; bx += 0.26) bars.push(new THREE.BoxGeometry(0.035, 0.88, 0.035).translate(bx, 0.5, 0.43));
            const slabs = new THREE.InstancedMesh(safeMerge([slabMain, cL, cR]), new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.8 }), balSpots.length);
            const rails = new THREE.InstancedMesh(safeMerge(bars), new THREE.MeshStandardMaterial({ color: '#1e2024', roughness: 0.38, metalness: 0.82 }), balSpots.length);
            slabs.castShadow = true;
            balSpots.forEach((bs, i) => { dummy.position.set(bs.x, bs.y, bs.z); dummy.rotation.set(0, bs.ang, 0); dummy.scale.set(bs.narrow ? 0.68 : 1, 1, bs.narrow ? 0.78 : 1); dummy.updateMatrix(); slabs.setMatrixAt(i, dummy.matrix); rails.setMatrixAt(i, dummy.matrix); });
            slabs.instanceMatrix.needsUpdate = rails.instanceMatrix.needsUpdate = true; slabs.computeBoundingSphere(); rails.computeBoundingSphere(); buildingsGroup.add(slabs, rails);
          }

          if (shopSpots.length) {
            const vg = new THREE.BoxGeometry(3.4, 2.5, 0.25).translate(0, 1.35, -0.2), ag = new THREE.BoxGeometry(3.6, 0.18, 1.35); ag.rotateX(0.28); ag.translate(0, 2.75, 0.45);
            const vi = new THREE.InstancedMesh(vg, vitrineMat, shopSpots.length), ai = new THREE.InstancedMesh(ag, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }), shopSpots.length);
            const signGroups = { BAR: [], CAFFÈ: [], RISTORANTE: [], PANIFICIO: [], FARMACIA: [], BANCA: [], SCUOLA: [], TABACCHI: [], NEGOZIO: [] };
            shopSpots.forEach((ss, i) => { dummy.position.set(ss.x, ss.y + 0.2, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); vi.setMatrixAt(i, dummy.matrix); ai.setMatrixAt(i, dummy.matrix); ai.setColorAt(i, colTmp.set(ss.col)); signGroups[ss.kind].push(ss); });
            vi.instanceMatrix.needsUpdate = ai.instanceMatrix.needsUpdate = true; if (ai.instanceColor) ai.instanceColor.needsUpdate = true; buildingsGroup.add(vi, ai);
            const signGeo = new THREE.BoxGeometry(2.6, 0.65, 0.12).translate(0, 3.35, 0.12);
            for (const [k, list] of Object.entries(signGroups)) {
              if (!list.length) continue;
              const tex = shopTexCache[k] || (shopTexCache[k] = makeShopSignTex(k));
              const sm = new THREE.InstancedMesh(signGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }), list.length);
              list.forEach((ss, i) => { dummy.position.set(ss.x, ss.y + 0.2, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); sm.setMatrixAt(i, dummy.matrix); });
              sm.instanceMatrix.needsUpdate = true; buildingsGroup.add(sm);
            }
          }

          if (osmDehorsSpots.length) {
            const pG = new THREE.CylinderGeometry(0.05, 0.05, 2.35, 6).translate(0, 1.18, 0), tG = new THREE.CylinderGeometry(0.58, 0.58, 0.06, 10).translate(0, 0.76, 0);
            const cA = new THREE.BoxGeometry(0.4, 0.45, 0.4).translate(-0.72, 0.24, 0), cB = new THREE.BoxGeometry(0.4, 0.45, 0.4).translate(0.72, 0.24, 0);
            const dbI = new THREE.InstancedMesh(safeMerge([pG, tG, cA, cB]), new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.65 }), osmDehorsSpots.length);
            const dcI = new THREE.InstancedMesh(new THREE.ConeGeometry(1.4, 0.55, 8).translate(0, 2.45, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }), osmDehorsSpots.length);
            osmDehorsSpots.forEach((ds, i) => { dummy.position.set(ds.x, ds.y, ds.z); dummy.rotation.set(0, i * 0.7, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); dbI.setMatrixAt(i, dummy.matrix); dcI.setMatrixAt(i, dummy.matrix); dcI.setColorAt(i, colTmp.set(ds.col)); });
            dbI.instanceMatrix.needsUpdate = dcI.instanceMatrix.needsUpdate = true; if (dcI.instanceColor) dcI.instanceColor.needsUpdate = true; buildingsGroup.add(dbI, dcI);
          }
        }

        function highlightBuilding(id) {
          selectedBuildingId = id;
          if (selectedHighlight) { scene.remove(selectedHighlight); selectedHighlight.geometry.dispose(); selectedHighlight.material.dispose(); selectedHighlight = null; }
          if (id === null) return;
          const b = buildingById.get(id); if (!b || b.pts.length < 3) return;
          const sp = []; for (const p of b.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.25) sp.push(new THREE.Vector2(p.x, -p.z));
          if (sp.length < 3) return;
          let minY = Infinity, maxY = -Infinity;
          for (const p of b.pts) { const h = terrain.getHeight(p.x, p.z); if (h < minY) minY = h; if (h > maxY) maxY = h; }
          const ext = new THREE.ExtrudeGeometry(new THREE.Shape(sp), { depth: Math.max(2.6, maxY + b.h + 0.35 - (minY - 0.5)), bevelEnabled: false, curveSegments: 1 });
          ext.rotateX(-Math.PI / 2); ext.translate(0, minY - 0.5, 0);
          const edges = new THREE.EdgesGeometry(ext, 18); ext.dispose();
          selectedHighlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: '#f59e0b' }));
          scene.add(selectedHighlight);
        }

        applyOverridesToData();
        buildBuildingsMesh();

        // Historic Churches & Palazzo di Città (Municipio) with Arched Portals + 3 Flags
        addChurchMonument(scene, terrain, osm.cmCenter, pg, 1.0, 1, false);
        addChurchMonument(scene, terrain, osm.crocCenter, pg, 0.85, -1, true);
        addChurchMonument(scene, terrain, osm.sgbCenter, pg, 0.9, 1, false);
        for (let i = 0; i < Math.min(8, osm.extraChurches.length); i++) addChurchMonument(scene, terrain, osm.extraChurches[i], pg, 0.78, i % 2 === 0 ? 1 : -1, i % 2 === 1);

        const mu = osm.munCenter, munG = new THREE.Group();
        munG.position.set(mu.x, terrain.getHeight(mu.x, mu.z), mu.z); munG.rotation.y = Math.atan2(pg.x - mu.x, pg.z - mu.z);
        const mWall = new THREE.MeshStandardMaterial({ color: '#efe2cb', roughness: 0.76 }), mTrim = new THREE.MeshStandardMaterial({ color: '#d5c4a8', roughness: 0.7 });
        const mDark = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.76 }), mGlass = new THREE.MeshStandardMaterial({ color: '#1b2632', roughness: 0.08, metalness: 0.85, envMapIntensity: 1.45 });
        const mIron = new THREE.MeshStandardMaterial({ color: '#1f2124', roughness: 0.38, metalness: 0.82 });
        const mPlinth = new THREE.Mesh(new THREE.BoxGeometry(20.4, 1.15, 11.4), mTrim); mPlinth.position.set(0, 0.58, 0);
        const mBody = new THREE.Mesh(new THREE.BoxGeometry(20, 13.5, 11), mWall); mBody.position.set(0, 6.75, 0); mBody.castShadow = mBody.receiveShadow = true; munG.add(mPlinth, mBody);
        for (const px of [-8.8, -2.7, 2.7, 8.8]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(0.65, 12.2, 0.32), mTrim); pl.position.set(px, 6.8, 5.56); munG.add(pl); }
        const mBelt = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.35, 11.35), mTrim); mBelt.position.set(0, 5.2, 0);
        const mRoofCorn = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.75, 11.6), mTrim); mRoofCorn.position.set(0, 13.5, 0);
        const mCrest = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 0.9), mTrim); mCrest.position.set(0, 14.8, 5.2);
        const mClk = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.25, 16), new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.4 })); mClk.rotation.x = Math.PI / 2; mClk.position.set(0, 14.8, 5.65);
        munG.add(mBelt, mRoofCorn, mCrest, mClk);
        for (const ax of [-5.2, 0, 5.2]) {
          const fr = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.5), mTrim); fr.position.set(ax, 2.3, 5.55);
          const po = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.6, 0.45), mDark); po.position.set(ax, 1.9, 5.48);
          const arch = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.24, 6, 14, Math.PI), mTrim); arch.position.set(ax, 3.4, 5.58);
          munG.add(fr, po, arch);
          for (const wy of [7.2, 10.6]) {
            const wf = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.25, 0.26), mTrim); wf.position.set(ax, wy, 5.54);
            const wp = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.24, 0.38), mTrim); wp.position.set(ax, wy + 1.2, 5.6);
            const wg = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.85, 0.14), mGlass); wg.position.set(ax, wy, 5.58);
            munG.add(wf, wp, wg);
          }
        }
        const hSlab = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 1.45), mTrim); hSlab.position.set(0, 5.4, 6.15);
        const hRail = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.95, 0.12), mIron); hRail.position.set(0, 6.0, 6.8);
        for (const cx of [-2.3, 0, 2.3]) { const cb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 1.05), mTrim); cb.position.set(cx, 5.0, 5.95); munG.add(cb); }
        munG.add(hSlab, hRail);
        const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 3.8, 6), poleMat = new THREE.MeshStandardMaterial({ color: '#d4d4d8', metalness: 0.8, roughness: 0.3 });
        const addFlag = (xp, bands) => {
          const pl = new THREE.Mesh(poleGeo, poleMat); pl.position.set(xp, 7.2, 6.55); pl.rotation.x = 0.28; munG.add(pl);
          const fc = document.createElement('canvas'); fc.width = 96; fc.height = 64; const fctx = fc.getContext('2d');
          if (bands.length === 3) bands.forEach((cl, idx) => { fctx.fillStyle = cl; fctx.fillRect(idx * 32, 0, 32, 64); });
          else if (bands.length === 2) { fctx.fillStyle = bands[0]; fctx.beginPath(); fctx.moveTo(0,0); fctx.lineTo(96,0); fctx.lineTo(0,64); fctx.closePath(); fctx.fill(); fctx.fillStyle = bands[1]; fctx.beginPath(); fctx.moveTo(96,0); fctx.lineTo(96,64); fctx.lineTo(0,64); fctx.closePath(); fctx.fill(); }
          else { fctx.fillStyle = bands[0]; fctx.fillRect(0, 0, 96, 64); fctx.fillStyle = '#facc15'; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; fctx.fillRect(48 + Math.cos(a) * 18 - 2, 32 + Math.sin(a) * 18 - 2, 4, 4); } }
          const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
          const fm = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.85), new THREE.MeshStandardMaterial({ map: ft, side: THREE.DoubleSide, roughness: 0.7 })); fm.position.set(xp + 0.62, 8.35, 7.05); munG.add(fm);
        };
        addFlag(-1.7, ['#16a34a', '#ffffff', '#dc2626']); addFlag(0, ['#1d4ed8']); addFlag(1.7, ['#dc2626', '#facc15']); scene.add(munG);

        // Villa Comunale + Belvedere + Dry Stone Walls + Piazza Furniture + Countryside + Cars & Signs
        const vc = osm.villaCenter, vcG = new THREE.Group(); vcG.position.set(vc.x, terrain.getHeight(vc.x, vc.z) + 0.26, vc.z);
        const vEdge = new THREE.Mesh(new THREE.BoxGeometry(52, 0.65, 42), new THREE.MeshStandardMaterial({ color: '#d5cbb8', roughness: 0.85 })); vEdge.position.y = -0.15;
        const vLawn = new THREE.Mesh(new THREE.BoxGeometry(49, 0.45, 39), new THREE.MeshStandardMaterial({ color: '#5b7a42', roughness: 0.9 })); vLawn.position.y = 0.02; vLawn.receiveShadow = true;
        const vpMat = new THREE.MeshStandardMaterial({ color: '#ded4c2', roughness: 0.8 }), vpx = new THREE.Mesh(new THREE.BoxGeometry(49, 0.08, 4.2), vpMat); vpx.position.y = 0.28;
        const vpz = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 39), vpMat); vpz.position.y = 0.28;
        const vfBase = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 0.65, 16), new THREE.MeshStandardMaterial({ color: '#e5ddd0', roughness: 0.72 })); vfBase.position.y = 0.52;
        const vfWat = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.68, 16), new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.15, metalness: 0.2 })); vfWat.position.y = 0.54;
        vcG.add(vEdge, vLawn, vpx, vpz, vfBase, vfWat);
        const vtTr = new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.92 }), vtLf = new THREE.MeshStandardMaterial({ color: '#3f6234', roughness: 0.82 });
        for (const [tx, tz] of [[-16,-12],[-8,-13],[-18,-5],[16,-12],[9,-13],[18,-5],[-16,12],[-9,13],[-18,5],[16,12],[8,13],[18,5]]) {
          const tt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 4.8, 6), vtTr); tt.position.set(tx, 2.4, tz); tt.castShadow = true;
          const tc = new THREE.Mesh(new THREE.DodecahedronGeometry(2.8, 0), vtLf); tc.position.set(tx, 6.1, tz); tc.castShadow = true; vcG.add(tt, tc);
        }
        scene.add(vcG);

        const bv = osm.belvedereCenter, bvG = new THREE.Group(); bvG.position.set(bv.x, terrain.getHeight(bv.x, bv.z) + 0.25, bv.z);
        const dryMat = new THREE.MeshStandardMaterial({ color: '#b8ac96', roughness: 0.94 });
        const bvDeck = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 24), new THREE.MeshStandardMaterial({ color: '#cfc4af', roughness: 0.88 })); bvDeck.position.y = -0.35; bvDeck.receiveShadow = true;
        const bvWall = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 24), dryMat); bvWall.position.set(7.7, 0.75, 0);
        const bvRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 24), mIron); bvRail.position.set(7.7, 1.55, 0); bvG.add(bvDeck, bvWall, bvRail);
        for (let z = -11; z <= 11; z += 2.2) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.08), mIron); post.position.set(7.7, 1.32, z); bvG.add(post); }
        scene.add(bvG);

        const wallInst = new THREE.InstancedMesh(new THREE.BoxGeometry(10, 0.95, 0.65), dryMat, 60);
        for (let i = 0; i < 60; i++) { const ang = (i / 60) * Math.PI * 2, rad = 540 + (i % 5) * 45, wx = Math.cos(ang) * rad, wz = Math.sin(ang) * rad; dummy.position.set(wx, terrain.getHeight(wx, wz) + 0.35, wz); dummy.rotation.set(0, ang + Math.PI / 2, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); wallInst.setMatrixAt(i, dummy.matrix); }
        wallInst.instanceMatrix.needsUpdate = true; scene.add(wallInst);

        const monG = new THREE.Group(); monG.position.set(pg.x - 10, terrain.getHeight(pg.x - 10, pg.z + 6) + 0.32, pg.z + 6);
        const mbMat = new THREE.MeshStandardMaterial({ color: '#e8dfd1', roughness: 0.58 }), brMat = new THREE.MeshStandardMaterial({ color: '#5c4938', roughness: 0.38, metalness: 0.72 });
        const mb1 = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.45, 6.2), mbMat); mb1.position.y = 0.22; const mb2 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.65, 4.2), mbMat); mb2.position.y = 0.75;
        const mped = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), mbMat); mped.position.y = 2.15; const mob = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.92, 4.4, 4), mbMat); mob.rotation.y = Math.PI / 4; mob.position.y = 5.4;
        const mtop = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), brMat); mtop.position.y = 7.85; monG.add(mb1, mb2, mped, mob, mtop); scene.add(monG);

        const pTrunk = new THREE.CylinderGeometry(0.22, 0.36, 7.2, 7).translate(0, 3.6, 0), frs = [];
        for (let f = 0; f < 7; f++) { const fr = new THREE.BoxGeometry(0.55, 0.08, 3.2); fr.translate(0, 0, 1.5); fr.rotateX(0.32); fr.rotateY((f / 7) * Math.PI * 2); fr.translate(0, 7.2, 0); frs.push(fr); }
        const palmPos = [[pg.x-16,pg.z-10],[pg.x+15,pg.z+10],[pg.x-15,pg.z+14],[pg.x+17,pg.z-12]];
        const pTr = new THREE.InstancedMesh(pTrunk, new THREE.MeshStandardMaterial({ color: '#7a634b', roughness: 0.9 }), palmPos.length), pCr = new THREE.InstancedMesh(safeMerge(frs), new THREE.MeshStandardMaterial({ color: '#4d7c3f', roughness: 0.78 }), palmPos.length);
        palmPos.forEach(([px, pz], i) => { dummy.position.set(px, terrain.getHeight(px, pz) + 0.34, pz); dummy.rotation.set(0, i * 0.9, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); pTr.setMatrixAt(i, dummy.matrix); pCr.setMatrixAt(i, dummy.matrix); });
        pTr.instanceMatrix.needsUpdate = pCr.instanceMatrix.needsUpdate = true; scene.add(pTr, pCr);

        const urbanTrees = osm.osmTrees.map((t, i) => ({ x: t.x, z: t.z, sc: 0.9 + (i % 3) * 0.16, col: i % 3 === 0 ? '#4b733e' : i % 3 === 1 ? '#5f844e' : '#3d5e34' }));
        for (const pl of osm.plazas) if (pl.park && urbanTrees.length < 600) for (let i = 0; i < pl.pts.length; i += 2) urbanTrees.push({ x: pl.center.x + (pl.pts[i].x - pl.center.x) * 0.58, z: pl.center.z + (pl.pts[i].z - pl.center.z) * 0.58, sc: 1.0 + (i % 3) * 0.14, col: i % 2 === 0 ? '#436938' : '#587c47' });
        if (urbanTrees.length) {
          const utT = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.92 }), urbanTrees.length);
          const utC = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.1, 0).translate(0, 4.1, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }), urbanTrees.length);
          urbanTrees.forEach((ts, i) => { dummy.position.set(ts.x, terrain.getHeight(ts.x, ts.z) + 0.22, ts.z); dummy.rotation.set(0, i * 0.8, 0); dummy.scale.setScalar(ts.sc); dummy.updateMatrix(); utT.setMatrixAt(i, dummy.matrix); utC.setMatrixAt(i, dummy.matrix); utC.setColorAt(i, colTmp.set(ts.col)); });
          utT.instanceMatrix.needsUpdate = utC.instanceMatrix.needsUpdate = true; if (utC.instanceColor) utC.instanceColor.needsUpdate = true; scene.add(utT, utC);
        }

        const benchPos = [[pg.x-19,pg.z-4,Math.PI/2],[pg.x-19,pg.z+4,Math.PI/2],[pg.x-5,pg.z-15,0],[pg.x+5,pg.z-15,0],[pg.x+18,pg.z+2,-Math.PI/2],[pg.x+6,pg.z+15,Math.PI],[pg.x-6,pg.z+15,Math.PI], ...osm.osmBenches.slice(0, 150).map((b, i) => [b.x, b.z, (i % 4) * (Math.PI / 2)])];
        const bSeat = new THREE.BoxGeometry(1.9, 0.1, 0.55).translate(0, 0.46, 0), bBack = new THREE.BoxGeometry(1.9, 0.45, 0.08).translate(0, 0.72, -0.24), bLegL = new THREE.BoxGeometry(0.1, 0.46, 0.5).translate(-0.78, 0.23, 0), bLegR = new THREE.BoxGeometry(0.1, 0.46, 0.5).translate(0.78, 0.23, 0);
        const bwInst = new THREE.InstancedMesh(safeMerge([bSeat, bBack]), new THREE.MeshStandardMaterial({ color: '#784b2a', roughness: 0.78 }), benchPos.length), biInst = new THREE.InstancedMesh(safeMerge([bLegL, bLegR]), mIron, benchPos.length);
        benchPos.forEach(([bx, bz, rot], i) => { dummy.position.set(bx, terrain.getHeight(bx, bz) + 0.34, bz); dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bwInst.setMatrixAt(i, dummy.matrix); biInst.setMatrixAt(i, dummy.matrix); });
        bwInst.instanceMatrix.needsUpdate = biInst.instanceMatrix.needsUpdate = true; scene.add(bwInst, biInst);

        const lampSpots = [[pg.x-21,pg.z-13],[pg.x+21,pg.z-13],[pg.x-21,pg.z+13],[pg.x+21,pg.z+13], ...osm.osmLamps.slice(0, 350).map(l => [l.x, l.z])];
        for (const r of osm.roads) if (r.isMain || r.cls === 'pedestrian' || r.cls === 'secondary') for (let i = 0; i < r.pts.length; i += 2) if (lampSpots.length < 420) lampSpots.push([r.pts[i].x + r.width * 0.56, r.pts[i].z + 0.8]);
        const lpPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.14, 5.1, 6).translate(0, 2.55, 0), mIron, lampSpots.length), lpBulbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.12, 0.36, 6).translate(0, 5.2, 0), lampMat, lampSpots.length);
        lampSpots.forEach(([lx, lz], i) => { dummy.position.set(lx, terrain.getHeight(lx, lz) + 0.32, lz); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); lpPoles.setMatrixAt(i, dummy.matrix); lpBulbs.setMatrixAt(i, dummy.matrix); });
        lpPoles.instanceMatrix.needsUpdate = lpBulbs.instanceMatrix.needsUpdate = true; scene.add(lpPoles, lpBulbs);

        const orchardSpots = [];
        for (let row = 0; row < 28; row++) for (let col = 0; col < 10; col++) { const ang = row * 0.225, rad = 660 + (row % 4) * 190 + col * 38; orchardSpots.push({ x: Math.cos(ang) * rad + col * 8, z: Math.sin(ang) * rad - col * 6, alm: row % 3 === 0, sc: 0.85 + ((row + col) % 4) * 0.08 }); }
        const oTr = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 2.0, 6).translate(0, 1, 0), new THREE.MeshStandardMaterial({ color: '#5b4331', roughness: 0.92 }), orchardSpots.length);
        const oCr = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.5, 0).translate(0, 2.85, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }), orchardSpots.length);
        orchardSpots.forEach((os, i) => { dummy.position.set(os.x, terrain.getHeight(os.x, os.z), os.z); dummy.rotation.set(0, i * 1.15, 0); dummy.scale.setScalar(os.sc); dummy.updateMatrix(); oTr.setMatrixAt(i, dummy.matrix); oCr.setMatrixAt(i, dummy.matrix); oCr.setColorAt(i, colTmp.set(os.alm ? (i % 2 === 0 ? '#9ab079' : '#dfd1c0') : '#6e8554')); });
        oTr.instanceMatrix.needsUpdate = oCr.instanceMatrix.needsUpdate = true; if (oCr.instanceColor) oCr.instanceColor.needsUpdate = true; scene.add(oTr, oCr);

        const vineRows = [];
        for (let p = 0; p < 14; p++) { const ang = p * 0.45 + 0.25, dist = 760 + (p % 3) * 260, px = Math.cos(ang) * dist, pz = Math.sin(ang) * dist; for (let r = -3; r <= 3; r++) vineRows.push({ x: px + Math.cos(ang + Math.PI / 2) * r * 5.2, z: pz + Math.sin(ang + Math.PI / 2) * r * 5.2, rot: ang }); }
        const vInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 1.35, 22).translate(0, 0.72, 0), new THREE.MeshStandardMaterial({ color: '#4d6f32', roughness: 0.88 }), vineRows.length);
        vineRows.forEach((vr, i) => { dummy.position.set(vr.x, terrain.getHeight(vr.x, vr.z), vr.z); dummy.rotation.set(0, vr.rot, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); vInst.setMatrixAt(i, dummy.matrix); });
        vInst.instanceMatrix.needsUpdate = true; scene.add(vInst);

        const padA = new THREE.BoxGeometry(0.55, 0.75, 0.16).translate(0, 0.45, 0), padB = new THREE.BoxGeometry(0.45, 0.65, 0.15); padB.rotateZ(0.42); padB.translate(0.32, 0.95, 0.05);
        const cInst = new THREE.InstancedMesh(safeMerge([padA, padB]), new THREE.MeshStandardMaterial({ color: '#4f7a3e', roughness: 0.84 }), 180);
        for (let i = 0; i < 180; i++) { const ang = i * 1.61803, rad = 550 + (i % 24) * 48; dummy.position.set(Math.cos(ang) * rad, terrain.getHeight(Math.cos(ang) * rad, Math.sin(ang) * rad), Math.sin(ang) * rad); dummy.rotation.set(0, i * 0.8, 0); dummy.scale.setScalar(0.95 + (i % 4) * 0.18); dummy.updateMatrix(); cInst.setMatrixAt(i, dummy.matrix); }
        cInst.instanceMatrix.needsUpdate = true; scene.add(cInst);

        const carSpots = [], signSpots = [], carCols = ['#e5e7eb','#9ca3af','#374151','#1e3a5f','#7f1d1d'];
        for (let rI = 0; rI < osm.roads.length; rI++) {
          const r = osm.roads[rI]; if (r.cls === 'service' || r.cls === 'pedestrian' || r.cls === 'footway' || r.cls === 'steps') continue;
          for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i], b = r.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz); if (len < 16) continue;
            const ang = Math.atan2(dx, dz), nx = -dz / len, nz = dx / len;
            if (carSpots.length < 130 && (rI + i) % 2 === 0 && r.width >= 5.2) { const side = (rI + i) % 4 === 0 ? -1 : 1; carSpots.push({ x: a.x + dx * 0.45 + nx * side * (r.width * 0.33), z: a.z + dz * 0.45 + nz * side * (r.width * 0.33), ang, col: carCols[(rI + i) % 5] }); }
            if (signSpots.length < 90 && (r.isMain || r.cls === 'secondary') && i % 2 === 0) signSpots.push({ x: a.x + nx * (r.width * 0.56), z: a.z + nz * (r.width * 0.56), ang, oneway: r.oneway });
          }
        }
        if (carSpots.length) {
          const wg = safeMerge([[-0.82,0.28,1.15],[0.82,0.28,1.15],[-0.82,0.28,-1.15],[0.82,0.28,-1.15]].map(([wx,wy,wz]) => { const w = new THREE.CylinderGeometry(0.28, 0.28, 0.22, 8); w.rotateZ(Math.PI / 2); w.translate(wx, wy, wz); return w; }));
          const cb = new THREE.InstancedMesh(new THREE.BoxGeometry(1.72, 0.65, 3.85).translate(0, 0.52, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.45 }), carSpots.length);
          const cc = new THREE.InstancedMesh(new THREE.BoxGeometry(1.48, 0.54, 1.95).translate(0, 1.06, -0.15), new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.15 }), carSpots.length);
          const cw = new THREE.InstancedMesh(wg, new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.85 }), carSpots.length);
          carSpots.forEach((cs, i) => { const sl = terrain.getSlope(cs.x, cs.z); dummy.position.set(cs.x, terrain.getHeight(cs.x, cs.z) + 0.28, cs.z); dummy.rotation.set(-sl.dz * 0.5, cs.ang, sl.dx * 0.5); dummy.scale.setScalar(1); dummy.updateMatrix(); cb.setMatrixAt(i, dummy.matrix); cc.setMatrixAt(i, dummy.matrix); cw.setMatrixAt(i, dummy.matrix); cb.setColorAt(i, colTmp.set(cs.col)); });
          cb.instanceMatrix.needsUpdate = cc.instanceMatrix.needsUpdate = cw.instanceMatrix.needsUpdate = true; if (cb.instanceColor) cb.instanceColor.needsUpdate = true; scene.add(cb, cc, cw);
        }
        if (signSpots.length) {
          const sPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6).translate(0, 1.18, 0), new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.7 }), signSpots.length);
          signSpots.forEach((ss, i) => { dummy.position.set(ss.x, terrain.getHeight(ss.x, ss.z) + 0.35, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); sPoles.setMatrixAt(i, dummy.matrix); });
          sPoles.instanceMatrix.needsUpdate = true; scene.add(sPoles);
          for (const [list, k] of [[signSpots.filter(s => s.oneway), 'oneway'], [signSpots.filter(s => !s.oneway), 'stop']]) {
            if (!list.length) continue;
            const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 0.56, 0.04).translate(0, 2.32, 0), new THREE.MeshStandardMaterial({ map: makeStreetSignTex(k), roughness: 0.4 }), list.length);
            list.forEach((ss, i) => { dummy.position.set(ss.x, terrain.getHeight(ss.x, ss.z) + 0.35, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix); });
            pm.instanceMatrix.needsUpdate = true; scene.add(pm);
          }
        }

        // Atmosphere, Navigation, Teleports, Click & Customize Editor, and Wikimedia Photo Card
        let mode = 'aerial', flyActive = false, sunHour = 10.5, fogFactor = 0.24, yaw = 0, pitch = -0.04, streetHeightOffset = 0;
        const flyCam = new THREE.Vector3(), flyTarget = new THREE.Vector3(), keys = {};

        function updateAtmo() {
          const p = THREE.MathUtils.clamp((sunHour - 6) / 14.2, -0.08, 1.08), el = Math.sin(THREE.MathUtils.clamp(p, 0, 1) * Math.PI) * Math.PI * 0.43, az = (p - 0.5) * Math.PI * 1.15;
          const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.max(-0.08, Math.sin(el)), Math.cos(az) * Math.cos(el) * 0.55).normalize();
          sun.position.copy(controls.target).addScaledVector(dir, 720); sun.target.position.copy(controls.target);
          const day = THREE.MathUtils.smoothstep(Math.sin(el), -0.05, 0.35), golden = THREE.MathUtils.clamp(1 - Math.abs(day - 0.36) * 2.1, 0, 1);
          const skyTop = new THREE.Color('#0b1324').lerp(new THREE.Color('#2665ad'), day);
          const hor = new THREE.Color('#192133').lerp(new THREE.Color('#f4a261'), golden * 0.9).lerp(new THREE.Color('#d2e2ef'), Math.max(0, day - golden * 0.42));
          skyMat.uniforms.topColor.value.copy(skyTop); skyMat.uniforms.horizonColor.value.copy(hor);
          fog.color.copy(hor); fog.density = 0.00009 + fogFactor * 0.00125;
          sun.intensity = 0.16 + day * 2.45 + golden * 0.35;
          sun.color.set('#ff8f48').lerp(new THREE.Color('#fff7e6'), THREE.MathUtils.clamp(day * 1.12 - golden * 0.25, 0, 1));
          hemi.intensity = 0.38 + day * 0.72; hemi.color.copy(skyTop).lerp(new THREE.Color('#d4e7f9'), day); hemi.groundColor.set('#4c3c2d').lerp(new THREE.Color('#a88c6c'), day);
          const night = 1 - THREE.MathUtils.smoothstep(day, 0.1, 0.48);
          glassLitMat.emissiveIntensity = night * 1.45; vitrineMat.emissiveIntensity = 0.22 + night * 1.25; lampMat.emissiveIntensity = 0.15 + night * 2.4;
          piazzaLights.forEach(pl => pl.intensity = night * 42);
        }
        updateAtmo();

        const findPoi = re => osm.pois.find(p => re.test(p.name));
        const corsoPoi = findPoi(/corso\\s+vittorio\\s+emanuele/i), romaPoi = findPoi(/^via\\s+roma$/i) || findPoi(/via\\s+roma/i);
        const teleports = [
          { name: 'Piazza Garibaldi', x: pg.x, z: pg.z },
          { name: 'Corso Vittorio Emanuele', x: corsoPoi ? corsoPoi.x : 45, z: corsoPoi ? corsoPoi.z : -110 },
          { name: 'Via Roma', x: romaPoi ? romaPoi.x : -95, z: romaPoi ? romaPoi.z : 85 },
          { name: 'Municipio', x: osm.munCenter.x, z: osm.munCenter.z },
          { name: 'Villa Comunale', x: osm.villaCenter.x, z: osm.villaCenter.z },
          { name: 'Chiesa SS. Crocifisso', x: osm.crocCenter.x, z: osm.crocCenter.z },
          { name: 'Belvedere', x: osm.belvedereCenter.x, z: osm.belvedereCenter.z },
          { name: 'Vista Panoramica', x: 0, z: 0, panorama: true }
        ];

        function flyTo(pt) {
          flyActive = true; streetHeightOffset = 0; const gy = terrain.getHeight(pt.x, pt.z);
          if (pt.panorama) { setMode('aerial'); flyTarget.set(0, gy + 12, 0); flyCam.set(-340, gy + 250, 420); }
          else if (mode === 'street') { flyCam.set(pt.x, gy + 1.9, pt.z); flyTarget.set(pt.x + 12, gy + 4, pt.z - 22); }
          else { flyTarget.set(pt.x, gy + 6, pt.z); flyCam.set(pt.x - 42, gy + 38, pt.z + 55); }
        }

        function setMode(m) {
          if (mode === m) return; mode = m; flyActive = false; streetHeightOffset = 0;
          document.getElementById('mode-aerial').classList.toggle('active', m === 'aerial');
          document.getElementById('mode-street').classList.toggle('active', m === 'street');
          if (m === 'street') {
            controls.enabled = false; const tx = controls.target.x, tz = controls.target.z, gy = terrain.getHeight(tx, tz);
            camera.position.set(tx, gy + 1.9, tz); const eu = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'); yaw = eu.y; pitch = -0.04;
          } else {
            controls.enabled = true; const gy = terrain.getHeight(camera.position.x, camera.position.z);
            controls.target.set(camera.position.x, gy + 4, camera.position.z - 35); camera.position.y = Math.max(camera.position.y, gy + 26); controls.update();
          }
        }

        // Click & Customize UI Wiring
        const ARCHETYPES = [
          ['palazzo-storico', 'Palazzo Storico'],
          ['casa-vicolo', 'Casa Vicolo'],
          ['chiesa-monumento', 'Chiesa / Monumento'],
          ['bar-negozio', 'Bar / Negozio P.T.'],
          ['cemento-tufo', 'Cemento / Tufo']
        ];
        const SWATCHES = ['#f2ece2', '#e8dbc6', '#d9b578', '#c89a66', '#c67d63', '#9c968d'];
        const editToggle = document.getElementById('edit-toggle'), edPanel = document.getElementById('editor-panel'), edEmpty = document.getElementById('ed-empty'), edFields = document.getElementById('ed-fields');
        const edCount = document.getElementById('ed-count'), edBName = document.getElementById('ed-bname'), edBMeta = document.getElementById('ed-bmeta');
        const edTypes = document.getElementById('ed-types'), edLevels = document.getElementById('ed-levels'), edSwatches = document.getElementById('ed-swatches');
        const edColor = document.getElementById('ed-color'), edNotice = document.getElementById('ed-notice');

        function saveAndRebuild() {
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides)); } catch {}
          applyOverridesToData(); buildBuildingsMesh(); updateAtmo();
          if (selectedBuildingId !== null) highlightBuilding(selectedBuildingId);
          renderEditor();
        }

        function renderEditor() {
          const cnt = Object.keys(overrides).length;
          edCount.textContent = cnt ? cnt + ' edifici personalizzati' : 'Clicca un edificio 3D per modificarlo';
          const b = selectedBuildingId !== null ? buildingById.get(selectedBuildingId) : null;
          if (!b) { edEmpty.style.display = 'block'; edFields.style.display = 'none'; return; }
          edEmpty.style.display = 'none'; edFields.style.display = 'flex';
          edBName.textContent = b.name || ('Edificio #' + b.id);
          edBMeta.textContent = (b.isHistoricCore ? 'Centro Storico' : 'Area Urbana') + ' · ' + Math.round(b.area) + ' m²';
          document.getElementById('ed-reset').style.display = overrides[b.id] ? 'inline' : 'none';
          edColor.value = b.customColor || '#e8dbc6';

          edTypes.textContent = '';
          ARCHETYPES.forEach(([val, lbl]) => {
            const btn = document.createElement('button');
            btn.className = 'ed-btn' + (b.archetype === val ? ' active' : '');
            btn.textContent = lbl;
            btn.onclick = () => { overrides[b.id] = { ...(overrides[b.id] || {}), archetype: val }; saveAndRebuild(); };
            edTypes.appendChild(btn);
          });

          edLevels.textContent = '';
          [1, 2, 3, 4].forEach(lv => {
            const btn = document.createElement('button');
            btn.className = 'ed-btn' + (b.lv === lv ? ' active' : '');
            btn.style.textAlign = 'center'; btn.textContent = String(lv);
            btn.onclick = () => { overrides[b.id] = { ...(overrides[b.id] || {}), levels: lv }; saveAndRebuild(); };
            edLevels.appendChild(btn);
          });

          edSwatches.textContent = '';
          SWATCHES.forEach(col => {
            const sw = document.createElement('button');
            sw.className = 'swatch' + (b.customColor?.toLowerCase() === col ? ' active' : '');
            sw.style.background = col;
            sw.onclick = () => { overrides[b.id] = { ...(overrides[b.id] || {}), customColor: col }; saveAndRebuild(); };
            edSwatches.appendChild(sw);
          });
        }

        edColor.oninput = e => { if (selectedBuildingId !== null) { overrides[selectedBuildingId] = { ...(overrides[selectedBuildingId] || {}), customColor: e.target.value }; saveAndRebuild(); } };
        document.getElementById('ed-reset').onclick = () => { if (selectedBuildingId !== null) { delete overrides[selectedBuildingId]; saveAndRebuild(); } };
        const toggleEdit = () => {
          editMode = !editMode;
          editToggle.classList.toggle('active', editMode);
          edPanel.style.display = editMode ? 'flex' : 'none';
          renderer.domElement.style.cursor = editMode ? 'crosshair' : '';
          if (!editMode) highlightBuilding(null);
          renderEditor();
        };
        editToggle.onclick = toggleEdit;
        document.getElementById('ed-close').onclick = toggleEdit;

        document.getElementById('ed-export').onclick = () => {
          const blob = new Blob([JSON.stringify({ app: 'Riesi 3D Open World', overrides }, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob), a = document.createElement('a');
          a.href = url; a.download = 'riesi-mappa-personalizzata.json'; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
          edNotice.textContent = 'Mappa JSON esportata.';
        };
        document.getElementById('ed-import').onclick = () => document.getElementById('ed-file').click();
        document.getElementById('ed-file').onchange = async e => {
          const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
          try {
            const parsed = JSON.parse(await file.text()), raw = parsed?.overrides || parsed;
            if (!raw || typeof raw !== 'object') throw new Error();
            overrides = raw; saveAndRebuild();
            edNotice.textContent = 'Importati ' + Object.keys(overrides).length + ' edifici.';
          } catch { edNotice.textContent = 'File JSON non valido.'; }
        };

        const tpWrap = document.getElementById('teleport-btns');
        teleports.forEach(tp => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = tp.name; b.onclick = () => flyTo(tp); tpWrap.appendChild(b); });
        document.getElementById('mode-aerial').onclick = () => setMode('aerial');
        document.getElementById('mode-street').onclick = () => setMode('street');
        document.getElementById('sun-slider').oninput = e => {
          sunHour = parseFloat(e.target.value); const hh = Math.floor(sunHour), mm = Math.round((sunHour - hh) * 60);
          document.getElementById('sun-val').textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); updateAtmo();
        };
        document.getElementById('fog-slider').oninput = e => { fogFactor = parseFloat(e.target.value); updateAtmo(); };
        const dockWrap = document.getElementById('dock-wrap'), toggleDock = document.getElementById('toggle-dock');
        toggleDock.onclick = () => { const col = dockWrap.classList.toggle('collapsed'); toggleDock.textContent = col ? '▴ Mostra Controlli' : '▾ Nascondi Controlli'; };

        const searchIn = document.getElementById('search-input'), searchRes = document.getElementById('search-results');
        searchIn.oninput = () => {
          const q = searchIn.value.trim().toLowerCase(); searchRes.textContent = '';
          if (!q) { searchRes.style.display = 'none'; return; }
          const hits = osm.pois.filter(p => p.name.toLowerCase().includes(q)).slice(0, 12);
          if (!hits.length) { searchRes.style.display = 'none'; return; }
          hits.forEach(p => {
            const item = document.createElement('button'); item.className = 'search-item';
            const nSpan = document.createElement('span'); nSpan.textContent = p.name;
            const cSpan = document.createElement('span'); cSpan.className = 'search-cat'; cSpan.textContent = p.category;
            item.appendChild(nSpan); item.appendChild(cSpan);
            item.onclick = () => { flyTo(p); searchRes.style.display = 'none'; searchIn.value = p.name; };
            searchRes.appendChild(item);
          });
          searchRes.style.display = 'block';
        };

        // Wikimedia Commons Corner Box Wiring
        const wikiCard = document.getElementById('wiki-card'), wikiImg = document.getElementById('wiki-img'), wikiFallback = document.getElementById('wiki-fallback');
        const wikiDist = document.getElementById('wiki-dist'), wikiTitle = document.getElementById('wiki-title'), wikiDesc = document.getElementById('wiki-desc'), wikiLink = document.getElementById('wiki-link');
        let dismissedWikiId = null, shownWikiId = null;
        document.getElementById('wiki-close').onclick = () => { dismissedWikiId = shownWikiId; wikiCard.style.display = 'none'; };
        wikiImg.onerror = () => { wikiImg.style.display = 'none'; wikiFallback.style.display = 'flex'; };

        window.addEventListener('keydown', e => {
          if (document.activeElement === searchIn) return;
          keys[e.code] = true;
          if (e.code === 'KeyH') toggleDock.click();
          if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) flyActive = false;
        });
        window.addEventListener('keyup', e => { keys[e.code] = false; });

        const raycaster = new THREE.Raycaster(), ptr = new THREE.Vector2();
        let dragging = false, moved = false, lx = 0, ly = 0;
        renderer.domElement.addEventListener('pointerdown', e => { dragging = true; moved = false; lx = e.clientX; ly = e.clientY; flyActive = false; });
        window.addEventListener('pointermove', e => {
          if (!dragging) return;
          if (Math.hypot(e.clientX - lx, e.clientY - ly) > 3) moved = true;
          if (mode === 'street') {
            yaw -= (e.clientX - lx) * 0.0038; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - ly) * 0.0032, -1.15, 1.25);
          }
          lx = e.clientX; ly = e.clientY;
        });
        window.addEventListener('pointerup', e => {
          if (dragging && !moved && editMode && buildingHitMeshes.length) {
            const rect = renderer.domElement.getBoundingClientRect();
            ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(ptr, camera);
            const hits = raycaster.intersectObjects(buildingHitMeshes, false);
            if (hits.length && hits[0].faceIndex !== undefined) {
              const ranges = buildingTriMap.get(hits[0].object.uuid);
              if (ranges) {
                const tri = hits[0].faceIndex; let lo = 0, hi = ranges.length - 1, found = null;
                while (lo <= hi) { const mid = (lo + hi) >> 1, r = ranges[mid]; if (tri < r.startTri) hi = mid - 1; else if (tri >= r.endTri) lo = mid + 1; else { found = r.id; break; } }
                if (found !== null) { highlightBuilding(found); renderEditor(); }
              }
            }
          }
          dragging = false;
        });
        window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });

        const clock = new THREE.Clock(), fwdV = new THREE.Vector3(), rightV = new THREE.Vector3(), moveV = new THREE.Vector3(), telemetryEl = document.getElementById('telemetry');
        let lastTel = 0;

        function animate() {
          requestAnimationFrame(animate);
          const dt = Math.min(clock.getDelta(), 0.1), elapsed = clock.elapsedTime;
          if (flyActive) {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, flyCam.x, 4.5, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, flyCam.y, 4.5, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, flyCam.z, 4.5, dt);
            if (mode === 'aerial') {
              controls.target.x = THREE.MathUtils.damp(controls.target.x, flyTarget.x, 4.5, dt);
              controls.target.y = THREE.MathUtils.damp(controls.target.y, flyTarget.y, 4.5, dt);
              controls.target.z = THREE.MathUtils.damp(controls.target.z, flyTarget.z, 4.5, dt);
              controls.update();
            } else { camera.lookAt(flyTarget); const eu = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'); yaw = eu.y; pitch = eu.x; }
            if (camera.position.distanceTo(flyCam) < 0.8) flyActive = false;
          } else {
            const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
            const str = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
            const up = (keys.KeyQ || keys.Space ? 1 : 0) - (keys.KeyE || keys.ShiftLeft || keys.ShiftRight ? 1 : 0);
            if (mode === 'street') {
              camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
              fwdV.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize(); rightV.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
              if (fwd || str) { moveV.set(0, 0, 0).addScaledVector(fwdV, fwd).addScaledVector(rightV, str).normalize().multiplyScalar(22 * dt); camera.position.x = THREE.MathUtils.clamp(camera.position.x + moveV.x, -1850, 1850); camera.position.z = THREE.MathUtils.clamp(camera.position.z + moveV.z, -1850, 1850); }
              if (up) streetHeightOffset = THREE.MathUtils.clamp(streetHeightOffset + up * 12 * dt, 0, 16);
              camera.position.y = THREE.MathUtils.damp(camera.position.y, terrain.getHeight(camera.position.x, camera.position.z) + 1.9 + streetHeightOffset, 12, dt);
            } else {
              const alt = Math.max(10, camera.position.y - terrain.getHeight(camera.position.x, camera.position.z)), spd = THREE.MathUtils.clamp(alt * 0.85, 34, 260);
              camera.getWorldDirection(fwdV); fwdV.y = 0; if (fwdV.lengthSq() > 0.0001) fwdV.normalize(); rightV.crossVectors(fwdV, THREE.Object3D.DEFAULT_UP).normalize();
              if (fwd || str) { moveV.set(0, 0, 0).addScaledVector(fwdV, fwd).addScaledVector(rightV, str).normalize().multiplyScalar(spd * dt); camera.position.add(moveV); controls.target.add(moveV); }
              if (up) { const dy = up * spd * 0.65 * dt; camera.position.y += dy; controls.target.y += dy; }
              const gc = terrain.getHeight(camera.position.x, camera.position.z); if (camera.position.y < gc + 4) camera.position.y = gc + 4;
              controls.update();
            }
          }
          sky.position.copy(camera.position);
          if (elapsed - lastTel > 0.28) {
            lastTel = elapsed;
            const tx = mode === 'street' ? camera.position.x : controls.target.x, tz = mode === 'street' ? camera.position.z : controls.target.z, ll = localToLatLon(tx, tz);
            let near = 'Territorio di Riesi', best = 240;
            for (const p of osm.pois) { const d = Math.hypot(p.x - tx, p.z - tz); if (d < best) { best = d; near = p.name; } }
            telemetryEl.textContent = ll.lat.toFixed(4) + '° N, ' + ll.lon.toFixed(4) + '° E · ' + Math.round(terrain.baseElev + terrain.getHeight(tx, tz)) + ' m s.l.m. · ' + near;

            if (wikiPhotos.length) {
              let wp = null, wd = 155;
              for (const ph of wikiPhotos) { const d = Math.hypot(ph.x - tx, ph.z - tz); if (d < wd) { wd = d; wp = ph; } }
              if (wp && wp.pageId !== dismissedWikiId) {
                if (shownWikiId !== wp.pageId) {
                  shownWikiId = wp.pageId;
                  wikiImg.style.display = 'block'; wikiFallback.style.display = 'none';
                  wikiImg.src = wp.thumbUrl; wikiTitle.textContent = wp.title; wikiDesc.textContent = wp.desc || '';
                  wikiLink.href = wp.pageUrl;
                }
                wikiDist.textContent = 'Foto Wikimedia · ' + Math.round(wd) + ' m';
                wikiCard.style.display = 'block';
              } else {
                wikiCard.style.display = 'none';
              }
            }
          }
          renderer.render(scene, camera);
        }
        animate();
      } catch (err) {
        statusEl.textContent = err?.message || 'Errore nel caricamento da Overpass API.';
        retryBtn.style.display = 'inline-block';
      }
    }

    retryBtn.onclick = init;
    init();
  </script>
</body>
</html>`;
}
