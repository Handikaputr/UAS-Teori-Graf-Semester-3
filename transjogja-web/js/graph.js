/* Algoritma graf, setara dengan analisis_graf.py (networkx). Tanpa dependensi. */
const TJ = (() => {
  function parseCSV(t) {
    const rows = []; let r = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); f = ''; if (r.length > 1 || r[0] !== '') rows.push(r); r = []; }
      else f += c;
    }
    if (f !== '' || r.length) { r.push(f); rows.push(r); }
    const h = rows.shift().map(s => s.trim().replace(/^\uFEFF/, ''));
    return rows.map(x => Object.fromEntries(h.map((k, i) => [k, x[i]])));
  }

  function build(nodeRows, edgeRows) {
    const idx = new Map(), nodes = [];
    nodeRows.forEach(r => {
      if (!r.Id || idx.has(r.Id)) return;
      idx.set(r.Id, nodes.length);
      nodes.push({ id: r.Id, lat: +r.lat, lon: +r.lon, rute: +r.jumlah_rute || 0, ruteStr: r.rute || '' });
    });
    const adj = nodes.map(() => []), edges = [], seen = new Set();
    edgeRows.forEach(e => {
      const a = idx.get(e.Source), b = idx.get(e.Target);
      if (a == null || b == null || a === b) return;
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (seen.has(k)) return; seen.add(k);
      adj[a].push(b); adj[b].push(a);
      edges.push({ a, b, w: +e.Weight || 1, d: +e.jarak_m || hav(nodes[a], nodes[b]), rs: e.routes || [] });
    });
    const strength = new Array(nodes.length).fill(0);
    edges.forEach(e => { strength[e.a] += e.w; strength[e.b] += e.w; });
    /* rute per edge, tetangga per node, dan peta edge (dipakai Dijkstra) */
    const routeNames = [...new Set(edges.flatMap(e => e.rs))].sort((x, y) => x.localeCompare(y, 'id', { numeric: true }));
    const rix = new Map(routeNames.map((r, i) => [r, i]));
    const nbr = nodes.map(() => []), emap = new Map();
    edges.forEach(e => {
      e.ri = e.rs.map(r => rix.get(r));
      nbr[e.a].push({ v: e.b, e }); nbr[e.b].push({ v: e.a, e });
      emap.set(e.a * nodes.length + e.b, e); emap.set(e.b * nodes.length + e.a, e);
    });
    return { nodes, edges, adj, strength, n: nodes.length, routeNames, nbr, emap };
  }

  /* jarak garis lurus dua halte (meter) */
  function hav(p, q) {
    const R = 6371000, r = Math.PI / 180, dLat = (q.lat - p.lat) * r, dLon = (q.lon - p.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * r) * Math.cos(q.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /* Dijkstra murni pada jarak antar halte (meter), hanya lewat halte yang masih aktif
     (halte asal boleh walau ditutup). Setelah jalur terpendek ketemu, rute bus tiap ruas dipilih
     dengan DP supaya jumlah ganti bus paling sedikit. Ganti bus hanya terjadi di halte (checkpoint).
     startRoute (opsional): bus yang baru dinaiki, ganti dari rute itu dihitung sebagai ganti bus.
     Hasil: nodes, segR (rute tiap ruas), meters, transfers, order (urutan halte yang diselesaikan, untuk animasi). */
  function plan(G, src, dst, alive, startRoute) {
    const dist = new Float64Array(G.n).fill(Infinity), prev = new Int32Array(G.n).fill(-1);
    const done = new Uint8Array(G.n), order = [], heap = [];
    const push = (d, u) => {
      heap.push([d, u]); let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    dist[src] = 0; push(0, src);
    while (heap.length) {
      const [d, u] = pop();
      if (done[u]) continue;
      done[u] = 1; order.push(u);
      if (u === dst) break;
      for (const { v, e } of G.nbr[u]) {
        if (!alive[v] || done[v]) continue;
        const nd = d + e.d;
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push(nd, v); }
      }
    }
    if (!done[dst]) return { ok: false, order };
    const nodes = [];
    for (let u = dst; u >= 0; u = prev[u]) nodes.push(u);
    nodes.reverse();
    const m = nodes.length - 1;
    if (m === 0) return { ok: true, nodes, segR: [], cost: 0, meters: 0, transfers: 0, order };

    /* pilih rute per ruas: minimalkan jumlah ganti bus di sepanjang jalur terpendek */
    const es = [], cost = [], from = [], INF = 1e9;
    for (let k = 0; k < m; k++) es.push(G.emap.get(nodes[k] * G.n + nodes[k + 1]));
    for (let k = 0; k < m; k++) {
      cost.push(new Map()); from.push(new Map());
      for (const r of es[k].ri) {
        let best = INF, bp = -1;
        if (k === 0) best = startRoute == null || startRoute < 0 || r === startRoute ? 0 : 1;
        else for (const [pr, pc] of cost[k - 1]) { const c = pc + (pr === r ? 0 : 1); if (c < best) { best = c; bp = pr; } }
        cost[k].set(r, best); from[k].set(r, bp);
      }
    }
    let er = -1, ec = INF;
    for (const [r, c] of cost[m - 1]) if (c < ec) { ec = c; er = r; }
    const segR = new Array(m);
    for (let k = m - 1, r = er; k >= 0; k--) { segR[k] = r; r = from[k].get(r); }
    let transfers = 0;
    for (let k = 1; k < m; k++) if (segR[k] !== segR[k - 1]) transfers++;
    return { ok: true, nodes, segR, cost: dist[dst], meters: dist[dst], transfers, order };
  }

  /* Bangun jaringan dari urutan halte tiap rute. nodes.csv hanya dipakai untuk koordinat. */
  function fromRoutes(nodeRows, routeRows) {
    const coord = new Map(nodeRows.map(r => [r.Id, r]));
    const routes = new Map(), stops = new Map(), pairs = new Map(), missing = new Set();
    for (const r of [...routeRows].sort((a, b) => a.urutan - b.urutan)) {
      const name = r.nama_bersih;
      if (!r.rute || !name) continue;
      if (!coord.has(name)) { missing.add(name); continue; }
      if (!routes.has(r.rute)) routes.set(r.rute, []);
      const path = routes.get(r.rute), prev = path[path.length - 1];
      if (prev === name) continue;
      path.push(name);
      if (!stops.has(name)) stops.set(name, new Set());
      stops.get(name).add(r.rute);
      if (prev) {
        const key = JSON.stringify([prev, name].sort());
        if (!pairs.has(key)) pairs.set(key, new Set());
        pairs.get(key).add(r.rute);
      }
    }
    const nodes = nodeRows.filter(r => stops.has(r.Id)).map(r => ({ ...r, jumlah_rute: stops.get(r.Id).size, rute: [...stops.get(r.Id)].sort().join(' ') }));
    const edges = [...pairs].map(([key, set]) => { const [Source, Target] = JSON.parse(key); return { Source, Target, Weight: set.size, routes: [...set] }; });
    return { nodes, edges, routes, missing: [...missing] };
  }

  /* Semua jarak terpendek (BFS) pada halte yang masih aktif.
     eff = efisiensi global (dinormalisasi jumlah halte aktif, seperti networkx). */
  function paths(G, alive) {
    const n = G.n, dist = new Int32Array(n), q = new Int32Array(n), seen = new Uint8Array(n);
    let tot = 0, cnt = 0, diam = 0, sumd = 0, pairs = 0, lcc = 0, comps = 0;
    for (let s = 0; s < n; s++) {
      if (!alive[s]) continue;
      cnt++; if (!seen[s]) comps++;
      dist.fill(-1); let h = 0, t = 0; q[t++] = s; dist[s] = 0;
      while (h < t) {
        const u = q[h++], du = dist[u];
        for (const v of G.adj[u]) if (alive[v] && dist[v] < 0) {
          dist[v] = du + 1; q[t++] = v; tot += 1 / (du + 1); sumd += du + 1; pairs++;
          if (du + 1 > diam) diam = du + 1;
        }
      }
      for (let i = 0; i < t; i++) seen[q[i]] = 1;
      if (t > lcc) lcc = t;
    }
    return { eff: cnt > 1 ? tot / (cnt * (cnt - 1)) : 0, diam, avg: pairs ? sumd / pairs : 0, lcc, comps, n: cnt };
  }

  function betweenness(G, alive) {
    const n = G.n, cb = new Float64Array(n), sigma = new Float64Array(n), delta = new Float64Array(n);
    const dist = new Int32Array(n), q = new Int32Array(n);
    let na = 0;
    for (let s = 0; s < n; s++) {
      if (!alive[s]) continue; na++;
      sigma.fill(0); delta.fill(0); dist.fill(-1);
      let h = 0, t = 0; q[t++] = s; sigma[s] = 1; dist[s] = 0;
      while (h < t) {
        const u = q[h++];
        for (const v of G.adj[u]) if (alive[v]) {
          if (dist[v] < 0) { dist[v] = dist[u] + 1; q[t++] = v; }
          if (dist[v] === dist[u] + 1) sigma[v] += sigma[u];
        }
      }
      for (let i = t - 1; i > 0; i--) {
        const w = q[i];
        for (const v of G.adj[w]) if (alive[v] && dist[v] === dist[w] - 1)
          delta[v] += sigma[v] / sigma[w] * (1 + delta[w]);
        cb[w] += delta[w];
      }
    }
    const sc = na > 2 ? 1 / ((na - 1) * (na - 2)) : 0;
    for (let i = 0; i < n; i++) cb[i] *= sc;
    return cb;
  }

  function closeness(G, alive) {
    const n = G.n, out = new Float64Array(n), dist = new Int32Array(n), q = new Int32Array(n);
    let na = 0; for (let i = 0; i < n; i++) na += alive[i];
    for (let s = 0; s < n; s++) {
      if (!alive[s]) continue;
      dist.fill(-1); let h = 0, t = 0, sum = 0; q[t++] = s; dist[s] = 0;
      while (h < t) { const u = q[h++]; for (const v of G.adj[u]) if (alive[v] && dist[v] < 0) { dist[v] = dist[u] + 1; sum += dist[v]; q[t++] = v; } }
      out[s] = sum > 0 ? ((t - 1) / sum) * ((t - 1) / (na - 1)) : 0;
    }
    return out;
  }

  function cutpoints(G) {
    const n = G.n, disc = new Int32Array(n).fill(-1), low = new Int32Array(n), ap = new Uint8Array(n), bridges = [];
    let t = 0;
    (function run() {
      function dfs(u, p) {
        disc[u] = low[u] = t++; let ch = 0;
        for (const v of G.adj[u]) {
          if (disc[v] < 0) {
            ch++; dfs(v, u); low[u] = Math.min(low[u], low[v]);
            if (p >= 0 && low[v] >= disc[u]) ap[u] = 1;
            if (low[v] > disc[u]) bridges.push([u, v]);
          } else if (v !== p) low[u] = Math.min(low[u], disc[v]);
        }
        if (p < 0 && ch > 1) ap[u] = 1;
      }
      for (let s = 0; s < n; s++) if (disc[s] < 0) dfs(s, -1);
    })();
    return { ap, bridges };
  }

  /* Urutan serangan adaptif: hitung ulang skor setelah tiap halte dihapus. */
  function attackOrder(G, strategy, k) {
    const alive = new Uint8Array(G.n).fill(1), out = [];
    for (let i = 0; i < k && i < G.n; i++) {
      const s = strategy === 'degree'
        ? G.adj.map((a, u) => alive[u] ? a.reduce((c, v) => c + alive[v], 0) : -1)
        : Array.from(betweenness(G, alive), (x, u) => alive[u] ? x : -1);
      let b = 0; for (let u = 1; u < G.n; u++) if (s[u] > s[b]) b = u;
      out.push(b); alive[b] = 0;
    }
    return out;
  }

  function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function sample(n, k, rand) {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < k; i++) { const j = i + Math.floor(rand() * (n - i)); [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, k);
  }
  const tick = () => new Promise(r => setTimeout(r));

  async function simulate(G, k, ulang, seed, onProg) {
    const e0 = paths(G, new Uint8Array(G.n).fill(1)).eff;
    const curve = order => {
      const alive = new Uint8Array(G.n).fill(1), res = [{ lcc: 1, eff: 1 }];
      for (const u of order.slice(0, k)) { alive[u] = 0; const p = paths(G, alive); res.push({ lcc: p.lcc / G.n, eff: e0 ? p.eff / e0 : 0 }); }
      return res;
    };
    const out = {};
    onProg('serangan betweenness'); await tick(); out.betweenness = curve(attackOrder(G, 'betweenness', k));
    onProg('serangan degree'); await tick(); out.degree = curve(attackOrder(G, 'degree', k));
    const acc = Array.from({ length: k + 1 }, () => ({ lcc: 0, eff: 0 }));
    for (let u = 0; u < ulang; u++) {
      onProg(`acak ${u + 1}/${ulang}`); await tick();
      curve(sample(G.n, k, rng(seed + u))).forEach((p, i) => { acc[i].lcc += p.lcc / ulang; acc[i].eff += p.eff / ulang; });
    }
    out.acak = acc; return out;
  }

  async function impact(G, onProg) {
    const e0 = paths(G, new Uint8Array(G.n).fill(1)).eff, rows = [];
    for (let i = 0; i < G.n; i++) {
      const alive = new Uint8Array(G.n).fill(1); alive[i] = 0;
      const p = paths(G, alive);
      rows.push({ i, name: G.nodes[i].id, deg: G.adj[i].length, rute: G.nodes[i].rute,
        lcc: Math.max(0, 1 - p.lcc / G.n - 1 / G.n), eff: 1 - p.eff / e0 });
      if (i % 12 === 0) { onProg(i / G.n); await tick(); }
    }
    return rows;
  }

  return { parseCSV, build, fromRoutes, plan, paths, betweenness, closeness, cutpoints, attackOrder, simulate, impact };
})();
