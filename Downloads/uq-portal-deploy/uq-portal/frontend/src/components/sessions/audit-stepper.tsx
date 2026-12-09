import { Check, CircleCheck } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

export interface StepInfo {
  id: number
  title: string
  done: number
  total: number
}

/**
 * Progress tracker: satu langkah per Parent List. Selesai = centang hijau, aktif = titik bercincin,
 * berikutnya = lingkaran kosong. Garis penghubung terisi hijau sampai langkah yang sudah dilewati.
 */
export function AuditStepper({ steps, current, onSelect }: { steps: StepInfo[]; current: number; onSelect: (index: number) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  useEffect(() => {
    refs.current[current]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [current])

  return (
    <nav aria-label="Progres pengisian audit" className="scrollbar-thin -mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex min-w-max items-start">
        {steps.map((st, i) => {
          const complete = st.total > 0 && st.done === st.total
          const active = i === current
          const last = i === steps.length - 1
          return (
            <li key={st.id} className={cn('relative flex w-32 shrink-0 flex-col items-center sm:w-36', last && 'w-24 sm:w-28')}>
              {!last && (
                <span aria-hidden className="absolute left-1/2 top-3.5 h-0.5 w-full -translate-y-1/2 bg-slate-200">
                  <span className={cn('block h-full bg-primary transition-all duration-500', complete ? 'w-full' : 'w-0')} />
                </span>
              )}
              <button
                ref={(el) => {
                  refs.current[i] = el
                }}
                type="button"
                onClick={() => onSelect(i)}
                aria-current={active ? 'step' : undefined}
                title={`${st.title} (${st.done}/${st.total})`}
                className="group relative z-10 flex cursor-pointer flex-col items-center gap-1.5 px-1 outline-none"
              >
                <span
                  className={cn(
                    'flex size-7 items-center justify-center rounded-full border-2 transition-all',
                    complete && 'border-primary bg-primary text-white',
                    !complete && active && 'border-primary bg-white ring-4 ring-sage/40',
                    !complete && !active && 'border-slate-300 bg-white group-hover:border-sage',
                    complete && active && 'ring-4 ring-sage/40',
                  )}
                >
                  {complete ? <Check className="size-4" strokeWidth={3} aria-hidden /> : active ? <span className="size-2.5 rounded-full bg-primary" /> : st.done > 0 ? <span className="size-2 rounded-full bg-sage" /> : null}
                </span>
                <span className={cn('line-clamp-2 max-w-[7.5rem] text-center text-[11px] font-semibold leading-tight transition-colors sm:text-xs', active ? 'text-primary' : complete ? 'text-ink-soft' : 'text-slate-400 group-hover:text-ink-soft')}>
                  {st.title}
                </span>
                <span className={cn('text-[10px] font-bold tabular-nums', complete ? 'text-primary' : 'text-slate-400')}>
                  {st.done}/{st.total}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}


/* ------------------------------------------------------------------------------------------ */
/*  Alur 4 langkah (Persiapan, Input, Tindak Lanjut, Verifikasi)                               */
/* ------------------------------------------------------------------------------------------ */

export interface ProcessStep {
  title: string
  /** Satu kalimat: apa yang terjadi pada langkah ini */
  hint: string
  state: 'done' | 'active' | 'todo'
  progress?: { done: number; total: number }
}

/** Penunjuk alur audit. Langkah selesai = hijau tua + centang, langkah aktif = bingkai tebal, berikutnya = netral. */
export function ProcessStepper({ steps }: { steps: ProcessStep[] }) {
  return (
    <ol aria-label="Alur audit" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {steps.map((st, i) => {
        const pct = st.progress && st.progress.total > 0 ? (st.progress.done / st.progress.total) * 100 : 0
        return (
          <li
            key={st.title}
            aria-current={st.state === 'active' ? 'step' : undefined}
            className={cn(
              'flex items-start gap-2.5 rounded-lg px-3 py-2 ring-1 ring-inset',
              st.state === 'done' && 'bg-[#E4EFE0] ring-[#96bf8a]/50',
              st.state === 'active' && 'bg-white ring-2 ring-[#4A7440]',
              st.state === 'todo' && 'bg-white ring-line',
            )}
          >
            <span
              className={cn(
                'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                st.state === 'done' && 'bg-[#4A7440] text-white',
                st.state === 'active' && 'bg-[#96bf8a] text-[#1B2419]',
                st.state === 'todo' && 'bg-slate-100 text-slate-500',
              )}
              aria-hidden
            >
              {st.state === 'done' ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn('block truncate text-[13px] font-bold leading-tight', st.state === 'todo' ? 'text-slate-500' : 'text-forest')}>{st.title}</span>
              <span className="mt-0.5 block truncate text-[11px] leading-snug text-slate-500">{st.hint}</span>
              {st.progress && st.progress.total > 0 && (
                <span className="mt-1 flex items-center gap-2">
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/80 ring-1 ring-inset ring-line">
                    <span className="block h-full rounded-full bg-[#96bf8a] transition-all duration-500" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="text-[11px] font-bold tabular-nums text-ink-soft">
                    {st.progress.done}/{st.progress.total}
                  </span>
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** Daftar area pemeriksaan (sisi kiri tampilan master-detail). Centang hijau otomatis bila semua item area terisi. */
export function CategoryNav({ steps, current, onSelect }: { steps: StepInfo[]; current: number; onSelect: (index: number) => void }) {
  return (
    <ul aria-label="Area pemeriksaan" className="scrollbar-thin flex max-h-[42dvh] flex-col gap-0.5 overflow-y-auto p-1.5">
      {steps.map((st, i) => {
        const complete = st.total > 0 && st.done === st.total
        const active = i === current
        return (
          <li key={st.id}>
            <button
              type="button"
              onClick={() => onSelect(i)}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'relative flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                active ? 'bg-[#E4EFE0] font-bold text-[#2D4F28]' : 'font-medium text-slate-600 hover:bg-mist hover:text-forest',
              )}
            >
              {active && <span aria-hidden className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-[#96bf8a]" />}
              {complete ? (
                <CircleCheck className="size-4 shrink-0 text-[#4A7440]" aria-label="Selesai diisi" />
              ) : (
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-slate-300 text-[9px] font-bold text-slate-500" aria-hidden>
                  {i + 1}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate leading-snug" title={st.title}>
                {st.title}
              </span>
              <span className={cn('shrink-0 text-[11px] font-bold tabular-nums', complete ? 'text-[#4A7440]' : 'text-slate-400')}>
                {st.done}/{st.total}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
