import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AVAILABLE_YEARS, TARGET_SCORE, type Station, type YearComparison } from '@/lib/audit-data'
import { yearColor } from '@/lib/year-colors'
import { cn } from '@/lib/utils'
import type { BranchCompare } from '@/lib/export-dashboard-pdf'
import { fetchComparison, fetchSessionList } from '@/services/audit-api'
import { Card, CardHeader, ColumnsPill, SAGE } from '../shared'

const AXIS = { fontSize: 11, fill: '#667563' }
const GRID = '#E5ECE3'
const TOOLTIP = { borderRadius: 12, border: '1px solid #E5ECE3', backgroundColor: '#FFFFFF', color: '#1B2419', boxShadow: '0 8px 24px -6px rgba(27,36,25,0.18)', fontSize: 12 }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

/* ------------------------------------------------------------------------------------------ */
/*  Tren bulanan: rata-rata skor audit yang dilaksanakan tiap bulan (dari daftar sesi)         */
/* ------------------------------------------------------------------------------------------ */

export interface TrendPoint {
  month: string
  current: number | null
  previous: number | null
  /** Jumlah audit yang dihitung pada bulan tersebut (tahun terpilih) */
  audits: number
}

function averageByMonth(list: Station[]) {
  const sum = Array<number>(12).fill(0)
  const n = Array<number>(12).fill(0)
  for (const s of list) {
    if (s.sessionId === null || s.status === 'DRAFT' || s.score === null || !s.auditDateIso) continue
    const m = Number(s.auditDateIso.slice(5, 7)) - 1
    if (m < 0 || m > 11) continue
    sum[m] += s.score
    n[m] += 1
  }
  return { avg: sum.map((v, i) => (n[i] ? Math.round((v / n[i]) * 10) / 10 : null)), n }
}

export function buildMonthlyTrend(current: Station[], previous: Station[]): TrendPoint[] {
  const cur = averageByMonth(current)
  const prev = averageByMonth(previous)
  return MONTHS.map((month, i) => ({ month, current: cur.avg[i], previous: prev.avg[i], audits: cur.n[i] }))
}

/**
 * Mengembalikan elemen grafik langsung (bukan komponen pembungkus) karena ResponsiveContainer milik StationChart
 * menyuntikkan ukuran ke child-nya secara langsung.
 */
export function renderMonthlyTrend(trend: TrendPoint[], year: string) {
  const values = trend.flatMap((t) => [t.current, t.previous]).filter((v): v is number => v !== null)
  const min = values.length ? Math.min(...values) : 60
  const yMin = min < 60 ? Math.max(0, Math.floor(min / 10) * 10 - 10) : 60
  return (
    <AreaChart data={trend} margin={{ top: 16, right: 16, left: -14, bottom: 0 }}>
      <defs>
        <linearGradient id="gTrend" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={SAGE.brand} stopOpacity={0.5} />
          <stop offset="70%" stopColor={SAGE.brand} stopOpacity={0.1} />
          <stop offset="100%" stopColor="#E0A93B" stopOpacity={0.03} />
        </linearGradient>
      </defs>
      <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
      <XAxis dataKey="month" tick={AXIS} axisLine={false} tickLine={false} />
      <YAxis domain={[yMin, 100]} tick={AXIS} axisLine={false} tickLine={false} unit="%" />
      <Tooltip contentStyle={TOOLTIP} formatter={(v, name) => [v == null ? '-' : `${v}%`, name === 'current' ? year : String(Number(year) - 1)]} labelFormatter={(l) => `Bulan ${l}`} />
      <ReferenceLine y={TARGET_SCORE} stroke="#E0A93B" strokeDasharray="5 4" label={{ value: `Target ${TARGET_SCORE}%`, position: 'insideTopRight', fontSize: 10, fill: '#92400E' }} />
      {/* Tahun lalu = aksen hangat putus-putus; tahun terpilih = spline sage berarsir gradien */}
      <Area type="monotone" dataKey="previous" name="previous" stroke="#E0A93B" strokeWidth={2} strokeDasharray="4 3" fill="none" dot={false} connectNulls isAnimationActive={false} />
      <Area type="monotone" dataKey="current" name="current" stroke={SAGE.brand} strokeWidth={2.75} fill="url(#gTrend)" dot={{ r: 3.5, fill: '#fff', stroke: SAGE.brand, strokeWidth: 2 }} activeDot={{ r: 5.5, fill: SAGE.dark, stroke: '#fff', strokeWidth: 2 }} connectNulls isAnimationActive={false} />
    </AreaChart>
  )
}

/** Tooltip perbandingan: kode + nama cabang, skor tiap tahun, dan selisih tahun terbaru terhadap tahun terlama. */
function BranchTip({ active, payload, years, colors }: { active?: boolean; payload?: { payload?: Record<string, string | number | null> }[]; years: string[]; colors: Record<string, string> }) {
  if (!active || !payload?.length || !payload[0].payload) return null
  const row = payload[0].payload
  const vals = years.map((y) => ({ y, v: typeof row[y] === 'number' ? (row[y] as number) : null }))
  const first = vals.find((x) => x.v !== null)
  const last = [...vals].reverse().find((x) => x.v !== null)
  const diff = first && last && first.y !== last.y ? Math.round(((last.v as number) - (first.v as number)) * 10) / 10 : null
  return (
    <div className="min-w-[190px] rounded-xl border border-[#E4EFE0] bg-white p-3 shadow-[0_10px_28px_-8px_rgba(45,79,40,0.22)]">
      <p className="text-xs font-extrabold text-forest">{String(row.code)}</p>
      <p className="mb-2 max-w-[220px] truncate text-[11px] text-slate-500">{String(row.name)}</p>
      <ul className="flex flex-col gap-1.5">
        {vals.map(({ y, v }) => (
          <li key={y} className="flex items-center justify-between gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink-soft">
              <span className="size-2 rounded-full" style={{ backgroundColor: colors[y] }} aria-hidden />
              {y}
            </span>
            <span className="font-bold tabular-nums text-ink">{v === null ? '-' : `${v.toFixed(1)}%`}</span>
          </li>
        ))}
      </ul>
      {diff !== null && (
        <p className={cn('mt-2 border-t border-slate-100 pt-2 text-[11px] font-bold tabular-nums', diff > 0 ? 'text-[#3F7A38]' : diff < 0 ? 'text-rose-600' : 'text-slate-500')}>
          {first!.y} ke {last!.y}: {diff > 0 ? '+' : ''}
          {diff} poin
        </p>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------------------------------ */
/*  Perbandingan antar tahun (analisis lanjutan)                                               */
/* ------------------------------------------------------------------------------------------ */

/**
 * Pengguna mencentang tahun lewat dropdown multi-pilih (tanpa batas tetap). Satu kolom penuh berisi grouped bar chart:
 * tiap cabang punya batang berdampingan, satu per tahun terpilih, berwarna kontras. Data tahun terpilih tetap dikirim
 * ke dashboard (untuk tab "Tahunan" dan ekspor PDF).
 */
const MAX_YEARS = 3

export function YearComparisonPanel({
  year,
  stations,
  onSelectionData,
}: {
  year: string
  stations: string[]
  /** Dipanggil dengan data tahun yang sedang dicentang (urut lama ke baru), dipakai untuk ekspor PDF. */
  onSelectionData?: (rows: YearComparison[], allYears: string[], allRows: YearComparison[], branches: BranchCompare) => void
}) {
  const yearsKey = AVAILABLE_YEARS.join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const years = useMemo(() => [...AVAILABLE_YEARS].sort((a, b) => Number(b) - Number(a)), [yearsKey])
  const [all, setAll] = useState<YearComparison[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  // Skor per cabang per tahun: { tahun: { kode: skor } }, dimuat sesuai kebutuhan
  const [perBranch, setPerBranch] = useState<Record<string, Record<string, { name: string; score: number }>>>({})
  const touched = useRef(false)
  const stationKey = stations.join(',')

  // Ambil semua tahun sekali per filter cabang; mencentang/menghapus tahun tidak memanggil server lagi
  useEffect(() => {
    let active = true
    setFailed(false)
    fetchComparison(years, stations)
      .then((d) => active && setAll(d))
      .catch(() => {
        if (!active) return
        setAll(null)
        setFailed(true)
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stationKey, years])

  const hasData = (y: string) => (all?.find((r) => r.year === y)?.audits ?? 0) > 0

  // Pilihan awal: tahun yang dipilih di filter + tahun sebelumnya. Berubah lagi hanya bila filter tahun diganti.
  useEffect(() => {
    touched.current = false
  }, [year])
  useEffect(() => {
    if (!all || touched.current) return
    // Maksimal 3 tahun: tahun filter dan dua tahun sebelumnya yang punya data (atau 3 tahun terbaru bila kosong)
    const withData = years.filter((y) => all.find((r) => r.year === y)?.audits)
    const wanted = withData.filter((y) => Number(y) <= Number(year)).slice(0, MAX_YEARS)
    const fallback = withData.slice(0, MAX_YEARS)
    setSelected(wanted.length ? wanted : fallback)
  }, [all, year, years])

  // Muat skor tiap cabang untuk tahun yang dicentang (sesi terbaru non-draft per cabang)
  useEffect(() => {
    let active = true
    const missing = selected.filter((y) => !perBranch[y])
    missing.forEach((y) => {
      fetchSessionList(y)
        .then((list) => {
          if (!active) return
          const map: Record<string, { name: string; score: number }> = {}
          list.forEach((s) => {
            if (s.sessionId !== null && s.status !== 'DRAFT' && s.score !== null && !map[s.code]) map[s.code] = { name: s.name, score: s.score }
          })
          setPerBranch((cur) => ({ ...cur, [y]: map }))
        })
        .catch(() => active && setPerBranch((cur) => ({ ...cur, [y]: {} })))
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  const rows = useMemo(
    () =>
      selected
        .map((y) => all?.find((r) => r.year === y))
        .filter((r): r is YearComparison => Boolean(r && r.audits > 0))
        .sort((a, b) => Number(a.year) - Number(b.year)),
    [all, selected],
  )

  const shownYears = rows.map((r) => r.year)
  const branchData = useMemo(() => {
    const codes = new Set<string>()
    shownYears.forEach((y) => Object.keys(perBranch[y] ?? {}).forEach((c) => codes.add(c)))
    return [...codes]
      .filter((c) => stations.length === 0 || stations.includes(c))
      .map((code) => {
        const row: Record<string, string | number | null> = { code, name: shownYears.map((y) => perBranch[y]?.[code]?.name).find(Boolean) ?? code }
        shownYears.forEach((y) => (row[y] = perBranch[y]?.[code]?.score ?? null))
        return row
      })
      // Urut dari skor tahun terbaru tertinggi ke terendah agar polanya terbaca sebagai peringkat
      .sort((a, b) => {
        const k = shownYears[shownYears.length - 1]
        const av = typeof a[k] === 'number' ? (a[k] as number) : -1
        const bv = typeof b[k] === 'number' ? (b[k] as number) : -1
        return bv - av || String(a.code).localeCompare(String(b.code))
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perBranch, shownYears.join(','), stationKey])
  const loadingBranches = shownYears.some((y) => !perBranch[y])
  useEffect(() => {
    onSelectionData?.(rows, years, all ?? [], {
      years: shownYears,
      rows: branchData.map((b) => ({ code: String(b.code), name: String(b.name), values: Object.fromEntries(shownYears.map((y) => [y, typeof b[y] === 'number' ? (b[y] as number) : null])) })),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, all, branchData])
  const colorMap = useMemo(() => Object.fromEntries(shownYears.map((y) => [y, yearColor(y, years)])) as Record<string, string>, [shownYears.join(','), years])
  // Sumbu dipotong bila semua skor tinggi agar selisih antar tahun terlihat; tetap dimulai dari 0 bila ada skor rendah
  const lowest = branchData.reduce((mn, b) => shownYears.reduce((m2, y) => (typeof b[y] === 'number' ? Math.min(m2, b[y] as number) : m2), mn), 100)
  const yMin = lowest < 60 ? 0 : 50
  const yTicks = yMin === 0 ? [0, 25, 50, 75, 100] : [50, 60, 70, 80, 90, 100]

  const newest = rows[rows.length - 1]
  const oldest = rows[0]
  const diff = rows.length >= 2 && newest.score !== null && oldest.score !== null ? Math.round((newest.score - oldest.score) * 10) / 10 : null
  // Lebar minimum agar batang ganda tetap terbaca bila cabang banyak; kontainer menggulir ke samping
  const minWidth = Math.max(640, branchData.length * (shownYears.length * 13 + 30))

  return (
    <Card className="flex flex-col">
      <CardHeader
        title="Perbandingan Antar Tahun"
        description="Skor kepatuhan tiap cabang, diurutkan dari skor tahun terbaru tertinggi"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ColumnsPill
              label="Tahun (maks. 3)"
              columns={years.map((y) => ({ key: y, label: hasData(y) ? y : `${y} (belum ada data)` }))}
              visible={selected}
              onChange={(v) => {
                touched.current = true
                // Batas 3 tahun: bila melebihi, tahun yang dicentang paling awal dilepas
                const added = v.filter((y) => !selected.includes(y))
                const kept = selected.filter((y) => v.includes(y))
                const room = Math.max(MAX_YEARS - added.length, 0)
                setSelected([...(room ? kept.slice(Math.max(kept.length - room, 0)) : []), ...added].slice(-MAX_YEARS))
              }}
            />
            {diff !== null && (
              <span className={cn('inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold tabular-nums', diff > 0 ? 'bg-[#E4EFE0] text-[#2D4F28]' : diff < 0 ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500')}>
                {diff > 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : diff < 0 ? <ArrowDownRight className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
                {newest.year} vs {oldest.year}: {diff > 0 ? '+' : ''}
                {diff} poin
              </span>
            )}
          </div>
        }
      />

      {failed ? (
        <p className="px-4 py-8 text-center text-sm text-rose-700">Data perbandingan gagal dimuat.</p>
      ) : !all ? (
        <p className="px-4 py-8 text-center text-sm text-slate-500">Memuat...</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-slate-500">Belum ada data audit untuk dibandingkan.</p>
      ) : (
        <div className="px-5 pb-5 pt-2">
          {/* Legenda berbentuk kapsul: tahun + rata-rata skor cabang yang tampil */}
          <ul className="mb-4 flex flex-wrap items-center gap-2" aria-label="Legenda tahun">
            {rows.map((r) => {
              const vals = branchData.map((b) => b[r.year]).filter((v): v is number => typeof v === 'number')
              const avg = vals.length ? vals.reduce((n, v) => n + v, 0) / vals.length : null
              return (
                <li key={r.year} className="inline-flex items-center gap-2 rounded-full bg-[#F7F9F6] px-3 py-1 text-xs font-semibold text-ink-soft ring-1 ring-slate-200/70">
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: yearColor(r.year, years) }} aria-hidden />
                  {r.year}
                  {avg !== null && <span className="font-bold tabular-nums text-ink">{avg.toFixed(1)}%</span>}
                </li>
              )
            })}
            <li className="ml-auto inline-flex items-center gap-2 text-[11px] font-medium text-slate-500">
              <span className="h-0 w-5 border-t-2 border-dashed border-[#E0A93B]" aria-hidden />
              Target {TARGET_SCORE}%
            </li>
          </ul>
          <div className="scrollbar-thin overflow-x-auto pb-1">
            <div className="h-[300px]" style={{ minWidth }}>
              {branchData.length === 0 ? (
                <p className="flex h-full items-center justify-center text-sm text-slate-500">{loadingBranches ? 'Memuat skor cabang...' : 'Belum ada skor cabang pada tahun terpilih.'}</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={branchData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }} barGap={0} barCategoryGap="26%">
                    <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="2 5" />
                    <XAxis dataKey="code" tick={{ ...AXIS, fontSize: 10.5, fontWeight: 600 }} axisLine={{ stroke: GRID }} tickLine={false} interval={0} tickMargin={8} />
                    <YAxis domain={[yMin, 100]} ticks={yTicks} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v) => `${v}%`} width={44} />
                    <Tooltip cursor={{ fill: SAGE.tint, radius: 10 }} content={<BranchTip years={shownYears} colors={colorMap} />} wrapperStyle={{ zIndex: 50, outline: 'none' }} />
                    <ReferenceLine y={TARGET_SCORE} stroke="#E0A93B" strokeWidth={1.5} strokeDasharray="6 5" ifOverflow="extendDomain" />
                    {rows.map((r) => (
                      <Bar key={r.year} dataKey={r.year} name={r.year} fill={colorMap[r.year]} maxBarSize={13} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}
