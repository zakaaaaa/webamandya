/*
 * Talent pool crew freelance: tipe, status, dan pembacaan kolom sosmed.
 *
 * Dipakai bersama oleh dash.pabrikenangan.my.id (sandi bersama) dan menu
 * Talent Pool di dasbor app.pabrikenangan.my.id. Berkas ini aman untuk klien:
 * tidak ada env server di sini (penjagaan akses ada di lib/talent-akses.ts).
 */

export type Pelamar = {
  id: string
  full_name: string
  phone: string
  social: string | null
  status: string
  created_at: string
}

// Empat status, empat warna. Urutannya = urutan hidup seorang pelamar, dan
// itu juga urutan tombol saringan di atas daftar.
export const STATUS_TALENT: { nilai: string; label: string; warna: string; latar: string }[] = [
  { nilai: 'baru',        label: 'Baru',        warna: '#7A6259', latar: 'rgba(122,98,89,0.10)' },
  { nilai: 'dihubungi',   label: 'Dihubungi',   warna: '#D97706', latar: 'rgba(217,119,6,0.10)' },
  { nilai: 'siap',        label: 'Siap',        warna: '#059669', latar: 'rgba(5,150,105,0.10)' },
  { nilai: 'tidak_cocok', label: 'Tidak cocok', warna: '#9E8880', latar: 'rgba(158,136,128,0.12)' },
]

export function tanggalDaftar(iso: string) {
  return new Date(iso).toLocaleDateString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  })
}

/** 6281234567890 -> 0812-3456-7890, supaya terbaca dan bisa didikte lewat telepon. */
export function nomorTampil(phone: string) {
  const lokal = phone.startsWith('62') ? '0' + phone.slice(2) : phone
  return lokal.replace(/(\d{4})(\d{4})(\d+)/, '$1-$2-$3')
}

/* ────────────────────────────────────────────────────────────────────────
 * KOLOM SOSMED -> AKUN INSTAGRAM
 *
 * Kolom `social` disimpan apa adanya seperti yang diketik pendaftar (lihat
 * sql/2026-09-07_talent_pool_sosmed.sql). Isian yang benar-benar masuk:
 *   @nama            nama            Nama (huruf besar)
 *   ig: @nama        Instagram : @nama        ig (@nama)        @nama (Instagram)
 *   https://www.instagram.com/nama           instagram.com/nama
 *   @nama1, @nama2                            (dua akun IG)
 *   ig: @a ; TikTok: @b    instagram @a, tiktok @b    ig : a // tiktok : b
 *
 * Aturannya: pecah per akun (koma, titik koma, "//", "|", baris baru), lalu
 * tiap potongan dianggap Instagram KECUALI berlabel platform lain. Kolom
 * formulirnya berjudul "Instagram atau media sosial lain", jadi isian tanpa
 * label hampir selalu nama pengguna IG. Potongan yang bukan IG atau tidak
 * terbaca dikembalikan di `lain` supaya tetap tampil, tidak hilang diam-diam.
 * ──────────────────────────────────────────────────────────────────────── */

export type AkunSosmed = { ig: string[]; lain: string[] }

// Nama pengguna Instagram: huruf, angka, titik, garis bawah; maksimal 30.
const POLA_USERNAME = /^[a-z0-9._]{1,30}$/

// Path instagram.com yang bukan profil orang.
const BUKAN_PROFIL = new Set([
  'p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'direct', 'about',
  'legal', 'developer', 'share', 'web', 'challenge',
])

const TAUTAN_IG = /(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/(?:_u\/)?([A-Za-z0-9._]+)[^\s,;|]*/gi
// Label berdiri sebagai kata sendiri: "ig: nama" berlabel, tapi "nama_ig",
// "ig.foto", dan "@wa" adalah nama pengguna, bukan label.
const LABEL_IG = /(?:^|[^a-z0-9._@])(?:ig|instagram|insta)(?![a-z0-9._])/i
const LABEL_IG_SEMUA = /(?:^|[^a-z0-9._@])(?:ig|instagram|insta)(?![a-z0-9._])/gi
const LABEL_LAIN = /(?:^|[^a-z0-9._@])(?:tik\s*tok|tt|twitter|x|fb|facebook|youtube|yt|threads|linkedin|wa|whatsapp)(?![a-z0-9._])|tiktok\.com|twitter\.com|x\.com|facebook\.com|youtube\.com|youtu\.be|threads\.net|linkedin\.com/i
// "@nama" yang tidak menempel pada kata lain (supaya alamat email tidak ikut).
const HANDLE = /(?:^|[^A-Za-z0-9._])@([A-Za-z0-9._]+)/g
const PEMISAH = /\s*(?:[,;|\n]|\/\/|\s\/\s|\s(?:dan|and|&)\s)\s*/i

function rapikanUsername(mentah: string): string | null {
  const u = mentah.replace(/^@+/, '').replace(/\.+$/, '').toLowerCase()
  if (!POLA_USERNAME.test(u)) return null
  if (/^[._]+$/.test(u)) return null
  return u
}

export function uraikanSosmed(teks: string | null | undefined): AkunSosmed {
  const ig: string[] = []
  const lain: string[] = []
  if (!teks || !teks.trim()) return { ig, lain }

  const tambah = (u: string | null) => {
    if (u && !ig.includes(u)) ig.push(u)
  }

  // 1. Tautan instagram.com di mana pun letaknya.
  const sisa = teks.replace(TAUTAN_IG, (_, nama: string) => {
    if (!BUKAN_PROFIL.has(nama.toLowerCase())) tambah(rapikanUsername(nama))
    return ' '
  })

  // 2. Sisanya dipecah per akun.
  for (const mentah of sisa.split(PEMISAH)) {
    const potong = mentah.trim()
    if (!/[A-Za-z0-9]/.test(potong)) continue

    const labelIg = LABEL_IG.test(potong)
    if (!labelIg && LABEL_LAIN.test(potong)) {
      lain.push(potong)
      continue
    }

    const handle = [...potong.matchAll(HANDLE)].map((m) => rapikanUsername(m[1]))
    if (handle.some(Boolean)) {
      handle.forEach(tambah)
      continue
    }

    // Tanpa "@": buang label IG dan tanda baca, sisanya harus satu kata.
    const kata = potong.replace(LABEL_IG_SEMUA, ' ').replace(/[:()[\]"'“”‘’]/g, ' ').trim()
    if (!kata) continue
    const u = /\s/.test(kata) ? null : rapikanUsername(kata)
    if (u) tambah(u)
    else lain.push(potong)
  }

  return { ig, lain }
}

/** Tautan profil. Di iPhone/Android membuka aplikasi Instagram (universal link). */
export function tautanInstagram(username: string) {
  return `https://www.instagram.com/${encodeURIComponent(username)}/`
}
