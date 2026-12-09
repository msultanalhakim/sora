import { ChevronDown, FileDown, LoaderCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AVAILABLE_YEARS, TARGET_SCORE, dueDays, fmtLongDate, statusLabel, type DashboardData, type Photo, type Station, type YearComparison } from '@/lib/audit-data'
import type { BranchCompare } from '@/lib/export-dashboard-pdf'
import { fetchDashboard, fetchSessionList } from '@/services/audit-api'
import { PILL, PhotoLightbox } from '../shared'
import { getAuditStatusSortOrder } from '../status'
import { buildMonthlyTrend, YearComparisonPanel } from './comparison'
import { DashboardFilterPopover, effectiveYears, getDefaultFilters, yearsLabel, type DashboardFilters } from './filter-bar'
import { KpiCards, ncrCompareText, type KpiSeries, type KpiTarget, type NcrCompare } from './kpi-cards'
import { AuditInsights, CompositionDonut, FindingsDonut, FollowupGauge, NcCategories, OverdueBranches, SeverityByYear, type FollowupCounts, type InsightsData } from './side-panels'
import { StationChart, type ChartRow } from './station-chart'
import { StationDrawer } from './station-drawer'

const STATUS_MAP: Record<string, string[]> = {
  'On Progress': ['OPEN', 'IN_PROCESS'],
  Closed: ['CLOSED'],
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Sesi yang sudah dikirim dan punya tanggal: dasar seluruh perhitungan tren bulanan. */
const isCounted = (s: Station) => s.sessionId !== null && s.status !== 'DRAFT' && Boolean(s.auditDateIso)
const monthOf = (s: Station) => Number((s.auditDateIso as string).slice(5, 7)) - 1

/**
 * Dashboard bento grid satu layar penuh (1920x1080, tanpa gulir): header + filter kapsul, 4 KPI bersparkline,
 * grafik tren + donut kategori, lalu 3 widget ringkasan. Analisis lanjutan (opsional) ada di bawahnya.
 */
export function DashboardView({
  stations,
  userName,
  greeting,
  onOpenAuditDetail,
  onNavigate,
}: {
  stations: Station[]
  userName: string
  greeting: string
  onOpenAuditDetail: (code: string, sessionId?: number | null) => void
  /** Pindah ke menu lain (mis. kartu Realisasi Audit membuka Direktori Cabang) */
  onNavigate?: (view: 'directory' | 'sessions') => void
}) {
  const [filters, setFilters] = useState<DashboardFilters>(getDefaultFilters)
  const [data, setData] = useState<DashboardData | null>(null)
  // Grafik memakai sesi pada TAHUN terpilih (bukan sekadar sesi terbaru tiap cabang), sama dengan dasar perhitungan KPI
  const [yearSessions, setYearSessions] = useState<Station[]>([])
  const [prevSessions, setPrevSessions] = useState<Station[]>([])
  const [drawerCode, setDrawerCode] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<Photo | null>(null)
  const [exporting, setExporting] = useState(false)
  const [compare, setCompare] = useState<{ rows: YearComparison[]; allYears: string[]; all: YearComparison[]; branches: BranchCompare }>({ rows: [], allYears: [], all: [], branches: { years: [], rows: [] } })
  // Data keseluruhan (semua tahun) untuk panel Area Temuan & Komposisi Hasil pada analisis lanjutan
  const [overall, setOverall] = useState<DashboardData | null>(null)
  const [advOpen, setAdvOpen] = useState(false)
  const advRef = useRef<HTMLElement>(null)
  const toggleAdvanced = () => setAdvOpen((v) => !v)
  // Saat dibuka, langsung gulir ke bagian analisis lanjutan (setelah konten tampil agar posisi tepat)
  useEffect(() => {
    if (!advOpen) return
    const id = requestAnimationFrame(() => advRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    return () => cancelAnimationFrame(id)
  }, [advOpen])
  // Penyegaran otomatis: data dimuat ulang saat tab kembali aktif dan tiap 60 detik, sehingga penambahan data baru langsung tampil
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => document.visibilityState === 'visible' && setTick((t) => t + 1)
    const id = window.setInterval(bump, 60_000)
    document.addEventListener('visibilitychange', bump)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', bump)
    }
  }, [])

  // Tahun terpilih (bisa lebih dari satu). primaryYear = tahun terbaru, dasar garis tren & pembanding tahun sebelumnya
  const years = useMemo(() => effectiveYears(filters), [filters])
  const yearsKey = years.join(',')
  const primaryYear = years[0] ?? String(new Date().getFullYear())
  const yearText = yearsLabel(filters)
  /** "tahun 2026" / "tahun 2026, 2025" / "semua tahun" untuk deskripsi panel */
  const yearPhrase = yearText === 'semua tahun' ? yearText : `tahun ${yearText}`
  const allYearsSelected = filters.years.length === 0 || filters.years.length >= AVAILABLE_YEARS.length

  // Wilayah dipetakan ke kode cabang agar API (yang menerima daftar cabang) tidak perlu diubah
  const effectiveStations = useMemo(() => {
    if (filters.region === 'Semua') return filters.stations
    const inRegion = stations.filter((s) => s.region === filters.region).map((s) => s.code)
    const eff = filters.stations.length ? filters.stations.filter((c) => inRegion.includes(c)) : inRegion
    return eff.length ? eff : ['__none__']
  }, [filters.region, filters.stations, stations])
  const effKey = effectiveStations.join(',')

  useEffect(() => {
    let active = true
    // Cabang & status ikut dikirim agar KPI, kategori temuan, dan tren sejalan dengan grafik
    fetchDashboard(years, effectiveStations, filters.status, filters.category)
      .then((d) => active && setData(d))
      .catch(() => active && setData(null))
    fetchDashboard([...AVAILABLE_YEARS], effectiveStations, filters.status)
      .then((d) => active && setOverall(d))
      .catch(() => active && setOverall(null))
    // Sesi dari semua tahun terpilih (terbaru dulu) digabung untuk grafik dan sparkline
    Promise.all(years.map((y) => fetchSessionList(y)))
      .then((lists) => active && setYearSessions(lists.flat()))
      .catch(() => active && setYearSessions([]))
    fetchSessionList(String(Number(primaryYear) - 1))
      .then((list) => active && setPrevSessions(list))
      .catch(() => active && setPrevSessions([]))
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearsKey, effKey, filters.status, filters.category, stations, tick])

  const passes = (s: Station) =>
    (effectiveStations.length === 0 || effectiveStations.includes(s.code)) && (filters.status === 'Semua' || (STATUS_MAP[filters.status] ?? []).includes(s.status))

  const now = new Date()
  const monthPrefix = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
  const todayIso = `${monthPrefix}-${pad(now.getDate())}`

  const chartStations = useMemo<ChartRow[]>(
    () =>
      yearSessions
        .filter((s) => s.sessionId !== null && s.status !== 'DRAFT' && s.score !== null && years.includes(s.year))
        // Daftar sudah terurut terbaru dulu: ambil sesi terbaru (bukan draft) tiap cabang pada tahun tsb
        .filter((s, i, arr) => arr.findIndex((x) => x.code === s.code) === i)
        .filter(passes)
        .map((s) => ({ code: s.code, name: s.name, station: s, status: s.status, c: s.c, nc: s.nc, na: s.na, score: s.score ?? 0 }))
        .sort((a, b) => getAuditStatusSortOrder(a.status) - getAuditStatusSortOrder(b.status) || a.score - b.score),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [yearsKey, filters.status, effKey, yearSessions],
  )

  const trend = useMemo(
    () => buildMonthlyTrend(yearSessions.filter(passes).filter((s) => s.year === primaryYear), prevSessions.filter(passes)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [yearSessions, prevSessions, effKey, filters.status],
  )

  // NCR (Major + Minor) yang belum selesai; Observasi tidak dihitung
  const openNcr = useMemo(() => chartStations.reduce((n, r) => n + (r.station.majorOpen ?? 0) + (r.station.minorOpen ?? 0), 0), [chartStations])

  // Dropdown cabang hanya berisi cabang yang pernah punya sesi audit
  const auditedCodes = useMemo(() => stations.filter((s) => s.sessionId !== null).map((s) => s.code), [stations])

  // ---- Seri sparkline & indikator tren KPI (dihitung dari daftar sesi, tanpa menyentuh API) ----
  const series = useMemo<KpiSeries>(() => {
    const cur = yearSessions.filter(passes).filter(isCounted).filter((s) => s.year === primaryYear)
    const perMonth = <T,>(pick: (list: Station[]) => T) => Array.from({ length: 12 }, (_, m) => pick(cur.filter((s) => monthOf(s) === m)))
    const lastMonth = cur.reduce((mx, s) => Math.max(mx, monthOf(s)), -1)
    let running = 0
    const sum = (list: Station[], f: (s: Station) => number) => list.reduce((n, s) => n + f(s), 0)
    return {
      score: trend.map((t) => t.current),
      nc: perMonth((l) => (l.length ? sum(l, (s) => s.majorCount + s.minorCount) : null)),
      critical: perMonth((l) => (l.length ? sum(l, (s) => (s.majorOpen ?? 0) + (s.minorOpen ?? 0)) : null)),
      audits: perMonth((l) => l.length).map((n, m) => {
        running += n
        return m <= lastMonth ? running : null
      }),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearSessions, trend, effKey, filters.status, primaryYear])

  // ---- Status tindak lanjut (gauge): dihitung server untuk NCR Major + Minor, sudah mengikuti kategori terpilih ----
  const followupCounts = useMemo<FollowupCounts>(() => data?.followup ?? { done: 0, review: 0, overdue: 0, process: 0 }, [data])

  // ---- Pembanding Total Temuan (NCR) dengan tahun sebelumnya ----
  const ncrCompare = useMemo<NcrCompare>(() => {
    if (allYearsSelected) return { kind: 'all' }
    if (years.length > 1) return { kind: 'multi' }
    const prevYear = String(Number(primaryYear) - 1)
    const firstYear = Math.min(...AVAILABLE_YEARS.map(Number))
    if (Number(primaryYear) <= firstYear) return { kind: 'first' }
    const prevNcr = data?.kpi.prevNcr
    if (prevNcr === null || prevNcr === undefined || !data) return { kind: 'missing', prevYear }
    return { kind: 'diff', delta: data.kpi.major + data.kpi.minor - prevNcr, prevYear }
  }, [allYearsSelected, years.length, primaryYear, data])

  // ---- Wawasan Audit ----
  const insights = useMemo<InsightsData>(() => {
    // Terlambat = pernah terlambat (penanda database) atau saat ini ada NCR lewat tenggat
    const overdueNow = (r: ChartRow) => [r.station.nearestMajorDue, r.station.nearestMinorDue].some((l) => {
      const d = dueDays(l)
      return d !== null && d < 0
    })
    const isLate = (r: ChartRow) => Boolean(r.station.wasLate) || overdueNow(r)
    // Terbaik: tepat waktu & tidak di bawah target. Bila tak ada, cabang tepat waktu yang di bawah target tetap boleh.
    const onTime = chartStations.filter((r) => !isLate(r))
    const reachedTarget = onTime.filter((r) => r.score >= TARGET_SCORE)
    const pool = reachedTarget.length ? reachedTarget : onTime
    const best = [...pool].sort((a, b) => b.score - a.score || a.code.localeCompare(b.code))[0]
    // Terburuk: terlambat dengan skor paling rendah
    const worst = chartStations.filter(isLate).sort((a, b) => a.score - b.score || a.code.localeCompare(b.code))[0]
    const topCat = [...(data?.categories ?? [])].sort((a, b) => b.major + b.minor - (a.major + a.minor))[0]
    const next = yearSessions
      .filter(passes)
      .filter((s) => s.sessionId !== null && Boolean(s.auditDateIso))
      .map((s) => ({ s, start: s.auditDateIso as string, end: s.auditEndDateIso && s.auditEndDateIso >= (s.auditDateIso as string) ? s.auditEndDateIso : (s.auditDateIso as string) }))
      .filter((e) => e.end >= todayIso)
      .sort((a, b) => a.start.localeCompare(b.start))[0]
    return {
      bestBranch: best ? { code: best.code, name: best.name, score: best.score, belowTarget: best.score < TARGET_SCORE } : null,
      worstBranch: worst ? { code: worst.code, name: worst.name, score: worst.score, overdueNow: overdueNow(worst) } : null,
      topCategory: topCat ? { name: topCat.name, count: topCat.major + topCat.minor } : null,
      nextAudit: next ? { code: next.s.code, name: next.s.name, startLabel: fmtLongDate(next.start) } : null,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartStations, data, yearSessions, effKey, filters.status, todayIso])

  function handleKpi(target: KpiTarget) {
    if (target === 'critical') return onNavigate?.('sessions')
    onNavigate?.('directory')
  }

  async function handleExport() {
    if (!data || exporting) return
    setExporting(true)
    try {
      const { exportDashboardPdf } = await import('@/lib/export-dashboard-pdf')
      await exportDashboardPdf({
        year: yearText,
        selectedStations: effectiveStations,
        status: filters.status,
        category: filters.category,
        data,
        overall,
        series,
        ncrNote: ncrCompareText(ncrCompare),
        openNcr,
        insights,
        comparison: compare.rows,
        allYears: compare.allYears,
        allComparison: compare.all,
        branchCompare: compare.branches,
        rows: chartStations.map((r) => ({ code: r.code, name: r.name, statusText: statusLabel(r.station), c: r.c, nc: r.nc, na: r.na, score: r.score, dateIso: r.station.auditDateIso ?? '', sessionId: r.station.sessionId ?? 0 })),
      })
    } catch (err) {
      console.error('Gagal membuat PDF dashboard', err)
      window.alert('PDF dashboard gagal dibuat. Silakan coba lagi.')
    } finally {
      setExporting(false)
    }
  }

  const drawerStation = drawerCode ? chartStations.find((r) => r.code === drawerCode)?.station : undefined
  const firstName = userName.trim().split(/\s+/)[0] || userName

  return (
    <div className="-mt-3 flex flex-col gap-6 lg:-mt-5">
      {/* Satu layar penuh di desktop: header, filter, 4 KPI, lalu dua baris widget berbagi sisa tinggi */}
      <div className="flex flex-col gap-5 xl:grid xl:h-[calc(100dvh-8.5rem)] xl:min-h-[780px] xl:grid-rows-[auto_auto_minmax(0,1.12fr)_minmax(0,1fr)]">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold leading-tight tracking-tight text-slate-900">
              {greeting}, {firstName}
            </h2>
            <p className="mt-1 text-xs text-slate-500">Ringkasan hasil audit {yearPhrase}.</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <DashboardFilterPopover filters={filters} onChange={setFilters} branchOptions={auditedCodes} categoryOptions={(data?.categories ?? []).map((c) => c.name)} />
            <button type="button" onClick={handleExport} disabled={!data || exporting} title="Unduh dashboard sebagai PDF (sesuai filter aktif)" className={`${PILL} h-9 cursor-pointer px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-60`}>
              {exporting ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <FileDown className="size-3.5 text-[#4A7440]" aria-hidden />}
              {exporting ? 'Membuat PDF...' : 'Export PDF'}
            </button>
          </div>
        </div>

        <KpiCards kpi={data?.kpi} openNcr={openNcr} compare={ncrCompare} series={series} onSelect={handleKpi} />

        <div className="grid min-h-[310px] grid-cols-1 gap-4 xl:min-h-0 xl:grid-cols-12">
          <div className="min-h-[360px] xl:col-span-7 xl:min-h-0">
            <StationChart data={chartStations} yearText={yearPhrase} onSelectStation={setDrawerCode} nationalAvg={data?.kpi.score ?? null} />
          </div>
          <div className="min-h-[300px] xl:col-span-5 xl:min-h-0">
            <FindingsDonut categories={data?.categories ?? []} category={filters.category} year={yearPhrase} onPick={(c) => setFilters((f) => ({ ...f, category: f.category === c ? 'Semua' : c }))} />
          </div>
        </div>

        <div className="grid min-h-[280px] grid-cols-1 gap-4 xl:min-h-0 xl:grid-cols-12">
          <div className="min-h-[280px] xl:col-span-4 xl:min-h-0">
            <OverdueBranches branches={data?.openBranches ?? []} category={filters.category} onSelect={setDrawerCode} onViewAll={() => onNavigate?.('directory')} />
          </div>
          <div className="min-h-[280px] xl:col-span-4 xl:min-h-0">
            <FollowupGauge counts={followupCounts} category={filters.category} />
          </div>
          <div className="min-h-[280px] xl:col-span-4 xl:min-h-0">
            <AuditInsights data={insights} />
          </div>
        </div>
      </div>

      {/* Di bawah layar pertama (opsional): perbandingan antar tahun menjadi sumber tampilan "Tahunan" dan lampiran PDF */}
      <section ref={advRef} aria-labelledby="adv-title" className="flex scroll-mt-4 flex-col gap-4">
        <button
          type="button"
          onClick={toggleAdvanced}
          aria-expanded={advOpen}
          aria-controls="adv-content"
          className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl pt-1 text-left"
        >
          <h2 id="adv-title" className="text-sm font-bold text-ink">
            Analisis lanjutan
          </h2>
          <span aria-hidden className="h-px flex-1 border-t border-dotted border-slate-300" />
          <span className="hidden text-xs text-slate-500 sm:inline">Perbandingan antar tahun, area temuan, dan komposisi hasil</span>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-ink-soft transition-colors group-hover:border-slate-300 group-hover:bg-slate-50">
            {advOpen ? 'Tutup' : 'Tampilkan'}
            <ChevronDown className={`size-3.5 transition-transform ${advOpen ? 'rotate-180' : ''}`} aria-hidden />
          </span>
        </button>
        {/* Tetap dirender (hanya disembunyikan) agar data perbandingan tahun untuk tampilan "Tahunan" dan PDF tetap tersedia */}
        <div id="adv-content" hidden={!advOpen} className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3">
          <div className="flex lg:col-span-3 [&>*]:w-full">
            <YearComparisonPanel year={primaryYear} stations={effectiveStations} onSelectionData={(rows, allYears, all, branches) => setCompare({ rows, allYears, all, branches })} />
          </div>
          <div className="flex">
            <NcCategories categories={overall?.categories ?? []} />
          </div>
          <div className="flex">
            <CompositionDonut c={overall?.kpi.c ?? 0} nc={overall?.kpi.nc ?? 0} na={overall?.kpi.na ?? 0} />
          </div>
          <div className="flex">
            <SeverityByYear rows={compare.all} allYears={compare.allYears} fallback={{ year: primaryYear, major: data?.kpi.major ?? 0, minor: data?.kpi.minor ?? 0, obs: data?.kpi.obs ?? 0 }} />
          </div>
        </div>
      </section>

      <StationDrawer
        station={drawerStation}
        onClose={() => setDrawerCode(null)}
        onOpenPhoto={setLightbox}
        onOpenAuditDetail={(code) => {
          setDrawerCode(null)
          onOpenAuditDetail(code, drawerStation?.sessionId)
        }}
      />
      <PhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </div>
  )
}
