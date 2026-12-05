'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'

/*
 * LAYAR ANTREAN (iPad di booth, menghadap tamu)
 *
 * Design read: papan pengumuman, bukan aplikasi. Dibaca dari 2-4 meter oleh
 * orang yang sedang berdiri di keramaian, dan tidak pernah disentuh untuk
 * mengoperasikannya. Dua pertanyaan yang harus terjawab dalam satu lirikan:
 * "bagaimana cara ikut antre?" (QR) dan "sekarang nomor berapa?" (angka).
 *
 * Aturan yang dikunci, sama dengan halaman pengunjung dan panel operator:
 *   - Satu aksen saja: merah merek.
 *   - Dua tingkat radius: permukaan 28px, kendali 16px (diperbesar dari
 *     20/14 di HP karena semuanya di sini dibaca dari jauh).
 *   - Tema terang, tanpa emoji.
 *   - Satu-satunya animasi berulang ada pada nomor yang sedang DIPANGGIL —
 *     tugasnya menarik mata orang yang nomornya itu — dan mati di bawah
 *     prefers-reduced-motion.
 *   - TIDAK ADA tombol, tautan, atau apa pun yang bisa ditekan.
 */

const API = process.env.NEXT_PUBLIC_API_URL || 'https://api.pabrikenangan.my.id'

const POLL_MS = 3000
// Lewat selama ini tanpa satu pun jawaban server, layarnya mengaku basi.
// Nomor yang tertinggal tanpa peringatan lebih buruk daripada layar kosong:
// orang menunggu panggilan yang sebenarnya sudah lewat.
const BASI_MS = 20000
// Lihat catatan yang sama di QueuePage.tsx.
const TOLERANSI_GESER_MS = 2500

type Papan = {
  booth: string
  mode: 'off' | 'on' | 'closing'
  menerima_tiket: boolean
  menunggu: number
  estimasi_tunggu: number
  // Bidang di bawah ini tidak ada di backend lama.
  sekarang?: { nomor: number; status: 'called' | 'serving' } | null
  berikutnya?: number[]
  walkin_ahead?: number
  sisa_sesi?: number
  sesi_berjalan?: boolean
  hitung_mundur?: boolean
  pakai_kode?: boolean
  // Dihitung di sini saat jawaban tiba.
  targetSesi: number | null
  diterima: number
}

const C = {
  aksen: '#D42B22',
  teks: '#150C09',
  teks2: '#5C463D',
  teks3: '#8B7269',
  ground: '#FAF7F5',
  papan: '#FFFFFF',
  garis: 'rgba(21,12,9,0.10)',
  garisTipis: 'rgba(21,12,9,0.06)',
}

const R_PERMUKAAN = 28
const R_KENDALI = 16

function jamMenit(detik: number) {
  const m = Math.floor(detik / 60)
  return `${String(m).padStart(2, '0')}:${String(detik % 60).padStart(2, '0')}`
}

export default function LayarAntrean({
  slug, boothName, urlAntri,
}: {
  slug: string
  boothName: string
  urlAntri: string
}) {
  const [papan, setPapan] = useState<Papan | null>(null)
  const [kini, setKini] = useState(() => Date.now())
  const targetSesi = useRef<number | null>(null)

  const muat = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/queue/${slug}`, { cache: 'no-store' })
      if (!r.ok) return
      const data = await r.json()
      const saatIni = Date.now()

      let target: number | null = null
      if (data.hitung_mundur === true && typeof data.sisa_sesi === 'number') {
        const baru = saatIni + data.sisa_sesi * 1000
        const lama = targetSesi.current
        target = lama != null && Math.abs(baru - lama) < TOLERANSI_GESER_MS ? lama : baru
      }
      targetSesi.current = target

      setPapan({ ...data, targetSesi: target, diterima: saatIni })
    } catch {
      // Wifi venue naik-turun; tampilan terakhir dipertahankan dan penanda
      // "basi" di bawah yang berbicara kalau putusnya lama.
    }
  }, [slug])

  useEffect(() => {
    // Pembacaan pertama dijadwalkan (bukan dipanggil langsung di badan
    // efek), lalu diulang tiap POLL_MS.
    const awal = setTimeout(muat, 0)
    const t = setInterval(muat, POLL_MS)
    return () => { clearTimeout(awal); clearInterval(t) }
  }, [muat])

  useEffect(() => {
    const t = setInterval(() => setKini(Date.now()), 500)
    return () => clearInterval(t)
  }, [])

  // Layar harus tetap menyala sepanjang acara. Kunci layar dilepas peramban
  // tiap kali halamannya tidak terlihat (iPad dikunci, pindah aplikasi), jadi
  // dimintakan lagi begitu halaman kembali terlihat. Peramban yang tidak
  // mendukungnya cukup diatur "Kunci Otomatis: Tidak Pernah" di Pengaturan.
  useEffect(() => {
    let kunci: WakeLockSentinel | null = null
    let lepas = false

    async function minta() {
      try {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return
        kunci = await navigator.wakeLock.request('screen')
        if (lepas) kunci.release().catch(() => {})
      } catch {
        /* ditolak (baterai lemah, mode hemat daya): tidak ada yang bisa dilakukan */
      }
    }
    const saatTerlihat = () => { if (document.visibilityState === 'visible') minta() }

    minta()
    document.addEventListener('visibilitychange', saatTerlihat)
    return () => {
      lepas = true
      document.removeEventListener('visibilitychange', saatTerlihat)
      kunci?.release().catch(() => {})
    }
  }, [])

  const basi = papan != null && kini - papan.diterima > BASI_MS
  const sekarang = papan?.sekarang ?? null
  const berikutnya = papan?.berikutnya ?? []
  const lebihnya = papan ? Math.max(0, papan.menunggu - berikutnya.length) : 0
  const pakaiKode = papan?.pakai_kode !== false

  const sisaSesi = papan?.targetSesi != null
    ? Math.max(0, Math.round((papan.targetSesi - kini) / 1000))
    : null

  // Keterangan di bawah angka besar.
  let status = 'Belum ada antrean'
  let rinci = 'Scan QR untuk jadi yang pertama.'
  if (papan && papan.mode === 'off') {
    status = 'Antrean belum dibuka'
    rinci = 'Langsung ke booth saja.'
  } else if (sekarang?.status === 'called') {
    status = 'Silakan ke booth'
    rinci = pakaiKode ? 'Masukkan kode dari HP-mu di layar booth.' : 'Tekan MULAI di layar booth.'
  } else if (sekarang?.status === 'serving') {
    status = 'Sedang berfoto'
    rinci = sisaSesi != null && sisaSesi > 0
      ? `Sisa waktu ${jamMenit(sisaSesi)}`
      : papan?.sesi_berjalan ? 'Sedang menyelesaikan sesinya.' : 'Sedang bersiap.'
  } else if (papan && (papan.walkin_ahead ?? 0) > 0) {
    status = 'Melayani tamu tanpa nomor'
    rinci = 'Nomor pertama dipanggil sesudahnya.'
  } else if (papan && papan.menunggu > 0) {
    status = 'Menunggu panggilan'
    rinci = 'Nomor berikutnya segera dipanggil.'
  }

  // Panel QR: kapan QR-nya masih berguna untuk dipindai.
  const qrMati = papan != null && papan.mode !== 'on'
  const penuh = papan != null && papan.mode === 'on' && !papan.menerima_tiket

  return (
    <div className="l-akar" style={{ background: C.ground, color: C.teks, fontFamily: "'Poppins',sans-serif" }}>
      <style>{`
        /* Situs ini tidak punya reset CSS global: tanpa dua baris ini <body>
           membawa margin 8px dan tiap <p> membawa margin 1em — untuk angka
           setinggi 280px itu berarti 280px ruang kosong di atas dan bawahnya. */
        html, body { margin:0; padding:0; overflow:hidden; overscroll-behavior:none; }
        .l-akar p, .l-akar h1, .l-akar ol { margin:0; padding:0; }

        /* Layar ini tidak pernah digulir, dicubit, atau dipilih teksnya.
           Tingginya DIKUNCI setinggi layar; isi di dalamnya yang menyesuaikan
           (QR dan angka mengecil), bukan halamannya yang memanjang. */
        .l-akar { height:100vh; height:100dvh; overflow:hidden; display:grid; gap:clamp(12px,2.2vmin,26px);
                  padding:max(clamp(12px,2.6vmin,30px), env(safe-area-inset-top))
                          max(clamp(12px,2.6vmin,30px), env(safe-area-inset-right))
                          max(clamp(12px,2.6vmin,30px), env(safe-area-inset-bottom))
                          max(clamp(12px,2.6vmin,30px), env(safe-area-inset-left));
                  grid-template-columns:minmax(0,5fr) minmax(0,6fr);
                  grid-template-rows:minmax(0,1fr);
                  -webkit-user-select:none; user-select:none; -webkit-touch-callout:none;
                  touch-action:none; box-sizing:border-box; }
        .l-panel { background:${C.papan}; border:1px solid ${C.garisTipis}; border-radius:${R_PERMUKAAN}px;
                   padding:clamp(16px,3.4vmin,44px); min-width:0; min-height:0; overflow:hidden;
                   display:flex; flex-direction:column; gap:clamp(10px,2.2vmin,26px); box-sizing:border-box; }

        /* QR mengisi ruang yang TERSISA setelah judul dan langkah-langkah,
           dan selalu persegi. Satuan cq = ukuran wadahnya sendiri. */
        .l-badan { flex:1 1 0; min-height:0; display:flex; flex-direction:column; gap:clamp(10px,2.2vmin,26px); }
        .l-qr-wadah { flex:1 1 0; min-width:0; min-height:0; display:flex; align-items:center; justify-content:center;
                      container-type:size; }
        .l-qr { width:min(100%, 44vh); aspect-ratio:1; }
        .l-langkah { flex:none; }

        /* Angka sebesar mungkin, tapi tidak pernah melebihi ruangnya. */
        .l-tengah { flex:1 1 0; min-height:0; display:flex; flex-direction:column; align-items:center; justify-content:center;
                    container-type:size; }
        .l-angka { font-size:clamp(96px, 30vmin, 340px); }

        @media (orientation: portrait) {
          .l-akar { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr) minmax(0,1fr); }
          /* Berdiri: QR di kiri, langkah-langkah di kanannya. */
          .l-badan { flex-direction:row; }
          .l-langkah { flex:0 0 44%; align-self:center; }
          .l-qr { width:min(100%, 26vh); }
          .l-angka { font-size:clamp(84px, 17vmin, 240px); }
        }
        /* iPadOS 16+ / Chrome 105+. Peramban lebih lama memakai ukuran
           perkiraan di atas. */
        @supports (width: 1cqw) {
          .l-qr { width:min(100cqw, 100cqh); height:min(100cqw, 100cqh); aspect-ratio:auto; }
          .l-angka { font-size:clamp(72px, min(34vmin, calc(100cqh - 18vmin)), 340px); }
        }
        /* Nomor baru masuk dengan satu gerakan pendek, supaya pergantiannya
           tertangkap mata dari jauh tanpa perlu bunyi. */
        .l-masuk { animation:l-masuk .5s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes l-masuk { from{opacity:0; transform:translateY(.12em) scale(.94)} to{opacity:1; transform:none} }
        /* Satu-satunya animasi berulang: nomor yang sedang dipanggil. */
        .l-panggil { animation:l-napas 1.8s ease-in-out infinite; }
        @keyframes l-napas { 0%,100%{opacity:1} 50%{opacity:.55} }
        @media (prefers-reduced-motion: reduce) {
          .l-masuk, .l-panggil { animation:none; }
        }
      `}</style>

      {/* ── KIRI: cara ikut antre ── */}
      <section className="l-panel">
        <header style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 'none' }}>
          <img src="/logo-pk.webp" alt="Pabrik Kenangan" width={196} height={110}
            style={{ width: 'clamp(64px, 10vmin, 116px)', height: 'auto', display: 'block' }} />
          <p style={{ fontSize: 'clamp(13px,1.9vmin,19px)', color: C.teks3, lineHeight: 1.3 }}>{boothName}</p>
        </header>

        <div style={{ flex: 'none', display: 'grid', gap: 'clamp(4px,0.9vmin,10px)' }}>
          <h1 style={{
            fontSize: 'clamp(22px, 4.4vmin, 46px)', fontWeight: 800, lineHeight: 1.12,
            letterSpacing: '-0.02em', textAlign: 'center', textWrap: 'balance',
          }}>
            {qrMati
              ? (papan?.mode === 'closing' ? 'Pengambilan nomor sudah ditutup' : 'Antrean belum dibuka')
              : 'Mau foto? Scan dulu untuk ambil nomor'}
          </h1>

          {qrMati ? (
            <p style={{ fontSize: 'clamp(14px,2.2vmin,22px)', color: C.teks2, textAlign: 'center', lineHeight: 1.4 }}>
              {papan?.mode === 'closing'
                ? 'Nomor yang sudah terbit tetap dilayani sampai habis.'
                : 'Nyalakan antrean dari dasbor untuk mulai menerima nomor.'}
            </p>
          ) : penuh ? (
            <p style={{ fontSize: 'clamp(14px,2.2vmin,22px)', color: C.aksen, fontWeight: 700, textAlign: 'center', lineHeight: 1.4 }}>
              Antrean sedang penuh. Coba scan lagi sebentar lagi.
            </p>
          ) : null}
        </div>

        <div className="l-badan">
          <div className="l-qr-wadah">
            <div className="l-qr" style={{
              padding: 'clamp(8px,2vmin,22px)', background: C.papan,
              border: `1px solid ${C.garis}`, borderRadius: R_KENDALI, boxSizing: 'border-box',
              // QR yang tidak bisa dipakai tetap digambar tapi dipudarkan:
              // layarnya tidak "berubah bentuk" saat antrean ditutup, dan
              // operator langsung melihat ada yang tidak aktif.
              opacity: qrMati ? 0.16 : 1,
            }}>
              <QRCodeSVG
                value={urlAntri}
                level="M"
                marginSize={0}
                fgColor={C.teks}
                bgColor="transparent"
                style={{ width: '100%', height: '100%', display: 'block' }}
              />
            </div>
          </div>

          <ol className="l-langkah" style={{
            listStyle: 'none', display: 'grid', gap: 'clamp(6px,1.3vmin,14px)',
            opacity: qrMati ? 0.35 : 1,
          }}>
            {[
              'Scan QR ini dengan kamera HP',
              'Ambil nomor, lalu pilih frame di HP',
              pakaiKode
                ? 'Saat nomormu tampil di sini, masukkan kodemu di layar booth'
                : 'Saat nomormu tampil di sini, tekan MULAI di layar booth',
            ].map((langkah, i) => (
              <li key={langkah} style={{ display: 'flex', alignItems: 'flex-start', gap: 'clamp(10px,1.6vmin,16px)' }}>
                <span style={{
                  flexShrink: 0, width: 'clamp(24px,3.6vmin,38px)', height: 'clamp(24px,3.6vmin,38px)',
                  borderRadius: '50%', background: C.teks, color: C.ground, fontWeight: 700,
                  fontSize: 'clamp(12px,1.9vmin,19px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {i + 1}
                </span>
                <span style={{ fontSize: 'clamp(14px,2.2vmin,22px)', color: C.teks2, lineHeight: 1.35, paddingTop: '0.15em' }}>
                  {langkah}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── KANAN: sekarang nomor berapa ── */}
      <section className="l-panel" aria-live="polite">
        <p style={{
          flex: 'none', fontSize: 'clamp(15px, 2.6vmin, 28px)', fontWeight: 700, letterSpacing: '.12em', color: C.teks3,
        }}>
          NOMOR SEKARANG
        </p>

        <div className="l-tengah">
          {!papan ? (
            <p className="l-angka" style={{ fontWeight: 800, lineHeight: 0.95, color: C.garis }}>–</p>
          ) : (
            // key = nomornya: nomor baru memicu animasi masuk dari awal.
            <p key={sekarang?.nomor ?? 'kosong'}
              className={`l-angka l-masuk${sekarang?.status === 'called' ? ' l-panggil' : ''}`}
              style={{
                fontWeight: 800, lineHeight: 0.95, letterSpacing: '-0.05em',
                color: sekarang ? C.aksen : C.garis, fontVariantNumeric: 'tabular-nums',
              }}>
              {sekarang ? sekarang.nomor : '–'}
            </p>
          )}

          <p style={{
            marginTop: 'clamp(10px,2vmin,22px)', fontSize: 'clamp(22px, 4.4vmin, 48px)', fontWeight: 800,
            lineHeight: 1.1, textAlign: 'center', color: sekarang ? C.teks : C.teks2,
          }}>
            {papan ? status : 'Memuat antrean'}
          </p>
          <p style={{
            marginTop: 'clamp(4px,0.9vmin,10px)', fontSize: 'clamp(15px, 2.6vmin, 28px)', color: C.teks2,
            textAlign: 'center', lineHeight: 1.35, fontVariantNumeric: 'tabular-nums',
          }}>
            {papan ? rinci : ' '}
          </p>
        </div>

        <div style={{ flex: 'none', borderTop: `1px solid ${C.garisTipis}`, paddingTop: 'clamp(10px,2vmin,24px)' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <p style={{ fontSize: 'clamp(13px, 2vmin, 21px)', fontWeight: 700, letterSpacing: '.12em', color: C.teks3 }}>
              BERIKUTNYA
            </p>
            <p style={{ fontSize: 'clamp(13px, 2vmin, 21px)', color: C.teks3 }}>
              {papan ? `${papan.menunggu} rombongan menunggu` : ''}
            </p>
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', gap: 'clamp(8px,1.4vmin,16px)', flexWrap: 'wrap',
            marginTop: 'clamp(8px,1.4vmin,16px)', minHeight: 'clamp(46px, 8vmin, 84px)',
          }}>
            {berikutnya.length === 0 ? (
              <p style={{ fontSize: 'clamp(15px, 2.4vmin, 26px)', color: C.teks3 }}>
                {papan ? 'Belum ada yang menunggu.' : ''}
              </p>
            ) : (
              <>
                {berikutnya.map((n) => (
                  <span key={n} style={{
                    minWidth: 'clamp(46px, 8vmin, 84px)', height: 'clamp(46px, 8vmin, 84px)',
                    padding: '0 clamp(8px,1.4vmin,16px)', boxSizing: 'border-box',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    border: `1px solid ${C.garis}`, borderRadius: R_KENDALI, background: C.ground,
                    fontSize: 'clamp(22px, 4vmin, 44px)', fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                  }}>
                    {n}
                  </span>
                ))}
                {lebihnya > 0 && (
                  <span style={{ fontSize: 'clamp(15px, 2.4vmin, 26px)', color: C.teks3, fontWeight: 600 }}>
                    +{lebihnya} lagi
                  </span>
                )}
              </>
            )}
          </div>

          {basi && (
            <p style={{ marginTop: 'clamp(8px,1.4vmin,16px)', fontSize: 'clamp(13px, 2vmin, 20px)', color: C.aksen, fontWeight: 700 }}>
              Koneksi terputus. Nomor di layar ini mungkin tertinggal.
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
