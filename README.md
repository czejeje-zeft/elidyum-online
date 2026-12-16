# Iron & Oak • Director Edition • Boarding

## Latihan offline

Buka Iron-Oak-Solo.html di browser dengan WebGL 2. Pilih awak lalu tekan Mulai Latihan. Empat avatar di lobi adalah pratinjau. Hanya awak aktif yang masuk simulasi. Kapal kedua tidak berawak dan layarnya diturunkan.

WASD untuk bergerak, seret untuk menoleh, E untuk menggunakan atau melepas stasiun. Tekan V untuk memeriksa karakter atau 1–4 untuk mengganti awak latihan. Pergantian melepas stasiun dan memindahkan pemain ke titik awal awak baru. Uji Bocor Bilge memulai latihan perbaikan. Ambil papan, turun lewat palka tengah, tahan F di dekat kebocoran, lalu kembali ke pompa dan tahan W. H melipat panel kontrol.

## Multiplayer LAN

Gunakan Node.js 24 dan npm di komputer host. Dari folder hasil ekstraksi jalankan

```sh
npm ci
npm start
```

Buka http://localhost:3000 pada host. Perangkat lain di LAN tepercaya membuka alamat IP host pada port 3000. Gunakan kode ruang yang sama. Duel membutuhkan minimal satu kru per tim. Tiap tim bisa diisi 1–4 orang. Director mengamati dan tidak ikut hitungan kru. Slot kosong tidak memiliki tubuh, input atau tabrakan.

Sebelum duel, kru bebas berjalan, berlari, melompat di kapal, turun ke ruang bawah, dan memakai Pesan Tim. Kapal diam, stasiun dan boarding terkunci. Posisi terakhir dipertahankan dan stamina diisi penuh saat duel dimulai.

Jika ada admin, pilih **Mulai duel · 10 dtk** setelah kedua tim terisi. Tanpa admin, hitung mundur dimulai otomatis. Jika satu tim kosong sebelum mulai, hitung mundur dibatalkan. Jika admin keluar saat menunggu dan kedua tim siap, ruang beralih ke hitung mundur otomatis.

Jika tim kehilangan pemain terakhirnya saat duel berlangsung, simulasi berhenti sampai tim itu terisi lagi. Pemain yang keluar melepas stasiun dan mengembalikan papan yang dibawa di kapal. Masuk ulang memakai slot yang tersedia. Jika semua koneksi keluar, ruang diatur ulang. Tidak ada reservasi slot setelah putus koneksi.

## Verifikasi

npm test menjalankan tes simulasi dan koneksi lokal. npm run lint memeriksa TypeScript. npm run build membuat ulang dist dan versi latihan offline. npm run dev menjalankan server pengembangan.

## Director dan admin duel

Pilih Director → Admin, isi kode, lalu Buat Ruang. Bagikan kode ke kedua tim. Untuk penonton tambahan, pilih Director → Tonton → Tonton Duel dengan kode yang sama. Kamera setiap penonton berdiri sendiri. Admin bisa mengatur cuaca dan mereset duel. Saat admin keluar, slot admin bisa diambil oleh orang lain. Gunakan di LAN tepercaya karena kepemilikan ruang tidak terikat akun.

| Tombol | Tampilan |
| --- | --- |
| 1 | Kedua kapal dalam satu frame |
| 2 / 3 | Orbit kapal merah atau biru |
| 4 | Dari atas |
| 5 | Mata kru yang dipilih |
| 6 | Mengikuti kru yang dipilih |
| 7 | Penampang ruang bawah kapal, pilih merah atau biru |
| 9 | Interior kapal, pilih merah atau biru. Zoom untuk menyusuri ruang di bawah dek dan seret untuk melihat sekeliling. |
| 8 | Terbang bebas dengan WASD, E naik, Q turun dan Shift kiri untuk mempercepat |

Seret untuk mengarahkan kamera. Pinch, roda mouse dan tombol + dan − mengatur zoom di sembilan tampilan. Geser dua jari atau Shift + seret untuk menggeser bingkai. Mata Kru mempertahankan posisi dan arah pemain. R memusatkan kamera. C menyembunyikan HUD, Esc menampilkannya lagi. H melipat panel. Di layar sentuh, buka Tampilkan Panel bila tombol tersembunyi. Mode Bebas memiliki tombol gerak di layar.

Di latihan, pilih Director untuk mencoba kamera dan Kembali ke Kru untuk bermain lagi. Simulasi tetap berjalan. Untuk menonton duel dengan pemain lain gunakan server LAN.

## Studio

Buka panel dengan H lalu pilih Studio. Musik orisinal beralih dari berlayar ke siaga saat badai atau jarak dekat, naik saat kontak dan boarding, lalu memainkan penutup. Musik mereda sebentar saat efek penting terdengar. Atur musik, efek dan suara laut secara terpisah. Director bisa memusatkan suara pada kapal merah, biru, atau keduanya tanpa bergantung pada jarak kamera.

Auto menyesuaikan resolusi, bayangan, detail air, hujan dan partikel berdasarkan FPS. Pilih Low, Medium, High atau Ultra untuk mengunci kualitas. Studio menampilkan FPS dan ping ke server. FOV dasar dan gerak sinematik berlaku untuk Director. Pilihan disimpan di browser yang sama.

Server dan browser yang mendukung kompresi WebSocket menegosiasikannya saat tersambung. Simulasi dan pengiriman snapshot tetap 30 Hz.

## Perubahan gameplay dan visual

Sprint menguras stamina. Kurangi kecepatan untuk pulih. Saat membawa papan, tekan G atau gunakan tombol operan untuk memberikannya kepada rekan yang tangannya kosong di dek yang sama dalam jarak 2,15 meter. Posisi kru dan tekanan angin pada layar ikut memengaruhi kemiringan kapal.

Model kru bergaya stilisasi dengan gerak tangan pada kemudi dan pompa. Detail kapal mencakup layar tambahan, lambang tim dan tali-temali. Laut menampilkan jejak kapal, hujan saat badai, dan siklus pencahayaan. Pulau di kejauhan hanya latar. Mode Bilge menurunkan tampilan air laut di sisi kapal yang diperiksa tanpa mengubah simulasi.

## Boarding dan logistik

Setelah masuk latihan, pilih **Tur Interior** atau **Latihan Boarding**. Keduanya mengulang latihan dari awal dengan posisi khusus. Buka Tampilkan Panel bila kontrol dilipat. Tidak ada lawan otomatis. Untuk pertarungan antarpemain, buka dua klien LAN pada tim berbeda.

- **Tur Interior** menempatkanmu di bawah dek dengan 50 HP. Dekati lemari klinik di kiri lalu tekan E. Di ujung lorong ada gudang dan persediaan minyak untuk lentera bawah dek. Klik Logistik untuk melihat stok dan waktu sisa lentera.
- **Peti** diangkat dengan E di gudang. Kembali ke tangga lewat tengah, naik, lalu tekan E dekat rak Bekal di pagar kiri dekat palka. G mengoper peti atau papan ke rekan terdekat. Saat membawa peti, berlari, melompat dan bertarung dinonaktifkan. Muatan memengaruhi sarat kapal. Air di atas 28 ton merusak satu peti cadangan setiap 20 detik. Mesiu dan bola meriam merupakan angka inventaris game.
- **Latihan Boarding** menempatkan dua kapal berdampingan. Tekan W dan Spasi bersamaan. Jika jatuh ke laut, dekati kapal dan tekan E. Di kapal lawan, kuasai area kemudi selama 10 detik tanpa penjaga. Penjaga di area itu menahan progres. Menjauh membuat progres turun. Latihan solo menampilkan hasil tanpa mengakhiri latihan.
- **Duel LAN** memakai J untuk pukulan tangan kosong dan K untuk tangkisan. Arah hadap, jarak, stamina, jeda aksi dan ketinggian dek diperiksa server. Bantuan E dari rekan memakai satu obat. Kru yang tumbang kembali ke kapal asal setelah 14 detik bila belum ditolong. Sabotase memakai E di ruang bawah kapal lawan, butuh empat detik diam, terhenti saat bergerak atau terkena pukulan dan memiliki jeda 12 detik.
- **Director** memakai 9 untuk melihat interior. Mode 7 tetap menyediakan penampang samping. Mode 5 dan 6 mengikuti kru yang dipilih.

Nilai waktu, berat dan persediaan adalah parameter permainan yang bisa disesuaikan setelah uji keseimbangan oleh manusia. Pintu kabin kapten masih dekoratif.

## Memilih tim dan awak

Pemain membuka Pertandingan Duel, memilih ruang aktif atau mengetik kode yang sama, lalu memilih Garuda Merah atau Layar Biru. Periksa jumlah kursi yang terisi, pilih salah satu Awak Awal dan tekan Masuk ke Geladak. Peran awak menentukan titik awal dan penampilan. Kru tetap dapat berpindah tugas. Nama awak dan tim yang benar-benar didapat tampil di kiri atas.

Daftar kursi diperbarui setiap empat detik. Server memeriksa ulang saat pemain masuk. Jika awak pilihan sudah terisi, pemain mendapat kursi lain di kapal yang sama. Jika kapal penuh, server memilih kapal lain. Jika keduanya penuh, pemain menjadi penonton biasa. Untuk mengganti tim, keluar ke lobi dan masuk lagi. Admin tidak mengatur tim pemain.

Untuk mencoba di satu komputer, buka tiga tab pada alamat server yang sama. Buat ruang di tab admin, lalu masukkan satu kru merah dan satu kru biru dari dua tab lainnya. Di tab admin pilih Badai dan lihat perubahan cuaca di kedua tab kru. Reset Duel memerlukan konfirmasi.
