import { ambilSesiAdmin } from '@/lib/admin-session'
import { labelMetode } from '@/lib/metode-bayar'
import { Users, Monitor, Receipt, TrendingUp, Shield, Activity } from 'lucide-react'
import { HwidRow } from './HwidRow'
import { awalHariJakarta, formatWaktu } from '@/lib/waktu'

const superAdminNav = [
  { href: '/clients',      label: 'Clients',   icon: Users    },
  { href: '/devices',      label: 'Lisensi',   icon: Monitor  },
  { href: '/transactions', label: 'Transaksi', icon: Receipt  },
]

// ── Gradient solid per stat (pabrikenangan palette) ──

export default async function DashboardPage() {
  const { supabase, adminUser } = await ambilSesiAdmin()

  const isSuperAdmin = adminUser?.role === 'super_admin'

  // Dimulai sekarang, ditunggu di bawah — dulu baru berjalan setelah kartu
  // statistik selesai, sehingga halaman menunggu dua gelombang query berurutan.
  const hwidPromise = isSuperAdmin
    ? Promise.all([
        supabase.from('unregistered_devices').select('hwid, last_seen_at, created_at').order('last_seen_at', { ascending: false }).limit(20),
        supabase.from('devices').select('hwid, device_name, is_active, created_at, license_end').order('created_at', { ascending: false }),
      ])
    : null
  const terbaruPromise = isSuperAdmin
    ? null
    : Promise.resolve(
        supabase
          .from('sessions')
          .select('transaction_code,payment_method,payment_status,amount,created_at,devices(device_name)')
          .eq('client_id', adminUser?.client_id)
          .order('created_at', { ascending: false })
          .limit(8)
      )
  const hariIni = awalHariJakarta().toISOString()

  // "Sesi" = pelanggan yang benar-benar jadi: lunas atau voucher gratis.
  // Baris expired/pending (foto diambil lalu batal bayar, QR kedaluwarsa) dan
  // baris "Tambah Cetakan" (extra_print, menumpang pada sesi induknya) bukan
  // sesi baru — dulu semuanya ikut dihitung sehingga 3 pelanggan tertulis 10.
  const sesiJadi = (q: any) =>
    q.in('payment_status', ['paid', 'free'])
     .or('transaction_type.is.null,transaction_type.neq.extra_print')

  // ── SUPER ADMIN STATS ──
  let stats: any[] = []

  if (isSuperAdmin) {
    const [
      { count: totalClients },
      { count: totalDevices },
      { count: activeDevices },
      { count: todaySessions },
      { data: revenueData },
      { count: totalAdmins },
    ] = await Promise.all([
      supabase.from('clients').select('*', { count: 'exact', head: true }),
      supabase.from('devices').select('*', { count: 'exact', head: true }),
      supabase.from('devices').select('*', { count: 'exact', head: true }).eq('is_active', true),
      sesiJadi(supabase.from('sessions').select('*', { count: 'exact', head: true }).gte('created_at', hariIni)),
      // Pendapatan tetap memasukkan Tambah Cetakan — uangnya nyata.
      supabase.from('sessions').select('amount').eq('payment_status', 'paid').gte('created_at', hariIni),
      supabase.from('admin_users').select('*', { count: 'exact', head: true }).eq('role', 'admin'),
    ])

    const todayRevenue = revenueData?.reduce((s, r) => s + (Number(r.amount) || 0), 0) ?? 0

    stats = [
      { label: 'Total Client',     value: String(totalClients ?? 0),                     icon: Users      },
      { label: 'Total Lisensi',    value: String(totalDevices ?? 0),                     icon: Monitor    },
      { label: 'Lisensi Aktif',    value: String(activeDevices ?? 0),                    icon: Shield     },
      { label: 'Sesi Hari Ini',    value: String(todaySessions ?? 0),                    icon: Activity   },
      { label: 'Revenue Hari Ini', value: `Rp ${todayRevenue.toLocaleString('id-ID')}`,  icon: TrendingUp },
      { label: 'Total Admin',      value: String(totalAdmins ?? 0),                      icon: Receipt    },
    ]
  } else {
    // ── ADMIN STATS ──
    const cid = adminUser?.client_id
    const [
      { count: todaySessions },
      { data: revenueData },
      { count: activeVouchers },
      { count: activeDevices },
    ] = await Promise.all([
      sesiJadi(supabase.from('sessions').select('*', { count: 'exact', head: true }).eq('client_id', cid).gte('created_at', hariIni)),
      supabase.from('sessions').select('amount').eq('client_id', cid).eq('payment_status', 'paid').gte('created_at', hariIni),
      supabase.from('vouchers').select('*', { count: 'exact', head: true }).eq('client_id', cid).eq('is_active', true),
      supabase.from('devices').select('*', { count: 'exact', head: true }).eq('client_id', cid).eq('is_active', true),
    ])
    const todayRevenue = revenueData?.reduce((s, r) => s + (Number(r.amount) || 0), 0) ?? 0
    stats = [
      { label: 'Sesi Hari Ini',       value: String(todaySessions ?? 0),                   icon: Activity   },
      { label: 'Pendapatan Hari Ini', value: `Rp ${todayRevenue.toLocaleString('id-ID')}`, icon: TrendingUp },
      { label: 'Voucher Aktif',       value: String(activeVouchers ?? 0),                  icon: Receipt    },
      { label: 'Perangkat Aktif',     value: String(activeDevices ?? 0),                   icon: Monitor    },
    ]
  }

  // ── HWID DEBUG: Semua Perangkat (super admin only) ──
  let allDevicesList: any[] = []
  if (hwidPromise) {
    const [
      { data: unreg },
      { data: reg }
    ] = await hwidPromise

    const regMap = new Map()
    if (reg) {
      reg.forEach(d => {
        regMap.set(d.hwid, {
          hwid: d.hwid,
          firstSeen: d.created_at,
          lastSeen: d.created_at,
          deviceName: d.device_name || 'Tanpa Nama',
          status: d.is_active ? 'Aktif' : 'Tidak Aktif'
        })
      })
    }

    if (unreg) {
      unreg.forEach(d => {
        if (!regMap.has(d.hwid)) {
          regMap.set(d.hwid, {
            hwid: d.hwid,
            firstSeen: d.created_at,
            lastSeen: d.last_seen_at,
            deviceName: 'Unknown',
            status: 'Belum Terdaftar'
          })
        } else {
          const existing = regMap.get(d.hwid)
          existing.lastSeen = d.last_seen_at
        }
      })
    }

    allDevicesList = Array.from(regMap.values()).sort((a,b) => new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime())
  }

  // Recent sessions — hanya untuk ADMIN biasa
  let sessions: any[] = []
  if (terbaruPromise) {
    const { data } = await terbaruPromise
    sessions = data ?? []
  }

  const statusCfg: Record<string, { bg: string; color: string; border: string }> = {
    paid:    { bg: 'rgba(5,150,105,0.10)', color: '#059669', border: 'rgba(5,150,105,0.22)' },
    pending: { bg: 'rgba(217,119,6,0.10)', color: '#D97706', border: 'rgba(217,119,6,0.22)' },
    free:    { bg: 'rgba(212,43,34,0.08)', color: '#D42B22', border: 'rgba(212,43,34,0.18)' },
    expired: { bg: 'rgba(122,98,89,0.10)', color: '#7A6259', border: 'rgba(122,98,89,0.20)' },
    failed:  { bg: 'rgba(180,30,20,0.10)', color: '#B82018', border: 'rgba(180,30,20,0.20)' },
  }

  return (
    <>
      <style>{`
        @keyframes fade-up { from{opacity:0;transform:translateY(16px)} to{opacity:1;transform:translateY(0)} }
        .stat-card { animation: fade-up 0.4s ease both; }
        .table-section { animation: fade-up 0.4s ease 0.1s both; }
        .page-header   { animation: fade-up 0.4s ease 0.0s both; }

        /* minmax(0,1fr) — bukan 1fr — supaya angka panjang seperti
           "Rp 1.250.000" tidak melebarkan kolom dan merusak grid. */
        .stats-grid { display: grid; gap: 14px; margin-bottom: 28px; }
        .stats-grid.super { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .stats-grid.admin { grid-template-columns: repeat(4, minmax(0, 1fr)); }

        /* Satu kartu saja yang berwarna (pendapatan); sisanya netral, supaya
           angka yang paling sering dicari langsung terbaca. */
        .stat-card {
          padding: 18px 20px; border-radius: 16px; min-width: 0;
          background: #fff; border: 1px solid rgba(212,43,34,0.12);
        }
        .stat-card.utama { background: #D42B22; border-color: #D42B22; }
        .stat-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
        .stat-label {
          color: #9E8880; font-size: 11px; font-weight: 700; letter-spacing: 0.8px;
          text-transform: uppercase; line-height: 1.35;
        }
        .stat-card.utama .stat-label { color: rgba(255,255,255,0.78); }
        .stat-icon { color: #C0AFA9; flex-shrink: 0; }
        .stat-card.utama .stat-icon { color: rgba(255,255,255,0.7); }
        .stat-value {
          color: #150C09; font-weight: 800; line-height: 1; letter-spacing: -0.02em;
          font-size: clamp(21px, 2.1vw + 8px, 28px); font-variant-numeric: tabular-nums;
          overflow-wrap: anywhere;
        }
        .stat-card.utama .stat-value { color: #fff; }

        @media (max-width: 1100px) {
          .stats-grid.super,
          .stats-grid.admin { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 768px) {
          .page-header { margin-bottom: 20px !important; }
          .page-header h1 { font-size: 22px !important; }
        }
        /* HP: pendapatan selebar layar di atas, angka lain berjajar tiga. */
        @media (max-width: 520px) {
          .stats-grid { gap: 10px; margin-bottom: 20px; }
          .stats-grid.super,
          .stats-grid.admin { grid-template-columns: repeat(3, minmax(0, 1fr)); }
          .stat-card { padding: 12px 12px 14px; border-radius: 14px; }
          .stat-card.utama { grid-column: 1 / -1; order: -1; padding: 18px; }
          /* Super admin punya 5 angka pendamping: baris 3 + baris 2 (grid 6 kolom)
             supaya tidak ada kotak kosong. Kartu ke-4 dan ke-6 = baris kedua. */
          .stats-grid.super { grid-template-columns: repeat(6, minmax(0, 1fr)); }
          .stats-grid.super .stat-card { grid-column: span 2; }
          .stats-grid.super .stat-card:nth-child(4),
          .stats-grid.super .stat-card:nth-child(6) { grid-column: span 3; }
          .stats-grid.super .stat-card.utama { grid-column: 1 / -1; }
          .stat-card:not(.utama) .stat-icon { display: none; }
          .stat-card:not(.utama) .stat-top { margin-bottom: 10px; min-height: 27px; }
          .stat-card:not(.utama) .stat-label { font-size: 10px; letter-spacing: 0.5px; }
          .stat-card:not(.utama) .stat-value { font-size: 22px; }
          .stat-card.utama .stat-value { font-size: 30px; }
        }

        /* Transaksi terbaru: tabel di layar lebar, daftar dua baris di HP —
           tanpa geser ke samping, semua kolom penting langsung terlihat. */
        .trx-head { padding: 18px 24px; border-bottom: 1px solid rgba(212,43,34,0.08); display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .trx-link { color: #D42B22; font-size: 13px; font-weight: 700; text-decoration: none; white-space: nowrap; }
        .trx-link:hover { text-decoration: underline; }
        .trx-list { display: none; list-style: none; margin: 0; padding: 0; }
        .trx-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 13px 16px; border-bottom: 1px solid rgba(212,43,34,0.06); }
        .trx-item:last-child { border-bottom: 0; }
        .trx-kiri { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
        .trx-kanan { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; flex-shrink: 0; }
        .trx-nama { color: #150C09; font-size: 14px; font-weight: 700; line-height: 1.2; }
        .trx-meta { display: flex; align-items: center; gap: 8px; min-width: 0; color: #9E8880; font-size: 12px; line-height: 1; white-space: nowrap; }
        .trx-metode { color: #7A6259; font-size: 11px; font-weight: 700; border: 1px solid rgba(212,43,34,0.16); border-radius: 6px; padding: 3px 7px; }
        .trx-kode { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 11px; color: #B5A49D; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
        .trx-jumlah { color: #150C09; font-size: 14px; font-weight: 800; line-height: 1.2; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .trx-status { border-radius: 100px; padding: 3px 9px; font-size: 11px; font-weight: 700; line-height: 1; text-transform: capitalize; border: 1px solid transparent; }
        @media (max-width: 768px) {
          .trx-head { padding: 16px; }
          .trx-tabel { display: none; }
          .trx-list { display: block; }
        }

        .quick-link {
          display: flex; align-items: center; gap: 10px;
          padding: 11px 14px; border-radius: 12px;
          background: linear-gradient(160deg, rgba(212,43,34,0.05), rgba(212,43,34,0.02));
          border: 1px solid rgba(212,43,34,0.12);
          color: #7A6259; font-size: 13px; font-weight: 600;
          text-decoration: none; transition: all 0.2s;
          font-family: 'Poppins', sans-serif;
        }
        .quick-link:hover {
          background: linear-gradient(160deg, rgba(212,43,34,0.10), rgba(212,43,34,0.05));
          border-color: rgba(212,43,34,0.22);
          color: #D42B22; transform: translateX(3px);
        }

        .super-admin-info { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 28px; }
        @media (max-width: 900px) { .super-admin-info { grid-template-columns: minmax(0, 1fr); } }
        .hwid-full-width { grid-column: 1 / -1; }
      `}</style>

      <div style={{ fontFamily: "'Poppins',sans-serif" }}>

        {/* ── HEADER ── */}
        <div className="page-header" style={{ marginBottom: '32px' }}>
          <h1 style={{ color: '#150C09', fontSize: '30px', fontWeight: 900, fontFamily: 'Poppins,sans-serif', marginBottom: '6px', letterSpacing: '-0.02em' }}>
            Overview
          </h1>
          <p style={{ color: '#9E8880', fontSize: '14px' }}>
            Selamat datang, <span style={{ color: '#4A2E22', fontWeight: 700 }}>{adminUser?.full_name}</span>
          </p>
        </div>

        {/* ── STATS GRID ── */}
        <div className={`stats-grid ${isSuperAdmin ? 'super' : 'admin'}`}>
          {stats.map(({ label, value, icon: Icon }) => {
            const utama = label.startsWith('Pendapatan') || label.startsWith('Revenue')
            return (
              <div key={label} className={`stat-card${utama ? ' utama' : ''}`}>
                <div className="stat-top">
                  <p className="stat-label">{label}</p>
                  <Icon size={16} className="stat-icon" />
                </div>
                <p className="stat-value">{value}</p>
              </div>
            )
          })}
        </div>

        {/* ── SUPER ADMIN: cards + HWID debug ── */}
        {isSuperAdmin && (
          <div className="super-admin-info">

            {/* Quick access card */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
                <h3 style={{ color: '#150C09', fontSize: 15, fontWeight: 800, fontFamily: 'Poppins,sans-serif' }}>Quick Access</h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {superAdminNav.map(item => (
                  <a key={item.href} href={item.href} className="quick-link">
                    <div style={{ width: 30, height: 30, borderRadius: 9, flexShrink: 0, background: 'rgba(212,43,34,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#D42B22' }}>
                      <item.icon size={14} />
                    </div>
                    {item.label}
                    <span style={{ marginLeft: 'auto', color: '#C0AFA9', fontSize: 16 }}>→</span>
                  </a>
                ))}
              </div>
            </div>

            {/* System status */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
                <h3 style={{ color: '#150C09', fontSize: 15, fontWeight: 800, fontFamily: 'Poppins,sans-serif' }}>Status Sistem</h3>
              </div>
              {[
                { label: 'API Backend',  ok: true },
                { label: 'Database',     ok: true },
                { label: 'Storage',      ok: true },
                { label: 'Auth Service', ok: true },
              ].map((s, idx) => (
                <div key={s.label} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '11px 0',
                  borderBottom: idx < 3 ? '1px solid rgba(212,43,34,0.07)' : 'none',
                }}>
                  <span style={{ color: '#7A6259', fontSize: 13, fontFamily: "'Poppins',sans-serif" }}>{s.label}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <div style={{ width: 7, height: 7, borderRadius: '50%', background: s.ok ? '#059669' : '#D42B22', boxShadow: `0 0 0 2px ${s.ok ? 'rgba(5,150,105,0.15)' : 'rgba(212,43,34,0.15)'}` }} />
                    <span style={{ color: s.ok ? '#059669' : '#D42B22', fontSize: 10, fontWeight: 800, letterSpacing: 1 }}>
                      {s.ok ? 'ONLINE' : 'OFFLINE'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* ── HWID DEBUG PANEL ── */}
            <div className="glass-card hwid-full-width" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h3 style={{ color: '#150C09', fontSize: 15, fontWeight: 800, fontFamily: 'Poppins,sans-serif' }}>
                    HWID Debug — Terdaftar & Belum Terdaftar
                  </h3>
                </div>
                <span style={{
                  background: 'rgba(124,58,237,0.09)',
                  border: '1px solid rgba(124,58,237,0.18)',
                  borderRadius: 100, padding: '3px 12px',
                  color: '#7C3AED', fontSize: 11, fontWeight: 700, letterSpacing: 0.5,
                }}>
                  {allDevicesList.length} HWID
                </span>
              </div>

              {allDevicesList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 0', color: '#C0AFA9', fontSize: 13 }}>
                  Belum ada perangkat yang mencoba koneksi
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {allDevicesList.map((d) => (
                    <HwidRow
                      key={d.hwid}
                      hwid={d.hwid}
                      lastSeen={d.lastSeen}
                      firstSeen={d.firstSeen}
                      status={d.status}
                      deviceName={d.deviceName}
                    />
                  ))}
                </div>
              )}
            </div>

          </div>
        )}

        {/* ── ADMIN: tabel transaksi terbaru ── */}
        {!isSuperAdmin && (
          <div className="glass-card table-section" style={{ overflow: 'hidden' }}>
            <div className="trx-head">
              <div>
                <h2 style={{ color: '#150C09', fontSize: '16px', fontWeight: 800, fontFamily: 'Poppins,sans-serif', marginBottom: '2px' }}>
                  Transaksi Terbaru
                </h2>
                <p style={{ color: '#9E8880', fontSize: '12px' }}>
                  {sessions.length} transaksi terakhir
                </p>
              </div>
              <a href="/transactions" className="trx-link">Lihat semua</a>
            </div>

            {/* HP: daftar dua baris */}
            <ul className="trx-list">
              {sessions.map((s: any) => {
                const cfg = statusCfg[s.payment_status] || statusCfg.failed
                return (
                  <li key={s.transaction_code} className="trx-item">
                    <div className="trx-kiri">
                      <span className="trx-nama">{s.devices?.device_name ?? '—'}</span>
                      <span className="trx-meta">
                        <span className="trx-metode">{labelMetode(s.payment_method)}</span>
                        <span>{formatWaktu(s.created_at, { hour: '2-digit', minute: '2-digit' })}</span>
                        <span className="trx-kode">{s.transaction_code}</span>
                      </span>
                    </div>
                    <div className="trx-kanan">
                      <span className="trx-jumlah">Rp {Number(s.amount).toLocaleString('id-ID')}</span>
                      <span className="trx-status" style={{ background: cfg.bg, color: cfg.color, borderColor: cfg.border }}>
                        {s.payment_status}
                      </span>
                    </div>
                  </li>
                )
              })}
              {!sessions.length && (
                <li style={{ padding: '40px 16px', textAlign: 'center', color: '#C0AFA9', fontSize: '14px' }}>
                  Belum ada transaksi
                </li>
              )}
            </ul>

            <div className="pk-table-wrap trx-tabel">
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(212,43,34,0.07)' }}>
                    {['Kode Transaksi', 'Perangkat', 'Metode', 'Status', 'Jumlah', 'Waktu'].map(h => (
                      <th key={h} style={{
                        padding: '12px 20px', textAlign: 'left',
                        color: '#C0AFA9', fontSize: '10px',
                        fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase',
                        fontFamily: 'Poppins,sans-serif', whiteSpace: 'nowrap',
                        background: 'rgba(212,43,34,0.02)',
                      }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s: any) => {
                    const cfg = statusCfg[s.payment_status] || statusCfg.failed
                    return (
                      <tr key={s.transaction_code} className="table-row"
                        style={{ borderBottom: '1px solid rgba(212,43,34,0.05)', transition: 'background 0.15s' }}>
                        <td style={{ padding: '14px 20px', whiteSpace: 'nowrap' }}>
                          <span style={{ color: '#7A6259', fontSize: '12px', fontWeight: 600, fontFamily: 'monospace', background: 'rgba(212,43,34,0.05)', border: '1px solid rgba(212,43,34,0.10)', borderRadius: 8, padding: '3px 10px' }}>
                            {s.transaction_code.slice(0, 20)}…
                          </span>
                        </td>
                        <td style={{ padding: '14px 20px', color: '#4A2E22', fontSize: '13px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                          {s.devices?.device_name ?? '—'}
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <span style={{
                            background: 'rgba(212,43,34,0.07)', color: '#7A6259',
                            border: '1px solid rgba(212,43,34,0.14)', borderRadius: '8px',
                            padding: '4px 12px', fontSize: '12px', fontWeight: 700, textTransform: 'capitalize',
                          }}>
                            {labelMetode(s.payment_method)}
                          </span>
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <span style={{
                            background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`,
                            borderRadius: '100px', padding: '4px 12px',
                            fontSize: '11px', fontWeight: 800, whiteSpace: 'nowrap', textTransform: 'capitalize',
                          }}>
                            {s.payment_status}
                          </span>
                        </td>
                        <td style={{ padding: '14px 20px', color: '#150C09', fontSize: '14px', fontWeight: 800, whiteSpace: 'nowrap' }}>
                          Rp {Number(s.amount).toLocaleString('id-ID')}
                        </td>
                        <td style={{ padding: '14px 20px', color: '#9E8880', fontSize: '12px', whiteSpace: 'nowrap' }}>
                          {formatWaktu(s.created_at)}
                        </td>
                      </tr>
                    )
                  })}
                  {!sessions.length && (
                    <tr>
                      <td colSpan={6} style={{ padding: '48px 20px', textAlign: 'center', color: '#C0AFA9', fontSize: '14px' }}>
                        Belum ada transaksi
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
