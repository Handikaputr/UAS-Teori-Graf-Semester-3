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
      edges.push({ a, b, w: +e.Weight || 1, d: +e.jarak_m || 0 });
    });
    const strength = new Array(nodes.length).fill(0);
    edges.forEach(e => { strength[e.a] += e.w; strength[e.b] += e.w; });
    return { nodes, edges, adj, strength, n: nodes.length };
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

  return { parseCSV, build, paths, betweenness, closeness, cutpoints, attackOrder, simulate, impact };
})();
