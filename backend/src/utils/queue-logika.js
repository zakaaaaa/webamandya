// Aturan antrean yang tidak menyentuh database — dipisah dari routes/queue.js
// supaya bisa diuji: pembatas pengambilan nomor, pengingat laporan selesai,
// dan hitungan kapasitas.

// Tiket yang memakan tempat di antrean. HARUS sama dengan hitungan di fungsi
// Postgres queue_take_ticket (sql/2026-08-30_queue.sql): 'waiting' + 'called'.
// Yang sedang berfoto ('serving') sudah tidak mengantre.
function terisi(papan) {
  return papan.filter((t) => t.status === 'waiting' || t.status === 'called').length;
}

/**
 * Pembatas kasar pengambilan nomor per alamat IP.
 *
 * Yang dihitung hanya tiket yang BENAR-BENAR terbit (panggil `catat` sesudah
 * berhasil), bukan setiap permintaan: salah ketik nomor HP atau antrean yang
 * sedang penuh tidak boleh menghabiskan jatah.
 *
 * Batasnya sengaja longgar. Di acara, semua tamu memakai wifi venue yang sama
 * (atau satu IP CGNAT operator seluler), jadi "per IP" di sini praktis berarti
 * "per acara" — batas kecil memblokir tamu yang sah begitu antrean dibuka.
 * Yang menahan orang memborong nomor adalah max_queue_length dan operator
 * yang berdiri di booth; pembatas ini hanya menahan banjir permintaan.
 */
function buatPembatas({ batas = 40, jendelaMs = 10 * 60 * 1000, sekarang = () => Date.now() } = {}) {
  const jejak = new Map();

  function segar(ip) {
    const kini = sekarang();
    const cap = (jejak.get(ip) || []).filter((t) => kini - t < jendelaMs);
    // Alamat yang jendelanya sudah kosong dibuang, supaya peta ini tidak
    // tumbuh terus selama server hidup berbulan-bulan.
    if (cap.length) jejak.set(ip, cap);
    else jejak.delete(ip);
    return cap;
  }

  return {
    boleh: (ip) => segar(ip).length < batas,
    catat: (ip) => {
      const cap = segar(ip);
      cap.push(sekarang());
      jejak.set(ip, cap);
    },
    ukuran: () => jejak.size,
  };
}

/**
 * Pengingat laporan "sesi selesai" yang sudah diproses, per perangkat.
 *
 * Kios mengirim ulang laporan yang tidak terjawab (wifi venue putus sesaat),
 * jadi laporan yang sama bisa tiba dua kali: kiriman pertama sebenarnya sampai,
 * hanya jawabannya yang hilang. Tanpa pengingat ini barisan fisik berkurang
 * dua untuk satu sesi. Tanda pengenalnya session_uuid (transaction_code sesi).
 *
 * Disimpan di memori saja: laporan ulang datang dalam hitungan detik sampai
 * menit, dan kalau server kebetulan restart di sela itu akibatnya hanya
 * kembali ke perilaku lama.
 */
function buatPengingatLaporan({ umurMs = 30 * 60 * 1000, sekarang = () => Date.now() } = {}) {
  const ingatan = new Map(); // device_id -> Map(session_uuid -> waktu)

  function milik(deviceId) {
    const kini = sekarang();
    const peta = ingatan.get(deviceId);
    if (!peta) return null;
    for (const [uuid, waktu] of peta) {
      if (kini - waktu > umurMs) peta.delete(uuid);
    }
    if (peta.size === 0) {
      ingatan.delete(deviceId);
      return null;
    }
    return peta;
  }

  const sah = (uuid) => typeof uuid === 'string' && uuid.length > 0;

  return {
    sudah: (deviceId, uuid) => sah(uuid) && !!milik(deviceId)?.has(uuid),
    catat: (deviceId, uuid) => {
      if (!sah(uuid)) return;
      const peta = milik(deviceId) || new Map();
      peta.set(uuid, sekarang());
      ingatan.set(deviceId, peta);
    },
    // Pemrosesan gagal di tengah jalan: kiriman ulangnya harus diproses penuh.
    lupakan: (deviceId, uuid) => {
      ingatan.get(deviceId)?.delete(uuid);
    },
    ukuran: () => ingatan.size,
  };
}

/**
 * Ingatan tentang aplikasi kios tiap booth, diisi dari laporan kios itu sendiri.
 *
 * Dua hal yang hanya diketahui aplikasi kios, tapi mengubah apa yang harus
 * ditampilkan di HP pengunjung:
 *
 *   tanpaKode : kios menampilkan tombol MULAI untuk nomor yang dipanggil.
 *               Kios versi lama meminta kode 4 angka — selama booth masih
 *               memakai versi itu, HP pengunjung WAJIB tetap menampilkan
 *               kodenya, kalau tidak dia berdiri di depan layar yang meminta
 *               kode yang tidak pernah dia lihat.
 *   gratis    : kios build EVENT (acara tanpa pembayaran). Harga tidak boleh
 *               muncul di HP untuk sesi yang memang tidak ditagih.
 *
 * Sumbernya sengaja kios, bukan sakelar di dasbor: yang menentukan sebuah sesi
 * ditagih atau tidak adalah build yang sedang berjalan di booth. Sakelar
 * terpisah cepat atau lambat akan berkata "gratis" di depan kios yang menagih.
 *
 * Disimpan di memori saja. Kios melapor tiap membaca antrean (5 detik saat
 * layar idle) dan tiap melaporkan sisa waktu sesi, jadi ingatan yang hilang
 * karena server restart terisi lagi dalam hitungan detik. Selama belum ada
 * laporan, jawabannya yang aman: kode tetap ditampilkan, harga tidak
 * disembunyikan.
 */
function buatIngatanKios() {
  const profil = new Map(); // device_id -> { tanpaKode, gratis }

  const baca = (kios) => ({
    tanpaKode: kios?.tanpa_kode === true,
    gratis: kios?.gratis === true,
  });

  return {
    // Pembacaan antrean dari layar idle. SEMUA versi kios memanggilnya, jadi
    // laporan tanpa profil berarti kios versi lama: ingatannya ditimpa, supaya
    // booth yang kembali ke aplikasi lama tidak terus dianggap tanpa kode.
    dariPolling(deviceId, kios) {
      profil.set(deviceId, baca(kios));
    },
    // Laporan lain (sisa waktu, mulai sesi). Kios lama juga mengirimnya tanpa
    // profil; di sini itu tidak berarti apa-apa, jadi ingatannya dibiarkan.
    dariLaporan(deviceId, kios) {
      if (kios && typeof kios === 'object') profil.set(deviceId, baca(kios));
    },
    tanpaKode: (deviceId) => profil.get(deviceId)?.tanpaKode === true,
    gratis: (deviceId) => profil.get(deviceId)?.gratis === true,
    ukuran: () => profil.size,
  };
}

module.exports = { terisi, buatPembatas, buatPengingatLaporan, buatIngatanKios };
