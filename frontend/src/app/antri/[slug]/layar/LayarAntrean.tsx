'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { QRCodeSVG } from 'qrcode.react'

/*
 * LAYAR ANTREAN (iPad di booth, menghadap tamu)
 *
 * Design read: papan panggil, bukan aplikasi. Dibaca dari 2-4 meter oleh
 * orang yang berdiri di keramaian, dan tidak pernah disentuh untuk
 * mengoperasikannya. Bentuknya SATU TIKET RAKSASA, motif yang sama dengan
 * tiket di HP tamu: potongan putih berisi QR, garis sobek, lalu badan merah
 * berisi nomor yang sedang dilayani.
 *
 * Isinya TIGA hal saja (keputusan pemilik 2026-12-06): QR untuk mengambil
 * nomor, nomor antrean sekarang, dan sisa waktu sesinya. Langkah-langkah,
 * daftar "berikutnya", dan jumlah yang menunggu sudah dibuang: semuanya ada
 * di HP tamu begitu QR-nya dipindai.
 *
 * Aturan yang dikunci:
 *   - Satu aksen saja: merah merek. Tema terang, tanpa emoji.
 *   - TIDAK ADA tombol, tautan, atau apa pun yang bisa ditekan.
 *   - Layarnya tidak pernah menggulir. Tingginya dikunci setinggi layar; QR
 *     dan angka yang menyesuaikan ruangnya (satuan cq), di iPad maupun HP,
 *     berdiri maupun rebah.
 *   - Gerak yang berjalan terus, semuanya transform/opacity dan semuanya
 *     punya arti:
 *       · cincin melebar dari nomor (makin cepat saat nomornya DIPANGGIL);
 *       · nomor bernapas pelan, berdenyut saat dipanggil;
 *       · garis sobek berjalan;
 *       · sapuan pindai lewat di BELAKANG modul QR (hanya mewarnai bagian
 *         putihnya, jadi tidak pernah mengganggu kamera) + sudut bidik;
 *       · titik dua jam berkedip selama timer berjalan; di menit terakhir
 *         kartu waktunya berdenyut, di 10 detik terakhir angkanya berdetak.
 *     Semuanya mati di bawah prefers-reduced-motion.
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
  sisa_sesi?: number
  sesi_berjalan?: boolean
  hitung_mundur?: boolean
  // Dihitung di sini saat jawaban tiba.
  targetSesi: number | null
  diterima: number
}

const C = {
  aksen: '#D42B22',
  aksenTua: '#B0201A',
  teks: '#150C09',
  teks3: '#7A6259',
  ground: '#FAF7F5',
  papan: '#FFFFFF',
  garis: 'rgba(21,12,9,0.10)',
}

const EASE = 'cubic-bezier(.16,1,.3,1)'

const GAYA = `
  /* Situs ini tidak punya reset CSS global: tanpa ini <body> membawa margin
     8px dan tiap <p> membawa margin 1em. */
  html, body { margin:0; padding:0; overflow:hidden; overscroll-behavior:none; background:${C.ground}; }
  .l-akar p { margin:0; padding:0; }

  .l-akar { --tepi:clamp(10px, 2.4vmin, 28px);   /* jarak tiket ke tepi layar */
            --isi:clamp(14px, 3.4vmin, 44px);    /* jarak isi ke tepi tiket   */
            --takik:clamp(11px, 2.4vmin, 28px);  /* jari-jari takik sobekan   */
            --bagi:41.6667%;                     /* letak garis sobek (5 / 12) */
            height:100vh; height:100dvh; box-sizing:border-box; overflow:hidden;
            padding:max(var(--tepi), env(safe-area-inset-top)) max(var(--tepi), env(safe-area-inset-right))
                    max(var(--tepi), env(safe-area-inset-bottom)) max(var(--tepi), env(safe-area-inset-left));
            -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; touch-action:none; }

  /* ── Tiket ── */
  .l-tiket { position:relative; height:100%; display:grid;
             grid-template-columns:minmax(0,5fr) minmax(0,7fr); grid-template-rows:minmax(0,1fr);
             border-radius:clamp(20px, 4.4vmin, 48px); overflow:hidden; background:${C.papan};
             box-shadow:0 1px 0 rgba(21,12,9,.04), 0 34px 60px -44px rgba(74,30,18,.5);
             /* Safari: tanpa lapisan sendiri, anak yang sedang di-transform
                bisa lolos dari sudut membulat induknya. */
             isolation:isolate; transform:translateZ(0); }

  /* Dua takik setengah lingkaran di ujung garis sobek. Lingkaran penuh yang
     separuhnya terpotong tepi tiket. */
  .l-takik { position:absolute; z-index:3; width:calc(var(--takik) * 2); height:calc(var(--takik) * 2);
             border-radius:50%; background:${C.ground}; left:var(--bagi); }
  .l-takik-a { top:0; transform:translate(-50%, -50%); }
  .l-takik-b { bottom:0; transform:translate(-50%, 50%); }

  /* ── Potongan kiri: QR ── */
  .l-potong { min-width:0; min-height:0; box-sizing:border-box; padding:var(--isi);
              display:flex; flex-direction:column; align-items:center; gap:clamp(8px, 2vmin, 22px); }
  .l-logo { flex:none; width:clamp(54px, 11vmin, 122px); height:auto; display:block; }
  .l-qr-wadah { flex:1 1 0; min-width:0; min-height:0; width:100%; display:grid; place-items:center;
                container-type:size; }
  .l-qr { --sudut:clamp(7px, 1.8vmin, 18px); position:relative; box-sizing:border-box;
          width:min(100%, 40vh); aspect-ratio:1;
          padding:clamp(8px, 1.8vmin, 20px); background:${C.papan};
          border-radius:clamp(10px, 2vmin, 22px); box-shadow:0 0 0 1px ${C.garis};
          transition:opacity .4s ease; }
  .l-qr-mati { opacity:.14; }
  .l-qr-kode { position:relative; z-index:1; width:100%; height:100%; display:block; }
  /* Sapuan pindai. Letaknya di BELAKANG modul QR (z-index 0, latar QR
     transparan): yang terwarnai hanya bagian putihnya, dan merah muda itu
     tetap terbaca kamera sebagai terang. */
  .l-qr-dalam { position:absolute; inset:0; overflow:hidden; border-radius:inherit; }
  .l-sapu { position:absolute; left:0; right:0; top:0; height:26%;
            background:linear-gradient(to bottom, rgba(212,43,34,0), rgba(212,43,34,.10) 55%, rgba(212,43,34,.36));
            transform:translateY(-100%); animation:l-sapu 3s cubic-bezier(.45,0,.55,1) infinite; }
  @keyframes l-sapu { 0% { transform:translateY(-100%); } 74%, 100% { transform:translateY(390%); } }
  /* Empat sudut bidik di luar QR. */
  .l-bidik { position:absolute; inset:calc(var(--sudut) * -1); pointer-events:none;
             animation:l-bidik 1.5s ease-in-out infinite alternate; }
  .l-bidik i { position:absolute; width:15%; height:15%; box-sizing:border-box;
               border:max(3px, .55vmin) solid ${C.aksen}; }
  .l-bidik i:nth-child(1) { left:0; top:0; border-right:0; border-bottom:0; border-top-left-radius:clamp(12px, 2.6vmin, 28px); }
  .l-bidik i:nth-child(2) { right:0; top:0; border-left:0; border-bottom:0; border-top-right-radius:clamp(12px, 2.6vmin, 28px); }
  .l-bidik i:nth-child(3) { left:0; bottom:0; border-right:0; border-top:0; border-bottom-left-radius:clamp(12px, 2.6vmin, 28px); }
  .l-bidik i:nth-child(4) { right:0; bottom:0; border-left:0; border-top:0; border-bottom-right-radius:clamp(12px, 2.6vmin, 28px); }
  @keyframes l-bidik { from { transform:scale(1); } to { transform:scale(1.035); } }
  .l-ajak { flex:none; font-size:clamp(15px, 3.3vmin, 36px); font-weight:800; line-height:1.15;
            letter-spacing:-.02em; text-align:center; color:${C.teks}; }

  /* ── Badan kanan: nomor + sisa waktu ── */
  .l-utama { position:relative; min-width:0; min-height:0; overflow:hidden; box-sizing:border-box;
             padding:var(--isi); display:flex; flex-direction:column; gap:clamp(8px, 1.8vmin, 20px);
             color:#fff; background:radial-gradient(120% 95% at 50% 42%, #E0372D 0%, ${C.aksen} 52%, #BC241C 100%); }
  /* Garis sobek yang berjalan, di tepi badan merah. */
  .l-jahit { position:absolute; z-index:2; left:0; top:var(--takik); bottom:var(--takik); width:4px; overflow:hidden; }
  .l-jahit::before { content:''; position:absolute; left:0; right:0; top:-28px; bottom:0;
                     background:repeating-linear-gradient(to bottom, rgba(255,255,255,.9) 0 14px, rgba(255,255,255,0) 14px 28px);
                     animation:l-jahit-y 1.2s linear infinite; }
  @keyframes l-jahit-y { to { transform:translateY(28px); } }
  @keyframes l-jahit-x { to { transform:translateX(28px); } }

  .l-kepala { position:relative; z-index:1; flex:none; display:flex; align-items:center;
              justify-content:space-between; gap:12px; min-height:clamp(20px, 3.6vmin, 40px); }
  .l-label { font-size:clamp(12px, 2.3vmin, 25px); font-weight:700; letter-spacing:.14em; color:rgba(255,255,255,.9); }
  .l-basi { flex:none; font-size:clamp(11px, 1.8vmin, 19px); font-weight:700; line-height:1.2;
            padding:.4em .9em; border-radius:999px; background:#fff; color:${C.aksenTua}; }

  .l-tengah { position:relative; flex:1 1 0; min-height:0; display:grid; place-items:center; container-type:size; }
  .l-angka-wadah { position:relative; display:grid; place-items:center; font-size:clamp(72px, 30vmin, 340px); }
  .l-angka { position:relative; z-index:1; font-weight:800; line-height:.86; letter-spacing:-.05em;
             font-variant-numeric:tabular-nums; white-space:nowrap; }
  /* Nomor baru masuk dengan satu gerakan, supaya pergantiannya tertangkap
     mata dari jauh tanpa perlu bunyi. */
  .l-masuk { animation:l-masuk .7s cubic-bezier(.34,1.4,.64,1) both; }
  @keyframes l-masuk { from { opacity:0; transform:scale(.6); } to { opacity:1; transform:none; } }
  .l-napas { display:inline-block; animation:l-napas 3.6s ease-in-out infinite; }
  .l-panggil .l-napas { animation:l-denyut 1.1s ease-in-out infinite; }
  @keyframes l-napas { 0%, 100% { transform:scale(1); } 50% { transform:scale(1.035); } }
  @keyframes l-denyut { 0%, 100% { transform:scale(1); } 50% { transform:scale(1.09); } }
  /* Cincin yang terus melebar dari nomor. */
  .l-cincin { position:absolute; left:50%; top:50%; width:1.1em; height:1.1em; margin:-.55em 0 0 -.55em;
              border-radius:50%; border:max(2px, .012em) solid #fff; box-sizing:border-box; opacity:0;
              animation:l-cincin var(--tempo, 4.8s) cubic-bezier(.25,.6,.45,1) infinite; }
  .l-cincin:nth-child(2) { animation-delay:calc(var(--tempo, 4.8s) / -3); }
  .l-cincin:nth-child(3) { animation-delay:calc(var(--tempo, 4.8s) / -1.5); }
  @keyframes l-cincin { from { opacity:var(--pekat, .5); transform:scale(.6); } to { opacity:0; transform:scale(2.5); } }

  /* Kartu sisa waktu: redup saat tidak ada timer, menyala putih begitu
     sesinya berjalan. */
  .l-waktu { position:relative; z-index:1; flex:none; box-sizing:border-box;
             display:flex; align-items:center; justify-content:space-between; gap:clamp(12px, 3vmin, 32px);
             padding:clamp(9px, 1.9vmin, 22px) clamp(14px, 3vmin, 36px);
             border-radius:clamp(14px, 2.6vmin, 28px); background:rgba(255,255,255,.15); color:#fff;
             transition:background-color .5s ease, color .5s ease; }
  .l-waktu-nyala { background:#fff; color:${C.teks}; box-shadow:0 22px 40px -26px rgba(60,10,6,.8); }
  .l-waktu-dekat { animation:l-waktu 1s ease-in-out infinite; }
  @keyframes l-waktu { 0%, 100% { transform:scale(1); } 50% { transform:scale(1.022); } }
  .l-waktu-label { font-size:clamp(11px, 2vmin, 22px); font-weight:700; letter-spacing:.14em; opacity:.9; }
  .l-waktu-nyala .l-waktu-label { color:${C.teks3}; opacity:1; }
  .l-waktu-angka { font-size:clamp(28px, 7.6vmin, 84px); font-weight:800; line-height:1; letter-spacing:-.03em;
                   font-variant-numeric:tabular-nums; white-space:nowrap; }
  .l-waktu-dekat .l-waktu-angka { color:${C.aksen}; }
  .l-titik { display:inline-block; animation:l-kedip 1s steps(1, end) infinite; }
  @keyframes l-kedip { 0% { opacity:1; } 50% { opacity:.25; } 100% { opacity:1; } }
  .l-detak { display:inline-block; transform-origin:right center; animation:l-detak .45s ${EASE}; }
  @keyframes l-detak { from { transform:scale(1.12); } to { transform:scale(1); } }

  /* ── Berdiri (iPad potret, HP): QR di atas, nomor di bawah ──
     Batasnya 5:6, bukan "orientation: portrait": di layar yang nyaris
     persegi (iPad layar terbagi, HP lipat) susunan menyamping memberi QR
     yang jauh lebih besar. */
  @media (max-aspect-ratio: 5/6) {
    .l-akar { --bagi:46.1538%; }  /* 6 / 13 */
    .l-tiket { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,6fr) minmax(0,7fr); }
    .l-takik { left:auto; top:var(--bagi); }
    .l-takik-a { left:0; bottom:auto; transform:translate(-50%, -50%); }
    .l-takik-b { right:0; bottom:auto; transform:translate(50%, -50%); }
    .l-qr { width:min(100%, 26vh); }
    .l-jahit { left:var(--takik); right:var(--takik); top:0; bottom:auto; width:auto; height:4px; }
    .l-jahit::before { left:-28px; top:0; right:0; bottom:0;
                       background:repeating-linear-gradient(to right, rgba(255,255,255,.9) 0 14px, rgba(255,255,255,0) 14px 28px);
                       animation-name:l-jahit-x; }
    .l-angka-wadah { font-size:clamp(64px, 26vmin, 300px); }
  }

  /* iPadOS 16+ / Chrome 105+: ukuran diambil dari ruang yang benar-benar
     tersisa. Peramban lebih lama memakai perkiraan di atas. */
  @supports (width: 1cqw) {
    .l-qr { width:calc(min(100cqw, 100cqh) - var(--sudut) * 2); height:calc(min(100cqw, 100cqh) - var(--sudut) * 2);
            aspect-ratio:auto; }
    .l-angka-wadah { font-size:clamp(56px, min(74cqh, 44cqw), 460px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .l-akar *, .l-akar *::before, .l-akar *::after { animation:none !important; transition:none !important; }
  }
`

function jamMenit(detik: number) {
  const m = Math.floor(detik / 60)
  return [String(m).padStart(2, '0'), String(detik % 60).padStart(2, '0')] as const
}

// "Strip" untuk nilai yang memang tidak ada. Digambar sebagai batang, bukan
// karakter tanda hubung: tebalnya ikut huruf di sekitarnya dan pembaca layar
// mendapat kalimatnya.
function Strip({ label }: { label: string }) {
  return (
    <span role="img" aria-label={label} data-strip style={{
      display: 'inline-block', width: '0.62em', height: '0.15em', borderRadius: '0.08em',
      background: 'currentColor', verticalAlign: 'middle', marginBottom: '0.12em',
    }} />
  )
}

export default function LayarAntrean({
  slug, urlAntri,
}: {
  slug: string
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
      // "basi" yang berbicara kalau putusnya lama.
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
  const dipanggil = sekarang?.status === 'called'
  const berfoto = sekarang?.status === 'serving'

  // ── QR: kapan masih berguna untuk dipindai ──
  const qrMati = papan != null && papan.mode !== 'on'
  const penuh = papan != null && papan.mode === 'on' && !papan.menerima_tiket
  const ajakan = !papan || (!qrMati && !penuh) ? null
    : papan.mode === 'off' ? 'Antrean belum dibuka'
    : papan.mode === 'closing' ? 'Pengambilan nomor sudah ditutup'
    : 'Antrean penuh, coba scan lagi nanti'

  // ── Sisa waktu sesi yang sedang berjalan ──
  const sisaSesi = berfoto && papan?.targetSesi != null
    ? Math.max(0, Math.round((papan.targetSesi - kini) / 1000))
    : null
  const berdetak = sisaSesi != null && sisaSesi > 0
  // Timer sudah habis tapi rombongannya masih di dalam: 00:00, bukan strip.
  const waktu = berdetak ? jamMenit(sisaSesi)
    : berfoto && (sisaSesi === 0 || papan?.sesi_berjalan) ? (['00', '00'] as const)
    : null
  const dekat = berdetak && sisaSesi <= 60
  const detikTerakhir = berdetak && sisaSesi <= 10

  // Cincin: cepat dan pekat saat nomornya dipanggil, tenang saat sesinya
  // berjalan, nyaris diam saat belum ada nomor.
  const irama = {
    '--tempo': dipanggil ? '2.1s' : sekarang ? '4.8s' : '7.5s',
    '--pekat': dipanggil ? 0.7 : sekarang ? 0.5 : 0.24,
  } as CSSProperties

  return (
    <div className="l-akar" style={{ background: C.ground, color: C.teks, fontFamily: "'Poppins',sans-serif" }}>
      <style>{GAYA}</style>

      <div className="l-tiket">
        {/* ── POTONGAN: QR untuk mengambil nomor ── */}
        <section className="l-potong">
          <img className="l-logo" src="/logo-pk.webp" alt="Pabrik Kenangan" width={196} height={110} />

          <div className="l-qr-wadah">
            {/* QR yang tidak bisa dipakai tetap digambar tapi dipudarkan:
                layarnya tidak "berubah bentuk" saat antrean ditutup, dan
                operator langsung melihat ada yang tidak aktif. */}
            <div className={`l-qr${qrMati ? ' l-qr-mati' : ''}`}>
              {!qrMati && (
                <>
                  <span className="l-qr-dalam" aria-hidden="true"><span className="l-sapu" /></span>
                  <span className="l-bidik" aria-hidden="true"><i /><i /><i /><i /></span>
                </>
              )}
              <QRCodeSVG
                className="l-qr-kode"
                value={urlAntri}
                // Tingkat koreksi Q: sapuan pindai lewat di belakang modulnya.
                level="Q"
                marginSize={0}
                fgColor={C.teks}
                bgColor="transparent"
              />
            </div>
          </div>

          <p className="l-ajak" style={ajakan ? { color: C.aksenTua } : undefined}>
            {ajakan ?? <><span style={{ color: C.aksen }}>Scan</span> untuk ambil nomor</>}
          </p>
        </section>

        {/* ── BADAN: nomor sekarang + sisa waktu ── */}
        <section className="l-utama" aria-live="polite">
          <span className="l-jahit" aria-hidden="true" />

          <div className="l-kepala">
            <p className="l-label">{dipanggil ? 'NOMOR DIPANGGIL' : 'NOMOR SEKARANG'}</p>
            {basi && <p className="l-basi">Koneksi terputus</p>}
          </div>

          <div className="l-tengah">
            <div className={`l-angka-wadah${dipanggil ? ' l-panggil' : ''}`} style={irama}>
              <span className="l-cincin" aria-hidden="true" />
              <span className="l-cincin" aria-hidden="true" />
              <span className="l-cincin" aria-hidden="true" />
              {/* key = nomornya: nomor baru memicu animasi masuk dari awal. */}
              <p key={sekarang?.nomor ?? 'kosong'} className="l-angka l-masuk"
                style={sekarang ? undefined : { color: 'rgba(255,255,255,.5)' }}>
                <span className="l-napas">
                  {sekarang ? sekarang.nomor : <Strip label="Belum ada nomor" />}
                </span>
              </p>
            </div>
          </div>

          <div className={`l-waktu${waktu ? ' l-waktu-nyala' : ''}${dekat ? ' l-waktu-dekat' : ''}`}>
            <p className="l-waktu-label">SISA WAKTU</p>
            <p className="l-waktu-angka">
              {waktu ? (
                // key berganti tiap detik di 10 detik terakhir = berdetak.
                <span key={detikTerakhir ? sisaSesi : 'tetap'} className={detikTerakhir ? 'l-detak' : undefined}>
                  {waktu[0]}<span className={berdetak ? 'l-titik' : undefined}>:</span>{waktu[1]}
                </span>
              ) : (
                <Strip label="Belum ada sesi berjalan" />
              )}
            </p>
          </div>
        </section>

        <span className="l-takik l-takik-a" aria-hidden="true" />
        <span className="l-takik l-takik-b" aria-hidden="true" />
      </div>
    </div>
  )
}
