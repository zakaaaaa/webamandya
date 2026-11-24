'use client'

import { useState, useCallback, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { useRouter, usePathname } from 'next/navigation'
import { formatWaktu } from '@/lib/waktu'
import {
  Images, Download, Search, Filter, X, ChevronLeft, ChevronRight,
  Calendar, Monitor, ZoomIn, ExternalLink, CheckSquare, Square,
  DownloadCloud, Eye, Clock, Camera, Layers
} from 'lucide-react'

type Session = {
  id: string
  transaction_code: string
  created_at: string
  result_url: string | null
  payment_status: string
  payment_method: string
  devices: { id: string; device_name: string } | null
  clients: { name: string } | null
  photos: { photo_url: string; photo_order: number }[]
}

type Device = { id: string; device_name: string }

type Props = {
  sessions: Session[]
  devices: Device[]
  totalCount: number
  totalPages: number
  currentPage: number
  isSuperAdmin: boolean
  filters: { device: string; date: string; search: string }
}

const STATUS_STYLE: Record<string, { bg: string; color: string; border: string }> = {
  paid:    { bg:'rgba(16,185,129,0.1)',  color:'#059669', border:'rgba(16,185,129,0.2)'  },
  pending: { bg:'rgba(245,158,11,0.1)',  color:'#D97706', border:'rgba(245,158,11,0.2)'  },
  free:    { bg:'rgba(212,43,34,0.1)',  color:'#E83530', border:'rgba(212,43,34,0.2)'  },
  bypass:  { bg:'rgba(212,43,34,0.1)',  color:'#E83530', border:'rgba(212,43,34,0.2)'  },
  expired: { bg:'rgba(239,68,68,0.1)',   color:'#B82018', border:'rgba(239,68,68,0.2)'   },
  failed:  { bg:'rgba(239,68,68,0.1)',   color:'#B82018', border:'rgba(239,68,68,0.2)'   },
}

export default function GalleryClient({
  sessions, devices, totalCount, totalPages, currentPage, isSuperAdmin, filters
}: Props) {
  const router   = useRouter()
  const pathname = usePathname()
  const [isPending, startTransition] = useTransition()

  const [lightbox, setLightbox]       = useState<Session | null>(null)
  const [lightboxTab, setLightboxTab] = useState<'strip'|'photos'>('strip')
  const [selected, setSelected]       = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode]   = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [bulkDownloading, setBulkDl]  = useState(false)
  const [localSearch, setLocalSearch] = useState(filters.search)

  const pushFilter = useCallback((updates: Record<string, string>) => {
    const sp     = new URLSearchParams()
    const merged = { ...filters, page: '1', ...updates }
    Object.entries(merged).forEach(([k, v]) => { if (v) sp.set(k, v) })
    startTransition(() => router.push(`${pathname}?${sp.toString()}`))
  }, [filters, pathname, router])

  const goPage = (p: number) => {
    const sp     = new URLSearchParams()
    const merged = { ...filters, page: String(p) }
    Object.entries(merged).forEach(([k, v]) => { if (v) sp.set(k, v) })
    startTransition(() => router.push(`${pathname}?${sp.toString()}`))
  }

  const downloadFile = async (url: string, filename: string) => {
    try {
      const res  = await fetch(url)
      const blob = await res.blob()
      const a    = document.createElement('a')
      a.href     = URL.createObjectURL(blob)
      a.download = filename
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) { console.error(e) }
  }

  const handleDownloadStrip = async (s: Session) => {
    if (!s.result_url) return
    setDownloading(s.id)
    await downloadFile(s.result_url, `strip_${s.transaction_code.slice(0,12)}.png`)
    setDownloading(null)
  }

  const handleBulkDownload = async () => {
    if (selected.size === 0) return
    setBulkDl(true)
    const toDownload = sessions.filter(s => selected.has(s.id) && s.result_url)
    for (const s of toDownload) {
      await downloadFile(s.result_url!, `strip_${s.transaction_code.slice(0,12)}.png`)
      await new Promise(r => setTimeout(r, 300))
    }
    setBulkDl(false)
    setSelected(new Set())
    setSelectMode(false)
  }

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const selectAll = () => {
    if (selected.size === sessions.length) setSelected(new Set())
    else setSelected(new Set(sessions.map(s => s.id)))
  }

  const formatDate      = (d: string) => formatWaktu(d, { dateStyle:'medium', timeStyle:'short' })
  const formatDateShort = (d: string) => formatWaktu(d, { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' })

  const activeFilterCount = [filters.device, filters.date, filters.search].filter(Boolean).length

  return (
    <>
      <style>{`
        @keyframes fade-up  { from{opacity:0;transform:translateY(14px)} to{opacity:1;transform:translateY(0)} }
        @keyframes fade-in  { from{opacity:0} to{opacity:1} }
        @keyframes scale-in { from{opacity:0;transform:scale(.94)} to{opacity:1;transform:scale(1)} }
        @keyframes spin     { to{transform:rotate(360deg)} }
        .page-header  { animation:fade-up .45s ease both }
        .toolbar-row  { animation:fade-up .45s ease .08s both }
        .gallery-grid { animation:fade-up .45s ease .16s both }
        .pager-row    { animation:fade-up .45s ease .24s both }
        .card-item    { animation:scale-in .35s ease both }
        .card-item:hover .card-overlay { opacity:1!important }
        .card-item:hover .card-img     { transform:scale(1.04) }
        .card-item.selected            { outline:2px solid #D42B22; outline-offset:2px }
        .lb-backdrop { animation:fade-in .15s ease both }
        .lb-content  { animation:scale-in .2s ease both }
        .btn-icon { display:flex; align-items:center; gap:6px; padding:8px 14px; border-radius:10px; font-size:13px; font-weight:600; cursor:pointer; transition:all .2s; border:1px solid transparent; font-family:'Poppins',sans-serif; }
        .btn-icon:hover { filter:brightness(1.1); transform:translateY(-1px) }
        .btn-icon:active { transform:translateY(0) }
        .page-btn { width:34px; height:34px; border-radius:8px; display:flex; align-items:center; justify-content:center; border:1px solid rgba(212,43,34,0.07); background:rgba(212,43,34,0.04); color:rgba(122,98,89,0.95); cursor:pointer; transition:all .15s; font-size:13px; font-weight:600; font-family:'Poppins',sans-serif; }
        .page-btn:hover:not(:disabled) { background:rgba(212,43,34,.15); border-color:rgba(212,43,34,.3); color:#E83530 }
        .page-btn.active { background:linear-gradient(135deg,#E83530,#C02018); border-color:transparent; color:white }
        .page-btn:disabled { opacity:.3; cursor:default }
        .input-field { background:rgba(212,43,34,0.055); border:1px solid rgba(212,43,34,0.07); border-radius:10px; color:#150C09; font-size:13px; padding:8px 12px 8px 36px; outline:none; transition:all .2s; font-family:'Poppins',sans-serif; width:100%; }
        .input-field::placeholder { color:rgba(158,136,128,0.95) }
        .input-field:focus { border-color:rgba(212,43,34,.4); background:rgba(212,43,34,0.07); box-shadow:0 0 0 3px rgba(212,43,34,.1) }
        .select-field { background:rgba(212,43,34,0.055); border:1px solid rgba(212,43,34,0.07); border-radius:10px; color:rgba(21,12,9,0.85); font-size:13px; padding:8px 12px; outline:none; cursor:pointer; font-family:'Poppins',sans-serif; }
        .select-field:focus { border-color:rgba(212,43,34,.4) }
        option { background:#FFFFFF; color:#150C09 }

        /* ── GRID GALERI ──
           Kerapatan kolom mengikuti lebar yang benar-benar tersedia, bukan
           satu lompatan dari 4 kolom ke 2 kolom. */
        .gallery-grid-inner {
          display:grid; gap:14px;
          grid-template-columns:repeat(4,minmax(0,1fr));
        }
        /* 4 kolom sampai ~1000px (sidebar 248px sudah diperhitungkan),
           3 kolom di tablet, 2 kolom di ponsel — kartu tidak pernah
           menyempit di bawah ~150px. */
        @media (max-width:1000px){ .gallery-grid-inner { grid-template-columns:repeat(3,minmax(0,1fr)) } }
        @media (max-width:620px) { .gallery-grid-inner { grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px } }

        /* ── TOOLBAR ──
           Di layar sempit kontrol berdiri sendiri-sendiri satu baris penuh
           supaya nama perangkat & tanggal tidak terpotong. */
        @media (max-width:600px) {
          .toolbar-row { gap:8px !important }
          .toolbar-row > div:first-child { flex-basis:100% !important; }
          .toolbar-row .select-field { width:100%; }
          .toolbar-row > div:nth-child(2),
          .toolbar-row > div:nth-child(3) { flex:1 1 45%; min-width:0 }
          .toolbar-count { margin-left:0 !important; flex-basis:100% }
        }
        /* HP ≤ 420px (iPhone biasa/SE): dua kolom membuat "Semua Perangkat" terpotong. */
        @media (max-width:420px) {
          .toolbar-row > div:nth-child(2),
          .toolbar-row > div:nth-child(3) { flex-basis:100% }
        }

        /* ── LIGHTBOX ──
           Panel meta 220px di samping gambar tidak muat di layar sempit;
           di bawah 820px ia turun ke bawah gambar. */
        @media (max-width:820px) {
          /* Satu area gulir saja (induknya), bukan dua area bersarang yang
             saling berebut ruang saat gambar dan panel meta ditumpuk. */
          .lb-body { flex-direction:column; overflow:auto !important }
          .lb-body > div { flex:none !important; overflow:visible !important }
          .lb-meta {
            width:100% !important;
            border-left:none !important;
            border-top:1px solid rgba(212,43,34,0.055);
            flex-shrink:1 !important;
          }
          .lb-head { flex-wrap:wrap; gap:10px }
          .lb-title { flex:1 1 0; min-width:0 }
          .lb-title p:last-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
          .lb-close { order:2 }
          .lb-actions { order:3; flex:1 0 100% }
          .lb-actions > * { flex:1 1 0; justify-content:center; min-height:38px; white-space:nowrap }
          .lb-meta-list { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px 16px !important }
          .lb-backdrop { padding:12px !important }
        }
        .lb-actions { display:flex; align-items:center; gap:8px }
        .lb-title { margin-right:auto }
      `}</style>

      <div style={{ fontFamily:"'Poppins',sans-serif" }}>

        {/* PAGE HEADER */}
        <div className="page-header" style={{ marginBottom:'28px' }}>
          <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
            <div>
              <h1 style={{ color:'#150C09', fontSize:'28px', fontWeight:700, fontFamily:'Poppins,sans-serif', marginBottom:'4px' }}>Galeri Foto</h1>
              <p style={{ color:'rgba(122,98,89,0.8)', fontSize:'14px' }}>{totalCount.toLocaleString('id-ID')} hasil foto tersimpan</p>
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              {selectMode && selected.size > 0 && (
                <button className="btn-icon" disabled={bulkDownloading} onClick={handleBulkDownload}
                  style={{ background:'linear-gradient(135deg,#E83530,#C02018)', color:'#fff', boxShadow:'0 4px 16px rgba(212,43,34,.3)' }}>
                  {bulkDownloading
                    ? <><div style={{ width:13,height:13,border:'2px solid rgba(122,98,89,0.8)',borderTopColor:'#150C09',borderRadius:'50%',animation:'spin .8s linear infinite' }}/>{selected.size} file...</>
                    : <><DownloadCloud size={14}/>{selected.size} Download</>}
                </button>
              )}
              {selectMode && (
                <button className="btn-icon" onClick={selectAll}
                  style={{ background:'rgba(212,43,34,0.055)', color:'rgba(21,12,9,0.8)', border:'1px solid rgba(212,43,34,0.08)' }}>
                  {selected.size === sessions.length ? <CheckSquare size={14}/> : <Square size={14}/>}
                  {selected.size === sessions.length ? 'Batal Semua' : 'Pilih Semua'}
                </button>
              )}
              <button className="btn-icon"
                onClick={() => { setSelectMode(v => !v); setSelected(new Set()) }}
                style={{ background:selectMode?'rgba(239,68,68,.1)':'rgba(212,43,34,0.055)', color:selectMode?'#B82018':'rgba(21,12,9,0.8)', border:selectMode?'1px solid rgba(239,68,68,.2)':'1px solid rgba(212,43,34,0.08)' }}>
                {selectMode ? <><X size={14}/>Batal</> : <><CheckSquare size={14}/>Pilih</>}
              </button>
            </div>
          </div>
        </div>

        {/* TOOLBAR */}
        <div className="toolbar-row glass-card" style={{ padding:'14px 16px', marginBottom:'20px', display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
          <div style={{ position:'relative', flex:1, minWidth:200 }}>
            <Search size={14} style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)', color:'rgba(122,98,89,0.8)', pointerEvents:'none' }}/>
            <input className="input-field" placeholder="Cari kode transaksi..." value={localSearch}
              onChange={e => setLocalSearch(e.target.value)}
              onKeyDown={e => { if (e.key==='Enter') pushFilter({ search:localSearch }) }}/>
          </div>
          <div style={{ position:'relative' }}>
            <Monitor size={13} style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'rgba(122,98,89,0.8)', pointerEvents:'none' }}/>
            <select className="select-field" style={{ paddingLeft:30 }} value={filters.device} onChange={e => pushFilter({ device:e.target.value })}>
              <option value="">Semua Perangkat</option>
              {devices.map(d => <option key={d.id} value={d.id}>{d.device_name}</option>)}
            </select>
          </div>
          <div style={{ position:'relative' }}>
            <Calendar size={13} style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'rgba(122,98,89,0.8)', pointerEvents:'none' }}/>
            <input type="date" className="select-field" style={{ paddingLeft:30, colorScheme:'light' }} value={filters.date} onChange={e => pushFilter({ date:e.target.value })}/>
          </div>
          {activeFilterCount > 0 && (
            <button className="btn-icon" onClick={() => { setLocalSearch(''); pushFilter({ device:'', date:'', search:'' }) }}
              style={{ background:'rgba(239,68,68,.08)', color:'#B82018', border:'1px solid rgba(239,68,68,.15)' }}>
              <X size={13}/>Reset ({activeFilterCount})
            </button>
          )}
          {isPending && <div style={{ width:16,height:16,border:'2px solid rgba(212,43,34,.3)',borderTopColor:'#D42B22',borderRadius:'50%',animation:'spin .8s linear infinite',flexShrink:0 }}/>}
          <div className="toolbar-count" style={{ marginLeft:'auto', color:'rgba(158,136,128,0.95)', fontSize:'12px', flexShrink:0 }}>{sessions.length} / {totalCount} foto</div>
        </div>

        {/* GALLERY GRID */}
        <div className="gallery-grid">
          {sessions.length === 0 ? (
            <div className="glass-card" style={{ padding:'80px 20px', textAlign:'center' }}>
              <div style={{ width:56,height:56,borderRadius:16,background:'rgba(212,43,34,.1)',border:'1px solid rgba(212,43,34,.15)',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 16px' }}>
                <Images size={24} color="rgba(212,43,34,.6)"/>
              </div>
              <p style={{ color:'rgba(122,98,89,0.95)', fontSize:'15px', fontWeight:500, marginBottom:6 }}>Belum ada foto</p>
              <p style={{ color:'rgba(158,136,128,0.85)', fontSize:'13px' }}>{activeFilterCount > 0 ? 'Coba ubah filter pencarian' : 'Foto akan muncul setelah sesi selesai'}</p>
            </div>
          ) : (
            <div className="gallery-grid-inner">
              {sessions.map((s, idx) => {
                const thumb      = s.result_url ?? s.photos[0]?.photo_url ?? null
                const isSelected = selected.has(s.id)
                const st         = STATUS_STYLE[s.payment_status] ?? STATUS_STYLE.failed
                return (
                  <div key={s.id} className={`card-item glass-card ${isSelected?'selected':''}`}
                    style={{ borderRadius:14, overflow:'hidden', cursor:'pointer', position:'relative', animationDelay:`${idx*.03}s`, transition:'transform .2s,box-shadow .2s' }}
                    onClick={() => { if (selectMode) toggleSelect(s.id); else { setLightbox(s); setLightboxTab('strip') } }}>
                    <div style={{ position:'relative', aspectRatio:'2/3', overflow:'hidden', background:'rgba(212,43,34,0.03)' }}>
                      {thumb
                        ? <img src={thumb} alt="strip" className="card-img" style={{ width:'100%',height:'100%',objectFit:'cover',objectPosition:'top',display:'block',transition:'transform .3s ease' }}/>
                        : <div style={{ width:'100%',height:'100%',display:'flex',alignItems:'center',justifyContent:'center' }}><Camera size={28} color="rgba(212,43,34,0.08)"/></div>
                      }
                      <div className="card-overlay" style={{ position:'absolute',inset:0,opacity:0,transition:'opacity .2s',background:'linear-gradient(to top,rgba(0,0,0,.85) 0%,rgba(0,0,0,.2) 50%,transparent 100%)',display:'flex',flexDirection:'column',justifyContent:'flex-end',padding:12,gap:6 }}>
                        <div style={{ display:'flex', gap:6 }}>
                          <div style={{ flex:1,background:'rgba(255,255,255,0.18)',backdropFilter:'blur(8px)',borderRadius:8,padding:'6px 0',display:'flex',alignItems:'center',justifyContent:'center',gap:5,color:'#fff',fontSize:11,fontWeight:600 }}>
                            <Eye size={11}/>Lihat
                          </div>
                          {s.result_url && (
                            <div style={{ flex:1,background:'rgba(212,43,34,.85)',backdropFilter:'blur(8px)',borderRadius:8,padding:'6px 0',display:'flex',alignItems:'center',justifyContent:'center',gap:5,color:'#fff',fontSize:11,fontWeight:600 }}
                              onClick={e => { e.stopPropagation(); handleDownloadStrip(s) }}>
                              <Download size={11}/>Simpan
                            </div>
                          )}
                        </div>
                      </div>
                      {selectMode && (
                        <div style={{ position:'absolute',top:8,left:8,width:22,height:22,borderRadius:6,border:`2px solid ${isSelected?'#D42B22':'rgba(74,46,34,0.9)'}`,background:isSelected?'#D42B22':'rgba(0,0,0,.4)',backdropFilter:'blur(4px)',display:'flex',alignItems:'center',justifyContent:'center' }}>
                          {isSelected && <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                        </div>
                      )}
                      {s.photos.length > 0 && (
                        <div style={{ position:'absolute',top:8,right:8,background:'rgba(0,0,0,.65)',backdropFilter:'blur(4px)',borderRadius:6,padding:'2px 7px',display:'flex',alignItems:'center',gap:4,color:'#fff',fontSize:10,fontWeight:700 }}>
                          <Layers size={9}/>{s.photos.length}
                        </div>
                      )}
                    </div>
                    <div style={{ padding:'10px 12px' }}>
                      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:4 }}>
                        <span style={{ background:st.bg, color:st.color, border:`1px solid ${st.border}`, borderRadius:6, padding:'2px 8px', fontSize:10, fontWeight:700, textTransform:'capitalize' as const }}>
                          {s.payment_status}
                        </span>
                        {downloading === s.id && <div style={{ width:12,height:12,border:'2px solid rgba(212,43,34,.3)',borderTopColor:'#D42B22',borderRadius:'50%',animation:'spin .8s linear infinite' }}/>}
                      </div>
                      <p style={{ color:'rgba(74,46,34,0.9)',fontSize:11,fontFamily:'monospace',marginBottom:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>
                        {s.transaction_code.slice(0,20)}…
                      </p>
                      <div style={{ display:'flex', alignItems:'center', gap:4, color:'rgba(158,136,128,0.95)', fontSize:10 }}>
                        <Clock size={9}/>{formatDateShort(s.created_at)}
                      </div>
                      {s.devices && (
                        <div style={{ display:'flex', alignItems:'center', gap:4, color:'rgba(158,136,128,0.85)', fontSize:10, marginTop:2 }}>
                          <Monitor size={9}/>{s.devices.device_name}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* PAGINATION */}
        {totalPages > 1 && (
          <div className="pager-row" style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, marginTop:28 }}>
            <button className="page-btn" disabled={currentPage<=1} onClick={() => goPage(currentPage-1)}><ChevronLeft size={14}/></button>
            {Array.from({ length:totalPages },(_,i)=>i+1)
              .filter(p => p===1 || p===totalPages || Math.abs(p-currentPage)<=2)
              .reduce<(number|'...')[]>((acc,p,i,arr) => {
                if (i>0 && p-(arr[i-1] as number)>1) acc.push('...')
                acc.push(p); return acc
              },[])
              .map((p,i) => p==='...'
                ? <span key={`d${i}`} style={{ color:'rgba(158,136,128,0.85)',fontSize:12,padding:'0 4px' }}>…</span>
                : <button key={p} className={`page-btn ${p===currentPage?'active':''}`} onClick={() => goPage(p as number)}>{p}</button>
              )
            }
            <button className="page-btn" disabled={currentPage>=totalPages} onClick={() => goPage(currentPage+1)}><ChevronRight size={14}/></button>
            <span style={{ color:'rgba(158,136,128,0.85)', fontSize:12, marginLeft:8 }}>Hal. {currentPage} / {totalPages}</span>
          </div>
        )}
      </div>

      {/* LIGHTBOX */}
      {lightbox && createPortal(
        <div className="lb-backdrop" onClick={() => setLightbox(null)}
          style={{ position:'fixed',inset:0,zIndex:200,background:'rgba(0,0,0,.92)',backdropFilter:'blur(16px)',display:'flex',alignItems:'center',justifyContent:'center',padding:20 }}>
          <div className="lb-content" onClick={e => e.stopPropagation()}
            style={{ background:'#FFFFFF',border:'1px solid rgba(212,43,34,0.10)',borderRadius:20,width:'100%',maxWidth:820,maxHeight:'min(90vh, 90dvh)',overflow:'hidden',display:'flex',flexDirection:'column',boxShadow:'0 30px 80px rgba(0,0,0,0.25)' }}>
            {/* Header */}
            <div className="lb-head" style={{ padding:'16px 20px',borderBottom:'1px solid rgba(212,43,34,0.055)',display:'flex',alignItems:'center',justifyContent:'space-between',flexShrink:0 }}>
              <div className="lb-title">
                <p style={{ color:'rgba(122,98,89,0.8)',fontSize:'10px',letterSpacing:'2px',textTransform:'uppercase',fontFamily:'Poppins,sans-serif',marginBottom:2 }}>Detail Sesi</p>
                <p style={{ color:'#150C09',fontSize:'14px',fontWeight:600,fontFamily:'monospace' }}>{lightbox.transaction_code}</p>
              </div>
              <div className="lb-actions">
                <a href={`/download/${lightbox.transaction_code}`} target="_blank" rel="noopener noreferrer"
                  style={{ display:'flex',alignItems:'center',gap:6,padding:'7px 12px',borderRadius:9,background:'rgba(212,43,34,.12)',border:'1px solid rgba(212,43,34,.2)',color:'#E83530',fontSize:12,fontWeight:600,textDecoration:'none' }}>
                  <ExternalLink size={12}/>Halaman Download
                </a>
                {lightbox.result_url && (
                  <button className="btn-icon" onClick={() => handleDownloadStrip(lightbox)}
                    style={{ background:'linear-gradient(135deg,#E83530,#C02018)', color:'#fff' }}>
                    <Download size={13}/>Download Strip
                  </button>
                )}
              </div>
              <button className="lb-close" onClick={() => setLightbox(null)} aria-label="Tutup"
                style={{ width:32,height:32,flexShrink:0,borderRadius:8,background:'rgba(212,43,34,0.055)',border:'1px solid rgba(212,43,34,0.07)',color:'rgba(74,46,34,0.9)',cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center' }}>
                <X size={16}/>
              </button>
            </div>
            {/* Body */}
            <div className="lb-body" style={{ display:'flex', flex:1, overflow:'hidden', minHeight:0 }}>
              {/* Kiri — gambar */}
              <div style={{ flex:1, overflow:'auto', padding:20, display:'flex', flexDirection:'column', gap:12 }}>
                <div style={{ display:'flex', gap:6 }}>
                  {(['strip','photos'] as const).map(tab => (
                    <button key={tab} onClick={() => setLightboxTab(tab)}
                      style={{ padding:'6px 14px',borderRadius:8,border:'1px solid',fontSize:12,fontWeight:600,cursor:'pointer',background:lightboxTab===tab?'rgba(212,43,34,.2)':'rgba(212,43,34,0.04)',borderColor:lightboxTab===tab?'rgba(212,43,34,.4)':'rgba(212,43,34,0.07)',color:lightboxTab===tab?'#E83530':'rgba(122,98,89,0.8)',fontFamily:"'Poppins',sans-serif",display:'inline-flex',alignItems:'center',gap:6 }}>
                      {tab==='strip' ? <Layers size={13}/> : <Images size={13}/>}
                      {tab==='strip' ? 'Strip' : `${lightbox.photos.length} Foto`}
                    </button>
                  ))}
                </div>
                {lightboxTab==='strip' ? (
                  lightbox.result_url
                    ? <img src={lightbox.result_url} alt="Strip" style={{ maxWidth:'100%',maxHeight:'65vh',objectFit:'contain',borderRadius:10,border:'1px solid rgba(212,43,34,0.055)',display:'block',margin:'0 auto' }}/>
                    : <div style={{ flex:1,display:'flex',alignItems:'center',justifyContent:'center',color:'rgba(158,136,128,0.85)',fontSize:14 }}>Strip belum tersedia</div>
                ) : (
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(2,1fr)', gap:8 }}>
                    {lightbox.photos.map((p,i) => (
                      <div key={i} style={{ position:'relative',borderRadius:8,overflow:'hidden',aspectRatio:'1' }}>
                        <img src={p.photo_url} alt={`Foto ${i+1}`} style={{ width:'100%',height:'100%',objectFit:'cover',objectPosition:'top',display:'block' }}/>
                        <div style={{ position:'absolute',top:6,left:6,background:'rgba(0,0,0,.65)',borderRadius:5,padding:'1px 6px',color:'#fff',fontSize:10,fontWeight:700 }}>{i+1}</div>
                        <button onClick={() => downloadFile(p.photo_url, `foto_${i+1}_${lightbox.transaction_code.slice(0,8)}.jpg`)}
                          style={{ position:'absolute',bottom:6,right:6,background:'rgba(0,0,0,.65)',backdropFilter:'blur(4px)',border:'1px solid rgba(255,255,255,0.18)',borderRadius:6,padding:'4px 8px',color:'#fff',fontSize:10,cursor:'pointer',display:'flex',alignItems:'center',gap:4,fontFamily:"'Poppins',sans-serif" }}>
                          <Download size={9}/>Simpan
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Kanan — meta */}
              <div className="lb-meta" style={{ width:220,borderLeft:'1px solid rgba(212,43,34,0.055)',padding:20,flexShrink:0,overflow:'auto',display:'flex',flexDirection:'column',gap:16 }}>
                <div>
                  <p style={{ color:'rgba(158,136,128,0.85)',fontSize:'10px',letterSpacing:'1.5px',textTransform:'uppercase',fontFamily:'Poppins,sans-serif',marginBottom:10 }}>Info Sesi</p>
                  <div className="lb-meta-list" style={{ display:'flex', flexDirection:'column', gap:10 }}>
                    {([
                      { label:'Status',    value:lightbox.payment_status, badge:true  },
                      { label:'Metode',    value:lightbox.payment_method,  badge:false },
                      { label:'Perangkat', value:lightbox.devices?.device_name??'—',  badge:false },
                      ...(isSuperAdmin ? [{ label:'Client', value:lightbox.clients?.name??'—', badge:false }] : []),
                      { label:'Waktu',     value:formatDate(lightbox.created_at),     badge:false },
                      { label:'Foto',      value:`${lightbox.photos.length} foto`,    badge:false },
                    ] as { label:string; value:string; badge:boolean }[]).map(({ label,value,badge }) => {
                      const st2 = STATUS_STYLE[value] ?? STATUS_STYLE.failed
                      return (
                        <div key={label}>
                          <p style={{ color:'rgba(158,136,128,0.95)',fontSize:10,marginBottom:3 }}>{label}</p>
                          {badge
                            ? <span style={{ background:st2.bg,color:st2.color,border:`1px solid ${st2.border}`,borderRadius:6,padding:'2px 8px',fontSize:11,fontWeight:700,textTransform:'capitalize',display:'inline-block' }}>{value}</span>
                            : <p style={{ color:'rgba(74,46,34,0.9)',fontSize:12,fontWeight:500 }}>{value}</p>
                          }
                        </div>
                      )
                    })}
                  </div>
                </div>
                {lightbox.photos.length > 0 && (
                  <button className="btn-icon"
                    onClick={async () => {
                      for (const p of lightbox.photos) {
                        await downloadFile(p.photo_url, `foto_${p.photo_order+1}_${lightbox.transaction_code.slice(0,8)}.jpg`)
                        await new Promise(r => setTimeout(r,250))
                      }
                    }}
                    style={{ background:'rgba(16,185,129,.08)',color:'#059669',border:'1px solid rgba(16,185,129,.15)',width:'100%',justifyContent:'center' }}>
                    <Download size={13}/>Download Semua Foto
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
