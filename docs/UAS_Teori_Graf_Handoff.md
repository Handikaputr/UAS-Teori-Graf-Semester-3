# Handoff: UAS Teori Graf, Social Media & Mental Health (SNA)

Dokumen ini ringkasan konteks supaya bisa dilanjut di chat baru. Tempel isi file ini di awal chat, lalu bilang mau lanjut bagian mana.

---

## 1. Soal / Tugas UAS

Bentuk kelompok (anggota sama seperti kelompok Ujian MID). Pilih satu permasalahan kehidupan sehari-hari yang bisa dimodelkan dan dianalisis dengan teori graf.

**Yang harus dijelaskan:**
1. Permasalahan yang dipilih + alasan menarik dianalisis
2. Pemodelan graf: simpul (node), sisi (edge), berarah / tak berarah / berbobot / sifat lain
3. Konsep atau metode teori graf yang dipakai + alasan pemilihan
4. Langkah penyelesaian, termasuk perhitungan/analisis pakai software
5. Hasil dan maknanya: bagaimana hasil graf menjawab permasalahan
6. Sumber data + keterbatasan analisis (kalau data simulasi/buatan, jelaskan jujur cara membuatnya)

**Software:** bebas (Gephi, VOSviewer, NetworkX, Excel, dll).
**Presentasi:** 10-15 menit, slide tidak dibatasi tapi harus ringkas, terbaca, mendukung penjelasan. Tidak perlu laporan tertulis.

**Rubrik penilaian:**

| Aspek | Bobot | Cakupan |
|---|---|---|
| Kompleksitas & kejelasan masalah | 20% | Relevan dengan kehidupan sehari-hari, tujuan analisis jelas |
| Ketepatan pemodelan & penerapan teori graf | 25% | Simpul, sisi, jenis graf, konsep/metode graf |
| Kualitas data & kejelasan sumber | 15% | Asal, cara memperoleh, keterbatasan data |
| Penggunaan software | 15% | Kesesuaian software, kejelasan hasil yang ditampilkan |
| Penjelasan hasil & kaitannya dengan masalah | 15% | Ketepatan menafsirkan hasil, kesimpulan |
| Kreativitas & penyampaian | 10% | Penyajian, keterbacaan slide, waktu 10-15 menit, jawab pertanyaan |

**Berkas yang dikumpulkan:**
- PPT (.pptx dan .pdf), wajib ada nama anggota + NIM
- Syntax program
- Link database yang digunakan

---

## 2. Kelompok

Kelompok 2, Universitas Negeri Yogyakarta (UNY)

| Nama | NIM |
|---|---|
| Abyan Bergas | 24051130064 |
| Maulana Yudo | 24051130073 |
| Rafi Pandya | 24051130076 |
| Fahryan Amadis | 24051130077 |

---

## 3. Isi PPT yang sudah ada (15 slide)

**Topik:** Sosial Media and Mental Health, Social Network Analysis

| Slide | Isi |
|---|---|
| 1 | Judul |
| 2 | Anggota kelompok + NIM |
| 3 | Penjelasan SNA. Node 2 jenis: platform (Instagram, TikTok, YouTube, dll) dan indikator mental health (depression, worries, comparison, validation, dll). Edge = hubungan platform dan level mental health dari jawaban responden. Metode: Degree Centrality, Betweenness Centrality, Weighted Network Graph, Bipartite Node Structure, Louvain |
| 4 | "Mengapa topik ini kompleks?" Hubungan tidak linear, pengguna pakai banyak platform, banyak indikator mental health, saling memengaruhi |
| 5 | Dataset: Kaggle "Social Media and Mental Health" (survei, korelasi waktu pakai sosmed dan mental well-being). Dipakai di Google Colab. Preprocessing: ambil kolom "7. What social media platforms do you commonly use?", pecah platform per responden, skala 1-5 dikonversi ke very_low, low, medium, high, very_high. Edge dibuat jika responden pakai platform tsb dan punya nilai mental health tertentu (contoh node: worries_high, depression_low, concentration_medium, validation_very_high) |
| 6 | WordCloud platform (Instagram, YouTube, Facebook, Snapchat, Discord, Twitter, Reddit, Pinterest, TikTok). Catatan di slide: hubungan antar node dibangun dari "kesamaan preferensi platform" |
| 7 | Graf bipartit (NetworkX, layout circular). Biru = platform, oranye = kategori mental |
| 8 | Gephi ForceAtlas2, node platform dan kategori mental (misal Worries_Very_Low, Depression_Medium) |
| 9 | Gephi: responden (User_N) terhubung ke platform. Platform besar: YouTube, Instagram, Facebook |
| 10 | Bar chart Degree vs Betweenness (top 10). Degree semua platform sekitar 0.85, betweenness sekitar 0.08 untuk semua platform. Node ke-10: restless_very_low (degree sekitar 0.17) |
| 11 | Louvain community detection, 3 warna komunitas. Klaim: Twitter, Instagram, Reddit, TikTok sebagai penghubung antar komunitas |
| 12 | Hasil analisis (4 poin: WordCloud, struktur graf, centrality, Louvain) |
| 13 | Kesimpulan (3 poin: non-linear/many-to-many, volume vs mediator, karakteristik per platform) |
| 14-15 | Any Question? / Thank you |

---

## 4. Masalah yang ketemu di PPT sekarang (perlu diperbaiki)

Ini bagian paling penting buat dilanjut, soalnya ngaruh ke nilai di aspek "ketepatan pemodelan", "penjelasan hasil", dan "kualitas data".

### A. Klaim "Anxiety" tidak didukung data
- Slide 12 dan 13 bilang WordCloud didominasi "Instagram, YouTube, Anxiety" dan Anxiety adalah "jembatan penghubung" (highest betweenness).
- Padahal WordCloud di slide 6 isinya cuma nama platform, tidak ada kata Anxiety.
- Node di graf juga tidak ada node "Anxiety". Indikatornya: depression, worries, restless, concentration, distraction, comparison, validation, interest, sleep issues.
- Bar chart slide 10 tidak menunjukkan Anxiety sama sekali.
- **Perlu dibuang atau dibuktikan.** Kalau tidak, ini kelihatan seperti kesimpulan yang tidak sesuai hasil.

### B. Hasil centrality tidak informatif
- Semua platform degree-nya sama (sekitar 0.85) dan betweenness sama (sekitar 0.08). Itu tanda graf bipartit hampir lengkap (hampir semua platform terhubung ke hampir semua level mental health), jadi tidak ada platform yang beda.
- Tapi slide 12-13 menyimpulkan "Instagram dan YouTube highest degree". Itu bertentangan dengan chart.
- Penyebabnya kemungkinan edge dibuat tanpa bobot (cuma ada/tidak ada), jadi frekuensi hilang.

### C. Weighted graph disebut tapi tidak dipakai
- Slide 3 menyebut "Weighted Network Graph", tapi hasilnya tidak menunjukkan bobot.
- Saran: bobot edge = jumlah responden yang pakai platform X dan punya level Y. Dari sini degree dihitung sebagai **weighted degree (strength)**, jadi platform dan indikator baru bisa dibedakan.

### D. Pemodelan tidak konsisten
- Slide 6 bilang edge dari "kesamaan preferensi platform antar responden" (itu graf one-mode / co-occurrence).
- Slide 5 dan 7 bilang bipartit platform ke mental health level.
- Slide 9 pakai bipartit responden ke platform.
- Tiga model berbeda tanpa penjelasan hubungannya. Perlu dipilih satu model utama dan yang lain dijelaskan sebagai tambahan (atau proyeksi bipartit).

### E. Klaim Louvain terlalu kuat
- "Tiap aplikasi punya ciri khas masalah masing-masing" dan "Instagram terkait validasi diri" tidak ditunjukkan oleh tabel atau angka di slide.
- Perlu tabel: komunitas, anggota platform, indikator dominan, modularity score.
- Klaim "Twitter, Instagram, Reddit, TikTok sebagai penghubung" juga belum didukung nilai betweenness.

### F. Hal yang belum ada di PPT (padahal diminta soal)
- Slide **permasalahan dan tujuan analisis** yang eksplisit (pertanyaan penelitian), sekarang cuma "mengapa kompleks".
- Slide **jenis graf** yang tegas: tak berarah, berbobot, bipartit.
- Slide **sumber data lengkap**: nama dataset, penyedia, jumlah responden, jumlah variabel, tahun, link, cara dibersihkan.
- Slide **keterbatasan**: survei mandiri (self-report), korelasi bukan kausalitas, sampel kecil dan bias populasi, konversi skala 1-5 ke kategori menghilangkan informasi, satu responden bisa pakai banyak platform jadi tidak independen.
- **Link database** dan **syntax program** (file terpisah untuk dikumpulkan).
- Nama + NIM sudah ada (slide 2), aman.
- Slide 12-13 masih teks panjang, kurang "ringkas dan terbaca".

---

## 5. Saran perbaikan (urutan prioritas)

1. Bangun ulang graf dengan **bobot edge** (jumlah responden), hitung weighted degree, betweenness, dan modularity Louvain, lalu tampilkan tabel top-N yang angkanya benar-benar beda antar node.
2. Hapus atau buktikan klaim Anxiety. Kalau ada kolom terkait kecemasan di dataset, masukkan sebagai node. Kalau tidak, ganti dengan indikator yang memang punya centrality tertinggi.
3. Tentukan satu pertanyaan utama, contoh: *"Platform mana yang paling kuat terkait dengan indikator kesehatan mental tertentu, dan indikator mana yang menjadi penghubung antar platform?"*
4. Tambah slide: tujuan, model graf, sumber data, keterbatasan, kesimpulan yang sesuai hasil.
5. Rapikan slide teks panjang jadi poin pendek + satu visual per slide. Target durasi 10-15 menit, kira-kira 12-16 slide.
6. Siapkan file kumpulan: `.pptx`, `.pdf`, `.py` / notebook Colab, link dataset Kaggle.

---

## 6. Rencana kerja lanjutan (isi saat lanjut chat)

- [ ] Cek ulang kolom dataset dan jumlah responden (jangan pakai angka dari ingatan, ambil dari file asli)
- [ ] Tulis ulang kode NetworkX: bipartit berbobot, weighted degree, betweenness, proyeksi bipartit, Louvain
- [ ] Ekspor edge list + node list untuk Gephi, atur ukuran node = weighted degree, warna = komunitas
- [ ] Susun tabel hasil + interpretasi per komunitas
- [ ] Revisi slide 3, 5, 10, 11, 12, 13; tambah slide tujuan, sumber data, keterbatasan
- [ ] Siapkan naskah presentasi + antisipasi pertanyaan dosen
- [ ] Rapikan file kumpulan (pptx, pdf, kode, link database)

---

## 7. Catatan untuk chat berikutnya

- Bahasa: Indonesia santai, singkat, langsung.
- Konteks ini tugas kuliah UAS Teori Graf, bukan soal trading.
- File PPT asli: `2_UAS_Teori_Graf__2_.pdf` (perlu diupload ulang kalau mau dibaca lagi di chat baru).
- Kalau butuh angka dataset, minta file CSV-nya dulu, jangan menebak.
