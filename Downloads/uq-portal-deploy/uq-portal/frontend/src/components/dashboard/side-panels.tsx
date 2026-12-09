import { CalendarClock, ChevronRight, CircleCheck, Crown, ScanSearch, TimerOff } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DashboardData, YearComparison } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import { AMBER, ROSE, SAGE, Card, CardHeader, CodeBadge, getComplianceHex } from '../shared'

const SEV = { major: ROSE, minor: AMBER, obs: '#94A3B8' }

/* ------------------------------------------------------------------------------------------ */
/*  Cabang Overdue: cabang dengan NCR (Major/Minor) lewat tenggat, ikut fokus kategori donut   */
/* ------------------------------------------------------------------------------------------ */

type OpenBranch = NonNullable<DashboardData['openBranches']>[number]

/** Selisih hari kalender dari hari ini ke YYYY-MM-DD (negatif = lewat); null bila tidak ada. */
function daysTo(iso: string | null): number | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null
  if (!m) return null
  const now = new Date()
  return Math.round((Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000)
}

function DueBadge({ days }: { days: number | null }) {
  if (days === null) return <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">Belum berjalan</span>
  if (days < 0) return <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">Terlambat {-days} hari</span>
  if (days <= 14) return <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">{days} hari lagi</span>
  return <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">{days} hari lagi</span>
}

/** Widget kiri baris 3: 5 cabang teratas yang punya NCR melewati tenggat (overdue), dengan badge peringkat, tenggat, dan skor. */
export function OverdueBranches({ branches, category, onSelect, onViewAll }: { branches: OpenBranch[]; category: string; onSelect: (code: string) => void; onViewAll: () => void }) {
  // Hanya cabang yang benar-benar overdue; urutan dari server: paling banyak NCR terlambat dulu
  const overdueList = branches.filter((b) => b.overdue > 0)
  const top = overdueList.slice(0, 5)
  return (
    <Card className="flex h-full min-h-0 flex-col">
      <CardHeader
        title="Cabang Overdue"
        description={overdueList.length ? `${overdueList.length} cabang punya NCR lewat tenggat${category !== 'Semua' ? `, ${category}` : ''}` : 'NCR Major dan Minor lewat tenggat'}
        action={
          <button type="button" onClick={onViewAll} className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded-full px-3 text-xs font-semibold text-[#3B6132] ring-1 ring-sage/60 transition-colors hover:bg-[#E4EFE0]">
            Lihat Semua
            <ChevronRight className="size-3.5" aria-hidden />
          </button>
        }
      />
      {top.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-6 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-[#E4EFE0] text-[#4A7440]">
            <CircleCheck className="size-5" aria-hidden />
          </span>
          <p className="text-sm font-semibold text-ink">Tidak ada cabang overdue</p>
          <p className="text-xs text-slate-500">Tidak ada NCR Major/Minor yang melewati tenggat.</p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 px-2.5 pb-3 pt-1">
          {top.map((b, i) => (
            <li key={b.code}>
              <button
                type="button"
                onClick={() => onSelect(b.code)}
                aria-label={`Lihat detail ${b.code}, ${b.overdue} NCR terlambat`}
                className="flex w-full cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-[#E4EFE0]/70"
              >
                <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', i === 0 ? 'bg-rose-100 text-rose-700' : i === 1 ? 'bg-amber-100 text-amber-800' : 'bg-[#E4EFE0] text-[#3B6132]')}>{i + 1}</span>
                <CodeBadge code={b.code} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold leading-tight text-ink">{b.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <DueBadge days={daysTo(b.nextDue)} />
                    <span className="tabular-nums">{b.overdue} NCR terlambat</span>
                  </span>
                </span>
                {b.score !== null && (
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-extrabold tabular-nums" style={{ color: getComplianceHex(b.score) }}>
                      {b.score.toFixed(1)}%
                    </span>
                    <span className="block text-[10px] font-medium text-slate-400">skor</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/* ------------------------------------------------------------------------------------------ */
/*  Donut distribusi temuan per kategori (atau per tingkat bila satu kategori dipilih)         */
/* ------------------------------------------------------------------------------------------ */

const CAT_COLORS = ['#4A7440', '#96bf8a', '#E0A93B', '#E8896A', '#B7C4B3']

/** Jumlah NCR sebuah kategori: hanya Major + Minor (Observasi tidak dihitung sebagai temuan). */
export const ncrOf = (c: { major: number; minor: number }) => c.major + c.minor

export function FindingsDonut({ categories, category, year, onPick }: { categories: DashboardData['categories']; category: string; year: string; onPick: (category: string) => void }) {
  const ranked = [...categories].sort((a, b) => ncrOf(b) - ncrOf(a))
  const slices = ranked.map((c, i) => ({ name: c.name, value: ncrOf(c), color: CAT_COLORS[i % CAT_COLORS.length] })).filter((r) => r.value > 0)
  const picked = category === 'Semua' ? undefined : categories.find((c) => c.name === category)
  const pickedIndex = picked ? slices.findIndex((r) => r.name === picked.name) : -1
  // Irisan yang disorot: yang sedang di-hover, atau yang dipilih (klik) bila tidak ada hover
  const [hover, setHover] = useState<number | null>(null)
  const focusIndex = hover ?? (pickedIndex >= 0 ? pickedIndex : null)
  const total = slices.reduce((n, r) => n + r.value, 0)
  const top = ranked[0]

  return (
    // relative + z-index: tooltip donut tampil paling depan, menimpa kartu di sekitarnya
    <Card className="relative z-10 flex h-full min-h-0 flex-col hover:z-30">
      <CardHeader title="Distribusi Kategori Temuan" description={`5 kategori dengan temuan terbanyak, ${year}`} />
      {total === 0 ? (
        <p className="flex flex-1 items-center justify-center px-4 py-8 text-center text-sm text-slate-500">Tidak ada temuan pada filter ini.</p>
      ) : (
        <div className="flex min-h-0 flex-1 items-center gap-5 px-5 py-1">
          <div className="relative aspect-square h-full max-h-[200px] min-h-[140px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="60%"
                  outerRadius="92%"
                  paddingAngle={2}
                  cornerRadius={6}
                  stroke="none"
                  isAnimationActive={false}
                  className="cursor-pointer outline-none"
                  onMouseEnter={(_: unknown, i: number) => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onClick={(d: { name?: string }) => d?.name && onPick(d.name)}
                >
                  {/* Scale up/down + fade berjalan pelan (800 ms) lewat transisi CSS, dari titik tengah donut */}
                  {slices.map((r, i) => (
                    <Cell
                      key={r.name}
                      fill={r.color}
                      style={{
                        transformBox: 'view-box',
                        transformOrigin: '50% 50%',
                        transform: focusIndex === i ? 'scale(1.07)' : 'scale(1)',
                        opacity: focusIndex === null || focusIndex === i ? 1 : 0.4,
                        transition: 'transform 800ms cubic-bezier(0.4, 0, 0.2, 1), opacity 800ms ease-in-out',
                      }}
                    />
                  ))}
                </Pie>
                <Tooltip allowEscapeViewBox={{ x: true, y: true }} wrapperStyle={{ zIndex: 1000, pointerEvents: 'none', transition: 'transform 600ms ease-out, opacity 400ms ease-in-out' }}
                  animationDuration={500}
                  animationEasing="ease-in-out" formatter={(v, n) => [`${v} NCR`, String(n)]} contentStyle={{ borderRadius: 12, border: '1px solid #E5ECE3', boxShadow: '0 8px 24px -6px rgba(27,36,25,0.18)', fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-extrabold tabular-nums text-ink">{picked ? ncrOf(picked) : total}</span>
              <span className="text-[10px] font-semibold text-slate-500">Total Temuan</span>
            </div>
          </div>
          <ul className="flex min-w-0 flex-1 flex-col gap-2 text-[13px]">
            {slices.map((r) => (
              <li key={r.name}>
                <button
                  type="button"
                  onClick={() => onPick(r.name)}
                  aria-pressed={picked?.name === r.name}
                  title={`Fokus ke kategori ${r.name}`}
                  className={cn('flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-[#E4EFE0]/70', picked?.name === r.name && 'bg-[#E4EFE0]', picked && picked.name !== r.name && 'opacity-60')}
                >
                  <span className="inline-flex min-w-0 items-center gap-2 text-ink-soft">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                    <span className="truncate" title={r.name}>{r.name}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-ink">
                    {Math.round((r.value / total) * 100)}%
                    <span className="ml-1.5 text-[11px] font-medium text-slate-400">{r.value}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* Banner sorotan lembut di dasar kartu */}
      <div className="mx-4 mb-4 mt-2 flex items-center gap-3 rounded-2xl bg-[#F1F7EF] px-3.5 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#E4EFE0] text-[#4A7440]">
          <Crown className="size-4" aria-hidden />
        </span>
        <p className="min-w-0 text-xs leading-snug text-ink-soft">
          {picked ? (
            <>
              <span className="font-bold text-ink">{picked.name}</span> punya {ncrOf(picked)} NCR: {picked.major} Major, {picked.minor} Minor. Klik lagi untuk melepas fokus.
            </>
          ) : top ? (
            <>
              <span className="font-bold text-ink">Kategori teratas</span>: {top.name} adalah yang paling sering muncul ({ncrOf(top)} NCR).
            </>
          ) : (
            'Belum ada kategori temuan untuk ditampilkan.'
          )}
        </p>
      </div>
    </Card>
  )
}

/* ------------------------------------------------------------------------------------------ */
/*  Gauge semi-lingkaran status tindak lanjut                                                  */
/* ------------------------------------------------------------------------------------------ */

export interface FollowupCounts {
  done: number
  review: number
  process: number
  overdue: number
}

export function FollowupGauge({ counts, category }: { counts: FollowupCounts; category: string }) {
  const total = counts.done + counts.review + counts.process + counts.overdue
  const rows = [
    { key: 'done', label: 'Selesai', value: counts.done, color: '#4A7440', soft: 'bg-[#E4EFE0]' },
    { key: 'review', label: 'Menunggu Verifikasi', value: counts.review, color: '#E0A93B', soft: 'bg-amber-50' },
    { key: 'process', label: 'Dalam Proses', value: counts.process, color: '#96bf8a', soft: 'bg-[#F1F7EF]' },
    { key: 'overdue', label: 'Terlambat', value: counts.overdue, color: '#F43F5E', soft: 'bg-rose-50' },
  ]
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0)
  const donePct = pct(counts.done)
  return (
    <Card className="flex h-full min-h-0 flex-col">
      <CardHeader title="Status Tindak Lanjut" description={category === 'Semua' ? 'NCR Major dan Minor, sesuai filter' : `NCR Major dan Minor, ${category}`} />
      <div className="relative mx-auto mt-1 h-[118px] w-full max-w-[260px] shrink-0">
        {total === 0 ? (
          <p className="flex h-full items-center justify-center text-center text-sm text-slate-500">Belum ada temuan.</p>
        ) : (
          <>
            <ResponsiveContainer width="100%" height="200%">
              <PieChart>
                <Pie data={rows.filter((r) => r.value > 0)} dataKey="value" startAngle={180} endAngle={0} cx="50%" cy="50%" innerRadius="68%" outerRadius="100%" paddingAngle={2} cornerRadius={6} stroke="none" isAnimationActive={false}>
                  {rows.filter((r) => r.value > 0).map((r) => (
                    <Cell key={r.key} fill={r.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center">
              <span className="text-2xl font-extrabold leading-none tabular-nums text-ink">{donePct}%</span>
              <span className="mt-0.5 text-[10px] font-semibold text-slate-500">Selesai dari {total} NCR</span>
            </div>
          </>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-2 px-4 pb-4 pt-3 xl:grid-cols-4">
        {rows.map((r) => (
          <li key={r.key} className={cn('flex min-w-0 flex-col items-center rounded-2xl px-1.5 py-2 text-center', r.soft)}>
            <span className="text-sm font-extrabold tabular-nums" style={{ color: r.color }}>
              {pct(r.value)}%
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-ink">{r.value}</span>
            <span className="w-full truncate text-[10px] font-medium text-slate-500" title={r.label}>{r.label}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/* ------------------------------------------------------------------------------------------ */
/*  Audit Insights: 4 metrik kunci + banner ringkasan                                          */
/* ------------------------------------------------------------------------------------------ */

export interface InsightsData {
  /** Cabang terbaik: tepat waktu menyelesaikan NCR, diutamakan yang skornya tidak di bawah target */
  bestBranch: { code: string; name: string; score: number; belowTarget: boolean } | null
  /** Cabang terburuk: terlambat menyelesaikan NCR dengan skor paling rendah */
  worstBranch: { code: string; name: string; score: number; overdueNow: boolean } | null
  topCategory: { name: string; count: number } | null
  /** Audit terdekat: tanggal mulai, sudah berformat "20 November 2026" */
  nextAudit: { code: string; name: string; startLabel: string } | null
}

function InsightTile({ icon: Icon, label, value, sub, tint }: { icon: typeof Crown; label: string; value: string; sub: string; tint: string }) {
  return (
    <div className="flex min-w-0 flex-col justify-center gap-1 rounded-2xl bg-[#F7F9F6] px-3.5 py-2.5">
      <span className="flex items-center gap-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', tint)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className="truncate text-[11px] font-medium text-slate-500">{label}</span>
      </span>
      <span className="truncate text-[15px] font-extrabold leading-tight text-ink" title={value}>{value}</span>
      <span className="truncate text-[11px] text-slate-500" title={sub}>{sub}</span>
    </div>
  )
}

export function AuditInsights({ data }: { data: InsightsData }) {
  const { bestBranch: best, worstBranch: worst } = data
  return (
    <Card className="flex h-full min-h-0 flex-col">
      <CardHeader title="Ringkasan Audit" description="Sesuai filter aktif" />
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-2.5 px-4 pb-4 pt-2">
        <InsightTile
          icon={Crown}
          tint="bg-[#E4EFE0] text-[#4A7440]"
          label="Cabang Terbaik"
          value={best ? `${best.code}, ${best.score.toFixed(1)}%` : '-'}
          sub={best ? best.name : 'Belum ada cabang yang tepat waktu'}
        />
        <InsightTile
          icon={TimerOff}
          tint="bg-rose-100/80 text-rose-600"
          label="Cabang Terburuk"
          value={worst ? `${worst.code}, ${worst.score.toFixed(1)}%` : '-'}
          sub={worst ? worst.name : 'Tidak ada cabang yang terlambat'}
        />
        <InsightTile icon={ScanSearch} tint="bg-amber-100/80 text-amber-700" label="Temuan Paling Sering" value={data.topCategory?.name ?? '-'} sub={data.topCategory ? `${data.topCategory.count} NCR` : 'Belum ada temuan'} />
        <InsightTile icon={CalendarClock} tint="bg-[#E4EFE0] text-[#4A7440]" label="Audit Terdekat" value={data.nextAudit ? data.nextAudit.startLabel : '-'} sub={data.nextAudit ? `${data.nextAudit.code}, ${data.nextAudit.name}` : 'Belum ada jadwal'} />
      </div>
    </Card>
  )
}

/* ------------------------------------------------------------------------------------------ */
/*  Analisis lanjutan                                                                          */
/* ------------------------------------------------------------------------------------------ */

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      <span className="size-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden />
      {label}
    </span>
  )
}

/** Area dengan temuan terbanyak: batang bertumpuk Major/Minor/Observasi dengan angka rinci langsung pada batang. */
export function NcCategories({ categories: all }: { categories: DashboardData['categories'] }) {
  const categories = [...all].sort((a, b) => b.major + b.minor - (a.major + a.minor)).filter((c) => c.major + c.minor > 0).slice(0, 5)
  const ncr = (c: { major: number; minor: number }) => c.major + c.minor
  const max = Math.max(...categories.map(ncr), 1)
  const segments = [
    { key: 'major', label: 'Major', color: SEV.major },
    { key: 'minor', label: 'Minor', color: SEV.minor },
  ] as const
  return (
    <Card className="flex h-full w-full flex-col">
      <CardHeader
        title="Area dengan Temuan Terbanyak"
        description="5 area dengan NCR Major dan Minor tertinggi"
        action={
          <div className="flex flex-wrap items-center gap-3">
            <LegendDot color={SEV.major} label="Major" />
            <LegendDot color={SEV.minor} label="Minor" />
          </div>
        }
      />
      <ol className="flex flex-1 flex-col justify-center gap-4 p-5">
        {categories.length === 0 && <li className="py-6 text-center text-sm text-slate-500">Tidak ada temuan pada filter ini.</li>}
        {categories.map((c, i) => (
          <li key={c.name} className="group relative flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-3 text-[13px]">
              <span className="min-w-0 font-medium leading-snug text-ink">
                <span className="mr-1.5 font-semibold text-slate-400">{i + 1}.</span>
                {c.name}
              </span>
              <span className="min-w-[2.25rem] shrink-0 rounded-md bg-[#F1F7EF] px-1.5 py-0.5 text-center text-xs font-bold tabular-nums text-forest">{ncr(c)}</span>
            </div>
            <div className="flex h-2 w-full cursor-default overflow-hidden rounded-full bg-[#E4EFE0] transition-shadow group-hover:shadow-[0_0_0_3px_rgba(150,191,138,0.35)]" role="img" aria-label={`${c.name}: ${c.major} Major, ${c.minor} Minor`}>
              <div className="flex h-full" style={{ width: `${(ncr(c) / max) * 100}%` }}>
                {segments.map((sg) => (c[sg.key] > 0 ? <div key={sg.key} style={{ flex: c[sg.key], backgroundColor: sg.color }} /> : null))}
              </div>
            </div>
            {/* Tooltip bertema: muncul saat hover/fokus, bukan hitam */}
            <div role="tooltip" className="pointer-events-none absolute right-0 top-0 z-30 w-44 -translate-y-[calc(100%-0.25rem)] rounded-xl border border-[#E4EFE0] bg-white p-3 opacity-0 shadow-[0_8px_24px_rgba(45,79,40,0.14)] transition-opacity duration-150 group-hover:opacity-100">
              <p className="mb-1.5 truncate text-xs font-bold text-forest">{c.name}</p>
              <ul className="flex flex-col gap-1">
                {segments.map((sg) => (
                  <li key={sg.key} className="flex items-center justify-between text-xs text-ink-soft">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ backgroundColor: sg.color }} aria-hidden />
                      {sg.label}
                    </span>
                    <span className="font-bold tabular-nums text-ink">{c[sg.key]}</span>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}

/** Komposisi hasil pemeriksaan: Conformity, Non-Conformity, N/A. */
export function CompositionDonut({ c, nc, na }: { c: number; nc: number; na: number }) {
  const total = c + nc + na
  const rows = [
    { name: 'Conformity', value: c, color: SAGE.brand },
    { name: 'Non-Conformity', value: nc, color: ROSE },
    { name: 'N/A', value: na, color: '#94A3B8' },
  ]
  return (
    <Card className="flex h-full w-full flex-col">
      <CardHeader title="Komposisi Hasil" description="Seluruh item yang diperiksa" />
      {total === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-slate-500">Belum ada data.</p>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-5">
          <div className="relative size-36 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={rows} dataKey="value" innerRadius={48} outerRadius={68} paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {rows.map((r) => (
                    <Cell key={r.name} fill={r.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-extrabold tabular-nums text-ink">{total}</span>
              <span className="text-[10px] font-semibold text-slate-500">item</span>
            </div>
          </div>
          <ul className="flex w-full flex-col gap-3 text-[13px]">
            {rows.map((r) => (
              <li key={r.name} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-2 text-ink-soft">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                    <span className="truncate">{r.name}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-ink">
                    {r.value} <span className="text-xs font-medium text-slate-400">({Math.round((r.value / total) * 100)}%)</span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4EFE0]">
                  <div className="h-full rounded-full" style={{ width: `${(r.value / total) * 100}%`, backgroundColor: r.color }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

/** Tooltip batang Temuan per Tingkat: menampilkan tahun (bukan nama tingkat) beserta jumlahnya. */
function YearTip({ active, payload }: { active?: boolean; payload?: { name?: string | number; value?: number; color?: string; fill?: string; payload?: { year?: string } }[] }) {
  if (!active || !payload?.length) return null
  const p = payload[0]
  return (
    <div className="rounded-xl border border-[#E4EFE0] bg-white px-3 py-2 shadow-[0_8px_24px_rgba(45,79,40,0.14)]">
      <p className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
        <span className="size-2 rounded-full" style={{ backgroundColor: p.fill ?? p.color }} aria-hidden />
        {p.name}, {p.payload?.year}
      </p>
      <p className="mt-0.5 text-lg font-extrabold tabular-nums text-forest">{p.value}</p>
    </div>
  )
}

/** Temuan per tingkat: sumbu X = tahun, tiap tahun punya batang Major, Minor, dan Observasi. */
export function SeverityByYear({ rows = [], fallback }: { rows?: YearComparison[]; allYears?: string[]; fallback: { year: string; major: number; minor: number; obs: number } }) {
  const withData = rows.filter((r) => r.audits > 0).sort((a, b) => Number(a.year) - Number(b.year)).slice(-6)
  const data = (withData.length ? withData : [{ ...fallback }]).map((r) => ({ year: r.year, Major: r.major, Minor: r.minor, Observasi: r.obs }))
  const total = data.reduce((n, r) => n + r.Major + r.Minor + r.Observasi, 0)
  return (
    <Card className="flex h-full w-full flex-col">
      <CardHeader
        title="Temuan per Tingkat"
        description="Major, Minor, dan Observasi tiap tahun"
        action={
          <div className="flex flex-wrap items-center gap-3">
            <LegendDot color={SEV.major} label="Major" />
            <LegendDot color={SEV.minor} label="Minor" />
            <LegendDot color={SEV.obs} label="Observasi" />
          </div>
        }
      />
      {total === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-slate-500">Belum ada temuan.</p>
      ) : (
        <div className="min-h-[240px] flex-1 p-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: -12 }} barGap={0} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="#E5ECE3" strokeDasharray="3 3" />
              <XAxis dataKey="year" tick={{ fontSize: 12, fill: '#4B5A49' }} axisLine={{ stroke: '#E5ECE3' }} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#7E8C7B' }} axisLine={false} tickLine={false} />
              {/* shared=false: tooltip hanya muncul saat kursor tepat di batang */}
              <Tooltip shared={false} content={<YearTip />} cursor={false} />
              <Bar dataKey="Major" name="Major" fill={SEV.major} radius={[2, 2, 0, 0]} maxBarSize={36} isAnimationActive={false} label={{ position: 'top', fontSize: 11, fill: '#2D4F28', fontWeight: 700 }} />
              <Bar dataKey="Minor" name="Minor" fill={SEV.minor} radius={[2, 2, 0, 0]} maxBarSize={36} isAnimationActive={false} label={{ position: 'top', fontSize: 11, fill: '#2D4F28', fontWeight: 700 }} />
              <Bar dataKey="Observasi" name="Observasi" fill={SEV.obs} radius={[2, 2, 0, 0]} maxBarSize={36} isAnimationActive={false} label={{ position: 'top', fontSize: 11, fill: '#2D4F28', fontWeight: 700 }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}
