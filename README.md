# Analisis Graf Trans Jogja

Repositori tugas Teori Graf untuk membangun dan menganalisis jaringan halte Trans Jogja.

## Struktur

- `data/raw/` — sumber asli (KMZ rute dan GeoJSON halte).
- `data/processed/` — hasil pembersihan dan tabel graf (CSV).
- `scripts/` — skrip pembersihan dan analisis.
- `results/analysis/` — tabel dan visualisasi hasil analisis.
- `docs/` — catatan handoff dan dokumentasi tugas.

## Menjalankan analisis

Dari direktori utama proyek, jalankan:

```bash
python scripts/analisis_graf.py --nodes data/processed/nodes.csv --edges data/processed/edges.csv --out results/analysis/
```

Skrip pembersihan halte menggunakan GeoJSON di `data/raw/` dan menyimpan CSV ke `data/processed/` secara default:

```bash
python scripts/cleanHalteData.py
```

Untuk membangun tabel rute dari KMZ:

```bash
python scripts/cleanRouteData.py "data/raw/Trans Jogja - v62.kmz" data/processed/
```
