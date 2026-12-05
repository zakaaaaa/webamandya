'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Check, Copy, ExternalLink, Loader2, Users } from 'lucide-react'

// ============================================================
// PANEL ANTREAN PELANGGAN
//
// Menyalakan dan mematikan antrean adalah keputusan pemilik, bukan keputusan
// orang yang sedang berdiri melayani pengunjung. Karena itu sakelarnya di sini
// dan TIDAK ada di panel operator. Panel operator hanya menjalankan antrean
// yang sudah dinyalakan: memanggil, melewati, menerbitkan nomor manual.
//
// ATURAN YANG DITEGAKKAN DI SINI: menekan "matikan" saat masih ada orang
// memegang nomor tidak akan mematikannya, melainkan menurunkannya ke
// 'closing': pendaftaran baru ditutup, sisa antrean tetap dilayani, lalu
// mati sendiri saat bersih. Aturan yang sama ada di backend; dasbor menulis
// langsung ke Supabase (mengikuti pola DevicesManager) sehingga aturannya
// harus ikut ditegakkan di sini, bukan diasumsikan.
// ============================================================

// Sama dengan panel operator (antri/[slug]/operator/OperatorPanel.tsx).
const API = process.env.NEXT_PUBLIC_API_URL || 'https://api.pabrikenangan.my.id'

export type QueueStateRow = {
  device_id: string
  queue_slug: string
  mode: 'off' | 'on' | 'closing'
  operator_pin: string | null
  notify_lead: number
  max_queue_length: number
  walkin_ahead: number
}

export type DeviceLite = {
  id: string
  device_name: string | null
  clients: { id: string; name: string } | null
}

const C = {
  text: '#150C09',
  muted: 'rgba(92,70,61,0.92)',
  faint: 'rgba(139,114,105,0.95)',
  line: 'rgba(21,12,9,0.07)',
  red: '#D42B22',
}

const LABEL: Record<QueueStateRow['mode'], string> = {
  on: 'Aktif',
  closing: 'Pendaftaran ditutup',
  off: 'Mati',
}

function tanggalJakarta() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
}

export default function QueuePanel({
  devices,
  initial,
}: {
  devices: DeviceLite[]
  initial: QueueStateRow[]
}) {
  const supabase = createClient()
  const [rows, setRows] = useState<QueueStateRow[]>(initial)
  const [loading, setLoading] = useState<string | null>(null)
  const [note, setNote] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  // Device yang sedang ditanyai "berapa orang sudah antre?" sebelum dinyalakan.
  const [menyalakan, setMenyalakan] = useState<string | null>(null)
  const [jumlahAwal, setJumlahAwal] = useState<Record<string, string>>({})

  const byDevice = new Map(rows.map((r) => [r.device_id, r]))
  const daftar = devices.filter((d) => byDevice.has(d.id))

  async function ubahMode(row: QueueStateRow, diminta: 'on' | 'off', walkin = 0) {
    setLoading(row.device_id)
    setNote((n) => ({ ...n, [row.device_id]: '' }))
    try {
      let mode: QueueStateRow['mode'] = diminta

      if (diminta === 'off') {
        const { count } = await supabase
          .from('queue_tickets')
          .select('id', { count: 'exact', head: true })
          .eq('device_id', row.device_id)
          .eq('queue_date', tanggalJakarta())
          .in('status', ['waiting', 'called', 'serving'])

        if ((count ?? 0) > 0) {
          mode = 'closing'
          setNote((n) => ({
            ...n,
            [row.device_id]: `Masih ada ${count} orang mengantre. Pendaftaran ditutup, sisanya tetap dilayani lalu mati sendiri.`,
          }))
        }
      }

      // Orang yang sudah berdiri antre sebelum antrean dinyalakan tidak akan
      // pernah memindai QR, jadi tidak punya baris di queue_tickets. Inilah
      // satu-satunya momen sistem bisa mengetahui mereka ada. Saat antrean
      // benar-benar mati hitungannya dinolkan — kalau tidak, angkanya
      // menghantui acara berikutnya berhari-hari kemudian.
      //
      // Saat hanya turun ke 'closing' hitungannya TIDAK DITULIS sama sekali
      // (sama dengan POST /op/mode di backend): orang-orang itu masih berdiri
      // di depan booth. Menolkannya menghapus tombol MULAI mereka di kios dan
      // membuat pemegang nomor dipanggil mendahului mereka. Menulis ulang
      // angka yang dipegang halaman ini juga salah: angka itu basi begitu
      // operator mengoreksinya dari panelnya atau kios melaporkan sesi selesai,
      // dan angka basi yang ditulis balik menghidupkan lagi barisan yang
      // sudah habis — pemegang nomor tidak pernah dipanggil.
      const patch: { mode: QueueStateRow['mode']; updated_at: string; walkin_ahead?: number } = {
        mode,
        updated_at: new Date().toISOString(),
      }
      if (mode === 'on') patch.walkin_ahead = walkin
      if (mode === 'off') patch.walkin_ahead = 0

      const { error } = await supabase
        .from('device_queue_state')
        .update(patch)
        .eq('device_id', row.device_id)

      if (error) {
        setNote((n) => ({ ...n, [row.device_id]: 'Gagal menyimpan. Coba lagi.' }))
        return
      }

      // Untuk 'closing', tampilkan hitungan yang sebenarnya ada di server.
      // Gagal membaca tidak menggagalkan sakelar; angka lama dipakai dulu.
      let walkin_ahead = patch.walkin_ahead ?? row.walkin_ahead
      if (patch.walkin_ahead === undefined) {
        const { data: kini } = await supabase
          .from('device_queue_state')
          .select('walkin_ahead')
          .eq('device_id', row.device_id)
          .maybeSingle()
        if (kini && typeof kini.walkin_ahead === 'number') walkin_ahead = kini.walkin_ahead
      }

      setRows((prev) => prev.map((r) => (r.device_id === row.device_id ? { ...r, mode, walkin_ahead } : r)))
      setMenyalakan(null)

      // Dasbor menulis langsung ke tabel, jadi tidak ada yang memicu panggilan
      // seperti di POST /op/mode. Booth yang sedang menganggur saat itu tidak
      // akan memanggil nomor terdepan tanpa dorongan ini — tidak ada sesi yang
      // selesai untuk memicunya. Server menolak sendiri kalau booth sibuk atau
      // barisan fisik belum habis, dan kegagalannya tidak menggagalkan sakelar:
      // operator masih punya tombol "Panggil nomor" di panelnya.
      if (mode !== 'off') {
        fetch(`${API}/api/queue/${row.queue_slug}/op/call-next`, { method: 'POST' }).catch(() => {})
      }
    } finally {
      setLoading(null)
    }
  }

  async function salin(teks: string, kunci: string) {
    try {
      await navigator.clipboard.writeText(teks)
      setCopied(kunci)
      setTimeout(() => setCopied((c) => (c === kunci ? null : c)), 1600)
    } catch {
      /* clipboard bisa ditolak; tautannya tetap terlihat untuk disalin manual */
    }
  }

  if (daftar.length === 0) return null

  return (
    <section className="pk-card" style={{ padding: '24px', marginBottom: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <Users size={18} strokeWidth={1.8} color={C.red} />
        <h2 style={{ fontSize: 16, fontWeight: 700, color: C.text }}>Antrean pelanggan</h2>
      </div>
      <p style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.55, marginBottom: 20, maxWidth: '62ch' }}>
        Selama menyala, semua pengunjung mengambil nomor lewat QR di layar antrean (iPad di booth)
        dan kios hanya memulai sesi untuk nomor yang dipanggil. Selama mati, pengunjung yang
        memindai QR diminta langsung datang, dan kios menampilkan tombol mulai seperti biasa.
      </p>

      <div style={{ display: 'grid', gap: 14 }}>
        {daftar.map((d) => {
          const row = byDevice.get(d.id)!
          const hidup = row.mode !== 'off'
          const urlAntri = `https://www.pabrikenangan.my.id/antri/${row.queue_slug}`
          const urlOperator = `${urlAntri}/operator`
          // Layar iPad di booth: QR untuk mengambil nomor + nomor yang sedang
          // dilayani. Dibuka di iPad-nya sendiri, jadi cukup disalin dari sini.
          const urlLayar = `${urlAntri}/layar`

          return (
            <div key={d.id} style={{ border: `1px solid ${C.line}`, borderRadius: 16, padding: 18, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <p style={{ fontSize: 14.5, fontWeight: 600, color: C.text }}>
                    {d.device_name || 'Unnamed Device'}
                  </p>
                  <p style={{ fontSize: 12, color: C.faint, marginTop: 2 }}>
                    {d.clients?.name ?? 'Tanpa klien'}
                  </p>

                  <p style={{
                    display: 'inline-block', marginTop: 10, fontSize: 11.5, fontWeight: 700,
                    padding: '5px 11px', borderRadius: 999,
                    color: hidup ? C.red : C.faint,
                    background: hidup ? 'rgba(212,43,34,0.08)' : 'rgba(21,12,9,0.05)',
                  }}>
                    {LABEL[row.mode]}
                  </p>
                </div>

                <button
                  onClick={() => (hidup ? ubahMode(row, 'off') : setMenyalakan(menyalakan === d.id ? null : d.id))}
                  disabled={loading === d.id}
                  style={{
                    border: hidup ? `1px solid ${C.line}` : 'none',
                    background: hidup ? '#fff' : C.red,
                    color: hidup ? C.text : '#fff',
                    fontFamily: 'inherit', fontSize: 14, fontWeight: 700,
                    padding: '13px 20px', borderRadius: 14, cursor: 'pointer',
                    opacity: loading === d.id ? 0.6 : 1, minWidth: 152,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  }}>
                  {loading === d.id && <Loader2 size={15} strokeWidth={2} />}
                  {hidup ? 'Matikan antrean' : 'Nyalakan antrean'}
                </button>
              </div>

              {/*
                Ditanyakan SEBELUM antrean menyala, bukan sesudah. Begitu QR
                mulai dipindai, pemegang nomor pertama langsung membaca
                estimasinya; kalau barisan yang sudah berdiri belum terhitung,
                angka pertama yang dia lihat sudah salah dan tidak ada cara
                menariknya kembali.
              */}
              {!hidup && menyalakan === d.id && (
                <div style={{
                  marginTop: 14, padding: 16, borderRadius: 14,
                  background: 'rgba(212,43,34,0.04)', border: `1px solid ${C.line}`,
                }}>
                  <label htmlFor={`walkin-${d.id}`} style={{ fontSize: 13, fontWeight: 600, color: C.text, display: 'block' }}>
                    Berapa orang sudah antre tanpa qr sekarang?
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                    <input
                      id={`walkin-${d.id}`} type="number" min={0} max={30} inputMode="numeric"
                      value={jumlahAwal[d.id] ?? '0'}
                      onChange={(e) => setJumlahAwal((j) => ({ ...j, [d.id]: e.target.value }))}
                      style={{
                        width: 84, padding: '11px 12px', borderRadius: 12, fontFamily: 'inherit',
                        fontSize: 15, border: `1px solid ${C.line}`, background: '#fff', color: C.text,
                      }} />
                    <button
                      onClick={() => {
                        const n = parseInt(jumlahAwal[d.id] ?? '0', 10)
                        ubahMode(row, 'on', Number.isFinite(n) ? Math.min(30, Math.max(0, n)) : 0)
                      }}
                      disabled={loading === d.id}
                      style={{
                        border: 'none', background: C.red, color: '#fff', fontFamily: 'inherit',
                        fontSize: 14, fontWeight: 700, padding: '12px 20px', borderRadius: 12,
                        cursor: 'pointer', opacity: loading === d.id ? 0.6 : 1,
                      }}>
                      Nyalakan
                    </button>
                    <button onClick={() => setMenyalakan(null)}
                      style={{
                        border: `1px solid ${C.line}`, background: '#fff', color: C.muted,
                        fontFamily: 'inherit', fontSize: 14, fontWeight: 600,
                        padding: '12px 16px', borderRadius: 12, cursor: 'pointer',
                      }}>
                      Batal
                    </button>
                  </div>

                  {/*
                    Satu kalimat, tapi seluruh hitungan bertumpu padanya.
                    "Sudah antre" secara alami dibaca sebagai yang berdiri
                    menunggu, jadi tanpa baris ini orang di dalam booth tidak
                    ikut dihitung — dan saat sesinya selesai, hitungan turun
                    satu lalu pemegang nomor dipanggil padahal masih ada orang
                    berdiri di depannya.
                  */}
                  <p style={{ fontSize: 12, color: C.faint, marginTop: 10 }}>
                    Termasuk yang sedang berfoto.
                  </p>
                </div>
              )}

              {hidup && row.walkin_ahead > 0 && (
                <p style={{ fontSize: 12.5, color: C.muted, marginTop: 12, lineHeight: 1.55 }}>
                  {row.walkin_ahead} orang antre tanpa nomor. Pemegang nomor baru dipanggil
                  setelah barisan itu habis; operator bisa mengoreksi jumlahnya dari panelnya.
                </p>
              )}

              {note[d.id] && (
                <p style={{ fontSize: 12.5, color: C.muted, marginTop: 12, lineHeight: 1.55 }}>
                  {note[d.id]}
                </p>
              )}

              <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${C.line}`, display: 'grid', gap: 10, minWidth: 0 }}>
                {[
                  { label: 'Layar antrean', nilai: urlLayar, kunci: `${d.id}-l` },
                  { label: 'Halaman QR', nilai: urlAntri, kunci: `${d.id}-a` },
                  { label: 'Panel operator', nilai: urlOperator, kunci: `${d.id}-o` },
                ].map((baris) => (
                  <div key={baris.kunci} style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span style={{ fontSize: 12, color: C.faint, minWidth: 104 }}>{baris.label}</span>
                    <span style={{
                      flex: 1, fontSize: 12.5, color: C.muted, fontFamily: 'monospace',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {baris.nilai}
                    </span>
                    <button onClick={() => salin(baris.nilai, baris.kunci)} aria-label={`Salin ${baris.label}`}
                      style={{
                        border: `1px solid ${C.line}`, background: '#fff', borderRadius: 10,
                        width: 32, height: 32, display: 'flex', alignItems: 'center',
                        justifyContent: 'center', cursor: 'pointer', color: C.faint, flexShrink: 0,
                      }}>
                      {copied === baris.kunci
                        ? <Check size={14} strokeWidth={2.2} color={C.red} />
                        : <Copy size={14} strokeWidth={1.8} />}
                    </button>
                  </div>
                ))}

                {/*
                  Panel operator tidak lagi ber-PIN: dibuka langsung dari sini.
                  Siapa pun yang tahu URL-nya bisa masuk — diterima karena
                  cakupannya hanya memanggil dan melewati antrean satu booth.
                */}
                <a href={urlOperator} target="_blank" rel="noopener noreferrer"
                  style={{
                    minWidth: 0,
                    marginTop: 4, border: `1px solid ${C.line}`, background: '#fff', color: C.text,
                    fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700, padding: '12px 16px',
                    borderRadius: 12, textDecoration: 'none', display: 'flex',
                    alignItems: 'center', justifyContent: 'center', gap: 8,
                  }}>
                  <ExternalLink size={15} strokeWidth={1.9} /> Buka panel operator
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
