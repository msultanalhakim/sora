import { ArrowDownRight, ArrowUpRight, CalendarCheck, Gauge, ShieldAlert, TriangleAlert } from 'lucide-react'
import type { ElementType, ReactNode } from 'react'
import { TARGET_SCORE, type DashboardData } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import { getComplianceHex, Sparkline } from '../shared'

/** Tujuan klik tiap kartu: kartu adalah pintu masuk ke tampilan yang relevan, bukan sekadar angka. */
export type KpiTarget = 'score' | 'findings' | 'critical' | 'coverage'

export interface KpiSeries {
  score: (number | null)[]
  nc: (number | null)[]
  /** Temuan yang belum selesai per bulan */
  critical: (number | null)[]
  audits: (number | null)[]
}

/** Pembanding Total Temuan dengan tahun sebelumnya. */
export type NcrCompare =
  | { kind: 'all' }
  | { kind: 'multi' }
  | { kind: 'first' }
  | { kind: 'missing'; prevYear: string }
  | { kind: 'diff'; delta: number; prevYear: string }

const EMPTY: DashboardData['kpi'] = { score: null, delta: null, c: 0, nc: 0, na: 0, major: 0, minor: 0, obs: 0, open: 0, process: 0, closed: 0, audited: 0, branches: 0, overdue: 0, dueSoon: 0, critical: 0, scheduled: 0, completed: 0 }

function KpiCard({
  icon: Icon,
  tint,
  label,
  hint,
  onClick,
  children,
  note,
  spark,
}: {
  icon: ElementType
  tint: string
  label: string
  hint: string
  onClick: () => void
  children: ReactNode
  note: ReactNode
  spark: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-label={`${label}. ${hint}`}
      className="group flex min-w-0 cursor-pointer flex-col justify-between gap-2 rounded-2xl border border-slate-200/50 bg-white p-4 text-left shadow-[0_2px_10px_rgba(0,0,0,0.03)] transition-shadow hover:shadow-[0_6px_20px_-6px_rgba(45,79,40,0.16)]"
    >
      <span className="flex items-center gap-2.5">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', tint)}>
          <Icon className="size-[18px]" aria-hidden />
        </span>
        <span className="min-w-0 truncate text-xs font-semibold text-slate-500">{label}</span>
      </span>
      <span className="flex items-end justify-between gap-3">
        <span className="min-w-0">
          {children}
          <span className="mt-2 flex h-4 items-center text-[11px] font-medium leading-none text-slate-500">{note}</span>
        </span>
        {spark}
      </span>
    </button>
  )
}

/** Teks polos pembanding Total Temuan (untuk PDF), sama dengan yang tampil di kartu. */
export function ncrCompareText(compare: NcrCompare): { text: string; tone: 'up' | 'down' | 'neutral' } {
  if (compare.kind === 'all') return { text: 'Semua tahun, tanpa pembanding', tone: 'neutral' }
  if (compare.kind === 'multi') return { text: 'Beberapa tahun, tanpa pembanding', tone: 'neutral' }
  if (compare.kind === 'first') return { text: 'Tahun pertama data', tone: 'neutral' }
  if (compare.kind === 'missing') return { text: `Belum ada data ${compare.prevYear}`, tone: 'neutral' }
  if (compare.delta === 0) return { text: `Sama seperti ${compare.prevYear}`, tone: 'neutral' }
  const up = compare.delta > 0
  return { text: `${up ? 'Naik' : 'Turun'} ${Math.abs(compare.delta)} dari ${compare.prevYear}`, tone: up ? 'up' : 'down' }
}

function CompareNote({ compare }: { compare: NcrCompare }) {
  if (compare.kind === 'all') return <span>Semua tahun, tanpa pembanding</span>
  if (compare.kind === 'multi') return <span>Beberapa tahun, tanpa pembanding</span>
  if (compare.kind === 'first') return <span>Tahun pertama data</span>
  if (compare.kind === 'missing') return <span>Belum ada data {compare.prevYear}</span>
  const { delta, prevYear } = compare
  if (delta === 0) return <span>Sama seperti {prevYear}</span>
  // Temuan naik = kabar buruk (merah), turun = kabar baik (hijau)
  const up = delta > 0
  const Arrow = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cn('inline-flex items-center gap-1 font-bold', up ? 'text-rose-600' : 'text-[#3F7A38]')}>
      <Arrow className="size-3.5 shrink-0" aria-hidden />
      <span>
        {up ? 'Naik' : 'Turun'} {Math.abs(delta)} dari {prevYear}
      </span>
    </span>
  )
}

export function KpiCards({
  kpi,
  openNcr,
  compare,
  series,
  onSelect,
}: {
  kpi?: DashboardData['kpi']
  /** Jumlah NCR (Major + Minor) yang belum selesai pada cabang yang tampil */
  openNcr: number
  compare: NcrCompare
  series: KpiSeries
  onSelect: (target: KpiTarget) => void
}) {
  const d = kpi ?? EMPTY
  const overdue = d.overdue ?? 0
  const dueSoon = d.dueSoon ?? 0
  const critical = d.critical ?? overdue + dueSoon
  const ncr = d.major + d.minor
  // Pembagi dinamis: total sesi audit yang terjadwal pada tahun terpilih (dari database)
  const scheduled = d.scheduled ?? 0
  const completed = d.completed ?? 0
  const realization = scheduled > 0 ? (completed / scheduled) * 100 : 0
  const big = 'block text-[28px] font-extrabold leading-none tracking-tight tabular-nums'

  return (
    <div role="group" aria-label="Ringkasan utama. Klik kartu untuk melihat rinciannya" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <KpiCard
        icon={Gauge}
        tint="bg-[#F1F7EF] text-[#4A7440]"
        label="Skor Kepatuhan Rata-rata"
        hint={`Target ${TARGET_SCORE}%. Klik untuk melihat skor tiap cabang`}
        onClick={() => onSelect('score')}
        note={`Target ${TARGET_SCORE}%`}
        spark={<Sparkline id="score" values={series.score} color="#96bf8a" />}
      >
        <span className={big} style={{ color: d.score === null ? '#7E8C7B' : getComplianceHex(d.score) }}>
          {d.score === null ? '-' : `${d.score.toFixed(1)}%`}
        </span>
      </KpiCard>

      <KpiCard
        icon={ShieldAlert}
        tint="bg-amber-50 text-amber-700"
        label="Total Temuan (NCR)"
        hint={`NCR Major dan Minor, tidak termasuk Observasi. ${openNcr} NCR belum selesai. Klik untuk membuka direktori cabang`}
        onClick={() => onSelect('findings')}
        note={
          <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
            <CompareNote compare={compare} />
            <span aria-hidden className="text-slate-300">·</span>
            <span>{openNcr} belum selesai</span>
          </span>
        }
        spark={<Sparkline id="nc" values={series.nc} color="#E0A93B" />}
      >
        <span className={cn(big, 'text-ink')}>{ncr}</span>
      </KpiCard>

      <KpiCard
        icon={TriangleAlert}
        tint="bg-rose-50 text-rose-600"
        label="Tenggat Terdekat"
        hint={`${overdue} temuan melewati tenggat dan ${dueSoon} temuan mendekati tenggat. Klik untuk membuka Sesi Audit`}
        onClick={() => onSelect('critical')}
        note={critical === 0 ? 'Semua tenggat aman' : `${overdue} terlambat · ${dueSoon} segera jatuh tempo`}
        spark={<Sparkline id="critical" values={series.critical} color="#F0707F" />}
      >
        <span className={cn(big, critical > 0 ? 'text-rose-600' : 'text-ink')}>{critical}</span>
      </KpiCard>

      <KpiCard
        icon={CalendarCheck}
        tint="bg-teal-50 text-teal-700"
        label="Realisasi Jadwal Audit"
        hint="Sesi audit yang sudah dikirim dibanding total sesi terjadwal pada tahun terpilih. Klik untuk membuka direktori cabang"
        onClick={() => onSelect('coverage')}
        note="Selesai / Total Terjadwal"
        spark={<Sparkline id="audits" values={series.audits} color="#5FB0A5" />}
      >
        <span className={cn(big, 'text-ink')}>
          {Math.round(realization)}%
          <span className="ml-1.5 text-sm font-semibold text-slate-400">
            {completed}/{scheduled}
          </span>
        </span>
      </KpiCard>
    </div>
  )
}
