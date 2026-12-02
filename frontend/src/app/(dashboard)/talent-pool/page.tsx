import { createClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'

import { ambilSesiAdmin } from '@/lib/admin-session'
import { bolehLihatTalent } from '@/lib/talent-akses'
import DaftarTalent from '@/components/talent/DaftarTalent'

/*
 * Talent pool di dasbor app.pabrikenangan.my.id (juga tampil di aplikasi iOS).
 * Datanya sama dengan dash.pabrikenangan.my.id; bedanya hanya pintu masuk:
 * di sini akun dasbor, dibatasi oleh bolehLihatTalent (lib/talent-akses.ts).
 */

export const metadata: Metadata = {
  title: 'Talent Pool - Pabrik Kenangan',
  robots: { index: false, follow: false },
}

// Pendaftar baru dan perubahan status harus langsung terlihat.
export const dynamic = 'force-dynamic'

export default async function TalentPoolPage() {
  const { adminUser } = await ambilSesiAdmin()
  if (!bolehLihatTalent(adminUser)) redirect('/dashboard')

  // Service role: crew_applicants menyala RLS tanpa satu pun policy, jadi
  // token pengguna dasbor tidak akan mengembalikan apa pun di sini.
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const { data: pelamar, error } = await supabase
    .from('crew_applicants')
    .select('id, full_name, phone, social, status, created_at')
    .order('created_at', { ascending: false })

  if (error) console.error('[talent-pool] gagal membaca crew_applicants:', error.message)

  return (
    <div style={{ fontFamily: "'Poppins',sans-serif", animation: 'fade-up .35s ease both' }}>
      <div style={{ marginBottom: 22 }}>
        <h1 style={{ color: '#150C09', fontSize: 28, fontWeight: 700, marginBottom: 4 }}>Talent Pool</h1>
        <p style={{ color: 'rgba(122,98,89,0.8)', fontSize: 14 }}>
          Crew freelance yang mendaftar lewat pabrikenangan.my.id/karir
        </p>
      </div>

      {error ? (
        <div className="glass-card" style={{ padding: '36px 24px', textAlign: 'center', color: '#7A6259', fontSize: 14 }}>
          Data talent gagal dimuat. Muat ulang halaman ini sebentar lagi.
        </div>
      ) : (
        <DaftarTalent pelamar={pelamar ?? []} />
      )}
    </div>
  )
}
