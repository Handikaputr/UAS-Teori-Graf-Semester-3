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
let incidents = [], impRows = null, lastSim = null, orders = {}, seedRand = 1, mapProjection = null;
const view = { z: 1, x: 0, y: 0 };
const cv = $('#map'), ctx = cv.getContext('2d');
const pulseCv = $('#pulseMap'), pulseCtx = pulseCv.getContext('2d');

/* ---------- muat data ---------- */
async function boot() {
  try {
    const get = u => fetch(u).then(r => { if (!r.ok) throw 0; return r.text(); });
    const [n, e, r] = await Promise.all([get('data/nodes.csv'), get('data/edges.csv'), get('data/urutan_rute.csv').catch(() => '')]);
    init(n, e, r);
  } catch { $('#drop').hidden = false; }
}
async function fromFiles(files) {
  let n, e, r;
  for (const f of files) { const t = await f.text(); if (/node/i.test(f.name)) n = t; else if (/edge/i.test(f.name)) e = t; else if (/rute/i.test(f.name)) r = t; }
  if (n && e) { $('#drop').hidden = true; init(n, e, r); }
  else $('#dropmsg').textContent = 'Butuh dua file bernama nodes.csv dan edges.csv.';
}
$('#pick').onchange = e => fromFiles(e.target.files);
addEventListener('dragover', e => { e.preventDefault(); $('#drop').classList.add('over'); });
addEventListener('dragleave', () => $('#drop').classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over'); fromFiles(e.dataTransfer.files); });

function init(nt, et, rt) {
  G = TJ.build(TJ.parseCSV(nt), TJ.parseCSV(et));
  const ones = new Uint8Array(G.n).fill(1);
  const p = TJ.paths(G, ones), cp = TJ.cutpoints(G);
  e0 = p.eff;
  M = { bc: TJ.betweenness(G, ones), cc: TJ.closeness(G, ones), deg: G.adj.map(a => a.length), str: G.strength, rute: G.nodes.map(n => n.rute), ap: cp.ap };
  alive = ones; served = new Uint8Array(G.n); incidents = Array(G.n).fill(null); orders = {}; impRows = null; lastSim = null; sel = -1;
  updateServed();
  initRoutes(rt);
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
function isTerminal(i) { return /\bterminal\b/i.test(G.nodes[i].id); }
function updateServed() {
  served.fill(0);
  const queue = new Int32Array(G.n);
  let head = 0, tail = 0;
  for (let i = 0; i < G.n; i++) {
    if (alive[i] && isTerminal(i)) {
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
function draw() {
  if (!G || !wp.length) return;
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
      ctx.strokeStyle = C.pink; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke();
      if (incidents[i]) label(`${incidents[i].icon} ${incidents[i].name}`, x + 7, y - 6, true, C.pink);
      continue;
    }
    if (i === sel) { ctx.beginPath(); ctx.arc(x, y, radius(i) + 6, 0, 7); ctx.fillStyle = C.yellow; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, radius(i), 0, 7);
    ctx.fillStyle = !served[i] ? C.unserved : isTerminal(i) ? C.terminal : C.stop; ctx.fill();
    if (M.ap[i]) { ctx.lineWidth = 2.5; ctx.strokeStyle = C.pink; ctx.stroke(); }
    else if (top.has(i) || i === sel) { ctx.lineWidth = 2; ctx.strokeStyle = C.outline; ctx.stroke(); }
  }
  if (view.z >= 2.5) for (const i of G.nodes.keys()) if (alive[i] && !served[i])
    label('tidak ada layanan', sx(i) + radius(i) + 3, sy(i) + 4, true, C.unserved);
  for (const i of G.nodes.keys()) if (alive[i] && isTerminal(i))
    label(`🚌 ${G.nodes[i].id}`, sx(i) + radius(i) + 3, sy(i) + 4, true, C.terminal);
  for (const i of top) if (alive[i] && served[i] && !isTerminal(i)) label(G.nodes[i].id, sx(i) + radius(i) + 3, sy(i) + 4, true);
  for (const i of [sel, hover]) if (i >= 0 && !top.has(i) && served[i] && !isTerminal(i)) label(G.nodes[i].id, sx(i) + radius(i) + 4, sy(i) + 4, true);
}
function drawTerminalPulse(now) {
  pulseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  pulseCtx.clearRect(0, 0, W, H);
  if (G) {
    for (let i = 0; i < G.n; i++) {
      if (!alive[i] || !isTerminal(i)) continue;
      const x = sx(i), y = sy(i);
      if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;

      const phase = ((now / 1700 + i * .173) % 1 + 1) % 1;
      const base = radius(i);
      const ring = base + 5 + phase * 25;
      pulseCtx.beginPath();
      pulseCtx.arc(x, y, ring, 0, Math.PI * 2);
      pulseCtx.strokeStyle = `rgba(255, 23, 68, ${.82 * (1 - phase)})`;
      pulseCtx.lineWidth = Math.max(1, 2.5 * (1 - phase));
      pulseCtx.shadowColor = 'rgba(255, 23, 68, .8)';
      pulseCtx.shadowBlur = 12 * (1 - phase);
      pulseCtx.stroke();
      pulseCtx.shadowBlur = 0;
    }
  }
  drawRoute(now);
  requestAnimationFrame(drawTerminalPulse);
}

/* ---------- simulasi jalur ---------- */
const STEP_MS = 350; // lama bus pindah dari satu halte ke halte berikutnya
let routes = new Map(), sim = null;

function initRoutes(text) {
  sim = null; routes = new Map();
  const idx = new Map(G.nodes.map((n, i) => [n.id, i]));
  const rows = text ? TJ.parseCSV(text).sort((a, b) => a.urutan - b.urutan) : [];
  for (const r of rows) {
    const i = idx.get(r.nama_bersih);
    if (i == null) continue;
    if (!routes.has(r.rute)) routes.set(r.rute, []);
    const path = routes.get(r.rute);
    if (path[path.length - 1] !== i) path.push(i);
  }
  /* jalur melingkar diputar supaya berangkat dari terminal */
  for (const [name, path] of routes) {
    const t = path.findIndex(isTerminal);
    if (t > 0 && path[0] === path[path.length - 1]) routes.set(name, [...path.slice(t, -1), ...path.slice(0, t + 1)]);
  }
  const names = [...routes.keys()].sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  $('#route').innerHTML = names.map(k => `<option value="${esc(k)}">Jalur ${esc(k)} · ${esc(G.nodes[routes.get(k)[0]].id)}</option>`).join('');
  $('#route').disabled = $('#simRun').disabled = !names.length;
  resetSim(names.length ? 'Pilih jalur lalu tekan Run.' : 'urutan_rute.csv belum dimuat.');
}
function resetSim(message) {
  sim = null;
  $('#simRun').textContent = 'Run'; $('#simRun').classList.remove('stop');
  $('#simBar').style.width = '0';
  $('#simStatus').textContent = message;
}
function startSim() {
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
  <button class="btn ${alive[sel] ? 'p' : 'g'}" id="tg">${alive[sel] ? 'Tutup halte ini' : 'Buka kembali'}</button>`;
  $('#tg').onclick = () => toggle(sel);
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
    for (let i = 0; i < G.n; i++) {
      if (alive[i]) incidents[i] = null;
      else if (!wasClosed[i] || !incidents[i]) incidents[i] = INCIDENTS[Math.floor(Math.random() * INCIDENTS.length)];
    }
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

boot();
requestAnimationFrame(drawTerminalPulse);
})();
