(() => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (x, d = 3) => (+x).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = x => fmt(x * 100, 1) + '%';
const C = { stop: '#1685ff', outline: '#281047', yellow: '#f5cf2e', pink: '#e94b8b', edge: '#75baff', grey: '#7f9a86', unserved: '#858b88', terminal: '#ff1744' };
const INCIDENTS = [
  { icon: '🔥', name: 'Kebakaran' }, { icon: '⚔️', name: 'Tawuran' },
  { icon: '📢', name: 'Demo' }, { icon: '🎉', name: 'Event' },
  { icon: '🚧', name: 'Kecelakaan' }, { icon: '🌧️', name: 'Banjir' }
];
const TILE_ZOOM = 12, TILE_SIZE = 256, mapTiles = new Map();
const TILE_LAYERS = {
  map: {
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    credit: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
  },
  satellite: {
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    credit: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community'
  },
  roads: {
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
    credit: 'Map tiles © Esri, HERE, Garmin, USGS, and OpenStreetMap contributors'
  }
};

let G, M, alive, served, e0, sel = -1, hover = -1, W = 0, H = 0, dpr = 1, wp = [], top = new Set();
let starts = new Set();
let incidents = [], impRows = null, lastSim = null, orders = {}, seedRand = 1, mapProjection = null;
const view = { z: 1, x: 0, y: 0 };
const cv = $('#map'), ctx = cv.getContext('2d');
const pulseCv = $('#pulseMap'), pulseCtx = pulseCv.getContext('2d');

/* ---------- muat data ---------- */
async function boot() {
  try {
    const [n, r] = await Promise.all(['data/nodes.csv', 'data/urutan_rute.csv'].map(u => fetch(u).then(res => { if (!res.ok) throw 0; return res.text(); })));
    init(n, r);
  } catch { $('#drop').hidden = false; }
}
async function fromFiles(files) {
  let n, r;
  for (const f of files) { const t = await f.text(); if (/node/i.test(f.name)) n = t; else if (/rute/i.test(f.name)) r = t; }
  if (n && r) { $('#drop').hidden = true; init(n, r); }
  else $('#dropmsg').textContent = 'Butuh dua file bernama nodes.csv dan urutan_rute.csv.';
}
$('#pick').onchange = e => fromFiles(e.target.files);
addEventListener('dragover', e => { e.preventDefault(); $('#drop').classList.add('over'); });
addEventListener('dragleave', () => $('#drop').classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over'); fromFiles(e.dataTransfer.files); });

function init(nt, rt) {
  const net = TJ.fromRoutes(TJ.parseCSV(nt), TJ.parseCSV(rt));
  G = TJ.build(net.nodes, net.edges);
  const first = new Set([...net.routes.values()].map(path => path[0]));
  starts = new Set([...G.nodes.keys()].filter(i => first.has(G.nodes[i].id)));
  const ones = new Uint8Array(G.n).fill(1);
  const p = TJ.paths(G, ones), cp = TJ.cutpoints(G);
  e0 = p.eff;
  M = { bc: TJ.betweenness(G, ones), cc: TJ.closeness(G, ones), deg: G.adj.map(a => a.length), str: G.strength, rute: G.nodes.map(n => n.rute), ap: cp.ap };
  fxHit.clear();
  alive = ones; served = new Uint8Array(G.n); incidents = Array(G.n).fill(null); orders = {}; impRows = null; lastSim = null; sel = -1;
  updateServed();
  initRoutes(net);
  initTrip();
  const m = G.edges.length, conn = p.comps === 1;
  $('#summary').innerHTML = [
    ['Halte', G.n], ['Ruas', m], ['Densitas', fmt(2 * m / (G.n * (G.n - 1)), 4)], ['Rata-rata degree', fmt(2 * m / G.n, 2)],
    ['Diameter', conn ? p.diam : '-'], ['Rata-rata jalur', conn ? fmt(p.avg, 2) : '-'],
    ['Articulation point', cp.ap.reduce((a, b) => a + b, 0)], ['Bridge', cp.bridges.length]
  ].map(([k, v]) => `<div><dd>${v}</dd><dt>${k}</dt></div>`).join('');
  $('#k').max = Math.max(0, Math.min(60, G.n - 2));
  renderInfo(); resize(); renderCent(); updateTop(); applyScenario();
  $('#impNote').textContent = 'Menghitung dampak tiap halte...';
  TJ.impact(G, f => $('#impNote').textContent = `Menghitung dampak tiap halte... ${Math.round(f * 100)}%`).then(r => {
    impRows = r; impSort = { k: 'eff', d: -1 }; renderImp();
  });
}

/* ---------- peta ---------- */
function vals() { return M[$('#sizeBy').value]; }
function updateTop() {
  const v = vals(); top = new Set([...v.keys()].sort((a, b) => v[b] - v[a]).slice(0, 8));
}
function fit() {
  if (!G || !W) return;
  const world = TILE_SIZE * 2 ** TILE_ZOOM;
  const points = G.nodes.map(n => {
    const lat = Math.max(-85.05112878, Math.min(85.05112878, n.lat)) * Math.PI / 180;
    const sin = Math.sin(lat);
    return [(n.lon + 180) / 360 * world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world];
  });
  const px = points.map(p => p[0]), py = points.map(p => p[1]);
  const x0 = Math.min(...px), y0 = Math.min(...py), w = Math.max(...px) - x0 || 1, h = Math.max(...py) - y0 || 1, pad = 36;
  const s = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h);
  mapProjection = { x0, y0, scale: s };
  wp = px.map((x, i) => [(x - x0) * s, (py[i] - y0) * s]);
  view.z = 1; view.x = (W - w * s) / 2; view.y = (H - h * s) / 2;
}
function resize() {
  dpr = devicePixelRatio || 1; W = cv.clientWidth; H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; fit(); draw(); drawChart();
  pulseCv.width = W * dpr; pulseCv.height = H * dpr;
}
new ResizeObserver(resize).observe(cv);
const sx = i => wp[i][0] * view.z + view.x, sy = i => wp[i][1] * view.z + view.y;

function tileImage(zoom, x, y) {
  const layer = $('#mapLayer').value, key = `${layer}/${zoom}/${x}/${y}`;
  if (mapTiles.has(key)) return mapTiles.get(key);
  const image = new Image();
  mapTiles.set(key, image);
  image.onload = draw;
  image.onerror = () => mapTiles.set(key, null);
  image.src = TILE_LAYERS[layer].url(zoom, x, y);
  return image;
}
function drawBasemap() {
  if (!mapProjection || $('#mapLayer').value === 'graph') return;
  const tileZoom = Math.min(19, TILE_ZOOM + Math.max(0, Math.ceil(Math.log2(view.z))));
  const tileScale = 2 ** (tileZoom - TILE_ZOOM), tileWorldSize = TILE_SIZE / tileScale;
  const scale = mapProjection.scale * view.z, world = TILE_SIZE * 2 ** TILE_ZOOM;
  const left = Math.max(0, mapProjection.x0 - view.x / scale), top = Math.max(0, mapProjection.y0 - view.y / scale);
  const right = Math.min(world, mapProjection.x0 + (W - view.x) / scale), bottom = Math.min(world, mapProjection.y0 + (H - view.y) / scale);
  const maxTile = 2 ** tileZoom - 1;
  for (let x = Math.max(0, Math.floor(left * tileScale / TILE_SIZE)); x <= Math.min(maxTile, Math.floor(right * tileScale / TILE_SIZE)); x++) {
    for (let y = Math.max(0, Math.floor(top * tileScale / TILE_SIZE)); y <= Math.min(maxTile, Math.floor(bottom * tileScale / TILE_SIZE)); y++) {
      const image = tileImage(tileZoom, x, y);
      if (!image || !image.complete || !image.naturalWidth) continue;
      const px = (x * tileWorldSize - mapProjection.x0) * scale + view.x;
      const py = (y * tileWorldSize - mapProjection.y0) * scale + view.y;
      ctx.drawImage(image, px, py, tileWorldSize * scale, tileWorldSize * scale);
    }
  }
}
function updateMapLayer() {
  const layer = TILE_LAYERS[$('#mapLayer').value];
  $('#mapCredit').innerHTML = layer ? layer.credit : '';
  $('#mapCredit').hidden = !layer;
}
$('#mapLayer').onchange = () => { updateMapLayer(); $('#mapOpacity').disabled = $('#mapLayer').value === 'graph'; draw(); };
$('#mapOpacity').oninput = () => { $('#mapOpacityVal').textContent = $('#mapOpacity').value + '%'; draw(); };
updateMapLayer();

function radius(i) {
  const v = vals(), mx = Math.max(...v) || 1;
  return (2 + 9 * Math.pow(Math.max(v[i], 0) / mx, .6)) * Math.min(1.5, Math.pow(view.z, .3));
}
function isStart(i) { return starts.has(i); } // halte urutan pertama suatu jalur
function updateServed() {
  served.fill(0);
  const queue = new Int32Array(G.n);
  let head = 0, tail = 0;
  for (let i = 0; i < G.n; i++) {
    if (alive[i] && isStart(i)) {
      served[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const u = queue[head++];
    for (const v of G.adj[u]) if (alive[v] && !served[v]) {
      served[v] = 1;
      queue[tail++] = v;
    }
  }
}
function label(t, x, y, bold, color = C.outline) {
  ctx.font = `${bold ? 700 : 500} 12px 'Instrument Sans',sans-serif`; ctx.lineWidth = 3; ctx.strokeStyle = '#e3efdb';
  ctx.strokeText(t, x, y); ctx.fillStyle = color; ctx.fillText(t, x, y);
}
/* badge alasan halte ditutup: ikon besar, dan nama kejadian + halte kalau ada ruang (zoom) atau halte itu memblokir bus */
function incidentBadge(c, x, y, inc, text, scale = 1) {
  const r = 13 * scale, by = y - 20 * scale;
  c.beginPath(); c.arc(x, by, r, 0, 7); c.fillStyle = '#fff'; c.fill();
  c.lineWidth = 2.5; c.strokeStyle = '#d6194f'; c.stroke();
  c.font = `${Math.round(16 * scale)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#000';
  c.fillText(inc.icon, x, by + 1);
  if (text) {
    c.font = `700 ${Math.round(13 * scale)}px 'Instrument Sans', sans-serif`; c.textAlign = 'left';
    const w = c.measureText(text).width + 14, h = 24 * scale, px = x + r + 4;
    c.fillStyle = '#d6194f'; c.beginPath(); c.roundRect(px, by - h / 2, w, h, h / 2); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#fff'; c.fillText(text, px + 7, by + 1);
  }
  c.textBaseline = 'alphabetic';
}
/* ---------- efek halte kena serang ---------- */
const fxHit = new Map(); // halte -> waktu mulai ledakan (jam rAF, ms)
const hs = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
function hitFX(i, delay = 0) { fxHit.set(i, performance.now() + delay); }
function screenFX() {
  for (const el of [$('#map'), $('#pulseMap')]) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
  const f = $('#flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
}
const FX_COL = { 'Kebakaran': '#ff6a00', 'Tawuran': '#ffd400', 'Demo': '#ff8f00', 'Event': '#c026d3', 'Kecelakaan': '#ff1744', 'Banjir': '#1e78ff' };

function drawIncidentFX(now) {
  if (!G) return;
  const c = pulseCtx, t = now / 1000, q = incScale(), nk = n => Math.max(3, Math.round(n * q));
  c.save(); c.lineCap = 'round';
  for (let i = 0; i < G.n; i++) {
    if (alive[i] || !incidents[i]) continue;
    const x = sx(i), y = sy(i);
    if (x < -80 || y < -80 || x > W + 80 || y > H + 80) continue;
    const inc = incidents[i], big = blockedOnTrip(i), zs = Math.min(1.8, Math.max(.75, Math.sqrt(view.z))) * (big ? BLOCK_SCALE * 1.4 : q);
    const t0 = fxHit.get(i), age = t0 == null ? 99999 : now - t0;
    if (age < 0) continue; // menunggu giliran ledakan berurutan
    const base = FX_COL[inc.name] || '#ff3d71';

    /* 1. ledakan saat kena: kilat, gelombang kejut, puing, emoji 💥 */
    if (age < 1500) {
      if (age < 380) {
        const a = 1 - age / 380, g = c.createRadialGradient(x, y, 0, x, y, 55 * zs);
        g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(.35, `rgba(255,190,60,${a * .85})`); g.addColorStop(1, 'rgba(255,60,40,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, 55 * zs, 0, 7); c.fill();
      }
      for (let k = 0; k < 3; k++) {
        const a = (age - k * 150) / 950;
        if (a <= 0 || a >= 1) continue;
        c.beginPath(); c.arc(x, y, 8 + a * 105 * zs, 0, 7);
        c.strokeStyle = k === 1 ? `rgba(255,255,255,${(1 - a) ** 1.4})` : base + Math.round((1 - a) ** 1.4 * 255).toString(16).padStart(2, '0');
        c.lineWidth = 1 + 6 * (1 - a); c.stroke();
      }
      const ag = age / 1000;
      for (let k = 0; k < nk(18); k++) {
        const ang = hs(i, k) * 6.283, sp = 50 + hs(i, k + 40) * 90, a = 1 - age / 1500;
        const px = x + Math.cos(ang) * sp * zs * ag, py = y + Math.sin(ang) * sp * zs * ag + 140 * ag * ag * zs;
        c.fillStyle = k % 3 === 0 ? '#fff' : k % 3 === 1 ? base : '#ffd84d'; c.globalAlpha = Math.max(0, a);
        c.beginPath(); c.arc(px, py, (2 + hs(i, k + 80) * 3) * zs * a, 0, 7); c.fill();
      }
      c.globalAlpha = 1;
      if (age < 750) {
        const a = age / 750; c.globalAlpha = 1 - a * a;
        c.font = `${Math.round(30 * zs * (.5 + 1.1 * Math.sin(Math.min(1, a * 1.3) * Math.PI * .75)))}px sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('💥', x, y); c.globalAlpha = 1;
      }
    }

    /* 2. efek hidup terus sesuai jenis kejadian (hanya halte yang menghadang bus, sisanya diam) */
    if (!big) continue;
    if (inc.name === 'Kebakaran') {
      const g = c.createRadialGradient(x, y, 0, x, y, 30 * zs), fl = .38 + .14 * Math.sin(t * 14 + i);
      g.addColorStop(0, `rgba(255,120,20,${fl})`); g.addColorStop(1, 'rgba(255,60,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, 30 * zs, 0, 7); c.fill();
      for (let k = 0; k < nk(14); k++) {
        const ph = (t * (.8 + hs(i, k) * .5) + hs(i, k + 9)) % 1;
        const px = x + (hs(i, k + 20) - .5) * 16 * zs + Math.sin(t * 7 + k) * 4 * zs * ph, py = y - ph * 40 * zs;
        c.fillStyle = ph < .75 ? `hsla(${52 - ph * 62},100%,${58 - ph * 12}%,${1 - ph * .8})` : `rgba(70,60,60,${(1 - ph) * 1.4})`;
        c.beginPath(); c.arc(px, py, ((1 - ph) * 5.5 + 1) * zs, 0, 7); c.fill();
      }
    } else if (inc.name === 'Tawuran') {
      const red = Math.floor(t * 5) % 2 === 0;
      c.beginPath(); c.arc(x, y, 13 * zs, 0, 7); c.strokeStyle = red ? 'rgba(255,23,68,.8)' : 'rgba(41,121,255,.8)'; c.lineWidth = 3; c.stroke();
      for (let k = 0; k < nk(10); k++) {
        const ph = (t * 1.5 + hs(i, k)) % 1, ang = hs(i, k + 5) * 6.283, r1 = ph * 30 * zs, r0 = Math.max(0, r1 - 7 * zs);
        c.strokeStyle = `rgba(255,${200 + k * 5},60,${1 - ph})`; c.lineWidth = 2;
        c.beginPath(); c.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0); c.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1); c.stroke();
      }
    } else if (inc.name === 'Demo') {
      for (let k = 0; k < 3; k++) {
        const ph = (t * .85 + k / 3) % 1;
        c.beginPath(); c.arc(x, y, 8 + ph * 34 * zs, 0, 7); c.strokeStyle = `rgba(255,143,0,${(1 - ph) * .9})`; c.lineWidth = 3.5 * (1 - ph) + 1; c.stroke();
      }
      for (let k = 0; k < nk(6); k++) {
        const ang = k / 6 * 6.283 + t * .6, ph = (t * 1.2 + k / 6) % 1, r = (10 + ph * 18) * zs;
        c.fillStyle = `rgba(255,70,0,${1 - ph})`; c.beginPath(); c.arc(x + Math.cos(ang) * r, y + Math.sin(ang) * r, 2.4 * zs, 0, 7); c.fill();
      }
    } else if (inc.name === 'Event') {
      for (let k = 0; k < nk(18); k++) {
        const ph = (t * .75 + hs(i, k)) % 1, ang = hs(i, k + 3) * 6.283 - 1.2;
        const px = x + Math.cos(ang) * ph * 34 * zs, py = y - 6 + Math.sin(ang) * ph * 26 * zs + ph * ph * 30 * zs;
        c.save(); c.translate(px, py); c.rotate(t * 5 + k); c.globalAlpha = 1 - ph * .85;
        c.fillStyle = `hsl(${Math.round(hs(i, k + 11) * 360)} 90% 55%)`; c.fillRect(-2.5 * zs, -1.5 * zs, 5 * zs, 3 * zs); c.restore();
      }
    } else if (inc.name === 'Kecelakaan') {
      const red = Math.floor(t * 4) % 2 === 0, col = red ? '255,23,68' : '41,121,255';
      const g = c.createRadialGradient(x, y, 0, x, y, 30 * zs);
      g.addColorStop(0, `rgba(${col},.65)`); g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g; c.beginPath(); c.arc(x, y, 30 * zs, 0, 7); c.fill();
      c.setLineDash([6, 5]); c.lineDashOffset = -t * 24; c.beginPath(); c.arc(x, y, 16 * zs, 0, 7);
      c.strokeStyle = '#ffb300'; c.lineWidth = 3; c.stroke(); c.setLineDash([]);
    } else if (inc.name === 'Banjir') {
      c.fillStyle = 'rgba(30,120,255,.26)'; c.beginPath(); c.ellipse(x, y + 3, 20 * zs, 8 * zs, 0, 0, 7); c.fill();
      for (let k = 0; k < 3; k++) {
        const ph = (t * .7 + k / 3) % 1, rx = 6 + ph * 34 * zs;
        c.beginPath(); c.ellipse(x, y + 3, rx, rx * .38, 0, 0, 7); c.strokeStyle = `rgba(20,110,255,${(1 - ph) * .95})`; c.lineWidth = 2.5; c.stroke();
      }
      c.strokeStyle = 'rgba(60,140,255,.85)'; c.lineWidth = 1.6;
      for (let k = 0; k < nk(9); k++) {
        const ph = (t * 1.7 + hs(i, k)) % 1, px = x + (hs(i, k + 7) - .5) * 34 * zs, py = y - 30 * zs + ph * 34 * zs;
        c.beginPath(); c.moveTo(px, py); c.lineTo(px - 1.5, py + 6 * zs); c.stroke();
      }
    }
  }
  c.restore();
}
/* skala ikon, label, dan efek halte ditutup (guncangan dan kilat layar tidak ikut diskala) */
const ICON_SCALE = 0.4;
const BLOCK_SCALE = 0.9; // halte yang memblokir bus dibuat sedikit lebih besar supaya tetap kelihatan
const incScale = () => ICON_SCALE;
const blockedOnTrip = i => !!(trip && trip.dropped.some(d => d[d.length - 1] === i));
function draw() {
  if (!G || !wp.length) return;
  const incQ = incScale();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  ctx.globalAlpha = $('#mapOpacity').value / 100;
  drawBasemap();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = C.edge; ctx.lineCap = 'round';
  const zf = Math.min(1.6, Math.sqrt(view.z));
  for (const e of G.edges) {
    if (!alive[e.a] || !alive[e.b]) continue;
    ctx.strokeStyle = served[e.a] ? C.edge : C.unserved;
    ctx.lineWidth = (0.7 + 0.5 * e.w) * zf; ctx.beginPath(); ctx.moveTo(sx(e.a), sy(e.a)); ctx.lineTo(sx(e.b), sy(e.b)); ctx.stroke();
  }
  const order = [...G.nodes.keys()].sort((a, b) => radius(b) - radius(a));
  for (const i of order) {
    const x = sx(i), y = sy(i);
    if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    if (!alive[i]) {
      const d = 2.5 + 3.5 * incQ;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 + 4 * incQ; ctx.beginPath();
      ctx.moveTo(x - d, y - d); ctx.lineTo(x + d, y + d); ctx.moveTo(x + d, y - d); ctx.lineTo(x - d, y + d); ctx.stroke();
      ctx.strokeStyle = '#d6194f'; ctx.lineWidth = 1.2 + 2.3 * incQ; ctx.beginPath();
      ctx.moveTo(x - d, y - d); ctx.lineTo(x + d, y + d); ctx.moveTo(x + d, y - d); ctx.lineTo(x - d, y + d); ctx.stroke();
      if (incidents[i]) {
        const full = blockedOnTrip(i) || view.z >= 3;
        incidentBadge(ctx, x, y, incidents[i], full ? `${incidents[i].name} · ${G.nodes[i].id}` : null, full ? Math.max(.75, incQ) : incQ);
      }
      continue;
    }
    if (i === sel) { ctx.beginPath(); ctx.arc(x, y, radius(i) + 6, 0, 7); ctx.fillStyle = C.yellow; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, radius(i), 0, 7);
    ctx.fillStyle = !served[i] ? C.unserved : isStart(i) ? C.terminal : C.stop; ctx.fill();
    if (M.ap[i]) { ctx.lineWidth = 2.5; ctx.strokeStyle = C.pink; ctx.stroke(); }
    else if (top.has(i) || i === sel) { ctx.lineWidth = 2; ctx.strokeStyle = C.outline; ctx.stroke(); }
  }
  for (const i of G.nodes.keys()) if (alive[i] && isStart(i))
    label(`🚌 ${G.nodes[i].id}`, sx(i) + radius(i) + 3, sy(i) + 4, true, C.terminal);
  for (const i of top) if (alive[i] && served[i] && !isStart(i)) label(G.nodes[i].id, sx(i) + radius(i) + 3, sy(i) + 4, true);
  for (const i of [sel, hover]) if (i >= 0 && !top.has(i) && served[i] && !isStart(i)) label(G.nodes[i].id, sx(i) + radius(i) + 4, sy(i) + 4, true);
}
function drawTerminalPulse(now) {
  tripTick(now);
  pulseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  pulseCtx.clearRect(0, 0, W, H);
  if (G) {
    for (let i = 0; i < G.n; i++) {
      if (!alive[i] || !isStart(i)) continue;
      const x = sx(i), y = sy(i);
      if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;

      const phase = ((now / 1700 + i * .173) % 1 + 1) % 1;
      const base = radius(i);
      const ring = base + 2.5 + phase * 12.5;
      pulseCtx.beginPath();
      pulseCtx.arc(x, y, ring, 0, Math.PI * 2);
      pulseCtx.strokeStyle = `rgba(255, 23, 68, ${.41 * (1 - phase)})`;
      pulseCtx.lineWidth = Math.max(.5, 1.25 * (1 - phase));
      pulseCtx.shadowColor = 'rgba(255, 23, 68, .4)';
      pulseCtx.shadowBlur = 6 * (1 - phase);
      pulseCtx.stroke();
      pulseCtx.shadowBlur = 0;
    }
  }
  drawIncidentFX(now);
  drawRoute(now);
  drawTrip(now);
  requestAnimationFrame(drawTerminalPulse);
}

/* ---------- simulasi jalur ---------- */
const STEP_MS = 350; // lama bus pindah dari satu halte ke halte berikutnya
let routes = new Map(), sim = null;

function initRoutes({ routes: named, missing }) {
  const idx = new Map(G.nodes.map((n, i) => [n.id, i]));
  routes = new Map([...named].map(([k, path]) => [k, path.map(name => idx.get(name))]));
  const names = [...routes.keys()].sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  $('#route').innerHTML = names.map(k => `<option value="${esc(k)}">Jalur ${esc(k)} · ${esc(G.nodes[routes.get(k)[0]].id)}</option>`).join('');
  $('#route').disabled = $('#simRun').disabled = !names.length;
  resetSim(missing.length ? `Tanpa koordinat di nodes.csv (dilewati): ${missing.join(', ')}` : 'Pilih jalur lalu tekan Run.');
}
function resetSim(message) {
  sim = null;
  $('#simRun').textContent = 'Run'; $('#simRun').classList.remove('stop');
  $('#simBar').style.width = '0';
  $('#simStatus').textContent = message;
}
function startSim() {
  if (trip) stopTrip();
  const name = $('#route').value, path = routes.get(name);
  if (!path) return;
  if (!alive[path[0]]) { resetSim(`Tidak bisa berangkat, ${G.nodes[path[0]].id} ditutup.`); return; }
  sim = { name, path, start: null, step: -1, done: false };
  $('#simRun').textContent = 'Stop'; $('#simRun').classList.add('stop');
  /* tampilkan seluruh jalur di tengah peta */
  fit(); draw();
}
$('#simForm').onsubmit = e => { e.preventDefault(); if (sim && !sim.done) resetSim('Simulasi dihentikan.'); else startSim(); };
$('#route').onchange = () => resetSim('Tekan Run untuk mulai.');

function finishSim(message) {
  sim.done = true;
  $('#simRun').textContent = 'Run'; $('#simRun').classList.remove('stop');
  $('#simStatus').textContent = message;
}
function drawRoute(now) {
  if (!sim) return;
  const { path } = sim, last = path.length - 1;
  if (sim.start === null) sim.start = now;
  let t = Math.min(last, Math.max(0, (now - sim.start) / STEP_MS));
  if (sim.done) t = sim.stopAt;
  else {
    /* bus berhenti di halte terakhir sebelum halte yang ditutup */
    const blocked = path.findIndex((u, k) => k >= Math.floor(t) && k <= Math.ceil(t) && !alive[u]);
    if (blocked >= 0) {
      t = Math.max(0, blocked - 1); sim.stopAt = t;
      finishSim(`Terhenti, ${G.nodes[path[blocked]].id} ditutup.`);
    }
  }
  const k = Math.floor(t), f = t - k, next = Math.min(last, k + 1);
  const x = sx(path[k]) + (sx(path[next]) - sx(path[k])) * f, y = sy(path[k]) + (sy(path[next]) - sy(path[k])) * f;
  const c = pulseCtx;
  c.lineCap = c.lineJoin = 'round';
  const line = (upTo, style, width) => {
    c.beginPath(); c.moveTo(sx(path[0]), sy(path[0]));
    for (let i = 1; i <= upTo; i++) c.lineTo(sx(path[i]), sy(path[i]));
    if (upTo === k && f) c.lineTo(x, y);
    c.strokeStyle = style; c.lineWidth = width; c.stroke();
  };
  line(last, 'rgba(255, 145, 0, .4)', 5);
  line(k, '#fff', 8);
  line(k, '#ff7a00', 5);
  for (let i = 0; i <= k; i++) {
    c.beginPath(); c.arc(sx(path[i]), sy(path[i]), 3.5, 0, Math.PI * 2);
    c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#b34700'; c.lineWidth = 1.5; c.stroke();
  }
  c.beginPath(); c.arc(x, y, 12, 0, Math.PI * 2);
  c.fillStyle = '#ff7a00'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.stroke();
  c.font = "13px 'Instrument Sans', sans-serif"; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = '#fff'; c.fillText('🚌', x, y + 1);
  const near = G.nodes[path[Math.round(t)]].id;
  c.font = "700 12px 'Instrument Sans', sans-serif"; c.textAlign = 'left';
  const w = c.measureText(near).width;
  c.fillStyle = 'rgba(39, 17, 72, .92)'; c.fillRect(x + 16, y - 11, w + 12, 22);
  c.fillStyle = '#fff'; c.fillText(near, x + 22, y);
  c.textBaseline = 'alphabetic';

  if (sim.done) return;
  $('#simBar').style.width = (t / last * 100).toFixed(1) + '%';
  if (k !== sim.step) {
    sim.step = k;
    $('#simStatus').innerHTML = `Halte ${k + 1} dari ${path.length}: <b>${esc(G.nodes[path[k]].id)}</b>`;
  }
  if (t >= last) { sim.stopAt = last; finishSim(`Selesai, jalur ${sim.name} melewati ${path.length} halte.`); }
}
function pick(mx, my) {
  let b = -1, bd = 1e9;
  for (let i = 0; i < G.n; i++) {
    const d = Math.hypot(sx(i) - mx, sy(i) - my);
    if (d < bd && d <= Math.max(radius(i) + 4, 8)) { bd = d; b = i; }
  } return b;
}
let drag = null;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; });
cv.addEventListener('pointermove', e => {
  if (!G) return;
  const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved && $('#follow').checked && trip && ['drive', 'retreat'].includes(trip.phase)) $('#follow').checked = false; // geser manual = lepas kamera dari bus
    if (drag.moved) { view.x = drag.vx + dx; view.y = drag.vy + dy; draw(); return; }
  }
  const h = pick(mx, my), tip = $('#tip');
  if (h !== hover) { hover = h; draw(); }
  if (h >= 0) {
    tip.style.display = 'block'; tip.style.left = Math.min(mx + 14, W - 200) + 'px'; tip.style.top = (my + 14) + 'px';
    tip.innerHTML = `<b>${esc(G.nodes[h].id)}</b><br>rute ${esc(G.nodes[h].ruteStr || '-')}<br>betweenness ${fmt(M.bc[h])}${incidents[h] ? `<br>${incidents[h].icon} ${esc(incidents[h].name)}` : ''}${alive[h] && !served[h] ? '<br>tidak ada layanan' : ''}`;
  } else tip.style.display = 'none';
});
cv.addEventListener('pointerup', e => {
  const wasClick = drag && !drag.moved; drag = null;
  if (!wasClick) return;
  const r = cv.getBoundingClientRect(), i = pick(e.clientX - r.left, e.clientY - r.top);
  if (i < 0) return;
  if (e.shiftKey) { toggle(i); } else select(i);
});
cv.addEventListener('pointerleave', () => { hover = -1; $('#tip').style.display = 'none'; draw(); });
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const z = Math.min(12, Math.max(.6, view.z * (e.deltaY < 0 ? 1.18 : 1 / 1.18))), f = z / view.z;
  view.x = mx - (mx - view.x) * f; view.y = my - (my - view.y) * f; view.z = z; draw();
}, { passive: false });
$('#fit').onclick = () => { fit(); draw(); };
$('#sizeBy').onchange = () => { updateTop(); draw(); };

/* ---------- pilih / tutup halte ---------- */
function select(i, center) {
  sel = i; if (center) { view.z = Math.max(view.z, 2.6); view.x = W / 2 - wp[i][0] * view.z; view.y = H / 2 - wp[i][1] * view.z; }
  renderInfo(); draw();
}
function toggle(i) {
  alive[i] = alive[i] ? 0 : 1;
  incidents[i] = alive[i] ? null : INCIDENTS[Math.floor(Math.random() * INCIDENTS.length)];
  if (alive[i]) fxHit.delete(i); else { hitFX(i); screenFX(); }
  $('#mode').value = 'manual'; $('#k').value = G.n - alive.reduce((a, b) => a + b, 0);
  $('#k').disabled = true; $('#runAttack').disabled = true;
  stats(); renderInfo(); draw();
}
function renderInfo() {
  const el = $('#info');
  if (sel < 0) { el.innerHTML = '<h2>Halte dipilih</h2><p class="muted">Klik halte di peta atau baris di tabel.</p>'; return; }
  const n = G.nodes[sel], rank = [...M.bc].filter(x => x > M.bc[sel]).length + 1;
  el.innerHTML = `<h2>${esc(n.id)}</h2>
  <dl><dt>Rute</dt><dd>${esc(n.ruteStr || n.rute)}</dd><dt>Degree</dt><dd>${M.deg[sel]}</dd><dt>Strength</dt><dd>${M.str[sel]}</dd>
  <dt>Betweenness</dt><dd>${fmt(M.bc[sel])} (peringkat ${rank})</dd><dt>Closeness</dt><dd>${fmt(M.cc[sel])}</dd>
  <dt>Tetangga</dt><dd>${G.adj[sel].map(j => esc(G.nodes[j].id)).join(', ') || '-'}</dd></dl>
  ${M.ap[sel] ? '<p><span class="chip">articulation point</span></p>' : ''}
  <div class="row" style="margin-bottom:8px"><button class="btn g" id="setFrom">Jadikan asal</button><button class="btn g" id="setTo">Jadikan tujuan</button></div>
  <button class="btn ${alive[sel] ? 'p' : 'g'}" id="tg">${alive[sel] ? 'Tutup halte ini' : 'Buka kembali'}</button>`;
  $('#tg').onclick = () => toggle(sel);
  $('#setFrom').onclick = () => { $('#tripFrom').value = n.id; openTrip(true); };
  $('#setTo').onclick = () => { $('#tripTo').value = n.id; openTrip(true); };
}

/* ---------- skenario ---------- */
function orderFor(mode) {
  if (mode === 'rand') { if (!orders.rand) { const r = []; const a = [...G.nodes.keys()]; for (let i = 0; i < 60 && i < a.length; i++) { const j = i + Math.floor(Math.random() * (a.length - i)); [a[i], a[j]] = [a[j], a[i]]; } orders.rand = a.slice(0, 60); } return orders.rand; }
  if (!orders[mode]) orders[mode] = TJ.attackOrder(G, mode === 'deg' ? 'degree' : 'betweenness', 60);
  return orders[mode];
}
function applyScenario() {
  const mode = $('#mode').value, max = +$('#k').max;
  const k = Math.max(0, Math.min(max, Number.isFinite(+$('#k').value) ? Math.floor(+$('#k').value) : 0));
  $('#k').value = k;
  if (mode !== 'manual') {
    const wasClosed = alive.map(v => !v);
    alive.fill(1); orderFor(mode).slice(0, k).forEach(i => alive[i] = 0);
    const fresh = [];
    for (let i = 0; i < G.n; i++) {
      if (alive[i]) { incidents[i] = null; fxHit.delete(i); }
      else if (!wasClosed[i] || !incidents[i]) { incidents[i] = INCIDENTS[Math.floor(Math.random() * INCIDENTS.length)]; fresh.push(i); }
    }
    fresh.forEach((i, n) => hitFX(i, n * Math.min(70, 1800 / fresh.length)));
    if (fresh.length) screenFX();
  }
  stats(); renderInfo(); draw();
}
function stats() {
  updateServed();
  const p = TJ.paths(G, alive), na = p.n, lcc = p.lcc / G.n, eff = e0 ? p.eff / e0 : 0;
  $('#vAlive').textContent = `${na} dari ${G.n}`; $('#mAlive').style.width = (na / G.n * 100).toFixed(1) + '%';
  $('#vLcc').textContent = pct(lcc); $('#mLcc').style.width = (lcc * 100).toFixed(1) + '%';
  $('#vEff').textContent = pct(eff); $('#mEff').style.width = (eff * 100).toFixed(1) + '%';
  $('#vComp').textContent = p.comps > 1 ? `Jaringan pecah jadi ${p.comps} bagian terpisah.` : (na === G.n ? 'Jaringan utuh.' : 'Jaringan masih satu bagian.');
}
$('#reroll').onclick = () => {
  delete orders.rand; $('#mode').value = 'rand'; $('#k').disabled = false; $('#runAttack').disabled = false; applyScenario();
};

/* ---------- tabel ---------- */
$$('.tabs button').forEach(b => b.onclick = () => {
  $$('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  $$('.pane').forEach(p => p.hidden = p.id !== 'p-' + b.dataset.t);
  if (b.dataset.t === 'sim') drawChart();
});
$('#analysisDrawer').addEventListener('toggle', () => {
  const open = $('#analysisDrawer').open;
  $('#drawerToggle').setAttribute('aria-expanded', open);
  $('#drawerLabel').textContent = open ? 'Sembunyikan analisis jaringan' : 'Tampilkan analisis jaringan';
  if (open && !$('#p-sim').hidden) requestAnimationFrame(drawChart);
});
function table(el, cols, rows, sort, onSort, rowFn) {
  el.innerHTML = `<thead><tr>${cols.map(c => `<th data-k="${c[0]}" class="${sort && sort.k === c[0] ? 'on' : ''}">${c[1]}${sort && sort.k === c[0] ? (sort.d < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map(rowFn).join('')}</tbody>`;
  if (onSort) el.querySelectorAll('th').forEach(th => th.onclick = () => onSort(th.dataset.k));
  el.querySelectorAll('tr[data-i]').forEach(tr => tr.onclick = () => select(+tr.dataset.i, true));
}
$('#runAttack').onclick = applyScenario;
$('#mode').onchange = () => {
  const manual = $('#mode').value === 'manual';
  $('#k').disabled = manual; $('#runAttack').disabled = manual;
};
let centSort = { k: 'bc', d: -1 };
function renderCent() {
  const q = $('#q').value.trim().toLowerCase();
  const rows = G.nodes.map((n, i) => ({ i, name: n.id, deg: M.deg[i], str: M.str[i], rute: n.rute, bc: M.bc[i], cc: M.cc[i], ap: M.ap[i] })).filter(r => r.name.toLowerCase().includes(q));
  rows.sort((a, b) => (typeof a[centSort.k] === 'string' ? a.name.localeCompare(b.name) : a[centSort.k] - b[centSort.k]) * centSort.d);
  const mx = Math.max(...M.bc) || 1;
  table($('#tCent'), [['name', 'Halte'], ['deg', 'Degree'], ['str', 'Strength'], ['rute', 'Rute'], ['bc', 'Betweenness'], ['cc', 'Closeness'], ['ap', 'Articulation']], rows, centSort,
    k => { centSort = { k, d: centSort.k === k ? -centSort.d : (k === 'name' ? 1 : -1) }; renderCent(); },
    r => `<tr data-i="${r.i}"><td>${esc(r.name)}</td><td>${r.deg}</td><td>${r.str}</td><td>${r.rute}</td><td><span class="b" style="width:${Math.round(r.bc / mx * 60)}px"></span>${fmt(r.bc)}</td><td>${fmt(r.cc)}</td><td>${r.ap ? '<span class="chip">ya</span>' : ''}</td>`);
}
$('#q').oninput = renderCent;
$('#reset').onclick = () => { $('#k').value = 0; $('#mode').value = 'bc'; $('#k').disabled = false; $('#runAttack').disabled = false; applyScenario(); };
let impSort = { k: 'eff', d: -1 };
function renderImp() {
  if (!impRows) return;
  $('#impNote').textContent = 'Klik judul kolom untuk mengurutkan, klik baris untuk melihatnya di peta.';
  const rows = [...impRows].sort((a, b) => (impSort.k === 'name' ? a.name.localeCompare(b.name) : a[impSort.k] - b[impSort.k]) * impSort.d), mx = Math.max(...impRows.map(r => r.eff)) || 1;
  table($('#tImp'), [['name', 'Halte'], ['deg', 'Degree'], ['rute', 'Rute'], ['lcc', 'Turun LCC'], ['eff', 'Turun efisiensi']], rows, impSort,
    k => { impSort = { k, d: impSort.k === k ? -impSort.d : (k === 'name' ? 1 : -1) }; renderImp(); },
    r => `<tr data-i="${r.i}"><td>${esc(r.name)}</td><td>${r.deg}</td><td>${r.rute}</td><td>${pct(r.lcc)}</td><td><span class="b" style="width:${Math.round(r.eff / mx * 60)}px"></span>${fmt(r.eff * 100, 2)}%</td></tr>`);
  const keyNodes = [...impRows].sort((a, b) => b.eff - a.eff).slice(0, 10);
  table($('#tKey'), [['name', 'Node kunci'], ['eff', 'Penurunan efisiensi']], keyNodes, null, null,
    r => `<tr data-i="${r.i}"><td>${esc(r.name)}</td><td>${pct(r.eff)}</td></tr>`);
}

/* ---------- simulasi ---------- */
$('#run').onclick = async () => {
  const k = Math.min(Math.max(5, +$('#sK').value | 0), G.n - 2), u = Math.max(1, +$('#sU').value | 0), s = +$('#sS').value | 0;
  $('#run').disabled = true;
  lastSim = await TJ.simulate(G, k, u, s, t => $('#simNote').textContent = 'Menjalankan: ' + t);
  lastSim.k = k; $('#run').disabled = false; $('#dlSim').disabled = false;
  $('#simNote').textContent = `Selesai: ${u} ulangan acak, seed ${s}.`;
  drawChart(); renderSimTable();
};
$$('input[name=met]').forEach(r => r.onchange = drawChart);
const SC = [['acak', 'Acak (rata-rata)', C.grey], ['betweenness', 'Serang betweenness', C.pink], ['degree', 'Serang degree', '#d9ae00']];
function drawChart() {
  const c = $('#chart'); if (!c || !lastSim || c.offsetParent === null) return;
  const d = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; c.width = w * d; c.height = h * d;
  const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
  const met = document.querySelector('input[name=met]:checked').value, k = lastSim.k, L = 46, R = 130, T = 12, B = 34;
  const X = i => L + (w - L - R) * i / k, Y = v => T + (h - T - B) * (1 - v);
  x.font = "12px 'Instrument Sans',sans-serif"; x.fillStyle = C.grey; x.strokeStyle = '#dbe9d5'; x.lineWidth = 1;
  for (let v = 0; v <= 1.001; v += .25) { x.beginPath(); x.moveTo(L, Y(v)); x.lineTo(w - R, Y(v)); x.stroke(); x.textAlign = 'right'; x.fillText(Math.round(v * 100) + '%', L - 6, Y(v) + 4); }
  x.textAlign = 'center'; for (let i = 0; i <= k; i += k > 40 ? 10 : 5) x.fillText(i, X(i), h - 16);
  x.fillText('jumlah halte dihapus', (L + w - R) / 2, h - 2);
  for (const [key, name, col] of SC) {
    const pts = lastSim[key]; x.strokeStyle = col; x.lineWidth = key === 'acak' ? 2 : 3; x.lineJoin = 'round'; x.beginPath();
    pts.forEach((p, i) => i ? x.lineTo(X(i), Y(p[met])) : x.moveTo(X(i), Y(p[met]))); x.stroke();
    x.fillStyle = col === '#d9ae00' ? '#9a7b00' : col === C.grey ? '#5d7a69' : col; x.textAlign = 'left'; x.fillText(name, w - R + 8, Y(pts[k][met]) + 4);
  }
}
function renderSimTable() {
  const k = lastSim.k, steps = [...new Set([5, 10, 20, k].filter(s => s <= k))];
  const rows = SC.flatMap(([key, name]) => steps.map(s => ({ name, s, lcc: lastSim[key][s].lcc, eff: lastSim[key][s].eff })));
  table($('#tSim'), [['name', 'Skenario'], ['s', 'Halte dihapus'], ['lcc', 'LCC'], ['eff', 'Efisiensi']], rows, null, null,
    r => `<tr><td>${r.name}</td><td>${r.s}</td><td>${pct(r.lcc)}</td><td>${pct(r.eff)}</td></tr>`);
}

/* ---------- unduh CSV ---------- */
$$('[data-csv]').forEach(b => b.onclick = () => {
  let rows;
  if (b.dataset.csv === 'cent') rows = [['halte', 'degree', 'strength', 'jumlah_rute', 'betweenness', 'closeness', 'articulation_point'], ...G.nodes.map((n, i) => [n.id, M.deg[i], M.str[i], n.rute, M.bc[i], M.cc[i], !!M.ap[i]])];
  else if (b.dataset.csv === 'imp') rows = impRows && [['halte', 'degree', 'jumlah_rute', 'turun_lcc', 'turun_efisiensi'], ...impRows.map(r => [r.name, r.deg, r.rute, r.lcc, r.eff])];
  else rows = lastSim && [['skenario', 'langkah', 'lcc', 'efisiensi'], ...SC.flatMap(([k]) => lastSim[k].map((p, i) => [k, i, p.lcc, p.eff]))];
  if (!rows) return;
  const csv = rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = b.dataset.csv + '.csv'; a.click();
});


/* ---------- perjalanan A ke B: Dijkstra, reroute saat halte kena serang ---------- */
const FOLLOW_Z = 5; // zoom kamera saat mengikuti bus (1 = seluruh jaringan)
let trip = null;
const rcol = (ri, a = 1) => ri == null || ri < 0 ? `rgba(120,120,120,${a})` : `hsl(${Math.round((ri * 137.508) % 360)} 80% 46% / ${a})`;
const rname = ri => G.routeNames[ri] ?? '-';
const nm = i => G.nodes[i].id;
const stopIndex = name => G.nodes.findIndex(n => n.id.toLowerCase() === String(name).trim().toLowerCase());
const rchip = ri => `<span class="rt" style="background:${rcol(ri)}">${esc(rname(ri))}</span>`;

function initTrip() {
  $('#stopList').innerHTML = G.nodes.map(n => `<option value="${esc(n.id)}"></option>`).join('');
  stopTrip();
  $('#tripFrom').value = $('#tripTo').value = '';
}
function openTrip(open) {
  $('#tripBox').hidden = !open; $('#tripToggle').setAttribute('aria-expanded', open); $('#simPanel').classList.toggle('open', open);
}
function tripMsg(html) { $('#tripStatus').innerHTML = html; }
function logTrip(html, cls = '') {
  const li = document.createElement('li'); li.className = cls; li.innerHTML = html;
  $('#tripLog').appendChild(li); li.scrollIntoView({ block: 'nearest' });
}
function stopTrip() {
  trip = null; $('#tripLog').innerHTML = ''; $('#tripHit').disabled = true;
  tripMsg('Pilih dua halte, atau klik halte di peta lalu "Jadikan asal / tujuan".');
}
function legsOf(pl) {
  const legs = [];
  for (let i = 0; i < pl.nodes.length - 1; i++) {
    const r = pl.segR[i], l = legs[legs.length - 1];
    if (l && l.r === r) { l.to = pl.nodes[i + 1]; l.n++; } else legs.push({ r, from: pl.nodes[i], to: pl.nodes[i + 1], n: 1 });
  }
  return legs;
}
const legText = legs => legs.map(l => `${rchip(l.r)} ${esc(nm(l.from))} → ${esc(nm(l.to))} <span class="muted">(${l.n} ruas)</span>`).join('<br>');

function startTrip() {
  if (!G) return;
  openTrip(true);
  const a = stopIndex($('#tripFrom').value), b = stopIndex($('#tripTo').value);
  if (a < 0 || b < 0) return tripMsg('Pilih halte asal dan tujuan dari daftar nama halte.');
  if (a === b) return tripMsg('Halte asal dan tujuan sama.');
  if (!alive[a]) return tripMsg(`Halte asal <b>${esc(nm(a))}</b> sedang ditutup.`);
  if (!alive[b]) return tripMsg(`Halte tujuan <b>${esc(nm(b))}</b> sedang ditutup.`);
  resetSim('Pilih jalur lalu tekan Run.');
  $('#tripLog').innerHTML = '';
  trip = { from: a, to: b, plan: null, phase: '', i: 0, f: 0, trail: [{ u: a, r: null }],
    dropped: [], hits: 0, reroutes: 0, meters: 0, last: null, zoomed: false, warned: false, exT: 0, exDur: 0, failSet: null };
  const pl = TJ.plan(G, a, b, alive, -1);
  if (!pl.ok) { failTrip(a, pl.order, `Tidak ada jalur dari <b>${esc(nm(a))}</b> ke <b>${esc(nm(b))}</b>.`); return; }
  if (!$('#follow').checked) { fit(); draw(); }
  beginPlan(pl, 'Rute awal (Dijkstra)');
}
function beginPlan(pl, title) {
  const t = trip;
  t.plan = pl; t.i = 0; t.f = 0; t.warned = false;
  pl.dur = pl.nodes.slice(0, -1).map((u, i) => Math.min(1700, Math.max(450, G.emap.get(u * G.n + pl.nodes[i + 1]).d * 1.4)));
  logTrip(`<b>${title}</b><br>${fmt(pl.meters / 1000, 1)} km, ${pl.nodes.length} halte, ${pl.transfers} kali ganti bus<br>${legText(legsOf(pl))}`, t.reroutes ? 'ok' : '');
  $('#tripHit').disabled = false;
  if ($('#exAnim').checked && pl.order.length > 1) {
    t.phase = 'explore'; t.exT = 0; t.exDur = Math.min(t.reroutes ? 1200 : 1900, Math.max(700, pl.order.length * 14));
    fit(); draw();
    tripMsg(`Dijkstra menjelajah halte dari yang terdekat (${pl.order.length} halte diproses)...`);
  } else enterDrive();
}
function enterDrive() { trip.phase = 'drive'; trip.zoomed = false; progressMsg(); }
function progressMsg() {
  const t = trip, p = t.plan.nodes, k = t.i;
  tripMsg(`${rchip(t.plan.segR[k])} menuju <b>${esc(nm(p[k + 1]))}</b>, halte ${k + 1} dari ${p.length - 1}`);
}
function failTrip(cur, reachable, msg) {
  const t = trip;
  t.phase = 'fail'; t.failSet = reachable; t.plan = { nodes: [cur], segR: [], dur: [] }; t.i = 0; t.f = 0;
  $('#tripHit').disabled = true;
  tripMsg(`🚫 ${msg}`);
  logTrip(`🚫 ${msg}<br><span class="muted">Tidak ada alternatif. Hanya ${reachable.length} halte yang masih terjangkau dari ${esc(nm(cur))} (ungu di peta).</span>`, 'warn');
  fit(); draw();
}
function arrive() {
  const t = trip;
  t.phase = 'done'; $('#tripHit').disabled = true;
  const msg = `Sampai di <b>${esc(nm(t.to))}</b>. Total ${fmt(t.meters / 1000, 1)} km, ${t.hits} halte kena serang, ${t.reroutes} kali ganti rencana.`;
  tripMsg('🏁 ' + msg); logTrip('🏁 ' + msg, 'ok');
}
function reroute(i, bad) {
  const t = trip, p = t.plan.nodes, cur = p[i], blocked = p[bad];
  const arrivedBy = i > 0 ? t.plan.segR[i - 1] : null, inc = incidents[blocked];
  t.dropped.push(p.slice(i, bad + 1)); t.hits++;
  logTrip(`⚠️ <b>${esc(nm(blocked))}</b> ditutup${inc ? ` (${inc.icon} ${esc(inc.name)})` : ''}. Hitung ulang dari <b>${esc(nm(cur))}</b>.`, 'warn');
  if (!alive[t.to]) return failTrip(cur, [cur], `Halte tujuan <b>${esc(nm(t.to))}</b> ikut ditutup.`);
  const pl = TJ.plan(G, cur, t.to, alive, arrivedBy);
  if (!pl.ok) return failTrip(cur, pl.order, `Tidak ada jalur dari <b>${esc(nm(cur))}</b> ke <b>${esc(nm(t.to))}</b>.`);
  t.reroutes++;
  const first = pl.segR[0];
  beginPlan(pl, `Rute pengganti #${t.reroutes}${arrivedBy != null && first !== arrivedBy ? `: ganti bus ${esc(rname(arrivedBy))} → ${esc(rname(first))} di ${esc(nm(cur))}` : ''}`);
}
function hitAhead() {
  const t = trip;
  if (!t || !t.plan || !['drive', 'explore'].includes(t.phase)) return;
  const p = t.plan.nodes, pick2 = from => { const c = []; for (let j = from; j < p.length - 1; j++) if (alive[p[j]]) c.push(j); return c; };
  const c = pick2(t.i + 2).length ? pick2(t.i + 2) : pick2(t.i + 1);
  if (!c.length) return tripMsg('Tidak ada halte di depan yang bisa diserang.');
  toggle(p[c[Math.floor(Math.random() * c.length)]]);
}

function tripTick(now) {
  const t = trip;
  if (!t || !t.plan) return;
  const dt = t.last == null ? 0 : Math.min(64, now - t.last); t.last = now;
  if (t.phase === 'explore') { t.exT += dt; if (t.exT >= t.exDur) enterDrive(); return; }
  if (t.phase !== 'drive' && t.phase !== 'retreat') return;
  const p = t.plan.nodes, last = p.length - 1;
  const firstDead = k => { for (let j = k; j <= last; j++) if (!alive[p[j]]) return j; return -1; };
  if (t.phase === 'drive') {
    if (t.f === 0) {
      const bad = firstDead(t.i + 1);
      if (bad >= 0) { reroute(t.i, bad); return; }
    } else if (!alive[p[t.i + 1]]) {
      t.phase = 'retreat'; t.hits++;
      const msg = `<b>${esc(nm(p[t.i + 1]))}</b> ditutup saat bus di tengah ruas, bus putar balik ke ${esc(nm(p[t.i]))}.`;
      tripMsg('⚠️ ' + msg); logTrip('⚠️ ' + msg, 'warn');
      return;
    } else if (!t.warned) {
      const bad = firstDead(t.i + 2);
      if (bad >= 0) { t.warned = true; tripMsg(`⚠️ <b>${esc(nm(p[bad]))}</b> di depan ditutup. Ganti rencana di halte ${esc(nm(p[t.i + 1]))}.`); }
    }
    t.f += dt / t.plan.dur[t.i];
    if (t.f >= 1) {
      t.meters += G.emap.get(p[t.i] * G.n + p[t.i + 1]).d;
      t.i++; t.f = 0; t.trail.push({ u: p[t.i], r: t.plan.segR[t.i - 1] });
      if (t.i >= last) arrive(); else if (!t.warned) progressMsg();
    }
  } else {
    t.f -= dt / t.plan.dur[t.i];
    if (t.f <= 0) { t.f = 0; t.phase = 'drive'; t.hits--; reroute(t.i, t.i + 1); } // hits dihitung ulang di reroute()
  }
  tripCamera();
}
function tripCamera() {
  const t = trip;
  if (!$('#follow').checked || (t.phase !== 'drive' && t.phase !== 'retreat')) return;
  const p = t.plan.nodes, u = p[t.i], v = p[Math.min(p.length - 1, t.i + 1)];
  const bx = wp[u][0] + (wp[v][0] - wp[u][0]) * t.f, by = wp[u][1] + (wp[v][1] - wp[u][1]) * t.f;
  if (!t.zoomed) {
    if (view.z >= FOLLOW_Z) t.zoomed = true;
    else { view.z += (FOLLOW_Z - view.z) * .12; if (FOLLOW_Z - view.z < .05) { view.z = FOLLOW_Z; t.zoomed = true; } }
  }
  view.x += (W / 2 - bx * view.z - view.x) * .18;
  view.y += (H / 2 - by * view.z - view.y) * .18;
  draw();
}

function drawTrip(now) {
  const t = trip;
  if (!t || !t.plan) return;
  const c = pulseCtx, p = t.plan.nodes, last = p.length - 1, R = t.plan.segR;
  c.lineCap = c.lineJoin = 'round';
  const seg = (u, v, col, w, dash) => {
    c.beginPath(); c.moveTo(sx(u), sy(u)); c.lineTo(sx(v), sy(v));
    c.strokeStyle = col; c.lineWidth = w; c.setLineDash(dash || []); c.stroke(); c.setLineDash([]);
  };
  const chip = (text, x, y, bg) => {
    c.font = "700 11px 'Instrument Sans', sans-serif"; c.textAlign = 'left'; c.textBaseline = 'middle';
    const w = c.measureText(text).width + 10;
    c.fillStyle = bg; c.beginPath(); c.roundRect(x, y - 9, w, 18, 9); c.fill();
    c.fillStyle = '#fff'; c.fillText(text, x + 5, y + 1); c.textBaseline = 'alphabetic';
  };
  const ring = (u, r, col, lw) => { c.beginPath(); c.arc(sx(u), sy(u), r, 0, 7); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); };

  /* rencana yang dibatalkan */
  for (const d of t.dropped) for (let k = 0; k < d.length - 1; k++) seg(d[k], d[k + 1], 'rgba(233,75,139,.6)', 4, [6, 6]);

  /* halte yang dijelajah Dijkstra (atau area terjangkau kalau gagal) */
  const set = t.phase === 'fail' ? t.failSet : t.phase === 'explore' ? t.plan.order.slice(0, Math.floor(t.plan.order.length * Math.min(1, t.exT / t.exDur))) : null;
  if (set) set.forEach((u, k) => {
    const fresh = t.phase === 'explore' && k > set.length - 6;
    c.beginPath(); c.arc(sx(u), sy(u), fresh ? 8 : 5.5, 0, 7);
    c.fillStyle = fresh ? 'rgba(122,61,240,.75)' : 'rgba(122,61,240,.3)'; c.fill();
  });

  /* rencana aktif, diwarnai per rute */
  if (t.phase !== 'explore') {
    for (let k = 0; k < last; k++) seg(p[k], p[k + 1], rcol(R[k], .5), 6);
    for (let k = 1; k < last; k++) if (R[k] !== R[k - 1]) {
      ring(p[k], 9, '#fff', 3);
      chip(`ganti ke ${rname(R[k])}`, sx(p[k]) + 12, sy(p[k]) - 14, rcol(R[k]));
    }
  }

  /* jejak yang sudah dilalui */
  for (let k = 1; k < t.trail.length; k++) {
    seg(t.trail[k - 1].u, t.trail[k].u, '#fff', 9); seg(t.trail[k - 1].u, t.trail[k].u, rcol(t.trail[k].r), 5.5);
  }
  const bu = p[t.i], bv = p[Math.min(last, t.i + 1)];
  const x = sx(bu) + (sx(bv) - sx(bu)) * t.f, y = sy(bu) + (sy(bv) - sy(bu)) * t.f;
  if (t.f > 0) {
    c.beginPath(); c.moveTo(sx(bu), sy(bu)); c.lineTo(x, y); c.strokeStyle = '#fff'; c.lineWidth = 9; c.stroke();
    c.strokeStyle = rcol(R[t.i]); c.lineWidth = 5.5; c.stroke();
  }

  /* asal (A) dan tujuan (B) */
  const pin = (u, label, col) => {
    c.beginPath(); c.arc(sx(u), sy(u), 11, 0, 7); c.fillStyle = col; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.stroke();
    c.font = "800 12px 'Instrument Sans', sans-serif"; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(label, sx(u), sy(u) + 1);
    chip(nm(u), sx(u) + 15, sy(u) + 14, 'rgba(39,17,72,.92)');
  };
  pin(t.from, 'A', '#16a34a'); pin(t.to, 'B', '#dc2626');

  /* bus */
  const stuck = t.phase === 'fail', col = stuck ? '#dc2626' : rcol(t.phase === 'done' ? null : R[t.i] ?? t.trail[t.trail.length - 1].r);
  if (stuck) { const k = (now / 400) % 1; ring(bu, 14 + k * 14, `rgba(220,38,38,${1 - k})`, 3); }
  c.beginPath(); c.arc(x, y, 13, 0, 7); c.fillStyle = col === 'rgba(120,120,120,1)' ? '#16a34a' : col; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.stroke();
  c.font = '13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText('🚌', x, y + 1); c.textBaseline = 'alphabetic';
  if (t.phase === 'drive' || t.phase === 'retreat') chip(rname(R[t.i]), x + 16, y - 12, 'rgba(39,17,72,.92)');
  if (stuck) chip('terhenti', x + 16, y - 12, '#dc2626');

  /* halte yang memblokir bus: pulsa dan label besar, tidak mungkin terlewat */
  for (const d of t.dropped) {
    const b = d[d.length - 1], inc = incidents[b];
    if (alive[b]) continue;
    const k = (now / 900) % 1;
    c.beginPath(); c.arc(sx(b), sy(b), 16 + k * 22, 0, 7); c.strokeStyle = `rgba(214,25,79,${.9 * (1 - k)})`; c.lineWidth = 3.5; c.stroke();
    if (inc) incidentBadge(c, sx(b), sy(b), inc, `${inc.name} · ${nm(b)} ditutup`, BLOCK_SCALE);
  }
}

$('#tripForm').onsubmit = e => { e.preventDefault(); startTrip(); };
$('#tripHit').onclick = hitAhead;
$('#tripToggle').onclick = () => openTrip($('#tripBox').hidden);
$('#tripStop').onclick = () => { stopTrip(); $('#tripFrom').value = $('#tripTo').value = ''; fit(); draw(); };
$('#follow').onchange = () => { if (trip) trip.zoomed = false; };

boot();
requestAnimationFrame(drawTerminalPulse);
})();
