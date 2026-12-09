import { Building2, ChevronDown, ChevronRight, ClipboardCheck, History, Images, LayoutDashboard, LoaderCircle, Lock, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings, ShieldCheck, SlidersHorizontal, X } from 'lucide-react'
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ElementType } from 'react'
import { setReference, type UserAccount } from '@/lib/audit-data'
import {
  fetchCurrentUser,
  getAuthToken,
  getStoredUser,
  logoutApi,
  setAuthToken,
  setStoredUser,
  setUnauthorizedHandler,
} from '@/services/audit-api'
import { computeDeadlineAlerts } from '@/lib/deadline-alerts'
import { useAuditStore } from '@/lib/use-audit-store'
import { cn } from '@/lib/utils'
import { ChangePasswordModal } from './auth/change-password-modal'
import { LoginView } from './auth/login-view'
import { Modal } from './ui'
import { PublicFollowupView } from './public/public-followup-view'

// Tiap halaman dimuat saat dibuka pertama kali (code-splitting): bundle awal lebih kecil, login & dasbor lebih cepat
const DashboardView = lazy(() => import('./dashboard/dashboard-view').then((m) => ({ default: m.DashboardView })))
const DirectoryView = lazy(() => import('./directory/directory-view').then((m) => ({ default: m.DirectoryView })))
const GalleryView = lazy(() => import('./gallery/gallery-view').then((m) => ({ default: m.GalleryView })))
const MasterDataView = lazy(() => import('./master/master-data-view').then((m) => ({ default: m.MasterDataView })))
const ActivityView = lazy(() => import('./activity/activity-view').then((m) => ({ default: m.ActivityView })))
const SessionsView = lazy(() => import('./sessions/sessions-view').then((m) => ({ default: m.SessionsView })))

export type ViewKey = 'dashboard' | 'sessions' | 'directory' | 'gallery' | 'master' | 'activity'

/**
 * Posisi pengguna di aplikasi, disimpan di path URL, mis. /sessions/CGK/12 (detail audit),
 * /sessions/CGK/12/fill (mengisi audit) atau /sessions/CGK/12/preview (preview sebelum kirim).
 * Dengan begitu tombol Back/Forward peramban (dan tombol Back di Android) bekerja, halaman bisa
 * di-bookmark atau dibagikan, dan muat ulang tidak mengembalikan pengguna ke menu awal.
 * Server harus mengarahkan semua path non-API ke index.html (lihat DEPLOY.md).
 */
export type SessionMode = 'fill' | 'preview' | null
type Route = { view: ViewKey; code: string | null; sessionId: number | null; mode: SessionMode }

const VIEW_STORAGE_KEY = 'uq_audit_view'
const HOME: Route = { view: 'dashboard', code: null, sessionId: null, mode: null }

/** `hint` = satu kalimat yang menjelaskan fungsi halaman, tampil di header agar pengguna baru langsung paham. */
const NAV: { key: ViewKey; label: string; hint: string; icon: ElementType; adminOnly?: boolean }[] = [
  { key: 'dashboard', label: 'Dashboard', hint: 'Ringkasan hasil audit dan cabang yang perlu ditindak.', icon: LayoutDashboard },
  { key: 'sessions', label: 'Sesi Audit', hint: 'Jadwalkan audit, isi temuan, lalu kirim untuk verifikasi.', icon: ClipboardCheck },
  { key: 'directory', label: 'Direktori Cabang', hint: 'Pantau status audit dan tindak lanjut tiap cabang.', icon: Building2 },
  { key: 'gallery', label: 'Galeri Bukti', hint: 'Telusuri foto bukti dari seluruh audit.', icon: Images },
  { key: 'master', label: 'Master Data', hint: 'Kelola data acuan: cabang, ceklis, dan auditor.', icon: SlidersHorizontal, adminOnly: true },
  { key: 'activity', label: 'Log Aktivitas', hint: 'Riwayat tindakan pengguna di aplikasi.', icon: History, adminOnly: true },
]
const SIDEBAR_KEY = 'uq_sidebar_collapsed'

/** Tautan lama berformat #/sessions/... diubah sekali menjadi /sessions/... agar bookmark lama tetap bekerja. */
function migrateLegacyHash() {
  const m = window.location.hash.match(/^#\/(.+)$/)
  if (m) window.history.replaceState(null, '', `/${m[1]}`)
}
migrateLegacyHash()

function readRoute(): Route {
  const [key, code, sid, mode] = window.location.pathname.split('/').filter(Boolean)
  const fromHash = NAV.find((n) => n.key === key)
  if (!fromHash) {
    // Tanpa path menu: pulihkan menu terakhir yang dibuka
    const saved = localStorage.getItem(VIEW_STORAGE_KEY)
    return { ...HOME, view: NAV.some((n) => n.key === saved) ? (saved as ViewKey) : 'dashboard' }
  }
  let decoded: string | null = null
  try {
    decoded = code ? decodeURIComponent(code) : null
  } catch {
    decoded = null
  }
  const sessionId = sid && /^\d+$/.test(sid) ? Number(sid) : null
  const sessionMode: SessionMode = fromHash.key === 'sessions' && sessionId !== null && (mode === 'fill' || mode === 'preview') ? mode : null
  return { view: fromHash.key, code: decoded, sessionId, mode: sessionMode }
}

function routeToPath(r: Route): string {
  const parts = [
    r.view,
    ...(r.code ? [encodeURIComponent(r.code)] : []),
    ...(r.code && r.sessionId !== null ? [String(r.sessionId)] : []),
    ...(r.code && r.sessionId !== null && r.mode ? [r.mode] : []),
  ]
  return `/${parts.join('/')}`
}

/** Tautan tindak lanjut pihak bandara (/tl/<token>) dibuka tanpa login dan tanpa menu portal. */
function publicToken(): string | null {
  const m = window.location.pathname.match(/^\/tl\/([A-Za-z0-9_-]{32,128})\/?$/)
  return m ? m[1] : null
}

/** Profil pengguna di pojok kanan atas: avatar, nama, peran, dan menu Akun / Keluar. Satu-satunya tempat profil di aplikasi. */
function UserMenu({ user, onSettings, onLogout }: { user: UserAccount; onSettings: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const initial = user.name.trim().charAt(0).toUpperCase()
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu akun"
        className={cn('flex h-10 cursor-pointer items-center gap-2.5 rounded-full bg-white py-1 pl-1 pr-2.5 text-left shadow-sm ring-1 transition-all sm:pr-4', open ? 'ring-2 ring-sage/70' : 'ring-slate-200/60 hover:ring-sage/60')}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#4A7440] text-xs font-bold text-white" aria-hidden>
          {initial}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="block whitespace-nowrap text-xs font-bold leading-tight text-slate-900">{user.name}</span>
          <span className="block whitespace-nowrap text-[11px] leading-tight text-slate-500">{user.position}</span>
        </span>
        <ChevronDown className={cn('hidden size-4 shrink-0 text-slate-400 transition-transform sm:block', open && 'rotate-180 text-primary')} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl border border-slate-200/50 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(27,36,25,0.18)]">
          <div className="px-3 pb-2 pt-2">
            <p className="truncate text-[13px] font-bold text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <div className="mx-2 border-t border-dotted border-slate-200" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onSettings()
            }}
            className="mt-1 flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink hover:bg-mist"
          >
            <Settings className="size-4 text-slate-400" aria-hidden />
            Pengaturan akun
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onLogout()
            }}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-rose-700 hover:bg-rose-50"
          >
            <LogOut className="size-4" aria-hidden />
            Keluar
          </button>
        </div>
      )}
    </div>
  )
}

export function AppShell() {
  const [token, setToken] = useState<string | null>(publicToken)
  useEffect(() => {
    const onNav = () => setToken(publicToken())
    window.addEventListener('popstate', onNav)
    return () => window.removeEventListener('popstate', onNav)
  }, [])
  return token ? <PublicFollowupView token={token} /> : <PortalApp />
}

function PortalApp() {
  // Baca user langsung dari localStorage agar saat di-refresh tidak kembali ke null
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => getStoredUser())
  const [route, setRoute] = useState<Route>(readRoute)
  const view = route.view
  const directoryStation = view === 'directory' ? route.code : null
  const sessionDetailCode = view === 'sessions' ? route.code : null
  const sessionDetailId = view === 'sessions' ? route.sessionId : null
  const sessionMode = view === 'sessions' ? route.mode : null
  const [mobileNav, setMobileNav] = useState(false)
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? '0' : '1')
      } catch {
        /* penyimpanan tidak tersedia: tetap berfungsi tanpa menyimpan */
      }
      return !c
    })
  const [logoError, setLogoError] = useState(false)
  const [logoutModalOpen, setLogoutModalOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Naik setelah ganti sandi: token media lama dicabut, jadi halaman dimuat ulang agar URL foto memakai token baru
  const [mediaEpoch, setMediaEpoch] = useState(0)
  // Mode fokus (mobile): navbar atas disembunyikan saat mengisi audit agar fokus pada tombol navigasi
  const [focusMode, setFocusMode] = useState(false)
  // Layar penuh saat mengisi audit: sidebar & navbar disembunyikan di semua ukuran layar
  const [fullScreen, setFullScreen] = useState(false)
  const store = useAuditStore(currentUser !== null)
  // Notifikasi menu Sesi Audit = jumlah pengingat tenggat (sumber sama dengan modal Pengingat Tenggat Audit)
  const deadlineCount = useMemo(() => computeDeadlineAlerts(store.stations).length, [store.stations])

  const forceLogout = useCallback(() => {
    setAuthToken(null)
    setStoredUser(null)
    setCurrentUser(null)
    // Hapus posisi tersimpan agar pengguna berikutnya di perangkat yang sama mulai dari awal
    window.history.replaceState(null, '', '/')
    setRoute(HOME)
    // Kosongkan data referensi agar tidak terlihat oleh pengguna berikutnya di perangkat yang sama
    setReference({ stations: [], checklist: [], years: [] })
  }, [])

  function logout() {
    void logoutApi()
    forceLogout()
  }

  useEffect(() => {
    setUnauthorizedHandler(forceLogout)
  }, [forceLogout])

  // Sinkronkan data user dari server di latar belakang jika token ada
  useEffect(() => {
    const activeToken = getAuthToken()
    if (!activeToken) return
    let active = true
    fetchCurrentUser()
      .then(({ user }) => {
        if (!active || !user) return
        setStoredUser(user)
        setCurrentUser(user)
      })
      .catch(() => {
        // Jika /auth/me mengembalikan 401, request() otomatis memanggil forceLogout()
      })
    return () => {
      active = false
    }
  }, [])

  // Ikuti tombol Back/Forward peramban
  useEffect(() => {
    const onPop = () => setRoute(readRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Menu khusus verifikator tidak boleh terbuka untuk non-admin (mis. sisa tampilan tersimpan sebelum peran diubah)
  const activeView: ViewKey = NAV.some((n) => n.key === view && (!n.adminOnly || currentUser?.isAdmin)) ? view : 'dashboard'
  const current = NAV.find((n) => n.key === activeView)

  // Judul tab mengikuti menu aktif agar mudah dikenali saat banyak tab terbuka
  useEffect(() => {
    document.title = `${currentUser ? current?.label : 'Masuk'} - SSQ Audit Portal Gapura Angkasa`
  }, [current, currentUser])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [view, route.code])

  useEffect(() => {
    if (!mobileNav) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileNav(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileNav])


  function handleLoginSuccess(user: UserAccount) {
    setStoredUser(user)
    setCurrentUser(user)
  }

  if (!currentUser) {
    return <LoginView onLogin={handleLoginSuccess} />
  }

  /** Pindah halaman lewat path URL (menambah riwayat peramban agar tombol Back berfungsi). */
  function go(next: Route) {
    localStorage.setItem(VIEW_STORAGE_KEY, next.view)
    setMobileNav(false)
    setFocusMode(next.view === 'sessions' && next.mode !== null)
    const target = routeToPath(next)
    if (window.location.pathname !== target) window.history.pushState(null, '', target)
    setRoute(next)
  }

  function navigate(key: ViewKey) {
    go({ view: key, code: null, sessionId: null, mode: null })
  }

  function openAuditDetail(code: string, sessionId?: number | null) {
    go({ view: 'sessions', code, sessionId: sessionId ?? null, mode: null }) // sesi persis (mis. tahun lama) bila diketahui
  }

  const hour = new Date().getHours()
  const greeting = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam'
  // Lebar sidebar desktop: ciut = hanya ikon (w-16), normal = w-56
  const sideW = collapsed ? 'lg:w-16' : 'lg:w-56'

  return (
    <div className="flex min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary"
      >
        Lewati ke konten utama
      </a>
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-56 flex-col bg-white text-ink shadow-[1px_0_0_0_rgba(15,23,42,0.04)] transition-[width] duration-150 lg:sticky lg:top-0 lg:h-dvh lg:shrink-0',
          sideW,
          mobileNav ? 'flex shadow-2xl' : 'hidden',
          fullScreen ? 'lg:hidden' : 'lg:flex',
        )}
      >
        <div className={cn('flex h-16 shrink-0 items-center gap-2.5 px-4', collapsed && 'lg:justify-center lg:px-0')}>
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-mist p-1">
            {!logoError ? (
              <img src="/logo-gapura.png" alt="Gapura Angkasa" onError={() => setLogoError(true)} className="max-h-full w-auto object-contain" />
            ) : (
              <ShieldCheck className="size-5 text-primary" aria-hidden />
            )}
          </div>
          <div className={cn('min-w-0 flex-1', collapsed && 'lg:hidden')}>
            <p className="truncate text-[13px] font-extrabold leading-tight tracking-tight text-slate-900">Gapura Angkasa</p>
            <p className="truncate text-[11px] font-medium text-slate-500">SSQ Audit Portal</p>
          </div>
          {/* Ciutkan / perluas sidebar: tombol ikon kecil di samping logo (desktop) */}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Perluas menu samping' : 'Ciutkan menu samping'}
            title={collapsed ? 'Perluas menu' : 'Ciutkan menu'}
            className={cn(
              'hidden size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-mist hover:text-forest lg:inline-flex',
              collapsed && 'lg:absolute lg:-right-3.5 lg:top-[1.15rem] lg:z-10 lg:bg-white lg:shadow-sm lg:ring-1 lg:ring-slate-200/70',
            )}
          >
            {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={() => setMobileNav(false)}
            aria-label="Tutup menu"
            className="inline-flex size-8 items-center justify-center rounded-full text-slate-500 hover:bg-mist lg:hidden"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <nav aria-label="Menu utama" className="scrollbar-thin flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          {NAV.filter((n) => !n.adminOnly || currentUser.isAdmin).map((item, idx, list) => {
            const active = item.key === activeView
            const firstManage = Boolean(item.adminOnly) && !list[idx - 1]?.adminOnly
            const badge = item.key === 'sessions' ? deadlineCount : 0
            return (
              <Fragment key={item.key}>
                {firstManage && (
                  <p className={cn('mx-2.5 mb-0.5 mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400', collapsed && 'lg:mx-0 lg:justify-center')}>
                    <Lock className="size-3" aria-hidden />
                    <span className={cn(collapsed && 'lg:hidden')}>Pengelolaan</span>
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => navigate(item.key)}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'relative flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] transition-colors',
                    collapsed && 'lg:justify-center lg:px-0',
                    active ? 'bg-[#F1F7EF] font-bold text-[#3B6132]' : 'font-medium text-slate-600 hover:bg-mist hover:text-forest',
                  )}
                >
                  {active && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-[#96bf8a]" />}
                  <item.icon className={cn('size-[18px] shrink-0', active ? 'text-primary' : 'text-slate-400')} aria-hidden />
                  <span className={cn('truncate', collapsed && 'lg:hidden')}>{item.label}</span>
                  {badge > 0 && (
                    <span
                      title={`${badge} pengingat tenggat audit`}
                      className={cn(
                        'ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold leading-5 text-white',
                        collapsed && 'lg:absolute lg:right-1.5 lg:top-0.5 lg:ml-0 lg:size-2.5 lg:min-w-0 lg:px-0 lg:text-[0px]',
                      )}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              </Fragment>
            )
          })}
        </nav>

      </aside>
      {mobileNav && <div className="anim-fade fixed inset-0 z-30 bg-[#1B2419]/40 backdrop-blur-[2px] lg:hidden" onClick={() => setMobileNav(false)} aria-hidden />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={cn('sticky top-0 z-20 h-16 shrink-0 items-center gap-3 bg-canvas/90 px-3.5 backdrop-blur lg:px-6', fullScreen ? 'hidden' : focusMode ? 'hidden lg:flex' : 'flex')}>
          <button
            type="button"
            onClick={() => setMobileNav(true)}
            aria-label="Buka menu"
            className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 hover:text-primary lg:hidden"
          >
            <Menu className="size-[18px]" aria-hidden />
          </button>
          <div className="flex min-w-0 flex-1 items-baseline gap-x-3 overflow-hidden">
            <h1 className="flex shrink-0 items-center gap-1.5 text-lg font-extrabold leading-none tracking-tight text-slate-900">
              {current?.label}
              {route.code && activeView !== 'dashboard' && (
                <>
                  <ChevronRight className="size-4 text-slate-400" aria-hidden />
                  <span className="font-mono text-sm font-bold text-primary">{route.code}</span>
                </>
              )}
            </h1>
            <p className="hidden min-w-0 truncate text-xs text-slate-500 lg:block">{current?.hint}</p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <UserMenu user={currentUser} onSettings={() => setSettingsOpen(true)} onLogout={() => setLogoutModalOpen(true)} />
          </div>
        </header>
        <main id="main" className={cn('min-w-0 flex-1 px-3 lg:px-6', focusMode ? 'py-2' : 'pb-10 pt-5 lg:pt-6', fullScreen && 'lg:px-4')}>
          {store.loading || store.error ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-slate-500">
              {store.error ? (
                <>
                  <p>{store.error}</p>
                  <button
                    type="button"
                    onClick={() => void store.refreshAll()}
                    className="h-9 cursor-pointer rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
                  >
                    Coba lagi
                  </button>
                </>
              ) : (
                <LoaderCircle className="size-6 animate-spin text-primary" aria-label="Memuat data" />
              )}
            </div>
          ) : (
            <Suspense
              key={mediaEpoch}
              fallback={
                <div className="flex min-h-[40vh] items-center justify-center">
                  <LoaderCircle className="size-6 animate-spin text-primary" aria-label="Memuat halaman" />
                </div>
              }
            >
              {activeView === 'dashboard' && (
                <DashboardView stations={store.stations} userName={currentUser.name} greeting={greeting} onOpenAuditDetail={openAuditDetail} onNavigate={navigate} />
              )}
              {activeView === 'directory' && (
                <DirectoryView
                  stations={store.stations}
                  isAdmin={currentUser.isAdmin}
                  onChanged={store.refresh}
                  selectedStation={directoryStation}
                  onSelectStation={(code) => go({ view: 'directory', code, sessionId: null, mode: null })}
                  onOpenAuditDetail={openAuditDetail}
                />
              )}
              {activeView === 'gallery' && <GalleryView stations={store.stations} />}
              {activeView === 'sessions' && (
                <SessionsView
                  stations={store.stations}
                  currentUser={currentUser}
                  auditors={store.auditors}
                  onChanged={store.refresh}
                  onFocusModeChange={setFocusMode}
                  onFullscreenChange={setFullScreen}
                  routeCode={sessionDetailCode}
                  routeSessionId={sessionDetailId}
                  routeMode={sessionMode}
                  onRoute={(r) => go({ view: 'sessions', code: r.code, sessionId: r.code === null ? null : r.sessionId, mode: r.code === null ? null : r.mode })}
                />
              )}
              {activeView === 'master' && <MasterDataView onChanged={store.refreshAll} />}
              {activeView === 'activity' && <ActivityView />}
            </Suspense>
          )}
        </main>
      </div>
      <ChangePasswordModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onChanged={() => {
          setMediaEpoch((n) => n + 1)
          void store.refreshAll()
        }}
      />
      <Modal
        open={logoutModalOpen}
        onClose={() => setLogoutModalOpen(false)}
        title="Konfirmasi Keluar"
        description="Apakah Anda yakin ingin keluar dari sesi ini?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setLogoutModalOpen(false)}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-ink-soft hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                setLogoutModalOpen(false)
                logout()
              }}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-danger px-4 text-sm font-semibold text-white hover:bg-danger"
            >
              <LogOut className="size-4" aria-hidden />
              Ya, Keluar
            </button>
          </>
        }
      >
        <div className="flex items-center gap-3 rounded-lg bg-danger/10 p-3.5 text-danger">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
            <LogOut className="size-4" aria-hidden />
          </div>
          <p className="text-xs font-medium leading-relaxed">
            Anda perlu memasukkan kata sandi kembali untuk masuk berikutnya.
          </p>
        </div>
      </Modal>
    </div>
  )
}