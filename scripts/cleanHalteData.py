"""
Pembersihan data halte Trans Jogja (UAS Teori Graf)

Input  : halte_trans_jogja.geojson (layanan ArcGIS FeatureServer `halte_trans_jogja`)
Output : halte_bersih.csv  -> 1 baris = 1 titik halte (sudah dedup, ada flag + node_id)
         node_halte.csv    -> 1 baris = 1 node graf (halte fisik, titik berdekatan digabung)
         laporan_pembersihan.txt

Pakai:
    python scripts/cleanHalteData.py
    python scripts/cleanHalteData.py --input data/raw/halte_trans_jogja.geojson --out-dir data/processed --merge-m 50

Hanya butuh pandas (pip install pandas).
"""
import argparse
import json
import math
import os
import re

import pandas as pd

# ---------------------------------------------------------------- parameter
MERGE_M_DEFAULT = 50    # titik <= jarak ini dan nama dasarnya sama -> 1 node
NEAR_M_DEFAULT = 15     # titik <= jarak ini digabung walau nama beda (halte berseberangan)
FLAG_TIDAK_VALID = re.compile(r"tidak ditemukan|tidak ada|berubah jadi", re.I)


# ---------------------------------------------------------------- util
def haversine_m(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def nama_bersih(nama: str) -> str:
    """Buang nomor awalan, kata TPB/STP/Halte, dan kata 'Eksisting'. Tampilan rapi."""
    s = re.sub(r"\s+", " ", str(nama)).strip()
    s = re.sub(r"^\d+\s*\.?\s*", "", s)                       # '041. ' / '65. '
    s = re.sub(r"^(TPB|STP|TPKPU|Halte)\b\.?\s*", "", s, flags=re.I)
    s = re.sub(r"\(\s*eksisting\s*\)", "", s, flags=re.I)
    s = re.sub(r"\beks(isting)?\b\.?", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" .-")
    return s


def kunci_dasar(nama: str) -> str:
    """Kunci pembanding: huruf kecil, tanpa kurung, tanpa angka akhir (1/2 = arah)."""
    s = nama_bersih(nama).lower()
    s = re.sub(r"\(.*?\)", "", s)
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s*\d+$", "", s).strip()
    return s


class UnionFind:
    def __init__(self, n):
        self.p = list(range(n))

    def find(self, x):
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[rb] = ra


# ---------------------------------------------------------------- proses
def baca_geojson(path):
    with open(path, encoding="utf-8") as f:
        d = json.load(f)
    rows = []
    for ft in d["features"]:
        p = dict(ft["properties"])
        g = ft.get("geometry")
        if g and g.get("coordinates"):
            p["lon"], p["lat"] = g["coordinates"][0], g["coordinates"][1]
        else:
            p["lon"], p["lat"] = p.get("longitude"), p.get("latitude")
        rows.append(p)
    return pd.DataFrame(rows)


def bersihkan(df, merge_m, near_m):
    log = []
    n0 = len(df)
    log.append(f"Baris awal: {n0}")

    # 1. buang baris tanpa koordinat
    bad = df[["lat", "lon"]].isna().any(axis=1)
    if bad.any():
        log.append(f"Dibuang (koordinat kosong): {int(bad.sum())}")
    df = df[~bad].copy()

    # 2. duplikat persis (nama + koordinat sama)
    df["_lat_r"] = df["lat"].round(6)
    df["_lon_r"] = df["lon"].round(6)
    dup = df.duplicated(subset=["nama_halte", "_lat_r", "_lon_r"], keep="first")
    log.append(f"Duplikat persis dibuang (nama+koordinat sama): {int(dup.sum())}")
    df = df[~dup].drop(columns=["_lat_r", "_lon_r"]).reset_index(drop=True)

    # 3. nama + flag validitas
    df["nama_bersih"] = df["nama_halte"].map(nama_bersih)
    df["kunci_nama"] = df["nama_halte"].map(kunci_dasar)
    ket = df["keterangan"].fillna("")
    df["status"] = ket.map(lambda k: "tidak_valid" if FLAG_TIDAK_VALID.search(k) else "valid")
    df["catatan_status"] = ket.where(df["status"] == "tidak_valid", "")
    log.append("Status: " + ", ".join(f"{k}={v}" for k, v in df["status"].value_counts().items()))
    log.append(
        "Catatan: kolom 'kondisi' tidak dipercaya untuk baris tidak_valid "
        "(semuanya tercatat 'Baik' padahal halte tidak ditemukan)."
    )

    # 4. gabung titik berdekatan jadi 1 node fisik
    n = len(df)
    uf = UnionFind(n)
    for i in range(n):
        for j in range(i + 1, n):
            d = haversine_m(df.at[i, "lat"], df.at[i, "lon"], df.at[j, "lat"], df.at[j, "lon"])
            if d <= near_m or (d <= merge_m and df.at[i, "kunci_nama"] == df.at[j, "kunci_nama"]):
                uf.union(i, j)
    root = [uf.find(i) for i in range(n)]
    urut = {r: k + 1 for k, r in enumerate(dict.fromkeys(root))}
    df["node_id"] = [f"H{urut[r]:03d}" for r in root]

    # 5. tabel node (pakai loop biasa supaya jalan di versi pandas lama juga)
    rows = []
    for nid, g in df.groupby("node_id", sort=True):
        gv = g[g["status"] == "valid"]
        pakai = gv if len(gv) else g          # utamakan titik valid untuk nama/koordinat wakil
        nama_wakil = pakai["nama_bersih"].mode().iat[0]
        if len(g) > 1:                        # angka akhir = penanda arah, bukan bagian nama
            nama_wakil = re.sub(r"\s*\d+$", "", nama_wakil).strip() or nama_wakil
        rows.append({
            "node_id": nid,
            "nama_node": nama_wakil,
            "lat": pakai["lat"].mean(),
            "lon": pakai["lon"].mean(),
            "n_titik": len(g),
            "n_valid": int((g["status"] == "valid").sum()),
            "status_node": "valid" if (g["status"] == "valid").any() else "tidak_valid",
            "perlu_cek": g["kunci_nama"].nunique() > 1,   # digabung karena dekat, tapi nama beda
            "kategori": "/".join(sorted(g["kategori"].unique())),
            "jenis_halte": "/".join(sorted(g["jenis_halte"].unique())),
            "nama_asli": " | ".join(g["nama_halte"]),
            "id_halte_asli": " | ".join(g["id_halte"].astype(str)),
        })
    node = pd.DataFrame(rows)
    log.append(f"Titik halte setelah dedup: {len(df)}")
    log.append(f"Node setelah penggabungan (<= {merge_m} m & nama dasar sama, atau <= {near_m} m): {len(node)}")
    log.append(f"  node gabungan (>1 titik): {int((node['n_titik'] > 1).sum())}")
    log.append(f"  node gabungan yang namanya beda (perlu dicek manual, kolom perlu_cek): "
               f"{int(node['perlu_cek'].sum())}")
    log.append(f"  node valid: {int((node['status_node'] == 'valid').sum())}, "
               f"tidak_valid: {int((node['status_node'] == 'tidak_valid').sum())}")
    return df, node, log


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default="data/raw/halte_trans_jogja.geojson")
    ap.add_argument("--out-dir", default="data/processed")
    ap.add_argument("--merge-m", type=float, default=MERGE_M_DEFAULT)
    ap.add_argument("--near-m", type=float, default=NEAR_M_DEFAULT)
    a = ap.parse_args()

    os.makedirs(a.out_dir, exist_ok=True)
    df = baca_geojson(a.input)
    titik, node, log = bersihkan(df, a.merge_m, a.near_m)

    kol = ["node_id", "id_halte", "nama_halte", "nama_bersih", "kategori", "jenis_halte",
           "lat", "lon", "tahun", "kondisi", "keterangan", "status", "catatan_status"]
    titik[kol].to_csv(os.path.join(a.out_dir, "halte_bersih.csv"), index=False, encoding="utf-8-sig")
    node.to_csv(os.path.join(a.out_dir, "node_halte.csv"), index=False, encoding="utf-8-sig")
    with open(os.path.join(a.out_dir, "laporan_pembersihan.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(log) + "\n")
    print("\n".join(log))
    print(f"\nTersimpan di: {os.path.abspath(a.out_dir)}")


if __name__ == "__main__":
    main()
