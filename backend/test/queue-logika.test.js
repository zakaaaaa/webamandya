const test = require('node:test');
const assert = require('node:assert');
const { terisi, buatPembatas, buatPengingatLaporan, buatIngatanKios } = require('../src/utils/queue-logika');

const MENIT = 60 * 1000;

function jam(mulai = 1_000_000) {
  let kini = mulai;
  return { sekarang: () => kini, maju: (ms) => { kini += ms; } };
}

// ── Kapasitas ──

test('kapasitas: yang dihitung waiting + called, sama dengan queue_take_ticket', () => {
  const papan = [
    { status: 'serving' },
    { status: 'called' },
    { status: 'waiting' },
    { status: 'waiting' },
  ];
  assert.strictEqual(terisi(papan), 3);
  assert.strictEqual(terisi([]), 0);
});

// ── Pembatas pengambilan nomor ──

test('pembatas: tamu satu wifi venue tidak terblokir setelah lima nomor', () => {
  const j = jam();
  const p = buatPembatas({ sekarang: j.sekarang });
  // Rombongan 12 orang (panjang antrean bawaan) memindai QR hampir bersamaan.
  for (let i = 0; i < 12; i++) {
    assert.ok(p.boleh('36.70.1.1'), `tamu ke-${i + 1}`);
    p.catat('36.70.1.1');
    j.maju(5000);
  }
  assert.ok(p.boleh('36.70.1.1'));
});

test('pembatas: banjir dari satu alamat tetap ditahan, lalu pulih', () => {
  const j = jam();
  const p = buatPembatas({ batas: 3, jendelaMs: 10 * MENIT, sekarang: j.sekarang });
  for (let i = 0; i < 3; i++) p.catat('1.1.1.1');
  assert.strictEqual(p.boleh('1.1.1.1'), false);
  // Alamat lain tidak ikut kena.
  assert.strictEqual(p.boleh('2.2.2.2'), true);

  j.maju(10 * MENIT + 1);
  assert.strictEqual(p.boleh('1.1.1.1'), true);
});

test('pembatas: permintaan yang tidak menerbitkan tiket tidak memakan jatah', () => {
  const p = buatPembatas({ batas: 2 });
  // Sepuluh kali salah isi nomor HP: route hanya memanggil boleh(), tidak catat().
  for (let i = 0; i < 10; i++) assert.ok(p.boleh('1.1.1.1'));
  p.catat('1.1.1.1');
  assert.ok(p.boleh('1.1.1.1'));
  p.catat('1.1.1.1');
  assert.strictEqual(p.boleh('1.1.1.1'), false);
});

test('pembatas: alamat yang jendelanya sudah lewat tidak disimpan selamanya', () => {
  const j = jam();
  const p = buatPembatas({ jendelaMs: 10 * MENIT, sekarang: j.sekarang });
  for (let i = 0; i < 50; i++) p.catat(`10.0.0.${i}`);
  assert.strictEqual(p.ukuran(), 50);

  j.maju(11 * MENIT);
  for (let i = 0; i < 50; i++) p.boleh(`10.0.0.${i}`);
  assert.strictEqual(p.ukuran(), 0);
});

// ── Pengingat laporan selesai ──

test('laporan selesai yang sama dikenali saat dikirim ulang', () => {
  const ingat = buatPengingatLaporan();
  assert.strictEqual(ingat.sudah('unit-1', 'sesi-1'), false);
  ingat.catat('unit-1', 'sesi-1');
  assert.strictEqual(ingat.sudah('unit-1', 'sesi-1'), true);
  // Sesi lain dan unit lain tidak ikut dianggap sudah dilaporkan.
  assert.strictEqual(ingat.sudah('unit-1', 'sesi-2'), false);
  assert.strictEqual(ingat.sudah('unit-2', 'sesi-1'), false);
});

test('laporan tanpa session_uuid tidak pernah dianggap kembar', () => {
  const ingat = buatPengingatLaporan();
  for (const kosong of [undefined, null, '', 0, {}]) {
    ingat.catat('unit-1', kosong);
    assert.strictEqual(ingat.sudah('unit-1', kosong), false, JSON.stringify(kosong));
  }
  assert.strictEqual(ingat.ukuran(), 0);
});

test('laporan yang pemrosesannya gagal boleh diproses ulang', () => {
  const ingat = buatPengingatLaporan();
  ingat.catat('unit-1', 'sesi-1');
  ingat.lupakan('unit-1', 'sesi-1');
  assert.strictEqual(ingat.sudah('unit-1', 'sesi-1'), false);
  // Melupakan yang tidak pernah dicatat tidak melempar.
  ingat.lupakan('unit-9', 'sesi-x');
});

test('ingatan laporan dibuang setelah umurnya lewat', () => {
  const j = jam();
  const ingat = buatPengingatLaporan({ umurMs: 30 * MENIT, sekarang: j.sekarang });
  ingat.catat('unit-1', 'sesi-1');
  j.maju(29 * MENIT);
  assert.strictEqual(ingat.sudah('unit-1', 'sesi-1'), true);
  j.maju(2 * MENIT);
  assert.strictEqual(ingat.sudah('unit-1', 'sesi-1'), false);
  assert.strictEqual(ingat.ukuran(), 0);
});

// ── Ingatan profil kios ──

test('kios yang belum pernah melapor: kode tetap ditampilkan, harga tidak disembunyikan', () => {
  const ingat = buatIngatanKios();
  // Server baru restart. Jawaban yang aman: HP pengunjung masih menampilkan
  // kodenya (kios lama memintanya) dan harga tidak dianggap nol.
  assert.strictEqual(ingat.tanpaKode('unit-1'), false);
  assert.strictEqual(ingat.gratis('unit-1'), false);
});

test('kios baru melapor tanpa kode dan gratis lewat pembacaan antrean', () => {
  const ingat = buatIngatanKios();
  ingat.dariPolling('unit-1', { tanpa_kode: true, gratis: true });
  assert.strictEqual(ingat.tanpaKode('unit-1'), true);
  assert.strictEqual(ingat.gratis('unit-1'), true);
  // Booth lain tidak ikut berubah.
  assert.strictEqual(ingat.tanpaKode('unit-2'), false);
  assert.strictEqual(ingat.gratis('unit-2'), false);
});

test('kios berbayar versi baru: tanpa kode, tapi harga tetap tampil', () => {
  const ingat = buatIngatanKios();
  ingat.dariPolling('unit-1', { tanpa_kode: true, gratis: false });
  assert.strictEqual(ingat.tanpaKode('unit-1'), true);
  assert.strictEqual(ingat.gratis('unit-1'), false);
});

test('booth kembali ke kios versi lama: pembacaan antrean tanpa profil menimpa ingatan', () => {
  const ingat = buatIngatanKios();
  ingat.dariPolling('unit-1', { tanpa_kode: true, gratis: true });
  // Kios lama tidak mengirim profil sama sekali.
  ingat.dariPolling('unit-1', undefined);
  assert.strictEqual(ingat.tanpaKode('unit-1'), false);
  assert.strictEqual(ingat.gratis('unit-1'), false);
});

test('laporan sisa waktu tanpa profil tidak menghapus ingatan', () => {
  const ingat = buatIngatanKios();
  ingat.dariPolling('unit-1', { tanpa_kode: true, gratis: true });
  // Kios lama pun mengirim laporan sisa waktu tanpa profil; itu bukan kabar
  // bahwa kiosnya berganti versi.
  ingat.dariLaporan('unit-1', undefined);
  ingat.dariLaporan('unit-1', null);
  ingat.dariLaporan('unit-1', 'ya');
  assert.strictEqual(ingat.tanpaKode('unit-1'), true);
  assert.strictEqual(ingat.gratis('unit-1'), true);
});

test('laporan sisa waktu yang membawa profil mengisi ingatan sesudah server restart', () => {
  const ingat = buatIngatanKios();
  // Server restart di tengah sesi: layar idle tidak sedang membaca antrean,
  // yang datang lebih dulu adalah laporan sisa waktu.
  ingat.dariLaporan('unit-1', { tanpa_kode: true, gratis: true });
  assert.strictEqual(ingat.tanpaKode('unit-1'), true);
  assert.strictEqual(ingat.gratis('unit-1'), true);
});

test('hanya boolean true yang diakui sebagai tanpa kode / gratis', () => {
  const ingat = buatIngatanKios();
  ingat.dariPolling('unit-1', { tanpa_kode: 'true', gratis: 1 });
  assert.strictEqual(ingat.tanpaKode('unit-1'), false);
  assert.strictEqual(ingat.gratis('unit-1'), false);
});
