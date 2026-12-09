import {
  ArrowLeft,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Eye,
  Globe,
  MapPin,
  MonitorSmartphone,
  PencilLine,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  AVAILABLE_YEARS,
  REGIONS,
  dueDays,
  statusLabel,
  type OperationalStatus,
  type Region,
  type Station,
} from '@/lib/audit-data'
import { fetchBranchHistory, updateBranch } from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { downloadCsv } from '@/lib/csv'
import { Card, CodeBadge, ColumnsPill, FilterPopover, InlineSelect, MiniProgress, RowCheck, ScoreBar, SearchPill, StatusBadge, SortTh, TableToolbar } from '../shared'
import { AuditStatusBadge, IsagoBadge } from '../status'
import { Modal } from '../ui'

interface AuditHistoryEntry {
  year: string
  auditDate: string
  method: 'On-Site' | 'Online'
  auditors: string[]
  c: number
  nc: number
  na: number
  score: number
  status: Station['status']
}

type DirSortKey = 'code' | 'name' | 'region' | 'status' | 'score'
type DirTab = 'all' | 'verify' | 'progress' | 'done' | 'late'

const COLUMNS = [
  { key: 'region', label: 'Wilayah' },
  { key: 'status', label: 'Status audit' },
  { key: 'score', label: 'Skor' },
  { key: 'followup', label: 'Tindak lanjut' },
]
const AUDIT_STATUS: Record<string, Station['status'][]> = {
  Draft: ['DRAFT'],
  'On Progress': ['OPEN', 'IN_PROCESS'],
  Closed: ['CLOSED'],
  'Belum Diaudit': ['NOT_AUDITED'],
}
/** Urutan status audit: Draft, Open, Closed, lalu Tidak Dijadwalkan */
const STATUS_RANK: Record<Station['status'], number> = { DRAFT: 0, OPEN: 1, IN_PROCESS: 1, CLOSED: 2, NOT_AUDITED: 3 }

const isLate = (s: Station) => [s.nearestMajorDue, s.nearestMinorDue, s.nearestObsDue].some((l) => (dueDays(l) ?? 0) < 0)
const matchTab = (s: Station, t: DirTab) =>
  t === 'all' || (t === 'verify' && (s.pendingReview ?? 0) > 0) || (t === 'progress' && (s.status === 'OPEN' || s.status === 'IN_PROCESS')) || (t === 'done' && s.status === 'CLOSED') || (t === 'late' && isLate(s))

export function DirectoryView({
  stations,
  isAdmin,
  onChanged,
  selectedStation,
  onSelectStation,
  onOpenAuditDetail,
}: {
  stations: Station[]
  isAdmin: boolean
  onChanged: () => Promise<void>
  selectedStation: string | null
  onSelectStation: (code: string | null) => void
  onOpenAuditDetail: (code: string) => void
}) {
  const [query, setQuery] = useState('')
  const [region, setRegion] = useState('Semua')
  const [branchYearFilter, setBranchYearFilter] = useState('Semua')
  // tab = filter Status Tindak Lanjut (Semua / Perlu Verifikasi / Melewati Tenggat)
  const [tab, setTab] = useState<DirTab>('all')
  const [auditStatus, setAuditStatus] = useState('Semua')
  const [period, setPeriod] = useState('Semua')
  const [visibleCols, setVisibleCols] = useState<string[]>(COLUMNS.map((c) => c.key))
  const [picked, setPicked] = useState<string[]>([])
  const [sortField, setSortField] = useState<DirSortKey>('status')
  const [sortAsc, setSortAsc] = useState<boolean>(true)
  
  // State Pagination (10 data per halaman)
  const [currentPage, setCurrentPage] = useState<number>(1)
  const pageSize = 10

  const [history, setHistory] = useState<AuditHistoryEntry[]>([])
  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [draftRegion, setDraftRegion] = useState<Region>(REGIONS[0])
  const [draftClass, setDraftClass] = useState<number>(1)
  const [draftOpStatus, setDraftOpStatus] = useState<OperationalStatus>('Aktif')
  const [draftInterval, setDraftInterval] = useState<'auto' | '1' | '2' | '3'>('auto')
  const [error, setError] = useState<string | null>(null)


  useEffect(() => {
    if (!selectedStation) return setHistory([])
    let active = true
    fetchBranchHistory(selectedStation)
      .then((rows) => active && setHistory(rows))
      .catch(() => active && setHistory([]))
    return () => {
      active = false
    }
  }, [selectedStation])

  function openEditModal(s: Station) {
    setEditingCode(s.code)
    setDraftRegion(s.region)
    setDraftClass(s.branchClass || 1)
    setDraftOpStatus(s.operationalStatus)
    setDraftInterval(s.auditIntervalCustom && s.auditIntervalYears ? (String(s.auditIntervalYears) as '1' | '2' | '3') : 'auto')
  }

  function handleSaveBranchMeta() {
    if (!editingCode) return
    const code = editingCode
    setEditingCode(null)
    void (async () => {
      try {
        await updateBranch(code, {
          region: draftRegion,
          branch_class: draftClass,
          audit_interval_years: draftInterval === 'auto' ? null : Number(draftInterval),
          operational_status: draftOpStatus,
        })
        await onChanged()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Gagal menyimpan perubahan')
      }
    })()
  }

  function handleSort(field: DirSortKey) {
    if (sortField === field) {
      setSortAsc((prev) => !prev)
    } else {
      setSortField(field)
      setSortAsc(field !== 'score') // skor: pertama kali tertinggi dulu
    }
    setCurrentPage(1)
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return stations
      .filter((s) => {
        const matchQ = !q || s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
        const matchRegion = region === 'Semua' || s.region === region
        const matchStatus = auditStatus === 'Semua' || (AUDIT_STATUS[auditStatus] ?? []).includes(s.status)
        const matchPeriod = period === 'Semua' || s.year === period
        return matchQ && matchRegion && matchStatus && matchPeriod && matchTab(s, tab)
      })
      .sort((a, b) => {
        if (sortField === 'score') {
          // Cabang tanpa skor selalu di bawah, apa pun arah urutnya
          const sa = typeof a.score === 'number' ? a.score : null
          const sb = typeof b.score === 'number' ? b.score : null
          if (sa === null || sb === null) return sa === sb ? (a.code < b.code ? -1 : 1) : sa === null ? 1 : -1
          if (sa !== sb) return sortAsc ? sa - sb : sb - sa
          return a.code < b.code ? -1 : a.code > b.code ? 1 : 0
        }
        const valA = sortField === 'status' ? STATUS_RANK[a.status] : a[sortField]
        const valB = sortField === 'status' ? STATUS_RANK[b.status] : b[sortField]
        if (valA < valB) return sortAsc ? -1 : 1
        if (valA > valB) return sortAsc ? 1 : -1
        return a.code < b.code ? -1 : a.code > b.code ? 1 : 0
      })
  }, [stations, query, region, tab, auditStatus, period, sortField, sortAsc])

  // Jumlah per tab mengikuti pencarian & wilayah (bukan tab), supaya angka di tab selalu menjawab "ada berapa?"
  const tabCount = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = stations.filter((s) => (!q || s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)) && (region === 'Semua' || s.region === region))
    const n = (t: DirTab) => base.filter((s) => matchTab(s, t)).length
    return { all: n('all'), verify: n('verify'), progress: n('progress'), done: n('done'), late: n('late') }
  }, [stations, query, region])

  // Logika Pagination Cabang (10 data per halaman)
  const totalPages = Math.ceil(filtered.length / pageSize) || 1
  const paginatedBranches = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, currentPage])

  const rawSelected = selectedStation ? stations.find((s) => s.code === selectedStation) : undefined
  const currentBranch = rawSelected

  // =========================================================================
  // TAMPILAN DETAIL CABANG
  // =========================================================================
  if (currentBranch) {
    const filteredHistory = branchYearFilter === 'Semua' ? history : history.filter((h) => h.year === branchYearFilter)
    return (
      <div className="flex flex-col gap-5">
        {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2.5 text-sm text-danger">{error}</p>}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSelectStation(null)}
              title="Kembali ke Direktori Cabang"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-ink-soft transition-colors hover:bg-mist/50 hover:text-primary"
            >
              <ArrowLeft className="size-4" aria-hidden />
            </button>
            <ol className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <li>
                <button
                  type="button"
                  onClick={() => onSelectStation(null)}
                  className="cursor-pointer font-medium text-slate-500 hover:text-primary"
                >
                  Direktori Cabang
                </button>
              </li>
              <li aria-hidden>
                <ChevronRight className="size-3.5 text-slate-400" />
              </li>
              <li className="font-semibold text-ink">
                {currentBranch.code} ({currentBranch.name})
              </li>
            </ol>
          </div>
          {isAdmin && (
          <button
            type="button"
            onClick={() => openEditModal(currentBranch)}
            title="Kelola profil cabang" aria-label="Kelola profil cabang"
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            <PencilLine className="size-4" aria-hidden />
          </button>
          )}
        </nav>
        <section className="overflow-hidden rounded-3xl border border-slate-200/60 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
          <div className="flex flex-col gap-5 bg-gradient-to-br from-[#F1F7EF] via-white to-white p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-[#E4EFE0] font-mono text-lg font-bold tracking-wide text-[#2D4F28]">{currentBranch.code}</div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="min-w-0 truncate text-xl font-bold tracking-tight text-ink">{currentBranch.name}</h2>
                  <IsagoBadge show={currentBranch.isIsago} />
                  <StatusBadge tone={currentBranch.operationalStatus === 'Aktif' ? 'success' : currentBranch.operationalStatus === 'Pemeliharaan' ? 'orange' : 'neutral'}>
                    {currentBranch.operationalStatus}
                  </StatusBadge>
                </div>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-soft">
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="size-3.5 text-[#4A7440]" aria-hidden />
                    {currentBranch.region}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="size-3.5 text-[#4A7440]" aria-hidden />
                    Kelas {currentBranch.branchClass}
                  </span>
                  {currentBranch.auditIntervalYears ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-[#4A7440]" aria-hidden />
                      Siklus audit {currentBranch.auditIntervalYears} tahun
                    </span>
                  ) : null}
                </p>
              </div>
            </div>
          </div>
          <dl className="grid grid-cols-2 divide-x divide-y divide-slate-100 border-t border-slate-100 sm:grid-cols-4 sm:divide-y-0">
            {[
              { label: 'Skor terakhir', value: currentBranch.score !== null && currentBranch.score !== undefined ? <ScoreBar score={currentBranch.score} /> : <span className="text-slate-400">-</span> },
              { label: 'Total audit', value: <span className="tabular-nums">{history.length}</span> },
              { label: 'Tindak lanjut', value: <span className="tabular-nums">{currentBranch.ncDone}<span className="text-slate-400">/{currentBranch.ncTotal}</span></span> },
              { label: 'Perlu verifikasi', value: <span className={cn('tabular-nums', (currentBranch.pendingReview ?? 0) > 0 && 'text-amber-800')}>{currentBranch.pendingReview ?? 0}</span> },
            ].map((it) => (
              <div key={it.label} className="px-6 py-4">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{it.label}</dt>
                <dd className="mt-1 text-base font-bold text-ink">{it.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 px-1 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <ClipboardList className="size-[18px] text-[#4A7440]" aria-hidden />
              <h3 className="text-[15px] font-bold tracking-tight text-ink">Riwayat & Proses Audit</h3>
              <span className="rounded-full bg-[#E4EFE0] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-forest">{filteredHistory.length}</span>
            </div>
            <div className="w-full sm:w-52">
              <InlineSelect
                id="branch-history-year"
                label="Tahun"
                value={branchYearFilter}
                onChange={setBranchYearFilter}
                options={[{ value: 'Semua', label: 'Semua Tahun' }, ...AVAILABLE_YEARS.map((y) => ({ value: y, label: y }))]}
              />
            </div>
          </div>
          {filteredHistory.length === 0 ? (
            <Card className="rounded-3xl px-6 py-12 text-center text-sm font-medium text-slate-500">Data tidak tersedia</Card>
          ) : (
            <ol className="ml-2 flex flex-col border-l border-[#CFE0CA]">
              {filteredHistory.map((h, i) => {
                const tot = h.c + h.nc + h.na
                return (
                  <li key={`${h.year}-${h.auditDate}-${i}`} className="relative pb-4 pl-7 last:pb-0">
                    <span className="absolute -left-[6px] top-6 size-[11px] rounded-full bg-[#96bf8a] ring-4 ring-[#F7F9F6]" aria-hidden />
                    <Card className="rounded-2xl p-5 transition-shadow hover:shadow-[0_6px_20px_rgba(45,79,40,0.08)]">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h4 className="text-[15px] font-bold tracking-tight text-ink">Periode {h.year}</h4>
                          <AuditStatusBadge station={{ ...currentBranch, status: h.status }} />
                        </div>
                        <div className="flex items-center gap-3">
                          <ScoreBar score={h.score} />
                          <button
                            type="button"
                            onClick={() => onOpenAuditDetail(currentBranch.code)}
                            title={`Lihat detail audit ${h.year}`}
                            aria-label={`Lihat detail audit ${h.year}`}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[#4A7440] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#3B6132]"
                          >
                            <Eye className="size-3.5" aria-hidden />
                            Detail
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-soft">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="size-3.5 text-slate-400" aria-hidden />
                          {h.auditDate}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          {h.method === 'Online' ? <MonitorSmartphone className="size-3.5 text-slate-400" aria-hidden /> : <MapPin className="size-3.5 text-slate-400" aria-hidden />}
                          {h.method}
                        </span>
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <Users className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                          <span className="truncate">{h.auditors.join(', ')}</span>
                        </span>
                      </p>
                      <div className="mt-4 flex h-1.5 w-full overflow-hidden rounded-full bg-[#E4EFE0]" role="img" aria-label={`${h.c} Conformity, ${h.nc} Non-Conformity, ${h.na} N/A`}>
                        {tot > 0 && (
                          <>
                            <div style={{ flex: h.c }} className="bg-[#4A7440]" />
                            <div style={{ flex: h.nc }} className="bg-danger" />
                            <div style={{ flex: h.na }} className="bg-slate-400" />
                          </>
                        )}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-soft">
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[#4A7440]" aria-hidden />Conformity <strong className="tabular-nums text-ink">{h.c}</strong></span>
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-danger" aria-hidden />Non-Conformity <strong className="tabular-nums text-ink">{h.nc}</strong></span>
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-slate-400" aria-hidden />N/A <strong className="tabular-nums text-ink">{h.na}</strong></span>
                      </div>
                    </Card>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
        <Modal
          open={editingCode !== null}
          onClose={() => setEditingCode(null)}
          title={`Kelola Cabang ${editingCode}`}
          description="Perbarui wilayah daerah, kelas cabang, serta status operasional cabang."
          footer={
            <>
              <button
                type="button"
                onClick={() => setEditingCode(null)}
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-mist/50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveBranchMeta}
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-xs hover:bg-primary-hover"
              >
                Simpan Perubahan
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-soft mb-1">Wilayah (Pulau)</label>
              <select
                value={draftRegion}
                onChange={(e) => setDraftRegion(e.target.value as Region)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              >
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-soft mb-1">Kelas Cabang (1 - 6)</label>
              <select
                value={draftClass}
                onChange={(e) => setDraftClass(Number(e.target.value))}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              >
                <option value={1}>Kelas 1 (Utama / 1)</option>
                <option value={2}>Kelas 2</option>
                <option value={3}>Kelas 3</option>
                <option value={4}>Kelas 4</option>
                <option value={5}>Kelas 5</option>
                <option value={6}>Kelas 6 / Representative</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-soft mb-1">Siklus Wajib Audit</label>
              <select
                value={draftInterval}
                onChange={(e) => setDraftInterval(e.target.value as 'auto' | '1' | '2' | '3')}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              >
                <option value="auto">Otomatis sesuai kelas (1-3: 1 th, 4-5: 2 th, 6: 3 th)</option>
                <option value="1">Setiap 1 tahun</option>
                <option value="2">Setiap 2 tahun</option>
                <option value="3">Setiap 3 tahun</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-soft mb-1">Status Operasional</label>
              <select
                value={draftOpStatus}
                onChange={(e) => setDraftOpStatus(e.target.value as OperationalStatus)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              >
                <option value="Aktif">Aktif</option>
                <option value="Pemeliharaan">Pemeliharaan</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </div>
          </div>
        </Modal>
      </div>
    )
  }

  // =========================================================================
  // TAMPILAN UTAMA: TABEL DIREKTORI CABANG (Pagination 10 data per halaman)
  // =========================================================================
  const show = (k: string) => visibleCols.includes(k)
  const pageCodes = paginatedBranches.map((s) => s.code)
  const allPicked = pageCodes.length > 0 && pageCodes.every((c) => picked.includes(c))
  const togglePage = () => setPicked((p) => (allPicked ? p.filter((c) => !pageCodes.includes(c)) : [...new Set([...p, ...pageCodes])]))
  const togglePick = (code: string) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]))
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setCurrentPage(1)
  }
  function exportCsv() {
    const rows = picked.length ? filtered.filter((s) => picked.includes(s.code)) : filtered
    downloadCsv('direktori-cabang.csv', [
      ['Kode', 'Nama Bandara', 'Wilayah', 'Status Audit', 'Skor (%)', 'Temuan Selesai', 'Total Temuan'],
      ...rows.map((s) => [s.code, s.name, s.region, statusLabel(s), s.score, s.ncDone, s.ncTotal]),
    ])
  }
  const colCount = 3 + COLUMNS.filter((c) => show(c.key)).length + 1

  return (
    <div className="flex flex-col gap-5">
      <TableToolbar
        search={<SearchPill id="station-search" value={query} onChange={(v) => resetPage(setQuery)(v)} placeholder="Cari kode atau nama cabang..." />}
        onExport={exportCsv}
        exportLabel={picked.length ? `Unduh ${picked.length} baris terpilih (CSV)` : 'Unduh semua baris terfilter (CSV)'}
      >
        <FilterPopover
          activeCount={[region !== 'Semua', auditStatus !== 'Semua', tab !== 'all', period !== 'Semua'].filter(Boolean).length}
          onReset={() => {
            setRegion('Semua')
            setTab('all')
            setAuditStatus('Semua')
            setPeriod('Semua')
            setCurrentPage(1)
          }}
        >
          <InlineSelect id="dir-region" label="Wilayah" value={region} onChange={resetPage(setRegion)} className="w-full" options={[{ value: 'Semua', label: 'Semua Pulau' }, ...REGIONS.map((r) => ({ value: r, label: r }))]} />
          <InlineSelect id="dir-status" label="Status Audit" value={auditStatus} onChange={resetPage(setAuditStatus)} className="w-full" options={[{ value: 'Semua', label: 'Semua' }, { value: 'Draft', label: 'Draft' }, { value: 'On Progress', label: 'Open' }, { value: 'Closed', label: 'Closed' }, { value: 'Belum Diaudit', label: 'Tidak Dijadwalkan' }]} />
          <InlineSelect
            id="dir-followup"
            label="Tindak Lanjut"
            value={tab}
            onChange={(v) => resetPage(setTab)(v as DirTab)}
            className="w-full"
            options={[
              { value: 'all', label: `Semua (${tabCount.all})` },
              { value: 'verify', label: `Perlu Verifikasi (${tabCount.verify})` },
              { value: 'late', label: `Melewati Tenggat (${tabCount.late})` },
            ]}
          />
          <InlineSelect id="dir-period" label="Periode" value={period} onChange={resetPage(setPeriod)} className="w-full" options={[{ value: 'Semua', label: 'Semua' }, ...AVAILABLE_YEARS.map((y) => ({ value: y, label: y }))]} />
          <ColumnsPill columns={COLUMNS} visible={visibleCols} onChange={setVisibleCols} />
        </FilterPopover>
      </TableToolbar>

      <Card className="overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-[15px] font-bold tracking-tight text-ink">Daftar Cabang</h2>
            <p className="mt-0.5 text-xs text-slate-500">Klik baris untuk membuka profil dan riwayat audit.{picked.length > 0 && <span className="ml-2 font-semibold text-forest">{picked.length} dipilih</span>}</p>
          </div>
          <span className="rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-bold tabular-nums text-forest">{filtered.length} cabang</span>
        </div>
        <div className="overflow-x-auto px-2">
          <table className="dtable">
            <thead>
              <tr>
                <th scope="col" className="w-10 !pr-0"><RowCheck checked={allPicked} indeterminate={!allPicked && pageCodes.some((c) => picked.includes(c))} onChange={togglePage} label="Pilih semua baris di halaman ini" /></th>
                <SortTh label="Cabang" active={sortField === 'code'} asc={sortAsc} onSort={() => handleSort('code')} />
                <SortTh label="Nama Bandara" active={sortField === 'name'} asc={sortAsc} onSort={() => handleSort('name')} />
                {show('region') && <SortTh label="Wilayah" active={sortField === 'region'} asc={sortAsc} onSort={() => handleSort('region')} className="hidden lg:table-cell" />}
                {show('status') && <SortTh label="Status audit" active={sortField === 'status'} asc={sortAsc} onSort={() => handleSort('status')} />}
                {show('score') && <SortTh label="Skor" active={sortField === 'score'} asc={sortAsc} onSort={() => handleSort('score')} className="text-right" />}
                {show('followup') && <th scope="col" className="hidden w-48 text-left md:table-cell">Tindak lanjut</th>}
                <th scope="col" className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {paginatedBranches.map((s) => {
                const pct = s.ncTotal > 0 ? (s.ncDone / s.ncTotal) * 100 : 0
                const on = picked.includes(s.code)
                return (
                  <tr
                    key={s.code}
                    data-selected={on}
                    onClick={() => {
                      setBranchYearFilter('Semua')
                      onSelectStation(s.code)
                    }}
                    className="cursor-pointer text-ink"
                  >
                    <td className="!pr-0"><RowCheck checked={on} onChange={() => togglePick(s.code)} label={`Pilih ${s.code}`} /></td>
                    <td><CodeBadge code={s.code} /></td>
                    <td className="font-semibold tracking-tight text-ink">
                      {s.name}
                      {s.isIsago && <IsagoBadge show className="ml-2 align-middle" />}
                    </td>
                    {show('region') && (
                      <td className="hidden lg:table-cell">
                        <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
                          <MapPin className="size-3 text-primary" aria-hidden />
                          {s.region}
                        </span>
                      </td>
                    )}
                    {show('status') && <td><AuditStatusBadge station={s} /></td>}
                    {show('score') && <td className="text-right"><ScoreBar score={s.score} /></td>}
                    {show('followup') && (
                      <td className="hidden md:table-cell">
                        {s.ncTotal > 0 ? (
                          <div>
                            <MiniProgress value={pct} label={`Tindak lanjut ${s.code}`} />
                            <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                              {s.ncDone}/{s.ncTotal} selesai
                              {(s.pendingReview ?? 0) > 0 && <span className="ml-1.5 font-semibold text-amber-800">{s.pendingReview} perlu verifikasi</span>}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{s.sessionId ? 'Tidak ada temuan' : '-'}</span>
                        )}
                      </td>
                    )}
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        {s.sessionId && s.status !== 'DRAFT' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenAuditDetail(s.code)
                            }}
                            className="inline-flex h-7 cursor-pointer items-center rounded-full bg-[#4A7440] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#3B6132]"
                          >
                            Buka audit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setBranchYearFilter('Semua')
                            onSelectStation(s.code)
                          }}
                          title="Lihat profil cabang"
                          aria-label={`Lihat profil cabang ${s.code}`}
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 transition-colors hover:text-primary hover:ring-sage"
                        >
                          <Eye className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {paginatedBranches.length === 0 && (
                <tr>
                  <td colSpan={colCount} className="px-6 py-10 text-center text-sm font-medium text-slate-500">
                    Tidak ada cabang yang cocok dengan filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3.5">
            <p className="text-xs text-slate-500">
              Halaman <span className="font-semibold text-ink">{currentPage}</span> dari <span className="font-semibold text-ink">{totalPages}</span>, {filtered.length} cabang
            </p>
            <div className="inline-flex items-center gap-1">
              <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-ink-soft shadow-sm ring-1 ring-slate-200/60 hover:bg-mist disabled:cursor-not-allowed disabled:opacity-40">
                <ChevronLeft className="size-3.5" aria-hidden />
                Sebelumnya
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pg) => (
                <button key={pg} type="button" onClick={() => setCurrentPage(pg)} className={cn('flex size-7 cursor-pointer items-center justify-center rounded-full text-xs font-semibold transition-colors', currentPage === pg ? 'bg-primary text-white' : 'bg-white text-ink-soft ring-1 ring-slate-200/60 hover:bg-mist')}>
                  {pg}
                </button>
              ))}
              <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-ink-soft shadow-sm ring-1 ring-slate-200/60 hover:bg-mist disabled:cursor-not-allowed disabled:opacity-40">
                Selanjutnya
                <ChevronRight className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
