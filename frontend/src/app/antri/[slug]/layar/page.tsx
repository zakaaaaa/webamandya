import { headers } from 'next/headers'
import { createClient } from '@supabase/supabase-js'
import LayarAntrean from './LayarAntrean'

// Layar antrean: iPad yang berdiri di booth, menghadap tamu. Isinya dua hal
// saja — QR untuk mengambil nomor, dan nomor yang sedang dilayani.
//
// TIDAK ADA TOMBOL di halaman ini (keputusan pemilik 2026-12-06). Layarnya
// disentuh tamu sepanjang acara, jadi apa pun yang bisa ditekan di sini cepat
// atau lambat akan ditekan orang yang salah. Memanggil dan melewati nomor
// tetap di panel operator (/antri/[slug]/operator), di HP operator sendiri.

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Layar Antrean - Pabrik Kenangan',
  robots: { index: false, follow: false },
  // "Tambahkan ke Layar Utama" di iPad lalu membukanya dari ikon itu
  // menghilangkan bilah alamat Safari, jadi layarnya penuh.
  appleWebApp: { capable: true, title: 'Antrean', statusBarStyle: 'default' as const },
}

// Tamu yang mencubit layar tidak boleh meninggalkannya dalam keadaan
// ter-zoom sampai operator sadar.
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

// Alamat yang masuk ke QR. Halaman /antri dilayani semua host deployment ini
// (www, app, dash), tapi yang dipindai tamu harus selalu www — alamat yang
// sama dengan standee cetak. Di luar domain produksi (pratinjau Vercel,
// localhost) dipakai host yang sedang dibuka, supaya QR-nya bisa diuji.
const SITUS = 'https://www.pabrikenangan.my.id'

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const { data: booth } = await supabase
    .from('device_queue_state')
    .select('queue_slug, devices(device_name)')
    .eq('queue_slug', slug.toLowerCase())
    .maybeSingle()

  if (!booth) {
    return (
      <div style={{
        minHeight: '100dvh', background: '#FAF7F5', color: '#150C09',
        fontFamily: "'Poppins',sans-serif",
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
      }}>
        <div style={{ maxWidth: 420, width: '100%' }}>
          <img src="/logo-pk.webp" alt="Pabrik Kenangan" width={196} height={110}
            style={{ width: 104, height: 'auto', marginBottom: 28, display: 'block' }} />
          <h1 style={{ fontSize: 19, fontWeight: 700, marginBottom: 8 }}>Booth tidak ditemukan</h1>
          <p style={{ fontSize: 14, color: '#5C463D', lineHeight: 1.6 }}>
            Kode booth ini tidak dikenal. Buka tautan &quot;Layar antrean&quot; dari dasbor,
            di bagian Antrean pelanggan.
          </p>
          <code style={{ display: 'block', marginTop: 20, fontSize: 12, color: '#8B7269', fontFamily: 'monospace' }}>
            /antri/{slug}/layar
          </code>
        </div>
      </div>
    )
  }

  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? ''
  const proto = h.get('x-forwarded-proto') ?? 'https'
  const asal = !host || host.endsWith('pabrikenangan.my.id') ? SITUS : `${proto}://${host}`

  const devices = Array.isArray(booth.devices) ? booth.devices[0] : booth.devices

  return (
    <LayarAntrean
      slug={booth.queue_slug}
      boothName={devices?.device_name ?? 'Photobooth'}
      urlAntri={`${asal}/antri/${booth.queue_slug}`}
    />
  )
}
