"""
Analisis ketahanan jaringan Trans Jogja (graf halte).

Pakai (tanpa parameter, jalankan olah_data.py dulu):
    python scripts/analisis_graf.py
Opsi (boleh diabaikan):
    --k 30        jumlah halte yang dihapus di simulasi
    --ulang 30    jumlah ulangan skenario acak (makin besar makin lama)
    --seed 42     biar hasil acak bisa diulang
    --nodes / --edges / --out   ganti lokasi file kalau perlu

Keluaran (folder --out):
    sentralitas_gephi.csv  sama seperti sentralitas.csv tapi kolom kunci bernama Id (siap import Gephi)
    sentralitas.csv     degree, strength, betweenness, closeness, jumlah rute, articulation point
    dampak_satu_halte.csv  dampak kalau SATU halte ditutup
    simulasi.csv        kurva ketahanan: acak vs serangan terarah
    kurva_ketahanan.png grafik simulasi
    peta_jaringan.png   peta jaringan (ukuran = betweenness, merah = articulation point)
"""
import argparse, os, random
from pathlib import Path
import pandas as pd
import networkx as nx

ROOT = Path(__file__).resolve().parent.parent


# ---------- 1. Bangun graf ----------
def muat_graf(nodes_csv, edges_csv):
    nodes = pd.read_csv(nodes_csv)
    edges = pd.read_csv(edges_csv)
    G = nx.Graph()
    for _, r in nodes.iterrows():
        G.add_node(r["Id"], lat=r["lat"], lon=r["lon"], jumlah_rute=int(r["jumlah_rute"]))
    for _, r in edges.iterrows():
        G.add_edge(r["Source"], r["Target"], weight=int(r["Weight"]), jarak=float(r["jarak_m"]))
    return G


# ---------- 2. Ringkasan struktur ----------
def ringkasan(G):
    return {
        "node": G.number_of_nodes(),
        "edge": G.number_of_edges(),
        "densitas": round(nx.density(G), 4),
        "rata2_degree": round(2 * G.number_of_edges() / G.number_of_nodes(), 2),
        "terhubung": nx.is_connected(G),
        "diameter": nx.diameter(G) if nx.is_connected(G) else None,
        "rata2_jalur": round(nx.average_shortest_path_length(G), 2) if nx.is_connected(G) else None,
        "articulation_point": len(list(nx.articulation_points(G))),
        "bridge": len(list(nx.bridges(G))),
    }


# ---------- 3. Sentralitas ----------
def tabel_sentralitas(G):
    ap = set(nx.articulation_points(G))
    df = pd.DataFrame({
        "halte": list(G.nodes),
        "degree": [G.degree(n) for n in G],
        "strength": [G.degree(n, weight="weight") for n in G],
        "jumlah_rute": [G.nodes[n]["jumlah_rute"] for n in G],
    })
    bc = nx.betweenness_centrality(G)                      # berdasarkan jumlah langkah (hop)
    bcj = nx.betweenness_centrality(G, weight="jarak")     # berdasarkan jarak (m)
    cc = nx.closeness_centrality(G)
    df["betweenness"] = df["halte"].map(bc)
    df["betweenness_jarak"] = df["halte"].map(bcj)
    df["closeness"] = df["halte"].map(cc)
    df["articulation_point"] = df["halte"].isin(ap)
    return df.sort_values("betweenness", ascending=False).reset_index(drop=True)


# ---------- 4. Ketahanan ----------
def ukur(H, n_awal, e_awal):
    """Fraksi komponen terbesar (LCC) dan efisiensi global relatif terhadap kondisi awal."""
    if H.number_of_nodes() == 0:
        return 0.0, 0.0
    lcc = len(max(nx.connected_components(H), key=len)) / n_awal
    return lcc, nx.global_efficiency(H) / e_awal


def urutan_serangan(G, strategi, adaptif):
    """Daftar halte yang akan dihapus berurutan. adaptif=True: hitung ulang tiap langkah."""
    skor = {"betweenness": lambda H: nx.betweenness_centrality(H),
            "degree": lambda H: dict(H.degree())}[strategi]
    if not adaptif:
        s = skor(G)
        return sorted(G.nodes, key=lambda n: -s[n])
    H, urut = G.copy(), []
    while H.number_of_nodes() > 0 and len(urut) < 60:
        s = skor(H)
        n = max(s, key=s.get)
        urut.append(n); H.remove_node(n)
    return urut


def simulasi(G, k=30, ulang=30, seed=42, adaptif=True):
    n0, e0 = G.number_of_nodes(), nx.global_efficiency(G)
    hasil = []

    def jalankan(urut, skenario, ulangan=0):
        H = G.copy()
        hasil.append((skenario, ulangan, 0, 1.0, 1.0, ""))
        for i, n in enumerate(urut[:k], 1):
            H.remove_node(n)
            lcc, eff = ukur(H, n0, e0)
            hasil.append((skenario, ulangan, i, lcc, eff, n))

    for strategi in ("betweenness", "degree"):
        print(f"  simulasi serangan {strategi}", flush=True)
        jalankan(urutan_serangan(G, strategi, adaptif), f"serangan_{strategi}")
    for u in range(ulang):
        print(f"  simulasi acak {u + 1}/{ulang}", flush=True)
        random.seed(seed + u)
        jalankan(random.sample(list(G.nodes), k), "acak", u)
    return pd.DataFrame(hasil, columns=["skenario", "ulangan", "langkah", "lcc", "efisiensi", "halte_dihapus"])


def dampak_satu_halte(G):
    n0, e0 = G.number_of_nodes(), nx.global_efficiency(G)
    baris = []
    for n in G.nodes:
        H = G.copy(); H.remove_node(n)
        lcc, eff = ukur(H, n0, e0)
        baris.append((n, G.degree(n), G.nodes[n]["jumlah_rute"], 1 - lcc, 1 - eff))
    # lcc di sini dihitung terhadap n_awal, jadi hapus 1 node saja sudah turun 1/n; kurangi supaya yang diukur hanya pemecahan
    df = pd.DataFrame(baris, columns=["halte", "degree", "jumlah_rute", "turun_lcc", "turun_efisiensi"])
    df["turun_lcc"] = (df["turun_lcc"] - 1 / n0).clip(lower=0)
    return df.sort_values("turun_efisiensi", ascending=False).reset_index(drop=True)


def gambar(sim, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, 2, figsize=(11, 4))
    for j, (kol, judul) in enumerate([("lcc", "Komponen terbesar (LCC)"), ("efisiensi", "Efisiensi global")]):
        acak = sim[sim.skenario == "acak"].groupby("langkah")[kol].mean()
        ax[j].plot(acak.index, acak.values, label="acak (rata-rata)", color="gray")
        for s, c in [("serangan_betweenness", "tab:red"), ("serangan_degree", "tab:blue")]:
            d = sim[sim.skenario == s]
            ax[j].plot(d.langkah, d[kol], label=s.replace("serangan_", "terarah: "), color=c)
        ax[j].set_title(judul); ax[j].set_xlabel("jumlah halte dihapus"); ax[j].set_ylim(0, 1.02)
        ax[j].legend()
    plt.tight_layout(); plt.savefig(path, dpi=150); plt.close()


def gambar_peta(G, sen, path, top_label=10):
    """Peta jaringan pakai koordinat asli. Ukuran = betweenness, merah = articulation point."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    pos = {n: (G.nodes[n]["lon"], G.nodes[n]["lat"]) for n in G}
    bc = sen.set_index("halte")["betweenness"]
    ap = set(sen[sen.articulation_point].halte)
    fig, ax = plt.subplots(figsize=(12, 10))
    nx.draw_networkx_edges(G, pos, ax=ax, edge_color="#b0b0b0",
                           width=[0.5 + 0.6 * G[u][v]["weight"] for u, v in G.edges])
    ukuran = [15 + 900 * bc[n] for n in G]
    warna = ["#d62728" if n in ap else "#1f77b4" for n in G]
    nx.draw_networkx_nodes(G, pos, ax=ax, node_size=ukuran, node_color=warna, alpha=0.85, linewidths=0)
    for n in sen.head(top_label).halte:
        ax.annotate(n, pos[n], xytext=(5, 5), textcoords="offset points", fontsize=8, weight="bold")
    ax.set_title("Jaringan halte Trans Jogja\nukuran = betweenness, merah = articulation point, tebal garis = jumlah rute")
    ax.set_xlabel("bujur"); ax.set_ylabel("lintang"); ax.set_aspect(1.0)
    plt.tight_layout(); plt.savefig(path, dpi=160); plt.close()


# ---------- main ----------
if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--nodes", default=str(ROOT / "data/processed/nodes.csv"))
    ap.add_argument("--edges", default=str(ROOT / "data/processed/edges.csv"))
    ap.add_argument("--out", default=str(ROOT / "results/analysis")); ap.add_argument("--k", type=int, default=30)
    ap.add_argument("--ulang", type=int, default=30); ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    G = muat_graf(a.nodes, a.edges)
    print("== Ringkasan ==")
    for k, v in ringkasan(G).items(): print(f"{k:20s}{v}")

    sen = tabel_sentralitas(G); sen.to_csv(f"{a.out}/sentralitas.csv", index=False)
    sen.rename(columns={"halte": "Id"}).to_csv(f"{a.out}/sentralitas_gephi.csv", index=False)
    print("\n== Top 10 betweenness ==");  print(sen.head(10).round(3).to_string(index=False))

    gambar_peta(G, sen, f"{a.out}/peta_jaringan.png")

    dm = dampak_satu_halte(G); dm.to_csv(f"{a.out}/dampak_satu_halte.csv", index=False)
    print("\n== Top 10 dampak penutupan 1 halte ==");  print(dm.head(10).round(3).to_string(index=False))

    sim = simulasi(G, a.k, a.ulang, a.seed); sim.to_csv(f"{a.out}/simulasi.csv", index=False)
    try:
        gambar(sim, f"{a.out}/kurva_ketahanan.png")
    except Exception as e:  # grafik gagal (mis. matplotlib belum lengkap), CSV tetap aman
        print("grafik dilewati:", e)
    print("\n== Simulasi (rata-rata acak vs terarah) ==")
    for step in (5, 10, a.k):
        p = sim[sim.langkah == step].groupby("skenario")[["lcc", "efisiensi"]].mean().round(2)
        print(f"-- hapus {step} halte --"); print(p.to_string())