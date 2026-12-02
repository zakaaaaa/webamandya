/*
 * Siapa yang boleh membuka Talent Pool dari dasbor app.pabrikenangan.my.id.
 *
 * Talent pool adalah data usaha Pabrik Kenangan sendiri (nomor WA pelamar
 * crew), bukan milik penyewa booth. Jadi selain super admin, hanya akun admin
 * klien "Pabrik Kenangan" yang melihatnya. Klien lain yang kelak memakai
 * dasbor yang sama tidak boleh ikut melihat nomor orang.
 *
 * TALENT_KLIEN_IDS (opsional, dipisah koma) mengganti daftar bawaan, misalnya
 * untuk replika demo yang memakai klien contoh. Hanya dibaca di server.
 *
 * dash.pabrikenangan.my.id tetap memakai sandi bersama (lib/dash-auth.ts).
 */

// clients.id milik "Pabrik Kenangan".
const KLIEN_PEMILIK = ['8b7e2163-239b-4267-8f8a-f088ee3541a5']

function klienPemilik(): string[] {
  const env = process.env.TALENT_KLIEN_IDS?.trim()
  return env ? env.split(',').map((s) => s.trim()).filter(Boolean) : KLIEN_PEMILIK
}

export function bolehLihatTalent(
  admin: { role: string | null; client_id: string | null } | null | undefined,
): boolean {
  if (!admin) return false
  if (admin.role === 'super_admin') return true
  return !!admin.client_id && klienPemilik().includes(admin.client_id)
}
