import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import { buildInsights, type Insight, type InsightTone } from '@/lib/dashboard-insights'
import type { DashboardData } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import { Card, CardHeader } from '../shared'

const STYLE: Record<InsightTone, { chip: string; box: string; icon: typeof Info }> = {
  good: { chip: 'bg-primary/15 text-primary', box: 'border-primary/20 bg-primary/5', icon: CheckCircle2 },
  warn: { chip: 'bg-warning/15 text-warning-ink', box: 'border-warning/30 bg-warning/5', icon: AlertTriangle },
  bad: { chip: 'bg-danger/15 text-danger', box: 'border-danger/25 bg-danger/5', icon: XCircle },
  info: { chip: 'bg-slate-200/70 text-ink-soft', box: 'border-slate-200 bg-slate-50', icon: Info },
}

function Item({ insight }: { insight: Insight }) {
  const s = STYLE[insight.tone]
  const Icon = s.icon
  return (
    <li className={cn('flex gap-3 rounded-xl border p-3', s.box)}>
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', s.chip)}>
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-500">{insight.title}</p>
        <p className="mt-0.5 text-[13px] font-medium leading-snug text-ink">{insight.text}</p>
      </div>
    </li>
  )
}

/** Kesimpulan otomatis: pembaca langsung tahu apa yang baik dan apa yang perlu perhatian. */
export function Highlights({ data, rows, year }: { data: DashboardData | null; rows: { code: string; score: number }[]; year: string }) {
  const items = data ? buildInsights(data, rows, year) : []
  return (
    <Card>
      <CardHeader title="Sorotan" description="Kesimpulan otomatis dari data yang sedang ditampilkan." />
      {items.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">Memuat data...</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2.5 p-3 md:grid-cols-2 xl:grid-cols-5">
          {items.map((it) => (
            <Item key={it.title} insight={it} />
          ))}
        </ul>
      )}
    </Card>
  )
}
