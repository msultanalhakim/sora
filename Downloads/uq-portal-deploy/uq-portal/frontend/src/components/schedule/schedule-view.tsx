import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { fmtIso, type Station } from '@/lib/audit-data'
import { fetchSessionList } from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { Card } from '../shared'
import { AuditStatusBadge } from '../status'

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => {
  const dt = new Date(y, m, d) // aman untuk bulan/hari di luar rentang
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
}
const todayIso = () => {
  const d = new Date()
  return iso(d.getFullYear(), d.getMonth(), d.getDate())
}
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
/** Hari pertama bulan, dihitung dari Senin (0 = Senin). */
const offsetOf = (y: number, m: number) => (new Date(y, m, 1).getDay() + 6) % 7

interface AuditEvent {
  key: string
  station: Station
  start: string
  end: string
}

const parts = (s: string) => ({ y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)) - 1, d: Number(s.slice(8, 10)) })

/** "12 Nov 2026" bila sehari, "12 – 14 Nov 2026" bila satu bulan, atau lengkap bila lintas bulan/tahun. */
function rangeText(e: AuditEvent) {
  const a = parts(e.start)
  const b = parts(e.end)
  if (e.start === e.end) return `${a.d} ${MONTHS_SHORT[a.m]} ${a.y}`
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${MONTHS_SHORT[a.m]} ${a.y}`
  if (a.y === b.y) return `${a.d} ${MONTHS_SHORT[a.m]} – ${b.d} ${MONTHS_SHORT[b.m]} ${a.y}`
  return `${a.d} ${MONTHS_SHORT[a.m]} ${a.y} – ${b.d} ${MONTHS_SHORT[b.m]} ${b.y}`
}

/** "11 November 2026" */
const longDate = (s: string) => {
  const p = parts(s)
  return `${p.d} ${MONTHS[p.m]} ${p.y}`
}

const durationDays = (e: AuditEvent) => Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 86400000) + 1

/** Kisi satu bulan. Hari beraudit hanya ditandai pada lingkaran angkanya. */
function MonthGrid({
  year,
  month,
  size,
  today,
  selectedDay,
  onDay,
  onPick,
  stopClick,
}: {
  year: number
  month: number
  size: 'lg' | 'sm'
  today: string
  selectedDay?: string | null
  onDay: (day: string) => AuditEvent[]
  onPick: (day: string, hasAudit: boolean) => void
  stopClick?: boolean
}) {
  const lg = size === 'lg'
  const total = daysIn(year, month)
  const offset = offsetOf(year, month)
  const cells = Math.ceil((offset + total) / 7) * 7
  const shares = (a: string, b: string) => {
    const keys = new Set(onDay(b).map((e) => e.key))
    return onDay(a).some((e) => keys.has(e.key))
  }

  return (
    <div>
      <div className={cn('grid grid-cols-7 text-center font-semibold uppercase tracking-wider text-slate-400', lg ? 'mb-1 text-[11px]' : 'mb-0.5 text-[9px]')}>
        {WEEKDAYS.map((w, i) => (
          <div key={w} className={cn('py-1.5', i >= 5 && 'text-danger/60')}>
            {lg ? w : w[0]}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {Array.from({ length: cells }, (_, idx) => {
          const d = idx - offset + 1
          if (d < 1 || d > total) return <div key={idx} className={lg ? 'h-11' : 'h-7'} aria-hidden />
          const day = iso(year, month, d)
          const list = onDay(day)
          const has = list.length > 0
          const isToday = day === today
          const isSel = day === selectedDay
          const col = idx % 7
          // Hari berurutan pada audit yang sama disambung jadi satu kapsul (hanya dalam satu baris minggu)
          const joinPrev = has && col > 0 && d > 1 && shares(day, iso(year, month, d - 1))
          const joinNext = has && col < 6 && d < total && shares(day, iso(year, month, d + 1))

          return (
            <button
              key={idx}
              type="button"
              onClick={(ev) => {
                if (stopClick) ev.stopPropagation()
                onPick(day, has)
              }}
              aria-pressed={lg ? isSel : undefined}
              aria-label={`${fmtIso(day)}${has ? `, audit ${list.map((e) => e.station.name).join(', ')}` : ''}`}
              className={cn('group relative flex cursor-pointer items-center justify-center', lg ? 'h-11' : 'h-7')}
            >
              {joinPrev && <span aria-hidden className={cn('absolute left-0 right-1/2 bg-primary', lg ? 'h-9' : 'h-6')} />}
              {joinNext && <span aria-hidden className={cn('absolute left-1/2 right-0 bg-primary', lg ? 'h-9' : 'h-6')} />}
              <span
                className={cn(
                  'relative z-10 inline-flex items-center justify-center rounded-full font-medium tabular-nums transition-colors',
                  lg ? 'size-9 text-sm' : 'size-6 text-[11px]',
                  has ? 'bg-primary text-white' : 'text-ink group-hover:bg-slate-100',
                  isToday && !has && 'bg-ink text-white group-hover:bg-ink',
                  isToday && has && 'font-bold ring-2 ring-ink/70 ring-offset-1',
                  isSel && 'ring-2 ring-ink/80 ring-offset-1',
                )}
              >
                {d}
              </span>
              {has && list.length > 1 && lg && (
                <span className="absolute right-0.5 top-0 z-20 inline-flex min-w-4 items-center justify-center rounded-full bg-white px-1 text-[9px] font-bold leading-4 text-primary ring-1 ring-primary/30">
                  {list.length}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Baris audit lapang: nama bandara, rentang tanggal rapi, dan status. */
function AuditRow({ e, onOpen }: { e: AuditEvent; onOpen: (e: AuditEvent) => void }) {
  const a = parts(e.start)
  const days = durationDays(e)
  return (
    <button
      type="button"
      onClick={() => onOpen(e)}
      className="group flex w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-4 text-left transition-colors hover:bg-slate-50"
    >
      <span className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/5 text-primary transition-colors group-hover:bg-primary/10">
        <span className="text-xl font-bold leading-none tabular-nums">{a.d}</span>
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider">{MONTHS_SHORT[a.m]}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="truncate text-sm font-semibold text-ink">{e.station.name}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-ink-soft">
          <span>{rangeText(e)}</span>
          {days > 1 && <span className="text-slate-400">· {days} hari</span>}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-2">
        <AuditStatusBadge station={e.station} />
        <ArrowRight className="size-4 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
      </span>
    </button>
  )
}

export function ScheduleView({
  stations,
  onOpenAuditDetail,
  onOpenSessions,
}: {
  stations: Station[]
  onOpenAuditDetail: (code: string, sessionId?: number | null) => void
  onOpenSessions: () => void
}) {
  const now = new Date()
  const [view, setView] = useState<'year' | 'month'>('year')
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [sessions, setSessions] = useState<Station[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const today = todayIso()

  const load = useCallback(async () => {
    try {
      setSessions(await fetchSessionList())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat jadwal audit')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, stations])

  const events = useMemo<AuditEvent[]>(
    () =>
      sessions
        .filter((s) => s.sessionId !== null && s.auditDateIso)
        .map((s) => {
          const start = s.auditDateIso as string
          const end = s.auditEndDateIso && s.auditEndDateIso >= start ? s.auditEndDateIso : start
          return { key: String(s.sessionId), station: s, start, end }
        })
        .sort((a, b) => a.start.localeCompare(b.start) || a.station.name.localeCompare(b.station.name)),
    [sessions],
  )

  const onDay = useCallback((day: string) => events.filter((e) => e.start <= day && day <= e.end), [events])
  const inMonth = useCallback(
    (y: number, m: number) => {
      const a = iso(y, m, 1)
      const b = iso(y, m, daysIn(y, m))
      return events.filter((e) => e.start <= b && e.end >= a)
    },
    [events],
  )

  const monthEvents = useMemo(() => inMonth(year, month), [inMonth, year, month])
  const yearMonths = useMemo(() => MONTHS.map((_, m) => ({ m, list: inMonth(year, m) })), [inMonth, year])
  const listEvents = selectedDay ? onDay(selectedDay) : monthEvents
  const isMonth = view === 'month'
  const count = isMonth ? monthEvents.length : new Set(yearMonths.flatMap((x) => x.list.map((e) => e.key))).size

  function shift(delta: number) {
    setSelectedDay(null)
    if (!isMonth) return setYear((y) => y + delta)
    const d = new Date(year, month + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }

  function openMonth(m: number, day: string | null = null) {
    setMonth(m)
    setSelectedDay(day)
    setView('month')
  }

  function openEvent(e: AuditEvent) {
    // Draft belum punya halaman detail hasil: arahkan ke daftar sesi untuk melanjutkan pengisian
    if (e.station.status === 'DRAFT') return onOpenSessions()
    onOpenAuditDetail(e.station.code, e.station.sessionId)
  }

  const navBtn =
    'inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary'

  return (
    <div className="flex flex-col gap-4">
      <Card className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-primary/[0.04]" aria-hidden />
        <div className="relative px-4 pb-4 pt-4 sm:px-6">
          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3">
            <div className="flex justify-start">
              {isMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setView('year')
                    setSelectedDay(null)
                  }}
                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-white hover:text-ink"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                  <span className="hidden sm:inline">Kalender {year}</span>
                  <span className="sm:hidden">Tahun</span>
                </button>
              )}
            </div>

            <div className="flex flex-col items-center">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                <CalendarDays className="size-3.5" aria-hidden />
                Jadwal Audit
              </span>
              <div className="mt-2 flex items-center gap-3 sm:gap-5">
                <button type="button" onClick={() => shift(-1)} aria-label={isMonth ? 'Bulan sebelumnya' : 'Tahun sebelumnya'} className={navBtn}>
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
                <div className="min-w-32 text-center sm:min-w-48">
                  <h2 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{isMonth ? MONTHS[month] : year}</h2>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">
                    {isMonth && <span className="text-ink-soft">{year} · </span>}
                    {loading ? 'Memuat jadwal...' : `${count} jadwal audit`}
                  </p>
                </div>
                <button type="button" onClick={() => shift(1)} aria-label={isMonth ? 'Bulan berikutnya' : 'Tahun berikutnya'} className={navBtn}>
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              </div>
            </div>

            <div />
          </div>

          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
              {error}
            </p>
          )}
        </div>
      </Card>

      {!isMonth ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {yearMonths.map(({ m, list }) => {
            const current = year === now.getFullYear() && m === now.getMonth()
            return (
              <Card
                key={m}
                onClick={() => openMonth(m)}
                className={cn(
                  'group/card flex cursor-pointer flex-col p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-primary hover:bg-primary/[0.04] hover:shadow-md hover:ring-2 hover:ring-primary/20',
                  current && 'border-primary ring-1 ring-primary/30',
                )}
              >
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation()
                    openMonth(m)
                  }}
                  title={`Buka ${MONTHS[m]} ${year}`}
                  className="mb-2 flex w-full cursor-pointer items-center justify-between rounded-md text-left transition-colors group-hover/card:text-primary"
                >
                  <span className={cn('text-sm font-bold', current ? 'text-primary' : 'text-ink group-hover/card:text-primary')}>{MONTHS[m]}</span>
                  <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', list.length ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-slate-400')}>
                    {list.length} audit
                  </span>
                </button>
                <MonthGrid year={year} month={m} size="sm" today={today} onDay={onDay} onPick={(day, has) => openMonth(m, has ? day : null)} stopClick />
              </Card>
            )
          })}
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[26rem_minmax(0,1fr)]">
          <Card className="p-3 sm:p-4">
            <MonthGrid year={year} month={month} size="lg" today={today} selectedDay={selectedDay} onDay={onDay} onPick={(day) => setSelectedDay((cur) => (cur === day ? null : day))} />
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-ink">{selectedDay ? `Audit ${longDate(selectedDay)}` : `Daftar Audit ${MONTHS[month]}`}</h3>
                <p className="mt-0.5 text-xs text-slate-500">{listEvents.length} jadwal</p>
              </div>
              {selectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  aria-label={`Tampilkan semua audit ${MONTHS[month]}`}
                  title={`Tampilkan semua audit ${MONTHS[month]}`}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
            <div className="max-h-[36rem] overflow-y-auto p-2">
              {listEvents.length === 0 ? (
                <p className="px-4 py-12 text-center text-sm font-medium text-slate-500">{loading ? 'Memuat jadwal...' : 'Tidak ada jadwal audit pada periode ini.'}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-slate-100">
                  {listEvents.map((e) => (
                    <li key={e.key}>
                      <AuditRow e={e} onOpen={openEvent} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}