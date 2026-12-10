# Ketahanan jaringan Trans Jogja (web)

```
transjogja-web/
  index.html
  css/style.css
  js/graph.js     algoritma graf (setara analisis_graf.py)
  js/app.js       peta, tabel, simulasi
  data/
    nodes.csv     Id, lat, lon, jumlah_rute  (kolom lain boleh ada)
    edges.csv     Source, Target, Weight, jarak_m
    urutan_rute.csv  rute, urutan, nama_bersih (untuk simulasi jalur)
  serve.bat / serve.sh
```

## Cara pakai
1. Ganti isi `data/nodes.csv` dan `data/edges.csv` (nama kolom harus sama).
2. Jalankan `serve.bat` (Windows) atau `./serve.sh`, lalu buka http://localhost:8000
3. Kalau dibuka langsung lewat file://, browser memblokir fetch. Halaman akan minta kamu menyeret kedua CSV ke jendela.

Semua hitungan (degree, strength, betweenness, closeness, articulation point, bridge, dampak satu halte, simulasi)
dilakukan di browser, jadi tidak perlu menjalankan python lagi. Angka sentralitas dicocokkan dengan networkx.
Betweenness dihitung berdasarkan jumlah langkah (hop), sama seperti kolom `betweenness` di sentralitas.csv.
