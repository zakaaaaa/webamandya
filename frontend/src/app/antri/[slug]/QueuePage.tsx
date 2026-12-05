'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Bell, BellOff, Check, X } from 'lucide-react'

/*
 * HALAMAN ANTREAN PELANGGAN
 *
 * Dibuka dari QR di layar antrean booth (iPad) atau standee. Alurnya,
 * keputusan pemilik 2026-12-06:
 *
 *   1. SEMUA orang memindai QR, termasuk rombongan pertama saat booth kosong.
 *   2. Satu ketukan "Ambil nomor antrean", tanpa nama, tanpa nomor HP.
 *   3. Langsung tampil tiga hal: nomor antrean, hitung mundur menuju
 *      gilirannya (strip kalau tidak ada yang ditunggu), dan pilihan frame.
 *   4. Frame yang diketuk belum tersimpan: harus ditekan "Konfirmasi frame".
 *   5. Tidak ada pembayaran di halaman ini. Di booth acara (gratis) harga
 *      tidak ditampilkan di mana pun.
 *
 * Design read: halaman tiket sekali-pakai untuk tamu acara, dibuka sambil
 * berdiri di keramaian. Bahasa visualnya bersih tapi tetap punya ciri:
 * nomor antrean tampil sebagai TIKET SOBEK (takik + garis perforasi), satu
 * aksen merah merek, huruf Poppins. VARIANCE 5 / MOTION 5 / DENSITY 3.
 *
 * Aturan yang dikunci di berkas ini:
 *   - Satu aksen saja: merah merek. Tidak ada warna kedua di mana pun.
 *   - Radius: permukaan 22px, kendali 14px (isi di dalam kendali 10px),
 *     chip dan pil bulat penuh. Tidak ada angka radius lain.
 *   - Tema terang dikunci, mengikuti sistem desain situs yang memang belum
 *     punya mode gelap. Layar HP di mall juga dibaca dalam kondisi silau.
 *   - Tanpa emoji. Simbol memakai glif ikon (lucide, sudah dipakai situs).
 *   - Gerak hanya ada kalau menyampaikan sesuatu:
 *       · isi yang baru muncul naik pelan (halaman terasa hidup, bukan macet);
 *       · TONGGAK HITUNG MUNDUR: saat sisa waktu menyentuh 60, 30, 20, dan
 *         10 detik, tiketnya berdenyut, pil di atas layar turun membawa
 *         kabarnya, dan tepi layar berkedip merah. Di 10 detik terakhir
 *         angkanya berdetak tiap detik;
 *       · tiket "giliranmu" bernapas pelan, karena tugasnya memang menarik
 *         mata dari jauh.
 *     Semuanya memakai transform/opacity saja, dan semuanya mati di bawah
 *     prefers-reduced-motion (isi dan warnanya tetap berganti).
 *   - Lapisan (z-index): lembar konfirmasi 50, kedip tepi 55, pil atas 60.
 */

const API = process.env.NEXT_PUBLIC_API_URL || 'https://api.pabrikenangan.my.id'

// Polling, bukan websocket: wifi mall dan tethering HP sering memutus koneksi
// panjang, dan permintaan pendek yang gagal cukup diulang beberapa detik lagi.
const POLL_TIKET_MS = 4000
const POLL_BOOTH_MS = 8000

// Hitung mundur berdetak sendiri di HP di antara dua pembacaan server. Tiap
// pembacaan membawa angka yang bergeser sepersekian detik (jeda jaringan);
// kalau setiap pergeseran itu dipakai, angkanya meloncat-loncat maju mundur.
// Pembacaan baru hanya menggantikan hitungan yang sedang berjalan kalau
// selisihnya lebih dari ini, artinya memang ada yang berubah di booth.
const TOLERANSI_GESER_MS = 2500

// Tonggak hitung mundur. `tingkat` 1..4 = urutan di daftar ini.
//   judul   : dipakai kalau tonggaknya dilewati tepat waktu;
//   kurang  : dipakai kalau halaman baru dibuka (atau angkanya meloncat)
//             saat sisa waktunya sudah di bawah tonggak itu;
//   ajakan  : apa yang sebaiknya dilakukan rombongan sekarang.
const TONGGAK = [
  { batas: 60, judul: '1 menit lagi', kurang: 'Kurang dari 1 menit', ajakan: 'Yuk merapat ke booth.' },
  { batas: 30, judul: '30 detik lagi', kurang: 'Kurang dari 30 detik', ajakan: 'Kumpulkan rombonganmu.' },
  { batas: 20, judul: '20 detik lagi', kurang: 'Kurang dari 20 detik', ajakan: 'Bersiap di depan booth.' },
  { batas: 10, judul: '10 detik lagi', kurang: 'Kurang dari 10 detik', ajakan: 'Giliranmu hampir tiba.' },
] as const

// Getar pendek di tiap tonggak (Android; iPhone tidak punya getar web).
const GETAR: number[][] = [[140], [90, 70, 90], [90, 70, 90], [160, 80, 160, 80, 160]]

// Berapa lama kabar tonggak bertahan di pil atas.
const LAMA_KABAR_MS = 4500

type Sekarang = { nomor: number; status: 'called' | 'serving' } | null

type Booth = {
  booth: string
  mode: 'off' | 'on' | 'closing'
  menerima_tiket: boolean
  menunggu: number
  estimasi_tunggu: number
  // Bidang di bawah ini tidak ada di backend lama.
  sekarang?: Sekarang
  gratis?: boolean
  push_aktif: boolean
  vapid_public_key: string | null
}

type Tiket = {
  ticket_id: string
  nomor: number
  kode: string
  nama: string | null
  // 'expired' = tiket hari sebelumnya, ditutup server saat hari berganti.
  status: 'waiting' | 'called' | 'serving' | 'done' | 'skipped' | 'left' | 'expired'
  posisi: number | null
  estimasi_tunggu: number | null
  frame_id: string | null
  dikabari: boolean
  // Bidang di bawah ini tidak ada di backend lama; tanpa mereka halaman
  // jatuh ke perilaku lama (estimasi diam, kode ditampilkan).
  hitung_mundur?: boolean
  sekarang?: Sekarang
  sisa_sesi?: number | null
  pakai_kode?: boolean
  gratis?: boolean
  // Dihitung di HP saat jawaban tiba: saat (ms) hitungannya mencapai nol.
  // null = tidak sedang berdetak.
  target: number | null
  targetSesi: number | null
}

type Frame = { id: string; name: string; thumbnail_url: string | null; image_url: string | null; category_id: string | null }
// harga = harga sesi efektif kategori (server sudah menjatuhkannya ke harga
// setelan kalau kosong). Tidak dikirim sama sekali untuk booth gratis.
type KategoriFrame = { id: string; name: string; harga?: number }
type Katalog = { frames: Frame[]; kategori: KategoriFrame[]; hargaDefault?: number }

// Kabar tonggak yang sedang (atau baru saja) tampil. tingkat 5 = dipanggil.
type Ledakan = { saat: number; tingkat: number; tepat: boolean }

const rupiah = (n: number) => `Rp${n.toLocaleString('id-ID')}`

// Keadaan notifikasi yang DITAMPILKAN APA ADANYA. Kegagalan terburuk fitur ini
// bukan push yang tidak terkirim, melainkan orang yang menjauh dari tenant
// karena mengira akan dikabari padahal izinnya mati.
type Kabar = 'memuat' | 'belum' | 'aktif' | 'ditolak' | 'tak-didukung'

const C = {
  aksen: '#D42B22',
  aksenTua: '#B0201A',
  teks: '#150C09',
  teks2: '#5C463D',
  // Sama dengan --pk-text-3 situs: 5,3:1 di atas latar halaman (lolos AA
  // untuk huruf kecil; warna sebelumnya hanya 4,2:1).
  teks3: '#7A6259',
  ground: '#FAF7F5',
  papan: '#FFFFFF',
  garis: 'rgba(21,12,9,0.10)',
  garisTipis: 'rgba(21,12,9,0.06)',
}

const R_PERMUKAAN = 22
const R_KENDALI = 14
const R_ISI = 10

const EASE = 'cubic-bezier(.16,1,.3,1)'

const GAYA = `
  /* Situs ini tidak punya reset CSS global. Tanpa dua baris ini <body>
     membawa margin 8px dan setiap <p> membawa margin 1em di atas dan
     bawahnya, sehingga semua jarak di halaman ini melar dari yang ditulis.
     Jarak yang diinginkan ditulis sendiri di tiap elemen. */
  html, body { margin:0; padding:0; }
  .q-akar p, .q-akar h1, .q-akar h2 { margin:0; padding:0; }
  /* Awas spesifisitas: aturan di atas (kelas + elemen) mengalahkan kelas
     tunggal. Kelas yang memberi margin pada <p> ditulis ".q-akar .nama"
     supaya menang; kalau tidak, marginnya diam-diam jadi nol. */
  .q-akar button { -webkit-tap-highlight-color:transparent; }
  .q-akar :focus-visible { outline:2px solid ${C.aksen}; outline-offset:3px; }

  .q-kolom { max-width:440px; margin:0 auto; box-sizing:border-box;
             /* env() supaya isi tidak tertutup home indicator iPhone maupun
                takik layar saat HP dimiringkan. Atasnya juga: layout situs
                memakai viewport-fit=cover, jadi saat halaman dibuka dari
                pemindai QR (Kamera/Foto) jam dan tombol "kembali" iPhone
                menumpang di atas isi halaman dan menutupi logonya. */
             padding:calc(22px + env(safe-area-inset-top)) max(20px, env(safe-area-inset-right))
                     calc(56px + env(safe-area-inset-bottom))
                     max(20px, env(safe-area-inset-left)); }
  .q-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }

  /* ── Isi yang baru muncul naik pelan. fill-mode "backwards" (bukan
        "both"): sesudah selesai, animasinya lepas tangan sehingga :active
        dan transform lain di elemen itu tetap bekerja. ── */
  @keyframes q-naik { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
  .q-masuk { animation:q-naik .55s ${EASE} backwards; animation-delay:calc(var(--i, 0) * 70ms); }

  /* ── Tombol ── */
  .q-btn { border:none; font-family:inherit; font-weight:700; cursor:pointer; box-sizing:border-box;
           width:100%; min-height:56px; padding:15px 20px; font-size:16px; line-height:1.25;
           border-radius:${R_KENDALI}px; display:flex; align-items:center; justify-content:center; gap:10px;
           transition:transform .16s ${EASE}, background-color .18s ease; }
  .q-btn:active { transform:scale(.98); }
  .q-btn:disabled { opacity:.55; cursor:default; transform:none; }
  .q-btn-utama { background:${C.aksen}; color:#fff; box-shadow:0 12px 24px -14px rgba(212,43,34,.7); }
  .q-btn-utama:active { background:${C.aksenTua}; }
  .q-btn-kedua { background:${C.papan}; color:${C.teks}; font-weight:600; font-size:15px;
                 box-shadow:inset 0 0 0 1px ${C.garis}; }
  .q-tautan { display:block; margin:10px auto 0; background:none; border:none; color:${C.teks3};
              font-size:13px; font-family:inherit; cursor:pointer; padding:12px;
              text-decoration:underline; text-underline-offset:3px; }

  .q-skel { background:linear-gradient(90deg, rgba(21,12,9,.05), rgba(21,12,9,.10), rgba(21,12,9,.05));
            background-size:200% 100%; animation:q-kilau 1.3s ease-in-out infinite;
            border-radius:${R_PERMUKAAN}px; }
  @keyframes q-kilau { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }

  /* ── Kipas frame di layar awal: tiga frame asli booth ini ── */
  .q-kipas { position:relative; height:182px; margin:20px 0 4px; }
  .q-kipas-kartu { position:absolute; left:50%; top:8px; width:100px; margin-left:-50px; aspect-ratio:2/3;
                   padding:4px; box-sizing:border-box; background:${C.papan}; border-radius:${R_KENDALI}px;
                   box-shadow:0 16px 30px -18px rgba(74,30,18,.5), 0 0 0 1px ${C.garisTipis};
                   transform:translate(var(--tx), var(--ty)) rotate(var(--rot));
                   animation:q-kipas .75s ${EASE} backwards; animation-delay:calc(160ms + var(--i, 0) * 90ms); }
  .q-kipas-kartu img { width:100%; height:100%; object-fit:cover; border-radius:${R_ISI}px; display:block; }
  .q-kipas-kiri   { --tx:-76px; --ty:12px; --rot:-9deg; }
  .q-kipas-tengah { --tx:0px;   --ty:0px;  --rot:0deg; z-index:1; }
  .q-kipas-kanan  { --tx:76px;  --ty:12px; --rot:9deg; }
  @keyframes q-kipas { from { opacity:0; transform:translate(0, 20px) rotate(0deg) scale(.9); }
                       to   { opacity:1; transform:translate(var(--tx), var(--ty)) rotate(var(--rot)); } }
  /* HP pendek: tombol "Ambil nomor" harus tetap terlihat tanpa menggulir. */
  @media (max-height:640px) { .q-kipas { display:none; } }

  /* ── Tiket ── */
  .q-tiket { position:relative; background:${C.papan}; border:1px solid ${C.garisTipis};
             border-radius:${R_PERMUKAAN}px;
             box-shadow:0 1px 0 rgba(21,12,9,.03), 0 22px 40px -28px rgba(74,30,18,.4); }
  .q-tiket-panggil { background:${C.aksen}; color:#fff; border-color:${C.aksen};
                     box-shadow:0 24px 44px -24px rgba(212,43,34,.75);
                     animation:q-muncul .6s cubic-bezier(.34,1.4,.64,1) backwards,
                               q-napas 2.4s ease-in-out .7s infinite; }
  @keyframes q-muncul { from { opacity:0; transform:scale(.92); } to { opacity:1; transform:none; } }
  @keyframes q-napas { 0%, 100% { transform:scale(1); } 50% { transform:scale(1.014); } }
  .q-nomor { font-size:clamp(64px, 22vw, 92px); font-weight:800; line-height:.92;
             letter-spacing:-.045em; color:${C.aksen}; font-variant-numeric:tabular-nums; }
  .q-tiket-panggil .q-nomor { color:#fff; }

  /* Garis sobek + dua takik setengah lingkaran di tepi tiket. */
  /* z-index: takik dan sumbunya harus tergambar DI ATAS rona merah badan
     tiket (elemen sesudahnya), bukan tertutup olehnya. */
  .q-sobek { position:relative; z-index:1; height:0; margin:0 24px; border-top:2px dashed rgba(21,12,9,.14); }
  .q-tiket-panggil .q-sobek { border-top-color:rgba(255,255,255,.42); }
  .q-takik { position:absolute; top:-12px; width:12px; height:22px; overflow:hidden; }
  .q-takik::before { content:''; position:absolute; top:0; width:22px; height:22px; border-radius:50%;
                     background:${C.ground}; box-shadow:inset 0 0 0 1px ${C.garisTipis}; }
  .q-takik-kiri { left:-25px; }  .q-takik-kiri::before { left:-11px; }
  .q-takik-kanan { right:-25px; } .q-takik-kanan::before { right:-11px; }
  /* Menit terakhir: garis sobeknya menjadi sumbu yang memendek. */
  .q-sumbu { position:absolute; left:0; right:0; top:-3px; height:4px; border-radius:2px; background:${C.aksen};
             transform-origin:left center; transition:transform .5s linear; }

  .q-badan { position:relative; overflow:hidden; padding:20px 24px 22px;
             border-radius:0 0 ${R_PERMUKAAN - 1}px ${R_PERMUKAAN - 1}px; }
  /* Rona merah yang menebal tiap tonggak. Yang dianimasikan opacity-nya. */
  .q-badan::before { content:''; position:absolute; inset:0; background:rgba(212,43,34,.11);
                     opacity:0; transition:opacity .6s ease; pointer-events:none; }
  .q-t1::before { opacity:.45; } .q-t2::before { opacity:.65; }
  .q-t3::before { opacity:.85; } .q-t4::before { opacity:1; }
  /* Dua nilai bersebelahan. Anaknya berurutan nilai, label, nilai, label
     dan mengalir per KOLOM: kedua nilai duduk di satu baris (garis dasar
     hurufnya sejajar walau ukurannya beda), kedua label di baris berikutnya
     (tetap sejajar walau salah satunya turun baris di HP sempit). */
  .q-dua { position:relative; display:grid; grid-auto-flow:column; grid-template-rows:auto auto;
           grid-template-columns:minmax(0,1fr) fit-content(48%); column-gap:16px; align-items:baseline; }
  .q-dua-tunggal { grid-template-columns:minmax(0,1fr); }
  .q-statistik { display:grid; grid-auto-flow:column; grid-template-rows:auto auto;
                 grid-template-columns:minmax(0,1fr) 1px minmax(0,1fr); column-gap:18px;
                 align-items:baseline; margin:20px 0; }
  .q-statistik-garis { grid-row:1 / span 2; align-self:stretch; background:${C.garis}; }
  .q-angka { font-size:28px; font-weight:800; line-height:1; letter-spacing:-.03em; font-variant-numeric:tabular-nums; }
  .q-waktu { font-weight:800; line-height:1; letter-spacing:-.03em; color:${C.teks};
             /* Angka selebar tetap: tanpa ini hitung mundurnya bergoyang
                kiri-kanan tiap detik karena "1" lebih sempit daripada "0". */
             font-variant-numeric:tabular-nums; transition:color .4s ease; }
  .q-t4 .q-waktu { color:${C.aksen}; }
  .q-kecil { font-size:12.5px; line-height:1.4; color:${C.teks3}; }
  .q-akar .q-kecil { margin-top:6px; }
  .q-tiket-panggil .q-kecil { color:rgba(255,255,255,.88); }
  .q-nilai { font-size:clamp(20px, 6.4vw, 26px); font-weight:800; line-height:1.1; letter-spacing:-.02em;
             font-variant-numeric:tabular-nums; }
  .q-kalimat { position:relative; font-size:13px; line-height:1.5; color:${C.teks2}; }
  .q-ajakan { position:relative; font-size:15px; line-height:1.4; font-weight:700; color:${C.aksenTua}; }
  .q-akar .q-kalimat, .q-akar .q-ajakan { margin-top:14px; }

  /* ── Tonggak hitung mundur ── */
  /* Angka melompat sekali saat tonggak dilewati... */
  .q-lompat { display:inline-block; transform-origin:left center; animation:q-lompat .7s cubic-bezier(.34,1.56,.64,1); }
  @keyframes q-lompat { 0% { transform:scale(1); } 35% { transform:scale(1.2); } 100% { transform:scale(1); } }
  /* ...dan berdetak tiap detik di 10 detik terakhir. */
  .q-detak { display:inline-block; transform-origin:left center; animation:q-detak .45s ${EASE}; }
  @keyframes q-detak { from { transform:scale(1.1); } to { transform:scale(1); } }
  /* Dua cincin yang melebar dari angka. */
  .q-riak { position:absolute; left:52px; top:42px; width:64px; height:64px; margin:-32px 0 0 -32px;
            border-radius:50%; border:2px solid ${C.aksen}; opacity:0; pointer-events:none;
            animation:q-riak 1.1s ${EASE}; }
  .q-riak-dua { animation-delay:.18s; }
  @keyframes q-riak { from { opacity:.6; transform:scale(.4); } to { opacity:0; transform:scale(4.6); } }
  /* Tepi layar berkedip: tertangkap mata walau HP hanya dilirik. */
  .q-kilat { position:fixed; inset:0; z-index:55; pointer-events:none; opacity:0;
             box-shadow:inset 0 0 0 5px ${C.aksen}, inset 0 0 70px rgba(212,43,34,.32);
             animation:q-kilat 1.2s ease-out; }
  .q-kilat-dua { animation:q-kilat-dua 1.5s ease-out; }
  @keyframes q-kilat { 0% { opacity:0; } 22% { opacity:1; } 100% { opacity:0; } }
  @keyframes q-kilat-dua { 0% { opacity:0; } 16% { opacity:1; } 42% { opacity:.15; } 58% { opacity:1; } 100% { opacity:0; } }

  /* ── Pil atas: kabar tonggak, dan ringkasan tiket saat tiketnya
        tergulir keluar layar (misalnya sedang memilih frame). ── */
  .q-pil { position:fixed; z-index:60; left:12px; right:12px; top:calc(10px + env(safe-area-inset-top));
           max-width:416px; margin:0 auto; box-sizing:border-box; padding:10px 16px 10px 10px;
           display:flex; align-items:center; gap:12px; text-align:left; font-family:inherit; cursor:pointer;
           border:none; border-radius:${R_PERMUKAAN}px; background:${C.papan}; color:${C.teks};
           box-shadow:0 0 0 1px ${C.garis}, 0 18px 36px -18px rgba(74,30,18,.55);
           transform:translateY(-150%); opacity:0; pointer-events:none;
           transition:transform .5s ${EASE}, opacity .3s ease, background-color .3s ease, color .3s ease; }
  .q-pil-tampil { transform:none; opacity:1; pointer-events:auto; }
  .q-pil-merah { background:${C.aksen}; color:#fff; box-shadow:0 18px 36px -16px rgba(212,43,34,.8); }
  .q-pil-nomor { flex-shrink:0; min-width:44px; height:44px; padding:0 8px; box-sizing:border-box;
                 border-radius:${R_KENDALI}px; background:${C.aksen}; color:#fff;
                 display:flex; align-items:center; justify-content:center;
                 font-size:20px; font-weight:800; letter-spacing:-.03em; font-variant-numeric:tabular-nums;
                 transition:background-color .3s ease, color .3s ease; }
  .q-pil-merah .q-pil-nomor { background:#fff; color:${C.aksen}; }
  .q-pil-judul { display:block; font-size:17px; font-weight:800; line-height:1.2; letter-spacing:-.01em;
                 font-variant-numeric:tabular-nums; }
  .q-pil-sub { display:block; font-size:12.5px; line-height:1.35; margin-top:1px; opacity:.86; }

  /* ── Pilihan frame ── */
  .q-chip { padding:8px 15px; border-radius:999px; cursor:pointer; font-size:13.5px; font-weight:600;
            font-family:inherit; background:${C.papan}; color:${C.teks2}; border:none;
            box-shadow:inset 0 0 0 1px ${C.garis}; transition:background-color .18s ease, color .18s ease; }
  .q-chip-nyala { background:${C.teks}; color:#fff; box-shadow:none; }
  .q-frame { position:relative; border:none; padding:4px; background:${C.papan}; cursor:pointer;
             border-radius:${R_KENDALI}px; box-shadow:inset 0 0 0 1px ${C.garisTipis};
             transition:transform .16s ${EASE};
             animation:q-naik .5s ${EASE} backwards; animation-delay:calc(var(--i, 0) * 45ms); }
  .q-frame:active { transform:scale(.96); }
  .q-frame img { width:100%; aspect-ratio:2/3; object-fit:cover; border-radius:${R_ISI}px; display:block; }
  .q-frame-pakai { box-shadow:inset 0 0 0 2px ${C.aksen}; }
  .q-frame-cek { position:absolute; top:-6px; right:-6px; width:22px; height:22px; border-radius:50%;
                 background:${C.aksen}; color:#fff; display:flex; align-items:center; justify-content:center;
                 box-shadow:0 0 0 2px ${C.ground}; }

  /* ── Lembar konfirmasi ── */
  .q-latar { position:fixed; inset:0; z-index:50; background:rgba(21,12,9,.5);
             display:flex; align-items:flex-end; justify-content:center; animation:q-pudar .25s ease; }
  .q-lembar { background:${C.ground}; width:100%; max-width:440px; max-height:92dvh; overflow-y:auto;
              box-sizing:border-box; border-radius:${R_PERMUKAAN}px ${R_PERMUKAAN}px 0 0;
              padding:18px 20px calc(22px + env(safe-area-inset-bottom));
              animation:q-lembar .38s ${EASE}; }
  @keyframes q-pudar { from { opacity:0; } to { opacity:1; } }
  @keyframes q-lembar { from { transform:translateY(100%); } to { transform:none; } }

  /* Semua gerak mati; isi, warna, dan pil tetap berganti seperti biasa. */
  @media (prefers-reduced-motion: reduce) {
    .q-akar *, .q-akar *::before, .q-akar *::after { animation:none !important; transition:none !important; }
  }
`

function menitDari(detik: number | null | undefined) {
  if (detik == null) return null
  return Math.max(1, Math.round(detik / 60))
}

// 07:42, atau 1:07:42 kalau lebih dari satu jam.
function jamMenit(detik: number) {
  const j = Math.floor(detik / 3600)
  const m = Math.floor((detik % 3600) / 60)
  const d = String(detik % 60).padStart(2, '0')
  return j > 0 ? `${j}:${String(m).padStart(2, '0')}:${d}` : `${String(m).padStart(2, '0')}:${d}`
}

// Saat (ms) sebuah hitung mundur mencapai nol, atau null kalau angkanya
// sedang tidak berdetak. `ref` menyimpan hitungan yang sedang berjalan supaya
// pembacaan berikutnya tidak menggesernya tanpa alasan (TOLERANSI_GESER_MS).
function jangkar(ref: { current: number | null }, detik: number | null | undefined, berdetak: boolean, kini: number) {
  if (detik == null || !berdetak) {
    ref.current = null
    return null
  }
  const baru = kini + detik * 1000
  if (ref.current != null && Math.abs(baru - ref.current) < TOLERANSI_GESER_MS) return ref.current
  ref.current = baru
  return baru
}

// Sisa detik pada saat `saat`: dari hitungan yang berdetak kalau ada, kalau
// tidak dari angka diam kiriman server.
function sisaPada(target: number | null, diam: number | null | undefined, saat: number) {
  return target != null ? Math.max(0, Math.round((target - saat) / 1000)) : (diam ?? null)
}

// Tingkat tonggak (0 = belum dekat, 1..4 = sudah melewati 60/30/20/10 detik).
// Perkiraan yang DIAM tidak dihitung dekat, kecuali sudah nol: itu artinya
// timer sesi di depan sudah habis dan rombongannya tinggal beres-beres.
function tingkatDari(sisa: number | null, berdetak: boolean) {
  if (sisa == null) return 0
  if (!berdetak && sisa > 0) return 0
  return sisa <= 10 ? 4 : sisa <= 20 ? 3 : sisa <= 30 ? 2 : sisa <= 60 ? 1 : 0
}

// VAPID dikirim sebagai base64url; PushManager menuntut Uint8Array.
function kunciKeBytes(base64url: string) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const b64 = (base64url + pad).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

// iOS hanya mengizinkan Web Push kalau halamannya sudah ditambahkan ke Layar
// Utama. Menyuruh pengunjung photobooth melakukan itu tidak realistis, jadi
// kasus ini dideteksi dan dijawab jujur, bukan dibiarkan gagal diam-diam.
function iosTanpaPush() {
  if (typeof window === 'undefined') return false
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
  const standalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true
  return ios && !standalone
}

// Penanda peramban. Tanpa formulir nama/HP, inilah satu-satunya yang membuat
// ketukan kedua (atau halaman yang dimuat ulang) mengembalikan nomor yang
// sama alih-alih menerbitkan nomor baru untuk rombongan yang sama.
function fingerprint() {
  const kunci = 'antri:fp'
  try {
    let fp = localStorage.getItem(kunci)
    if (!fp) {
      // randomUUID hanya ada di konteks aman (https).
      fp = typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `fp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
      localStorage.setItem(kunci, fp)
    }
    return fp
  } catch {
    return null
  }
}

function keAtas() {
  const tenang = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: 0, behavior: tenang ? 'auto' : 'smooth' })
}

// Urutan muncul, dipakai animation-delay .q-masuk / .q-frame.
const urut = (i: number) => ({ '--i': i }) as CSSProperties

// "Strip" untuk nilai yang memang tidak ada (tidak ada yang ditunggu).
// Digambar sebagai batang, bukan karakter tanda hubung: tebalnya ikut huruf
// di sekitarnya dan pembaca layar mendapat kalimatnya.
function Strip({ label }: { label: string }) {
  return (
    <span role="img" aria-label={label} data-strip style={{
      display: 'inline-block', width: '0.62em', height: '0.15em', borderRadius: '0.08em',
      background: 'currentColor', verticalAlign: 'middle', marginBottom: '0.12em',
    }} />
  )
}

const LABEL: CSSProperties = { fontSize: 11.5, fontWeight: 700, letterSpacing: '.09em' }
const JUDUL: CSSProperties = { fontSize: 'clamp(25px, 7.4vw, 30px)', fontWeight: 800, lineHeight: 1.14, letterSpacing: '-.025em' }
const PARAGRAF: CSSProperties = { fontSize: 14.5, color: C.teks2, lineHeight: 1.6 }

export default function QueuePage({ slug, boothName }: { slug: string; boothName: string }) {
  const [booth, setBooth] = useState<Booth | null>(null)
  const [tiket, setTiket] = useState<Tiket | null>(null)
  // null = katalog frame masih dimuat.
  const [katalog, setKatalog] = useState<Katalog | null>(null)
  const [kabar, setKabar] = useState<Kabar>('memuat')
  const [sibuk, setSibuk] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)

  const kunciTiket = `antri:${slug}:tiket`
  const statusSebelum = useRef<string | null>(null)
  const targetTunggu = useRef<number | null>(null)
  const targetSesi = useRef<number | null>(null)

  const muatBooth = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/queue/${slug}`, { cache: 'no-store' })
      if (r.ok) setBooth(await r.json())
    } catch {
      // Jaringan tenant sering putus-nyambung; pertahankan tampilan terakhir.
    }
  }, [slug])

  const muatTiket = useCallback(async (id: string) => {
    try {
      const r = await fetch(`${API}/api/queue/${slug}/t/${id}`, { cache: 'no-store' })
      if (r.status === 404) {
        localStorage.removeItem(kunciTiket)
        setTiket(null)
        return
      }
      if (!r.ok) return
      const data = await r.json()
      const kini = Date.now()

      // 'expired' WAJIB ada di daftar ini: tanpanya, tiket kemarin tetap
      // dirender sebagai antrean aktif meski booth-nya sudah tutup.
      if (['done', 'skipped', 'left', 'expired'].includes(data.status)) {
        localStorage.removeItem(kunciTiket)
      }
      setTiket({
        ...data,
        target: jangkar(
          targetTunggu,
          data.status === 'waiting' ? data.estimasi_tunggu : null,
          data.hitung_mundur === true,
          kini,
        ),
        // Timer sesi sendiri: berdetak selama kios masih melaporkannya.
        targetSesi: jangkar(
          targetSesi,
          data.status === 'serving' ? data.sisa_sesi : null,
          typeof data.sisa_sesi === 'number' && data.sisa_sesi > 0,
          kini,
        ),
      })
    } catch {
      /* abaikan, coba lagi di tik berikutnya */
    }
  }, [slug, kunciTiket])

  useEffect(() => {
    muatBooth()
    const id = localStorage.getItem(kunciTiket)
    if (id) muatTiket(id)

    if (iosTanpaPush()) setKabar('tak-didukung')
    else if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) setKabar('tak-didukung')
    else if (Notification.permission === 'denied') setKabar('ditolak')
    else setKabar('belum')
  }, [muatBooth, muatTiket, kunciTiket])

  // Katalog frame dimuat sekali saat halaman dibuka, bukan sesudah nomor
  // terbit: tiga frame pertamanya menjadi gambar di layar awal, dan begitu
  // nomor didapat kisi pilihannya sudah ada tanpa menunggu lagi.
  useEffect(() => {
    let batal = false
    ;(async () => {
      try {
        const r = await fetch(`${API}/api/queue/${slug}/frames`, { cache: 'no-store' })
        if (!r.ok) throw new Error('gagal')
        const j = await r.json()
        if (batal) return
        setKatalog({
          frames: j.frames || [],
          kategori: j.categories || [],
          hargaDefault: typeof j.harga_default === 'number' ? j.harga_default : undefined,
        })
      } catch {
        if (!batal) setKatalog({ frames: [], kategori: [] })
      }
    })()
    return () => { batal = true }
  }, [slug])

  useEffect(() => {
    const aktif = tiket && ['waiting', 'called', 'serving'].includes(tiket.status)
    const t = setInterval(() => {
      if (aktif && tiket) muatTiket(tiket.ticket_id)
      else muatBooth()
    }, aktif ? POLL_TIKET_MS : POLL_BOOTH_MS)
    return () => clearInterval(t)
  }, [tiket, muatTiket, muatBooth])

  // Pengunjung yang halamannya masih terbuka di tangan tidak menerima
  // notifikasi sistem (browser menahannya saat tab aktif), jadi perubahan
  // status harus terasa dari halaman itu sendiri.
  useEffect(() => {
    if (!tiket) return
    if (statusSebelum.current === 'waiting' && tiket.status === 'called') {
      try { navigator.vibrate?.([200, 100, 200, 100, 400]) } catch { /* tidak semua HP punya */ }
    }
    statusSebelum.current = tiket.status
  }, [tiket])

  // Satu ketukan, tanpa isian. Rombongan pertama pun lewat sini: saat booth
  // kosong nomornya langsung dipanggil dan halaman menampilkan "giliranmu".
  async function ambilNomor() {
    setSibuk(true); setGalat(null)
    try {
      const r = await fetch(`${API}/api/queue/${slug}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fingerprint: fingerprint() }),
      })
      const data = await r.json()
      if (!r.ok) { setGalat(data.message || 'Gagal mengambil nomor.'); muatBooth(); return }
      localStorage.setItem(kunciTiket, data.ticket_id)
      await muatTiket(data.ticket_id)
      window.scrollTo({ top: 0 })
    } catch {
      setGalat('Tidak bisa terhubung. Cek sinyal lalu coba lagi.')
    } finally {
      setSibuk(false)
    }
  }

  async function nyalakanKabar() {
    if (!tiket || !booth?.vapid_public_key) return
    setSibuk(true)
    try {
      // Izin diminta lewat tap eksplisit, bukan otomatis saat halaman terbuka.
      // Prompt otomatis sering diblokir Chrome diam-diam, dan pengunjung tidak
      // pernah tahu notifikasinya mati.
      const izin = await Notification.requestPermission()
      if (izin !== 'granted') { setKabar('ditolak'); return }

      const reg = await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
      const langganan = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: kunciKeBytes(booth.vapid_public_key),
      })
      const r = await fetch(`${API}/api/queue/${slug}/t/${tiket.ticket_id}/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: langganan.toJSON() }),
      })
      setKabar(r.ok ? 'aktif' : 'belum')
      if (r.ok) setTiket({ ...tiket, dikabari: true })
    } catch {
      setKabar('tak-didukung')
    } finally {
      setSibuk(false)
    }
  }

  async function batalkan() {
    if (!tiket) return
    setSibuk(true)
    try {
      await fetch(`${API}/api/queue/${slug}/t/${tiket.ticket_id}/leave`, { method: 'POST' })
      localStorage.removeItem(kunciTiket)
      setTiket(null)
      muatBooth()
    } finally { setSibuk(false) }
  }

  const aktif = tiket && ['waiting', 'called', 'serving'].includes(tiket.status)
  const kabarAktif = kabar === 'aktif' || tiket?.dikabari
  // Frame masih bisa dipilih dari HP selama sesinya belum dimulai di kios.
  // Sesudah itu kios sudah membaca pilihannya; mengubahnya di sini tidak
  // berpengaruh apa-apa dan hanya membingungkan.
  const bisaPilihFrame = tiket && (tiket.status === 'waiting' || tiket.status === 'called')

  return (
    <div className="q-akar" style={{
      minHeight: '100dvh', background: C.ground, color: C.teks, fontFamily: "'Poppins',sans-serif",
      // Tiket "giliranmu" bernapas dengan scale(1.014). Tiket itu selebar
      // kolom, jadi 1,4% itu keluar beberapa piksel di kiri-kanan dan
      // memunculkan geser-samping di HP: halaman jadi goyang tiap 2 detik
      // persis saat orang paling butuh membaca layarnya.
      overflowX: 'hidden',
    }}>
      <style>{GAYA}</style>

      <div className="q-kolom">
        <header className="q-masuk" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 20,
        }}>
          <img src="/logo-pk.webp" alt="Pabrik Kenangan" width={196} height={110}
            style={{ width: 86, height: 'auto', display: 'block', flexShrink: 0 }} />
          <p style={{ fontSize: 13, color: C.teks3, lineHeight: 1.35, textAlign: 'right', minWidth: 0 }}>{boothName}</p>
        </header>

        {/* Muat awal: kerangka seukuran isi aslinya, bukan pemintal generik */}
        {!booth && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div className="q-skel" style={{ height: 34, width: '78%', borderRadius: R_ISI }} />
            <div className="q-skel" style={{ height: 18, width: '92%', borderRadius: R_ISI }} />
            <div className="q-skel" style={{ height: 168, marginTop: 8 }} />
            <div className="q-skel" style={{ height: 56, borderRadius: R_KENDALI }} />
          </div>
        )}

        {/* ── PUNYA NOMOR: tiket, kabar, pilihan frame ── */}
        {booth && aktif && tiket && (
          <>
            <KartuTiket tiket={tiket} />

            {tiket.status === 'waiting' && (
              <div className="q-masuk" style={{ ...urut(1), marginTop: 12 }}>
                {kabarAktif ? (
                  <p style={{
                    display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5, color: C.teks2,
                    padding: '14px 16px', lineHeight: 1.5,
                  }}>
                    <Bell size={17} strokeWidth={2} color={C.aksen} style={{ flexShrink: 0 }} />
                    Kami kabari lewat HP ini saat giliranmu tiba.
                  </p>
                ) : kabar === 'belum' ? (
                  <button className="q-btn q-btn-kedua" onClick={nyalakanKabar} disabled={sibuk || !booth.vapid_public_key}>
                    <Bell size={17} strokeWidth={2} color={C.aksen} /> Kabari saya di HP ini
                  </button>
                ) : (
                  <p style={{
                    display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, color: C.teks2,
                    padding: '14px 16px', lineHeight: 1.55,
                  }}>
                    <BellOff size={17} strokeWidth={2} color={C.teks3} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      <strong style={{ color: C.teks }}>Notifikasi tidak aktif di HP ini.</strong>{' '}
                      Jangan jauh dari booth, atau biarkan halaman ini terbuka.
                    </span>
                  </p>
                )}
              </div>
            )}

            {bisaPilihFrame && (
              <PilihFrame
                slug={slug}
                ticketId={tiket.ticket_id}
                frameId={tiket.frame_id}
                katalog={katalog}
                onTerkonfirmasi={(id) => setTiket((t) => (t ? { ...t, frame_id: id } : t))}
              />
            )}

            {tiket.status === 'waiting' && (
              <button className="q-tautan" onClick={batalkan} disabled={sibuk}>
                Batalkan antrean
              </button>
            )}
          </>
        )}

        {/* ── TIKET SUDAH TUNTAS ── */}
        {booth && tiket && !aktif && (
          <section className="q-masuk" style={urut(1)}>
            <h1 style={JUDUL}>
              {tiket.status === 'done' ? 'Sesimu sudah selesai'
                : tiket.status === 'skipped' ? 'Nomormu terlewat'
                : tiket.status === 'expired' ? 'Nomor ini sudah tidak berlaku'
                : 'Antrean dibatalkan'}
            </h1>
            <p style={{ ...PARAGRAF, margin: '10px 0 24px' }}>
              {tiket.status === 'skipped' ? 'Nomormu dipanggil tapi belum ada yang datang. Temui petugas di booth.'
                : tiket.status === 'expired' ? 'Nomor antrean hanya berlaku di hari yang sama.'
                : 'Terima kasih sudah berfoto bersama kami.'}
            </p>
            <button className="q-btn q-btn-utama" onClick={() => { setTiket(null); muatBooth() }}>
              Ambil nomor baru <ArrowRight size={18} strokeWidth={2.4} />
            </button>
          </section>
        )}

        {/* ── BELUM PUNYA NOMOR ── */}
        {booth && !tiket && (
          booth.mode === 'off' ? (
            <section className="q-masuk" style={urut(1)}>
              <h1 style={JUDUL}>Antrean belum dibuka</h1>
              <p style={{ ...PARAGRAF, marginTop: 10 }}>
                Tidak perlu nomor antrean. Langsung datang saja ke booth dan mulai berfoto.
              </p>
            </section>
          ) : !booth.menerima_tiket ? (
            <section className="q-masuk" style={urut(1)}>
              <h1 style={JUDUL}>
                {booth.mode === 'closing' ? 'Antrean sudah ditutup' : 'Antrean sedang penuh'}
              </h1>
              <p style={{ ...PARAGRAF, marginTop: 10 }}>
                {booth.mode === 'closing'
                  ? 'Pengambilan nomor hari ini sudah ditutup. Temui petugas di booth.'
                  : `Ada ${booth.menunggu} rombongan menunggu. Coba lagi sekitar ${menitDari(booth.estimasi_tunggu) ?? 30} menit lagi.`}
              </p>
            </section>
          ) : (
            <section>
              <h1 className="q-masuk" style={{ ...JUDUL, ...urut(1) }}>Mau foto?<br />Ambil nomor dulu.</h1>
              <p className="q-masuk" style={{ ...PARAGRAF, ...urut(2), marginTop: 8 }}>
                Pilih frame dari HP ini, lalu datang ke booth saat nomormu dipanggil.
              </p>

              <KipasFrame katalog={katalog} />

              <div className="q-masuk q-statistik" style={urut(3)}>
                <p className="q-angka">{booth.menunggu}</p>
                <p className="q-kecil">rombongan menunggu</p>
                <span className="q-statistik-garis" />
                {/* Tidak ada yang ditunggu = strip, bukan "0 menit". */}
                <p className="q-angka">
                  {booth.estimasi_tunggu > 0
                    ? <>{menitDari(booth.estimasi_tunggu)}<span style={{ fontSize: 15, fontWeight: 600, letterSpacing: 0 }}> mnt</span></>
                    : <Strip label="Tidak perlu menunggu" />}
                </p>
                <p className="q-kecil">perkiraan tunggu</p>
              </div>

              <div className="q-masuk" style={{ ...urut(4), display: 'grid', gap: 12 }}>
                {galat && (
                  <p role="alert" style={{ fontSize: 13, color: C.aksenTua, lineHeight: 1.5, fontWeight: 600 }}>{galat}</p>
                )}

                <button className="q-btn q-btn-utama" onClick={ambilNomor} disabled={sibuk} style={{ minHeight: 60, fontSize: 17 }}>
                  {sibuk ? 'Mengambil nomor' : <>Ambil nomor antrean <ArrowRight size={19} strokeWidth={2.4} /></>}
                </button>

                {booth.sekarang && (
                  <p style={{ fontSize: 13, color: C.teks3, lineHeight: 1.5, textAlign: 'center' }}>
                    Sekarang nomor {booth.sekarang.nomor}.
                  </p>
                )}
              </div>
            </section>
          )
        )}
      </div>
    </div>
  )
}

// ============================================================
// KIPAS FRAME (layar awal)
//
// Tiga frame pertama booth ini, dikipaskan seperti cetakan foto di tangan.
// Bukan hiasan: ini yang akan dipilih rombongan sesudah mengambil nomor.
// Gambarnya thumbnail yang sama dengan kisi pilihan, jadi sesudahnya sudah
// ada di tembolok.
// ============================================================

function KipasFrame({ katalog }: { katalog: Katalog | null }) {
  const pilihan = (katalog?.frames ?? []).filter((f) => f.thumbnail_url || f.image_url).slice(0, 3)
  // Booth tanpa frame (atau katalognya gagal dimuat): tidak ada yang dipamerkan.
  if (katalog && pilihan.length === 0) return null

  const isi: (Frame | null)[] = katalog ? pilihan : [null, null, null]
  const posisi = isi.length === 3 ? ['kiri', 'tengah', 'kanan'] : isi.length === 2 ? ['kiri', 'kanan'] : ['tengah']

  return (
    <div className="q-kipas" aria-hidden="true">
      {isi.map((f, i) => (
        <div key={f?.id ?? `kosong-${i}`} className={`q-kipas-kartu q-kipas-${posisi[i]}`} style={urut(i)}>
          {f
            ? <img src={f.thumbnail_url || f.image_url || ''} alt="" />
            : <div className="q-skel" style={{ width: '100%', height: '100%', borderRadius: R_ISI }} />}
        </div>
      ))}
    </div>
  )
}

// ============================================================
// TIKET: nomor antrean + hitung mundur + tonggaknya
//
// Detik yang berdetak disimpan di komponen ini, bukan di halaman, supaya
// yang digambar ulang dua kali sedetik hanya tiketnya, bukan kisi puluhan
// gambar frame di bawahnya.
// ============================================================

function KartuTiket({ tiket }: { tiket: Tiket }) {
  const { status, target } = tiket
  const diam = tiket.estimasi_tunggu

  const [kini, setKini] = useState(() => Date.now())
  const [ledakan, setLedakan] = useState<Ledakan | null>(null)
  // Tiketnya masih terlihat di layar? Kalau tidak, pil atas menggantikannya.
  const [terlihat, setTerlihat] = useState(true)

  const kartu = useRef<HTMLElement>(null)
  const tingkatLama = useRef(0)
  const statusLama = useRef<string | null>(null)
  // Keadaan tiket terbaru untuk detak di bawah. Lewat ref, bukan lewat
  // dependensi efek: perkiraan dari server berubah tiap pembacaan (4 detik),
  // dan kalau detaknya dipasang ulang sesering itu, jedanya bisa mencapai
  // satu detik penuh sehingga satu angka hitung mundur terlompati.
  const terbaru = useRef({ status, target, diam })
  useEffect(() => { terbaru.current = { status, target, diam } })

  // Satu detak tiap setengah detik: memajukan jam, dan memeriksa apakah
  // hitungannya baru saja melewati tonggak. Yang memicu kabar hanyalah
  // tingkat yang NAIK; kalau angkanya meloncat naik lagi (sesi di depan
  // ternyata belum selesai), tingkatnya turun sendiri dan tonggak yang sama
  // bisa terpicu ulang nanti.
  useEffect(() => {
    const detak = () => {
      const { status, target, diam } = terbaru.current
      const saat = Date.now()
      setKini(saat)

      const sisa = status === 'waiting' ? sisaPada(target, diam, saat) : null
      const tingkat = tingkatDari(sisa, target != null)

      if (status === 'called' && statusLama.current === 'waiting') {
        // Getarnya sudah diurus halaman; di sini cukup kabarnya.
        setLedakan({ saat, tingkat: 5, tepat: true })
      } else if (tingkat > tingkatLama.current) {
        const { batas } = TONGGAK[tingkat - 1]
        setLedakan({ saat, tingkat, tepat: sisa != null && sisa >= batas - 3 })
        try { navigator.vibrate?.(GETAR[tingkat - 1]) } catch { /* tidak semua HP punya */ }
      }
      tingkatLama.current = tingkat
      statusLama.current = status
    }
    const t = setInterval(detak, 500)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const el = kartu.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setTerlihat(e.isIntersecting), { threshold: 0.3 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const menunggu = status === 'waiting'
  const dipanggil = status === 'called'
  const dilayani = status === 'serving'
  const pakaiKode = tiket.pakai_kode !== false

  const sisa = menunggu ? sisaPada(target, diam, kini) : null
  const tingkat = menunggu ? tingkatDari(sisa, target != null) : 0
  const didepan = Math.max(0, (tiket.posisi ?? 1) - 1)

  // Kabar tonggak hanya berlaku selama keadaannya masih sama: kalau angkanya
  // sudah meloncat naik lagi, kabar "30 detik lagi" tidak boleh tertinggal.
  const kabarCocok = ledakan != null && (ledakan.tingkat === 5 ? dipanggil : tingkat >= ledakan.tingkat)
  const kabarAktif = kabarCocok && kini - ledakan.saat < LAMA_KABAR_MS
  const baruMeledak = kabarCocok && kini - ledakan.saat < 900

  // ── Isi pil atas ──
  let pilJudul: string
  let pilSub: string
  if (kabarAktif && ledakan.tingkat === 5) {
    pilJudul = 'Giliranmu sekarang'
    pilSub = pakaiKode ? 'Datang ke booth, masukkan kodemu.' : 'Datang ke booth, tekan MULAI.'
  } else if (kabarAktif && sisa === 0) {
    // Halaman dibuka saat timer di depan sudah habis: tidak ada detik yang
    // bisa disebut, rombongannya tinggal beres-beres.
    pilJudul = 'Sebentar lagi'
    pilSub = 'Giliranmu hampir tiba.'
  } else if (kabarAktif) {
    const t = TONGGAK[ledakan.tingkat - 1]
    pilJudul = ledakan.tepat ? t.judul : t.kurang
    pilSub = t.ajakan
  } else if (dipanggil) {
    pilJudul = 'Giliranmu sekarang'
    pilSub = 'Datang ke booth.'
  } else if (sisa == null) {
    pilJudul = 'Menunggu giliran'
    pilSub = didepan === 0 ? 'Kamu paling depan.' : `${didepan} rombongan di depan.`
  } else {
    pilJudul = sisa === 0 ? 'Sebentar lagi' : jamMenit(sisa)
    pilSub = tingkat > 0 ? TONGGAK[tingkat - 1].ajakan : 'menuju giliranmu'
  }
  const pilTampil = (menunggu || dipanggil) && (kabarAktif || !terlihat)
  const pilMerah = dipanggil || kabarAktif || tingkat > 0

  // ── Angka hitung mundur ──
  // key berganti = elemennya dipasang ulang = animasinya main dari awal.
  const detikTerakhir = tingkat === 4 && sisa != null && sisa > 0
  const kunciAngka = detikTerakhir ? `d${sisa}` : `l${ledakan?.saat ?? 0}`
  const kelasAngka = baruMeledak ? 'q-lompat' : detikTerakhir ? 'q-detak' : undefined
  const teksWaktu = sisa == null ? null : sisa === 0 ? 'Sebentar lagi' : jamMenit(sisa)
  const ukuranWaktu = teksWaktu != null && teksWaktu.length > 5
    ? 'clamp(24px, 7.4vw, 30px)'
    : 'clamp(36px, 11.5vw, 46px)'

  // Satu kalimat yang menjelaskan KENAPA angkanya sedang berdetak atau diam.
  // Hitung mundur yang berhenti tanpa penjelasan terbaca sebagai halaman
  // macet. Di menit terakhir kalimat ini diganti ajakan tonggaknya.
  const kini_ = tiket.sekarang
  let kalimat: string | null = null
  if (kini_?.status === 'serving') {
    if (tiket.hitung_mundur) kalimat = `Sekarang nomor ${kini_.nomor} sedang berfoto.`
    else if (sisa === 0) kalimat = `Nomor ${kini_.nomor} sedang menyelesaikan sesinya.`
    else kalimat = `Nomor ${kini_.nomor} sedang bersiap. Hitungan berjalan begitu sesinya mulai.`
  } else if (kini_?.status === 'called') {
    kalimat = `Nomor ${kini_.nomor} sedang dipanggil. Hitungan berjalan begitu sesinya mulai.`
  } else if (tiket.hitung_mundur) {
    kalimat = 'Sesi di depanmu sedang berlangsung.'
  }

  // Hitungannya sudah habis tapi rombongan di depan belum beres.
  const habis = sisa === 0
  if (habis && !kalimat && didepan > 0) kalimat = `${didepan} rombongan di depan.`

  const sisaSesi = dilayani ? sisaPada(tiket.targetSesi, tiket.sisa_sesi, kini) : null

  return (
    <>
      <button type="button" onClick={keAtas}
        className={`q-pil${pilTampil ? ' q-pil-tampil' : ''}${pilMerah ? ' q-pil-merah' : ''}`}
        tabIndex={pilTampil ? 0 : -1} aria-hidden={!pilTampil}>
        <span className="q-pil-nomor">{tiket.nomor}</span>
        <span style={{ minWidth: 0 }}>
          <span className="q-pil-judul">{pilJudul}</span>
          <span className="q-pil-sub">{pilSub}</span>
        </span>
      </button>

      {ledakan && (
        <span key={ledakan.saat} aria-hidden="true"
          className={`q-kilat${ledakan.tingkat >= 4 ? ' q-kilat-dua' : ''}`} />
      )}
      <p className="q-sr" role="status" aria-live="assertive">
        {kabarAktif ? `${pilJudul}. ${pilSub}` : ''}
      </p>

      <section ref={kartu} aria-label="Tiket antrean">
        {/* key = status: tiket yang berganti keadaan masuk dengan animasinya sendiri */}
        <div key={status} className={`q-tiket ${dipanggil ? 'q-tiket-panggil' : 'q-masuk'}`}>
          <div style={{ padding: '22px 24px 20px' }}>
            <p style={{ ...LABEL, color: dipanggil ? 'rgba(255,255,255,.92)' : C.teks3 }}>
              {dipanggil ? 'GILIRANMU SEKARANG' : dilayani ? 'SESIMU SEDANG BERLANGSUNG' : 'NOMOR ANTREANMU'}
            </p>
            <p className="q-nomor" style={{ marginTop: 8 }}>{tiket.nomor}</p>
          </div>

          <div className="q-sobek">
            <span className="q-takik q-takik-kiri" />
            <span className="q-takik q-takik-kanan" />
            {tingkat > 0 && sisa != null && (
              <span className="q-sumbu" style={{ transform: `scaleX(${Math.min(1, sisa / 60)})` }} />
            )}
          </div>

          {/* ── GILIRANMU ── */}
          {dipanggil && (
            <div className="q-badan">
              <div className="q-dua">
                {/* Tidak ada yang ditunggu lagi: strip, bukan 00:00. */}
                <p className="q-nilai"><Strip label="Tidak perlu menunggu" /></p>
                <p className="q-kecil">waktu tunggu</p>
                <p className="q-nilai">Tidak ada</p>
                <p className="q-kecil">antrean di depanmu</p>
              </div>
              {pakaiKode ? (
                <div style={{ background: 'rgba(255,255,255,.16)', borderRadius: R_KENDALI, padding: '14px 18px', marginTop: 18 }}>
                  <p style={{ fontSize: 12.5, opacity: .9, marginBottom: 4 }}>Datang ke booth dan masukkan kode ini</p>
                  <p style={{
                    fontSize: 'clamp(32px, 11vw, 42px)', fontWeight: 800, letterSpacing: '.18em', lineHeight: 1.1,
                    // Spasi huruf .18em membuat 4 angka jauh lebih lebar daripada
                    // dugaan; tanpa ini digit terakhir terpotong di layar sempit.
                    overflowWrap: 'anywhere',
                  }}>{tiket.kode}</p>
                </div>
              ) : (
                <p style={{
                  background: 'rgba(255,255,255,.16)', borderRadius: R_KENDALI, padding: '14px 18px', marginTop: 18,
                  fontSize: 15, fontWeight: 600, lineHeight: 1.5,
                }}>
                  Datang ke booth dan tekan MULAI di layarnya.
                </p>
              )}
            </div>
          )}

          {/* ── SEDANG BERFOTO ── */}
          {dilayani && (
            <div className="q-badan">
              <p className="q-waktu" style={{ fontSize: sisaSesi === 0 ? 'clamp(24px, 7.4vw, 30px)' : 'clamp(36px, 11.5vw, 46px)' }}>
                {sisaSesi == null ? <Strip label="Belum ada hitungan" /> : sisaSesi === 0 ? 'Habis' : jamMenit(sisaSesi)}
              </p>
              <p className="q-kecil">sisa waktu sesi</p>
              <p className="q-kalimat">Selamat berfoto di booth.</p>
            </div>
          )}

          {/* ── MENUNGGU ── */}
          {menunggu && (
            <div className={`q-badan q-t${tingkat}`}>
              {ledakan && ledakan.tingkat <= 4 && kabarCocok && (
                <>
                  <span key={`a${ledakan.saat}`} className="q-riak" aria-hidden="true" />
                  <span key={`b${ledakan.saat}`} className="q-riak q-riak-dua" aria-hidden="true" />
                </>
              )}
              <div className={`q-dua${habis ? ' q-dua-tunggal' : ''}`}>
                <p className="q-waktu" style={{ fontSize: ukuranWaktu, whiteSpace: 'nowrap' }}>
                  <span key={kunciAngka} className={kelasAngka}>
                    {teksWaktu ?? <Strip label="Belum ada perkiraan" />}
                  </span>
                </p>
                <p className="q-kecil">menuju giliranmu</p>
                {/* Hanya angkanya yang besar, satuannya kecil di sebelahnya:
                    "8 rombongan" sebesar angka tidak muat di HP 320px, dan
                    label "rombongan di depan" turun baris di HP 360px. Saat
                    hitungannya habis sel ini dilepas supaya "Sebentar lagi"
                    muat sebaris; kalimat di bawahnya sudah menyebut siapa
                    yang masih di depan. */}
                {!habis && (
                  <>
                    <p className="q-nilai" style={{ whiteSpace: 'nowrap' }}>
                      {didepan === 0 ? 'Berikutnya' : (
                        <>{didepan}<span style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0 }}> rombongan</span></>
                      )}
                    </p>
                    <p className="q-kecil">{didepan === 0 ? 'kamu paling depan' : 'di depanmu'}</p>
                  </>
                )}
              </div>
              {/* Selama angkanya masih berdetak: ajakan tonggaknya. Begitu
                  nol dan rombongan di depan belum beres, kembali ke kalimat
                  penjelas ("nomor X sedang menyelesaikan sesinya"). */}
              {tingkat > 0 && sisa != null && sisa > 0 ? (
                <p key={`ajak${tingkat}`} className="q-ajakan q-masuk">{TONGGAK[tingkat - 1].ajakan}</p>
              ) : kalimat ? (
                <p className="q-kalimat">{kalimat}</p>
              ) : null}
            </div>
          )}
        </div>
      </section>
    </>
  )
}

// ============================================================
// PILIH FRAME
//
// Kisi frame tampil langsung di halaman, bukan di balik tombol: begitu
// rombongan dapat nomor, pilihan framenya sudah di depan mata. Tapi ketukan
// di kisi BELUM menyimpan apa pun: ia membuka pratinjau besar dengan tombol
// "Konfirmasi frame". Thumbnail di kisi tiga kolom terlalu kecil untuk
// memutuskan, dan satu ketukan yang meleset tidak boleh langsung menjadi
// frame yang dicetak.
// ============================================================

function PilihFrame({
  slug, ticketId, frameId, katalog, onTerkonfirmasi,
}: {
  slug: string
  ticketId: string
  frameId: string | null
  katalog: Katalog | null
  onTerkonfirmasi: (id: string) => void
}) {
  // null = chip "Semua"; 'none' = frame yang belum dikategorikan.
  const [filterKat, setFilterKat] = useState<string | null>(null)
  // Frame yang sedang dipratinjau, menunggu dikonfirmasi.
  const [calon, setCalon] = useState<Frame | null>(null)
  // true = sudah punya frame terkonfirmasi tapi sedang memilih ulang.
  const [ganti, setGanti] = useState(false)
  const [sibuk, setSibuk] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)

  async function konfirmasi() {
    if (!calon) return
    setSibuk(true); setGalat(null)
    try {
      const r = await fetch(`${API}/api/queue/${slug}/t/${ticketId}/frame`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frame_id: calon.id }),
      })
      if (!r.ok) {
        const j = await r.json().catch(() => ({}))
        setGalat(j.message || 'Frame belum tersimpan. Coba lagi.')
        return
      }
      onTerkonfirmasi(calon.id)
      setCalon(null)
      setGanti(false)
      // Kembali ke nomor dan hitung mundurnya: itu yang perlu dilihat
      // rombongan setelah urusan frame selesai.
      keAtas()
    } catch {
      setGalat('Tidak bisa terhubung. Cek sinyal lalu coba lagi.')
    } finally {
      setSibuk(false)
    }
  }

  const frames = katalog?.frames ?? null
  const kategori = katalog?.kategori ?? []
  const hargaDefault = katalog?.hargaDefault
  const terpilih = frameId ? frames?.find((f) => f.id === frameId) ?? null : null
  const gambar = (f: Frame) => f.thumbnail_url || f.image_url || ''

  // ── Sudah dikonfirmasi ──
  if (frameId && !ganti) {
    return (
      <section className="q-masuk" style={{
        ...urut(2), marginTop: 12, background: C.papan, borderRadius: R_PERMUKAAN,
        boxShadow: `inset 0 0 0 1px ${C.garisTipis}`,
        padding: 14, display: 'flex', alignItems: 'center', gap: 14,
      }}>
        {terpilih ? (
          <img src={gambar(terpilih)} alt="" style={{
            width: 52, aspectRatio: '2/3', objectFit: 'cover', borderRadius: R_ISI,
            background: C.ground, flexShrink: 0, display: 'block',
          }} />
        ) : (
          <div className="q-skel" style={{ width: 52, aspectRatio: '2/3', borderRadius: R_ISI, flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: C.aksen }}>
            <Check size={15} strokeWidth={2.6} style={{ flexShrink: 0 }} /> Frame terkonfirmasi
          </p>
          <p style={{
            fontSize: 15, fontWeight: 700, marginTop: 3,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {terpilih?.name ?? 'Frame pilihanmu'}
          </p>
          <p style={{ fontSize: 12, color: C.teks3, marginTop: 2, lineHeight: 1.45 }}>
            Langsung dipakai saat giliranmu tiba.
          </p>
        </div>
        <button className="q-btn q-btn-kedua" onClick={() => setGanti(true)}
          style={{ width: 'auto', minHeight: 44, padding: '10px 16px', fontSize: 13.5, flexShrink: 0 }}>
          Ganti
        </button>
      </section>
    )
  }

  // ── Memilih ──
  const daftar = frames ?? []
  const isiKat = (id: string) => daftar.filter((f) => f.category_id === id).length
  const tanpaKat = daftar.filter((f) => !f.category_id).length
  const grup = kategori.filter((c) => isiKat(c.id) > 0)
  // Sama seperti di kios: kurang dari dua kelompok, chipnya tidak dirender.
  const tampilChip = !(grup.length === 0 || (grup.length === 1 && tanpaKat === 0))
  // Harga hanya ditulis kalau kelompok yang tampil memang beda harga, aturan
  // yang sama dengan chip di kios. Booth gratis tidak mengirim harga sama
  // sekali, jadi syarat "semua berupa angka" otomatis gagal di sana.
  const hargaKelompok = [...grup.map((c) => c.harga), ...(tanpaKat > 0 ? [hargaDefault] : [])]
  const tampilHarga = hargaKelompok.every((h) => typeof h === 'number') && new Set(hargaKelompok).size > 1

  return (
    <>
      <section className="q-masuk" style={{ ...urut(2), marginTop: 28 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-.02em', lineHeight: 1.2 }}>Pilih frame</h2>
          {ganti && (
            <button className="q-tautan" onClick={() => setGanti(false)} style={{ margin: 0, padding: 4 }}>
              Batal ganti
            </button>
          )}
        </div>
        <p style={{ fontSize: 13.5, color: C.teks2, margin: '4px 0 16px', lineHeight: 1.5 }}>
          Ketuk frame untuk melihatnya, lalu konfirmasi.
        </p>

        {!frames ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="q-skel" style={{ aspectRatio: '2/3', borderRadius: R_KENDALI }} />
            ))}
          </div>
        ) : daftar.length === 0 ? (
          <p style={{
            fontSize: 13.5, color: C.teks2, padding: '18px 16px', lineHeight: 1.55,
            boxShadow: `inset 0 0 0 1px ${C.garisTipis}`, borderRadius: R_KENDALI,
          }}>
            Frame belum bisa ditampilkan di sini. Kamu tetap bisa memilihnya nanti di layar booth.
          </p>
        ) : (
          <>
            {tampilChip && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                {[{ id: null as string | null, label: 'Semua', harga: undefined as number | undefined },
                  ...grup.map((c) => ({ id: c.id as string | null, label: c.name, harga: c.harga })),
                  ...(tanpaKat > 0 ? [{ id: 'none' as string | null, label: 'Lainnya', harga: hargaDefault }] : []),
                ].map((chip) => {
                  const nyala = filterKat === chip.id
                  return (
                    <button key={chip.id ?? 'all'} onClick={() => setFilterKat(chip.id)} aria-pressed={nyala}
                      className={`q-chip${nyala ? ' q-chip-nyala' : ''}`}>
                      {chip.label}
                      {tampilHarga && typeof chip.harga === 'number' && (
                        <span style={{ fontWeight: 500, opacity: 0.8, marginLeft: 6 }}>{rupiah(chip.harga)}</span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
              {daftar.filter((f) =>
                filterKat === null   ? true :
                filterKat === 'none' ? !f.category_id :
                                       f.category_id === filterKat,
              ).map((f, i) => {
                const dipakai = frameId === f.id
                return (
                  <button key={f.id} onClick={() => { setGalat(null); setCalon(f) }} aria-label={`Lihat frame ${f.name}`}
                    className={`q-frame${dipakai ? ' q-frame-pakai' : ''}`} style={urut(Math.min(i, 8))}>
                    <img src={gambar(f)} alt={f.name} loading="lazy" />
                    {dipakai && <span className="q-frame-cek"><Check size={13} strokeWidth={3.2} /></span>}
                  </button>
                )
              })}
            </div>
          </>
        )}
      </section>

      {/* ── LEMBAR KONFIRMASI ──
          Di luar <section> beranimasi di atas: elemen position:fixed tidak
          boleh punya leluhur yang sedang di-transform. */}
      {calon && (
        <div className="q-latar" role="dialog" aria-modal="true" aria-label="Konfirmasi frame"
          onClick={() => { if (!sibuk) setCalon(null) }}>
          <div className="q-lembar" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <p style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-.01em' }}>Pakai frame ini?</p>
              <button onClick={() => setCalon(null)} disabled={sibuk} aria-label="Tutup"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.teks3, padding: 6, display: 'flex' }}>
                <X size={20} strokeWidth={2} />
              </button>
            </div>

            <div style={{
              background: C.papan, boxShadow: `inset 0 0 0 1px ${C.garisTipis}`, borderRadius: R_KENDALI,
              padding: 12, display: 'flex', justifyContent: 'center',
            }}>
              {/* Thumbnail (lebar 400px), bukan berkas aslinya: sudah ada di
                  tembolok dari kisi di atas, jadi pratinjaunya muncul seketika
                  juga di sinyal venue yang buruk. */}
              <img src={gambar(calon)} alt={calon.name}
                style={{ width: 'auto', maxWidth: '100%', maxHeight: '46dvh', objectFit: 'contain', display: 'block', borderRadius: R_ISI }} />
            </div>
            <p style={{ fontSize: 15, fontWeight: 600, margin: '12px 0 16px', textAlign: 'center' }}>{calon.name}</p>

            {galat && (
              <p role="alert" style={{ fontSize: 13, color: C.aksenTua, lineHeight: 1.5, fontWeight: 600, marginBottom: 12, textAlign: 'center' }}>
                {galat}
              </p>
            )}

            <div style={{ display: 'grid', gap: 10 }}>
              <button className="q-btn q-btn-utama" onClick={konfirmasi} disabled={sibuk}>
                {sibuk ? 'Menyimpan' : 'Konfirmasi frame'}
              </button>
              <button className="q-btn q-btn-kedua" onClick={() => setCalon(null)} disabled={sibuk}>
                Pilih yang lain
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
