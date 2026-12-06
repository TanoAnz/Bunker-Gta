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
      <div class="brand-meta" id="telemetry">37.2814° N, 14.0825° E · Piazza Garibaldi</div>
    </div>
    <div class="search-box">
      <input id="search-input" class="search-input" type="text" placeholder="Cerca via, piazza, chiesa o luogo..." autocomplete="off" />
      <div id="search-results" class="search-results"></div>
    </div>
  </div>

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
        <div class="keys-hint">WASD / Frecce: muovi · Q/E o Spazio/Shift: sali/scendi · Mouse: guarda/orbita · H: nascondi HUD</div>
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
    const latLonToLocal = (lat, lon) => ({ x: (lon - LON0) * M_LON, z: -(lat - LAT0) * M_LAT });
    const localToLatLon = (x, z) => ({ lat: LAT0 - z / M_LAT, lon: LON0 + x / M_LON });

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
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
      ];
      const r = 1650;
      const q = '[out:json][timeout:30];(' +
        'way["building"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'relation["building"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["highway"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["place"="square"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["leisure"="park"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["leisure"="garden"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["landuse"="grass"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["amenity"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["historic"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'node["tourism"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["amenity"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        'way["historic"](around:' + r + ',' + LAT0 + ',' + LON0 + ');' +
        ');out body;>;out skel qt;';

      let data = null;
      for (let i = 0; i < endpoints.length; i++) {
        try {
          setStatus('Scaricamento vie, piazze ed edifici reali da OpenStreetMap (' + (i + 1) + '/' + endpoints.length + ')...');
          const res = await fetch(endpoints[i], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'data=' + encodeURIComponent(q) });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          data = await res.json();
          if (data?.elements?.length) break;
        } catch (e) { console.warn(e); }
      }
      if (!data?.elements) throw new Error('Impossibile contattare Overpass API.');

      setStatus('Generazione nastri stradali 3D e luoghi storici di Riesi...');
      const nodes = new Map(), waysMap = new Map(), ways = [], rels = [], poiNodes = [];
      for (const el of data.elements) {
        if (el.type === 'node') {
          nodes.set(el.id, el);
          if (el.tags && (el.tags.name || el.tags.amenity || el.tags.historic || el.tags.tourism)) poiNodes.push(el);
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

      const buildings = [], roads = [], plazas = [], pois = [], seenPoi = new Set(), seenWays = new Set(), mainSegs = [];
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
            const cls = isSteps ? 'steps'
              : isCorso ? 'corso'
              : isRoma || hw === 'primary' || hw === 'primary_link' || hw === 'trunk' ? 'primary'
              : (hw === 'secondary' || hw === 'secondary_link') ? 'secondary'
              : (hw === 'tertiary' || hw === 'tertiary_link') ? 'tertiary'
              : (hw === 'pedestrian' || hw === 'living_street') ? 'pedestrian'
              : (hw === 'footway' || hw === 'path' || hw === 'cycleway' || hw === 'service' || hw === 'track') ? 'service'
              : 'residential';
            const width = isSteps ? 3.4 : isCorso ? 10.2 : cls === 'primary' ? 9.2 : cls === 'secondary' ? 7.8 : cls === 'tertiary' ? 6.6 : cls === 'pedestrian' ? 6.0 : (hw === 'service' || hw === 'track') ? 4.0 : cls === 'service' ? 3.2 : 5.5;
            roads.push({ pts, width, cls, isMain, oneway: t.oneway === 'yes' || t.oneway === '1' });
            if (isMain) for (let i = 0; i < pts.length - 1; i++) mainSegs.push({ a: pts[i], b: pts[i + 1] });
            if (name) { const mid = pts[Math.floor(pts.length / 2)]; addPoi(name, /piazza/i.test(name) ? 'piazza' : 'via', mid.x, mid.z); }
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
        const isMadre = /catena|chiesa\\s+madre|matrice/i.test(name) || (isChurch && d < 130 && c.x > -20 && c.z < 35);

        let style = 'cream';
        if (isMun) style = 'municipio';
        else if (isMadre) style = 'chiesa-madre';
        else if (isChurch) style = 'church';
        else if (isHistoricCore) style = r < 0.34 ? 'cream' : r < 0.64 ? 'ochre' : r < 0.88 ? 'sand' : 'tufo';
        else style = r < 0.32 ? 'tufo' : r < 0.58 ? 'cream' : r < 0.8 ? 'sand' : 'ochre';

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
        buildings.push({ id, pts, h, lv: lv || Math.round(h / 3.2), style, center: c, balconies: !special && lv >= 2 && (near || isHistoricCore), shop: !special && near });
        if (name) addPoi(name, (isChurch || isMadre) ? 'chiesa' : isMun ? 'servizio' : 'edificio', c.x, c.z);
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

      for (const n of poiNodes) {
        if (!n.tags?.name) continue;
        const p = latLonToLocal(n.lat, n.lon);
        addPoi(n.tags.name, n.tags.amenity === 'place_of_worship' ? 'chiesa' : 'luogo', p.x, p.z);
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

      addPoi('Chiesa Madre (Maria SS. della Catena)', 'chiesa', cmCenter.x, cmCenter.z);
      addPoi('Municipio (Palazzo di Città)', 'servizio', munCenter.x, munCenter.z);
      addPoi('Villa Comunale', 'parco', villaCenter.x, villaCenter.z);
      addPoi('Chiesa SS. Crocifisso', 'chiesa', crocCenter.x, crocCenter.z);
      addPoi('Chiesa S. Giovanni Bosco', 'chiesa', sgbCenter.x, sgbCenter.z);
      addPoi('Belvedere (Affaccio su Trabia)', 'panorama', belvedereCenter.x, belvedereCenter.z);
      addPoi('Monumento ai Caduti', 'monumento', pgCenter.x - 10, pgCenter.z + 6);
      pois.sort((a, b) => a.name.localeCompare(b.name, 'it'));

      return { buildings, roads, plazas, pois, pgCenter, cmCenter, munCenter, villaCenter, crocCenter, sgbCenter, belvedereCenter };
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

    function makeFacadeTex(variant) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const ctx = c.getContext('2d');
      const ec = document.createElement('canvas'); ec.width = 256; ec.height = 256;
      const ectx = ec.getContext('2d'); ectx.fillStyle = '#000'; ectx.fillRect(0, 0, 256, 256);
      const base = { cream: '#f2eadc', ochre: '#e4c796', sand: '#e9d8b8', tufo: '#a69a8b' }[variant];
      ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
      if (variant === 'tufo') {
        for (let y = 0; y < 256; y += 16) { ctx.fillStyle = y % 64 === 0 ? '#7c766e' : 'rgba(135,92,66,0.25)'; ctx.fillRect(0, y, 256, y % 64 === 0 ? 7 : 12); }
        for (let x = 0; x < 256; x += 64) { ctx.fillStyle = '#7e7870'; ctx.fillRect(x, 0, 6, 256); }
      }
      const shCol = variant === 'cream' ? '#36543b' : variant === 'tufo' ? '#4f4943' : '#5e3d28';
      for (let r = 0; r < 4; r++) {
        ctx.fillStyle = variant === 'tufo' ? '#6e6860' : 'rgba(155,136,112,0.32)'; ctx.fillRect(0, r * 64, 256, 4);
        for (let col = 0; col < 4; col++) {
          const x = col * 64 + 17, y = r * 64 + 13, w = 29, h = 37;
          if (variant !== 'tufo') { ctx.fillStyle = shCol; ctx.fillRect(x - 6, y, 5, h); ctx.fillRect(x + w + 1, y, 5, h); }
          ctx.fillStyle = '#222b33'; ctx.fillRect(x, y, w, h);
          if ((r * 7 + col * 11) % 3 !== 0) { ectx.fillStyle = '#ffd078'; ectx.fillRect(x + 2, y + 2, w - 4, h - 4); }
        }
      }
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(0.16, 0.13);
      const em = new THREE.CanvasTexture(ec); em.colorSpace = THREE.SRGBColorSpace; em.wrapS = em.wrapT = THREE.RepeatWrapping; em.repeat.set(0.16, 0.13);
      return { map, em };
    }

    function makePavingTex(kind) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const ctx = c.getContext('2d');
      if (kind === 'asphalt') {
        ctx.fillStyle = '#2d3138'; ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 1800; i++) {
          ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
          ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
        }
        ctx.fillStyle = 'rgba(248,248,245,0.72)'; ctx.fillRect(123, 10, 10, 82); ctx.fillRect(123, 138, 10, 82);
        ctx.fillStyle = 'rgba(235,235,230,0.35)'; ctx.fillRect(6, 0, 4, 256); ctx.fillRect(246, 0, 4, 256);
      } else {
        ctx.fillStyle = kind === 'piazza' ? '#d8ceb9' : '#c7bda8'; ctx.fillRect(0, 0, 256, 256);
        const rh = kind === 'piazza' ? 24 : 20, cw = kind === 'piazza' ? 36 : 30;
        for (let y = 0; y < 256; y += rh) {
          const off = (Math.floor(y / rh) % 2) * (cw * 0.5);
          for (let x = -cw; x < 256 + cw; x += cw) {
            const v = (kind === 'piazza' ? 202 : 184) + Math.floor(Math.random() * 20);
            ctx.fillStyle = 'rgb(' + v + ',' + (v - 8) + ',' + (v - 18) + ')';
            ctx.fillRect(x + off + 1.5, y + 1.5, cw - 3, rh - 3);
          }
        }
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeShopSignTex(label) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const ctx = c.getContext('2d');
      const pal = {
        BAR: { bg: '#3f2214', fg: '#fbbf24', bd: '#d97706' },
        TABACCHI: { bg: '#1e3a8a', fg: '#ffffff', bd: '#93c5fd' },
        PANIFICIO: { bg: '#78350f', fg: '#fef3c7', bd: '#f59e0b' },
        FARMACIA: { bg: '#14532d', fg: '#ffffff', bd: '#4ade80' }
      }[label];
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = pal.bd; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 248, 56);
      ctx.fillStyle = pal.fg; ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 128, 33);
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
      } else {
        ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillRect(26, 54, 76, 20);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    }

    function addChurchMonument(scene, terrain, pos, lookAt, scale, towerSide, domed) {
      const g = new THREE.Group();
      g.position.set(pos.x, terrain.getHeight(pos.x, pos.z), pos.z);
      g.rotation.y = Math.atan2(lookAt.x - pos.x, lookAt.z - pos.z);
      g.scale.setScalar(scale);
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

        const wrap = document.getElementById('canvas-wrap');
        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.shadowMap.enabled = true;
        wrap.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const fog = new THREE.FogExp2('#cde0ee', 0.00042);
        scene.fog = fog;

        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environmentIntensity = 0.6;
        pmrem.dispose();

        const pg = osm.pgCenter, startY = terrain.getHeight(pg.x, pg.z);
        const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.35, 8500);
        camera.position.set(pg.x - 58, startY + 48, pg.z + 78);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.maxPolarAngle = Math.PI * 0.488;
        controls.target.set(pg.x + 12, startY + 6, pg.z - 12);
        controls.update();

        const hemi = new THREE.HemisphereLight('#c4dff7', '#8a765e', 0.9); scene.add(hemi);
        const sun = new THREE.DirectionalLight('#fff3db', 2.35);
        sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = sun.shadow.camera.bottom = -420; sun.shadow.camera.right = sun.shadow.camera.top = 420; sun.shadow.camera.far = 1700;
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
          cB.set(patch > 0.25 ? '#cec4aa' : '#969a6b');
          cA.set('#bfb5a0').lerp(cB, Math.min(1, Math.max(0, (d - 620) / 700)));
          tCol[i * 3] = cA.r; tCol[i * 3 + 1] = cA.g; tCol[i * 3 + 2] = cA.b;
        }
        tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
        tGeo.computeVertexNormals();
        const tMesh = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 }));
        tMesh.receiveShadow = true; scene.add(tMesh);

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

        // Plazas + 3D Roads (with fixed +Y normals & skirts) + Raised Curbs + Stone Staircases
        const piazzaTex = makePavingTex('piazza'); piazzaTex.repeat.set(0.09, 0.09);
        const basolatoTex = makePavingTex('basolato'); basolatoTex.repeat.set(0.18, 0.18);
        const aspTex = makePavingTex('asphalt');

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
        for (let i = 0; i < pgPos.count; i++) {
          const wx = pgPos.getX(i) + pg.x, wz = pgPos.getZ(i) + pg.z;
          pgPos.setXYZ(i, wx, terrain.getHeight(wx, wz) + 0.33, wz);
        }
        pgPlane.computeVertexNormals(); piazzaGeos.push(pgPlane);
        const mPiaz = safeMerge(piazzaGeos);
        if (mPiaz) { const m = new THREE.Mesh(mPiaz, new THREE.MeshStandardMaterial({ map: piazzaTex, color: '#e0d6c4', roughness: 0.78, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); m.receiveShadow = true; scene.add(m); }
        const mPark = safeMerge(parkGeos);
        if (mPark) { const m = new THREE.Mesh(mPark, new THREE.MeshStandardMaterial({ color: '#637e49', roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m); }

        const roadBuckets = { corso: [], pedestrian: [], primary: [], secondary: [], tertiary: [], residential: [], service: [] };
        const curbGeos = [], cwSpots = [], parkSpots = [], stairSteps = [];
        for (const r of osm.roads) {
          const yOff = r.cls === 'corso' ? 0.34 : r.cls === 'pedestrian' ? 0.31 : r.cls === 'primary' ? 0.30 : r.cls === 'secondary' ? 0.28 : r.cls === 'tertiary' ? 0.26 : r.cls === 'residential' ? 0.24 : 0.21;
          if (r.cls !== 'steps') {
            const g = buildRoadStrip(r.pts, r.width, terrain, yOff);
            if (g) roadBuckets[r.cls].push(g);
          }
          if (r.isMain || r.cls === 'secondary') {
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
            if ((r.isMain || r.cls === 'secondary') && len > 12 && i % 2 === 0 && cwSpots.length < 95) cwSpots.push({ x: a.x + dx * (4.5 / len), z: a.z + dz * (4.5 / len), ang, w: r.width * 0.78 });
            if (len > 18 && r.cls !== 'service' && r.cls !== 'pedestrian' && r.cls !== 'steps' && parkSpots.length < 260) {
              const mx = (a.x + b.x) * 0.5 + (-dz / len) * (r.width * 0.36), mz = (a.z + b.z) * 0.5 + (dx / len) * (r.width * 0.36);
              parkSpots.push({ x: mx, z: mz, ang, blue: r.isMain || Math.hypot(mx, mz) < 280 });
            }
          }
        }
        const roadSpecs = [
          ['corso', '#dfd5c3', basolatoTex, 0.76], ['pedestrian', '#d6ccb8', basolatoTex, 0.78],
          ['primary', '#3b3f47', aspTex, 0.85], ['secondary', '#454952', aspTex, 0.87],
          ['tertiary', '#51555e', aspTex, 0.88], ['residential', '#5c6068', aspTex, 0.90], ['service', '#8a8274', basolatoTex, 0.92]
        ];
        for (const [k, col, tex, ro] of roadSpecs) {
          const m = safeMerge(roadBuckets[k]);
          if (m) { const mesh = new THREE.Mesh(m, new THREE.MeshStandardMaterial({ map: tex, color: col, roughness: ro, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); mesh.receiveShadow = true; scene.add(mesh); }
        }
        const mCurb = safeMerge(curbGeos);
        if (mCurb) { const m = new THREE.Mesh(mCurb, new THREE.MeshStandardMaterial({ color: '#d8cfbd', roughness: 0.82, side: THREE.DoubleSide })); m.receiveShadow = true; scene.add(m); }

        const dummy = new THREE.Object3D(), colTmp = new THREE.Color();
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

        // Buildings + Pitched Terracotta Roofs + 3D Balconies + Shopfronts + Local Shop Signs
        const texCream = makeFacadeTex('cream'), texOchre = makeFacadeTex('ochre'), texSand = makeFacadeTex('sand'), texTufo = makeFacadeTex('tufo');
        const buckets = { cream: [], ochre: [], sand: [], tufo: [], church: [], 'chiesa-madre': [], municipio: [] }, roofs = [], balSpots = [], shopSpots = [];
        for (const b of osm.buildings) {
          const sp = [];
          for (const p of b.pts) if (!sp.length || Math.hypot(p.x - sp[sp.length - 1].x, -p.z - sp[sp.length - 1].y) > 0.25) sp.push(new THREE.Vector2(p.x, -p.z));
          if (sp.length < 3 || Math.abs(THREE.ShapeUtils.area(sp)) < 2) continue;
          let minY = Infinity, maxY = -Infinity;
          for (const p of b.pts) { const h = terrain.getHeight(p.x, p.z); if (h < minY) minY = h; if (h > maxY) maxY = h; }
          const baseY = minY - 3.2, topY = maxY + b.h, shape = new THREE.Shape(sp);
          const wg = new THREE.ExtrudeGeometry(shape, { depth: Math.max(2.6, topY - baseY), bevelEnabled: false, curveSegments: 1 });
          wg.rotateX(-Math.PI / 2); wg.translate(0, baseY, 0);
          buckets[b.style].push(wg);
          const rg = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: true, bevelThickness: (b.style === 'church' || b.style === 'chiesa-madre') ? 1.8 : 1.15, bevelSize: -0.65, bevelSegments: 2, curveSegments: 1 });
          rg.rotateX(-Math.PI / 2); rg.translate(0, topY + 0.04, 0);
          roofs.push(rg);

          if ((b.balconies || b.shop) && b.pts.length >= 3) {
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
              if (b.shop && shopSpots.length < 220) {
                const sx = mx + nx * 0.45, sz = mz + nz * 0.45;
                shopSpots.push({ x: sx, y: terrain.getHeight(sx, sz), z: sz, ang, col: ['#993d2b','#2f4f4f','#b45309','#3f6212','#1e3a5f'][b.id % 5], kindIdx: b.id % 4 });
              }
            }
          }
        }
        const bMats = [];
        for (const [st, tex] of [['cream',texCream],['ochre',texOchre],['sand',texSand],['tufo',texTufo],['church',texCream],['chiesa-madre',texCream],['municipio',texCream]]) {
          const m = safeMerge(buckets[st]);
          if (m) {
            const mat = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.em, emissive: '#ffbe66', emissiveIntensity: 0, roughness: st === 'tufo' ? 0.94 : 0.84 });
            bMats.push(mat); const mesh = new THREE.Mesh(m, mat); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
          }
        }
        const mRoofs = safeMerge(roofs);
        if (mRoofs) { const m = new THREE.Mesh(mRoofs, new THREE.MeshStandardMaterial({ color: '#c76944', roughness: 0.72 })); m.castShadow = m.receiveShadow = true; scene.add(m); }

        if (balSpots.length) {
          const slabG = new THREE.BoxGeometry(2.3, 0.16, 0.9);
          const rf = new THREE.BoxGeometry(2.3, 0.07, 0.07); rf.translate(0, 0.92, 0.42);
          const rl = new THREE.BoxGeometry(0.06, 0.07, 0.88); rl.translate(-1.12, 0.92, 0);
          const rr = new THREE.BoxGeometry(0.06, 0.07, 0.88); rr.translate(1.12, 0.92, 0);
          const bars = [rf, rl, rr];
          for (let bx = -1; bx <= 1.01; bx += 0.34) { const bar = new THREE.BoxGeometry(0.04, 0.86, 0.04); bar.translate(bx, 0.48, 0.42); bars.push(bar); }
          const railG = safeMerge(bars);
          const slabs = new THREE.InstancedMesh(slabG, new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.82 }), balSpots.length);
          const rails = new THREE.InstancedMesh(railG, new THREE.MeshStandardMaterial({ color: '#202225', roughness: 0.45, metalness: 0.78 }), balSpots.length);
          balSpots.forEach((bs, i) => { dummy.position.set(bs.x, bs.y, bs.z); dummy.rotation.set(0, bs.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); slabs.setMatrixAt(i, dummy.matrix); rails.setMatrixAt(i, dummy.matrix); });
          slabs.instanceMatrix.needsUpdate = rails.instanceMatrix.needsUpdate = true; slabs.computeBoundingSphere(); rails.computeBoundingSphere(); scene.add(slabs, rails);
        }
        if (shopSpots.length) {
          const vg = new THREE.BoxGeometry(3.4, 2.5, 0.25); vg.translate(0, 1.35, -0.2);
          const ag = new THREE.BoxGeometry(3.6, 0.18, 1.35); ag.rotateX(0.28); ag.translate(0, 2.75, 0.45);
          const vi = new THREE.InstancedMesh(vg, new THREE.MeshStandardMaterial({ color: '#1b232b', emissive: '#ffb85c', emissiveIntensity: 0.25, roughness: 0.25 }), shopSpots.length);
          const ai = new THREE.InstancedMesh(ag, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }), shopSpots.length);
          const signLabels = ['BAR', 'TABACCHI', 'PANIFICIO', 'FARMACIA'], signGroups = [[], [], [], []];
          shopSpots.forEach((ss, i) => {
            dummy.position.set(ss.x, ss.y + 0.2, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
            vi.setMatrixAt(i, dummy.matrix); ai.setMatrixAt(i, dummy.matrix); ai.setColorAt(i, colTmp.set(ss.col));
            signGroups[ss.kindIdx].push(ss);
          });
          vi.instanceMatrix.needsUpdate = ai.instanceMatrix.needsUpdate = true; if (ai.instanceColor) ai.instanceColor.needsUpdate = true; vi.computeBoundingSphere(); ai.computeBoundingSphere(); scene.add(vi, ai);
          const signGeo = new THREE.BoxGeometry(2.6, 0.65, 0.12); signGeo.translate(0, 3.35, 0.12);
          for (let k = 0; k < 4; k++) {
            const list = signGroups[k]; if (!list.length) continue;
            const sm = new THREE.InstancedMesh(signGeo, new THREE.MeshStandardMaterial({ map: makeShopSignTex(signLabels[k]), roughness: 0.45 }), list.length);
            list.forEach((ss, i) => { dummy.position.set(ss.x, ss.y + 0.2, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); sm.setMatrixAt(i, dummy.matrix); });
            sm.instanceMatrix.needsUpdate = true; sm.computeBoundingSphere(); scene.add(sm);
          }
        }

        // Historic Churches (Chiesa Madre, SS. Crocifisso, S. Giovanni Bosco)
        addChurchMonument(scene, terrain, osm.cmCenter, pg, 1.0, 1, false);
        addChurchMonument(scene, terrain, osm.crocCenter, pg, 0.85, -1, true);
        addChurchMonument(scene, terrain, osm.sgbCenter, pg, 0.9, 1, false);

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
        const vtTr = new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.92 }), vtLf = new THREE.MeshStandardMaterial({ color: '#3f6234', roughness: 0.82 });
        for (const [tx, tz] of [[-16,-12],[-8,-13],[-18,-5],[16,-12],[9,-13],[18,-5],[-16,12],[-9,13],[-18,5],[16,12],[8,13],[18,5]]) {
          const tt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 4.8, 6), vtTr); tt.position.set(tx, 2.4, tz); tt.castShadow = true;
          const tc = new THREE.Mesh(new THREE.DodecahedronGeometry(2.8, 0), vtLf); tc.position.set(tx, 6.1, tz); tc.castShadow = true;
          vcG.add(tt, tc);
        }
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

        // Monumento ai Caduti + Palms + Benches + Dehors + Streetlamps in Piazza Garibaldi
        const monG = new THREE.Group(); monG.position.set(pg.x - 10, terrain.getHeight(pg.x - 10, pg.z + 6) + 0.32, pg.z + 6);
        const mbMat = new THREE.MeshStandardMaterial({ color: '#e8dfd1', roughness: 0.58 }), brMat = new THREE.MeshStandardMaterial({ color: '#5c4938', roughness: 0.38, metalness: 0.72 });
        const mb1 = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.45, 6.2), mbMat); mb1.position.y = 0.22;
        const mb2 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.65, 4.2), mbMat); mb2.position.y = 0.75;
        const mped = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), mbMat); mped.position.y = 2.15;
        const mob = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.92, 4.4, 4), mbMat); mob.rotation.y = Math.PI / 4; mob.position.y = 5.4;
        const mtop = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), brMat); mtop.position.y = 7.85;
        monG.add(mb1, mb2, mped, mob, mtop); scene.add(monG);

        const pTrunk = new THREE.CylinderGeometry(0.22, 0.36, 7.2, 7); pTrunk.translate(0, 3.6, 0);
        const frs = []; for (let f = 0; f < 7; f++) { const fr = new THREE.BoxGeometry(0.55, 0.08, 3.2); fr.translate(0, 0, 1.5); fr.rotateX(0.32); fr.rotateY((f / 7) * Math.PI * 2); fr.translate(0, 7.2, 0); frs.push(fr); }
        const palmPos = [[pg.x-16,pg.z-10],[pg.x+15,pg.z+10],[pg.x-15,pg.z+14],[pg.x+17,pg.z-12]];
        const pTr = new THREE.InstancedMesh(pTrunk, new THREE.MeshStandardMaterial({ color: '#7a634b', roughness: 0.9 }), palmPos.length);
        const pCr = new THREE.InstancedMesh(safeMerge(frs), new THREE.MeshStandardMaterial({ color: '#4d7c3f', roughness: 0.78 }), palmPos.length);
        palmPos.forEach(([px, pz], i) => { dummy.position.set(px, terrain.getHeight(px, pz) + 0.34, pz); dummy.rotation.set(0, i * 0.9, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); pTr.setMatrixAt(i, dummy.matrix); pCr.setMatrixAt(i, dummy.matrix); });
        pTr.instanceMatrix.needsUpdate = pCr.instanceMatrix.needsUpdate = true; scene.add(pTr, pCr);

        const benchPos = [[pg.x-19,pg.z-4,Math.PI/2],[pg.x-19,pg.z+4,Math.PI/2],[pg.x-5,pg.z-15,0],[pg.x+5,pg.z-15,0],[pg.x+18,pg.z+2,-Math.PI/2],[pg.x+6,pg.z+15,Math.PI]];
        const bInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.5, 0.55), new THREE.MeshStandardMaterial({ color: '#784b2a', roughness: 0.78 }), benchPos.length);
        benchPos.forEach(([bx, bz, rot], i) => { dummy.position.set(bx, terrain.getHeight(bx, bz) + 0.6, bz); dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bInst.setMatrixAt(i, dummy.matrix); });
        bInst.instanceMatrix.needsUpdate = true; scene.add(bInst);

        const dehorsPos = [[pg.x-19,pg.z-16],[pg.x-15,pg.z-16],[pg.x+12,pg.z+18],[pg.x+16,pg.z+18],[pg.x+25,pg.z-55]];
        const dCan = new THREE.InstancedMesh(new THREE.ConeGeometry(1.45, 0.55, 8), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }), dehorsPos.length);
        dehorsPos.forEach(([dx, dz], i) => { dummy.position.set(dx, terrain.getHeight(dx, dz) + 2.75, dz); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); dCan.setMatrixAt(i, dummy.matrix); dCan.setColorAt(i, colTmp.set(i % 2 === 0 ? '#f5efe2' : '#b45309')); });
        dCan.instanceMatrix.needsUpdate = true; if (dCan.instanceColor) dCan.instanceColor.needsUpdate = true; scene.add(dCan);

        const lampSpots = [[pg.x-21,pg.z-13],[pg.x+21,pg.z-13],[pg.x-21,pg.z+13],[pg.x+21,pg.z+13]];
        for (const r of osm.roads) if (r.isMain || r.cls === 'pedestrian') for (let i = 0; i < r.pts.length; i += 2) if (lampSpots.length < 160) lampSpots.push([r.pts[i].x + r.width * 0.56, r.pts[i].z + 0.8]);
        const lpPole = new THREE.CylinderGeometry(0.06, 0.14, 5.1, 6); lpPole.translate(0, 2.55, 0);
        const lpBulb = new THREE.CylinderGeometry(0.18, 0.12, 0.36, 6); lpBulb.translate(0, 5.2, 0);
        const lampMat = new THREE.MeshStandardMaterial({ color: '#fff4d4', emissive: '#ffaa38', emissiveIntensity: 0.15, roughness: 0.25 });
        const lpPoles = new THREE.InstancedMesh(lpPole, mIron, lampSpots.length), lpBulbs = new THREE.InstancedMesh(lpBulb, lampMat, lampSpots.length);
        lampSpots.forEach(([lx, lz], i) => { dummy.position.set(lx, terrain.getHeight(lx, lz) + 0.32, lz); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); lpPoles.setMatrixAt(i, dummy.matrix); lpBulbs.setMatrixAt(i, dummy.matrix); });
        lpPoles.instanceMatrix.needsUpdate = lpBulbs.instanceMatrix.needsUpdate = true; scene.add(lpPoles, lpBulbs);

        // Countryside: Filari di ulivi e mandorli, Vigneti, Fichi d'India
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
        const cGeo = safeMerge([padA, padB]), cInst = new THREE.InstancedMesh(cGeo, new THREE.MeshStandardMaterial({ color: '#4f7a3e', roughness: 0.84 }), 180);
        for (let i = 0; i < 180; i++) {
          const ang = i * 1.61803, rad = 550 + (i % 24) * 48, cx = Math.cos(ang) * rad, cz = Math.sin(ang) * rad;
          dummy.position.set(cx, terrain.getHeight(cx, cz), cz); dummy.rotation.set(0, i * 0.8, 0); dummy.scale.setScalar(0.95 + (i % 4) * 0.18); dummy.updateMatrix();
          cInst.setMatrixAt(i, dummy.matrix);
        }
        cInst.instanceMatrix.needsUpdate = true; cInst.computeBoundingSphere(); scene.add(cInst);

        // Parked cars & Italian street signs
        const carSpots = [], signSpots = [], carCols = ['#e5e7eb','#9ca3af','#374151','#1e3a5f','#7f1d1d'];
        for (let rI = 0; rI < osm.roads.length; rI++) {
          const r = osm.roads[rI]; if (r.cls === 'service' || r.cls === 'pedestrian' || r.cls === 'steps') continue;
          for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i], b = r.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
            if (len < 16) continue;
            const ang = Math.atan2(dx, dz), nx = -dz / len, nz = dx / len;
            if (carSpots.length < 130 && (rI + i) % 2 === 0 && r.width >= 5.2) {
              const side = (rI + i) % 4 === 0 ? -1 : 1;
              carSpots.push({ x: a.x + dx * 0.45 + nx * side * (r.width * 0.33), z: a.z + dz * 0.45 + nz * side * (r.width * 0.33), ang, col: carCols[(rI + i) % carCols.length] });
            }
            if (signSpots.length < 90 && (r.isMain || r.cls === 'secondary') && i % 2 === 0) {
              signSpots.push({ x: a.x + nx * (r.width * 0.56), z: a.z + nz * (r.width * 0.56), ang, oneway: r.oneway });
            }
          }
        }
        if (carSpots.length) {
          const bg = new THREE.BoxGeometry(1.72, 0.65, 3.85); bg.translate(0, 0.52, 0);
          const cg = new THREE.BoxGeometry(1.48, 0.54, 1.95); cg.translate(0, 1.06, -0.15);
          const cb = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.45 }), carSpots.length);
          const cc = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.15 }), carSpots.length);
          carSpots.forEach((cs, i) => {
            const sl = terrain.getSlope(cs.x, cs.z);
            dummy.position.set(cs.x, terrain.getHeight(cs.x, cs.z) + 0.28, cs.z); dummy.rotation.set(-sl.dz * 0.5, cs.ang, sl.dx * 0.5); dummy.scale.setScalar(1); dummy.updateMatrix();
            cb.setMatrixAt(i, dummy.matrix); cc.setMatrixAt(i, dummy.matrix); cb.setColorAt(i, colTmp.set(cs.col));
          });
          cb.instanceMatrix.needsUpdate = cc.instanceMatrix.needsUpdate = true; if (cb.instanceColor) cb.instanceColor.needsUpdate = true; cb.computeBoundingSphere(); cc.computeBoundingSphere(); scene.add(cb, cc);
        }
        if (signSpots.length) {
          const spG = new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6); spG.translate(0, 1.18, 0);
          const plG = new THREE.BoxGeometry(0.56, 0.56, 0.04); plG.translate(0, 2.32, 0);
          const sPoles = new THREE.InstancedMesh(spG, new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.7 }), signSpots.length);
          const owList = signSpots.filter(s => s.oneway), stList = signSpots.filter(s => !s.oneway);
          signSpots.forEach((ss, i) => { dummy.position.set(ss.x, terrain.getHeight(ss.x, ss.z) + 0.35, ss.z); dummy.rotation.set(0, ss.ang, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); sPoles.setMatrixAt(i, dummy.matrix); });
          sPoles.instanceMatrix.needsUpdate = true; scene.add(sPoles);
          for (const [list, k] of [[owList, 'oneway'], [stList, 'stop']]) {
            if (!list.length) continue;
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
          const hor = new THREE.Color('#1a2234').lerp(new THREE.Color('#f0a268'), golden * 0.85).lerp(new THREE.Color('#cde0ee'), Math.max(0, day - golden * 0.4));
          skyMat.uniforms.topColor.value.copy(skyTop); skyMat.uniforms.horizonColor.value.copy(hor);
          fog.color.copy(hor); fog.density = 0.0001 + fogFactor * 0.00135;
          sun.intensity = 0.16 + day * 2.35; hemi.intensity = 0.35 + day * 0.68;
          const night = 1 - THREE.MathUtils.smoothstep(day, 0.12, 0.48);
          bMats.forEach(m => m.emissiveIntensity = night * 0.85);
          lampMat.emissiveIntensity = 0.15 + night * 2.2;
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
            item.innerHTML = '<span>' + p.name + '</span><span class="search-cat">' + p.category + '</span>';
            item.onclick = () => { flyTo(p); searchRes.style.display = 'none'; searchIn.value = p.name; };
            searchRes.appendChild(item);
          });
          searchRes.style.display = 'block';
        };

        window.addEventListener('keydown', e => {
          if (document.activeElement === searchIn) return;
          keys[e.code] = true;
          if (e.code === 'KeyH') toggleDock.click();
          if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) flyActive = false;
        });
        window.addEventListener('keyup', e => { keys[e.code] = false; });

        let dragging = false, lx = 0, ly = 0;
        renderer.domElement.addEventListener('pointerdown', e => { dragging = true; lx = e.clientX; ly = e.clientY; flyActive = false; });
        window.addEventListener('pointermove', e => {
          if (!dragging || mode !== 'street') return;
          yaw -= (e.clientX - lx) * 0.0038; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - ly) * 0.0032, -1.15, 1.25);
          lx = e.clientX; ly = e.clientY;
        });
        window.addEventListener('pointerup', () => dragging = false);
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
          if (elapsed - lastTel > 0.3) {
            lastTel = elapsed;
            const tx = mode === 'street' ? camera.position.x : controls.target.x, tz = mode === 'street' ? camera.position.z : controls.target.z;
            const ll = localToLatLon(tx, tz);
            telemetryEl.textContent = ll.lat.toFixed(4) + '° N, ' + ll.lon.toFixed(4) + '° E · Alt. ' + Math.round(terrain.baseElev + terrain.getHeight(tx, tz)) + ' m s.l.m.';
          }
          renderer.render(scene, camera);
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
