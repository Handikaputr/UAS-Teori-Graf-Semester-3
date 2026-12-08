"""
Pembersihan data KMZ Trans Jogja (Dishub, v62) -> tabel node & edge untuk analisis graf.

Pakai:
    python scripts/cleanRouteData.py "data/raw/Trans Jogja - v62.kmz" data/processed/

Keluaran (folder hasil/):
    koreksi_nama.csv     log semua nama yang dikoreksi (bukti proses pembersihan)
    urutan_rute.csv      urutan halte per rute (nama asli dan nama bersih)
    nodes.csv            satu baris per halte fisik (A/B digabung)
    edges.csv            satu baris per pasangan halte yang bersebelahan di rute
Kolom nodes/edges dibuat kompatibel dengan Gephi (Id, Label / Source, Target, Weight).
"""
import sys, re, math, zipfile, collections, csv, os
import xml.etree.ElementTree as ET

NS = {'k': 'http://www.opengis.net/kml/2.2'}

# Typo di deskripsi rute yang tidak ada padanan persis di folder Bus_Stops.
# Sudah dicek satu per satu (lihat koreksi_nama.csv untuk buktinya).
ALIAS = {
    'Pelem Guriih': 'Pelem Gurih',
    'Kantorr Kap. Ngaglik': 'Kantor Kap. Ngaglik',
    'Terminal Coindongcatur': 'Terminal Condongcatur',
    'Termnial Jombor': 'Terminal Jombor',
    'Simpang Mandungan (Iwak Klaten)': 'Simpang Mandungan (Iwak Kalen)',
    'Simpang Mungggur': 'Simpang Munggur',
    'Bandara Adisutjipto': 'Bandara Adisujtipto',
    'Disnakertas': 'Disnakertrans',
    'KKP Yogyakarrta': 'KKP Yogyakarta',
    'Pillar': 'Pilar',
    'SMAN 5': 'SMA N 5',
    'RS Harjolukito': 'RS Hardjolukito',
}


def haversine(a, b):
    """Jarak garis lurus (meter) antara dua titik (lat, lon)."""
    R = 6371000
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def sisi(nama):
    """Ambil sufiks A / B dari nama halte, kosong kalau tidak ada."""
    m = re.search(r'-\s*([AB])\s*$', nama.strip())
    return m.group(1) if m else ''


def nama_bersih(nama):
    """Buang sufiks arah, rapikan spasi ganda, lalu koreksi typo."""
    b = re.sub(r'\s*-\s*[AB]\s*$', '', nama.strip())
    b = re.sub(r'\s+', ' ', b).strip()
    return ALIAS.get(b, b)


def main(kmz_path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    root = ET.fromstring(zipfile.ZipFile(kmz_path).read('doc.kml'))
    folders = {f.find('k:name', NS).text: f for f in root.findall('.//k:Folder', NS)}
    f_lines, f_stops = folders['Line_All'], folders['Bus_Stops']

    # 1) Halte mentah: nama asli -> daftar koordinat (lat, lon)
    stops_raw = collections.defaultdict(list)
    for p in f_stops.findall('k:Placemark', NS):
        nama = p.find('k:name', NS).text.strip()
        lon, lat, _ = map(float, p.find('.//k:coordinates', NS).text.strip().split(','))
        stops_raw[nama].append((lat, lon))

    # Index berdasar nama bersih (A dan B jadi satu kunci)
    stops_clean = collections.defaultdict(list)
    for nama, pts in stops_raw.items():
        stops_clean[nama_bersih(nama)] += pts

    # 2) Urutan halte tiap rute, dibaca dari kolom description
    routes = {}
    for p in f_lines.findall('k:Placemark', NS):
        rid = p.find('k:name', NS).text.strip()
        desc = p.find('k:description', NS).text
        routes[rid] = [s.strip() for s in re.findall(r'\d+\.\s*([^<]+)', desc)]

    # 3) Log koreksi + cek nama yang tetap tidak ketemu
    koreksi, tidak_ketemu = [], []
    rows_rute = []
    for rid, seq in routes.items():
        for i, asli in enumerate(seq, 1):
            bersih = nama_bersih(asli)
            if bersih not in stops_clean:
                tidak_ketemu.append((rid, asli))
            if asli not in stops_raw:  # nama di rute tidak persis sama dgn Bus_Stops
                koreksi.append((rid, asli, bersih, 'ada' if bersih in stops_clean else 'TIDAK ADA'))
            rows_rute.append((rid, i, asli, bersih, sisi(asli)))

    with open(f'{out_dir}/koreksi_nama.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(['rute', 'nama_di_rute', 'nama_bersih', 'padanan_di_bus_stops']); w.writerows(koreksi)
    with open(f'{out_dir}/urutan_rute.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(['rute', 'urutan', 'nama_asli', 'nama_bersih', 'sisi']); w.writerows(rows_rute)

    # 4) Node: satu per halte fisik, koordinat = rata-rata titik A dan B
    node_rute = collections.defaultdict(set)
    for rid, seq in routes.items():
        for s in seq:
            node_rute[nama_bersih(s)].add(rid)
    nodes = {}
    for b, rs in node_rute.items():
        if b not in stops_clean:
            continue
        pts = stops_clean[b]
        nodes[b] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), rs)

    with open(f'{out_dir}/nodes.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(['Id', 'Label', 'lat', 'lon', 'jumlah_rute', 'rute'])
        for b, (la, lo, rs) in sorted(nodes.items()):
            w.writerow([b, b, round(la, 7), round(lo, 7), len(rs), ' '.join(sorted(rs))])

    # 5) Edge: halte yang bersebelahan di urutan rute. Bobot = jumlah rute yang melewati segmen itu.
    edges = {}
    for rid, seq in routes.items():
        urut = [nama_bersih(s) for s in seq if nama_bersih(s) in nodes]
        for u, v in zip(urut, urut[1:]):
            if u == v:
                continue
            key = tuple(sorted((u, v)))
            edges.setdefault(key, set()).add(rid)

    with open(f'{out_dir}/edges.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(['Source', 'Target', 'Weight', 'Type', 'jarak_m', 'rute'])
        for (u, v), rs in sorted(edges.items()):
            d = haversine(nodes[u][:2], nodes[v][:2])
            w.writerow([u, v, len(rs), 'Undirected', round(d), ' '.join(sorted(rs))])

    print(f'rute: {len(routes)} | halte mentah: {len(stops_raw)} | node fisik: {len(nodes)} | edge: {len(edges)}')
    print(f'nama di rute yang dikoreksi: {len(koreksi)} | tetap tidak ketemu: {len(tidak_ketemu)}')
    for k in koreksi:
        print('  rute', k[0], '|', k[1], '->', k[2], '|', k[3])


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('Pakai: python bersihkan_kmz.py <file.kmz> <folder_keluaran>')
    main(sys.argv[1], sys.argv[2])
