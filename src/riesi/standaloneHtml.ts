export function buildStandaloneRiesiHtml(): string {
  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Riesi 3D Open World — Centro Storico, Strade Reali e Luoghi Simbolici</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #0c0a09; color: #f5f5f4; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    #canvas-wrap { position: fixed; inset: 0; }
    #hud-top { position: fixed; top: 16px; left: 16px; right: 16px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; pointer-events: none; z-index: 20; }
    .brand-box { pointer-events: auto; background: rgba(12, 10, 9, 0.9); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 10px 14px; }
    .brand-title { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; color: #fafaf9; }
    .brand-meta { font-size: 12px; color: #a8a29e; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .search-box { pointer-events: auto; position: relative; width: min(340px, 50vw); }
    .search-input { width: 100%; background: rgba(12, 10, 9, 0.92); border: 1px solid rgba(255,255,255,0.16); border-radius: 10px; padding: 10px 14px; color: #fafaf9; font-size: 13px; outline: none; }
    .search-input:focus { border-color: #f59e0b; }
    .search-results { position: absolute; top: calc(100% + 6px); left: 0; right: 0; max-height: 240px; overflow-y: auto; background: rgba(15, 13, 12, 0.96); border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; display: none; }
    .search-item { display: flex; justify-content: space-between; align-items: center; width: 100%; text-align: left; background: none; border: none; border-bottom: 1px solid rgba(255,255,255,0.06); padding: 9px 12px; color: #e7e5e4; font-size: 13px; cursor: pointer; }
    .search-item:hover { background: rgba(245, 158, 11, 0.14); }
    .search-cat { font-size: 11px; color: #a8a29e; text-transform: capitalize; }
    #dock-wrap { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); width: min(1080px, 96vw); z-index: 20; display: flex; flex-direction: column; align-items: center; transition: transform 220ms ease; }
    #dock-wrap.collapsed { transform: translate(-50%, calc(100% - 34px)); }
    #toggle-dock { background: rgba(12, 10, 9, 0.94); color: #d6d3d1; border: 1px solid rgba(255,255,255,0.14); border-bottom: none; border-radius: 10px 10px 0 0; padding: 6px 14px; font-size: 12px; cursor: pointer; }
    #dock { width: 100%; background: rgba(12, 10, 9, 0.94); border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
    .dock-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .btn-group { display: flex; flex-wrap: wrap; gap: 6px; }
    .btn { background: rgba(255,255,255,0.07); color: #e7e5e4; border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 7px 11px; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; }
    .btn:hover { background: rgba(255,255,255,0.14); }
    .btn.active { background: #f59e0b; color: #1c1917; border-color: #f59e0b; font-weight: 600; }
    .sliders { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; font-size: 12px; color: #d6d3d1; }
    .slider-label { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
    input[type="range"] { accent-color: #f59e0b; cursor: pointer; width: 108px; }
    .keys-hint { font-size: 11px; color: #a8a29e; }
    #edit-banner { display: none; position: fixed; top: 82px; left: 16px; z-index: 24; background: rgba(245, 158, 11, 0.96); color: #1c1917; border-radius: 10px; padding: 8px 13px; font-size: 12px; font-weight: 600; box-shadow: 0 10px 24px rgba(0,0,0,0.4); }
    #edit-modal { display: none; position: fixed; top: 126px; left: 16px; width: min(360px, calc(100vw - 32px)); z-index: 30; background: rgba(12, 10, 9, 0.96); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 14px; padding: 14px 16px; box-shadow: 0 18px 40px rgba(0,0,0,0.55); flex-direction: column; gap: 10px; }
    .edit-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .edit-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #f59e0b; }
    .edit-sub { font-size: 13px; font-weight: 600; color: #fafaf9; margin-top: 2px; }
    .edit-close { background: rgba(255,255,255,0.08); border: none; color: #d6d3d1; border-radius: 6px; padding: 4px 8px; font-size: 12px; cursor: pointer; }
    .edit-label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: #d6d3d1; }
    .edit-input { width: 100%; background: #1c1917; border: 1px solid rgba(255,255,255,0.16); border-radius: 8px; padding: 8px 10px; color: #fafaf9; font-size: 13px; outline: none; }
    .edit-input:focus { border-color: #f59e0b; }
    .edit-types { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .type-btn { background: rgba(255,255,255,0.07); color: #e7e5e4; border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 7px 9px; font-size: 11px; font-weight: 500; text-align: left; cursor: pointer; }
    .type-btn.active { background: #f59e0b; color: #1c1917; border-color: #f59e0b; font-weight: 700; }
    .edit-actions { display: flex; gap: 8px; padding-top: 4px; }
    .edit-actions .btn { flex: 1; text-align: center; }
    .style-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; }
    .style-btn { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px 4px; border-radius: 8px; background: rgba(255,255,255,0.06); color: #d6d3d1; border: 1px solid rgba(255,255,255,0.12); font-size: 10px; cursor: pointer; }
    .style-btn.active { border-color: #10b981; background: rgba(16,185,129,0.18); color: #a7f3d0; font-weight: 700; }
    .style-swatch { width: 18px; height: 18px; border-radius: 4px; border: 1px solid rgba(0,0,0,0.35); }
    #photo-card { display: none; position: fixed; top: 84px; right: 16px; width: min(365px, calc(100vw - 32px)); z-index: 32; background: rgba(12, 10, 9, 0.96); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 16px; overflow: hidden; box-shadow: 0 20px 48px rgba(0,0,0,0.62); flex-direction: column; }
    .photo-media { position: relative; background: #1c1917; }
    #photo-img { width: 100%; height: 188px; object-fit: cover; display: block; }
    #photo-badge { position: absolute; bottom: 8px; left: 10px; background: rgba(12,10,9,0.84); border: 1px solid rgba(255,255,255,0.14); color: #fcd34d; font-size: 10px; font-weight: 600; padding: 3px 8px; border-radius: 6px; }
    #close-photo-btn { position: absolute; top: 8px; right: 8px; background: rgba(12,10,9,0.82); border: 1px solid rgba(255,255,255,0.18); color: #fafaf9; border-radius: 999px; width: 28px; height: 28px; font-size: 13px; font-weight: 700; cursor: pointer; }
    .photo-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
    #photo-title { font-size: 14px; font-weight: 700; color: #fafaf9; line-height: 1.3; }
    #photo-desc { font-size: 12px; color: #d6d3d1; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .photo-meta-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 11px; color: #a8a29e; font-variant-numeric: tabular-nums; }
    #photo-swatch-wrap { display: none; align-items: center; gap: 6px; color: #e7e5e4; }
    #photo-swatch { width: 13px; height: 13px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.28); display: inline-block; }
    .photo-actions { display: flex; gap: 8px; padding-top: 2px; }
    .photo-actions .btn { flex: 1; text-align: center; text-decoration: none; }
    #loader { position: fixed; inset: 0; background: #0c0a09; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; z-index: 50; padding: 24px; text-align: center; }
    .spinner { width: 38px; height: 38px; border: 3px solid rgba(245,158,11,0.2); border-top-color: #f59e0b; border-radius: 50%; animation: spin 0.9s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    #loader-title { font-size: 20px; font-weight: 700; }
    #loader-status { font-size: 13px; color: #a8a29e; max-width: 440px; }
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
      <div class="brand-meta" id="telemetry">37.2844° N, 14.0828° E · Piazza Garibaldi</div>
    </div>
    <div class="search-box">
      <input id="search-input" class="search-input" type="text" placeholder="Cerca via, piazza, chiesa o luogo..." autocomplete="off" />
      <div id="search-results" class="search-results"></div>
    </div>
  </div>

  <div id="edit-banner">Modifica Edificio con Clic: clicca su un edificio per cambiare altezza, stile o negozio</div>
  <div id="edit-modal">
    <div class="edit-head">
      <div>
        <div class="edit-kicker">Modifica Edificio con Clic</div>
        <div class="edit-sub" id="edit-status">Abitazione residenziale</div>
      </div>
      <button class="edit-close" id="close-edit-btn">Chiudi</button>
    </div>
    <label class="edit-label">
      <span style="display:flex;justify-content:space-between;"><span>Altezza edificio</span><strong id="edit-height-val" style="color:#34d399;">8.0 m</strong></span>
      <input id="edit-height-slider" type="range" min="3.2" max="22" step="0.4" value="8" style="width:100%;" />
    </label>
    <div class="edit-label">
      <span>Stile facciata / intonaco</span>
      <div class="style-grid" id="edit-style-btns">
        <button class="style-btn" data-style="cream"><span class="style-swatch" style="background:#ebe2cf;"></span><span>Crema</span></button>
        <button class="style-btn" data-style="ochre"><span class="style-swatch" style="background:#d8b279;"></span><span>Ocra</span></button>
        <button class="style-btn" data-style="sand"><span class="style-swatch" style="background:#ceb897;"></span><span>Sabbia</span></button>
        <button class="style-btn" data-style="terracotta"><span class="style-swatch" style="background:#c58d70;"></span><span>Terra</span></button>
        <button class="style-btn" data-style="tufo"><span class="style-swatch" style="background:#b7a17d;"></span><span>Tufo</span></button>
      </div>
    </div>
    <label class="edit-label">
      <span>Nome reale sull'insegna (piano terra)</span>
      <input id="edit-shop-name" class="edit-input" type="text" placeholder="Es. Bar Naif, Farmacia Verso..." autocomplete="off" />
    </label>
    <div class="edit-label">
      <span>Tipologia attività</span>
      <div class="edit-types" id="edit-type-btns">
        <button class="type-btn active" data-kind="bar">Bar con tavolini</button>
        <button class="type-btn" data-kind="negozio">Negozio / Vetrina</button>
        <button class="type-btn" data-kind="panificio">Panificio / Alimentari</button>
        <button class="type-btn" data-kind="farmacia">Farmacia / Servizi</button>
      </div>
    </div>
    <div class="edit-actions">
      <button class="btn active" id="save-shop-btn">Salva Negozio</button>
      <button class="btn" id="res-shop-btn">Abitazione</button>
    </div>
  </div>

  <div id="photo-card">
    <div class="photo-media">
      <img id="photo-img" alt="Foto reale di Riesi" referrerpolicy="no-referrer" />
      <span id="photo-badge">Wikimedia Commons</span>
      <button id="close-photo-btn" title="Chiudi (Esc)">✕</button>
    </div>
    <div class="photo-body">
      <div id="photo-title">Riesi</div>
      <div id="photo-desc"></div>
      <div class="photo-meta-row">
        <span id="photo-coords"></span>
        <span id="photo-swatch-wrap"><span id="photo-swatch"></span><span id="photo-hex"></span></span>
      </div>
      <div class="photo-actions">
        <button class="btn active" id="fly-photo-btn">Vola alla foto</button>
        <a class="btn" id="photo-link" target="_blank" rel="noopener noreferrer">Fonte</a>
      </div>
    </div>
  </div>

  <div id="dock-wrap">
    <button id="toggle-dock">▾ Nascondi Controlli</button>
    <div id="dock">
      <div class="dock-row">
        <div class="btn-group" id="teleport-btns"></div>
        <div class="btn-group">
          <button class="btn active" id="toggle-photos-btn">Mostra Foto Reali di Riesi</button>
          <button class="btn" id="mode-edit">Modifica Edifici</button>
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
        <div class="keys-hint">WASD / Frecce: muovi · Q/E o Spazio/Shift: sali/scendi · Mouse: guarda/orbita · H: nascondi HUD</div>
      </div>
    </div>
  </div>

  <div id="loader">
    <div class="spinner"></div>
    <div id="loader-title">Ricostruzione 3D di Riesi</div>
    <div id="loader-status">Inizializzazione coordinate Piazza Garibaldi (37.2844° N, 14.0828° E)...</div>
    <button id="retry-btn">Riprova caricamento</button>
  </div>

  <script type="module">
    import * as THREE from 'three';
    import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
    import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
    import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
    import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
    import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
    import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
    import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
    import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

    function detectSoftwareWebGL() {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    }

    const LAT0 = 37.2844, LON0 = 14.0828, M_LAT = 110946, M_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);
    const latLonToLocal = (lat, lon) => ({ x: (lon - LON0) * M_LON, z: -(lat - LAT0) * M_LAT });
    const localToLatLon = (x, z) => ({ lat: LAT0 - z / M_LAT, lon: LON0 + x / M_LON });

    // =========================================================================
    // NEGOZI_REALI_RIESI — Lista dei soli negozi e locali reali di Riesi.
    // Modifica o aggiungi qui attivita reali (nome, tipo, lat/lon o via).
    // Tipi supportati: 'bar' | 'negozio' | 'farmacia' | 'banca' | 'panificio'
    // =========================================================================
    const NEGOZI_REALI_RIESI = [
      { nome: 'Bar Naif', tipo: 'bar', lat: 37.28455, lon: 14.08301, via: 'Piazza Garibaldi' },
      { nome: 'Bar Cin Cin Rindone', tipo: 'bar', lat: 37.28409, lon: 14.08241, via: 'Piazza Garibaldi' },
      { nome: 'Farmacia Verso', tipo: 'farmacia', lat: 37.28381, lon: 14.08369, via: 'Via Roma' },
      { nome: 'Tabacchi - Riv. N.3', tipo: 'negozio', lat: 37.28332, lon: 14.08241, via: 'Corso Vittorio Emanuele' },
      { nome: 'Panificio Don Bosco', tipo: 'panificio', lat: 37.28096, lon: 14.08129, via: 'Via Restivo Gallo' },
      { nome: 'Farmacia Verso Centro', tipo: 'farmacia', lat: 37.28295, lon: 14.08099, via: 'Corso Vittorio Emanuele' }
    ];
    const SHOP_STORAGE_KEY = 'riesi3d_building_edits_v1';

    const loaderEl = document.getElementById('loader'), statusEl = document.getElementById('loader-status'), retryBtn = document.getElementById('retry-btn');
    const setStatus = msg => { statusEl.textContent = msg; };

    function fallbackElevation(x, z) {
      const r = Math.hypot(x, z);
      const ridge = Math.exp(-(r * r) / (1550 * 1550)) * 28;
      const nwHill = Math.exp(-((x + 560) ** 2 + (z + 490) ** 2) / (720 * 720)) * 26;
      const eastValley = -Math.exp(-((x - 1200) ** 2 + (z - 180) ** 2) / (950 * 950)) * 48;
      const trabia = Math.exp(-((x - 1950) ** 2 + (z + 900) ** 2) / (800 * 800)) * 55;
      return 314 + ridge + nwHill + eastValley + trabia - (Math.max(0, z) / 1800) * 20 + Math.sin(x * 0.0028) * Math.cos(z * 0.0024) * 5;
    }

    async function fetchTerrain() {
      const half = 2400, grid = 25, step = (half * 2) / (grid - 1);
      const lats = [], lons = [], coords = [];
      for (let iz = 0; iz < grid; iz++) {
        for (let ix = 0; ix < grid; ix++) {
          const x = -half + ix * step, z = -half + iz * step, ll = localToLatLon(x, z);
          lats.push(ll.lat.toFixed(5)); lons.push(ll.lon.toFixed(5)); coords.push({ x, z });
        }
      }
      let heights = new Float32Array(coords.length), baseElev = 334, activeGrid = grid;
      try {
        setStatus('Scaricamento orografia reale di Riesi (Copernicus DEM ~330m s.l.m.)...');
        const reqs = [];
        for (let i = 0; i < lats.length; i += 100) {
          reqs.push(fetch('https://api.open-meteo.com/v1/elevation?latitude=' + lats.slice(i, i + 100).join(',') + '&longitude=' + lons.slice(i, i + 100).join(',')).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }));
        }
        const raw = (await Promise.all(reqs)).flatMap(r => r.elevation || []);
        if (raw.length !== coords.length) throw new Error('Incompleto');
        baseElev = raw[12 * grid + 12];
        for (let i = 0; i < raw.length; i++) heights[i] = raw[i] - baseElev;
      } catch {
        try {
          setStatus('Connessione a Open-Elevation per il profilo collinare...');
          const sg = 13, ss = (half * 2) / (sg - 1), locs = [];
          for (let iz = 0; iz < sg; iz++) for (let ix = 0; ix < sg; ix++) {
            const ll = localToLatLon(-half + ix * ss, -half + iz * ss);
            locs.push({ latitude: Number(ll.lat.toFixed(5)), longitude: Number(ll.lon.toFixed(5)) });
          }
          const res = await fetch('https://api.open-elevation.com/api/v1/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locations: locs }) });
          const json = await res.json();
          if (!json?.results || json.results.length !== locs.length) throw new Error('Incompleto');
          activeGrid = sg;
          baseElev = json.results[6 * sg + 6].elevation;
          heights = new Float32Array(json.results.length);
          for (let i = 0; i < json.results.length; i++) heights[i] = json.results[i].elevation - baseElev;
        } catch {
          setStatus('Uso modello collinare locale delle colline nissene...');
          baseElev = fallbackElevation(0, 0);
          for (let i = 0; i < coords.length; i++) heights[i] = fallbackElevation(coords[i].x, coords[i].z) - baseElev;
        }
      }
      const gStep = (half * 2) / (activeGrid - 1);
      return {
        baseElev,
        getHeight(x, z) {
          const fx = (x + half) / gStep, fz = (z + half) / gStep;
          const ix = Math.max(0, Math.min(activeGrid - 2, Math.floor(fx)));
          const iz = Math.max(0, Math.min(activeGrid - 2, Math.floor(fz)));
          const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
          const h00 = heights[iz * activeGrid + ix], h10 = heights[iz * activeGrid + ix + 1];
          const h01 = heights[(iz + 1) * activeGrid + ix], h11 = heights[(iz + 1) * activeGrid + ix + 1];
          return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
        },
        getSlope(x, z) {
          const e = 3, dx = (this.getHeight(x + e, z) - this.getHeight(x - e, z)) / (e * 2), dz = (this.getHeight(x, z + e) - this.getHeight(x, z - e)) / (e * 2);
          return { dx, dz };
        }
      };
    }

    function ptSegDistSq(p, a, b) {
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
      if (l2 < 0.0001) return (p.x - a.x) ** 2 + (p.z - a.z) ** 2;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
      return (p.x - (a.x + t * dx)) ** 2 + (p.z - (a.z + t * dz)) ** 2;
    }

    async function fetchOsm() {
      const endpoints = [
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
        'https://overpass-api.de/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
        'https://overpass.openstreetmap.fr/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter'
      ];
      const q = '[out:json][timeout:40][bbox:37.2695,14.0641,37.2993,14.1015];(' +
        'way["building"];' +
        'relation["building"];' +
        'way["highway"];' +
        'way["place"="square"];' +
        'way["leisure"~"^(park|garden)$"];' +
        'way["landuse"="grass"];' +
        'node["amenity"];' +
        'node["shop"];' +
        'node["historic"];' +
        'node["tourism"];' +
        'node["place"];' +
        'way["amenity"];' +
        'way["shop"];' +
        'way["historic"];' +
        ');out body;>;out skel qt;';

      let data = null;
      for (let i = 0; i < endpoints.length; i++) {
        try {
          setStatus('Scaricamento vie, piazze ed edifici reali da OpenStreetMap (' + (i + 1) + '/' + endpoints.length + ')...');
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 30000);
          const res = await fetch(endpoints[i], {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: 'data=' + encodeURIComponent(q),
            signal: controller.signal
          });
          clearTimeout(timer);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const text = await res.text();
          if (!text.trim().startsWith('{')) throw new Error('Non-JSON Overpass response');
          const parsed = JSON.parse(text);
          if (parsed?.elements?.length) {
            data = parsed;
            break;
          }
        } catch (e) { console.warn(e); }
      }
      if (!data?.elements) throw new Error('Impossibile contattare Overpass API.');

      setStatus('Generazione nastri stradali 3D e luoghi storici di Riesi...');
      const nodes = new Map(), waysMap = new Map(), ways = [], rels = [], poiNodes = [];
      for (const el of data.elements) {
        if (el.type === 'node') {
          nodes.set(el.id, el);
          if (el.tags && (el.tags.name || el.tags.amenity || el.tags.shop || el.tags.historic || el.tags.tourism)) poiNodes.push(el);
        } else if (el.type === 'way') {
          waysMap.set(el.id, el); ways.push(el);
        } else if (el.type === 'relation') {
          rels.push(el);
        }
      }
      const resolvePts = ids => ids.map(id => nodes.get(id)).filter(Boolean).map(n => latLonToLocal(n.lat, n.lon));
      const centroid = pts => pts.reduce((a, p) => ({ x: a.x + p.x / pts.length, z: a.z + p.z / pts.length }), { x: 0, z: 0 });
      const areaApprox = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.z - q.x * p.z; } return Math.abs(a) * 0.5; };
      const hash = id => { const s = Math.sin(id * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };
      const classifyOsmShop = tags => {
        const shop = (tags.shop || '').trim().toLowerCase(), am = (tags.amenity || '').trim().toLowerCase();
        const isAm = /^(cafe|bar|restaurant|pharmacy|bank|bakery|post_office|supermarket)$/.test(am);
        if (!shop && !isAm) return null;
        let kind = 'negozio', fb = 'Negozio';
        if (am === 'cafe' || am === 'bar' || am === 'restaurant') { kind = 'bar'; fb = am === 'restaurant' ? 'Ristorante' : 'Bar'; }
        else if (am === 'pharmacy') { kind = 'farmacia'; fb = 'Farmacia'; }
        else if (am === 'post_office') { kind = 'farmacia'; fb = 'Poste Italiane'; }
        else if (am === 'bank') { kind = 'banca'; fb = 'Banca'; }
        else if (am === 'bakery' || am === 'supermarket' || /^(bakery|supermarket|butcher|greengrocer|cheese|pastry|deli|convenience|food)$/.test(shop)) {
          kind = 'panificio'; fb = (shop === 'supermarket' || am === 'supermarket') ? 'Supermercato' : shop === 'butcher' ? 'Macelleria' : shop === 'greengrocer' ? 'Ortofrutta' : (shop === 'bakery' || am === 'bakery') ? 'Panificio' : 'Alimentari';
        } else if (shop === 'tobacco') fb = 'Tabacchi';
        else if (shop === 'clothes' || shop === 'shoes') fb = 'Abbigliamento';
        else if (shop === 'hardware') fb = 'Ferramenta';
        else if (shop === 'florist') fb = 'Fiorista';
        return { kind, name: (tags.name || '').trim() || fb };
      };
      const findNearestEdge = (pts, target) => {
        let bestI = 0, bestD = Infinity;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          if (Math.hypot(b.x - a.x, b.z - a.z) < 3.2) continue;
          const d = ptSegDistSq(target, a, b);
          if (d < bestD) { bestD = d; bestI = i; }
        }
        return bestI;
      };

      const buildings = [], roads = [], roadRefs = [], plazas = [], pois = [], seenPoi = new Set(), seenWays = new Set(), mainSegs = [];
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
            const mid = pts[Math.floor(pts.length / 2)];
            const isPiazzaPerimeter = /piazza\\s+garibaldi|pasqualino/i.test(name) || pts.some(p => Math.hypot(p.x, p.z) < 62);
            const cls = isSteps ? 'steps'
              : isCorso ? 'corso'
              : isRoma || hw === 'primary' || hw === 'primary_link' || hw === 'trunk' ? 'primary'
              : (hw === 'secondary' || hw === 'secondary_link') ? 'secondary'
              : (hw === 'tertiary' || hw === 'tertiary_link') ? 'tertiary'
              : (hw === 'pedestrian' || hw === 'living_street') ? 'pedestrian'
              : (hw === 'footway' || hw === 'path' || hw === 'cycleway' || hw === 'service' || hw === 'track') ? 'service'
              : 'residential';
            const width = isSteps ? 3.4 : isCorso ? 10.2 : cls === 'primary' ? 9.2 : cls === 'secondary' ? 7.8 : cls === 'tertiary' ? 6.6 : cls === 'pedestrian' ? 6.0 : (hw === 'service' || hw === 'track') ? 4.0 : cls === 'service' ? 3.2 : 5.5;
            roads.push({ pts, width, cls, isMain, isPiazzaPerimeter, oneway: t.oneway === 'yes' || t.oneway === '1' });
            if (name) roadRefs.push({ name, pts });
            if (isMain) for (let i = 0; i < pts.length - 1; i++) mainSegs.push({ a: pts[i], b: pts[i + 1] });
            if (name) addPoi(name, /piazza/i.test(name) ? 'piazza' : 'via', mid.x, mid.z);
          }
        }
        if (t.place === 'square' || t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass') {
          const pts = resolvePts(w.nodes);
          if (pts.length >= 3) {
            const c = centroid(pts), isPark = t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass';
            plazas.push({ pts, park: isPark, center: c, name: t.name || '' });
            if (t.name) addPoi(t.name, isPark ? 'parco' : 'piazza', c.x, c.z);
          }
        }
      }

      const nearMain = c => Math.hypot(c.x, c.z) < 95 || mainSegs.some(s => ptSegDistSq(c, s.a, s.b) < 784);
      const pushBuilding = (id, pts, tags) => {
        if (pts.length < 3) return;
        const c = centroid(pts), d = Math.hypot(c.x, c.z), r = hash(id), name = tags.name || '', am = tags.amenity || '';
        const isHistoricCore = d < 540;
        const isMun = am === 'townhall' || /municipio|palazzo\\s+di\\s+citt|comune\\s+di\\s+riesi/i.test(name);
        const isChurch = tags.building === 'church' || tags.building === 'cathedral' || tags.building === 'chapel' || am === 'place_of_worship' || /chiesa|santuario|cappella|crocifisso|bosco/i.test(name);
        const isMadre = /catena|chiesa\\s+madre|matrice/i.test(name) || (isChurch && c.x < 15 && Math.abs(c.z) < 65);

        let style = 'cream';
        if (isMun) style = 'municipio';
        else if (isMadre) style = 'chiesa-madre';
        else if (isChurch) style = 'church';
        else if (isHistoricCore) style = r < 0.30 ? 'cream' : r < 0.58 ? 'ochre' : r < 0.78 ? 'sand' : r < 0.90 ? 'terracotta' : 'tufo';
        else style = r < 0.32 ? 'tufo' : r < 0.56 ? 'cream' : r < 0.76 ? 'sand' : r < 0.89 ? 'ochre' : 'terracotta';

        let lv = parseFloat(tags['building:levels'] || '0') || 0;
        let h = parseFloat((tags.height || tags['building:height'] || '').replace(/[^\\d.]/g, '')) || 0;
        if (style === 'chiesa-madre') { lv = 4; h = Math.max(h, 18.0); }
        else if (style === 'municipio') { lv = 3; h = Math.max(h, 13.5); }
        else if (style === 'church') { lv = 3; h = Math.max(h, 14.0 + r * 3.0); }
        else if (!h && lv > 0) h = lv * (isHistoricCore ? 3.25 : 3.05) + 0.5;
        else if (!h) {
          lv = isHistoricCore ? (r < 0.3 ? 1 : r < 0.68 ? 2 : 3) : (d > 950 ? (r < 0.55 ? 1 : 2) : (r < 0.42 ? 2 : 3));
          h = lv * (isHistoricCore ? 3.25 : 3.05) + 0.55 + r * 0.65;
        }
        const near = nearMain(c), special = isChurch || isMadre || isMun;
        const bShop = !special ? classifyOsmShop(tags) : null;
        buildings.push({ id, pts, h, lv: lv || Math.round(h / 3.2), style, center: c, balconies: !special && lv >= 2 && (near || isHistoricCore), defaultShop: bShop ? { name: bShop.name, kind: bShop.kind, source: 'osm' } : null });
        if (name) addPoi(name, (isChurch || isMadre) ? 'chiesa' : isMun ? 'servizio' : 'edificio', c.x, c.z);
        if (bShop) addPoi(bShop.name, 'servizio', c.x, c.z);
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
        const nearCh = buildings.filter(b => b.style === 'church' && Math.hypot(b.center.x, b.center.z) < 220).sort((a, b) => areaApprox(b.pts) - areaApprox(a.pts));
        if (nearCh.length) { nearCh[0].style = 'chiesa-madre'; nearCh[0].h = Math.max(nearCh[0].h, 18); cmBuilding = nearCh[0]; }
      }

      const nonSpecial = buildings.filter(b => b.style !== 'chiesa-madre' && b.style !== 'church' && b.style !== 'municipio');
      for (const n of poiNodes) {
        const p = latLonToLocal(n.lat, n.lon);
        if (n.tags?.name) addPoi(n.tags.name, n.tags.amenity === 'place_of_worship' ? 'chiesa' : 'luogo', p.x, p.z);
        const shopCls = n.tags ? classifyOsmShop(n.tags) : null;
        if (shopCls) {
          let bestB = null, bestD = 28;
          for (const b of nonSpecial) {
            const d = Math.hypot(b.center.x - p.x, b.center.z - p.z);
            if (d < bestD) { bestD = d; bestB = b; }
          }
          if (bestB && !bestB.defaultShop) {
            bestB.defaultShop = { name: shopCls.name, kind: shopCls.kind, source: 'osm', edgeIdx: findNearestEdge(bestB.pts, p) };
            addPoi(shopCls.name, 'servizio', bestB.center.x, bestB.center.z);
          }
        }
      }

      for (const entry of NEGOZI_REALI_RIESI) {
        let target = null;
        if (typeof entry.lat === 'number' && typeof entry.lon === 'number') target = latLonToLocal(entry.lat, entry.lon);
        else if (entry.via) {
          const rx = new RegExp(entry.via.replace(/[.*+?^$(){}|[\\]\\\\]/g, '\\\\$&'), 'i');
          const rMatch = roadRefs.find(rr => rx.test(rr.name));
          if (rMatch && rMatch.pts.length) target = rMatch.pts[Math.floor(rMatch.pts.length / 2)];
        }
        if (!target) continue;
        let bestB = null, bestD = 38;
        for (const b of nonSpecial) {
          const d = Math.hypot(b.center.x - target.x, b.center.z - target.z);
          if (d < bestD) { bestD = d; bestB = b; }
        }
        if (bestB) {
          bestB.defaultShop = { name: entry.nome, kind: entry.tipo, source: 'lista', edgeIdx: findNearestEdge(bestB.pts, target) };
          addPoi(entry.nome, 'servizio', bestB.center.x, bestB.center.z);
        }
      }

      const findPoi = re => pois.find(p => re.test(p.name));
      const pgPlaza = plazas.find(pl => !pl.park && (/garibaldi/i.test(pl.name || '') || Math.hypot(pl.center.x, pl.center.z) < 42));
      const pgCenter = pgPlaza ? pgPlaza.center : (findPoi(/piazza\\s+garibaldi/i) || { x: 0, z: 0 });
      const pgPoly = pgPlaza ? pgPlaza.pts : null;
      const cmCenter = cmBuilding ? cmBuilding.center : { x: pgCenter.x - 28, z: pgCenter.z + 5 };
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

      addPoi('Chiesa Madre (Maria SS. della Catena)', 'chiesa', cmCenter.x, cmCenter.z);
      addPoi('Municipio (Palazzo di Città)', 'servizio', munCenter.x, munCenter.z);
      addPoi('Villa Comunale', 'parco', villaCenter.x, villaCenter.z);
      addPoi('Chiesa SS. Crocifisso', 'chiesa', crocCenter.x, crocCenter.z);
      addPoi('Chiesa S. Giovanni Bosco', 'chiesa', sgbCenter.x, sgbCenter.z);
      addPoi('Belvedere (Affaccio su Trabia)', 'panorama', belvedereCenter.x, belvedereCenter.z);
      pois.sort((a, b) => a.name.localeCompare(b.name, 'it'));

      return { buildings, roads, plazas, pois, pgCenter, pgPoly, cmCenter, cmFootprint: cmBuilding || null, munCenter, villaCenter, crocCenter, sgbCenter, belvedereCenter };
    }

    function safeMerge(geos) {
      if (!geos.length) return null;
      const norm = geos.map(g => {
        const ni = g.index ? g.toNonIndexed() : g;
        if (!ni.attributes.uv) ni.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ni.attributes.position.count * 2), 2));
        if (!ni.attributes.normal) ni.computeVertexNormals();
        for (const k of Object.keys(ni.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') ni.deleteAttribute(k);
        return ni;
      });
      const m = mergeGeometries(norm, false); norm.forEach(g => g.dispose()); return m;
    }

    // Upward-facing (+Y normal) 3D road ribbon with dense 6m sampling & grounded -0.75m embankment skirts
    function buildRoadStrip(pts, width, terrain, yOff) {
      if (pts.length < 2) return null;
      const dense = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], dist = Math.hypot(b.x - a.x, b.z - a.z);
        const steps = Math.max(1, Math.ceil(dist / 6));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        }
      }
      const pos = [], uvs = [], hw = width * 0.5, skirt = 0.75;
      let acc = 0;
      for (let i = 0; i < dense.length - 1; i++) {
        const p0 = dense[i], p1 = dense[i + 1], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = (-dz / len) * hw, nz = (dx / len) * hw;
        const x0L = p0.x + nx, z0L = p0.z + nz, x0R = p0.x - nx, z0R = p0.z - nz;
        const x1L = p1.x + nx, z1L = p1.z + nz, x1R = p1.x - nx, z1R = p1.z - nz;
        const y0L = terrain.getHeight(x0L, z0L) + yOff, y0R = terrain.getHeight(x0R, z0R) + yOff;
        const y1L = terrain.getHeight(x1L, z1L) + yOff, y1R = terrain.getHeight(x1R, z1R) + yOff;
        const v0 = acc / 10; acc += len; const v1 = acc / 10;

        // Top surface (CCW -> +Y normal)
        pos.push(x0L,y0L,z0L, x1L,y1L,z1L, x0R,y0R,z0R, x1L,y1L,z1L, x1R,y1R,z1R, x0R,y0R,z0R);
        uvs.push(0,v0, 0,v1, 1,v0, 0,v1, 1,v1, 1,v0);
        // Left & Right skirts
        pos.push(x0L,y0L,z0L, x0L,y0L-skirt,z0L, x1L,y1L,z1L, x1L,y1L,z1L, x0L,y0L-skirt,z0L, x1L,y1L-skirt,z1L);
        uvs.push(0,v0, 0,v0, 0,v1, 0,v1, 0,v0, 0,v1);
        pos.push(x0R,y0R,z0R, x1R,y1R,z1R, x0R,y0R-skirt,z0R, x1R,y1R,z1R, x1R,y1R-skirt,z1R, x0R,y0R-skirt,z0R);
        uvs.push(1,v0, 1,v1, 1,v0, 1,v1, 1,v1, 1,v0);
      }
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      return g;
    }

    function buildCurbStrip(pts, roadWidth, terrain) {
      if (pts.length < 2) return null;
      const dense = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], dist = Math.hypot(b.x - a.x, b.z - a.z);
        const steps = Math.max(1, Math.ceil(dist / 8));
        for (let s = 1; s <= steps; s++) { const t = s / steps; dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); }
      }
      const pos = [], uvs = [], iOff = roadWidth * 0.5, oOff = iOff + 1.45, topO = 0.44, botO = -0.35;
      for (const side of [-1, 1]) {
        for (let i = 0; i < dense.length - 1; i++) {
          const p0 = dense[i], p1 = dense[i + 1], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
          if (len < 0.2) continue;
          const nx = (-dz / len) * side, nz = (dx / len) * side;
          const x0i = p0.x + nx * iOff, z0i = p0.z + nz * iOff, x0o = p0.x + nx * oOff, z0o = p0.z + nz * oOff;
          const x1i = p1.x + nx * iOff, z1i = p1.z + nz * iOff, x1o = p1.x + nx * oOff, z1o = p1.z + nz * oOff;
          const y0i = terrain.getHeight(x0i, z0i), y0o = terrain.getHeight(x0o, z0o), y1i = terrain.getHeight(x1i, z1i), y1o = terrain.getHeight(x1o, z1o);
          pos.push(x0i,y0i+topO,z0i, x1i,y1i+topO,z1i, x0o,y0o+topO,z0o, x1i,y1i+topO,z1i, x1o,y1o+topO,z1o, x0o,y0o+topO,z0o);
          uvs.push(0,0, 0,1, 1,0, 0,1, 1,1, 1,0);
          pos.push(x0i,y0i+botO,z0i, x0i,y0i+topO,z0i, x1i,y1i+botO,z1i, x1i,y1i+botO,z1i, x0i,y0i+topO,z0i, x1i,y1i+topO,z1i);
          uvs.push(0,0, 0,1, 1,0, 1,0, 0,1, 1,1);
        }
      }
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      return g;
    }

    function makeNormalFromCanvas(hc, strength, rx, ry) {
      const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
      const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
      const octx = oc.getContext('2d'), oimg = octx.createImageData(w, h), dst = oimg.data;
      const smp = (x, y) => src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (smp(x + 1, y) - smp(x - 1, y)) * strength, dy = (smp(x, y + 1) - smp(x, y - 1)) * strength;
        const nx = -dx, ny = -dy, inv = 1 / Math.hypot(nx, ny, 1), idx = (y * w + x) * 4;
        dst[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        dst[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        dst[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        dst[idx + 3] = 255;
      }
      octx.putImageData(oimg, 0, 0);
      const tx = new THREE.CanvasTexture(oc); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(rx, ry);
      return tx;
    }

    function makeFacadeTex(variant) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256; const ctx = c.getContext('2d');
      const ec = document.createElement('canvas'); ec.width = 256; ec.height = 256; const ectx = ec.getContext('2d'); ectx.fillStyle = '#000'; ectx.fillRect(0, 0, 256, 256);
      const hc = document.createElement('canvas'); hc.width = 256; hc.height = 256; const hctx = hc.getContext('2d'); hctx.fillStyle = '#a0a0a0'; hctx.fillRect(0, 0, 256, 256);
      const rc = document.createElement('canvas'); rc.width = 256; rc.height = 256; const rctx = rc.getContext('2d'); rctx.fillStyle = variant === 'tufo' ? '#f2f2f2' : '#dcdcdc'; rctx.fillRect(0, 0, 256, 256);
      const base = { cream: '#f0e7d6', ochre: '#e3c087', sand: '#e4d1af', terracotta: '#d89b80', tufo: '#a69a8b', ashlar: '#cbb38c' }[variant];
      ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
      if (variant === 'tufo') {
        for (let y = 0; y < 256; y += 16) {
          ctx.fillStyle = y % 64 === 0 ? '#7c766e' : 'rgba(135,92,66,0.28)'; ctx.fillRect(0, y, 256, y % 64 === 0 ? 7 : 12);
          hctx.fillStyle = y % 64 === 0 ? '#c8c8c8' : '#808080'; hctx.fillRect(0, y, 256, y % 64 === 0 ? 7 : 2);
        }
        for (let x = 0; x < 256; x += 64) {
          ctx.fillStyle = '#7e7870'; ctx.fillRect(x, 0, 6, 256);
          hctx.fillStyle = '#d0d0d0'; hctx.fillRect(x, 0, 6, 256);
        }
      } else if (variant === 'ashlar') {
        const rh = 24;
        for (let y = 0; y < 256; y += rh) {
          const sh = (Math.floor(y / rh) % 2) * 26;
          for (let x = -48; x < 304; x += 52) {
            const tone = 188 + Math.floor(((x * 17 + y * 31) & 15) * 1.4);
            ctx.fillStyle = 'rgb(' + tone + ',' + (tone - 22) + ',' + (tone - 52) + ')';
            ctx.fillRect(x + sh + 1, y + 1, 50, rh - 2);
            const ht = 155 + ((x + y) % 25);
            hctx.fillStyle = 'rgb(' + ht + ',' + ht + ',' + ht + ')'; hctx.fillRect(x + sh + 2, y + 2, 48, rh - 4);
          }
          ctx.fillStyle = 'rgba(110,88,60,0.36)'; ctx.fillRect(0, y, 256, 1.5);
          hctx.fillStyle = '#555555'; hctx.fillRect(0, y, 256, 2);
        }
      } else {
        for (let i = 0; i < 2400; i++) {
          const gx = (i * 73) % 256, gy = (i * 137) % 256, br = i % 2 === 0;
          ctx.fillStyle = br ? 'rgba(255,255,255,0.065)' : 'rgba(90,68,45,0.055)'; ctx.fillRect(gx, gy, 2, 2);
          hctx.fillStyle = br ? 'rgba(220,220,220,0.18)' : 'rgba(90,90,90,0.18)'; hctx.fillRect(gx, gy, 2, 2);
        }
      }
      const shCol = (variant === 'cream' || variant === 'terracotta') ? '#2f4b35' : variant === 'tufo' ? '#4f4943' : '#4d3627';
      if (variant !== 'ashlar') {
        for (let r = 0; r < 4; r++) {
          ctx.fillStyle = variant === 'tufo' ? '#6e6860' : 'rgba(150,132,108,0.44)'; ctx.fillRect(0, r * 64, 256, 4);
          hctx.fillStyle = '#d4d4d4'; hctx.fillRect(0, r * 64, 256, 4);
          for (let col = 0; col < 4; col++) {
            const x = col * 64 + 17, y = r * 64 + 13, w = 29, h = 37;
            if (variant !== 'tufo') {
              ctx.fillStyle = shCol; ctx.fillRect(x - 6, y, 5, h); ctx.fillRect(x + w + 1, y, 5, h);
              hctx.fillStyle = '#c8c8c8'; hctx.fillRect(x - 6, y, 5, h); hctx.fillRect(x + w + 1, y, 5, h);
              rctx.fillStyle = '#a8a8a8'; rctx.fillRect(x - 6, y, 5, h); rctx.fillRect(x + w + 1, y, 5, h);
            }
            const gr = ctx.createLinearGradient(x, y, x + w, y + h);
            gr.addColorStop(0, '#2a3b4c'); gr.addColorStop(0.45, '#1b2632'); gr.addColorStop(1, '#314354');
            ctx.fillStyle = gr; ctx.fillRect(x, y, w, h);
            ctx.strokeStyle = variant === 'tufo' ? '#8b8378' : '#dfd4c2'; ctx.lineWidth = 2.5; ctx.strokeRect(x, y, w, h);
            hctx.fillStyle = '#484848'; hctx.fillRect(x + 1, y + 1, w - 2, h - 2);
            rctx.fillStyle = '#242424'; rctx.fillRect(x + 1, y + 1, w - 2, h - 2);
            if ((r * 7 + col * 11) % 3 !== 0) { ectx.fillStyle = '#ffd078'; ectx.fillRect(x + 2, y + 2, w - 4, h - 4); }
          }
        }
      }
      const rx = variant === 'ashlar' ? 0.22 : 0.16, ry = variant === 'ashlar' ? 0.22 : 0.13;
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(rx, ry);
      const em = new THREE.CanvasTexture(ec); em.colorSpace = THREE.SRGBColorSpace; em.wrapS = em.wrapT = THREE.RepeatWrapping; em.repeat.set(rx, ry);
      const roughnessMap = new THREE.CanvasTexture(rc); roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.repeat.set(rx, ry);
      const normalMap = makeNormalFromCanvas(hc, 2.2, rx, ry);
      return { map, em, normalMap, roughnessMap };
    }

    function makeRoofTex() {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128; const ctx = c.getContext('2d');
      const hc = document.createElement('canvas'); hc.width = 128; hc.height = 128; const hctx = hc.getContext('2d');
      const rc = document.createElement('canvas'); rc.width = 128; rc.height = 128; const rctx = rc.getContext('2d');
      rctx.fillStyle = '#c4c4c4'; rctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#b95c3c'; ctx.fillRect(0, 0, 128, 128);
      hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, 128, 128);
      for (let x = 0; x < 128; x += 8) {
        const g = ctx.createLinearGradient(x, 0, x + 8, 0);
        g.addColorStop(0, 'rgba(65,22,10,0.34)'); g.addColorStop(0.5, 'rgba(255,210,175,0.18)'); g.addColorStop(1, 'rgba(65,22,10,0.32)');
        ctx.fillStyle = g; ctx.fillRect(x, 0, 8, 128);
        const hg = hctx.createLinearGradient(x, 0, x + 8, 0);
        hg.addColorStop(0, '#383838'); hg.addColorStop(0.5, '#f0f0f0'); hg.addColorStop(1, '#383838');
        hctx.fillStyle = hg; hctx.fillRect(x, 0, 8, 128);
      }
      for (let y = 0; y < 128; y += 14) {
        ctx.fillStyle = 'rgba(55,18,8,0.22)'; ctx.fillRect(0, y, 128, 2);
        hctx.fillStyle = '#404040'; hctx.fillRect(0, y, 128, 2);
      }
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(0.28, 0.28);
      const roughnessMap = new THREE.CanvasTexture(rc); roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.repeat.set(0.28, 0.28);
      const normalMap = makeNormalFromCanvas(hc, 2.8, 0.28, 0.28);
      return { map, normalMap, roughnessMap };
    }

    function makeTerrainTex() {
      const sz = 256, c = document.createElement('canvas'); c.width = sz; c.height = sz; const ctx = c.getContext('2d');
      const hc = document.createElement('canvas'); hc.width = sz; hc.height = sz; const hctx = hc.getContext('2d');
      ctx.fillStyle = '#d4cbb8'; ctx.fillRect(0, 0, sz, sz); hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, sz, sz);
      for (let i = 0; i < 4200; i++) {
        const x = (i * 53 + Math.floor(i / 17) * 19) % sz, y = (i * 97 + Math.floor(i / 23) * 13) % sz, s = 1 + (i % 4), k = i % 5;
        ctx.fillStyle = k === 0 ? 'rgba(246,240,224,0.22)' : k === 1 ? 'rgba(132,128,96,0.16)' : 'rgba(105,92,72,0.12)';
        hctx.fillStyle = k === 0 ? 'rgba(220,220,220,0.25)' : k === 1 ? 'rgba(110,110,110,0.22)' : 'rgba(85,85,85,0.2)';
        ctx.fillRect(x, y, s, s); hctx.fillRect(x, y, s, s);
      }
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(68, 68);
      const normalMap = makeNormalFromCanvas(hc, 2.0, 68, 68);
      return { map, normalMap };
    }

    function makePavingTex(kind) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256; const ctx = c.getContext('2d');
      const hc = document.createElement('canvas'); hc.width = 256; hc.height = 256; const hctx = hc.getContext('2d');
      hctx.fillStyle = '#888888'; hctx.fillRect(0, 0, 256, 256);
      if (kind === 'asphalt') {
        ctx.fillStyle = '#2d3138'; ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 2200; i++) {
          const rx = (i * 61) % 256, ry = (i * 113) % 256;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.09)'; ctx.fillRect(rx, ry, 2, 2);
          hctx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#686868'; hctx.fillRect(rx, ry, 2, 2);
        }
        ctx.fillStyle = 'rgba(248,248,245,0.72)'; ctx.fillRect(123, 10, 10, 82); ctx.fillRect(123, 138, 10, 82);
        ctx.fillStyle = 'rgba(235,235,230,0.35)'; ctx.fillRect(6, 0, 4, 256); ctx.fillRect(246, 0, 4, 256);
      } else if (kind === 'cobble') {
        ctx.fillStyle = '#5f6368'; ctx.fillRect(0, 0, 256, 256);
        hctx.fillStyle = '#303030'; hctx.fillRect(0, 0, 256, 256);
        const rh = 16, cw = 24;
        for (let y = 0; y < 256; y += rh) {
          const off = (Math.floor(y / rh) % 2) * (cw * 0.5);
          for (let x = -cw; x < 256 + cw; x += cw) {
            const v = 96 + Math.floor(Math.random() * 24);
            ctx.fillStyle = 'rgb(' + v + ',' + (v + 2) + ',' + (v + 4) + ')';
            ctx.fillRect(x + off + 1, y + 1, cw - 2, rh - 2);
            hctx.fillStyle = '#dcdcdc'; hctx.fillRect(x + off + 2, y + 2, cw - 4, rh - 4);
          }
        }
      } else {
        ctx.fillStyle = kind === 'piazza' ? '#95989c' : '#c7bda8'; ctx.fillRect(0, 0, 256, 256);
        hctx.fillStyle = '#404040'; hctx.fillRect(0, 0, 256, 256);
        const rh = kind === 'piazza' ? 24 : 20, cw = kind === 'piazza' ? 36 : 30;
        for (let y = 0; y < 256; y += rh) {
          const off = (Math.floor(y / rh) % 2) * (cw * 0.5);
          for (let x = -cw; x < 256 + cw; x += cw) {
            const v = (kind === 'piazza' ? 148 : 184) + Math.floor(Math.random() * 18);
            ctx.fillStyle = kind === 'piazza' ? 'rgb(' + v + ',' + v + ',' + (v - 2) + ')' : 'rgb(' + v + ',' + (v - 8) + ',' + (v - 18) + ')';
            ctx.fillRect(x + off + 1.5, y + 1.5, cw - 3, rh - 3);
            hctx.fillStyle = '#d8d8d8'; hctx.fillRect(x + off + 2, y + 2, cw - 4, rh - 4);
          }
        }
      }
      const rep = kind === 'basolato' ? 0.18 : kind === 'cobble' ? 0.24 : kind === 'piazza' ? 0.09 : 1;
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(rep, rep);
      const normalMap = makeNormalFromCanvas(hc, kind === 'asphalt' ? 1.2 : 2.1, rep, rep);
      return { map, normalMap };
    }

    function makePiazzaGaribaldiTex() {
      const sz = 512, c = document.createElement('canvas'); c.width = sz; c.height = sz;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#7b7f84'; ctx.fillRect(0, 0, sz, sz);
      for (let y = 0; y < sz; y += 16) for (let x = 0; x < sz; x += 16) {
        const v = 122 + ((x * 7 + y * 13) % 19) - 9;
        ctx.fillStyle = 'rgb(' + v + ',' + (v + 1) + ',' + (v + 2) + ')';
        ctx.fillRect(x + 1, y + 1, 14, 14);
      }
      const band = (x1, y1, x2, y2, w) => {
        ctx.strokeStyle = '#62666b'; ctx.lineWidth = w + 5; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = '#dfd7c6'; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      };
      ctx.lineCap = 'square';
      band(0, 0, sz, sz, 28); band(sz, 0, 0, sz, 28);
      band(sz * 0.5, 0, sz, sz * 0.5, 24); band(0, sz * 0.5, sz * 0.5, sz, 24);
      band(sz * 0.5, 0, 0, sz * 0.5, 24); band(sz, sz * 0.5, sz * 0.5, sz, 24);
      band(0, sz * 0.5, sz, sz * 0.5, 20); band(sz * 0.5, 0, sz * 0.5, sz, 20);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function pointInPoly(px, pz, pts) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x, zi = pts[i].z, xj = pts[j].x, zj = pts[j].z;
        if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) inside = !inside;
      }
      return inside;
    }

    const signTexCache = new Map();
    function makeRealShopSignTex(label, kind) {
      const text = (label || 'Attività').trim(), key = kind + ':' + text;
      if (signTexCache.has(key)) return signTexCache.get(key);
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const ctx = c.getContext('2d');
      const isNaif = kind === 'NAIF' || /naif/i.test(text);
      const pal = isNaif ? { bg: '#141416', fg: '#f8fafc', bd: '#f59e0b' } : ({
        bar: { bg: '#3f2214', fg: '#fbbf24', bd: '#d97706' },
        negozio: { bg: '#1e3a8a', fg: '#ffffff', bd: '#93c5fd' },
        panificio: { bg: '#78350f', fg: '#fef3c7', bd: '#f59e0b' },
        farmacia: { bg: '#14532d', fg: '#ffffff', bd: '#4ade80' },
        banca: { bg: '#1f2937', fg: '#f8fafc', bd: '#eab308' }
      }[kind] || { bg: '#1e3a8a', fg: '#ffffff', bd: '#93c5fd' });
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = pal.bd; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 248, 56);
      const isPharm = kind === 'farmacia' && /farmaci/i.test(text);
      const tx = isPharm ? 142 : 128, maxW = isPharm ? 186 : 228;
      if (isPharm) { ctx.fillStyle = '#4ade80'; ctx.fillRect(22, 18, 10, 28); ctx.fillRect(13, 27, 28, 10); }
      ctx.fillStyle = pal.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      let fs = isNaif ? 32 : 27;
      const setFont = sz => { ctx.font = isNaif ? 'italic bold ' + sz + 'px Georgia, serif' : 'bold ' + sz + 'px system-ui, sans-serif'; };
      setFont(fs);
      while (ctx.measureText(text).width > maxW && fs > 14) { fs -= 2; setFont(fs); }
      if (ctx.measureText(text).width > maxW && text.includes(' ')) {
        const w = text.split(/\\s+/), mid = Math.ceil(w.length / 2);
        ctx.font = 'bold 17px system-ui, sans-serif';
        ctx.fillText(w.slice(0, mid).join(' '), tx, 22, maxW);
        ctx.fillText(w.slice(mid).join(' '), tx, 44, maxW);
      } else ctx.fillText(text, tx, 33, maxW);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      signTexCache.set(key, tex);
      return tex;
    }

    function makePlaqueTex(text) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 96;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ece6da'; ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = '#78716c'; ctx.lineWidth = 6; ctx.strokeRect(6, 6, 244, 84);
      ctx.fillStyle = '#1e3a8a'; ctx.fillRect(22, 28, 18, 24);
      ctx.fillStyle = '#eab308'; ctx.fillRect(26, 33, 10, 14);
      ctx.fillStyle = '#292524'; ctx.font = 'bold 24px Georgia, serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 144, 49);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    }

    function makeStreetSignTex(kind) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128;
      const ctx = c.getContext('2d'); ctx.clearRect(0, 0, 128, 128);
      if (kind === 'oneway') {
        ctx.fillStyle = '#1d4ed8'; ctx.fillRect(12, 12, 104, 104);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 6; ctx.strokeRect(16, 16, 96, 96);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(54, 48, 20, 48);
        ctx.beginPath(); ctx.moveTo(64, 26); ctx.lineTo(90, 54); ctx.lineTo(38, 54); ctx.closePath(); ctx.fill();
      } else if (kind === 'pedestrian') {
        ctx.fillStyle = '#1d4ed8'; ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(64, 38, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(58, 48, 12, 32); ctx.fillRect(48, 76, 10, 24); ctx.fillRect(68, 76, 10, 24);
      } else if (kind === 'busstop') {
        ctx.fillStyle = '#d6d3d1'; ctx.fillRect(14, 14, 100, 100);
        ctx.strokeStyle = '#44403c'; ctx.lineWidth = 5; ctx.strokeRect(16, 16, 96, 96);
        ctx.fillStyle = '#1c1917'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('fermata', 64, 52); ctx.fillText('bus', 64, 80);
      } else {
        ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillRect(26, 54, 76, 20);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    }

    function computeChiesaMadrePose(osm, piazzaAxisAngle) {
      const pg = osm.pgCenter, cm = osm.cmCenter, fp = osm.cmFootprint, fallbackRotY = piazzaAxisAngle + Math.PI * 0.5;
      if (fp && fp.pts && fp.pts.length >= 3) {
        let bestScore = -Infinity, bestMid = null, bestN = null;
        for (let i = 0; i < fp.pts.length; i++) {
          const a = fp.pts[i], b = fp.pts[(i + 1) % fp.pts.length], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
          if (len < 4) continue;
          const mid = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
          let nx = dz / len, nz = -dx / len;
          const toPgX = pg.x - mid.x, toPgZ = pg.z - mid.z, distPg = Math.hypot(toPgX, toPgZ) || 1;
          let dot = (nx * toPgX + nz * toPgZ) / distPg;
          if (dot < 0) { nx = -nx; nz = -nz; dot = -dot; }
          if (dot < 0.55) continue;
          const score = len * dot - distPg * 0.65;
          if (score > bestScore) { bestScore = score; bestMid = mid; bestN = { x: nx, z: nz }; }
        }
        if (bestMid && bestN) {
          return { anchorPos: { x: bestMid.x - bestN.x * 6.9, z: bestMid.z - bestN.z * 6.9 }, frontMid: bestMid, rotY: Math.atan2(bestN.x, bestN.z) };
        }
      }
      return { anchorPos: cm, frontMid: { x: cm.x + Math.sin(fallbackRotY) * 6.9, z: cm.z + Math.cos(fallbackRotY) * 6.9 }, rotY: fallbackRotY };
    }

    function addChurchMonument(scene, terrain, pos, lookAt, scale, towerSide, domed, isMadre, cmPose) {
      const placePos = isMadre && cmPose ? cmPose.anchorPos : pos;
      const g = new THREE.Group();
      g.position.set(placePos.x, terrain.getHeight(placePos.x, placePos.z), placePos.z);
      g.rotation.y = isMadre && cmPose ? cmPose.rotY : Math.atan2(lookAt.x - placePos.x, lookAt.z - placePos.z);
      g.scale.setScalar(scale);

      if (isMadre) {
        const ashTex = makeFacadeTex('ashlar');
        const ashMat = new THREE.MeshStandardMaterial({ map: ashTex.map, normalMap: ashTex.normalMap, normalScale: new THREE.Vector2(1.05, 1.05), roughnessMap: ashTex.roughnessMap, color: '#eadbc2', roughness: 0.96 });
        const tMat = new THREE.MeshStandardMaterial({ color: '#dccab0', roughness: 0.72 });
        const mMat = new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.45 });
        const wMat = new THREE.MeshStandardMaterial({ color: '#462a18', roughness: 0.74 });
        const bMat = new THREE.MeshStandardMaterial({ color: '#b75d45', roughness: 0.8 });
        const iMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.45, metalness: 0.78 });
        const lfMat = new THREE.MeshStandardMaterial({ color: '#4d7c3f', roughness: 0.76 });

        const nave = new THREE.Mesh(new THREE.BoxGeometry(13.8, 15.2, 20), ashMat); nave.position.set(0, 7.6, -4.4); nave.castShadow = nave.receiveShadow = true;
        const fac = new THREE.Mesh(new THREE.BoxGeometry(14.4, 16.8, 2.2), ashMat); fac.position.set(0, 8.4, 5.8); fac.castShadow = fac.receiveShadow = true;
        const corn = new THREE.Mesh(new THREE.BoxGeometry(15.1, 0.95, 2.65), tMat); corn.position.set(0, 16.65, 5.9);
        const crest = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.35, 1.4), tMat); crest.position.set(0, 17.7, 5.75);
        g.add(nave, fac, corn, crest);

        for (const px of [-6.1, -2.2, 2.2, 6.1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.88, 15.8, 0.48), tMat); p.position.set(px, 8.0, 6.85); g.add(p); }
        for (const px of [-2.2, 2.2]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(1.24, 1.75, 0.88), tMat); pl.position.set(px, 0.9, 7.05); g.add(pl); }
        const door = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.3, 0.42), wMat); door.position.set(0, 2.85, 6.82);
        const archD = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.42, 16, 1, false, 0, Math.PI), wMat); archD.rotation.set(Math.PI / 2, 0, Math.PI / 2); archD.position.set(0, 4.7, 6.82);
        const stemma = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.55, 0.35), tMat); stemma.position.set(0, 8.85, 6.95);
        const winF = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.0, 0.45), tMat); winF.position.set(0, 12.1, 6.88);
        const winG = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.5), new THREE.MeshStandardMaterial({ color: '#1e2733', roughness: 0.25 })); winG.position.set(0, 12.1, 6.9);
        const sw = new THREE.Mesh(new THREE.BoxGeometry(16.0, 0.26, 2.5), tMat); sw.position.set(0, 0.14, 8.05); sw.receiveShadow = true;
        g.add(door, archD, stemma, winF, winG, sw);

        for (let s = 0; s < 3; s++) { const st = new THREE.Mesh(new THREE.BoxGeometry(4.2 - s * 0.25, 0.2, 1.15 - s * 0.28), mMat); st.position.set(0, 0.3 + s * 0.19, 7.45 - s * 0.24); g.add(st); }
        for (const px of [-2.55, 2.55]) {
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.65, 12), tMat); pot.position.set(px, 0.58, 7.95); g.add(pot);
          for (let f = 0; f < 6; f++) { const fr = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.82, 5), lfMat); const a = (f / 6) * Math.PI * 2; fr.position.set(px + Math.cos(a) * 0.22, 1.12, 7.95 + Math.sin(a) * 0.22); fr.rotation.set(Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65); g.add(fr); }
        }
        const bPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 2.4, 6), iMat); bPole.position.set(-5.2, 1.45, 8.85);
        const bSign = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.04), new THREE.MeshStandardMaterial({ map: makeStreetSignTex('busstop'), roughness: 0.45 })); bSign.position.set(-5.2, 2.45, 8.85);
        g.add(bPole, bSign);

        const tx = -5.8, tz = 2.6;
        const tower = new THREE.Mesh(new THREE.BoxGeometry(4.0, 21.8, 4.0), bMat); tower.position.set(tx, 10.9, tz); tower.castShadow = true;
        const tCap = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.58, 4.45), tMat); tCap.position.set(tx, 21.8, tz);
        const clk = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.24, 18), new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.35 })); clk.rotation.x = Math.PI / 2; clk.position.set(tx, 18.6, tz + 2.05);
        const bTop = new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.2, 4), iMat); bTop.rotation.y = Math.PI / 4; bTop.position.set(tx, 25.7, tz);
        const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.58, 0.85, 10), new THREE.MeshStandardMaterial({ color: '#785a3a', roughness: 0.4, metalness: 0.72 })); bell.position.set(tx, 23.8, tz);
        g.add(tower, tCap, clk, bTop, bell);
        for (const [cx, cz] of [[-1.1,-1.1],[1.1,-1.1],[-1.1,1.1],[1.1,1.1]]) { const pt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.2, 0.14), iMat); pt.position.set(tx + cx, 23.6, tz + cz); g.add(pt); }
        scene.add(g);
        return;
      }

      const sMat = new THREE.MeshStandardMaterial({ color: '#efe3cd', roughness: 0.74 });
      const tMat = new THREE.MeshStandardMaterial({ color: '#dccab0', roughness: 0.68 });
      const dMat = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.78 });
      const rMat = new THREE.MeshStandardMaterial({ color: '#b45a3c', roughness: 0.72 });

      for (let s = 0; s < 3; s++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(11 - s * 0.8, 0.35, 1.4), tMat);
        st.position.set(0, 0.18 + s * 0.32, 7.6 - s * 0.65); g.add(st);
      }
      const fac = new THREE.Mesh(new THREE.BoxGeometry(15.2, 18.8, 2.0), sMat); fac.position.set(0, 9.4, 5.8); fac.castShadow = true; g.add(fac);
      for (const px of [-6.4, -2.6, 2.6, 6.4]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.95, 17.6, 0.55), tMat); p.position.set(px, 8.9, 6.85); g.add(p); }
      const pedSh = new THREE.Shape([new THREE.Vector2(-7.8,0), new THREE.Vector2(7.8,0), new THREE.Vector2(0,4.2)]);
      const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(pedSh, { depth: 1.6, bevelEnabled: false }), sMat); ped.position.set(0, 19.1, 5.05); g.add(ped);
      const cv = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), tMat); cv.position.set(0, 24.2, 5.9);
      const ch = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.26, 0.28), tMat); ch.position.set(0, 24.5, 5.9);
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.6, 0.65), dMat); door.position.set(0, 3.2, 6.85);
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.5, 16), dMat); rose.rotation.x = Math.PI / 2; rose.position.set(0, 13.6, 6.78);
      g.add(cv, ch, door, rose);

      const tx = 9.4 * towerSide;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 26.5, 4.4), sMat); tower.position.set(tx, 13.25, 3.4); tower.castShadow = true; g.add(tower);
      const spire = domed ? new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), rMat) : new THREE.Mesh(new THREE.ConeGeometry(3.1, 4.4, 4), rMat);
      if (!domed) spire.rotation.y = Math.PI / 4;
      spire.position.set(tx, domed ? 28.0 : 29.0, 3.4);
      const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.2, 16), new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.4 }));
      clock.rotation.x = Math.PI / 2; clock.position.set(tx, 20.5, 5.65);
      g.add(spire, clock);
      scene.add(g);
    }

    async function init() {
      retryBtn.style.display = 'none';
      try {
        const [terrain, osm] = await Promise.all([fetchTerrain(), fetchOsm()]);
        loaderEl.style.display = 'none';

        const isSwGl = detectSoftwareWebGL();
        if (!isSwGl) RectAreaLightUniformsLib.init();
        const wrap = document.getElementById('canvas-wrap');
        const renderer = new THREE.WebGLRenderer({ antialias: !isSwGl, powerPreference: 'high-performance' });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        renderer.setPixelRatio(isSwGl ? 1 : Math.min(window.devicePixelRatio, 2));
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.shadowMap.enabled = !isSwGl;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        wrap.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const fog = new THREE.FogExp2('#dfd5c1', 0.00042);
        scene.fog = fog;

        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environmentIntensity = 0.56;
        pmrem.dispose();

        const pg = osm.pgCenter, startY = terrain.getHeight(pg.x, pg.z);
        const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.35, 8500);
        camera.position.set(pg.x - 16, startY + 24, pg.z + 44);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = !isSwGl;
        controls.maxPolarAngle = Math.PI * 0.488;
        controls.target.set(pg.x + 2, startY + 4, pg.z - 4);
        controls.update();

        let composer = null, bloomPass = null;
        if (!isSwGl) {
          composer = new EffectComposer(renderer);
          composer.addPass(new RenderPass(scene, camera));
          bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.22, 0.35, 0.92);
          composer.addPass(bloomPass);
          composer.addPass(new OutputPass());
        }

        const hemi = new THREE.HemisphereLight('#d6e7f7', '#83725d', 0.92); scene.add(hemi);
        const sun = new THREE.DirectionalLight('#fff3db', 2.4);
        sun.castShadow = !isSwGl; sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = sun.shadow.camera.bottom = -420; sun.shadow.camera.right = sun.shadow.camera.top = 420; sun.shadow.camera.far = 1700;
        sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2.6;
        scene.add(sun); scene.add(sun.target);

        const skyMat = new THREE.ShaderMaterial({
          side: THREE.BackSide, depthWrite: false,
          uniforms: { topColor: { value: new THREE.Color('#2767b0') }, horizonColor: { value: new THREE.Color('#cde0ee') } },
          vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
          fragmentShader: 'uniform vec3 topColor; uniform vec3 horizonColor; varying vec3 vW; void main(){ float h=clamp(normalize(vW).y,0.0,1.0); gl_FragColor=vec4(mix(horizonColor,topColor,pow(h,0.5)),1.0); }'
        });
        const sky = new THREE.Mesh(new THREE.SphereGeometry(6200, 24, 14), skyMat);
        scene.add(sky);

        // Terrain + Monte Trabia Tallarita horizon ridges
        const tGeo = new THREE.PlaneGeometry(5000, 5000, 150, 150);
        tGeo.rotateX(-Math.PI / 2);
        const tPos = tGeo.attributes.position, tCol = new Float32Array(tPos.count * 3);
        const cA = new THREE.Color(), cB = new THREE.Color();
        for (let i = 0; i < tPos.count; i++) {
          const x = tPos.getX(i), z = tPos.getZ(i), d = Math.hypot(x, z);
          let h = terrain.getHeight(x, z);
          if (d > 2300) h -= (d - 2300) * 0.02;
          tPos.setY(i, h);
          const patch = Math.sin(x * 0.007) * Math.cos(z * 0.007);
          cB.set(patch > 0.25 ? '#dfd4ba' : '#a8ad78');
          cA.set('#dad0bc').lerp(cB, Math.min(1, Math.max(0, (d - 620) / 700)));
          tCol[i * 3] = cA.r; tCol[i * 3 + 1] = cA.g; tCol[i * 3 + 2] = cA.b;
        }
        tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
        tGeo.computeVertexNormals();
        const tTex = makeTerrainTex();
        const tMesh = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({ vertexColors: true, map: tTex.map, normalMap: tTex.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.94 }));
        tMesh.receiveShadow = !isSwGl; scene.add(tMesh);

        const ridgeMat = new THREE.MeshStandardMaterial({ color: '#9c9582', roughness: 0.95 });
        for (const [rx, rz, sx, sy, sz, mine] of [[2950,-1450,1200,235,760,true],[3250,650,1250,185,850,false],[-2900,-1800,1300,195,900,false],[400,-3400,1600,215,950,false]]) {
          const mg = new THREE.ConeGeometry(1, 1, 7); mg.scale(sx, sy, sz);
          const mm = new THREE.Mesh(mg, ridgeMat);
          const bh = terrain.getHeight(rx, rz) + sy * 0.25 - 35;
          mm.position.set(rx, bh, rz); scene.add(mm);
          if (mine) {
            const tm = new THREE.MeshStandardMaterial({ color: '#5c534a', roughness: 0.85 });
            const hf = new THREE.Mesh(new THREE.BoxGeometry(18, 42, 18), tm); hf.position.set(rx - 120, bh + sy * 0.35, rz + 80);
            const ch = new THREE.Mesh(new THREE.CylinderGeometry(4, 7, 52, 8), tm); ch.position.set(rx - 70, bh + sy * 0.36, rz + 100);
            scene.add(hf, ch);
          }
        }

        // Plazas + Piazza Garibaldi Geometric Paving + 3D Cobble/Asphalt Roads + Raised Curbs
        let piazzaAxisAngle = -0.34;
        if (osm.pgPoly && osm.pgPoly.length >= 3) {
          let bestL = 0;
          for (let i = 0; i < osm.pgPoly.length; i++) {
            const a = osm.pgPoly[i], b = osm.pgPoly[(i + 1) % osm.pgPoly.length], l = Math.hypot(b.x - a.x, b.z - a.z);
            if (l > bestL) { bestL = l; piazzaAxisAngle = Math.atan2(b.x - a.x, b.z - a.z); }
          }
          if (Math.abs(Math.cos(piazzaAxisAngle)) < 0.35) piazzaAxisAngle += Math.PI * 0.5;
          if (Math.cos(piazzaAxisAngle) < 0) piazzaAxisAngle += Math.PI;
        }
        const sinA = Math.sin(piazzaAxisAngle), cosA = Math.cos(piazzaAxisAngle);
        const pLocal = (along, across) => ({ x: pg.x + along * sinA + across * cosA, z: pg.z + along * cosA - across * sinA });
        const cmPose = computeChiesaMadrePose(osm, piazzaAxisAngle);

        const piazzaTex = makePavingTex('piazza');
        const pgGeoTex = makePiazzaGaribaldiTex();
        const basolatoTex = makePavingTex('basolato');
        const cobbleTex = makePavingTex('cobble');
        const aspTex = makePavingTex('asphalt');

        const pgGeoList = [], piazzaGeos = [], parkGeos = [], curbGeos = [];
        for (const pl of osm.plazas) {
          const sp = [];
          for (const p of pl.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.3) sp.push(new THREE.Vector2(p.x, -p.z));
          if (sp.length < 3) continue;
          const g = new THREE.ShapeGeometry(new THREE.Shape(sp)); g.rotateX(-Math.PI / 2);
          const isGar = !pl.park && (/garibaldi/i.test(pl.name || '') || Math.hypot(pl.center.x - pg.x, pl.center.z - pg.z) < 40);
          const pos = g.attributes.position, uv = g.attributes.uv, yo = pl.park ? 0.22 : isGar ? 0.36 : 0.32;
          for (let i = 0; i < pos.count; i++) {
            const wx = pos.getX(i), wz = pos.getZ(i);
            pos.setY(i, terrain.getHeight(wx, wz) + yo);
            if (isGar && uv) { const dx = wx - pg.x, dz = wz - pg.z; uv.setXY(i, (dx * cosA - dz * sinA) * 0.095, (dx * sinA + dz * cosA) * 0.095); }
          }
          g.computeVertexNormals();
          if (pl.park) parkGeos.push(g); else if (isGar) pgGeoList.push(g); else piazzaGeos.push(g);
        }
        const pgIsland = new THREE.PlaneGeometry(24, 48, 10, 18); pgIsland.rotateX(-Math.PI / 2);
        const pgPos = pgIsland.attributes.position, pgUv = pgIsland.attributes.uv;
        for (let i = 0; i < pgPos.count; i++) {
          const lx = pgPos.getX(i), lz = pgPos.getZ(i), wx = pg.x + lz * sinA + lx * cosA, wz = pg.z + lz * cosA - lx * sinA;
          pgPos.setXYZ(i, wx, terrain.getHeight(wx, wz) + 0.38, wz);
          if (pgUv) pgUv.setXY(i, lx * 0.095, lz * 0.095);
        }
        pgIsland.computeVertexNormals(); pgGeoList.push(pgIsland);
        for (const [a0, c0, a1, c1] of [[-24,-12,24,-12],[24,-12,24,12],[24,12,-24,12],[-24,12,-24,-12]]) {
          const p0 = pLocal(a0, c0), p1 = pLocal(a1, c1), sl = Math.hypot(p1.x - p0.x, p1.z - p0.z);
          const sg = new THREE.BoxGeometry(0.48, 0.16, sl + 0.48), mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
          sg.rotateY(Math.atan2(p1.x - p0.x, p1.z - p0.z)); sg.translate(mx, terrain.getHeight(mx, mz) + 0.34, mz); curbGeos.push(sg);
        }
        const mPg = safeMerge(pgGeoList);
        if (mPg) { const m = new THREE.Mesh(mPg, new THREE.MeshStandardMaterial({ map: pgGeoTex, normalMap: piazzaTex.normalMap, normalScale: new THREE.Vector2(0.42, 0.42), color: '#f2efe9', roughness: 0.68, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.receiveShadow = !isSwGl; scene.add(m); }
        const mPiaz = safeMerge(piazzaGeos);
        if (mPiaz) { const m = new THREE.Mesh(mPiaz, new THREE.MeshStandardMaterial({ map: piazzaTex.map, normalMap: piazzaTex.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), color: '#d8d5cf', roughness: 0.76, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); m.receiveShadow = !isSwGl; scene.add(m); }
        const mPark = safeMerge(parkGeos);
        if (mPark) { const m = new THREE.Mesh(mPark, new THREE.MeshStandardMaterial({ color: '#637e49', roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = !isSwGl; scene.add(m); }

        const roadBuckets = { corso: [], cobble: [], pedestrian: [], primary: [], secondary: [], tertiary: [], residential: [], service: [] };
        const cwSpots = [], parkSpots = [], stairSteps = [];
        for (const r of osm.roads) {
          const isCobble = r.isPiazzaPerimeter && !r.isMain && r.cls !== 'pedestrian' && r.cls !== 'service' && r.cls !== 'steps';
          const yOff = r.cls === 'corso' ? 0.34 : r.cls === 'pedestrian' ? 0.31 : isCobble ? 0.31 : r.cls === 'primary' ? 0.30 : r.cls === 'secondary' ? 0.28 : r.cls === 'tertiary' ? 0.26 : r.cls === 'residential' ? 0.24 : 0.21;
          if (r.cls !== 'steps') {
            const g = buildRoadStrip(r.pts, r.width, terrain, yOff);
            if (g) roadBuckets[isCobble ? 'cobble' : r.cls].push(g);
          }
          if (r.isMain || r.cls === 'secondary' || r.isPiazzaPerimeter) {
            const cg = buildCurbStrip(r.pts, r.width, terrain);
            if (cg) curbGeos.push(cg);
          }
          for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i], b = r.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
            if (len < 1.5) continue;
            const ang = Math.atan2(dx, dz), grade = Math.abs(terrain.getHeight(b.x, b.z) - terrain.getHeight(a.x, a.z)) / len;
            if ((r.cls === 'steps' || ((r.cls === 'service' || r.cls === 'pedestrian') && grade > 0.13 && Math.hypot(a.x, a.z) < 550)) && stairSteps.length < 700) {
              const cnt = Math.min(28, Math.max(4, Math.floor(len / 0.8)));
              for (let s = 0; s < cnt; s++) {
                const t = (s + 0.5) / cnt, sx = a.x + dx * t, sz = a.z + dz * t;
                stairSteps.push({ x: sx, y: terrain.getHeight(sx, sz) + 0.28, z: sz, ang, w: Math.min(3.6, r.width) });
              }
            }
            if ((r.isMain || r.cls === 'secondary' || r.isPiazzaPerimeter) && len > 10 && i % 2 === 0 && cwSpots.length < 105) cwSpots.push({ x: a.x + dx * (4.2 / len), z: a.z + dz * (4.2 / len), ang, w: r.width * 0.78 });
            if (len > 18 && r.cls !== 'service' && r.cls !== 'pedestrian' && r.cls !== 'steps' && !r.isPiazzaPerimeter && parkSpots.length < 260) {
              const mx = (a.x + b.x) * 0.5 + (-dz / len) * (r.width * 0.36), mz = (a.z + b.z) * 0.5 + (dx / len) * (r.width * 0.36);
              parkSpots.push({ x: mx, z: mz, ang, blue: r.isMain || Math.hypot(mx, mz) < 280 });
            }
          }
        }
        const swCw = pLocal(25, -13.5); cwSpots.push({ x: swCw.x, z: swCw.z, ang: piazzaAxisAngle + Math.PI * 0.5, w: 5.2 });
        const roadSpecs = [
          ['corso', '#cfc8bc', basolatoTex, 0.76], ['cobble', '#8f949a', cobbleTex, 0.84], ['pedestrian', '#c8c2b7', basolatoTex, 0.78],
          ['primary', '#3b3f47', aspTex, 0.85], ['secondary', '#454952', aspTex, 0.87],
          ['tertiary', '#51555e', aspTex, 0.88], ['residential', '#5c6068', aspTex, 0.90], ['service', '#8a8274', basolatoTex, 0.92]
        ];
        for (const [k, col, tex, ro] of roadSpecs) {
          const m = safeMerge(roadBuckets[k]);
          if (m) { const mesh = new THREE.Mesh(m, new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.58, 0.58), color: col, roughness: ro, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); mesh.receiveShadow = !isSwGl; scene.add(mesh); }
        }
        const mCurb = safeMerge(curbGeos);
        if (mCurb) { const m = new THREE.Mesh(mCurb, new THREE.MeshStandardMaterial({ color: '#ded6c6', roughness: 0.8, side: THREE.DoubleSide })); m.receiveShadow = !isSwGl; scene.add(m); }

        const dummy = new THREE.Object3D(), colTmp = new THREE.Color();
        const busZig = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.18, 2.2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.72, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5 }), 8);
        const cmNx = Math.sin(cmPose.rotY), cmNz = Math.cos(cmPose.rotY), cmTx = -cmNz, cmTz = cmNx;
        for (let i = 0; i < 8; i++) {
          const alongOff = -4.5 + i * 1.45;
          const bp = osm.cmFootprint ? { x: cmPose.frontMid.x + cmNx * 3.8 + cmTx * alongOff, z: cmPose.frontMid.z + cmNz * 3.8 + cmTz * alongOff } : pLocal(2 + i * 1.45, -14.8);
          dummy.position.set(bp.x, terrain.getHeight(bp.x, bp.z) + 0.34, bp.z); dummy.rotation.set(0, cmPose.rotY - Math.PI * 0.5 + (i % 2 === 0 ? 0.65 : -0.65), 0); dummy.scale.setScalar(1); dummy.updateMatrix();
          busZig.setMatrixAt(i, dummy.matrix);
        }
        busZig.instanceMatrix.needsUpdate = true; scene.add(busZig);
        if (stairSteps.length) {
          const sg = new THREE.BoxGeometry(1, 0.28, 0.65);
          const inst = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: '#cfc5b2', roughness: 0.84 }), stairSteps.length);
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
          parkSpots.forEach((ps, i) => {
            dummy.position.set(ps.x, terrain.getHeight(ps.x, ps.z) + 0.33, ps.z); dummy.rotation.set(0, ps.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix); inst.setColorAt(i, colTmp.set(ps.blue ? '#2563eb' : '#f8fafc'));
          });
          inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true; inst.computeBoundingSphere(); scene.add(inst);
        }

        // Buildings + PBR Normal/Roughness + AO Plinths + Pitched Terracotta Coppi Roofs & Ridge Caps + 3D Balconies & Shutters
        const texCream = makeFacadeTex('cream'), texOchre = makeFacadeTex('ochre'), texSand = makeFacadeTex('sand'), texTerra = makeFacadeTex('terracotta'), texTufo = makeFacadeTex('tufo');
        const styleTexMap = { cream: texCream, ochre: texOchre, sand: texSand, terracotta: texTerra, tufo: texTufo, church: texCream, municipio: texCream };
        const roofTex = makeRoofTex();
        const buckets = { cream: [], ochre: [], sand: [], terracotta: [], tufo: [], church: [], 'chiesa-madre': [], municipio: [] }, bucketVerts = { cream: 0, ochre: 0, sand: 0, terracotta: 0, tufo: 0, church: 0, municipio: 0 }, buildingSlices = new Map(), roofs = [], ridges = [], aoPlinths = [], balSpots = [], winSpots = [], buildingMeshes = [];
        for (const b of osm.buildings) {
          if (b.style === 'chiesa-madre') continue;
          const sp = [];
          for (const p of b.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.25) sp.push(new THREE.Vector2(p.x, -p.z));
          if (sp.length < 3 || Math.abs(THREE.ShapeUtils.area(sp)) < 2) continue;
          let minY = Infinity, maxY = -Infinity;
          for (const p of b.pts) { const h = terrain.getHeight(p.x, p.z); if (h < minY) minY = h; if (h > maxY) maxY = h; }
          const baseY = minY - 3.2, topY = maxY + b.h, shape = new THREE.Shape(sp);
          const wgRaw = new THREE.ExtrudeGeometry(shape, { depth: Math.max(2.6, topY - baseY), bevelEnabled: false, curveSegments: 1 });
          wgRaw.rotateX(-Math.PI / 2); wgRaw.translate(0, baseY, 0);
          const wg = wgRaw.index ? wgRaw.toNonIndexed() : wgRaw;
          if (wg !== wgRaw) wgRaw.dispose();
          const vCount = wg.attributes.position.count, vStart = bucketVerts[b.style] || 0;
          bucketVerts[b.style] = vStart + vCount;
          buildingSlices.set(b.id, { st: b.style, start: vStart, count: vCount, mesh: null });
          buckets[b.style].push(wg);
          const rg = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: true, bevelThickness: b.style === 'church' ? 1.8 : 1.15, bevelSize: -0.65, bevelSegments: 2, curveSegments: 1 });
          rg.rotateX(-Math.PI / 2); rg.translate(0, topY + 0.04, 0);
          roofs.push(rg);

          if (Math.hypot(b.center.x, b.center.z) < 760) {
            const aoTop = minY + Math.min(2.2, maxY - minY + 0.42);
            const ag = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.55, aoTop - (minY - 0.8)), bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.14, bevelSegments: 1, curveSegments: 1 });
            ag.rotateX(-Math.PI / 2); ag.translate(0, minY - 0.8, 0); aoPlinths.push(ag);
          }

          if (b.pts.length >= 3 && ridges.length < 1800) {
            let lLen = 0, lAng = 0;
            for (let i = 0; i < b.pts.length; i++) {
              const a0 = b.pts[i], a1 = b.pts[(i + 1) % b.pts.length], l = Math.hypot(a1.x - a0.x, a1.z - a0.z);
              if (l > lLen) { lLen = l; lAng = Math.atan2(a1.x - a0.x, a1.z - a0.z); }
            }
            if (lLen > 5.0) {
              const cg = new THREE.CylinderGeometry(0.16, 0.2, Math.max(2.2, lLen * 0.62), 6);
              cg.rotateX(Math.PI / 2); cg.rotateY(lAng);
              cg.translate(b.center.x, topY + (b.style === 'church' ? 1.88 : 1.24), b.center.z);
              ridges.push(cg);
            }
          }

          if (b.pts.length >= 3) {
            let bestI = 0, bestL = 0;
            for (let i = 0; i < b.pts.length; i++) {
              const p0 = b.pts[i], p1 = b.pts[(i + 1) % b.pts.length], l = Math.hypot(p1.x - p0.x, p1.z - p0.z);
              if (l > bestL && l > 4.2) { bestL = l; bestI = i; }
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
                  if (fy < topY - 1) balSpots.push({ x: mx + nx * 0.42, y: fy, z: mz + nz * 0.42, ang });
                }
              }
              if (b.style !== 'church' && b.style !== 'municipio' && b.style !== 'tufo' && Math.hypot(b.center.x, b.center.z) < 520 && winSpots.length < 2200) {
                const shCol = (b.style === 'cream' || b.style === 'terracotta') ? '#2c4a34' : '#4a3425';
                const slots = bestL > 12 ? [0.16, 0.5, 0.84] : bestL > 7.5 ? [0.22, 0.78] : [0.5];
                for (let fl = 1; fl <= Math.min(3, b.lv - 1); fl++) {
                  const wy = maxY + fl * 3.15 + 1.45;
                  if (wy > topY - 1.2) continue;
                  for (const t of slots) {
                    if (b.balconies && Math.abs(t - 0.5) < 0.12 && bestL <= 10) continue;
                    winSpots.push({ x: p0.x + ex * t + nx * 0.12, y: wy, z: p0.z + ez * t + nz * 0.12, ang, col: shCol });
                  }
                }
              }
            }
          }
        }
        const bMats = [], wallMeshesByStyle = new Map();
        for (const [st, tex] of [['cream',texCream],['ochre',texOchre],['sand',texSand],['terracotta',texTerra],['tufo',texTufo],['church',texCream],['municipio',texCream]]) {
          const m = safeMerge(buckets[st]);
          if (m) {
            const pCnt = m.attributes.position.count, cols = new Float32Array(pCnt * 3);
            cols.fill(1); m.setAttribute('color', new THREE.BufferAttribute(cols, 3));
            const mat = new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.92, 0.92), roughnessMap: tex.roughnessMap, emissiveMap: tex.em, emissive: '#ffbe66', emissiveIntensity: 0, roughness: st === 'church' || st === 'municipio' ? 0.92 : 1.0, metalness: 0.04, vertexColors: true });
            bMats.push(mat); const mesh = new THREE.Mesh(m, mat); mesh.castShadow = mesh.receiveShadow = !isSwGl; scene.add(mesh);
            wallMeshesByStyle.set(st, mesh);
            if (st !== 'church' && st !== 'municipio') buildingMeshes.push(mesh);
          }
        }
        buildingSlices.forEach(sl => { sl.mesh = wallMeshesByStyle.get(sl.st) || null; });
        const mAo = safeMerge(aoPlinths);
        if (mAo) { const m = new THREE.Mesh(mAo, new THREE.MeshStandardMaterial({ color: '#3f3830', roughness: 0.98 })); m.receiveShadow = !isSwGl; scene.add(m); }
        const mRoofs = safeMerge(roofs);
        if (mRoofs) { const m = new THREE.Mesh(mRoofs, new THREE.MeshStandardMaterial({ map: roofTex.map, normalMap: roofTex.normalMap, normalScale: new THREE.Vector2(1.15, 1.15), roughnessMap: roofTex.roughnessMap, color: '#c96b46', roughness: 1.0, metalness: 0.02 })); m.castShadow = m.receiveShadow = !isSwGl; scene.add(m); }
        const mRidges = safeMerge(ridges);
        if (mRidges) { const m = new THREE.Mesh(mRidges, new THREE.MeshStandardMaterial({ color: '#9c4b2f', roughness: 0.78 })); m.castShadow = !isSwGl; scene.add(m); }

        if (balSpots.length) {
          const slabG = new THREE.BoxGeometry(2.35, 0.16, 0.92);
          const rf = new THREE.BoxGeometry(2.35, 0.07, 0.07); rf.translate(0, 0.92, 0.43);
          const rl = new THREE.BoxGeometry(0.06, 0.07, 0.88); rl.translate(-1.14, 0.92, 0);
          const rr = new THREE.BoxGeometry(0.06, 0.07, 0.88); rr.translate(1.14, 0.92, 0);
          const bars = [rf, rl, rr];
          for (let bx = -1; bx <= 1.01; bx += 0.34) { const bar = new THREE.BoxGeometry(0.04, 0.86, 0.04); bar.translate(bx, 0.48, 0.43); bars.push(bar); }
          for (const cx of [-0.82, 0.82]) {
            const tb = new THREE.BoxGeometry(0.11, 0.08, 0.82); tb.translate(cx, -0.11, 0.01);
            const ds = new THREE.BoxGeometry(0.09, 0.54, 0.12); ds.rotateX(0.68); ds.translate(cx, -0.32, -0.08);
            const sv = new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8); sv.rotateZ(Math.PI / 2); sv.translate(cx, -0.26, 0.22);
            bars.push(tb, ds, sv);
          }
          const railG = safeMerge(bars);
          const slabs = new THREE.InstancedMesh(slabG, new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.82 }), balSpots.length);
          const rails = new THREE.InstancedMesh(railG, new THREE.MeshStandardMaterial({ color: '#202225', roughness: 0.44, metalness: 0.78 }), balSpots.length);
          balSpots.forEach((bs, i) => { dummy.position.set(bs.x, bs.y, bs.z); dummy.rotation.set(0, bs.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); slabs.setMatrixAt(i, dummy.matrix); rails.setMatrixAt(i, dummy.matrix); });
          slabs.instanceMatrix.needsUpdate = rails.instanceMatrix.needsUpdate = true; slabs.computeBoundingSphere(); rails.computeBoundingSphere(); scene.add(slabs, rails);
        }
        if (winSpots.length) {
          const sBot = new THREE.BoxGeometry(1.24, 0.1, 0.22); sBot.translate(0, -0.74, 0.04);
          const lTop = new THREE.BoxGeometry(1.22, 0.11, 0.18); lTop.translate(0, 0.74, 0.02);
          const jL = new THREE.BoxGeometry(0.1, 1.44, 0.12); jL.translate(-0.54, 0, -0.01);
          const jR = new THREE.BoxGeometry(0.1, 1.44, 0.12); jR.translate(0.54, 0, -0.01);
          const wfGeo = safeMerge([sBot, lTop, jL, jR]);
          const shL = new THREE.BoxGeometry(0.46, 1.38, 0.06); shL.translate(-0.23, 0, 0); shL.rotateY(-0.52); shL.translate(-0.54, 0, 0.06);
          const shR = new THREE.BoxGeometry(0.46, 1.38, 0.06); shR.translate(0.23, 0, 0); shR.rotateY(0.52); shR.translate(0.54, 0, 0.06);
          const shGeo = safeMerge([shL, shR]);
          const wfInst = new THREE.InstancedMesh(wfGeo, new THREE.MeshStandardMaterial({ color: '#dfd5c3', roughness: 0.82 }), winSpots.length);
          const shInst = new THREE.InstancedMesh(shGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 }), winSpots.length);
          wfInst.castShadow = shInst.castShadow = !isSwGl;
          winSpots.forEach((ws, i) => { dummy.position.set(ws.x, ws.y, ws.z); dummy.rotation.set(0, ws.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); wfInst.setMatrixAt(i, dummy.matrix); shInst.setMatrixAt(i, dummy.matrix); shInst.setColorAt(i, colTmp.set(ws.col)); });
          wfInst.instanceMatrix.needsUpdate = shInst.instanceMatrix.needsUpdate = true; if (shInst.instanceColor) shInst.instanceColor.needsUpdate = true;
          wfInst.computeBoundingSphere(); shInst.computeBoundingSphere(); scene.add(wfInst, shInst);
        }

        const groundFloorGroup = new THREE.Group(), editHighlightGroup = new THREE.Group(), editedBuildingsGroup = new THREE.Group(), photoMarkersGroup = new THREE.Group();
        scene.add(groundFloorGroup, editHighlightGroup, editedBuildingsGroup, photoMarkersGroup);

        const buildingEdits = new Map(), hiddenMerged = new Set(), editedBuildingGroups = new Map(), editedPickMeshes = new Map();
        const roofMatStandalone = new THREE.MeshStandardMaterial({ map: roofTex.map, normalMap: roofTex.normalMap, normalScale: new THREE.Vector2(1.15, 1.15), roughnessMap: roofTex.roughnessMap, color: '#c96b46', roughness: 1.0, metalness: 0.02 });
        try {
          const rawEdits = localStorage.getItem(SHOP_STORAGE_KEY);
          if (rawEdits) {
            const parsed = JSON.parse(rawEdits);
            for (const [k, v] of Object.entries(parsed)) {
              const id = Number(k);
              if (Number.isFinite(id) && v && (v.action === 'residential' || v.action === 'shop' || v.action === 'keep')) {
                const normStyle = typeof v.style === 'string' ? v.style.replace(/^plaster-|^raw-/, '') : undefined;
                buildingEdits.set(id, { ...v, style: normStyle });
              }
            }
          }
        } catch {}
        const saveBuildingEdits = () => {
          try {
            const obj = {};
            buildingEdits.forEach((v, k) => { obj[String(k)] = v; });
            localStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(obj));
          } catch {}
        };
        const getEffectiveParams = b => {
          const ed = buildingEdits.get(b.id);
          return {
            h: typeof ed?.height === 'number' && Number.isFinite(ed.height) ? ed.height : b.h,
            style: ed?.style && styleTexMap[ed.style] ? ed.style : b.style
          };
        };
        const getActiveShop = b => {
          const ed = buildingEdits.get(b.id);
          if (ed) {
            if (ed.action === 'residential') return null;
            if (ed.action === 'shop' && ed.name) return { name: ed.name, kind: ed.tipo || 'negozio', source: 'custom', edgeIdx: ed.edgeIdx ?? b.defaultShop?.edgeIdx };
          }
          return b.defaultShop;
        };
        const getEdgePose = (b, prefIdx) => {
          if (b.pts.length < 3) return null;
          let idx = -1;
          if (typeof prefIdx === 'number' && prefIdx >= 0 && prefIdx < b.pts.length) {
            const a = b.pts[prefIdx], c = b.pts[(prefIdx + 1) % b.pts.length];
            if (Math.hypot(c.x - a.x, c.z - a.z) > 2.8) idx = prefIdx;
          }
          if (idx === -1) {
            let bestL = 0;
            for (let i = 0; i < b.pts.length; i++) {
              const a = b.pts[i], c = b.pts[(i + 1) % b.pts.length], l = Math.hypot(c.x - a.x, c.z - a.z);
              if (l > bestL && l > 3.6) { bestL = l; idx = i; }
            }
          }
          if (idx === -1) return null;
          const p0 = b.pts[idx], p1 = b.pts[(idx + 1) % b.pts.length], ex = p1.x - p0.x, ez = p1.z - p0.z, len = Math.hypot(ex, ez) || 1;
          const mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
          let nx = -ez / len, nz = ex / len;
          if (nx * (mx - b.center.x) + nz * (mz - b.center.z) < 0) { nx = -nx; nz = -nz; }
          return { x: mx + nx * 0.28, y: terrain.getHeight(mx, mz), z: mz + nz * 0.28, ang: Math.atan2(nx, nz), nx, nz, len };
        };
        const clearGroup = grp => {
          while (grp.children.length) {
            const ch = grp.children[0]; grp.remove(ch);
            ch.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (Array.isArray(o.material)) o.material.forEach(m => m.dispose()); else o.material.dispose(); } });
          }
        };
        const buildBarNaifPergola = () => {
          const naifP = pLocal(-12, 10.6), naifG = new THREE.Group();
          naifG.position.set(naifP.x, terrain.getHeight(naifP.x, naifP.z) + 0.36, naifP.z); naifG.rotation.y = piazzaAxisAngle;
          const wStMat = new THREE.MeshStandardMaterial({ color: '#f4f4f5', roughness: 0.45 }), canMat = new THREE.MeshStandardMaterial({ color: '#f9f8f4', roughness: 0.72 }), dFurn = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.55 });
          const pRoof = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.18, 11.4), canMat); pRoof.position.set(0, 3.05, 0); pRoof.rotation.z = 0.05; naifG.add(pRoof);
          for (const px of [-2.35, 2.35]) for (const pz of [-5.2, 0, 5.2]) { const po = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.05, 0.12), wStMat); po.position.set(px, 1.52, pz); naifG.add(po); }
          for (const tz of [-3.6, -1.2, 1.2, 3.6]) for (const tx of [-1.0, 0.9]) { const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 8), dFurn); tb.position.set(tx, 0.78, tz); naifG.add(tb); }
          const nCorn = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.3, 6.2), new THREE.MeshStandardMaterial({ color: '#a54a36', roughness: 0.8 })); nCorn.position.set(3.2, 1.65, -2.6);
          const nSign = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.65, 2.8), new THREE.MeshStandardMaterial({ map: makeRealShopSignTex('Bar Naif', 'bar'), roughness: 0.4 })); nSign.position.set(2.9, 3.25, -1.8);
          naifG.add(nCorn, nSign); groundFloorGroup.add(naifG);
        };
        const shopRectLights = [];
        const rebuildGroundFloors = () => {
          for (const rl of shopRectLights) { scene.remove(rl); rl.dispose(); }
          shopRectLights.length = 0;
          clearGroup(groundFloorGroup);
          const resDoors = [], resShutters = [], realShops = [];
          for (const b of osm.buildings) {
            if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
            const sh = getActiveShop(b), pose = getEdgePose(b, sh?.edgeIdx);
            if (!pose) continue;
            if (sh) realShops.push({ ...pose, shop: sh });
            else if (resDoors.length + resShutters.length < 1800) {
              if (b.id % 3 === 0) resShutters.push(pose); else resDoors.push(pose);
            }
          }
          const stTrim = new THREE.MeshStandardMaterial({ color: '#d9ceb8', roughness: 0.78 });
          if (resDoors.length) {
            const fg = new THREE.BoxGeometry(1.52, 2.55, 0.24); fg.translate(0, 1.32, -0.05);
            const dg = new THREE.BoxGeometry(1.16, 2.28, 0.28); dg.translate(0, 1.2, -0.03);
            const fi = new THREE.InstancedMesh(fg, stTrim, resDoors.length);
            const di = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ color: '#4c3222', roughness: 0.76 }), resDoors.length);
            resDoors.forEach((d, i) => { dummy.position.set(d.x, d.y + 0.15, d.z); dummy.rotation.set(0, d.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); fi.setMatrixAt(i, dummy.matrix); di.setMatrixAt(i, dummy.matrix); });
            fi.instanceMatrix.needsUpdate = di.instanceMatrix.needsUpdate = true; groundFloorGroup.add(fi, di);
          }
          if (resShutters.length) {
            const fg = new THREE.BoxGeometry(2.55, 2.45, 0.24); fg.translate(0, 1.26, -0.05);
            const sg = new THREE.BoxGeometry(2.2, 2.22, 0.28); sg.translate(0, 1.15, -0.03);
            const fi = new THREE.InstancedMesh(fg, stTrim, resShutters.length);
            const si = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: '#5a605d', roughness: 0.62, metalness: 0.35 }), resShutters.length);
            resShutters.forEach((s, i) => { dummy.position.set(s.x, s.y + 0.15, s.z); dummy.rotation.set(0, s.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); fi.setMatrixAt(i, dummy.matrix); si.setMatrixAt(i, dummy.matrix); });
            fi.instanceMatrix.needsUpdate = si.instanceMatrix.needsUpdate = true; groundFloorGroup.add(fi, si);
          }
          if (realShops.length) {
            const vg = new THREE.BoxGeometry(3.4, 2.5, 0.25); vg.translate(0, 1.35, -0.08);
            const ag = new THREE.BoxGeometry(3.6, 0.18, 1.35); ag.rotateX(0.28); ag.translate(0, 2.75, 0.56);
            const sg = new THREE.BoxGeometry(2.85, 0.68, 0.12); sg.translate(0, 3.38, 0.22);
            const vi = new THREE.InstancedMesh(vg, new THREE.MeshStandardMaterial({ color: '#1b232b', emissive: '#ffb85c', emissiveIntensity: 0.24, roughness: 0.25 }), realShops.length);
            const ai = new THREE.InstancedMesh(ag, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }), realShops.length);
            const awnPal = { bar: '#993d2b', negozio: '#1e3a5f', panificio: '#b45309', farmacia: '#15803d', banca: '#334155' };
            const tblSpots = [];
            realShops.forEach((rs, i) => {
              dummy.position.set(rs.x, rs.y + 0.2, rs.z); dummy.rotation.set(0, rs.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
              vi.setMatrixAt(i, dummy.matrix); ai.setMatrixAt(i, dummy.matrix); ai.setColorAt(i, colTmp.set(awnPal[rs.shop.kind] || '#1e3a5f'));
              const sm = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: makeRealShopSignTex(rs.shop.name, rs.shop.kind), roughness: 0.42 }));
              sm.position.set(rs.x, rs.y + 0.2, rs.z); sm.rotation.y = rs.ang; groundFloorGroup.add(sm);
              if (rs.shop.kind === 'bar') {
                if (/naif/i.test(rs.shop.name) && Math.hypot(rs.x - pg.x, rs.z - pg.z) < 42) buildBarNaifPergola();
                else for (const off of [-0.95, 0.95]) {
                  const dx = rs.x + rs.nx * 1.45 - rs.nz * off, dz = rs.z + rs.nz * 1.45 + rs.nx * off;
                  tblSpots.push({ x: dx, y: terrain.getHeight(dx, dz) + 0.24, z: dz });
                }
              }
            });
            vi.instanceMatrix.needsUpdate = ai.instanceMatrix.needsUpdate = true; if (ai.instanceColor) ai.instanceColor.needsUpdate = true;
            groundFloorGroup.add(vi, ai);
            if (!isSwGl) {
              const sortedS = [...realShops].sort((a, b) => Math.hypot(a.x - pg.x, a.z - pg.z) - Math.hypot(b.x - pg.x, b.z - pg.z));
              for (let i = 0; i < Math.min(12, sortedS.length); i++) {
                const rs = sortedS[i], rl = new THREE.RectAreaLight('#ffba66', 0.35, 3.2, 2.1);
                rl.position.set(rs.x + rs.nx * 0.62, rs.y + 1.65, rs.z + rs.nz * 0.62);
                rl.lookAt(rs.x + rs.nx * 6, rs.y + 1.0, rs.z + rs.nz * 6);
                scene.add(rl); shopRectLights.push(rl);
              }
            }
            if (tblSpots.length) {
              const tTop = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 8); tTop.translate(0, 0.76, 0);
              const tLeg = new THREE.CylinderGeometry(0.05, 0.16, 0.76, 6); tLeg.translate(0, 0.38, 0);
              const ti = new THREE.InstancedMesh(safeMerge([tTop, tLeg]), new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.55 }), tblSpots.length);
              tblSpots.forEach((tp, i) => { dummy.position.set(tp.x, tp.y, tp.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); ti.setMatrixAt(i, dummy.matrix); });
              ti.instanceMatrix.needsUpdate = true; groundFloorGroup.add(ti);
            }
          }
        };
        rebuildGroundFloors();

        // Historic Churches (Chiesa Madre authentic ashlar monument, SS. Crocifisso, S. Giovanni Bosco)
        addChurchMonument(scene, terrain, osm.cmCenter, pg, 1.0, -1, false, true, cmPose);
        addChurchMonument(scene, terrain, osm.crocCenter, pg, 0.85, -1, true, false, null);
        addChurchMonument(scene, terrain, osm.sgbCenter, pg, 0.9, 1, false, false, null);

        // Palazzo di Città (Municipio) on Piazza Garibaldi with arches, honor balcony & 3 flags
        const mu = osm.munCenter, munG = new THREE.Group();
        munG.position.set(mu.x, terrain.getHeight(mu.x, mu.z), mu.z);
        munG.rotation.y = Math.atan2(pg.x - mu.x, pg.z - mu.z);
        const mWall = new THREE.MeshStandardMaterial({ color: '#efe2cb', roughness: 0.76 });
        const mTrim = new THREE.MeshStandardMaterial({ color: '#d5c4a8', roughness: 0.7 });
        const mDark = new THREE.MeshStandardMaterial({ color: '#2b2420', roughness: 0.8 });
        const mIron = new THREE.MeshStandardMaterial({ color: '#1f2124', roughness: 0.45, metalness: 0.78 });
        const mBody = new THREE.Mesh(new THREE.BoxGeometry(20, 13.5, 11), mWall); mBody.position.set(0, 6.75, 0); mBody.castShadow = true; munG.add(mBody);
        const mCorn = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.7, 11.6), mTrim); mCorn.position.set(0, 13.5, 0);
        const mCrest = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 0.9), mTrim); mCrest.position.set(0, 14.8, 5.2);
        const mClk = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.25, 16), new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.4 })); mClk.rotation.x = Math.PI / 2; mClk.position.set(0, 14.8, 5.65);
        munG.add(mCorn, mCrest, mClk);
        for (const ax of [-5.2, 0, 5.2]) {
          const fr = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.5), mTrim); fr.position.set(ax, 2.3, 5.55);
          const po = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.6, 0.6), mDark); po.position.set(ax, 1.9, 5.62);
          munG.add(fr, po);
        }
        const hSlab = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 1.45), mTrim); hSlab.position.set(0, 5.4, 6.15);
        const hRail = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.95, 0.12), mIron); hRail.position.set(0, 6.0, 6.8);
        munG.add(hSlab, hRail);
        const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 3.8, 6), poleMat = new THREE.MeshStandardMaterial({ color: '#d4d4d8', metalness: 0.8, roughness: 0.3 });
        const addFlag = (xp, bands) => {
          const pl = new THREE.Mesh(poleGeo, poleMat); pl.position.set(xp, 7.2, 6.55); pl.rotation.x = 0.28; munG.add(pl);
          const fc = document.createElement('canvas'); fc.width = 96; fc.height = 64; const fctx = fc.getContext('2d');
          if (bands.length === 3) bands.forEach((cl, idx) => { fctx.fillStyle = cl; fctx.fillRect(idx * 32, 0, 32, 64); });
          else if (bands.length === 2) {
            fctx.fillStyle = bands[0]; fctx.beginPath(); fctx.moveTo(0,0); fctx.lineTo(96,0); fctx.lineTo(0,64); fctx.closePath(); fctx.fill();
            fctx.fillStyle = bands[1]; fctx.beginPath(); fctx.moveTo(96,0); fctx.lineTo(96,64); fctx.lineTo(0,64); fctx.closePath(); fctx.fill();
          } else {
            fctx.fillStyle = bands[0]; fctx.fillRect(0, 0, 96, 64); fctx.fillStyle = '#facc15';
            for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; fctx.fillRect(48 + Math.cos(a) * 18 - 2, 32 + Math.sin(a) * 18 - 2, 4, 4); }
          }
          const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
          const fm = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.85), new THREE.MeshStandardMaterial({ map: ft, side: THREE.DoubleSide, roughness: 0.7 }));
          fm.position.set(xp + 0.62, 8.35, 7.05); munG.add(fm);
        };
        addFlag(-1.7, ['#16a34a', '#ffffff', '#dc2626']); addFlag(0, ['#1d4ed8']); addFlag(1.7, ['#dc2626', '#facc15']);
        scene.add(munG);

        // Villa Comunale (Giardini Pubblici)
        const vc = osm.villaCenter, vcG = new THREE.Group();
        vcG.position.set(vc.x, terrain.getHeight(vc.x, vc.z) + 0.26, vc.z);
        const vEdge = new THREE.Mesh(new THREE.BoxGeometry(52, 0.65, 42), new THREE.MeshStandardMaterial({ color: '#d5cbb8', roughness: 0.85 })); vEdge.position.y = -0.15;
        const vLawn = new THREE.Mesh(new THREE.BoxGeometry(49, 0.45, 39), new THREE.MeshStandardMaterial({ color: '#5b7a42', roughness: 0.9 })); vLawn.position.y = 0.02; vLawn.receiveShadow = true;
        const vpMat = new THREE.MeshStandardMaterial({ color: '#ded4c2', roughness: 0.8 });
        const vpx = new THREE.Mesh(new THREE.BoxGeometry(49, 0.08, 4.2), vpMat); vpx.position.y = 0.28;
        const vpz = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 39), vpMat); vpz.position.y = 0.28;
        const vfBase = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 0.65, 16), new THREE.MeshStandardMaterial({ color: '#e5ddd0', roughness: 0.72 })); vfBase.position.y = 0.52;
        const vfWat = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.68, 16), new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.15, metalness: 0.2 })); vfWat.position.y = 0.54;
        vcG.add(vEdge, vLawn, vpx, vpz, vfBase, vfWat);
        const vtTr = new THREE.MeshStandardMaterial({ color: '#584130', roughness: 0.92 }), vtLf = new THREE.MeshStandardMaterial({ color: '#35592d', roughness: 0.82 });
        [[-16,-12],[-8,-13],[-18,-5],[16,-12],[9,-13],[18,-5],[-16,12],[-9,13],[-18,5],[16,12],[8,13],[18,5]].forEach(([tx, tz], i) => {
          const sc = 0.88 + (i % 4) * 0.09;
          const tt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 4.6, 7), vtTr); tt.position.set(tx, 2.3 * sc, tz); tt.scale.setScalar(sc); tt.castShadow = !isSwGl;
          const tc = new THREE.Mesh(new THREE.DodecahedronGeometry(2.65, 1), vtLf); tc.position.set(tx, 5.7 * sc, tz); tc.scale.set(1.12 * sc, 0.88 * sc, 1.08 * sc); tc.castShadow = !isSwGl;
          const tc2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 1), vtLf); tc2.position.set(tx + (i % 2 === 0 ? 1.1 : -1.1), 6.2 * sc, tz + 0.6); tc2.scale.setScalar(sc); tc2.castShadow = !isSwGl;
          vcG.add(tt, tc, tc2);
        });
        scene.add(vcG);

        // Belvedere panoramic terrace + dry-stone walls (muretti a secco)
        const bv = osm.belvedereCenter, bvG = new THREE.Group();
        bvG.position.set(bv.x, terrain.getHeight(bv.x, bv.z) + 0.25, bv.z);
        const dryMat = new THREE.MeshStandardMaterial({ color: '#b8ac96', roughness: 0.94 });
        const bvDeck = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 24), new THREE.MeshStandardMaterial({ color: '#cfc4af', roughness: 0.88 })); bvDeck.position.y = -0.35; bvDeck.receiveShadow = true;
        const bvWall = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 24), dryMat); bvWall.position.set(7.7, 0.75, 0);
        const bvRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 24), mIron); bvRail.position.set(7.7, 1.55, 0);
        bvG.add(bvDeck, bvWall, bvRail);
        for (let z = -11; z <= 11; z += 2.2) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.08), mIron); post.position.set(7.7, 1.32, z); bvG.add(post); }
        scene.add(bvG);

        const wallInst = new THREE.InstancedMesh(new THREE.BoxGeometry(10, 0.95, 0.65), dryMat, 60);
        for (let i = 0; i < 60; i++) {
          const ang = (i / 60) * Math.PI * 2, rad = 540 + (i % 5) * 45, wx = Math.cos(ang) * rad, wz = Math.sin(ang) * rad;
          dummy.position.set(wx, terrain.getHeight(wx, wz) + 0.35, wz); dummy.rotation.set(0, ang + Math.PI / 2, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
          wallInst.setMatrixAt(i, dummy.matrix);
        }
        wallInst.instanceMatrix.needsUpdate = true; wallInst.computeBoundingSphere(); scene.add(wallInst);

        // Piazza Garibaldi Authentic Furniture: Travertine Benches, Citrus Planters, Limestone Totem, Bollards, Naif Pergola, 4-Lantern Lamps
        const tMatP = new THREE.MeshStandardMaterial({ color: '#dfd6c5', roughness: 0.7 });
        const bSlab = new THREE.BoxGeometry(2.15, 0.16, 0.62); bSlab.translate(0, 0.46, 0);
        const bFL = new THREE.BoxGeometry(0.28, 0.38, 0.56); bFL.translate(-0.72, 0.19, 0);
        const bFR = new THREE.BoxGeometry(0.28, 0.38, 0.56); bFR.translate(0.72, 0.19, 0);
        const benchG = safeMerge([bSlab, bFL, bFR]);
        const bLocal = [[-17,-7.8,1.57],[-11,-7.8,1.57],[-5,-7.8,1.57],[1,-7.8,1.57],[7,-7.8,1.57],[13,-7.8,1.57],[-17,7.6,-1.57],[-7,7.6,-1.57],[3,7.6,-1.57],[12,7.6,-1.57],[18,7.6,-1.57],[20,0,0]];
        const bInst = new THREE.InstancedMesh(benchG, tMatP, bLocal.length);
        bLocal.forEach(([al, ac, rot], i) => { const p = pLocal(al, ac); dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.36, p.z); dummy.rotation.set(0, piazzaAxisAngle + rot, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bInst.setMatrixAt(i, dummy.matrix); });
        bInst.instanceMatrix.needsUpdate = true; scene.add(bInst);

        const plCoords = [[-14,-8.2],[-2,-8.2],[10,-8.2],[18,-8.2],[-14,8],[ -1,8],[9,8],[17,8]];
        const plBox = new THREE.BoxGeometry(1.18, 0.85, 1.18); plBox.translate(0, 0.425, 0);
        const plTr = new THREE.CylinderGeometry(0.06, 0.08, 1.45, 6); plTr.translate(0, 1.45, 0);
        const plCr = new THREE.DodecahedronGeometry(0.88, 0); plCr.translate(0, 2.35, 0);
        const plBInst = new THREE.InstancedMesh(plBox, new THREE.MeshStandardMaterial({ color: '#9ca0a4', roughness: 0.82 }), plCoords.length);
        const plTInst = new THREE.InstancedMesh(plTr, new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.9 }), plCoords.length);
        const plCInst = new THREE.InstancedMesh(plCr, new THREE.MeshStandardMaterial({ color: '#5b8a36', roughness: 0.78 }), plCoords.length);
        plCoords.forEach(([al, ac], i) => { const p = pLocal(al, ac); dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.36, p.z); dummy.rotation.set(0, piazzaAxisAngle + i * 0.7, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); plBInst.setMatrixAt(i, dummy.matrix); plTInst.setMatrixAt(i, dummy.matrix); plCInst.setMatrixAt(i, dummy.matrix); });
        plBInst.instanceMatrix.needsUpdate = plTInst.instanceMatrix.needsUpdate = plCInst.instanceMatrix.needsUpdate = true;
        scene.add(plBInst, plTInst, plCInst);

        const totPos = pLocal(4, -7.2), totG = new THREE.Group();
        totG.position.set(totPos.x, terrain.getHeight(totPos.x, totPos.z) + 0.36, totPos.z); totG.rotation.y = piazzaAxisAngle + Math.PI * 0.5;
        const totB = new THREE.Mesh(new THREE.BoxGeometry(0.58, 2.25, 0.56), new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.74 })); totB.position.y = 1.125; totG.add(totB);
        for (const ny of [0.75, 1.32, 1.85]) { const ni = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.14), new THREE.MeshStandardMaterial({ color: '#443d35', roughness: 0.85 })); ni.position.set(0, ny, 0.24); totG.add(ni); }
        scene.add(totG);

        const bolCoords = []; for (let al = -22; al <= 22; al += 4.4) { bolCoords.push([al, -11.4], [al, 11.4]); }
        const bolG = new THREE.CylinderGeometry(0.14, 0.15, 0.82, 10); bolG.translate(0, 0.41, 0);
        const bolInst = new THREE.InstancedMesh(bolG, new THREE.MeshStandardMaterial({ color: '#26292d', roughness: 0.42, metalness: 0.75 }), bolCoords.length);
        bolCoords.forEach(([al, ac], i) => { const p = pLocal(al, ac); dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.36, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bolInst.setMatrixAt(i, dummy.matrix); });
        bolInst.instanceMatrix.needsUpdate = true; scene.add(bolInst);

        const vrSp = pLocal(25.5, -14.8), vrPl = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 0.08), new THREE.MeshStandardMaterial({ map: makePlaqueTex('VIA ROMA'), roughness: 0.5 }));
        vrPl.position.set(vrSp.x, terrain.getHeight(vrSp.x, vrSp.z) + 3.2, vrSp.z); vrPl.rotation.y = piazzaAxisAngle + Math.PI * 0.5; scene.add(vrPl);

        // 4-lantern Piazza Garibaldi lamps + Corso single lamps
        const lampMat = new THREE.MeshStandardMaterial({ color: '#fff4d4', emissive: '#ffaa38', emissiveIntensity: 0.15, roughness: 0.25 });
        const fourParts = [new THREE.CylinderGeometry(0.18, 0.28, 1.0, 8).translate(0, 0.5, 0), new THREE.CylinderGeometry(0.07, 0.12, 4.1, 8).translate(0, 3.05, 0), new THREE.ConeGeometry(0.12, 0.55, 6).translate(0, 5.4, 0)];
        const fourBulbsG = [];
        for (let a = 0; a < 4; a++) {
          const ang = (a / 4) * Math.PI * 2 + Math.PI * 0.25;
          fourParts.push(new THREE.BoxGeometry(0.75, 0.07, 0.07).translate(0.38, 0, 0).rotateY(ang).translate(0, 4.95, 0));
          fourBulbsG.push(new THREE.CylinderGeometry(0.18, 0.12, 0.38, 6).translate(Math.cos(ang) * 0.72, 5.18, -Math.sin(ang) * 0.72));
        }
        const fLamps = [[-19,-9.8],[-6,-9.8],[8,-9.8],[20,-9.8],[-19,9.6],[-5,9.6],[8,9.6],[20,9.6],[-23,0],[23,0]];
        const fPoles = new THREE.InstancedMesh(safeMerge(fourParts), mIron, fLamps.length), fBulbs = new THREE.InstancedMesh(safeMerge(fourBulbsG), lampMat, fLamps.length);
        fLamps.forEach(([al, ac], i) => { const p = pLocal(al, ac); dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.36, p.z); dummy.rotation.set(0, piazzaAxisAngle, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); fPoles.setMatrixAt(i, dummy.matrix); fBulbs.setMatrixAt(i, dummy.matrix); });
        fPoles.instanceMatrix.needsUpdate = fBulbs.instanceMatrix.needsUpdate = true; scene.add(fPoles, fBulbs);

        const lampSpots = [];
        for (const r of osm.roads) if (r.isMain || r.cls === 'pedestrian') for (let i = 0; i < r.pts.length; i += 2) if (lampSpots.length < 150) lampSpots.push([r.pts[i].x + r.width * 0.56, r.pts[i].z + 0.8]);
        if (lampSpots.length) {
          const lpPole = new THREE.CylinderGeometry(0.06, 0.14, 5.1, 6); lpPole.translate(0, 2.55, 0);
          const lpBulb = new THREE.CylinderGeometry(0.18, 0.12, 0.36, 6); lpBulb.translate(0, 5.2, 0);
          const lpPoles = new THREE.InstancedMesh(lpPole, mIron, lampSpots.length), lpBulbs = new THREE.InstancedMesh(lpBulb, lampMat, lampSpots.length);
          lampSpots.forEach(([lx, lz], i) => { dummy.position.set(lx, terrain.getHeight(lx, lz) + 0.32, lz); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); lpPoles.setMatrixAt(i, dummy.matrix); lpBulbs.setMatrixAt(i, dummy.matrix); });
          lpPoles.instanceMatrix.needsUpdate = lpBulbs.instanceMatrix.needsUpdate = true; scene.add(lpPoles, lpBulbs);
        }

        // Cestini gettacarte & Palme mediterranee
        const binSpots = [];
        for (const [al, ac] of [[-18,-9.2],[-3,-9.2],[11,-9.2],[21,-9.2],[-18,9],[2,9],[15,9]]) {
          const p = pLocal(al, ac); binSpots.push([p.x, terrain.getHeight(p.x, p.z) + 0.36, p.z]);
        }
        for (let i = 0; i < lampSpots.length && binSpots.length < 40; i += 6) {
          const [lx, lz] = lampSpots[i]; binSpots.push([lx + 0.65, terrain.getHeight(lx + 0.65, lz) + 0.32, lz]);
        }
        if (binSpots.length) {
          const bp = new THREE.CylinderGeometry(0.05, 0.05, 0.92, 6).translate(0, 0.46, 0);
          const bd = new THREE.CylinderGeometry(0.19, 0.16, 0.56, 10).translate(0, 0.58, 0);
          const bh = new THREE.ConeGeometry(0.22, 0.14, 10).translate(0, 0.96, 0);
          const binInst = new THREE.InstancedMesh(safeMerge([bp, bd, bh]), new THREE.MeshStandardMaterial({ color: '#1f4d36', roughness: 0.52, metalness: 0.35 }), binSpots.length);
          binSpots.forEach(([bx, by, bz], i) => { dummy.position.set(bx, by, bz); dummy.rotation.set(0, i * 0.7, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); binInst.setMatrixAt(i, dummy.matrix); });
          binInst.instanceMatrix.needsUpdate = true; binInst.computeBoundingSphere(); scene.add(binInst);
        }

        const palmSpots = [];
        for (const [ox, oz] of [[-23,-18],[23,-18],[-23,18],[23,18],[-24,0],[24,0]]) palmSpots.push({ x: vc.x + ox, z: vc.z + oz, sc: 0.95 + (Math.abs(ox + oz) % 3) * 0.12 });
        for (const bz of [-10, 10]) palmSpots.push({ x: bv.x - 6, z: bv.z + bz, sc: 1.05 });
        for (let i = 0; i < lampSpots.length && palmSpots.length < 30; i += 12) {
          const [lx, lz] = lampSpots[i];
          if (Math.hypot(lx - pg.x, lz - pg.z) > 68) palmSpots.push({ x: lx + 1.4, z: lz + 1.2, sc: 0.88 + (i % 4) * 0.08 });
        }
        if (palmSpots.length) {
          const ptParts = [], pfParts = [];
          for (let s = 0; s < 6; s++) ptParts.push(new THREE.CylinderGeometry(0.2 - s * 0.015, 0.23 - s * 0.015, 0.98, 7).translate(Math.sin(s * 0.18) * 0.24, 0.48 + s * 0.9, 0));
          for (let f = 0; f < 9; f++) {
            const a = (f / 9) * Math.PI * 2;
            const fr = new THREE.ConeGeometry(0.44, 2.55, 5); fr.scale(1, 1, 0.35); fr.rotateX(1.08); fr.rotateY(a);
            fr.translate(Math.sin(a) * 1.1, 5.75, Math.cos(a) * 1.1); pfParts.push(fr);
          }
          const pTr = new THREE.InstancedMesh(safeMerge(ptParts), new THREE.MeshStandardMaterial({ color: '#745b43', roughness: 0.94 }), palmSpots.length);
          const pCr = new THREE.InstancedMesh(safeMerge(pfParts), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }), palmSpots.length);
          pTr.castShadow = pCr.castShadow = !isSwGl;
          const pCols = ['#4b7a38', '#568542', '#3f6c2f'];
          palmSpots.forEach((ps, i) => {
            dummy.position.set(ps.x, terrain.getHeight(ps.x, ps.z) + 0.15, ps.z); dummy.rotation.set(0, i * 1.37, 0); dummy.scale.setScalar(ps.sc); dummy.updateMatrix();
            pTr.setMatrixAt(i, dummy.matrix); pCr.setMatrixAt(i, dummy.matrix); pCr.setColorAt(i, colTmp.set(pCols[i % pCols.length]));
          });
          pTr.instanceMatrix.needsUpdate = pCr.instanceMatrix.needsUpdate = true; if (pCr.instanceColor) pCr.instanceColor.needsUpdate = true;
          pTr.computeBoundingSphere(); pCr.computeBoundingSphere(); scene.add(pTr, pCr);
        }

        // Countryside: Filari di ulivi e mandorli, Vigneti, Fichi d'India & Lecci
        const orchardSpots = [];
        for (let row = 0; row < 28; row++) {
          const ang = row * 0.225, baseR = 660 + (row % 4) * 190;
          for (let col = 0; col < 10; col++) {
            const rad = baseR + col * 38;
            orchardSpots.push({ x: Math.cos(ang) * rad + col * 8, z: Math.sin(ang) * rad - col * 6, alm: row % 3 === 0, sc: 0.85 + ((row + col) % 4) * 0.08 });
          }
        }
        const oTrunk = new THREE.CylinderGeometry(0.16, 0.26, 2.0, 6); oTrunk.translate(0, 1, 0);
        const oCrown = new THREE.DodecahedronGeometry(1.5, 0); oCrown.translate(0, 2.85, 0);
        const oTr = new THREE.InstancedMesh(oTrunk, new THREE.MeshStandardMaterial({ color: '#5b4331', roughness: 0.92 }), orchardSpots.length);
        const oCr = new THREE.InstancedMesh(oCrown, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }), orchardSpots.length);
        orchardSpots.forEach((os, i) => {
          dummy.position.set(os.x, terrain.getHeight(os.x, os.z), os.z); dummy.rotation.set(0, i * 1.15, 0); dummy.scale.setScalar(os.sc); dummy.updateMatrix();
          oTr.setMatrixAt(i, dummy.matrix); oCr.setMatrixAt(i, dummy.matrix);
          oCr.setColorAt(i, colTmp.set(os.alm ? (i % 2 === 0 ? '#9ab079' : '#dfd1c0') : '#6e8554'));
        });
        oTr.instanceMatrix.needsUpdate = oCr.instanceMatrix.needsUpdate = true; if (oCr.instanceColor) oCr.instanceColor.needsUpdate = true;
        oTr.computeBoundingSphere(); oCr.computeBoundingSphere(); scene.add(oTr, oCr);

        const vineRows = [];
        for (let p = 0; p < 14; p++) {
          const ang = p * 0.45 + 0.25, dist = 760 + (p % 3) * 260, px = Math.cos(ang) * dist, pz = Math.sin(ang) * dist;
          for (let r = -3; r <= 3; r++) vineRows.push({ x: px + Math.cos(ang + Math.PI / 2) * r * 5.2, z: pz + Math.sin(ang + Math.PI / 2) * r * 5.2, rot: ang });
        }
        const vineG = new THREE.BoxGeometry(1.1, 1.35, 22); vineG.translate(0, 0.72, 0);
        const vInst = new THREE.InstancedMesh(vineG, new THREE.MeshStandardMaterial({ color: '#4d6f32', roughness: 0.88 }), vineRows.length);
        vineRows.forEach((vr, i) => { dummy.position.set(vr.x, terrain.getHeight(vr.x, vr.z), vr.z); dummy.rotation.set(0, vr.rot, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); vInst.setMatrixAt(i, dummy.matrix); });
        vInst.instanceMatrix.needsUpdate = true; vInst.computeBoundingSphere(); scene.add(vInst);

        const padA = new THREE.BoxGeometry(0.55, 0.75, 0.16); padA.translate(0, 0.45, 0);
        const padB = new THREE.BoxGeometry(0.45, 0.65, 0.15); padB.rotateZ(0.42); padB.translate(0.32, 0.95, 0.05);
        const cGeo = safeMerge([padA, padB]), cInst = new THREE.InstancedMesh(cGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }), 180);
        const cCols = ['#4f7a3e', '#598744', '#436c34'];
        for (let i = 0; i < 180; i++) {
          const ang = i * 1.61803, rad = 550 + (i % 24) * 48, cx = Math.cos(ang) * rad, cz = Math.sin(ang) * rad;
          dummy.position.set(cx, terrain.getHeight(cx, cz), cz); dummy.rotation.set(0, i * 0.8, 0); dummy.scale.setScalar(0.85 + (i % 5) * 0.14); dummy.updateMatrix();
          cInst.setMatrixAt(i, dummy.matrix); cInst.setColorAt(i, colTmp.set(cCols[i % cCols.length]));
        }
        cInst.instanceMatrix.needsUpdate = true; if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true; cInst.computeBoundingSphere(); scene.add(cInst);

        const lecTr = new THREE.CylinderGeometry(0.22, 0.34, 3.6, 7).translate(0, 1.8, 0);
        const lecCr = safeMerge([new THREE.DodecahedronGeometry(2.3, 1).scale(1.12, 0.86, 1.05).translate(0, 4.4, 0), new THREE.DodecahedronGeometry(1.5, 1).translate(0.9, 4.9, -0.5)]);
        const lTrInst = new THREE.InstancedMesh(lecTr, new THREE.MeshStandardMaterial({ color: '#584130', roughness: 0.92 }), 96);
        const lCrInst = new THREE.InstancedMesh(lecCr, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }), 96);
        lTrInst.castShadow = lCrInst.castShadow = !isSwGl;
        const lPal = ['#35592d', '#3e6635', '#2d4e27'];
        for (let i = 0; i < 96; i++) {
          const ang = i * 2.39996, rad = 520 + (i % 16) * 42, lx = Math.cos(ang) * rad, lz = Math.sin(ang) * rad;
          dummy.position.set(lx, terrain.getHeight(lx, lz), lz); dummy.rotation.set(0, i * 1.1, 0); dummy.scale.setScalar(0.84 + (i % 5) * 0.1); dummy.updateMatrix();
          lTrInst.setMatrixAt(i, dummy.matrix); lCrInst.setMatrixAt(i, dummy.matrix); lCrInst.setColorAt(i, colTmp.set(lPal[i % lPal.length]));
        }
        lTrInst.instanceMatrix.needsUpdate = lCrInst.instanceMatrix.needsUpdate = true; if (lCrInst.instanceColor) lCrInst.instanceColor.needsUpdate = true;
        lTrInst.computeBoundingSphere(); lCrInst.computeBoundingSphere(); scene.add(lTrInst, lCrInst);

        // Parked compact hatchback cars & Italian street signs
        const carSpots = [], signSpots = [], carCols = ['#e5e7eb','#9ca3af','#60a5fa','#1e3a5f','#7f1d1d','#374151'];
        for (const al of [-18, -12, -6, 16]) {
          const p = pLocal(al, -13.6);
          if (Math.hypot(p.x - osm.cmCenter.x, p.z - osm.cmCenter.z) > 8.5 && Math.hypot(p.x - cmPose.frontMid.x, p.z - cmPose.frontMid.z) > 9.5) carSpots.push({ x: p.x, z: p.z, ang: piazzaAxisAngle + Math.PI, col: carCols[Math.abs(al) % carCols.length] });
        }
        for (let rI = 0; rI < osm.roads.length; rI++) {
          const r = osm.roads[rI]; if (r.cls === 'service' || r.cls === 'pedestrian' || r.cls === 'steps') continue;
          for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i], b = r.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
            if (len < 16) continue;
            const ang = Math.atan2(dx, dz), nx = -dz / len, nz = dx / len;
            if (carSpots.length < 130 && (rI + i) % 2 === 0 && r.width >= 5.2) {
              const side = (rI + i) % 4 === 0 ? -1 : 1, cx = a.x + dx * 0.45 + nx * side * (r.width * 0.33), cz = a.z + dz * 0.45 + nz * side * (r.width * 0.33);
              if (Math.hypot(cx - osm.cmCenter.x, cz - osm.cmCenter.z) > 9.5) carSpots.push({ x: cx, z: cz, ang, col: carCols[(rI + i) % carCols.length] });
            }
            if (signSpots.length < 90 && (r.isMain || r.cls === 'secondary') && i % 2 === 0) {
              signSpots.push({ x: a.x + nx * (r.width * 0.56), z: a.z + nz * (r.width * 0.56), ang, kind: r.oneway ? 'oneway' : 'stop' });
            }
          }
        }
        const naifSignP = pLocal(-19, 13.4); signSpots.push({ x: naifSignP.x, z: naifSignP.z, ang: piazzaAxisAngle + Math.PI, kind: 'pedestrian' });
        if (carSpots.length) {
          const lc = new THREE.BoxGeometry(1.68, 0.56, 3.72); lc.translate(0, 0.48, 0);
          const hd = new THREE.BoxGeometry(1.56, 0.22, 1.15); hd.rotateX(0.14); hd.translate(0, 0.72, 1.12);
          const cg = new THREE.BoxGeometry(1.42, 0.52, 1.98); cg.translate(0, 1.02, -0.32);
          const cb = new THREE.InstancedMesh(safeMerge([lc, hd]), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.48 }), carSpots.length);
          const cc = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.15 }), carSpots.length);
          carSpots.forEach((cs, i) => {
            const sl = terrain.getSlope(cs.x, cs.z);
            dummy.position.set(cs.x, terrain.getHeight(cs.x, cs.z) + 0.3, cs.z); dummy.rotation.set(-sl.dz * 0.5, cs.ang, sl.dx * 0.5); dummy.scale.setScalar(1); dummy.updateMatrix();
            cb.setMatrixAt(i, dummy.matrix); cc.setMatrixAt(i, dummy.matrix); cb.setColorAt(i, colTmp.set(cs.col));
          });
          cb.instanceMatrix.needsUpdate = cc.instanceMatrix.needsUpdate = true; if (cb.instanceColor) cb.instanceColor.needsUpdate = true; cb.computeBoundingSphere(); cc.computeBoundingSphere(); scene.add(cb, cc);
        }
        if (signSpots.length) {
          const spG = new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6); spG.translate(0, 1.18, 0);
          const plG = new THREE.BoxGeometry(0.56, 0.56, 0.04); plG.translate(0, 2.32, 0);
          const sPoles = new THREE.InstancedMesh(spG, new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.7 }), signSpots.length);
          signSpots.forEach((ss, i) => { dummy.position.set(ss.x, terrain.getHeight(ss.x, ss.z) + 0.35, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); sPoles.setMatrixAt(i, dummy.matrix); });
          sPoles.instanceMatrix.needsUpdate = true; scene.add(sPoles);
          for (const k of ['oneway', 'stop', 'pedestrian']) {
            const list = signSpots.filter(s => s.kind === k); if (!list.length) continue;
            const pm = new THREE.InstancedMesh(plG, new THREE.MeshStandardMaterial({ map: makeStreetSignTex(k), roughness: 0.4 }), list.length);
            list.forEach((ss, i) => { dummy.position.set(ss.x, terrain.getHeight(ss.x, ss.z) + 0.35, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix); });
            pm.instanceMatrix.needsUpdate = true; scene.add(pm);
          }
        }

        // State, Atmosphere & Controls
        let mode = 'aerial', flyActive = false, sunHour = 10.5, fogFactor = 0.24, yaw = 0, pitch = -0.04;
        const flyCam = new THREE.Vector3(), flyTarget = new THREE.Vector3(), keys = {};

        function updateAtmo() {
          const p = THREE.MathUtils.clamp((sunHour - 6) / 14.2, -0.08, 1.08);
          const el = Math.sin(THREE.MathUtils.clamp(p, 0, 1) * Math.PI) * Math.PI * 0.43;
          const az = (p - 0.5) * Math.PI * 1.15;
          const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.max(-0.08, Math.sin(el)), Math.cos(az) * Math.cos(el) * 0.55).normalize();
          sun.position.copy(controls.target).addScaledVector(dir, 720); sun.target.position.copy(controls.target);
          const day = THREE.MathUtils.smoothstep(Math.sin(el), -0.05, 0.35), golden = THREE.MathUtils.clamp(1 - Math.abs(day - 0.38) * 2.2, 0, 1);
          const skyTop = new THREE.Color('#0e172a').lerp(new THREE.Color('#2767b0'), day);
          const hor = new THREE.Color('#1a2234').lerp(new THREE.Color('#f0a268'), golden * 0.85).lerp(new THREE.Color('#d7d3c5'), Math.max(0, day - golden * 0.4));
          const haze = new THREE.Color('#1a2234').lerp(new THREE.Color('#eab07a'), golden * 0.72).lerp(new THREE.Color('#e3d7be'), Math.max(0, day - golden * 0.25));
          skyMat.uniforms.topColor.value.copy(skyTop); skyMat.uniforms.horizonColor.value.copy(hor);
          fog.color.copy(haze); fog.density = 0.0001 + fogFactor * 0.00135;
          sun.intensity = 0.16 + day * 2.4; hemi.intensity = 0.38 + day * 0.68;
          hemi.color.copy(skyTop).lerp(new THREE.Color('#d6e7f7'), day);
          hemi.groundColor.set('#2c2824').lerp(new THREE.Color('#8a7861'), day);
          const night = 1 - THREE.MathUtils.smoothstep(day, 0.12, 0.48);
          bMats.forEach(m => m.emissiveIntensity = night * 0.85);
          lampMat.emissiveIntensity = 0.15 + night * 2.2;
          shopRectLights.forEach(rl => { rl.intensity = 0.25 + night * 5.2; });
        }
        updateAtmo();

        const findPoi = re => osm.pois.find(p => re.test(p.name));
        const corsoPoi = findPoi(/corso\\s+vittorio\\s+emanuele/i);
        const romaPoi = findPoi(/^via\\s+roma$/i) || findPoi(/via\\s+roma/i);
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
          flyActive = true; const gy = terrain.getHeight(pt.x, pt.z);
          if (pt.panorama) { setMode('aerial'); flyTarget.set(0, gy + 12, 0); flyCam.set(-340, gy + 250, 420); }
          else if (mode === 'street') { flyCam.set(pt.x, gy + 1.9, pt.z); flyTarget.set(pt.x + 12, gy + 4, pt.z - 22); }
          else { flyTarget.set(pt.x, gy + 6, pt.z); flyCam.set(pt.x - 42, gy + 38, pt.z + 55); }
        }

        function setMode(m) {
          if (mode === m) return; mode = m; flyActive = false;
          document.getElementById('mode-aerial').classList.toggle('active', m === 'aerial');
          document.getElementById('mode-street').classList.toggle('active', m === 'street');
          if (m === 'street') {
            controls.enabled = false;
            const tx = controls.target.x, tz = controls.target.z, gy = terrain.getHeight(tx, tz);
            camera.position.set(tx, gy + 1.9, tz);
            const eu = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'); yaw = eu.y; pitch = -0.04;
          } else {
            controls.enabled = true;
            const gy = terrain.getHeight(camera.position.x, camera.position.z);
            controls.target.set(camera.position.x, gy + 4, camera.position.z - 35);
            camera.position.y = Math.max(camera.position.y, gy + 26); controls.update();
          }
        }

        const tpWrap = document.getElementById('teleport-btns');
        teleports.forEach(tp => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = tp.name; b.onclick = () => flyTo(tp); tpWrap.appendChild(b); });
        document.getElementById('mode-aerial').onclick = () => setMode('aerial');
        document.getElementById('mode-street').onclick = () => setMode('street');
        document.getElementById('sun-slider').oninput = e => {
          sunHour = parseFloat(e.target.value);
          const hh = Math.floor(sunHour), mm = Math.round((sunHour - hh) * 60);
          document.getElementById('sun-val').textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
          updateAtmo();
        };
        document.getElementById('fog-slider').oninput = e => { fogFactor = parseFloat(e.target.value); updateAtmo(); };

        const dockWrap = document.getElementById('dock-wrap'), toggleDock = document.getElementById('toggle-dock');
        toggleDock.onclick = () => { const col = dockWrap.classList.toggle('collapsed'); toggleDock.textContent = col ? '▴ Mostra Controlli' : '▾ Nascondi Controlli'; };

        const searchIn = document.getElementById('search-input'), searchRes = document.getElementById('search-results');
        searchIn.oninput = () => {
          const q = searchIn.value.trim().toLowerCase(); searchRes.innerHTML = '';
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

        // Real Photos State, 3D Photo Beacons & 30m Facade Color Sampling
        let realPhotos = [], photoBeacons = [], photoMarkersVisible = true;
        const dismissedPhotoIds = new Set();
        const photoCardEl = document.getElementById('photo-card'), photoImgEl = document.getElementById('photo-img'), photoBadgeEl = document.getElementById('photo-badge');
        const photoTitleEl = document.getElementById('photo-title'), photoDescEl = document.getElementById('photo-desc'), photoCoordsEl = document.getElementById('photo-coords');
        const photoSwatchWrap = document.getElementById('photo-swatch-wrap'), photoSwatchEl = document.getElementById('photo-swatch'), photoHexEl = document.getElementById('photo-hex');
        const photoLinkEl = document.getElementById('photo-link'), togglePhotosBtn = document.getElementById('toggle-photos-btn');
        let activePhoto = null;

        const isSafeHttpsUrl = u => { try { return typeof u === 'string' && new URL(u.trim()).protocol === 'https:'; } catch { return false; } };
        const stripHtml = s => {
          if (typeof s !== 'string' || !s.trim()) return '';
          try { return (new DOMParser().parseFromString(s, 'text/html').body.textContent || '').replace(/\\s+/g, ' ').trim(); }
          catch { return s.replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim(); }
        };
        const getSampledTint = b => {
          let bestD = 30.0, bestHex = null;
          for (const p of realPhotos) {
            if (!p.sampledColor) continue;
            let d = Math.hypot(b.center.x - p.x, b.center.z - p.z);
            if (d > bestD) for (const pt of b.pts) { const pd = Math.hypot(pt.x - p.x, pt.z - p.z); if (pd < d) d = pd; }
            if (d <= bestD) { bestD = d; bestHex = p.sampledColor; }
          }
          if (!bestHex) return null;
          return new THREE.Color('#ffffff').lerp(new THREE.Color(bestHex), 0.78);
        };
        const applyPhotoColorsToBuildings = () => {
          const touched = new Set(); let cnt = 0;
          for (const b of osm.buildings) {
            if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
            const tint = getSampledTint(b); if (!tint) continue;
            cnt++;
            const pm = editedPickMeshes.get(b.id);
            if (pm && pm.material) { pm.material.color.copy(tint); continue; }
            const sl = buildingSlices.get(b.id);
            if (!sl || !sl.mesh || hiddenMerged.has(b.id)) continue;
            const ca = sl.mesh.geometry.attributes.color;
            if (!ca) continue;
            for (let i = sl.start; i < sl.start + sl.count; i++) ca.setXYZ(i, tint.r, tint.g, tint.b);
            touched.add(ca);
          }
          touched.forEach(a => { a.needsUpdate = true; });
          return cnt;
        };
        const rebuildEditedBuilding = b => {
          const old = editedBuildingGroups.get(b.id);
          if (old) {
            editedBuildingsGroup.remove(old);
            old.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (Array.isArray(o.material)) o.material.forEach(m => m.dispose()); else o.material.dispose(); } });
            editedBuildingGroups.delete(b.id); editedPickMeshes.delete(b.id);
          }
          const sl = buildingSlices.get(b.id);
          if (sl && sl.mesh && !hiddenMerged.has(b.id)) {
            const pos = sl.mesh.geometry.attributes.position;
            for (let i = sl.start; i < sl.start + sl.count; i++) pos.setXYZ(i, 0, -900, 0);
            pos.needsUpdate = true;
            hiddenMerged.add(b.id);
          }
          const sp = [];
          for (const p of b.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.25) sp.push(new THREE.Vector2(p.x, -p.z));
          if (sp.length < 3) return;
          let minY = Infinity, maxY = -Infinity;
          for (const p of b.pts) { const h = terrain.getHeight(p.x, p.z); if (h < minY) minY = h; if (h > maxY) maxY = h; }
          const eff = getEffectiveParams(b), baseY = minY - 3.2, topY = maxY + eff.h, shape = new THREE.Shape(sp);
          const wg = new THREE.ExtrudeGeometry(shape, { depth: Math.max(2.6, topY - baseY), bevelEnabled: false, curveSegments: 1 });
          wg.rotateX(-Math.PI / 2); wg.translate(0, baseY, 0);
          const rg = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: true, bevelThickness: 1.15, bevelSize: -0.65, bevelSegments: 2, curveSegments: 1 });
          rg.rotateX(-Math.PI / 2); rg.translate(0, topY + 0.04, 0);
          const tex = styleTexMap[eff.style] || texCream, tint = getSampledTint(b);
          const wMat = new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.92, 0.92), roughnessMap: tex.roughnessMap, emissiveMap: tex.em, emissive: '#ffbe66', emissiveIntensity: 0, color: tint || '#ffffff', roughness: 1.0, metalness: 0.04 });
          const wMesh = new THREE.Mesh(wg, wMat), rMesh = new THREE.Mesh(rg, roofMatStandalone);
          wMesh.castShadow = wMesh.receiveShadow = rMesh.castShadow = rMesh.receiveShadow = !isSwGl;
          const grp = new THREE.Group(); grp.add(wMesh, rMesh);
          editedBuildingsGroup.add(grp); editedBuildingGroups.set(b.id, grp); editedPickMeshes.set(b.id, wMesh);
        };
        osm.buildings.forEach(b => {
          const ed = buildingEdits.get(b.id);
          if (ed && (typeof ed.height === 'number' || ed.style)) rebuildEditedBuilding(b);
        });

        const showPhotoCard = p => {
          activePhoto = p;
          if (!p) { photoCardEl.style.display = 'none'; return; }
          photoImgEl.src = p.thumbUrl; photoImgEl.alt = p.title;
          photoBadgeEl.textContent = (p.source === 'wikipedia-it' ? 'Wikipedia Italia' : 'Wikimedia Commons') + (p.gpsExact ? ' · GPS Reale' : ' · Landmark Riesi');
          photoTitleEl.textContent = p.title;
          photoDescEl.textContent = p.description;
          photoCoordsEl.textContent = p.lat.toFixed(5) + '° N, ' + p.lon.toFixed(5) + '° E';
          if (p.sampledColor) {
            photoSwatchWrap.style.display = 'inline-flex';
            photoSwatchEl.style.backgroundColor = p.sampledColor;
            photoHexEl.textContent = 'Tinta 30m: ' + p.sampledColor;
          } else { photoSwatchWrap.style.display = 'none'; }
          photoLinkEl.href = p.pageUrl;
          photoCardEl.style.display = 'flex';
        };
        document.getElementById('close-photo-btn').onclick = () => { if (activePhoto) dismissedPhotoIds.add(activePhoto.id); showPhotoCard(null); };
        document.getElementById('fly-photo-btn').onclick = () => { if (activePhoto) flyTo(activePhoto); };
        togglePhotosBtn.onclick = () => {
          photoMarkersVisible = !photoMarkersVisible;
          photoMarkersGroup.visible = photoMarkersVisible;
          togglePhotosBtn.classList.toggle('active', photoMarkersVisible);
          if (!photoMarkersVisible && activePhoto) { dismissedPhotoIds.add(activePhoto.id); showPhotoCard(null); }
        };

        const rebuildPhotoBeacons = () => {
          clearGroup(photoMarkersGroup); photoBeacons = []; photoMarkersGroup.visible = photoMarkersVisible;
          if (!realPhotos.length) return;
          const bGeo = new THREE.OctahedronGeometry(0.95, 0), rGeo = new THREE.RingGeometry(1.15, 1.48, 24).rotateX(-Math.PI / 2), sGeo = new THREE.CylinderGeometry(0.06, 0.08, 3.3, 6);
          realPhotos.forEach(p => {
            const gy = terrain.getHeight(p.x, p.z);
            const beacon = new THREE.Mesh(bGeo, new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#f59e0b', emissiveIntensity: 0.95, roughness: 0.25, metalness: 0.35 }));
            beacon.position.set(p.x, gy + 4.1, p.z); beacon.userData.photo = p; beacon.userData.baseY = gy + 4.1;
            const ring = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ color: '#fbbf24', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
            ring.position.set(p.x, gy + 0.35, p.z);
            const stem = new THREE.Mesh(sGeo, new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#b45309', emissiveIntensity: 0.3, roughness: 0.5 }));
            stem.position.set(p.x, gy + 2.0, p.z);
            photoMarkersGroup.add(beacon, ring, stem); photoBeacons.push(beacon);
          });
        };

        const samplePhotoColor = url => new Promise(resolve => {
          if (!isSafeHttpsUrl(url)) return resolve(null);
          const img = new Image(); img.crossOrigin = 'anonymous';
          const tm = setTimeout(() => resolve(null), 7000);
          img.onload = () => {
            clearTimeout(tm);
            try {
              const sz = 64, c = document.createElement('canvas'); c.width = sz; c.height = sz;
              const ctx = c.getContext('2d', { willReadFrequently: true }); if (!ctx) return resolve(null);
              ctx.drawImage(img, 0, 0, sz, sz);
              const d = ctx.getImageData(0, 0, sz, sz).data;
              let sR = 0, sG = 0, sB = 0, tW = 0;
              for (let y = 0; y < sz; y++) {
                const yW = y < sz * 0.25 ? 0.55 : 1.15;
                for (let x = 0; x < sz; x++) {
                  const idx = (y * sz + x) * 4, r = d[idx], g = d[idx + 1], b = d[idx + 2], a = d[idx + 3];
                  if (a < 200) continue;
                  const lum = 0.299 * r + 0.587 * g + 0.114 * b, maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
                  if (lum < 42 || (r > 234 && g > 234 && b > 234)) continue;
                  if ((b > r + 14 && b > g + 4) || (b > 150 && b >= r && b >= g && maxC - minC > 12)) continue;
                  if (g > r + 18 && g > b + 15) continue;
                  const w = yW * (r >= g && g >= b - 10 ? 1.45 : 1.0);
                  sR += r * w; sG += g * w; sB += b * w; tW += w;
                }
              }
              if (tW < 20) return resolve(null);
              let aR = sR / tW, aG = sG / tW, aB = sB / tW, aLum = 0.299 * aR + 0.587 * aG + 0.114 * aB;
              const tLum = Math.max(175, Math.min(228, aLum * 1.15)), boost = aLum > 1 ? tLum / aLum : 1;
              aR = Math.max(115, Math.min(248, Math.round(aR * boost)));
              aG = Math.max(105, Math.min(244, Math.round(aG * boost)));
              aB = Math.max(92, Math.min(238, Math.round(aB * boost)));
              resolve('#' + aR.toString(16).padStart(2, '0') + aG.toString(16).padStart(2, '0') + aB.toString(16).padStart(2, '0'));
            } catch { resolve(null); }
          };
          img.onerror = () => { clearTimeout(tm); resolve(null); };
          img.src = url;
        });

        async function loadRealPhotosAndTint() {
          const collected = new Map(); let fbIdx = 0;
          const matchLandmark = t => {
            const l = t.toLowerCase();
            if (/catena|chiesa madre|matrice/i.test(l)) return { ...osm.cmCenter, lat: 37.284364, lon: 14.082392 };
            if (/piazza garibaldi/i.test(l)) return { ...pg, lat: 37.2844, lon: 14.0828 };
            if (/municipio|comune/i.test(l)) return { ...osm.munCenter, lat: 37.2844, lon: 14.0825 };
            if (/don bosco/i.test(l)) return { ...osm.sgbCenter, lat: 37.281, lon: 14.0815 };
            if (/crocifisso/i.test(l)) return { ...osm.crocCenter, lat: 37.2839, lon: 14.0846 };
            if (/san giuseppe/i.test(l)) return { ...latLonToLocal(37.283694, 14.086369), lat: 37.283694, lon: 14.086369 };
            if (/monte degli ulivi/i.test(l)) return { ...latLonToLocal(37.275308, 14.088003), lat: 37.275308, lon: 14.088003 };
            if (/trabia|tallarita|miniera/i.test(l)) return { ...latLonToLocal(37.2945, 14.054), lat: 37.2945, lon: 14.054 };
            const ang = (fbIdx++ * 2.39996) % (Math.PI * 2), rad = 26 + (fbIdx % 5) * 18;
            return { x: pg.x + Math.cos(ang) * rad, z: pg.z + Math.sin(ang) * rad, lat: 37.2844, lon: 14.0828 };
          };
          const regPage = (page, src, ov) => {
            const rt = page.title || '';
            if (!/\\.(jpe?g|png|webp)$/i.test(rt) || /^File:(ISS\\d+|KAAG)/i.test(rt)) return;
            const info = page.imageinfo?.[0], tu = isSafeHttpsUrl(info?.thumburl) ? info.thumburl : isSafeHttpsUrl(info?.url) ? info.url : null;
            if (!tu) return;
            const ct = rt.replace(/^File:/i, '').replace(/\\.(jpe?g|png|webp)$/i, '').replace(/_/g, ' ').trim();
            const dk = ct.toLowerCase().replace(/[^a-z0-9]+/g, '');
            if (collected.has(dk)) return;
            const meta = info?.extmetadata;
            let lat = page.coordinates?.[0]?.lat ?? ov?.lat ?? parseFloat(meta?.GPSLatitude?.value);
            let lon = page.coordinates?.[0]?.lon ?? ov?.lon ?? parseFloat(meta?.GPSLongitude?.value);
            let gpsExact = Number.isFinite(lat) && Number.isFinite(lon), x, z;
            if (gpsExact) { const lp = latLonToLocal(lat, lon); x = lp.x; z = lp.z; }
            else { const m = matchLandmark(ct); x = m.x; z = m.z; lat = m.lat; lon = m.lon; gpsExact = false; }
            const desc = stripHtml(meta?.ImageDescription?.value || meta?.ObjectName?.value || '').slice(0, 260) || ('Fotografia reale di ' + ct + ' (Wikimedia Commons)');
            const pu = isSafeHttpsUrl(info?.descriptionurl) ? info.descriptionurl : ('https://commons.wikimedia.org/wiki/' + encodeURIComponent(rt.replace(/ /g, '_')));
            collected.set(dk, { id: 'cw-' + (page.pageid || dk), title: ct, description: desc, lat, lon, x, z, thumbUrl: tu, pageUrl: pu, source: src, gpsExact });
          };
          const geoUrls = [
            'https://commons.wikimedia.org/w/api.php?action=query&list=geosearch&gscoord=37.2814|14.0825&gsradius=2000&gslimit=50&format=json&origin=*',
            'https://commons.wikimedia.org/w/api.php?action=query&list=geosearch&gscoord=37.2814|14.0825&gsradius=6000&gslimit=50&gsnamespace=6&format=json&origin=*'
          ];
          await Promise.allSettled(geoUrls.map(async u => {
            const r = await fetch(u); if (!r.ok) return; const d = await r.json();
            const items = d?.query?.geosearch || [], ids = items.filter(it => it.ns === 6).map(it => it.pageid);
            if (!ids.length) return;
            const ir = await fetch('https://commons.wikimedia.org/w/api.php?action=query&pageids=' + ids.slice(0, 40).join('|') + '&prop=coordinates|imageinfo&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*');
            if (!ir.ok) return; const idata = await ir.json(), geoM = new Map(items.map(it => [it.pageid, { lat: it.lat, lon: it.lon }]));
            for (const p of Object.values(idata?.query?.pages || {})) regPage(p, 'wikimedia-geosearch', geoM.get(p.pageid));
          }));
          const cats = [
            { t: 'Category:Santa_Maria_della_Catena_(Riesi)', c: { lat: 37.284364, lon: 14.082392 } },
            { t: 'Category:Churches_in_Riesi' },
            { t: 'Category:San_Giuseppe_(Riesi)', c: { lat: 37.283694, lon: 14.086369 } },
            { t: 'Category:Riesi' },
            { t: 'Category:Monte_degli_Ulivi_(Riesi)', c: { lat: 37.275308, lon: 14.088003 } },
            { t: 'Category:Miniera_Trabia_Tallarita', c: { lat: 37.299334, lon: 14.03559 } }
          ];
          await Promise.allSettled(cats.map(async cat => {
            const r = await fetch('https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=' + encodeURIComponent(cat.t) + '&gcmtype=file&gcmlimit=25&prop=coordinates|imageinfo&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*');
            if (!r.ok) return; const d = await r.json();
            for (const p of Object.values(d?.query?.pages || {})) regPage(p, 'wikimedia-category', cat.c);
          }));
          try {
            const wr = await fetch('https://it.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=37.2814|14.0825&gsradius=2500&gslimit=25&format=json&origin=*');
            if (wr.ok) {
              const wd = await wr.json(), gl = wd?.query?.geosearch || [];
              if (gl.length) {
                const dr = await fetch('https://it.wikipedia.org/w/api.php?action=query&pageids=' + gl.slice(0, 20).map(g => g.pageid).join('|') + '&prop=coordinates|pageimages|extracts|info&piprop=thumbnail&pithumbsize=640&exintro=1&explaintext=1&exsentences=3&inprop=url&format=json&origin=*');
                if (dr.ok) {
                  const dd = await dr.json();
                  for (const p of Object.values(dd?.query?.pages || {})) {
                    const co = p.coordinates?.[0];
                    if (p.title && isSafeHttpsUrl(p.thumbnail?.source) && co) {
                      const lp = latLonToLocal(co.lat, co.lon), key = 'wp-' + p.pageid;
                      if (!collected.has(key)) collected.set(key, { id: key, title: p.title, description: (p.extract || '').slice(0, 260) || (p.title + ' (Wikipedia Italia)'), lat: co.lat, lon: co.lon, x: lp.x, z: lp.z, thumbUrl: p.thumbnail.source, pageUrl: isSafeHttpsUrl(p.fullurl) ? p.fullurl : ('https://it.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_'))), source: 'wikipedia-it', gpsExact: true });
                    }
                  }
                }
              }
            }
          } catch {}
          try {
            const wi = await fetch('https://it.wikipedia.org/w/api.php?action=query&titles=Riesi&generator=images&gimlimit=30&prop=imageinfo|coordinates&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*');
            if (wi.ok) { const wd = await wi.json(); for (const p of Object.values(wd?.query?.pages || {})) regPage(p, 'wikipedia-it'); }
          } catch {}
          realPhotos = Array.from(collected.values()).filter(p => Math.hypot(p.x, p.z) < 5200).slice(0, 42);
          if (realPhotos.length) togglePhotosBtn.textContent = 'Mostra Foto Reali di Riesi (' + realPhotos.length + ')';
          rebuildPhotoBeacons();
          for (let i = 0; i < realPhotos.length; i += 4) {
            const batch = realPhotos.slice(i, i + 4);
            const res = await Promise.all(batch.map(async p => ({ p, hex: await samplePhotoColor(p.thumbUrl) })));
            let chg = false;
            for (const r of res) if (r.hex) { r.p.sampledColor = r.hex; chg = true; }
            if (chg) {
              applyPhotoColorsToBuildings();
              if (activePhoto) { const m = realPhotos.find(x => x.id === activePhoto.id); if (m) showPhotoCard(m); }
            }
          }
        }
        loadRealPhotosAndTint();

        const editBtn = document.getElementById('mode-edit'), editBanner = document.getElementById('edit-banner'), editModal = document.getElementById('edit-modal');
        const editStatusEl = document.getElementById('edit-status'), editNameIn = document.getElementById('edit-shop-name');
        const editHeightSlider = document.getElementById('edit-height-slider'), editHeightVal = document.getElementById('edit-height-val');
        const editTypeBtns = Array.from(document.querySelectorAll('#edit-type-btns .type-btn'));
        const editStyleBtns = Array.from(document.querySelectorAll('#edit-style-btns .style-btn'));
        let editMode = false, selectedEdit = null, selectedKind = 'bar', selectedStyle = 'cream';
        const setSelectedKind = k => { selectedKind = k; editTypeBtns.forEach(b => b.classList.toggle('active', b.dataset.kind === k)); };
        const setSelectedStyle = s => { selectedStyle = s; editStyleBtns.forEach(b => b.classList.toggle('active', b.dataset.style === s)); };
        editTypeBtns.forEach(b => { b.onclick = () => setSelectedKind(b.dataset.kind || 'bar'); });
        editStyleBtns.forEach(b => {
          b.onclick = () => {
            const st = b.dataset.style || 'cream'; setSelectedStyle(st);
            if (!selectedEdit) return;
            const prev = buildingEdits.get(selectedEdit.b.id);
            buildingEdits.set(selectedEdit.b.id, { action: prev?.action || 'keep', name: prev?.name, tipo: prev?.tipo, edgeIdx: prev?.edgeIdx ?? selectedEdit.edgeIdx, height: parseFloat(editHeightSlider.value), style: st });
            saveBuildingEdits(); rebuildEditedBuilding(selectedEdit.b);
          };
        });
        editHeightSlider.oninput = () => {
          const h = parseFloat(editHeightSlider.value);
          editHeightVal.textContent = h.toFixed(1) + ' m';
          if (!selectedEdit) return;
          const prev = buildingEdits.get(selectedEdit.b.id);
          buildingEdits.set(selectedEdit.b.id, { action: prev?.action || 'keep', name: prev?.name, tipo: prev?.tipo, edgeIdx: prev?.edgeIdx ?? selectedEdit.edgeIdx, height: h, style: selectedStyle });
          saveBuildingEdits(); rebuildEditedBuilding(selectedEdit.b);
        };
        const highlightEdge = (b, edgeIdx) => {
          clearGroup(editHighlightGroup);
          if (b.pts.length < 3) return;
          const p0 = b.pts[edgeIdx % b.pts.length], p1 = b.pts[(edgeIdx + 1) % b.pts.length], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz) || 1;
          const mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
          let nx = -dz / len, nz = dx / len;
          if (nx * (mx - b.center.x) + nz * (mz - b.center.z) < 0) { nx = -nx; nz = -nz; }
          const box = new THREE.Mesh(new THREE.BoxGeometry(Math.max(2.6, Math.min(len, 8.5)), 3.4, 0.55), new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.42, depthWrite: false }));
          box.position.set(mx + nx * 0.35, terrain.getHeight(mx, mz) + 1.85, mz + nz * 0.35);
          box.rotation.y = Math.atan2(nx, nz); editHighlightGroup.add(box);
        };
        const toggleEditMode = force => {
          editMode = typeof force === 'boolean' ? force : !editMode;
          editBtn.classList.toggle('active', editMode);
          editBanner.style.display = editMode ? 'block' : 'none';
          renderer.domElement.style.cursor = editMode ? 'crosshair' : '';
          if (!editMode) { selectedEdit = null; editModal.style.display = 'none'; clearGroup(editHighlightGroup); }
        };
        editBtn.onclick = () => toggleEditMode();
        document.getElementById('close-edit-btn').onclick = () => { selectedEdit = null; editModal.style.display = 'none'; clearGroup(editHighlightGroup); };
        document.getElementById('save-shop-btn').onclick = () => {
          if (!selectedEdit) return;
          const nm = editNameIn.value.trim(); if (!nm) return;
          buildingEdits.set(selectedEdit.b.id, { action: 'shop', name: nm, tipo: selectedKind, edgeIdx: selectedEdit.edgeIdx, height: parseFloat(editHeightSlider.value), style: selectedStyle });
          saveBuildingEdits(); rebuildGroundFloors(); rebuildEditedBuilding(selectedEdit.b);
          editStatusEl.textContent = 'Attività attuale: ' + nm;
        };
        document.getElementById('res-shop-btn').onclick = () => {
          if (!selectedEdit) return;
          buildingEdits.set(selectedEdit.b.id, { action: 'residential', height: parseFloat(editHeightSlider.value), style: selectedStyle });
          saveBuildingEdits(); rebuildGroundFloors(); rebuildEditedBuilding(selectedEdit.b);
          editNameIn.value = ''; editStatusEl.textContent = 'Abitazione residenziale';
        };

        window.addEventListener('keydown', e => {
          if (e.code === 'Escape' && activePhoto) { dismissedPhotoIds.add(activePhoto.id); showPhotoCard(null); return; }
          if (document.activeElement === searchIn || document.activeElement === editNameIn) return;
          keys[e.code] = true;
          if (e.code === 'KeyH') toggleDock.click();
          if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) flyActive = false;
        });
        window.addEventListener('keyup', e => { keys[e.code] = false; });

        const raycaster = new THREE.Raycaster(), ptrVec = new THREE.Vector2();
        let dragging = false, lx = 0, ly = 0, downX = 0, downY = 0;
        renderer.domElement.addEventListener('pointerdown', e => { dragging = true; lx = downX = e.clientX; ly = downY = e.clientY; flyActive = false; });
        window.addEventListener('pointermove', e => {
          if (!dragging || mode !== 'street') return;
          yaw -= (e.clientX - lx) * 0.0038; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - ly) * 0.0032, -1.15, 1.25);
          lx = e.clientX; ly = e.clientY;
        });
        window.addEventListener('pointerup', e => {
          const moved = dragging && Math.hypot(e.clientX - downX, e.clientY - downY) > 4;
          dragging = false;
          if (moved) return;
          const rect = renderer.domElement.getBoundingClientRect();
          ptrVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          ptrVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          if (editMode) {
            raycaster.setFromCamera(ptrVec, camera);
            const pickTargets = [...buildingMeshes, ...Array.from(editedPickMeshes.values())];
            const hits = raycaster.intersectObjects(pickTargets, false);
            if (hits.length) {
              const pt = hits[0].point;
              let picked = osm.buildings.find(b => b.style !== 'chiesa-madre' && b.style !== 'church' && b.style !== 'municipio' && pointInPoly(pt.x, pt.z, b.pts));
              if (!picked) {
                let bestD = 18;
                for (const b of osm.buildings) {
                  if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
                  const d = Math.hypot(b.center.x - pt.x, b.center.z - pt.z);
                  if (d < bestD) { bestD = d; picked = b; }
                }
              }
              if (picked && picked.pts.length >= 3) {
                let bestEdge = 0, bestED = Infinity;
                for (let i = 0; i < picked.pts.length; i++) {
                  const a = picked.pts[i], c = picked.pts[(i + 1) % picked.pts.length];
                  if (Math.hypot(c.x - a.x, c.z - a.z) < 2.8) continue;
                  const d = Math.hypot((a.x + c.x) * 0.5 - pt.x, (a.z + c.z) * 0.5 - pt.z);
                  if (d < bestED) { bestED = d; bestEdge = i; }
                }
                highlightEdge(picked, bestEdge);
                const act = getActiveShop(picked), eff = getEffectiveParams(picked);
                selectedEdit = { b: picked, edgeIdx: bestEdge };
                editStatusEl.textContent = act ? 'Attività attuale: ' + act.name : 'Abitazione residenziale';
                editNameIn.value = act ? act.name : '';
                editHeightSlider.value = String(eff.h.toFixed(1));
                editHeightVal.textContent = eff.h.toFixed(1) + ' m';
                setSelectedStyle(eff.style);
                setSelectedKind(act ? (act.kind === 'banca' ? 'negozio' : act.kind) : 'bar');
                editModal.style.display = 'flex';
              }
            }
          } else if (photoMarkersVisible && photoBeacons.length) {
            raycaster.setFromCamera(ptrVec, camera);
            const pHits = raycaster.intersectObjects(photoBeacons, false);
            if (pHits.length && pHits[0].object.userData.photo) {
              showPhotoCard(pHits[0].object.userData.photo);
            }
          }
        });
        window.addEventListener('resize', () => {
          const w = window.innerWidth, h = window.innerHeight;
          camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h);
          if (composer) composer.setSize(w, h);
          if (bloomPass) bloomPass.resolution.set(w, h);
        });

        const clock = new THREE.Clock(), fwdV = new THREE.Vector3(), rightV = new THREE.Vector3(), moveV = new THREE.Vector3(), telemetryEl = document.getElementById('telemetry');
        let lastTel = 0, lastProx = 0;

        function afterDraw(cb) {
          const gl = renderer.getContext(), sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
          const poll = () => {
            if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED) setTimeout(poll, 5);
            else { gl.deleteSync(sync); setTimeout(cb, 80); }
          };
          setTimeout(poll, 5);
        }

        function animate() {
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
              fwdV.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
              rightV.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
              if (fwd || str) {
                moveV.set(0, 0, 0).addScaledVector(fwdV, fwd).addScaledVector(rightV, str).normalize().multiplyScalar(22 * dt);
                camera.position.x = THREE.MathUtils.clamp(camera.position.x + moveV.x, -1850, 1850);
                camera.position.z = THREE.MathUtils.clamp(camera.position.z + moveV.z, -1850, 1850);
              }
              camera.position.y = THREE.MathUtils.damp(camera.position.y, terrain.getHeight(camera.position.x, camera.position.z) + 1.9, 12, dt);
            } else {
              const alt = Math.max(10, camera.position.y - terrain.getHeight(camera.position.x, camera.position.z));
              const spd = THREE.MathUtils.clamp(alt * 0.85, 34, 260);
              camera.getWorldDirection(fwdV); fwdV.y = 0; if (fwdV.lengthSq() > 0.0001) fwdV.normalize();
              rightV.crossVectors(fwdV, THREE.Object3D.DEFAULT_UP).normalize();
              if (fwd || str) { moveV.set(0, 0, 0).addScaledVector(fwdV, fwd).addScaledVector(rightV, str).normalize().multiplyScalar(spd * dt); camera.position.add(moveV); controls.target.add(moveV); }
              if (up) { const dy = up * spd * 0.65 * dt; camera.position.y += dy; controls.target.y += dy; }
              camera.position.y = Math.max(camera.position.y, terrain.getHeight(camera.position.x, camera.position.z) + 4);
              controls.update();
            }
          }
          sky.position.copy(camera.position);
          if (photoMarkersVisible && photoBeacons.length) {
            for (let i = 0; i < photoBeacons.length; i++) {
              const pb = photoBeacons[i];
              pb.rotation.y = elapsed * 1.3 + i * 0.6;
              pb.position.y = pb.userData.baseY + Math.sin(elapsed * 2.2 + i) * 0.22;
            }
            if (!editMode && elapsed - lastProx >= 0.45) {
              lastProx = elapsed;
              const cx = camera.position.x, cz = camera.position.z, calt = camera.position.y - terrain.getHeight(cx, cz);
              if (mode === 'street' || calt < 18) {
                let closest = null, bestD = 12;
                for (const p of realPhotos) {
                  const d = Math.hypot(p.x - cx, p.z - cz);
                  if (d > 24 && dismissedPhotoIds.has(p.id)) dismissedPhotoIds.delete(p.id);
                  if (d < bestD) { bestD = d; closest = p; }
                }
                if (closest && !dismissedPhotoIds.has(closest.id)) { dismissedPhotoIds.add(closest.id); showPhotoCard(closest); }
              }
            }
          }
          if (elapsed - lastTel > 0.3) {
            lastTel = elapsed;
            const tx = mode === 'street' ? camera.position.x : controls.target.x, tz = mode === 'street' ? camera.position.z : controls.target.z;
            const ll = localToLatLon(tx, tz);
            telemetryEl.textContent = ll.lat.toFixed(4) + '° N, ' + ll.lon.toFixed(4) + '° E · Alt. ' + Math.round(terrain.baseElev + terrain.getHeight(tx, tz)) + ' m s.l.m.';
          }
          if (!isSwGl && composer) composer.render();
          else renderer.render(scene, camera);
          if (isSwGl) afterDraw(animate);
          else requestAnimationFrame(animate);
        }
        animate();
      } catch (err) {
        setStatus('Errore: ' + (err.message || err)); retryBtn.style.display = 'inline-block';
      }
    }
    retryBtn.onclick = init; init();
  </script>
</body>
</html>`;
}
