"""
Pengolah data Trans Jogja (UAS Teori Graf). Tinggal jalankan, tanpa parameter:

    python scripts/olah_data.py

Sumber data : data/raw/Trans Jogja - v62.kmz (Dishub): urutan rute + koordinat halte

Keluaran di data/processed/:
    koreksi_nama.csv   log nama yang dikoreksi
    urutan_rute.csv    urutan halte per rute
    nodes.csv          1 baris = 1 halte fisik (A/B digabung), kompatibel Gephi
    edges.csv          1 baris = 1 pasangan halte bersebelahan di rute
    laporan.txt        ringkasan semua langkah
Butuh: hanya library bawaan Python.
"""
import collections, csv, math, re, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KMZ = ROOT / "data" / "raw" / "Trans Jogja - v62.kmz"
OUT = ROOT / "data" / "processed"

NS = {"k": "http://www.opengis.net/kml/2.2"}

# Typo di deskripsi rute (sudah dicek satu per satu, buktinya ada di koreksi_nama.csv)
ALIAS = {
    "Pelem Guriih": "Pelem Gurih",
    "Kantorr Kap. Ngaglik": "Kantor Kap. Ngaglik",
    "Terminal Coindongcatur": "Terminal Condongcatur",
    "Termnial Jombor": "Terminal Jombor",
    "Simpang Mandungan (Iwak Klaten)": "Simpang Mandungan (Iwak Kalen)",
    "Simpang Mungggur": "Simpang Munggur",
    "Bandara Adisutjipto": "Bandara Adisujtipto",
    "Disnakertas": "Disnakertrans",
    "KKP Yogyakarrta": "KKP Yogyakarta",
    "Pillar": "Pilar",
    "SMAN 5": "SMA N 5",
    "RS Harjolukito": "RS Hardjolukito",
}


def haversine(a, b):
    R = 6371000
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def sisi(nama):
    m = re.search(r"-\s*([AB])\s*$", nama.strip())
    return m.group(1) if m else ""


def nama_bersih(nama):
    b = re.sub(r"\s*-\s*[AB]\s*$", "", nama.strip())
    b = re.sub(r"\s+", " ", b).strip()
    return ALIAS.get(b, b)


def tulis(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def baca_kmz():
    root = ET.fromstring(zipfile.ZipFile(KMZ).read("doc.kml"))
    folders = {f.find("k:name", NS).text: f for f in root.findall(".//k:Folder", NS)}
    stops_raw = collections.defaultdict(list)
    for p in folders["Bus_Stops"].findall("k:Placemark", NS):
        nama = p.find("k:name", NS).text.strip()
        lon, lat, *_ = map(float, p.find(".//k:coordinates", NS).text.strip().split(","))
        stops_raw[nama].append((lat, lon))
    routes = {}
    for p in folders["Line_All"].findall("k:Placemark", NS):
        rid = p.find("k:name", NS).text.strip()
        desc = p.find("k:description", NS).text
        routes[rid] = [s.strip() for s in re.findall(r"\d+\.\s*([^<]+)", desc)]
    return stops_raw, routes


def bangun_graf(stops_raw, routes, log):
    stops_clean = collections.defaultdict(list)
    for nama, pts in stops_raw.items():
        stops_clean[nama_bersih(nama)] += pts

    koreksi, rows_rute, tidak_ketemu = [], [], []
    for rid, seq in routes.items():
        for i, asli in enumerate(seq, 1):
            b = nama_bersih(asli)
            if b not in stops_clean:
                tidak_ketemu.append((rid, asli))
            if asli not in stops_raw:
                koreksi.append((rid, asli, b, "ada" if b in stops_clean else "TIDAK ADA"))
            rows_rute.append((rid, i, asli, b, sisi(asli)))
    tulis(OUT / "koreksi_nama.csv", ["rute", "nama_di_rute", "nama_bersih", "padanan_di_bus_stops"], koreksi)
    tulis(OUT / "urutan_rute.csv", ["rute", "urutan", "nama_asli", "nama_bersih", "sisi"], rows_rute)

    node_rute = collections.defaultdict(set)
    for rid, seq in routes.items():
        for s in seq:
            node_rute[nama_bersih(s)].add(rid)
    nodes = {}
    for b, rs in node_rute.items():
        if b in stops_clean:
            pts = stops_clean[b]
            nodes[b] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), rs)
    tulis(OUT / "nodes.csv", ["Id", "Label", "lat", "lon", "jumlah_rute", "rute"],
          [[b, b, round(la, 7), round(lo, 7), len(rs), " ".join(sorted(rs))]
           for b, (la, lo, rs) in sorted(nodes.items())])

    edges = {}
    for rid, seq in routes.items():
        urut = [nama_bersih(s) for s in seq if nama_bersih(s) in nodes]
        for u, v in zip(urut, urut[1:]):
            if u != v:
                edges.setdefault(tuple(sorted((u, v))), set()).add(rid)
    tulis(OUT / "edges.csv", ["Source", "Target", "Weight", "Type", "jarak_m", "rute"],
          [[u, v, len(rs), "Undirected", round(haversine(nodes[u][:2], nodes[v][:2])), " ".join(sorted(rs))]
           for (u, v), rs in sorted(edges.items())])

    log.append(f"[KMZ] rute: {len(routes)} | halte mentah: {len(stops_raw)} | node fisik: {len(nodes)} | edge: {len(edges)}")
    log.append(f"[KMZ] nama dikoreksi: {len(koreksi)} | tetap tidak ketemu: {len(tidak_ketemu)}")
    return nodes


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    log = []
    stops_raw, routes = baca_kmz()
    nodes = bangun_graf(stops_raw, routes, log)
    (OUT / "laporan.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
    print("\n".join(log))
    print(f"\nTersimpan di: {OUT}")


if __name__ == "__main__":
    main()
