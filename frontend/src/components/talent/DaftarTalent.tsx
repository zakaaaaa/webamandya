'use client'

import { useMemo, useState } from 'react'
import { Download, MessageCircle, Search } from 'lucide-react'

import {
  STATUS_TALENT, nomorTampil, tanggalDaftar, tautanInstagram, uraikanSosmed, type Pelamar,
} from '@/lib/talent'

/*
 * DAFTAR TALENT POOL — dipakai di dua tempat dengan isi yang sama:
 *   dash.pabrikenangan.my.id   (app/talent/TalentClient.tsx, sandi bersama)
 *   app.pabrikenangan.my.id/talent-pool (menu dasbor, juga di aplikasi iOS)
 *
 * Yang menentukan gunanya adalah seberapa cepat satu nama ditemukan lalu
 * dihubungi. Karena itu kolom sosmed dijadikan tombol: akun Instagram dibuka
 * lewat https://www.instagram.com/<nama>/, yang di iPhone/Android langsung
 * membuka aplikasi Instagram (universal link). Di aplikasi iOS Pabrik Kenangan,
 * tautan ke domain lain diserahkan ke sistem, jadi hasilnya sama.
 *
 * Layar lebar: tabel. Layar ≤ 768px: satu kartu per orang (pola .pk-mlist di
 * globals.css, sama dengan Transaksi/Voucher), tanpa geser ke samping.
 *
 * Semua penyaringan dikerjakan di klien. Talent pool ini berukuran puluhan
 * sampai ratusan baris; mengirim ulang permintaan ke server tiap ketikan
 * hanya menambah jeda tanpa menambah apa pun.
 */

const C = {
  aksen: '#D42B22',
  teks: '#150C09',
  teks2: '#4A2E22',
  teks3: '#7A6259',
  teks4: '#9E8880',
  garis: 'rgba(21,12,9,0.10)',
  garisTipis: 'rgba(21,12,9,0.06)',
}

function IkonInstagram({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.75" y="2.75" width="18.5" height="18.5" rx="5.5" />
      <circle cx="12" cy="12" r="4.25" />
      <circle cx="17.4" cy="6.6" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  )
}

function TombolInstagram({ username }: { username: string }) {
  return (
    <a
      className="tl-ig"
      href={tautanInstagram(username)}
      target="_blank"
      rel="noopener noreferrer"
      title={`Buka @${username} di Instagram`}
      aria-label={`Buka profil @${username} di Instagram`}
    >
      <IkonInstagram />
      <span className="tl-ig-nama">@{username}</span>
    </a>
  )
}

function PilihStatus({ p, onUbah }: { p: Pelamar; onUbah: (id: string, status: string) => void }) {
  const s = STATUS_TALENT.find((x) => x.nilai === p.status) ?? STATUS_TALENT[0]
  return (
    <select
      className="tl-pilih"
      value={p.status}
      onChange={(e) => onUbah(p.id, e.target.value)}
      style={{ color: s.warna, backgroundColor: s.latar }}
      aria-label={`Status ${p.full_name}`}
    >
      {STATUS_TALENT.map((x) => (
        <option key={x.nilai} value={x.nilai} style={{ color: C.teks, background: '#fff' }}>
          {x.label}
        </option>
      ))}
    </select>
  )
}

export default function DaftarTalent({ pelamar }: { pelamar: Pelamar[] }) {
  const [cari, setCari] = useState('')
  const [saring, setSaring] = useState<string | null>(null)
  const [data, setData] = useState(pelamar)
  const [sibuk, setSibuk] = useState<string | null>(null)
  const [galat, setGalat] = useState('')

  // Kolom sosmed diurai sekali per isian, bukan di setiap render baris.
  const sosmed = useMemo(() => {
    const m = new Map<string, ReturnType<typeof uraikanSosmed>>()
    for (const p of pelamar) m.set(p.id, uraikanSosmed(p.social))
    return m
  }, [pelamar])

  const hitung = useMemo(() => {
    const h: Record<string, number> = { baru: 0, dihubungi: 0, siap: 0, tidak_cocok: 0 }
    for (const p of data) h[p.status] = (h[p.status] ?? 0) + 1
    return h
  }, [data])

  const tampil = useMemo(() => {
    const q = cari.trim().toLowerCase().replace(/^@/, '')
    const angka = q.replace(/\D/g, '')
    return data.filter((p) => {
      if (saring && p.status !== saring) return false
      if (!q) return true
      return (
        p.full_name.toLowerCase().includes(q) ||
        (angka.length >= 3 && (p.phone.includes(angka) || nomorTampil(p.phone).replace(/\D/g, '').includes(angka))) ||
        (p.social ?? '').toLowerCase().includes(q)
      )
    })
  }, [data, cari, saring])

  async function ubahStatus(id: string, status: string) {
    const sebelum = data
    // Optimistis: daftar ini dipakai sambil menelepon orang, dan menunggu
    // bolak-balik server tiap kali menandai satu nama membuat ritmenya patah.
    setData((d) => d.map((p) => (p.id === id ? { ...p, status } : p)))
    setSibuk(id)
    setGalat('')
    try {
      const r = await fetch('/api/talent/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      })
      if (!r.ok) {
        setData(sebelum)
        setGalat('Status gagal disimpan. Coba lagi.')
      }
    } catch {
      setData(sebelum)
      setGalat('Status gagal disimpan. Periksa koneksi lalu coba lagi.')
    } finally {
      setSibuk(null)
    }
  }

  function unduhCsv() {
    const kolom = ['nama', 'nomor_wa', 'instagram', 'sosmed', 'status', 'tanggal_daftar']
    const baris = tampil.map((p) => [
      p.full_name,
      p.phone,
      (sosmed.get(p.id)?.ig ?? []).map((u) => '@' + u).join(' '),
      p.social ?? '',
      p.status,
      new Date(p.created_at).toISOString(),
    ])
    // Setiap sel dikutip dan tanda kutip di dalamnya digandakan. Nama orang
    // memang jarang memuat koma, tapi kolom sosmed berisi tempelan bebas —
    // satu koma di sana cukup untuk menggeser seluruh kolom di spreadsheet.
    const csv = [kolom, ...baris]
      .map((r) => r.map((sel) => `"${String(sel).replace(/"/g, '""')}"`).join(','))
      .join('\r\n')

    // BOM supaya Excel membaca UTF-8; tanpa ini nama beraksen jadi kacau.
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `talent-pool-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const kosong = (
    <p style={{ padding: '44px 24px', textAlign: 'center', color: C.teks3, fontSize: 14, lineHeight: 1.6 }}>
      {data.length === 0
        ? 'Belum ada yang mendaftar. Bagikan pabrikenangan.my.id/karir, dan pendaftar akan muncul di sini.'
        : 'Tidak ada yang cocok dengan pencarian ini.'}
    </p>
  )

  return (
    <div className="tl">
      <style>{`
        .tl { font-family:'Poppins',sans-serif; color:${C.teks}; }
        .tl-papan { background:#fff; border:1px solid rgba(212,43,34,0.10); border-radius:20px; overflow:hidden;
                    box-shadow:0 2px 12px rgba(212,43,34,0.06), 0 1px 3px rgba(0,0,0,0.04); }
        .tl-alat { display:flex; gap:12px; flex-wrap:wrap; align-items:center; margin-bottom:14px; }
        .tl-cari { position:relative; flex:1 1 260px; min-width:0; }
        .tl-cari svg { position:absolute; left:14px; top:50%; transform:translateY(-50%); pointer-events:none; }
        .tl-field { width:100%; padding:11px 14px 11px 40px; border-radius:14px; font-family:inherit;
                    font-size:15px; border:1px solid ${C.garis}; background:#fff; color:${C.teks};
                    transition:border-color .18s, box-shadow .18s; -webkit-appearance:none; appearance:none; }
        .tl-field::placeholder { color:${C.teks4}; }
        .tl-field:focus { outline:none; border-color:${C.aksen}; box-shadow:0 0 0 3px rgba(212,43,34,.14); }
        .tl-tombol { display:inline-flex; align-items:center; justify-content:center; gap:7px;
                     border:1px solid ${C.garis}; background:#fff; color:${C.teks2}; min-height:42px;
                     padding:0 14px; border-radius:12px; font-family:inherit; font-size:13px; font-weight:600;
                     cursor:pointer; text-decoration:none; white-space:nowrap; transition:all .18s; }
        .tl-tombol:hover:not(:disabled) { border-color:rgba(212,43,34,0.30); color:${C.aksen}; }
        .tl-tombol:disabled { opacity:.5; cursor:default; }
        .tl-wa:hover { border-color:rgba(5,150,105,0.35); color:#059669; }
        .tl-chips { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:16px; }
        .tl-chip { border:1px solid ${C.garis}; background:#fff; color:${C.teks3};
                   padding:8px 14px; border-radius:999px; font-family:inherit; font-size:13px;
                   font-weight:600; cursor:pointer; transition:all .18s; white-space:nowrap; }
        .tl-chip:hover { border-color:rgba(212,43,34,0.30); color:${C.aksen}; }
        .tl-chip.aktif { background:${C.aksen}; border-color:${C.aksen}; color:#fff; }
        .tl-chip-angka { opacity:.75; margin-left:2px; font-variant-numeric:tabular-nums; }

        /* Tombol akun Instagram: warna magenta khas IG supaya terbaca sebagai
           "buka Instagram", beda dari aksen merah dasbor. */
        .tl-ig { display:inline-flex; align-items:center; gap:6px; max-width:100%; min-width:0;
                 min-height:34px; padding:0 12px; border-radius:999px; text-decoration:none;
                 background:rgba(193,53,132,0.07); border:1px solid rgba(193,53,132,0.20); color:#B0306F;
                 font-family:inherit; font-size:13px; font-weight:600; line-height:1.2;
                 transition:background .18s, border-color .18s; }
        .tl-ig:hover { background:rgba(193,53,132,0.13); border-color:rgba(193,53,132,0.38); }
        .tl-ig:focus-visible, .tl-tombol:focus-visible, .tl-chip:focus-visible, .tl-pilih:focus-visible {
          outline:2px solid ${C.aksen}; outline-offset:2px; }
        .tl-ig svg { flex-shrink:0; }
        .tl-ig-nama { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
        .tl-ig-baris { display:flex; flex-wrap:wrap; gap:6px; min-width:0; }
        .tl-lain { display:block; color:${C.teks4}; font-size:12px; line-height:1.35; overflow-wrap:anywhere; }

        .tl-pilih { -webkit-appearance:none; appearance:none; border:1px solid transparent; border-radius:10px;
                    padding:7px 28px 7px 11px; font-family:inherit; font-size:12.5px; font-weight:600;
                    cursor:pointer; line-height:1.2;
                    background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%237A6259' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
                    background-repeat:no-repeat; background-position:right 10px center; }
        .tl-pilih:focus { outline:none; border-color:${C.aksen}; }

        .tl-tabel { width:100%; border-collapse:collapse; }
        .tl-tabel th { text-align:left; font-size:11px; font-weight:700; letter-spacing:.1em;
                       text-transform:uppercase; color:${C.teks4}; padding:14px 16px;
                       border-bottom:1px solid ${C.garisTipis}; white-space:nowrap; }
        .tl-tabel td { padding:12px 16px; border-bottom:1px solid ${C.garisTipis}; font-size:14px;
                       vertical-align:middle; }
        .tl-tabel tbody tr:last-child td { border-bottom:none; }
        .tl-tabel tbody tr:hover { background:rgba(212,43,34,0.03); }
        .tl-gulir { overflow-x:auto; }
        .tl-kaki { font-size:12px; color:${C.teks4}; margin-top:14px; }
        .tl-galat { margin-bottom:12px; padding:10px 14px; border-radius:12px; font-size:13px;
                    background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.18); color:#B82018; }

        @media (max-width:768px) {
          /* 16px: di bawah itu Safari iOS memperbesar halaman saat kolom diketuk. */
          .tl-field, .tl-pilih { font-size:16px; }
          .tl-pilih { padding:8px 30px 8px 12px; }
          .tl-ig { min-height:42px; padding:0 14px; }
          .tl-chip { padding:8px 12px; }
          /* Cari dan CSV satu baris; tombolnya diringkas jadi "CSV". */
          .tl-alat { flex-wrap:nowrap; gap:8px; align-items:stretch; }
          .tl-cari { flex:1 1 auto; }
          .tl-alat .tl-tombol { flex:0 0 auto; padding:0 12px; }
          .tl-hp-sembunyi { display:none; }
        }
      `}</style>

      {/* ── CARI + UNDUH ── */}
      <div className="tl-alat">
        <div className="tl-cari">
          <Search size={16} color={C.teks4} />
          <input
            className="tl-field"
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Cari nama, nomor, atau Instagram"
            aria-label="Cari talent"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
        <button className="tl-tombol" onClick={unduhCsv} disabled={tampil.length === 0} aria-label="Unduh CSV">
          <Download size={15} /> <span className="tl-hp-sembunyi">Unduh </span>CSV
        </button>
      </div>

      {/* ── SARINGAN STATUS ── */}
      <div className="tl-chips" role="group" aria-label="Saring status">
        <button className={`tl-chip ${saring === null ? 'aktif' : ''}`} onClick={() => setSaring(null)}
          aria-pressed={saring === null}>
          Semua <span className="tl-chip-angka">{data.length}</span>
        </button>
        {STATUS_TALENT.map((s) => (
          <button
            key={s.nilai}
            className={`tl-chip ${saring === s.nilai ? 'aktif' : ''}`}
            onClick={() => setSaring(saring === s.nilai ? null : s.nilai)}
            aria-pressed={saring === s.nilai}
          >
            {s.label} <span className="tl-chip-angka">{hitung[s.nilai] ?? 0}</span>
          </button>
        ))}
      </div>

      {galat && <div className="tl-galat" role="alert">{galat}</div>}

      <div className="tl-papan">
        {tampil.length === 0 ? kosong : (
          <>
            {/* ── HP: satu kartu per orang ── */}
            <ul className="pk-mlist">
              {tampil.map((p) => {
                const { ig, lain } = sosmed.get(p.id) ?? { ig: [], lain: [] }
                return (
                  <li key={p.id} className="pk-mitem" style={{ opacity: sibuk === p.id ? 0.55 : 1 }}>
                    <div className="pk-mbaris">
                      <div className="pk-mkiri">
                        <span className="pk-mjudul" style={{ fontSize: 15 }}>{p.full_name}</span>
                        {/* Nomor dan tanggal di baris sendiri-sendiri: kolom kiri
                            menyempit oleh pilihan status, dan pemisah "·" yang
                            terpotong di ujung baris tampak seperti salah ketik. */}
                        <span style={{ color: C.teks2, fontSize: 13, lineHeight: 1.3, fontVariantNumeric: 'tabular-nums' }}>
                          {nomorTampil(p.phone)}
                        </span>
                        <span className="pk-msub" style={{ fontSize: 12 }}>Daftar {tanggalDaftar(p.created_at)}</span>
                        {lain.length > 0 && <span className="tl-lain">{lain.join(' · ')}</span>}
                      </div>
                      <PilihStatus p={p} onUbah={ubahStatus} />
                    </div>
                    <div className="pk-maksi" style={{ alignItems: 'center' }}>
                      {ig.map((u) => <TombolInstagram key={u} username={u} />)}
                      <a
                        className="pk-mtombol pk-mtombol-aman pk-mtombol-kanan"
                        href={`https://wa.me/${p.phone}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Chat WhatsApp ${p.full_name}`}
                      >
                        <MessageCircle size={15} /> Chat
                      </a>
                    </div>
                  </li>
                )
              })}
            </ul>

            {/* ── LAYAR LEBAR: tabel ── */}
            <div className="tl-gulir pk-dtabel">
              <table className="tl-tabel">
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Nomor WhatsApp</th>
                    <th>Instagram</th>
                    <th>Daftar</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {tampil.map((p) => {
                    const { ig, lain } = sosmed.get(p.id) ?? { ig: [], lain: [] }
                    return (
                      <tr key={p.id} style={{ opacity: sibuk === p.id ? 0.55 : 1 }}>
                        <td style={{ fontWeight: 600, color: C.teks }}>{p.full_name}</td>
                        <td style={{ color: C.teks2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {nomorTampil(p.phone)}
                        </td>
                        <td style={{ maxWidth: 280 }}>
                          {ig.length === 0 && lain.length === 0 ? (
                            <span style={{ color: C.teks4 }}>&mdash;</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                              {ig.length > 0 && (
                                <div className="tl-ig-baris">
                                  {ig.map((u) => <TombolInstagram key={u} username={u} />)}
                                </div>
                              )}
                              {lain.length > 0 && <span className="tl-lain">{lain.join(' · ')}</span>}
                            </div>
                          )}
                        </td>
                        <td style={{ color: C.teks3, whiteSpace: 'nowrap' }}>{tanggalDaftar(p.created_at)}</td>
                        <td><PilihStatus p={p} onUbah={ubahStatus} /></td>
                        <td style={{ textAlign: 'right' }}>
                          <a
                            className="tl-tombol tl-wa"
                            href={`https://wa.me/${p.phone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle size={15} /> Chat
                          </a>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <p className="tl-kaki">Menampilkan {tampil.length} dari {data.length} talent.</p>
    </div>
  )
}
