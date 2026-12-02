// Aturan "kategori mati ikut menyembunyikan frame di dalamnya".
//
// Ini satu-satunya cara operator bisa menyembunyikan sekelompok frame sekaligus
// — misalnya seluruh kategori kertas A4 saat kertas A4 sedang tidak terpasang —
// tanpa mematikan frame satu per satu lalu lupa menyalakannya lagi.
//
// Dipakai bersama oleh /api/frames (kios) dan /api/queue/:slug/frames (HP).
// Kalau logikanya disalin ke dua tempat, cepat atau lambat layar booth dan
// layar pelanggan akan menampilkan daftar yang berbeda.
//
// Frame dengan category_id NULL TIDAK PERNAH tersembunyi: frame yang belum
// dikategorikan harus tetap bisa dipilih.

function saringKategoriMati(frames, kategoriAktif) {
  const daftar = frames || [];

  // null/undefined = pengambilan kategori GAGAL, bukan "tidak ada kategori".
  // Bedanya menentukan: menyaring dengan daftar kosong akan menyembunyikan
  // setiap frame yang punya kategori, dan pelanggan menatap layar tanpa satu
  // pun pilihan. Saat ragu, tampilkan semuanya — paling buruk chip-nya salah.
  // Larik kosong tetap disaring: itu berarti semua kategori memang dimatikan.
  if (!Array.isArray(kategoriAktif)) return daftar;

  const hidup = new Set(kategoriAktif.map((c) => c.id));
  return daftar.filter((f) => !f.category_id || hidup.has(f.category_id));
}

// Harga sesi sebuah frame: harga kategorinya kalau diisi, selain itu
// session_price dari setelan. Harga kategori menimpa device_settings juga —
// lihat sql/2026-09-14_frame_category_price.sql.
//
// hargaKategori null/undefined/tidak sah = kategori tanpa harga sendiri, atau
// frame tanpa kategori. Nilai aneh dari database jatuh ke harga setelan,
// bukan ke 0: sesi QRIS berharga 0 ditolak DOKU di depan pelanggan.
function hargaSesi(settings, hargaKategori) {
  return angkaHarga(hargaKategori) ?? Number(settings?.session_price ?? 0);
}

// Harga positif bulat, atau null untuk kosong/nol/rusak.
function angkaHarga(nilai) {
  if (nilai === null || nilai === undefined) return null;
  const n = Number(nilai);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Jenis kertas sesi: 'glossy' | 'bookpaper' | null.
//
// Pilihan kertas hanya ada di frame yang punya frames.bookpaper_price (frame
// A4 Newspaper). Frame lain selalu null, apa pun yang dikirim alat — supaya
// pelanggan yang pindah dari frame koran ke strip 4R di sesi yang sama tidak
// ikut membawa harga bookpaper. Di frame berpilihan, nilai selain 'bookpaper'
// (termasuk app lama yang tidak mengirim apa pun) berarti glossy, yaitu harga
// kategori seperti sebelum pilihan ini ada.
function kertasSesi(paperType, hargaBookpaper) {
  if (angkaHarga(hargaBookpaper) === null) return null;
  return paperType === 'bookpaper' ? 'bookpaper' : 'glossy';
}

// Harga sesi dengan memperhitungkan kertas. [info] = hasil hargaKategoriFrame
// ({ harga, hargaBookpaper }).
function hargaSesiKertas(settings, info, paperType) {
  if (kertasSesi(paperType, info?.hargaBookpaper) === 'bookpaper') {
    return angkaHarga(info.hargaBookpaper);
  }
  return hargaSesi(settings, info?.harga);
}

// Harga yang masih harus dibayar setelah voucher ('full' | 'percent' | 'fixed').
//
// Hanya 'full' yang menggratiskan sesi. Voucher potongan Rp/persen menyisakan
// tagihan yang tetap dibayar lewat QRIS — dulu semua voucher menandai sesi
// gratis. Nilai diskon rusak tidak memberi potongan sama sekali.
function hargaSetelahVoucher(harga, voucher) {
  const n = Number(harga) || 0;
  const nilai = Number(voucher?.discount_value);
  if (voucher?.discount_type === 'full') return 0;
  if (!Number.isFinite(nilai) || nilai <= 0) return n;
  if (voucher?.discount_type === 'percent') return Math.max(0, Math.round(n * (1 - nilai / 100)));
  if (voucher?.discount_type === 'fixed') return Math.max(0, n - nilai);
  return n;
}

// Kategori untuk payload kios/HP: harga efektifnya sudah dihitung di sini,
// supaya kedua layar tidak perlu tahu aturan jatuh ke harga setelan.
function kategoriDenganHarga(categories, settings) {
  if (!Array.isArray(categories)) return [];
  return categories.map(({ session_price, ...c }) => ({
    ...c,
    harga: hargaSesi(settings, session_price),
  }));
}

// Akibat memakai voucher pada sesi seharga [harga] (vouchers.kind):
//   'cash' — pelanggan membayar TUNAI penuh ke operator, lalu operator
//            memasukkan kodenya di kios. Sesi LUNAS senilai harga penuh supaya
//            masuk pendapatan dasbor; jenis diskonnya diabaikan.
//   'test' (atau kosong, voucher lama) — gratis/potongan seperti biasa dan
//            bagian yang digratiskan tidak dihitung sebagai pendapatan.
function hasilVoucher(harga, voucher) {
  const n = Number(harga) || 0;
  if (voucher?.kind === 'cash') {
    return { payment_status: 'paid', payment_method: 'cash', amount: n };
  }
  const sisa = hargaSetelahVoucher(n, voucher);
  return sisa <= 0
    ? { payment_status: 'free', payment_method: 'voucher', amount: 0 }
    : { payment_status: 'pending', payment_method: 'voucher', amount: sisa };
}

module.exports = {
  saringKategoriMati, hargaSesi, kategoriDenganHarga, kertasSesi, hargaSesiKertas, hargaSetelahVoucher,
  hasilVoucher,
};
