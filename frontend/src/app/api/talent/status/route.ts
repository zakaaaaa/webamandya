import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

import { DASH_COOKIE, sesiSah } from '@/lib/dash-auth'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { bolehLihatTalent } from '@/lib/talent-akses'

/*
 * Ubah status penanganan satu pelamar.
 *
 * Rute /api/* TIDAK dilewati proxy (lihat matcher di proxy.ts), jadi
 * penjagaan sesi WAJIB diulang di sini. Kalau tidak, siapa pun yang menebak
 * alamat endpoint ini bisa mengubah data tanpa pernah melihat halaman masuk.
 *
 * Dua pintu yang sah, sama dengan dua tempat daftar ini tampil:
 *   - cookie sandi bersama dash.pabrikenangan.my.id;
 *   - sesi dasbor app.pabrikenangan.my.id yang lolos bolehLihatTalent.
 */

const STATUS_SAH = new Set(['baru', 'dihubungi', 'siap', 'tidak_cocok'])

async function berwenang(): Promise<boolean> {
  const jar = await cookies()
  if (await sesiSah(jar.get(DASH_COOKIE)?.value, process.env.DASH_PASSWORD ?? '')) return true

  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { data: admin } = await supabase
    .from('admin_users').select('role, client_id').eq('id', user.id).single()
  return bolehLihatTalent(admin)
}

export async function POST(req: Request) {
  if (!(await berwenang())) return NextResponse.json({ error: 'Tidak berwenang.' }, { status: 401 })

  let id = ''
  let status = ''
  try {
    const body = await req.json()
    id = typeof body.id === 'string' ? body.id : ''
    status = typeof body.status === 'string' ? body.status : ''
  } catch {
    return NextResponse.json({ error: 'Permintaan tidak terbaca.' }, { status: 400 })
  }

  // Divalidasi di sini juga, bukan hanya mengandalkan CHECK di Postgres:
  // pesan "status tidak dikenal" jauh lebih berguna daripada galat constraint
  // yang bocor apa adanya ke antarmuka.
  if (!id || !STATUS_SAH.has(status)) {
    return NextResponse.json({ error: 'Status tidak dikenal.' }, { status: 400 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const { error } = await supabase
    .from('crew_applicants')
    .update({ status })
    .eq('id', id)

  if (error) {
    console.error('[dash] gagal ubah status:', error.message)
    return NextResponse.json({ error: 'Gagal menyimpan.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
