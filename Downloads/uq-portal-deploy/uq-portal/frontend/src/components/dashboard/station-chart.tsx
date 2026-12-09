import { Award, Target, TrendingDown, Users } from 'lucide-react'
import { useMemo, type ElementType } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { TARGET_SCORE, statusLabel, type AuditStatus, type Station } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import { ROSE, SAGE, Card, CardHeader, getComplianceFill } from '../shared'

export interface ChartRow {
  code: string
  name: string
  station: Station
  status: AuditStatus
  c: number
  nc: number
  na: number
  score: number
}

const AXIS = { fontSize: 11, fill: '#667563' }
const GRID = '#E5ECE3'
const WARM = '#E0A93B'

/** Tooltip bersama: kartu kecil putih dengan baris label/nilai. */
export function TipBox({ title, subtitle, rows }: { title: string; subtitle?: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-xl border border-slate-200/60 bg-white px-3 py-2 text-xs shadow-[0_8px_24px_-6px_rgba(27,36,25,0.2)]">
      <p className="font-bold text-ink">{title}</p>
      {subtitle && <p className="mb-1 text-[11px] text-slate-500">{subtitle}</p>}
      <ul className="mt-1 flex flex-col gap-0.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              {r.color && <span className="size-2 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />}
              {r.label}
            </span>
            <span className="font-bold tabular-nums text-ink">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function StatBox({ icon: Icon, label, value, tone }: { icon: ElementType; label: string; value: string; tone: 'sage' | 'amber' | 'teal' | 'rose' }) {
  const tint = { sage: 'bg-[#E4EFE0] text-[#4A7440]', amber: 'bg-amber-100/80 text-amber-700', teal: 'bg-teal-100/70 text-teal-700', rose: 'bg-rose-100/80 text-rose-600' }[tone]
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-[#F7F9F6] px-3 py-2">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-xl', tint)}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[11px] font-medium leading-tight text-slate-500">{label}</span>
        <span className="block truncate text-base font-extrabold leading-tight tabular-nums text-ink">{value}</span>
      </span>
    </div>
  )
}

export function StationChart({
  data,
  yearText,
  onSelectStation,
  nationalAvg,
}: {
  data: ChartRow[]
  /** Teks tahun terpilih untuk deskripsi, mis. "tahun 2026" atau "semua tahun" */
  yearText: string
  onSelectStation: (code: string) => void
  /** Rata-rata skor nasional dari KPI (null bila belum ada audit) */
  nationalAvg: number | null
}) {
  // Urutan mengikuti data masuk (tanggal audit terlama ke terbaru), bukan skor
  const branchData = useMemo(() => [...data].sort((a, b) => (a.station.auditDateIso ?? '').localeCompare(b.station.auditDateIso ?? '') || (a.station.sessionId ?? 0) - (b.station.sessionId ?? 0)), [data])
  const byScore = useMemo(() => [...data].sort((a, b) => b.score - a.score || a.code.localeCompare(b.code)), [data])

  const highest = byScore[0]
  const lowest = byScore[byScore.length - 1]
  const reached = branchData.filter((r) => r.score >= TARGET_SCORE).length

  const handleClick = (state: unknown) => {
    const st = state as { activePayload?: { payload?: { code?: string } }[]; activeTooltipIndex?: number | string | null } | null
    const code = st?.activePayload?.[0]?.payload?.code ?? (st?.activeTooltipIndex != null ? branchData[Number(st.activeTooltipIndex)]?.code : undefined)
    if (code) onSelectStation(code)
  }

  const empty = branchData.length === 0

  return (
    <Card className="flex h-full min-h-0 flex-col">
      <CardHeader title="Kepatuhan Audit Cabang" description={`Skor tiap cabang, ${yearText}, urut data masuk`} />

      <div className="relative min-h-[150px] flex-1 px-2">
        {empty ? (
          <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-slate-500">
            Tidak ada cabang yang sesuai dengan filter.
          </p>
        ) : (
          <div className="absolute inset-0 pb-1 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={branchData} margin={{ top: 14, right: 16, left: -14, bottom: 0 }} onClick={handleClick} style={{ cursor: 'pointer' }}>
                  <defs>
                    <linearGradient id="gBranch" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={SAGE.brand} stopOpacity={0.5} />
                      <stop offset="70%" stopColor={SAGE.brand} stopOpacity={0.12} />
                      <stop offset="100%" stopColor={WARM} stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
                  <XAxis dataKey="code" tick={AXIS} axisLine={false} tickLine={false} minTickGap={10} />
                  <YAxis domain={[60, 100]} ticks={[60, 70, 80, 90, 100]} tick={AXIS} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip
                    cursor={{ stroke: SAGE.brand, strokeDasharray: '3 3' }}
                    content={(p: unknown) => {
                      const { active, payload } = p as { active?: boolean; payload?: { payload?: ChartRow }[] }
                      const row = payload?.[0]?.payload
                      if (!active || !row) return null
                      return (
                        <TipBox
                          title={`${row.code}, ${row.name}`}
                          subtitle={statusLabel(row.station)}
                          rows={[
                            { label: 'Skor', value: `${row.score.toFixed(1)}%`, color: getComplianceFill(row.score) },
                            { label: 'Conformity', value: String(row.c), color: SAGE.brand },
                            { label: 'Non-Conformity', value: String(row.nc), color: ROSE },
                            { label: 'N/A', value: String(row.na), color: '#94A3B8' },
                          ]}
                        />
                      )
                    }}
                  />
                  <ReferenceLine y={TARGET_SCORE} stroke={WARM} strokeDasharray="5 4" label={{ value: `Target ${TARGET_SCORE}%`, position: 'insideTopRight', fontSize: 10, fill: '#92400E' }} />
                  <Area type="monotone" dataKey="score" name="Skor Kepatuhan" stroke={SAGE.brand} strokeWidth={2.75} fill="url(#gBranch)" dot={{ r: 2.5, fill: '#fff', stroke: SAGE.brand, strokeWidth: 1.75 }} activeDot={{ r: 5.5, fill: SAGE.dark, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
                </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* 4 kotak statistik ringkas: jarak lega dari grafik, hanya judul + angka */}
      <div className="grid shrink-0 grid-cols-2 gap-2.5 px-4 pb-4 pt-4 xl:grid-cols-4">
        <StatBox icon={Award} tone="sage" label="Skor Tertinggi" value={highest ? `${highest.score.toFixed(1)}%` : '-'} />
        <StatBox icon={TrendingDown} tone="rose" label="Skor Terendah" value={lowest ? `${lowest.score.toFixed(1)}%` : '-'} />
        <StatBox icon={Users} tone="teal" label="Rata-rata Nasional" value={nationalAvg === null ? '-' : `${nationalAvg.toFixed(1)}%`} />
        <StatBox icon={Target} tone="amber" label={`Target ${TARGET_SCORE}%`} value={branchData.length ? `${reached}/${branchData.length}` : '-'} />
      </div>
    </Card>
  )
}
