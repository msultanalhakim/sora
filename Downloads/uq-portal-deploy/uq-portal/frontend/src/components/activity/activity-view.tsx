import { History, LoaderCircle, RotateCcw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { fetchActivityLogs, type ActivityLog } from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { Pagination } from '../pagination'
import { Card, InlineSelect, StatusBadge, type Tone } from '../shared'

const PAGE_SIZE = 25

const ACTIONS: Record<string, { label: string; tone: Tone }> = {
  LOGIN: { label: 'Masuk', tone: 'neutral' },
  SESSION_CREATE: { label: 'Sesi dibuat', tone: 'info' },
  SESSION_UPDATE: { label: 'Sesi diubah', tone: 'info' },
  SESSION_SUBMIT: { label: 'Audit dikirim', tone: 'info' },
  SESSION_STATUS: { label: 'Status diubah', tone: 'orange' },
  SESSION_CLOSE: { label: 'Audit ditutup', tone: 'success' },
  SESSION_DELETE: { label: 'Sesi dihapus', tone: 'danger' },
  ITEM_EDIT: { label: 'Item dikoreksi', tone: 'orange' },
  FOLLOWUP_SUBMIT: { label: 'Tindak lanjut dikirim', tone: 'info' },
  FOLLOWUP_ACCEPT: { label: 'Tindak lanjut diterima', tone: 'success' },
  FOLLOWUP_REJECT: { label: 'Revisi diminta', tone: 'danger' },
  LINK_CREATE: { label: 'Link dibuat', tone: 'info' },
  LINK_REVOKE: { label: 'Link dicabut', tone: 'orange' },
  MASTER: { label: 'Master data', tone: 'neutral' },
}

const fmtWhen = (iso: string) => {
  const d = new Date(iso)
  return {
    day: d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
  }
}

const FIELD =
  'h-9 rounded-full bg-white px-4 text-xs text-ink shadow-sm outline-none ring-1 ring-slate-200/60 transition-all focus:ring-2 focus:ring-sage/70'

/** Log aktivitas: siapa melakukan apa dan kapan. Khusus verifikator. */
export function ActivityView() {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [action, setAction] = useState('Semua')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<ActivityLog[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 300)
    return () => window.clearTimeout(t)
  }, [query])

  useEffect(() => setPage(1), [debounced, action, from, to])

  useEffect(() => {
    let active = true
    setLoading(true)
    fetchActivityLogs({
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      action: action === 'Semua' ? undefined : action,
      q: debounced || undefined,
      from: from || undefined,
      to: to || undefined,
    })
      .then((r) => {
        if (!active) return
        setItems(r.items)
        setTotal(r.total)
        setError(null)
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : 'Gagal memuat log aktivitas'))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [page, action, debounced, from, to])

  const isDefault = !query && action === 'Semua' && !from && !to
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1

  return (
    <div className="flex flex-col gap-4">
      <div role="search" aria-label="Filter log aktivitas" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 flex-1 sm:min-w-56">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama, cabang, atau uraian..."
            className={cn(FIELD, 'h-9 w-full pl-10 placeholder:text-slate-400')}
          />
        </div>
        <InlineSelect
          id="log-action"
          label="Aktivitas"
          value={action}
          onChange={setAction}
          className="w-full sm:w-56"
          options={[{ value: 'Semua', label: 'Semua aktivitas' }, ...Object.entries(ACTIONS).map(([value, a]) => ({ value, label: a.label }))]}
        />
        <div className="flex items-center gap-2">
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="Dari tanggal" className={FIELD} />
          <span className="text-xs text-slate-400">s/d</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="Sampai tanggal" className={FIELD} />
        </div>
        <button
          type="button"
          disabled={isDefault}
          onClick={() => {
            setQuery('')
            setAction('Semua')
            setFrom('')
            setTo('')
          }}
          aria-label="Atur ulang filter"
          title="Atur ulang filter"
          className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 hover:text-forest disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="size-4" aria-hidden />
        </button>
      </div>

      <Card className="overflow-hidden rounded-3xl border-transparent shadow-none">
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-mist text-primary">
              <History className="size-4" aria-hidden />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-slate-900">Log Aktivitas</h2>
              <p className="text-xs text-slate-500">Rekam jejak perubahan pada audit, tindak lanjut, dan master data. Hanya dapat dilihat verifikator.</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-bold text-forest">{total} catatan</span>
        </div>

        {error ? (
          <p role="alert" className="px-6 py-12 text-center text-sm font-medium text-danger">
            {error}
          </p>
        ) : loading && items.length === 0 ? (
          <div className="flex h-48 items-center justify-center">
            <LoaderCircle className="size-6 animate-spin text-primary" aria-label="Memuat" />
          </div>
        ) : items.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm font-medium text-slate-500">Tidak ada aktivitas yang cocok.</p>
        ) : (
          <div role="table" aria-label="Log aktivitas" className={cn('px-5 pb-2 transition-opacity', loading && 'opacity-60')}>
            {/* Tabel tak terlihat: kolom sejajar tanpa garis; hanya header kecil dan sorotan saat hover */}
            <div role="row" className="hidden items-center gap-x-4 px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 md:grid md:grid-cols-[9.5rem_10rem_11.5rem_8rem_minmax(0,1fr)]">
              <span role="columnheader">Waktu</span>
              <span role="columnheader">Pengguna</span>
              <span role="columnheader">Aktivitas</span>
              <span role="columnheader">Cabang</span>
              <span role="columnheader">Uraian</span>
            </div>
            <div role="rowgroup" className="flex flex-col">
              {items.map((l) => {
                const a = ACTIONS[l.action] ?? { label: l.action, tone: 'neutral' as Tone }
                const when = fmtWhen(l.at)
                return (
                  <div
                    key={l.id}
                    role="row"
                    className="flex flex-col gap-1 rounded-xl px-3 py-2.5 transition-colors hover:bg-[#F1F7EF] md:grid md:grid-cols-[9.5rem_10rem_11.5rem_8rem_minmax(0,1fr)] md:items-center md:gap-x-4 md:gap-y-0"
                  >
                    <span role="cell" className="text-xs tabular-nums leading-tight text-slate-500">
                      <span className="font-semibold text-ink-soft">{when.day}</span>
                      <span className="text-slate-300"> · </span>
                      {when.time}
                    </span>
                    <span role="cell" className="truncate text-[13px] font-semibold text-slate-900" title={l.actor}>
                      {l.actor}
                    </span>
                    <span role="cell">
                      <StatusBadge tone={a.tone} className="!px-2.5 !py-0.5 text-[11px]">
                        {a.label}
                      </StatusBadge>
                    </span>
                    <span role="cell" className={cn('font-mono text-xs font-bold text-forest', !l.branch && 'hidden md:block')}>
                      {l.branch ? (l.year ? `${l.branch} · ${l.year}` : l.branch) : <span className="font-sans font-normal text-slate-300">-</span>}
                    </span>
                    <span role="cell" className="min-w-0 text-[13px] leading-snug text-ink-soft md:truncate" title={l.summary}>
                      {l.summary}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <Pagination className="border-t-0 bg-transparent" page={page} totalPages={totalPages} total={total} start={start} end={Math.min(page * PAGE_SIZE, total)} onPage={setPage} unit="catatan" />
      </Card>
    </div>
  )
}
