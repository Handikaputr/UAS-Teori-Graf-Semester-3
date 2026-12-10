# Analisis Ketahanan Jaringan Trans Jogja (Teori Graf)

Tugas UAS Teori Graf, Kelompok 2, Universitas Negeri Yogyakarta (UNY).

| Nama | NIM |
|---|---|
| Abyan Bergas | 24051130064 |
| Maulana Yudo | 24051130073 |
| Rafi Pandya | 24051130076 |
| Fahryan Amadis | 24051130077 |

## Permasalahan

Halte mana yang paling kritis di jaringan Trans Jogja, dan seberapa tahan jaringan ini kalau sebagian halte tidak bisa dipakai (ditutup, banjir, gangguan)?

## Pemodelan graf

| Unsur | Definisi |
|---|---|
| Node | Satu halte fisik (halte arah A dan B digabung jadi satu) |
| Edge | Dua halte yang bersebelahan dalam urutan rute |
| Jenis | Tak berarah, berbobot |
| Bobot edge | Jumlah rute yang melewati segmen tersebut |
| Atribut node | Koordinat (lat, lon) dan jumlah rute yang melewati |

Metode yang dipakai: degree, strength, betweenness, closeness, articulation point, bridge, dan simulasi penghapusan node (acak vs serangan terarah) dengan ukuran komponen terbesar (LCC) dan efisiensi global.

## Sumber data

Data yang dipakai: `Trans Jogja - v62.kmz` (Dishub). Berisi urutan halte tiap rute (21 rute) dan koordinat halte, cukup untuk membentuk node dan edge. Data halte dari layanan ArcGIS (GeoJSON) sempat dicek tapi tidak dipakai: hanya 267 titik (KMZ punya 553) dan tidak ada info rute.

**Link data (peta Trans Jogja, sumber file KMZ):**
link halaman penyedia (dishub) :
https://dishub.jogjaprov.go.id/layanan/trans-jogja
atau langsung menuju maps :
https://www.google.com/maps/d/u/0/viewer?mid=1mUg-NRkcCBKmpt12AQCEDhvuWlo&ll=-7.763628238170807%2C110.40382207153321&z=13

## Struktur folder

```
.
├── README.md
├── data
│   ├── raw
│   │   └── Trans Jogja - v62.kmz
│   └── processed          (dibuat otomatis oleh olah_data.py)
├── results
│   └── analysis           (dibuat otomatis oleh analisis_graf.py)
└── scripts
    ├── olah_data.py
    └── analisis_graf.py
```

## Cara pakai

Jalankan dari folder root project. Tidak perlu parameter.

**1. Install library (sekali saja)**

```
pip install pandas networkx matplotlib
```

**2. Olah data mentah**

```
python scripts/olah_data.py
```

Membaca file KMZ dari `data/raw/`, lalu menulis ke `data/processed/`:

| File | Isi |
|---|---|
| `nodes.csv` | 1 baris = 1 halte fisik (kolom Id, Label, lat, lon, jumlah_rute, rute) |
| `edges.csv` | 1 baris = 1 pasangan halte bersebelahan (Source, Target, Weight, Type, jarak_m, rute) |
| `urutan_rute.csv` | Urutan halte per rute, nama asli dan nama bersih |
| `koreksi_nama.csv` | Log nama yang dikoreksi (bukti pembersihan data) |
| `laporan.txt` | Ringkasan proses |

Hasil yang diharapkan: 21 rute, 371 node, 495 edge, 24 nama dikoreksi, 0 nama yang tetap tidak ketemu.

**3. Analisis graf**

```
python scripts/analisis_graf.py
```

Membaca `nodes.csv` dan `edges.csv`, lalu menulis ke `results/analysis/`:

| File | Isi |
|---|---|
| `sentralitas.csv` | Degree, strength, betweenness, closeness, jumlah rute, articulation point |
| `sentralitas_gephi.csv` | Sama seperti di atas, kolom kunci bernama `Id` (siap import Gephi) |
| `dampak_satu_halte.csv` | Penurunan LCC dan efisiensi kalau satu halte ditutup |
| `simulasi.csv` | Data mentah kurva ketahanan (acak vs serangan terarah) |
| `kurva_ketahanan.png` | Grafik simulasi, siap masuk slide |
| `peta_jaringan.png` | Peta jaringan, ukuran node = betweenness, merah = articulation point |

Waktu proses beberapa menit, bagian paling lama adalah serangan adaptif (betweenness dihitung ulang tiap langkah).

**Opsi tambahan (boleh diabaikan)**

| Opsi | Default | Fungsi |
|---|---|---|
| `--k` | 30 | Jumlah halte yang dihapus di simulasi |
| `--ulang` | 30 | Jumlah ulangan skenario acak |
| `--seed` | 42 | Supaya hasil acak bisa diulang |
| `--nodes`, `--edges`, `--out` | folder default | Ganti lokasi file |

Contoh: `python scripts/analisis_graf.py --ulang 10 --k 20`

## Visualisasi di Gephi (opsional)

1. File > Open `data/processed/nodes.csv`, import sebagai Nodes table.
2. Import `data/processed/edges.csv` sebagai Edges table, pilih "Append to existing workspace".
3. Data Laboratory > Import Spreadsheet > `results/analysis/sentralitas_gephi.csv` sebagai Nodes table, centang "Append to existing workspace". Atribut betweenness dan articulation_point jadi tersedia.
4. Posisi: plugin GeoLayout (Latitude = lat, Longitude = lon) supaya bentuknya mirip peta, atau ForceAtlas 2 untuk tampilan abstrak.
5. Appearance: ukuran node = betweenness, warna = articulation_point, tebal edge = Weight.
6. Tampilkan label hanya untuk 10 halte teratas, lalu export dari tab Preview.

## Keterbatasan

- Analisis murni topologi. Frekuensi bus, jam operasi, kapasitas, dan jarak jalan kaki antar halte tidak masuk model.
- Jarak antar node pada diameter dan rata-rata jalur dihitung dalam jumlah langkah (halte), bukan waktu tempuh.
- Halte arah A dan B digabung jadi satu node, dan graf dibuat tak berarah.
- Skenario "serangan" bersifat hipotetik (penutupan, banjir, gangguan), bukan prediksi kejadian.
- Typo nama halte di deskripsi rute dikoreksi lewat tabel alias di `olah_data.py`. Semua koreksi tercatat di `koreksi_nama.csv`.
- Kualitas data bergantung pada file KMZ Dishub v62. Tidak ada sumber kedua untuk memverifikasi apakah semua halte masih beroperasi.
