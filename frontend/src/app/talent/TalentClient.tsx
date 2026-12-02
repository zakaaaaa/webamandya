'use client'

import { useRouter } from 'next/navigation'
import { LogOut, TrendingUp, CalendarDays, Activity, Users } from 'lucide-react'

import DaftarTalent from '@/components/talent/DaftarTalent'
import type { Pelamar } from '@/lib/talent'

/*
 * DASBOR TALENT POOL (dash.pabrikenangan.my.id)
 *
 * Design read: alat kerja internal, dibuka sambil mencari orang untuk acara
 * lusa. Yang menentukan gunanya adalah seberapa cepat satu nama ditemukan dan
 * di-chat, bukan komposisi. VARIANCE 3 / MOTION 2 / DENSITY 4.
 *
 * Mengikuti sistem dasbor app: latar #FAF7F5, kartu clay bergradien untuk
 * statistik, glass-card putih radius 20 untuk tabel, aksen merah merek,
 * Poppins. Perbedaannya cuma satu dan disengaja: dasbor ini tidak punya
 * sidebar, karena isinya memang satu halaman saja.
 *
 * Daftarnya sendiri (cari, saring, status, tombol WA & Instagram) ada di
 * components/talent/DaftarTalent.tsx, dipakai juga oleh menu Talent Pool di
 * dasbor app.pabrikenangan.my.id.
 */

const C = {
  teks: '#150C09',
  teks4: '#9E8880',
  ground: '#FAF7F5',
}

const KARTU = [
  { bg: 'linear-gradient(160deg,#E83530 0%,#D42B22 55%,#C02018 100%)', glow: 'rgba(180,30,20,0.28)' },
  { bg: 'linear-gradient(160deg,#1050A0 0%,#1D6FB5 55%,#1558A0 100%)', glow: 'rgba(20,80,165,0.25)' },
  { bg: 'linear-gradient(160deg,#0A7A5A 0%,#059669 55%,#047857 100%)', glow: 'rgba(5,120,85,0.25)'  },
  { bg: 'linear-gradient(160deg,#B45309 0%,#D97706 55%,#B45309 100%)', glow: 'rgba(180,85,0,0.25)'  },
]

function rupiah(n: number) {
  return `Rp ${n.toLocaleString('id-ID')}`
}

export default function TalentClient({
  pelamar, pendapatanHari, pendapatanBulan, sesiHari,
}: {
  pelamar: Pelamar[]
  pendapatanHari: number
  pendapatanBulan: number
  sesiHari: number
}) {
  const router = useRouter()

  async function keluar() {
    await fetch('/api/talent/masuk', { method: 'DELETE' })
    router.replace('/masuk')
    router.refresh()
  }

  const statistik = [
    { label: 'Pendapatan Hari Ini', nilai: rupiah(pendapatanHari),  icon: TrendingUp   },
    { label: 'Pendapatan Bulan Ini', nilai: rupiah(pendapatanBulan), icon: CalendarDays },
    { label: 'Sesi Hari Ini',        nilai: String(sesiHari),        icon: Activity     },
    { label: 'Total Talent',         nilai: String(pelamar.length),  icon: Users        },
  ]

  return (
    <div style={{ minHeight: '100dvh', background: C.ground, color: C.teks, fontFamily: "'Poppins',sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap');
        *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
        .t-kartu { padding:20px; border-radius:22px; position:relative; overflow:hidden;
                   transition:transform .25s cubic-bezier(0.34,1.56,0.64,1); }
        .t-kartu:hover { transform:translateY(-4px); }
        .t-kartu::before { content:''; position:absolute; inset:0; border-radius:inherit;
                           pointer-events:none;
                           background:linear-gradient(135deg,rgba(255,255,255,0.18) 0%,transparent 50%); }
        .t-keluar { display:inline-flex; align-items:center; gap:7px; border:1px solid rgba(21,12,9,0.10);
                    background:#fff; color:#4A2E22; min-height:42px; padding:0 14px; border-radius:12px;
                    font-family:inherit; font-size:13px; font-weight:600; cursor:pointer; transition:all .18s; }
        .t-keluar:hover { border-color:rgba(212,43,34,0.35); color:#D42B22; }
        .t-statistik { display:grid; gap:14px; grid-template-columns:repeat(4,minmax(0,1fr)); }
        @media (max-width:1000px) { .t-statistik { grid-template-columns:repeat(2,minmax(0,1fr)); } }
        @media (max-width:560px)  { .t-statistik { grid-template-columns:minmax(0,1fr); } }
        @media (prefers-reduced-motion: reduce) { .t-kartu { transition:none; } }
      `}</style>

      <div style={{
        maxWidth: 1180, margin: '0 auto',
        padding: 'max(28px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) 56px max(20px, env(safe-area-inset-left))',
      }}>

        {/* ── KEPALA ── */}
        <header style={{
          display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
          gap: 16, flexWrap: 'wrap', marginBottom: 26,
        }}>
          <div>
            <h1 style={{ fontSize: 28, fontWeight: 900, letterSpacing: '-0.02em' }}>Talent Pool</h1>
            <p style={{ color: C.teks4, fontSize: 13.5, marginTop: 4 }}>
              Crew freelance yang mendaftar lewat pabrikenangan.my.id/karir
            </p>
          </div>
          <button className="t-keluar" onClick={keluar}>
            <LogOut size={15} /> Keluar
          </button>
        </header>

        {/* ── STATISTIK ── */}
        <div className="t-statistik" style={{ marginBottom: 26 }}>
          {statistik.map(({ label, nilai, icon: Icon }, i) => {
            const k = KARTU[i % KARTU.length]
            return (
              <div key={label} className="t-kartu" style={{
                background: k.bg,
                boxShadow: `inset 0 2px 3px rgba(255,255,255,0.18), 0 8px 24px ${k.glow}, 0 16px 40px rgba(0,0,0,0.04)`,
              }}>
                <div style={{ position: 'absolute', top: 0, left: 20, right: 20, height: 1, background: 'linear-gradient(90deg,transparent,rgba(255,255,255,0.35),transparent)' }} />
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 14 }}>
                  <p style={{ color: 'rgba(255,255,255,0.72)', fontSize: 10.5, fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase' }}>
                    {label}
                  </p>
                  <div style={{
                    width: 34, height: 34, borderRadius: 11, flexShrink: 0,
                    background: 'rgba(255,255,255,0.18)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.25)',
                  }}>
                    <Icon size={15} color="white" />
                  </div>
                </div>
                <p style={{ color: '#fff', fontSize: 24, fontWeight: 900, lineHeight: 1.1, letterSpacing: '-0.03em' }}>
                  {nilai}
                </p>
              </div>
            )
          })}
        </div>

        <DaftarTalent pelamar={pelamar} />
      </div>
    </div>
  )
}
