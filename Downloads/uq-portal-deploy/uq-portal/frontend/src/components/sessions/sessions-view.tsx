import {
  ArrowLeft,
  ChevronDown,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Eye,
  LoaderCircle,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AVAILABLE_YEARS,
  checklistFor,
  defaultYear,
  groupHeaderAt,
  auditDateLabel,
  sectionTone,
  type AuditMethod,
  type AuditorOption,
  type Photo,
  type Severity,
  type Station,
  type UserAccount,
} from '@/lib/audit-data'
import {
  assetUrl,
  autosaveChecklistItem,
  createSession,
  fetchSession,
  fetchSessionList,
  fetchSessionResults,
  submitSession,
  uploadAuditPhoto,
} from '@/services/audit-api'
import { cn } from '@/lib/utils'
import type { SessionMode } from '../app-shell'
import { AuditDetail } from '../directory/audit-detail'
import { Pagination, usePagination } from '../pagination'
import {
  Card,
  CodeBadge,
  GroupHeader,
  FilterPopover,
  InlineSelect,
  SearchPill,
  ItemText,
  MiniProgress,
  MultiSelect,
  PhotoLightbox,
  ScoreBar,
  StatusBadge,
} from '../shared'
import { AUDIT_STATUS_STYLE, AuditStatusBadge, IsagoBadge, SeverityCounts, auditStyleKey } from '../status'
import { AuditCalendar } from './audit-calendar'
import { AuditStepper, CategoryNav, ProcessStepper, type ProcessStep, type StepInfo } from './audit-stepper'
import { Modal } from '../ui'
import { computeDeadlineAlerts } from '@/lib/deadline-alerts'
import { DeadlineReminderModal } from '../deadline-modal'
import { DateInput } from '../date-input'
import { EvidenceFields, SeverityPicker } from './evidence-fields'
import { DeleteSessionModal, EditSessionModal } from './session-admin'

type ScreenMode = 'list' | 'workspace' | 'preview'
type SaveState = 'saved' | 'saving' | 'error'
type IssueRef = { code: string; id: string }

export interface ItemAnswer {
  status: 'C' | 'NC' | 'NA' | null
  severity: Severity
  notes: string
  /** Referensi ketidaksesuaian (klausul/regulasi/manual), hanya NC */
  reference?: string
  photoName?: string
  photoUrl?: string
  updatedAt?: string
}

const PAGE_SIZE = 10
const MAX_PHOTO_BYTES = 15 * 1024 * 1024

const pad = (n: number) => String(n).padStart(2, '0')
/** Tanggal lokal YYYY-MM-DD (toISOString memakai UTC sehingga sebelum pukul 07.00 WIB bisa mundur satu hari). */
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const parseIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const wibTime = (value: Date | string) =>
  `${new Date(value).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })} WIB`

function getStatusSortWeight(status: Station['status']): number {
  switch (status) {
    case 'DRAFT':
      return 1
    case 'OPEN':
      return 2
    case 'IN_PROCESS':
      return 3
    case 'CLOSED':
      return 4
    default:
      return 5
  }
}

// Draft = masih diisi auditor. On Progress = sudah dikirim tetapi NC belum tuntas (bisa 2-3 bulan). Closed = seluruh NC selesai & diverifikasi.
const FILTER_KEY = 'uq_sessions_filters'
function readSavedFilters(): { year?: string; stations?: string[]; status?: string } {
  try {
    const raw = JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}')
    return {
      year: typeof raw.year === 'string' ? raw.year : undefined,
      stations: Array.isArray(raw.stations) ? raw.stations.filter((x: unknown) => typeof x === 'string') : undefined,
      status: typeof raw.status === 'string' && (raw.status === 'Semua' || raw.status in STATUS_MAP) ? raw.status : undefined,
    }
  } catch {
    return {}
  }
}

const STATUS_MAP: Record<string, string[]> = {
  Draft: ['DRAFT'],
  'On Progress': ['OPEN', 'IN_PROCESS'],
  Closed: ['CLOSED'],
}

export function SessionsView({
  stations,
  currentUser,
  auditors,
  onChanged,
  onFocusModeChange,
  onFullscreenChange,
  routeCode,
  routeSessionId = null,
  routeMode = null,
  onRoute,
}: {
  stations: Station[]
  currentUser: UserAccount
  auditors: AuditorOption[]
  onChanged: () => Promise<void>
  /** Dipanggil true saat mengisi / preview audit (mobile menyembunyikan navbar atas) */
  onFocusModeChange?: (focus: boolean) => void
  /** Layar penuh saat mengisi audit: sidebar & navbar disembunyikan oleh shell */
  onFullscreenChange?: (full: boolean) => void
  /** Posisi di URL (/sessions/KODE/ID/MODE): detail audit, mengisi, atau preview. Dipertahankan saat halaman di-refresh. */
  routeCode: string | null
  /** Sesi persis yang dibuka (mis. dasbor tahun lama); bila null dipakai sesi terbaru cabang. */
  routeSessionId?: number | null
  routeMode?: SessionMode
  onRoute: (r: { code: string | null; sessionId: number | null; mode: SessionMode }) => void
}) {
  const [screen, setScreen] = useState<ScreenMode>('list')
  // Filter daftar sesi bertahan saat halaman di-refresh (disimpan per tab)
  const saved = useMemo(readSavedFilters, [])
  const [filterYear, setFilterYear] = useState<string>(saved.year ?? defaultYear())
  const [filterStations, setFilterStations] = useState<string[]>(saved.stations ?? [])
  const [filterStatus, setFilterStatus] = useState<string>(saved.status ?? 'Semua')
  // Mode audit (On-Site / Online): hanya menyaring tampilan daftar
  const [filterMethod, setFilterMethod] = useState<string>('Semua')
  const [query, setQuery] = useState('')
  useEffect(() => {
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify({ year: filterYear, stations: filterStations, status: filterStatus }))
    } catch {
      /* penyimpanan tidak tersedia: filter cukup tidak diingat */
    }
  }, [filterYear, filterStations, filterStatus])
  // Daftar sesi diambil per tahun dari server (satu baris per sesi). "Semua" menampilkan sesi seluruh tahun.
  const [sessions, setSessions] = useState<Station[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [sessionsError, setSessionsError] = useState<string | null>(null)
  const [restoreFailed, setRestoreFailed] = useState(false)
  const sessionsSeq = useRef(0)
  const [sortField, setSortField] = useState<'status' | 'code' | 'auditDate' | 'ncTotal' | 'score'>('status')
  const [sortAsc, setSortAsc] = useState<boolean>(true)
  const [notificationModalOpen, setNotificationModalOpen] = useState(false)
  const [sessionId, setSessionId] = useState<number | null>(null)
  // Snapshot cabang yang sedang diisi: tetap benar meski daftar cabang berubah (mis. dinonaktifkan) saat sesi berjalan
  const [activeStation, setActiveStation] = useState<Station | null>(null)
  const [activeDate, setActiveDate] = useState('')
  const [, setActiveMethod] = useState<AuditMethod>('On-Site')
  const [activeTeam, setActiveTeam] = useState<string[]>([])
  const [opening, setOpening] = useState(false)
  const [newAuditOpen, setNewAuditOpen] = useState(false)
  const [newBranchCode, setNewBranchCode] = useState('')
  const [newDate, setNewDate] = useState(todayIso)
  const [newEndDate, setNewEndDate] = useState('')
  // Cabang yang sudah punya sesi per tahun (dari seluruh tahun), untuk menyaring pilihan cabang pada sesi baru
  const [auditedByYear, setAuditedByYear] = useState<Record<string, string[]>>({})
  const [newMethod, setNewMethod] = useState<'On-Site' | 'Online'>('On-Site')
  const [newTeam, setNewTeam] = useState<number[]>([currentUser.id])
  // Audit ISAGO: bawaan mengikuti cabang yang dipilih (hanya sebagian kecil cabang), bisa diubah
  const [newIsago, setNewIsago] = useState(false)
  const [selectedAuditorDropdown, setSelectedAuditorDropdown] = useState('')
  const [newAuditError, setNewAuditError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [answers, setAnswers] = useState<Record<string, ItemAnswer>>({})
  const [stepIndex, setStepIndex] = useState(0)
  // Ceklis yang berlaku untuk sesi yang sedang dibuka: item khusus ISAGO hanya tampil pada sesi ISAGO.
  // stations ikut sebagai pemicu hitung ulang karena ceklis master dimuat ulang bersama daftar cabang.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const CHECKLIST = useMemo(() => checklistFor(activeStation?.isIsago), [activeStation?.isIsago, stations])
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [calendarSessions, setCalendarSessions] = useState<Station[]>([])
  const [optionalCExpanded, setOptionalCExpanded] = useState<Record<string, boolean>>({})
  const [saveIndicator, setSaveIndicator] = useState<SaveState>('saved')
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccessToast, setSubmitSuccessToast] = useState<string | null>(null)
  const [lightboxPhoto, setLightboxPhoto] = useState<Photo | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [uploadingItems, setUploadingItems] = useState<string[]>([])
  const [previewConfirmOpen, setPreviewConfirmOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  // Desktop: kolom 1 (Area pemeriksaan + ringkasan) bisa diciutkan ke rel sempit; isi tiap bagian bisa dilipat
  const [sideCollapsed, setSideCollapsed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('uq-audit-side-collapsed') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      sessionStorage.setItem('uq-audit-side-collapsed', sideCollapsed ? '1' : '0')
    } catch {
      /* sessionStorage tidak tersedia: state tetap berjalan di memori */
    }
  }, [sideCollapsed])
  // Tinggi header lengket diukur agar kolom 1 yang lengket berada tepat di bawahnya (z-index lebih rendah)
  const [headerH, setHeaderH] = useState(80)
  const headerObserver = useRef<ResizeObserver | null>(null)
  const headerRef = useCallback((el: HTMLDivElement | null) => {
    headerObserver.current?.disconnect()
    headerObserver.current = null
    if (!el) return
    setHeaderH(el.offsetHeight)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setHeaderH(el.offsetHeight))
    ro.observe(el)
    headerObserver.current = ro
  }, [])
  const [sectionOpen, setSectionOpen] = useState(true)
  // Judul grup (sub-list) dan tiap item (child-list) juga bisa dilipat; true = sedang dilipat
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({})
  const [closedItems, setClosedItems] = useState<Record<string, boolean>>({})
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [editSessionStation, setEditSessionStation] = useState<Station | null>(null)
  const [deleteSessionStation, setDeleteSessionStation] = useState<Station | null>(null)

  // Antrean simpan otomatis. Semuanya ref agar timer / unmount selalu memakai nilai terbaru.
  const sessionIdRef = useRef<number | null>(null)
  const answersRef = useRef<Record<string, ItemAnswer>>({})
  const saveTimers = useRef<Map<string, number>>(new Map())
  const pendingSaves = useRef<Map<string, { answer: ItemAnswer; clear: boolean }>>(new Map())
  const inFlight = useRef<Set<Promise<void>>>(new Set())

  // Bukan auditor yang bertugas -> hanya melihat (tidak ada perubahan yang bisa dibuat, jadi tidak ada simpanan yang gagal)
  const readOnly = activeStation?.canEdit === false
  const inFocus = screen === 'workspace' || screen === 'preview'
  useEffect(() => {
    onFocusModeChange?.(inFocus)
    return () => onFocusModeChange?.(false)
  }, [inFocus, onFocusModeChange])

  // Layar penuh (Focus / Clear Screen Mode): hanya berlaku saat mengisi audit; Esc untuk keluar
  const [fullscreen, setFullscreen] = useState(false)
  const fullActive = fullscreen && screen === 'workspace'
  useEffect(() => {
    onFullscreenChange?.(fullActive)
    return () => onFullscreenChange?.(false)
  }, [fullActive, onFullscreenChange])
  useEffect(() => {
    if (!fullActive) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFullscreen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fullActive])

  // Masuk ke Preview: mulai dari paling atas agar pengecekan dilakukan dari awal
  useEffect(() => {
    if (screen === 'preview') window.scrollTo({ top: 0, behavior: 'auto' })
  }, [screen])

  const selectedBranchObj = stations.find((s) => s.code === newBranchCode)
  // Dropdown filter cabang hanya berisi cabang yang pernah punya sesi audit
  const auditedCodes = useMemo(() => stations.filter((s) => s.sessionId !== null).map((s) => s.code), [stations])
  // Hanya cabang yang BELUM memiliki sesi audit pada tahun tanggal mulai yang dapat dipilih
  const newAuditYear = newDate.slice(0, 4)
  const bookableStations = useMemo(
    () => stations.filter((s) => s.operationalStatus !== 'Nonaktif' && !(auditedByYear[newAuditYear] ?? []).includes(s.code)),
    [stations, auditedByYear, newAuditYear],
  )
  // Ganti tanggal ke tahun lain: pilihan cabang yang tidak lagi tersedia dikosongkan
  useEffect(() => {
    if (newBranchCode && !bookableStations.some((s) => s.code === newBranchCode)) setNewBranchCode('')
  }, [bookableStations, newBranchCode])
  // Detail dari baris sesi memakai sesi persis yang diklik (bisa sesi lama); dari pengingat tenggat memakai sesi terbaru cabang
  // Saat mengisi/preview (routeMode terisi) halaman detail tidak ditampilkan
  const detailCode = routeMode ? null : routeCode
  const effectiveDetailId = routeMode ? null : routeSessionId
  const [extraDetail, setExtraDetail] = useState<Station | null>(null)
  const detailStation =
    effectiveDetailId !== null
      ? (sessions.find((s) => s.sessionId === effectiveDetailId) ?? (extraDetail?.sessionId === effectiveDetailId ? extraDetail : undefined))
      : detailCode
        ? stations.find((s) => s.code === detailCode)
        : undefined

  // Sesi yang dibuka dari luar mungkin bukan bagian dari tahun yang sedang difilter: ambil dari seluruh tahun
  useEffect(() => {
    if (effectiveDetailId === null || sessions.some((s) => s.sessionId === effectiveDetailId)) return
    let active = true
    fetchSession(effectiveDetailId)
      .then((st) => active && setExtraDetail(st))
      .catch(() => active && setExtraDetail(null))
    return () => {
      active = false
    }
    // stations berubah setelah setiap aksi (terima/revisi, dll.): ambil ulang agar data detail tidak basi
  }, [effectiveDetailId, sessions, stations])

  // Muat ulang saat tahun berganti, dan setiap data global berubah (stations selalu objek baru setelah onChanged)
  const loadSessions = useCallback(async () => {
    const id = ++sessionsSeq.current
    try {
      const list = await fetchSessionList(filterYear)
      if (id !== sessionsSeq.current) return
      setSessions(list)
      setSessionsError(null)
    } catch (e) {
      if (id === sessionsSeq.current) setSessionsError(e instanceof Error ? e.message : 'Gagal memuat daftar sesi')
    } finally {
      if (id === sessionsSeq.current) setSessionsLoading(false)
    }
  }, [filterYear])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions, stations])

  // Kalender memuat sesi seluruh tahun agar bisa dijelajahi bebas
  useEffect(() => {
    let active = true
    fetchSessionList()
      .then((all) => active && setCalendarSessions(all))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [stations])

  function openAnswerLightbox(itemId: string, ans: ItemAnswer) {
    if (!ans.photoUrl || !activeStation) return
    setLightboxPhoto({
      id: itemId,
      station: activeStation.code,
      year: activeStation.year,
      itemId,
      result: ans.status === 'NC' ? 'NC' : 'C',
      severity: ans.severity,
      findingStatus: 'Open',
      note: ans.notes || 'Dokumentasi foto pemeriksaan lapangan.',
      auditor: activeTeam[0] || currentUser.name,
      date: activeDate,
      src: ans.photoUrl,
    })
  }

  // ---------------------------------------------------------------------------------------------
  // Simpan otomatis
  // ---------------------------------------------------------------------------------------------

  /** Kirim simpanan tertunda satu item sekarang juga. Bila gagal, antrean dikembalikan agar dapat dicoba ulang. */
  function runSave(itemId: string): Promise<void> {
    const timers = saveTimers.current
    const timer = timers.get(itemId)
    if (timer) window.clearTimeout(timer)
    timers.delete(itemId)
    const job = pendingSaves.current.get(itemId)
    const sid = sessionIdRef.current
    if (!job || !sid) return Promise.resolve()
    pendingSaves.current.delete(itemId)

    const task: Promise<void> = autosaveChecklistItem(sid, itemId, {
      result_status: job.answer.status,
      severity: job.answer.severity,
      auditor_notes: job.answer.notes,
      nc_reference: job.answer.status === 'NC' ? job.answer.reference ?? '' : '',
      ...(job.clear ? { clear_evidence: true } : {}),
    })
      .then(() => setSaveError(null))
      .catch((e: Error) => {
        // Jangan menimpa perubahan yang lebih baru untuk item yang sama
        if (!pendingSaves.current.has(itemId)) pendingSaves.current.set(itemId, job)
        setSaveError(`Perubahan belum tersimpan: ${e.message}`)
        setSaveIndicator('error')
      })
      .finally(() => {
        inFlight.current.delete(task)
        if (inFlight.current.size === 0 && timers.size === 0 && pendingSaves.current.size === 0) setSaveIndicator('saved')
      })
    inFlight.current.add(task)
    return task
  }

  function triggerSave(itemId: string, nextItem: ItemAnswer, immediate = false, clearEvidence = false) {
    if (!sessionIdRef.current) return
    setSaveIndicator('saving')
    const queued = pendingSaves.current.get(itemId)
    pendingSaves.current.set(itemId, { answer: nextItem, clear: clearEvidence || Boolean(queued?.clear) })
    const timers = saveTimers.current
    const pending = timers.get(itemId)
    if (pending) window.clearTimeout(pending) // hanya menggantikan simpan untuk item yang sama
    timers.set(itemId, window.setTimeout(() => void runSave(itemId), immediate ? 250 : 1200))
  }

  /** Pastikan seluruh perubahan sudah di server. Mengembalikan false bila masih ada yang gagal tersimpan. */
  async function flushSaves(): Promise<boolean> {
    const ids = [...pendingSaves.current.keys()]
    await Promise.all([...ids.map((id) => runSave(id)), ...inFlight.current])
    return pendingSaves.current.size === 0 && saveTimers.current.size === 0
  }

  // Simpan sisa antrean saat komponen ditutup (pindah menu) dan beri peringatan bila tab ditutup sebelum tersimpan
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pendingSaves.current.size > 0 || inFlight.current.size > 0) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      for (const id of [...pendingSaves.current.keys()]) void runSave(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Terapkan perubahan ke state + ref secara sinkron (tanpa efek samping di dalam updater setState). */
  function commitAnswer(itemId: string, next: ItemAnswer) {
    answersRef.current = { ...answersRef.current, [itemId]: next }
    setAnswers(answersRef.current)
  }

  // ---------------------------------------------------------------------------------------------
  // Membuka lembar kerja
  // ---------------------------------------------------------------------------------------------

  async function openWorkspace(station: Station, id: number, mode: 'fill' | 'preview' = 'fill') {
    if (opening) return
    setOpening(true)
    try {
      let rows: Awaited<ReturnType<typeof fetchSessionResults>>
      try {
        rows = await fetchSessionResults(id)
      } catch (e) {
        // Jangan menampilkan lembar kosong: auditor bisa mengira isian hilang
        setSaveError(`Gagal memuat isian audit: ${e instanceof Error ? e.message : 'periksa koneksi lalu coba lagi'}`)
        return
      }
      const loaded = Object.fromEntries(
        rows.map((r) => [
          r.itemId,
          {
            status: r.status,
            severity: r.severity ?? 'MAJOR',
            notes: r.notes,
            reference: r.reference ?? '',
            photoUrl: r.photoUrl ?? undefined,
            photoName: r.photoUrl?.split('/').pop(),
            updatedAt: r.updatedAt ? wibTime(r.updatedAt) : undefined,
          } satisfies ItemAnswer,
        ]),
      )
      sessionIdRef.current = id
      answersRef.current = loaded
      setSessionId(id)
      setActiveStation(station)
      setActiveDate(station.auditDate ? auditDateLabel(station) : '')
      setActiveMethod(station.method)
      setActiveTeam(station.auditors)
      setAnswers(loaded)
      setStepIndex(Math.max(0, checklistFor(station.isIsago).findIndex((c) => c.items.some((i) => !loaded[i.id]?.status))))
      setOptionalCExpanded({})
      setUploadingItems([])
      setSaveIndicator('saved')
      setSaveError(null)
      setScreen(mode === 'preview' ? 'preview' : 'workspace')
      onRoute({ code: station.code, sessionId: id, mode }) // posisi masuk ke URL agar refresh tidak kembali ke menu awal
    } finally {
      setOpening(false)
    }
  }

  /** Pindah antara lembar kerja dan preview; posisi ikut ditulis ke URL. */
  function goScreen(next: 'workspace' | 'preview') {
    setScreen(next)
    if (activeStation && sessionId) onRoute({ code: activeStation.code, sessionId, mode: next === 'preview' ? 'preview' : 'fill' })
  }

  /** Muat ulang lembar kerja yang tersimpan di URL (setelah refresh, atau tombol Back/Forward peramban). */
  useEffect(() => {
    if (!routeMode || routeSessionId === null) {
      setScreen((cur) => (cur === 'list' ? cur : 'list'))
      return
    }
    if (sessionId === routeSessionId && activeStation) {
      setScreen(routeMode === 'preview' ? 'preview' : 'workspace')
      return
    }
    let active = true
    setRestoreFailed(false)
    fetchSession(routeSessionId)
      .then(async (st) => {
        if (!active) return
        // Sesi yang sudah dikirim tidak bisa diisi lagi: buka detailnya
        if (st.status !== 'DRAFT') return onRoute({ code: st.code, sessionId: routeSessionId, mode: null })
        await openWorkspace(st, routeSessionId, routeMode)
      })
      .catch((e) => {
        if (!active) return
        setRestoreFailed(true)
        setSaveError(e instanceof Error ? e.message : 'Gagal membuka sesi audit')
        onRoute({ code: null, sessionId: null, mode: null })
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeMode, routeSessionId])

  async function leaveWorkspace() {
    await flushSaves()
    setScreen('list')
    onRoute({ code: null, sessionId: null, mode: null })
    void onChanged() // progres & status di daftar sesi diperbarui sekali saat keluar, bukan setiap ketikan
  }

  // Item master dapat berubah setelah onChanged(); stations selalu objek baru sehingga dipakai sebagai pemicu hitung ulang
  const allVisibleItems = useMemo(
    () => CHECKLIST.flatMap((c) => c.items.map((item) => ({ ...item, categoryTitle: c.title }))),
    [CHECKLIST],
  )

  const metrics = useMemo(() => {
    let c = 0
    let nc = 0
    let na = 0
    let unfilled = 0
    for (const item of allVisibleItems) {
      const st = answers[item.id]?.status
      if (st === 'C') c++
      else if (st === 'NC') nc++
      else if (st === 'NA') na++
      else unfilled++
    }
    const filled = c + nc + na
    const activeTotal = c + nc
    const score = activeTotal > 0 ? (c / activeTotal) * 100 : 0
    return { total: allVisibleItems.length, filled, unfilled, c, nc, na, score }
  }, [allVisibleItems, answers])

  /** Kelengkapan isian wajib: seluruh item terisi dan setiap Non-Conformity memiliki rincian ketidaksesuaian. Foto opsional. */
  const validation = useMemo(() => {
    const unfilled: IssueRef[] = []
    const ncNoNote: IssueRef[] = []
    CHECKLIST.forEach((cat) =>
      cat.items.forEach((item) => {
        const a = answers[item.id]
        const ref = { code: cat.title, id: item.id }
        if (!a?.status) unfilled.push(ref)
        else if (a.status === 'NC' && !a.notes?.trim()) ncNoNote.push(ref)
      }),
    )
    return { unfilled, ncNoNote, ok: unfilled.length + ncNoNote.length === 0 }
  }, [answers, CHECKLIST])
  const progressPct = metrics.total > 0 ? Math.round((metrics.filled / metrics.total) * 100) : 0

  // ---------------------------------------------------------------------------------------------
  // Handler isian
  // ---------------------------------------------------------------------------------------------

  function handleSetStatus(itemId: string, status: 'C' | 'NC' | 'NA', defaultSeverity: Severity = 'MAJOR') {
    if (readOnly) return
    const current = answersRef.current[itemId] ?? { status: null, severity: defaultSeverity, notes: '' }
    const changed = Boolean(current.status) && current.status !== status
    if (changed) setOptionalCExpanded((p) => ({ ...p, [itemId]: false }))
    // Pilihan berubah (mis. NC -> C, C -> NA): foto & catatan lama tidak relevan, dikosongkan juga di server.
    const wipe = changed || status === 'NA'
    const nextItem: ItemAnswer = {
      status,
      severity: current.severity || defaultSeverity,
      notes: wipe ? '' : current.notes,
      reference: wipe ? '' : current.reference ?? '',
      photoName: wipe ? undefined : current.photoName,
      photoUrl: wipe ? undefined : current.photoUrl,
      updatedAt: wipe ? undefined : current.updatedAt,
    }
    commitAnswer(itemId, nextItem)
    triggerSave(itemId, nextItem, true, wipe)
  }

  function handleNotesChange(itemId: string, text: string) {
    if (readOnly) return
    const current = answersRef.current[itemId] ?? { status: 'C' as const, severity: 'MAJOR' as Severity, notes: '' }
    const nextItem: ItemAnswer = { ...current, notes: text }
    commitAnswer(itemId, nextItem)
    triggerSave(itemId, nextItem)
  }

  /** Ubah tingkat temuan (Major / Minor / Observasi) pada item Non-Conformity. */
  function handleSeverityChange(itemId: string, severity: Severity) {
    if (readOnly) return
    const current = answersRef.current[itemId]
    if (!current || current.status !== 'NC' || current.severity === severity) return
    const nextItem: ItemAnswer = { ...current, severity }
    commitAnswer(itemId, nextItem)
    triggerSave(itemId, nextItem)
  }

  function handleReferenceChange(itemId: string, text: string) {
    if (readOnly) return
    const current = answersRef.current[itemId] ?? { status: 'NC' as const, severity: 'MAJOR' as Severity, notes: '' }
    const nextItem: ItemAnswer = { ...current, reference: text }
    commitAnswer(itemId, nextItem)
    triggerSave(itemId, nextItem)
  }

  function handleCloseOptionalC(itemId: string) {
    if (readOnly) return
    setOptionalCExpanded((p) => ({ ...p, [itemId]: false }))
    const current = answersRef.current[itemId]
    if (!current) return
    const nextItem: ItemAnswer = { ...current, notes: '', photoName: undefined, photoUrl: undefined }
    commitAnswer(itemId, nextItem)
    triggerSave(itemId, nextItem, true, true)
  }

  async function handlePhotoUpload(itemId: string, file: File | null) {
    if (!file || !sessionId || readOnly) return
    if (!file.type.startsWith('image/')) return setSaveError('File harus berupa gambar (JPG, PNG, atau WebP).')
    if (file.size > MAX_PHOTO_BYTES) return setSaveError('Ukuran foto melebihi batas 15 MB. Kecilkan resolusi lalu coba lagi.')

    const localPreviewUrl = URL.createObjectURL(file)
    const stamp = wibTime(new Date())
    setSaveIndicator('saving')
    setUploadingItems((prev) => [...prev, itemId])
    const base = answersRef.current[itemId] ?? { status: 'NC' as const, severity: 'MAJOR' as Severity, notes: '' }
    commitAnswer(itemId, { ...base, photoName: file.name.replace(/\.[^/.]+$/, '') + '.webp', photoUrl: localPreviewUrl, updatedAt: stamp })
    try {
      await runSave(itemId) // pastikan status item sudah tersimpan lebih dulu agar tidak saling menimpa
      const { url } = await uploadAuditPhoto(sessionId, itemId, file)
      const latest = answersRef.current[itemId]
      if (latest) commitAnswer(itemId, { ...latest, photoUrl: assetUrl(url), photoName: url.split('/').pop() })
      setSaveError(null)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Gagal mengunggah foto')
      const latest = answersRef.current[itemId]
      if (latest) commitAnswer(itemId, { ...latest, photoUrl: undefined, photoName: undefined, updatedAt: undefined })
    } finally {
      setUploadingItems((prev) => prev.filter((id) => id !== itemId))
      URL.revokeObjectURL(localPreviewUrl)
      if (inFlight.current.size === 0 && saveTimers.current.size === 0 && pendingSaves.current.size === 0) setSaveIndicator('saved')
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Sesi baru, preview, kirim
  // ---------------------------------------------------------------------------------------------

  function openNewAudit() {
    setNewAuditError(null)
    setNewDate(todayIso())
    setNewEndDate('')
    setNewMethod('On-Site')
    setNewTeam([currentUser.id])
    setNewIsago(false)
    setSelectedAuditorDropdown('')
    // Kosong di awal: auditor memilih cabang dengan sengaja, bukan tanpa sadar membuat sesi untuk cabang pertama di daftar
    setNewBranchCode('')
    setNewAuditOpen(true)
    fetchSessionList()
      .then((all) => {
        const map: Record<string, string[]> = {}
        all.forEach((s) => s.sessionId !== null && (map[s.year] ||= []).push(s.code))
        setAuditedByYear(map)
      })
      .catch(() => undefined)
  }

  async function handleStartNewAudit() {
    if (creating) return
    if (!selectedBranchObj) return setNewAuditError('Pilih cabang bandara terlebih dahulu.')
    if (!newDate) return setNewAuditError('Tanggal mulai audit wajib diisi.')
    if (newEndDate && newEndDate < newDate) return setNewAuditError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.')
    setCreating(true)
    setNewAuditError(null)
    try {
      const teamIds = newTeam.length > 0 ? newTeam : [currentUser.id]
      const teamNames = teamIds.map((tid) => auditors.find((a) => a.id === tid)?.name ?? currentUser.name)
      const { sessionId: id } = await createSession({ branch_code: newBranchCode, audit_date: newDate, end_date: newEndDate || null, method: newMethod, auditor_ids: teamIds, is_isago: newIsago })
      const when = parseIso(newDate)
      await onChanged()
      setNewAuditOpen(false)
      await openWorkspace(
        {
          ...selectedBranchObj,
          canEdit: true, // pembuat sesi selalu boleh mengisi
          auditDate: when.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }),
          year: String(when.getFullYear()),
          method: newMethod,
          isIsago: newIsago,
          auditors: teamNames,
          auditorIds: teamIds,
        },
        id,
      )
    } catch (e) {
      setNewAuditError(e instanceof Error ? e.message : 'Gagal membuat sesi audit')
    } finally {
      setCreating(false)
    }
  }

  async function handleOpenPreviewCheck() {
    if (checking) return
    setChecking(true)
    try {
      if (readOnly) return goScreen('preview')
      const ok = await flushSaves()
      if (!ok) return setSaveError('Sebagian isian belum tersimpan ke server. Periksa koneksi, lalu coba lagi.')
      setPreviewConfirmOpen(true)
    } finally {
      setChecking(false)
    }
  }

  /** Pastikan bagian, grup, dan item target terbuka sebelum digulir/disorot. */
  function revealItem(itemId: string) {
    const item = CHECKLIST.flatMap((c) => c.items).find((i) => i.id === itemId)
    setSectionOpen(true)
    setClosedItems((p) => (p[itemId] ? { ...p, [itemId]: false } : p))
    if (item?.groupId) setClosedGroups((p) => (p[item.groupId as string] ? { ...p, [item.groupId as string]: false } : p))
  }

  /** Lompat ke item yang masih bermasalah: buka kategorinya, gulir, lalu sorot sebentar. */
  function focusItem(itemId: string) {
    const idx = CHECKLIST.findIndex((c) => c.items.some((i) => i.id === itemId))
    if (idx >= 0) setStepIndex(idx)
    revealItem(itemId)
    setPreviewConfirmOpen(false)
    setHighlightId(itemId)
    window.setTimeout(() => document.getElementById(`item-${itemId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)
    window.setTimeout(() => setHighlightId((h) => (h === itemId ? null : h)), 3200)
  }

  async function handleSubmitAudit() {
    if (!sessionId || submitting || !activeStation || readOnly) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      if (!(await flushSaves())) throw new Error('Sebagian isian belum tersimpan ke server. Periksa koneksi, lalu coba lagi.')
      await submitSession(sessionId)
      await onChanged()
      setSubmitSuccessToast(`Audit cabang ${activeStation.code} berhasil dikirim.`)
      setSubmitConfirmOpen(false)
      setScreen('list')
      onRoute({ code: null, sessionId: null, mode: null })
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Gagal mengirim audit')
    } finally {
      setSubmitting(false)
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Data daftar sesi
  // ---------------------------------------------------------------------------------------------

  // "Tambah Audit" dari Dashboard: buka dialog sesi baru begitu halaman ini tampil (penanda sementara, hanya UI)
  useEffect(() => {
    try {
      if (sessionStorage.getItem('uq_open_new_audit') !== '1') return
      sessionStorage.removeItem('uq_open_new_audit')
    } catch {
      return
    }
    openNewAudit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pengingat tenggat: aturan yang sama dengan lonceng navbar (lib/deadline-alerts)
  const deadlineAlerts = useMemo(() => computeDeadlineAlerts(stations), [stations])

  const filteredAndSortedSessions = useMemo(() => {
    const list = sessions
      .filter((s) => s.status !== 'NOT_AUDITED')
      .filter((s) => filterYear === 'Semua' || s.year === filterYear)
      .filter((s) => filterStations.length === 0 || filterStations.includes(s.code))
      .filter((s) => filterStatus === 'Semua' || (STATUS_MAP[filterStatus] ?? []).includes(s.status))
      .filter((s) => filterMethod === 'Semua' || s.method === filterMethod)
      .filter((s) => !query.trim() || `${s.code} ${s.name}`.toLowerCase().includes(query.trim().toLowerCase()))
      .filter((s) => !selectedDay || (Boolean(s.auditDateIso) && (s.auditDateIso as string) <= selectedDay && selectedDay <= (s.auditEndDateIso && s.auditEndDateIso >= (s.auditDateIso as string) ? s.auditEndDateIso : (s.auditDateIso as string))))
    return [...list].sort((a, b) => {
      let valA: string | number = ''
      let valB: string | number = ''
      if (sortField === 'status') {
        valA = getStatusSortWeight(a.status)
        valB = getStatusSortWeight(b.status)
      } else if (sortField === 'code') {
        valA = a.code
        valB = b.code
      } else if (sortField === 'auditDate') {
        // Format ISO (YYYY-MM-DD) agar urutan mengikuti kalender, bukan teks "12 Mar"
        valA = a.auditDateIso ?? ''
        valB = b.auditDateIso ?? ''
      } else if (sortField === 'ncTotal') {
        valA = a.ncTotal - a.ncDone
        valB = b.ncTotal - b.ncDone
      } else if (sortField === 'score') {
        valA = a.score ?? -1
        valB = b.score ?? -1
      }
      if (valA < valB) return sortAsc ? -1 : 1
      if (valA > valB) return sortAsc ? 1 : -1
      return a.code.localeCompare(b.code) // urutan stabil bila nilai sama
    })
  }, [sessions, filterYear, filterStations, filterStatus, filterMethod, query, selectedDay, sortField, sortAsc])

  const pager = usePagination(
    filteredAndSortedSessions,
    PAGE_SIZE,
    `${filterYear}|${filterStations.join(',')}|${filterStatus}|${filterMethod}|${query}|${selectedDay}|${sortField}|${sortAsc}`,
  )

  // Menunggu lembar kerja yang tersimpan di URL selesai dimuat (mencegah daftar sesi sempat berkedip)
  if (routeMode && routeSessionId !== null && sessionId !== routeSessionId && !restoreFailed) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <LoaderCircle className="size-6 animate-spin text-primary" aria-label="Membuka sesi audit" />
      </div>
    )
  }

  if (detailStation) {
    return (
      <AuditDetail
        station={detailStation}
        onBack={() => onRoute({ code: null, sessionId: null, mode: null })}
        onChanged={onChanged}
      />
    )
  }

  /** Tombol aksi satu sesi; `full` = tombol utama selebar kartu (mobile). */
  function sessionActions(s: Station, full: boolean) {
    const isDraft = s.status === 'DRAFT'
    const iconBtn =
      'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 transition-colors hover:text-primary hover:ring-sage'
    return (
      <div className={cn('flex items-center gap-1.5', full ? 'w-full' : 'justify-end')}>
        {isDraft ? (
          <button
            type="button"
            disabled={opening}
            onClick={() => s.sessionId && void openWorkspace(s, s.sessionId)}
            title={s.canEdit === false ? 'Lihat isian (hanya lihat)' : 'Lanjutkan pengisian'}
            aria-label={`${s.canEdit === false ? 'Lihat isian' : 'Lanjutkan pengisian'} ${s.code}`}
            className={cn(
              'inline-flex cursor-pointer items-center justify-center gap-2 rounded-full text-sm font-semibold shadow-sm transition-colors disabled:opacity-60',
              s.canEdit === false ? 'bg-white text-ink-soft ring-1 ring-slate-200/60 hover:text-primary hover:ring-sage' : 'bg-[#4A7440] text-white hover:bg-[#3B6132]',
              full ? 'h-10 flex-1' : 'size-8',
            )}
          >
            {opening ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : s.canEdit === false ? <Eye className="size-4" aria-hidden /> : <Pencil className="size-4" aria-hidden />}
            {full && (s.canEdit === false ? 'Lihat Isian' : 'Lanjutkan Pengisian')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onRoute({ code: s.code, sessionId: s.sessionId ?? null, mode: null })}
            title="Lihat detail audit"
            aria-label={`Lihat detail audit ${s.code}`}
            className={cn(iconBtn, full && 'h-10 flex-1 gap-2 text-sm font-semibold')}
          >
            <Eye className="size-4" aria-hidden />
            {full && 'Lihat Detail'}
          </button>
        )}
        {s.sessionId && (
          <>
            {s.status !== 'CLOSED' && (
              <button
                type="button"
                onClick={() => setEditSessionStation(s)}
                title="Ubah tim auditor & metode"
                aria-label={`Ubah tim auditor dan metode ${s.code}`}
                className={cn(iconBtn, full && 'size-10')}
              >
                <UserCog className="size-4" aria-hidden />
              </button>
            )}
            <button
              type="button"
              onClick={() => setDeleteSessionStation(s)}
              title="Hapus sesi audit"
              aria-label={`Hapus sesi audit ${s.code}`}
              className={cn(iconBtn, 'text-slate-500 hover:bg-red-50 hover:text-red-600 hover:ring-red-300', full && 'size-10')}
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </>
        )}
      </div>
    )
  }

  // Parent List = satu langkah. Tiap langkah dihitung dari isian yang sudah ada.
  const steps: StepInfo[] = CHECKLIST.map((c) => ({ id: c.id, title: c.title, done: c.items.filter((i) => answers[i.id]?.status).length, total: c.items.length }))
  // Alur 4 langkah. Layar ini mencakup langkah 1-2; langkah 3-4 terjadi setelah audit dikirim.
  const inputDone = screen === 'preview' && validation.ok
  const processSteps: ProcessStep[] = [
    { title: 'Persiapan & Jadwal', hint: 'Jadwal & tim sudah diatur', state: 'done' },
    { title: 'Input Temuan & Bukti', hint: 'Isi tiap item, unggah bukti', state: inputDone ? 'done' : 'active', progress: { done: metrics.filled, total: metrics.total } },
    { title: 'Tindak Lanjut Cabang', hint: 'Setelah dikirim: bandara unggah perbaikan', state: 'todo' },
    { title: 'Verifikasi Selesai', hint: 'Auditor menerima lalu menutup audit', state: 'todo' },
  ]

  const safeStep = Math.min(stepIndex, Math.max(0, CHECKLIST.length - 1))
  const stepCat = CHECKLIST[safeStep]
  const tone = sectionTone(0)

  function goStep(i: number) {
    setStepIndex(Math.max(0, Math.min(CHECKLIST.length - 1, i)))
    setSectionOpen(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Klik bilah progres: gulir ke item pertama yang belum terisi (pindah area bila perlu); bila semua terisi, lanjut ke area berikutnya. */
  function jumpToUnfilled() {
    for (let ci = 0; ci < CHECKLIST.length; ci++) {
      for (const item of CHECKLIST[ci].items) {
        if (answers[item.id]?.status) continue
        revealItem(item.id)
        const scroll = () => document.getElementById(`item-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        if (ci !== safeStep) {
          setStepIndex(ci)
          window.setTimeout(scroll, 120)
        } else window.setTimeout(scroll, 60)
        return
      }
    }
    if (safeStep < CHECKLIST.length - 1) goStep(safeStep + 1)
  }

  const saveBadge = readOnly ? (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-mist px-2.5 text-xs font-semibold text-ink-soft">
      <Eye className="size-3.5" aria-hidden />
      Lihat saja
    </span>
  ) : (
    <span
      role="status"
      aria-label={saveIndicator === 'saved' ? 'Tersimpan otomatis' : saveIndicator === 'saving' ? 'Menyimpan' : 'Gagal menyimpan'}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition-colors',
        saveIndicator === 'saved' && 'bg-[#E4EFE0] text-[#2D4F28]',
        saveIndicator === 'saving' && 'bg-mist text-ink-soft',
        saveIndicator === 'error' && 'bg-danger/10 text-danger',
      )}
    >
      {saveIndicator === 'saved' && <Check className="size-3.5" aria-hidden />}
      {saveIndicator === 'saving' && <RefreshCw className="size-3.5 animate-spin" aria-hidden />}
      {saveIndicator === 'error' && <TriangleAlert className="size-3.5" aria-hidden />}
      {saveIndicator === 'saved' ? 'Tersimpan' : saveIndicator === 'saving' ? 'Menyimpan' : 'Gagal'}
    </span>
  )

  return (
    <div className="flex flex-col gap-4">
      {saveError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
          <span className="min-w-0 flex-1">{saveError}</span>
          <span className="flex shrink-0 items-center gap-3">
            {saveIndicator === 'error' && screen === 'workspace' && (
              <button
                type="button"
                onClick={() => {
                  setSaveIndicator('saving')
                  void flushSaves()
                }}
                className="cursor-pointer text-xs font-bold underline"
              >
                Coba lagi
              </button>
            )}
            <button type="button" onClick={() => setSaveError(null)} className="cursor-pointer text-xs font-semibold hover:underline">
              Tutup
            </button>
          </span>
        </div>
      )}
      {submitSuccessToast && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-primary">
          <span className="flex min-w-0 items-center gap-2 font-medium">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            {submitSuccessToast}
          </span>
          <button type="button" onClick={() => setSubmitSuccessToast(null)} className="shrink-0 cursor-pointer text-xs font-semibold hover:underline">
            Tutup
          </button>
        </div>
      )}

      {screen === 'list' && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
          {/* Area kerja utama (tengah): filter kapsul + daftar sesi */}
          <div className="flex min-w-0 flex-col gap-4">
            {sessionsError && (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
                <span className="min-w-0">{sessionsError}</span>
                <button type="button" onClick={() => void loadSessions()} className="shrink-0 cursor-pointer text-xs font-bold underline">
                  Coba lagi
                </button>
              </div>
            )}

            {/* Pencarian + satu tombol Filter (popover) + aksi utama */}
            <div className="flex flex-wrap items-center gap-2">
              <SearchPill value={query} onChange={setQuery} placeholder="Cari kode atau nama cabang..." className="min-w-56 flex-1 sm:max-w-md" />
              <button type="button" onClick={openNewAudit} className="ml-auto inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#4A7440] px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#3B6132]">
                <Plus className="size-4" aria-hidden />
                Tambah Audit
              </button>
              <FilterPopover
                activeCount={[filterYear !== 'Semua', filterStatus !== 'Semua', filterStations.length > 0, filterMethod !== 'Semua'].filter(Boolean).length}
                onReset={() => {
                  setFilterYear('Semua')
                  setFilterStatus('Semua')
                  setFilterStations([])
                  setFilterMethod('Semua')
                }}
              >
                <InlineSelect id="session-year" label="Tahun" value={filterYear} onChange={setFilterYear} options={[{ value: 'Semua', label: 'Semua' }, ...AVAILABLE_YEARS.map((y) => ({ value: y, label: y }))]} className="w-full" />
                <InlineSelect
                  id="session-status"
                  label="Status"
                  value={filterStatus}
                  onChange={setFilterStatus}
                  options={[
                    { value: 'Semua', label: 'Semua' },
                    { value: 'Draft', label: 'Draft' },
                    { value: 'On Progress', label: 'Open' },
                    { value: 'Closed', label: 'Closed' },
                  ]}
                  className="w-full"
                />
                <MultiSelect label="Cabang" allLabel="Semua Cabang" options={auditedCodes} selected={filterStations} onChange={setFilterStations} className="w-full" />
                <InlineSelect id="session-method" label="Mode" value={filterMethod} onChange={setFilterMethod} options={[{ value: 'Semua', label: 'Semua' }, { value: 'On-Site', label: 'On-Site' }, { value: 'Online', label: 'Online' }]} className="w-full" />
                <InlineSelect
                  id="session-sort"
                  label="Urut"
                  value={sortField}
                  onChange={(v) => {
                    setSortField(v as typeof sortField)
                    setSortAsc(true)
                  }}
                  options={[
                    { value: 'status', label: 'Status' },
                    { value: 'auditDate', label: 'Tanggal' },
                    { value: 'code', label: 'Cabang' },
                    { value: 'ncTotal', label: 'Temuan' },
                  ]}
                  className="w-full"
                />
              </FilterPopover>
            </div>

            {selectedDay && (
              <div className="flex items-center justify-between gap-3 rounded-full bg-[#E4EFE0]/70 px-4 py-2 text-sm text-primary">
                <span className="font-semibold">Menampilkan audit pada {selectedDay.slice(8, 10)}/{selectedDay.slice(5, 7)}/{selectedDay.slice(0, 4)}</span>
                <button type="button" onClick={() => setSelectedDay(null)} className="cursor-pointer text-xs font-bold underline">
                  Tampilkan semua
                </button>
              </div>
            )}

            <Card className="overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-bold text-ink">Daftar Sesi Audit</h2>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                    Temuan:
                    <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-rose-300" aria-hidden />Major</span>
                    <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-amber-300" aria-hidden />Minor</span>
                    <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-slate-300" aria-hidden />Observasi</span>
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-bold text-forest">{pager.total} sesi</span>
              </div>
              <ul className="flex flex-col gap-1 px-3 pb-3">
                {pager.pageItems.map((s) => {
                  const st = AUDIT_STATUS_STYLE[auditStyleKey(s.status)] ?? AUDIT_STATUS_STYLE.NOT_AUDITED
                  return (
                    <li key={s.sessionId ?? s.code} className={cn('flex flex-col gap-2 rounded-2xl px-3.5 py-2.5 transition-colors lg:flex-row lg:items-center lg:gap-4', st.row)}>
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <span className="flex w-24 shrink-0 justify-start">
                          <AuditStatusBadge station={s} />
                        </span>
                        <span className="w-16 shrink-0 font-mono text-2xl font-black leading-none tracking-tight text-forest">{s.code}</span>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <p className="truncate text-[13px] font-semibold text-ink">{s.name}</p>
                            <IsagoBadge show={s.isIsago} />
                          </div>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                            <Calendar className="size-3.5" aria-hidden />
                            {s.auditDate ? auditDateLabel(s) : '-'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 lg:justify-end">
                        {/* Sesi Closed: seluruh temuan sudah tuntas, jadi angka Major/Minor/Observasi tidak ditampilkan */}
                        {s.status !== 'CLOSED' && <SeverityCounts major={s.majorCount} minor={s.minorCount} obs={s.observationCount} />}
                        <div>{sessionActions(s, false)}</div>
                      </div>
                    </li>
                  )
                })}
                {pager.total === 0 && (
                  <li className="px-6 py-14 text-center text-sm font-medium text-slate-500">{sessionsLoading ? 'Memuat sesi...' : 'Tidak ada sesi audit.'}</li>
                )}
              </ul>
              <Pagination {...pager} onPage={pager.setPage} unit="sesi" />
            </Card>
          </div>

          {/* Panel kanan: kalender mini (kapsul rentang menyambung) + jadwal audit terdekat */}
          <AuditCalendar
            sessions={calendarSessions}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onOpen={(st) => (st.status === 'DRAFT' && st.sessionId ? void openWorkspace(st, st.sessionId) : onRoute({ code: st.code, sessionId: st.sessionId ?? null, mode: null }))}
            reminderCount={deadlineAlerts.length}
            onOpenReminders={() => {
              setNotificationModalOpen(true)
            }}
          />
        </div>
      )}

      {screen === 'workspace' && activeStation && stepCat && (
        <div className="flex flex-col gap-3.5">
          {/* Header lengket: identitas audit, bilah progres interaktif, dan aksi utama tetap terlihat saat menggulir */}
          <div ref={headerRef} className={cn('sticky top-0 z-20 rounded-2xl bg-white/95 px-3 py-2 shadow-[0_2px_10px_rgba(0,0,0,0.05)] ring-1 ring-slate-200/50 backdrop-blur', fullActive ? 'lg:top-1' : 'lg:top-[4.25rem]')}>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void leaveWorkspace()}
                title="Kembali ke Daftar Sesi"
                aria-label="Kembali ke Daftar Sesi"
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 transition-colors hover:text-primary"
              >
                <ArrowLeft className="size-4" aria-hidden />
              </button>
              <div className="min-w-0 flex-1">
                {/* Desktop/tablet: identitas lengkap */}
                <div className="hidden sm:block">
                  <div className="flex flex-wrap items-center gap-2">
                    <CodeBadge code={activeStation.code} />
                    <h2 className="min-w-0 truncate text-[15px] font-bold text-ink">{activeStation.name}</h2>
                    <IsagoBadge show={activeStation.isIsago} />
                  </div>
                  {!fullActive && <SessionMeta date={activeDate} team={activeTeam} />}
                </div>
                {/* Mobile: hanya kode & nama cabang (tanggal & auditor disembunyikan agar fokus ke pertanyaan) */}
                <div className="sm:hidden">
                  <p className="truncate text-[13px] font-bold leading-tight text-ink">
                    <span className="font-mono text-forest">{activeStation.code}</span> <span className="text-slate-400">·</span> {activeStation.name}
                    <IsagoBadge show={activeStation.isIsago} className="ml-1.5 align-middle" />
                  </p>
                </div>
              </div>
              <div className="hidden shrink-0 items-center gap-2 sm:flex">
                <StatusBadge tone="info">Draft</StatusBadge>
                {saveBadge}
              </div>
              <button
                type="button"
                onClick={() => setFullscreen((f) => !f)}
                title={fullActive ? 'Keluar layar penuh (Esc)' : 'Layar penuh: fokus pada daftar pertanyaan'}
                aria-label={fullActive ? 'Keluar layar penuh' : 'Layar penuh'}
                aria-pressed={fullActive}
                className="hidden size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 transition-colors hover:text-primary sm:inline-flex"
              >
                {fullActive ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
              </button>
            </div>
            {/* Bilah progres interaktif: klik untuk melompat ke item yang belum terisi */}
            <div className="mt-2 flex items-center gap-2.5">
              <button
                type="button"
                onClick={jumpToUnfilled}
                title={metrics.unfilled > 0 ? 'Klik untuk menuju item yang belum terisi' : 'Semua item terisi. Klik untuk lanjut'}
                aria-label={`Progres pengisian ${metrics.filled} dari ${metrics.total}. ${metrics.unfilled > 0 ? 'Klik untuk menuju item yang belum terisi' : 'Klik untuk lanjut'}`}
                className="group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full text-left"
              >
                <MiniProgress value={progressPct} label="Progres pengisian" className="h-2 flex-1" />
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-ink-soft">
                  {metrics.filled}/{metrics.total}
                  <span className="hidden text-slate-400 sm:inline"> terisi</span>
                </span>
                {metrics.unfilled > 0 && <span className="hidden shrink-0 text-[11px] font-semibold text-primary group-hover:underline sm:inline">Ke yang belum terisi</span>}
              </button>
              <div className="shrink-0 sm:hidden">{saveBadge}</div>
            </div>
          </div>

          {readOnly && (
            <div role="status" className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning-ink">
              <Eye className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p className="min-w-0 leading-snug">
                <strong className="font-semibold">Mode lihat saja.</strong> Anda bukan auditor yang bertugas pada sesi ini, sehingga isian tidak dapat diubah.
              </p>
            </div>
          )}

          {!fullActive && <ProcessStepper steps={processSteps} />}

          {/* Layar kecil: stepper horizontal per area (ringkasan progres kini ada di bilah lengket atas) */}
          {!fullActive && (
            <Card className="px-4 pb-2 pt-4 xl:hidden">
              <AuditStepper steps={steps} current={safeStep} onSelect={goStep} />
            </Card>
          )}

          <div
            className={cn(
              'grid grid-cols-1 gap-4',
              fullActive
                ? 'mx-auto w-full max-w-4xl'
                : cn('xl:items-start xl:transition-[grid-template-columns] xl:duration-300 xl:ease-out', sideCollapsed ? 'xl:grid-cols-[3rem_minmax(0,1fr)]' : 'xl:grid-cols-[clamp(15rem,22%,21rem)_minmax(0,1fr)]'),
            )}
          >
            {/* Kolom 1 (desktop xl+): Area pemeriksaan + ringkasan. Lengket di bawah header (offset dihitung dari tinggi header) dan z lebih rendah */}
            {!fullActive && (
              <aside
                className="z-10 hidden min-w-0 xl:block"
                style={{ position: 'sticky', top: `calc(4.25rem + ${headerH}px + 0.75rem)` }}
              >
                {sideCollapsed ? (
                  <Card className="flex w-12 flex-col items-center gap-2 py-2">
                    <button
                      type="button"
                      onClick={() => setSideCollapsed(false)}
                      title="Tampilkan Area pemeriksaan"
                      aria-label="Tampilkan Area pemeriksaan"
                      aria-expanded={false}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-[#F1F7EF] hover:text-[#4A7440]"
                    >
                      <PanelLeftOpen className="size-[18px]" aria-hidden />
                    </button>
                    <span className="text-[11px] font-bold tabular-nums text-[#4A7440]">{progressPct}%</span>
                  </Card>
                ) : (
                  <div className="flex max-h-[calc(100dvh-9rem)] flex-col gap-4 overflow-y-auto overflow-x-hidden scrollbar-thin">
                    <Card className="overflow-hidden">
                      <div className="flex items-center justify-between gap-2 px-4 py-3">
                        <span className="min-w-0">
                          <span className="block text-[14px] font-bold text-ink">Area pemeriksaan</span>
                          <span className="block truncate text-xs text-slate-500">
                            Bagian {safeStep + 1} dari {steps.length}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setSideCollapsed(true)}
                          title="Ciutkan panel"
                          aria-label="Ciutkan Area pemeriksaan"
                          aria-expanded
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#F1F7EF] hover:text-[#4A7440]"
                        >
                          <PanelLeftClose className="size-[18px]" aria-hidden />
                        </button>
                      </div>
                      <div className="border-t border-line">
                        <CategoryNav steps={steps} current={safeStep} onSelect={goStep} />
                      </div>
                    </Card>

                    <Card className="px-4 py-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-bold text-ink">Ringkasan</span>
                        <span className="text-[11px] font-semibold tabular-nums text-slate-500">{progressPct}% terisi</span>
                      </div>
                      <dl className="mt-2.5 flex flex-col gap-2 text-[13px]">
                        {[
                          { label: 'Conformity', value: metrics.c, dot: 'bg-[#4A7440]' },
                          { label: 'Non-Conformity', value: metrics.nc, dot: 'bg-danger' },
                          { label: 'N/A', value: metrics.na, dot: 'bg-slate-400' },
                          { label: 'Belum diisi', value: metrics.unfilled, dot: 'bg-warning' },
                        ].map((row) => (
                          <div key={row.label} className="flex items-center justify-between gap-2">
                            <dt className="flex min-w-0 items-center gap-2 text-ink-soft">
                              <span className={cn('size-2 shrink-0 rounded-full', row.dot)} aria-hidden />
                              <span className="truncate">{row.label}</span>
                            </dt>
                            <dd className="font-bold tabular-nums text-ink">{row.value}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                        <span className="text-[13px] font-semibold text-ink-soft">Skor sementara</span>
                        <ScoreBar score={metrics.c + metrics.nc > 0 ? metrics.score : null} />
                      </div>
                    </Card>
                  </div>
                )}
              </aside>
            )}

            <div className="flex min-w-0 flex-col gap-4">
              <Card className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSectionOpen((v) => !v)}
                  aria-expanded={sectionOpen}
                  className={cn('flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F1F7EF]/60 sm:px-5', sectionOpen && 'border-b border-line')}
                >
                  <h3 className="min-w-0 text-[15px] font-bold tracking-tight text-ink">{stepCat.title}</h3>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className={cn('rounded-full px-3 py-1 text-xs font-bold tabular-nums', steps[safeStep].done === steps[safeStep].total ? 'bg-primary text-white' : 'bg-mist text-ink-soft')}>
                      {steps[safeStep].done} dari {steps[safeStep].total} terisi
                    </span>
                    <ChevronDown className={cn('size-5 text-slate-400 transition-transform duration-300', sectionOpen && 'rotate-180')} aria-hidden />
                  </span>
                </button>
                <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', sectionOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="min-h-0 overflow-hidden">
                <div className="divide-y divide-slate-100">
                  {stepCat.items.map((item, itemIdx) => {
                    const ans: ItemAnswer = answers[item.id] || { status: null, severity: item.defaultSeverity || 'MAJOR', notes: '' }
                    const isC = ans.status === 'C'
                    const isNC = ans.status === 'NC'
                    const isNA = ans.status === 'NA'
                    const showOptionalC = optionalCExpanded[item.id] || Boolean(ans.notes) || Boolean(ans.photoUrl)
                    const uploading = uploadingItems.includes(item.id)
                    const g = groupHeaderAt(stepCat.items, itemIdx)
                    const groupItems = item.groupId ? stepCat.items.filter((x) => x.groupId === item.groupId) : []
                    const groupClosed = Boolean(item.groupId && closedGroups[item.groupId])
                    const itemClosed = Boolean(closedItems[item.id])
                    const groupHead = g && (
                      <GroupHeader
                        title={g.title}
                        reference={g.ref}
                        tone={tone}
                        progress={{ done: groupItems.filter((x) => answers[x.id]?.status).length, total: groupItems.length }}
                        open={!groupClosed}
                        onToggle={() => setClosedGroups((p) => ({ ...p, [item.groupId as string]: !p[item.groupId as string] }))}
                      />
                    )
                    if (groupClosed) return groupHead ? <Fragment key={item.id}>{groupHead}</Fragment> : null
                    return (
                      <Fragment key={item.id}>
                        {groupHead}
                        <div
                          id={`item-${item.id}`}
                          className={cn('scroll-mt-32 px-4 py-3 transition-colors sm:px-5', isNC && 'bg-danger/5', highlightId === item.id && 'ring-2 ring-inset ring-danger/50')}
                        >
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
                            <div className="flex min-w-0 flex-1 items-start gap-2">
                              <button
                                type="button"
                                onClick={() => setClosedItems((p) => ({ ...p, [item.id]: !p[item.id] }))}
                                aria-expanded={!itemClosed}
                                title={itemClosed ? 'Buka butir ini' : 'Lipat butir ini'}
                                aria-label={itemClosed ? 'Buka butir ini' : 'Lipat butir ini'}
                                className="mt-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-mist hover:text-primary"
                              >
                                <ChevronDown className={cn('size-4 transition-transform duration-300', !itemClosed && 'rotate-180')} aria-hidden />
                              </button>
                              <div className="min-w-0 flex-1">
                                <ItemText title={item.title} className={cn('text-[15px] leading-relaxed', itemClosed && 'line-clamp-1')} />
                                {item.ref && !itemClosed && <span className="mt-2 inline-block rounded-md bg-mist px-2 py-0.5 text-[11px] font-semibold text-slate-600">{item.ref}</span>}
                              </div>
                              {itemClosed && ans.status && (
                                <span className={cn('mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold text-white', isC ? 'bg-[#4A7440]' : isNC ? 'bg-danger' : 'bg-slate-500')}>{ans.status}</span>
                              )}
                            </div>
                            {!itemClosed && (
                            <div className="grid shrink-0 grid-cols-3 gap-1.5 lg:flex lg:gap-2" role="group" aria-label="Hasil pemeriksaan">
                              {(
                                [
                                  { key: 'C', label: 'Conformity', active: isC, cls: 'border-[#4A7440] bg-[#4A7440] text-white shadow-sm' },
                                  { key: 'NC', label: 'Non-Conformity', active: isNC, cls: 'border-danger bg-danger text-white shadow-sm' },
                                  { key: 'NA', label: 'N/A', active: isNA, cls: 'border-slate-500 bg-slate-500 text-white shadow-sm' },
                                ] as const
                              ).map((b) => (
                                <button
                                  key={b.key}
                                  type="button"
                                  aria-pressed={b.active}
                                  disabled={readOnly}
                                  onClick={() => handleSetStatus(item.id, b.key, item.defaultSeverity)}
                                  className={cn(
                                    'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:cursor-default lg:px-3',
                                    b.active ? b.cls : 'border-slate-200 bg-white text-slate-600 hover:border-sage hover:bg-mist',
                                  )}
                                >
                                  {b.active && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
                                  {b.label}
                                </button>
                              ))}
                            </div>
                            )}
                          </div>

                          {!itemClosed && isC && (!readOnly || showOptionalC) && (
                            <div className="mt-3">
                              {!showOptionalC ? (
                                <button
                                  type="button"
                                  onClick={() => setOptionalCExpanded((p) => ({ ...p, [item.id]: true }))}
                                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                                >
                                  <Plus className="size-3.5" aria-hidden />
                                  Tambah catatan atau foto
                                </button>
                              ) : (
                                <div className="anim-pop rounded-xl bg-sage-soft/40 p-3">
                                  <div className="mb-1 flex justify-end">
                                    <button
                                      type="button"
                                      hidden={readOnly}
                                      onClick={() => handleCloseOptionalC(item.id)}
                                      title="Hapus & tutup"
                                      aria-label="Hapus & tutup"
                                      className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-ink"
                                    >
                                      <X className="size-3.5" aria-hidden />
                                    </button>
                                  </div>
                                  <EvidenceFields
                                    inputId={`c-note-${item.id}`}
                                    label="Catatan"
                                    placeholder="Catatan observasi lapangan (opsional)"
                                    notes={ans.notes ?? ''}
                                    onNotes={(v) => handleNotesChange(item.id, v)}
                                    photoUrl={ans.photoUrl}
                                    photoName={ans.photoName}
                                    uploading={uploading}
                                    readOnly={readOnly}
                                    onUpload={(f) => handlePhotoUpload(item.id, f)}
                                    onPreview={() => openAnswerLightbox(item.id, ans)}
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {!itemClosed && isNC && (
                            <div className="anim-pop mt-3 flex flex-col gap-3 rounded-xl border border-danger/20 bg-white p-3">
                              <SeverityPicker inputId={`nc-sev-${item.id}`} value={ans.severity || item.defaultSeverity || 'MAJOR'} readOnly={readOnly} onChange={(v) => handleSeverityChange(item.id, v)} />
                              <EvidenceFields
                                inputId={`nc-note-${item.id}`}
                                label="Rincian ketidaksesuaian"
                                placeholder="Tuliskan rincian ketidaksesuaian yang ditemukan..."
                                noteRequired
                                reference={ans.reference ?? ''}
                                onReference={(v) => handleReferenceChange(item.id, v)}
                                notes={ans.notes ?? ''}
                                onNotes={(v) => handleNotesChange(item.id, v)}
                                photoUrl={ans.photoUrl}
                                photoName={ans.photoName}
                                uploading={uploading}
                                readOnly={readOnly}
                                onUpload={(f) => handlePhotoUpload(item.id, f)}
                                onPreview={() => openAnswerLightbox(item.id, ans)}
                              />
                            </div>
                          )}
                        </div>
                      </Fragment>
                    )
                  })}
                </div>
                </div>
                </div>
              </Card>

              {/* Navigasi antar bagian */}
              <Card className="sticky bottom-3 z-10 flex items-center justify-between gap-3 p-3 shadow-lg sm:p-4">
                <button
                  type="button"
                  onClick={() => (safeStep === 0 ? void leaveWorkspace() : goStep(safeStep - 1))}
                  className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:bg-mist"
                >
                  <ArrowLeft className="size-4" aria-hidden />
                  {safeStep === 0 ? 'Keluar' : 'Sebelumnya'}
                </button>
                {safeStep < CHECKLIST.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => goStep(safeStep + 1)}
                    className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover"
                  >
                    Berikutnya
                    <ArrowRight className="size-4" aria-hidden />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void handleOpenPreviewCheck()}
                    className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-60"
                  >
                    {checking ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                    Preview
                    <ArrowRight className="size-4" aria-hidden />
                  </button>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}

      {screen === 'preview' && activeStation && (
        <div className="flex flex-col gap-4">
          <Card className="p-4 sm:p-5">
            <div className="flex items-start gap-3.5">
              <button
                type="button"
                onClick={() => goScreen('workspace')}
                title="Kembali ke Form Pengisian"
                aria-label="Kembali ke Form Pengisian"
                className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-ink-soft hover:bg-mist hover:text-primary"
              >
                <ArrowLeft className="size-[18px]" aria-hidden />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-primary">Preview hasil audit. Periksa dulu sebelum dikirim.</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <CodeBadge code={activeStation.code} />
                  <h2 className="min-w-0 truncate text-lg font-bold text-ink sm:text-xl">{activeStation.name}</h2>
                  <IsagoBadge show={activeStation.isIsago} />
                </div>
                <SessionMeta date={activeDate} team={activeTeam} />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <StatusBadge tone="success">Conformity {metrics.c}</StatusBadge>
              <StatusBadge tone="danger">Non-Conformity {metrics.nc}</StatusBadge>
              <StatusBadge tone="neutral">N/A {metrics.na}</StatusBadge>
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs font-semibold text-ink-soft">Skor</span>
                <ScoreBar score={metrics.c + metrics.nc > 0 ? metrics.score : null} />
              </div>
            </div>
          </Card>

          <ProcessStepper steps={processSteps} />

          {CHECKLIST.map((cat) => (
            <Card key={cat.id} className="overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line bg-mist/60 px-4 py-2.5 sm:px-5">
                <h3 className="text-base font-bold tracking-tight text-ink">{cat.title}</h3>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-xs font-bold tabular-nums text-slate-500 ring-1 ring-slate-200">{cat.items.length} item</span>
              </div>
              <div className="divide-y divide-slate-100">
                {cat.items.map((item, itemIdx) => {
                  const ans = answers[item.id]
                  const st = ans?.status
                  const g = groupHeaderAt(cat.items, itemIdx)
                  return (
                    <Fragment key={item.id}>
                      {g && <GroupHeader title={g.title} reference={g.ref} tone={tone} />}
                      <div className={cn('flex items-start gap-3 px-4 py-3.5 sm:px-6', st === 'NC' && 'bg-danger/5')}>
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {st === 'C' && <StatusBadge tone="success">Conformity</StatusBadge>}
                            {st === 'NC' && <StatusBadge tone="danger">Non-Conformity</StatusBadge>}
                            {st === 'NA' && <StatusBadge tone="neutral">N/A</StatusBadge>}
                            {!st && <StatusBadge tone="warning">Belum diisi</StatusBadge>}
                            {item.ref && <span className="rounded-md bg-mist px-2 py-0.5 text-[11px] font-semibold text-slate-600">{item.ref}</span>}
                          </div>
                          <ItemText title={item.title} />
                          {ans?.notes && (
                            <p className="rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-ink ring-1 ring-slate-200">
                              <span className="font-semibold text-ink-soft">{st === 'NC' ? 'Rincian ketidaksesuaian: ' : 'Catatan: '}</span>
                              {ans.notes}
                            </p>
                          )}
                        </div>
                        {ans?.photoUrl && (
                          <button
                            type="button"
                            onClick={() => openAnswerLightbox(item.id, ans)}
                            title="Lihat foto"
                            aria-label="Lihat foto"
                            className="size-16 shrink-0 cursor-zoom-in overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                          >
                            <img src={ans.photoUrl} alt="Foto bukti" className="size-full object-cover" />
                          </button>
                        )}
                      </div>
                    </Fragment>
                  )
                })}
              </div>
            </Card>
          ))}
          <Card className="sticky bottom-3 z-10 flex items-center justify-between gap-3 p-3 shadow-lg sm:p-4">
            <button
              type="button"
              onClick={() => goScreen('workspace')}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-ink-soft hover:bg-mist"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Kembali
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmitError(null)
                setSubmitConfirmOpen(true)
              }}
              hidden={readOnly}
              disabled={!validation.ok}
              title={validation.ok ? undefined : 'Lengkapi seluruh isian wajib terlebih dahulu'}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              Kirim Audit
              <ArrowRight className="size-4" aria-hidden />
            </button>
          </Card>
        </div>
      )}

      <DeadlineReminderModal open={notificationModalOpen} onClose={() => setNotificationModalOpen(false)} alerts={deadlineAlerts} onOpenAlert={(code) => onRoute({ code, sessionId: null, mode: null })} />

      {/* MODAL TAMBAH AUDIT */}
      <Modal
        open={newAuditOpen}
        onClose={() => !creating && setNewAuditOpen(false)}
        title="Tambah Audit"
        description="Cabang, jadwal, dan auditor bertugas."
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={creating}
              onClick={() => setNewAuditOpen(false)}
              className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 sm:h-10"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleStartNewAudit()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-primary-hover disabled:opacity-60 sm:h-10"
            >
              {creating ? 'Membuat sesi...' : 'Buka Lembar Kerja'}
              {creating ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4 py-1">
          {newAuditError && (
            <p role="alert" className="rounded-xl border border-danger/25 bg-danger/10 px-3.5 py-2.5 text-sm font-medium text-danger">
              {newAuditError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="new-audit-branch" className="block text-xs font-semibold text-slate-600">
                Cabang Bandara
              </label>
              <select
                id="new-audit-branch"
                value={newBranchCode}
                onChange={(e) => {
                  setNewBranchCode(e.target.value)
                  setNewIsago(Boolean(stations.find((s) => s.code === e.target.value)?.branchIsago))
                }}
                className="mt-1 h-11 w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm font-bold text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              >
                <option value="">{bookableStations.length ? 'Pilih kode cabang' : `Semua cabang sudah diaudit pada ${newAuditYear}`}</option>
                {bookableStations.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className="block text-xs font-semibold text-slate-600">Metode</span>
              <div className="mt-1 grid h-11 grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                {(['On-Site', 'Online'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setNewMethod(m)}
                    aria-pressed={newMethod === m}
                    className={cn('cursor-pointer rounded-lg text-xs font-semibold transition-colors', newMethod === m ? 'bg-white text-forest shadow-sm' : 'text-slate-500 hover:text-ink')}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="new-audit-date" className="block text-xs font-semibold text-slate-600">
                Tanggal Mulai
              </label>
              <DateInput
                id="new-audit-date"
                className="mt-1"
                value={newDate}
                onChange={(v) => {
                  setNewDate(v)
                  if (v && newEndDate && newEndDate < v) setNewEndDate('')
                }}
              />
            </div>
            <div>
              <label htmlFor="new-audit-end" className="block text-xs font-semibold text-slate-600">
                Tanggal Berakhir <span className="font-normal text-slate-400">(opsional)</span>
              </label>
              <DateInput id="new-audit-end" className="mt-1" value={newEndDate} min={newDate || undefined} onChange={setNewEndDate} />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 sm:col-span-2">
              <input type="checkbox" checked={newIsago} onChange={(e) => setNewIsago(e.target.checked)} className="mt-0.5 size-4 cursor-pointer accent-primary" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-ink">Audit ISAGO</span>
                <span className="block text-[11.5px] text-slate-500">Menambahkan ceklis khusus ISAGO. Terisi otomatis untuk cabang berstatus ISAGO.</span>
              </span>
            </label>
          </div>
          <div>
            <label htmlFor="new-audit-auditor" className="block text-xs font-semibold text-slate-600">
              Tambah Auditor
            </label>
            <select
              id="new-audit-auditor"
              value={selectedAuditorDropdown}
              onChange={(e) => {
                const val = Number(e.target.value)
                if (val && !newTeam.includes(val)) setNewTeam((prev) => [...prev, val])
                setSelectedAuditorDropdown('')
              }}
              className="mt-1 h-11 w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="">Pilih auditor</option>
              {auditors
                .filter((a) => !newTeam.includes(a.id))
                .map((aud) => (
                  <option key={aud.id} value={aud.id}>
                    {aud.name}
                  </option>
                ))}
            </select>
            {newTeam.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {newTeam.map((empId) => {
                  const emp = auditors.find((a) => a.id === empId)?.name ?? `Auditor #${empId}`
                  return (
                    <span key={empId} className="inline-flex h-7 items-center gap-1 rounded-full bg-[#E4EFE0] pl-3 pr-1.5 text-xs font-semibold text-forest">
                      {emp}
                      <button type="button" onClick={() => setNewTeam((prev) => prev.filter((x) => x !== empId))} aria-label={`Hapus ${emp} dari tim`} className="flex size-5 cursor-pointer items-center justify-center rounded-full text-forest/60 hover:bg-white hover:text-danger">
                        <X className="size-3" aria-hidden />
                      </button>
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>


      <Modal
        open={submitConfirmOpen}
        onClose={() => !submitting && setSubmitConfirmOpen(false)}
        title="Kirim Hasil Audit?"
        description={
          activeStation
            ? `Hasil audit cabang ${activeStation.code} (${activeStation.name}) dengan skor ${metrics.score.toFixed(1)}% akan dikirim ke verifikator. Setelah dikirim, isian audit tidak dapat diubah lagi.`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setSubmitConfirmOpen(false)}
              className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 sm:h-10"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitAudit()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-primary-hover disabled:opacity-60 sm:h-10"
            >
              {submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              {submitting ? 'Mengirim...' : 'Kirim Audit'}
              {!submitting && <ArrowRight className="size-4" aria-hidden />}
            </button>
          </>
        }
      >
        {submitError && (
          <p role="alert" className="rounded-xl border border-danger/25 bg-danger/10 px-3.5 py-2.5 text-sm font-medium text-danger">
            {submitError}
          </p>
        )}
      </Modal>

      <Modal
        open={previewConfirmOpen}
        onClose={() => setPreviewConfirmOpen(false)}
        title="Kelengkapan Audit"
        description={validation.ok ? 'Semua isian wajib sudah lengkap.' : 'Masih ada isian wajib yang belum lengkap. Ketuk baris untuk menuju item pertamanya.'}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPreviewConfirmOpen(false)}
              className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-ink-soft hover:bg-slate-50 sm:h-10"
            >
              Kembali
            </button>
            {validation.ok ? (
              <button
                type="button"
                onClick={() => {
                  setPreviewConfirmOpen(false)
                  goScreen('preview')
                }}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white shadow-xs hover:bg-primary-hover sm:h-10"
              >
                Lanjut
                <ArrowRight className="size-4" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const first = validation.unfilled[0] ?? validation.ncNoNote[0]
                  if (first) focusItem(first.id)
                }}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl bg-danger px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-danger/90 sm:h-10"
              >
                Ke item pertama
              </button>
            )}
          </>
        }
      >
        <ul className="flex flex-col gap-2">
          {[
            { label: 'Item belum diisi', list: validation.unfilled },
            { label: 'Non-Conformity tanpa rincian', list: validation.ncNoNote },
          ].map((row) => {
            const ok = row.list.length === 0
            const body = (
              <>
                {ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                ) : (
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                )}
                <div className="min-w-0 flex-1 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-ink">{row.label}</p>
                    <span className={cn('shrink-0 text-xs font-bold', ok ? 'text-primary' : 'text-danger')}>
                      {ok ? 'Lengkap' : `${row.list.length} item`}
                    </span>
                  </div>
                  {!ok && (
                    <p className="mt-0.5 break-words text-xs text-slate-600">
                      {[...new Set(row.list.map((r) => r.code))].slice(0, 4).join(', ')}
                      {new Set(row.list.map((r) => r.code)).size > 4 ? ' dan lainnya' : ''}
                    </p>
                  )}
                </div>
              </>
            )
            const cls = cn(
              'flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5',
              ok ? 'border-primary/25 bg-primary/5' : 'border-danger/30 bg-danger/5',
            )
            return (
              <li key={row.label}>
                {ok ? (
                  <div className={cls}>{body}</div>
                ) : (
                  <button type="button" onClick={() => focusItem(row.list[0].id)} className={cn(cls, 'cursor-pointer transition-colors hover:bg-danger/10')}>
                    {body}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </Modal>

      <EditSessionModal
        station={editSessionStation}
        auditors={auditors}
        onClose={() => setEditSessionStation(null)}
        onDone={async (msg) => {
          await onChanged()
          setSubmitSuccessToast(msg)
        }}
      />
      <DeleteSessionModal
        station={deleteSessionStation}
        onClose={() => setDeleteSessionStation(null)}
        onDone={async (msg) => {
          await onChanged()
          setSubmitSuccessToast(msg)
        }}
      />
      <PhotoLightbox photo={lightboxPhoto} onClose={() => setLightboxPhoto(null)} />
    </div>
  )
}

/** Tanggal dan tim auditor di bawah judul cabang. Auditor > 2 orang: tampilkan 2 nama pertama + badge "+N lainnya". */
function SessionMeta({ date, team }: { date: string; team: string[] }) {
  const shown = team.slice(0, 2)
  const rest = team.length - shown.length
  return (
    <div className="mt-0.5 flex flex-col gap-0.5 text-xs text-ink-soft sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
      <span className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-mist px-2.5 py-1 font-semibold text-ink">
        <Calendar className="size-3.5 shrink-0 text-primary" aria-hidden />
        {date || '-'}
      </span>
      <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
        <Users className="size-3.5 shrink-0 text-primary" aria-hidden />
        <span className="text-slate-500">Auditor:</span>
        <strong className="min-w-0 font-semibold text-ink">{shown.join(', ') || '-'}</strong>
        {rest > 0 && (
          <span title={team.slice(2).join(', ')} className="inline-flex items-center rounded-full bg-[#E4EFE0] px-2 py-0.5 text-[11px] font-bold text-forest">
            +{rest} lainnya
          </span>
        )}
      </span>
    </div>
  )
}

/** Cincin progres pengisian. */
