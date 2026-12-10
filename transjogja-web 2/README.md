# Ketahanan jaringan Trans Jogja (web)

```
transjogja-web/
  index.html
  css/style.css
  js/graph.js     algoritma graf (setara analisis_graf.py)
  js/app.js       peta, tabel, simulasi
  data/
    nodes.csv        Id, lat, lon          (dipakai untuk koordinat saja)
    urutan_rute.csv  rute, urutan, nama_bersih  (sumber jaringan dan simulasi)
  serve.bat / serve.sh
```

## Cara pakai
1. Ganti isi `data/urutan_rute.csv` (dan `data/nodes.csv` kalau ada halte baru). Nama kolom harus sama.
2. Jalankan `serve.bat` (Windows) atau `./serve.sh`, lalu buka http://localhost:8000
3. Kalau dibuka langsung lewat file://, browser memblokir fetch. Halaman akan minta kamu menyeret kedua CSV (nodes.csv, urutan_rute.csv) ke jendela.

Semua hitungan (degree, strength, betweenness, closeness, articulation point, bridge, dampak satu halte, simulasi)
dilakukan di browser, jadi tidak perlu menjalankan python lagi. Angka sentralitas dicocokkan dengan networkx.
Betweenness dihitung berdasarkan jumlah langkah (hop), sama seperti kolom `betweenness` di sentralitas.csv.

## Simulasi perjalanan A ke B
Di panel "Simulasi" (kanan atas peta), tekan tombol panah "Simulasi perjalanan" untuk membuka form:
- Pilih halte asal dan tujuan (ketik nama, atau klik halte di peta lalu "Jadikan asal / tujuan").
- Dijkstra menghitung jalur terpendek berdasarkan jarak antar halte (garis lurus dari koordinat). Setelah itu rute bus tiap ruas dipilih supaya ganti bus paling sedikit. Ganti bus hanya terjadi di halte.
- "Animasi Dijkstra" menampilkan halte yang dijelajah satu per satu. "Ikuti bus" membuat kamera zoom dan mengikuti bus.
- "Serang halte di depan" menutup satu halte di sisa jalur (shift+klik halte juga bisa). Bus lanjut sampai halte berikutnya (atau putar balik kalau halte berikutnya yang ditutup), lalu jalur dihitung ulang dari situ.
- Kalau tidak ada jalur lagi, bus berhenti, dan halte yang masih terjangkau ditandai ungu.
