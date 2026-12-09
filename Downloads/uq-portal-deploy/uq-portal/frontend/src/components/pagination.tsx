import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Pagination sisi klien. Halaman otomatis kembali ke 1 saat `resetKey` berubah
 * (pencarian, filter, urutan) dan otomatis dikoreksi bila jumlah data menyusut (mis. setelah hapus).
 */
export function usePagination<T>(items: T[], pageSize: number, resetKey = '') {
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [resetKey])
  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(page, totalPages)
  const start = total === 0 ? 0 : (current - 1) * pageSize + 1
  const end = Math.min(current * pageSize, total)
  const pageItems = useMemo(() => items.slice((current - 1) * pageSize, current * pageSize), [items, current, pageSize])
  return { page: current, setPage, totalPages, total, start, end, pageItems, pageSize }
}

function pageWindow(page: number, total: number): (number | 'gap-l' | 'gap-r')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const out: (number | 'gap-l' | 'gap-r')[] = [1]
  const from = Math.max(2, page - 1)
  const to = Math.min(total - 1, page + 1)
  if (from > 2) out.push('gap-l')
  for (let i = from; i <= to; i++) out.push(i)
  if (to < total - 1) out.push('gap-r')
  out.push(total)
  return out
}

const NAV_BTN =
  'inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:text-ink-soft'

export function Pagination({
  page,
  totalPages,
  total,
  start,
  end,
  onPage,
  unit = 'data',
  className,
}: {
  page: number
  totalPages: number
  total: number
  start: number
  end: number
  onPage: (p: number) => void
  /** Kata benda untuk ringkasan, mis. "sesi", "cabang". */
  unit?: string
  className?: string
}) {
  if (total === 0) return null
  return (
    <div className={cn('flex flex-col items-center gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:flex-row sm:justify-between sm:px-6', className)}>
      <p className="text-xs text-slate-500" aria-live="polite">
        Menampilkan <span className="font-semibold text-ink">{start}–{end}</span> dari <span className="font-semibold text-ink">{total}</span> {unit}
      </p>
      {totalPages > 1 && (
        <nav aria-label="Navigasi halaman" className="flex items-center gap-1.5">
          <button type="button" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => onPage(page - 1)} className={NAV_BTN}>
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          {/* Mobile: ringkas "2 / 8"; desktop: deret nomor halaman */}
          <span className="px-2 text-xs font-semibold tabular-nums text-ink sm:hidden">
            {page} / {totalPages}
          </span>
          <div className="hidden items-center gap-1.5 sm:flex">
            {pageWindow(page, totalPages).map((p) =>
              typeof p === 'string' ? (
                <span key={p} className="px-1 text-xs text-slate-400" aria-hidden>
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  aria-label={`Halaman ${p}`}
                  aria-current={p === page ? 'page' : undefined}
                  onClick={() => onPage(p)}
                  className={cn(
                    'inline-flex size-9 cursor-pointer items-center justify-center rounded-xl text-xs font-semibold tabular-nums transition-colors',
                    p === page ? 'bg-primary text-white shadow-xs' : 'border border-slate-200 bg-white text-ink-soft hover:border-primary hover:text-primary',
                  )}
                >
                  {p}
                </button>
              ),
            )}
          </div>
          <button type="button" aria-label="Halaman berikutnya" disabled={page === totalPages} onClick={() => onPage(page + 1)} className={NAV_BTN}>
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  )
}
