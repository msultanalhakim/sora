import { AlarmClock, CalendarDays, ChevronLeft, ChevronRight, MapPin, MonitorSmartphone } from 'lucide-react'
import { useMemo, useState } from 'react'
import { auditDateLabel, type Station } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import { Card } from '../shared'

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const pad = (n: number) => String(n).padStart(2, '0')
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const todayIso = () => toIso(new Date())

interface Ev {
  key: string
  station: Station
  start: string
  end: string
}

/** Satu potongan kapsul pada satu baris minggu: dari kolom `from` sampai `to` (0-6), dengan jalur (lane) bila ada audit bersamaan. */
interface Seg {
  key: string
  from: number
  to: number
  lane: number
  roundL: boolean
  roundR: boolean
}

/** Draft = terjadwal (abu), On Progress = proses (amber), Closed = selesai (sage). */
const DOT: Record<string, string> = {
  DRAFT: 'bg-sky-500',
  OPEN: 'bg-amber-400',
  IN_PROCESS: 'bg-amber-400',
  CLOSED: 'bg-sage',
}

/**
 * Panel kanan Sesi Audit: kalender mini + jadwal terdekat.
 * Tiap sesi dengan rentang tanggal digambar sebagai SATU kapsul yang menyambung dari tanggal mulai sampai selesai
 * (ujung kiri-kanan membulat penuh, tanggal mulai & selesai diberi lingkaran aktif). Sesi berbeda = kapsul terpisah.
 */
export function AuditCalendar({
  sessions,
  selectedDay,
  onSelectDay,
  onOpen,
  reminderCount = 0,
  onOpenReminders,
}: {
  sessions: Station[]
  selectedDay: string | null
  onSelectDay: (day: string | null) => void
  onOpen: (s: Station) => void
  /** Jumlah pengingat tenggat; tombol ringkas di dasar panel membuka daftar pengingat */
  reminderCount?: number
  onOpenReminders?: () => void
}) {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const today = todayIso()

  const events = useMemo<Ev[]>(
    () =>
      sessions
        .filter((s) => s.sessionId !== null && s.auditDateIso)
        .map((s) => {
          const start = s.auditDateIso as string
          const end = s.auditEndDateIso && s.auditEndDateIso >= start ? s.auditEndDateIso : start
          return { key: String(s.sessionId), station: s, start, end }
        })
        .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)),
    [sessions],
  )

  // Minggu penuh (Senin-Minggu) yang menutup bulan; hari bulan lain ikut digambar agar kapsul tidak terputus di tepi bulan
  const weeks = useMemo(() => {
    const total = new Date(year, month + 1, 0).getDate()
    const offset = (new Date(year, month, 1).getDay() + 6) % 7
    const cells = Math.ceil((offset + total) / 7) * 7
    return Array.from({ length: cells / 7 }, (_, w) =>
      Array.from({ length: 7 }, (_, c) => {
        const d = new Date(year, month, w * 7 + c - offset + 1)
        return { iso: toIso(d), day: d.getDate(), inMonth: d.getMonth() === month }
      }),
    )
  }, [year, month])

  const segments = useMemo<Seg[][]>(
    () =>
      weeks.map((week) => {
        const wStart = week[0].iso
        const wEnd = week[6].iso
        const laneEnd: number[] = []
        const out: Seg[] = []
        for (const e of events) {
          if (e.start > wEnd || e.end < wStart) continue
          const from = week.findIndex((d) => d.iso >= e.start)
          const lastIdx = week.map((d) => d.iso <= e.end).lastIndexOf(true)
          const a = Math.max(from, 0)
          const b = lastIdx
          let lane = laneEnd.findIndex((end) => end < a)
          if (lane === -1) lane = laneEnd.length
          laneEnd[lane] = b
          out.push({ key: e.key, from: a, to: b, lane, roundL: e.start >= wStart, roundR: e.end <= wEnd })
        }
        return out
      }),
    [weeks, events],
  )

  const startDays = useMemo(() => new Set(events.map((e) => e.start)), [events])
  const endDays = useMemo(() => new Set(events.map((e) => e.end)), [events])
  const onDay = (day: string) => events.filter((e) => e.start <= day && day <= e.end)

  const monthStart = toIso(new Date(year, month, 1))
  const monthEnd = toIso(new Date(year, month + 1, 0))
  // Tanpa tanggal terpilih: tampilkan jadwal terdekat (mulai hari ini), atau agenda bulan yang sedang dibuka bila sudah lewat semua
  const upcoming = events.filter((e) => e.end >= today)
  const monthAgenda = events.filter((e) => e.start <= monthEnd && e.end >= monthStart)
  const agenda = selectedDay ? onDay(selectedDay) : upcoming.length ? upcoming : monthAgenda

  function shift(delta: number) {
    const d = new Date(year, month + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }

  return (
    <Card className="flex flex-col p-4 xl:sticky xl:top-20">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-bold leading-tight text-ink">
          {MONTHS[month]} <span className="font-medium text-slate-500">{year}</span>
        </p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shift(-1)} aria-label="Bulan sebelumnya" className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-mist">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => shift(1)} aria-label="Bulan berikutnya" className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-mist">
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 text-center text-[11px] font-semibold text-slate-400">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-0.5" role="grid" aria-label={`Kalender ${MONTHS[month]} ${year}`}>
        {weeks.map((week, wi) => (
          <div key={week[0].iso} role="row" className="relative grid h-9 grid-cols-7">
            {/* Lapisan kapsul: satu batang menyambung per sesi per minggu */}
            {segments[wi].map((g) => (
              <span
                key={`${g.key}-${g.from}`}
                aria-hidden
                className={cn('pointer-events-none absolute z-0', g.lane === 0 ? 'top-1/2 h-7 -translate-y-1/2 bg-[#E4EFE0]' : 'h-[3px] bg-[#96bf8a]/70', g.roundL ? 'rounded-l-full' : 'rounded-l-none', g.roundR ? 'rounded-r-full' : 'rounded-r-none')}
                style={{
                  left: `calc(${g.from} * 100% / 7 + ${g.roundL ? 2 : 0}px)`,
                  width: `calc(${g.to - g.from + 1} * 100% / 7 - ${(g.roundL ? 2 : 0) + (g.roundR ? 2 : 0)}px)`,
                  ...(g.lane === 0 ? {} : { bottom: `${(g.lane - 1) * 4}px` }),
                }}
              />
            ))}
            {week.map((d) => {
              const list = onDay(d.iso)
              const sel = d.iso === selectedDay
              const isEdge = startDays.has(d.iso) || endDays.has(d.iso)
              const isToday = d.iso === today
              return (
                <button
                  key={d.iso}
                  type="button"
                  role="gridcell"
                  onClick={() => onSelectDay(sel ? null : d.iso)}
                  aria-pressed={sel}
                  aria-label={`${d.day} ${MONTHS[Number(d.iso.slice(5, 7)) - 1]} ${d.iso.slice(0, 4)}${list.length ? `, ${list.length} audit` : ''}`}
                  title={list.length ? list.map((e) => e.station.code).join(', ') : undefined}
                  className="group relative z-10 flex h-9 cursor-pointer items-center justify-center"
                >
                  <span
                    className={cn(
                      'inline-flex size-7 items-center justify-center rounded-full text-xs tabular-nums transition-colors',
                      isEdge && list.length > 0 ? 'bg-[#4A7440] font-bold text-white' : list.length > 0 ? 'font-semibold text-[#2D4F28]' : d.inMonth ? 'font-medium text-ink group-hover:bg-mist' : 'font-medium text-slate-300 group-hover:bg-mist',
                      isToday && !(isEdge && list.length > 0) && 'ring-2 ring-[#96bf8a]',
                      sel && 'ring-2 ring-[#4A7440] ring-offset-1',
                    )}
                  >
                    {d.day}
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-[#4A7440]" aria-hidden />
          Mulai / selesai
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-6 rounded-full bg-[#E4EFE0]" aria-hidden />
          Rentang audit
        </span>
      </div>

      {/* Jadwal audit terdekat, tepat di bawah kalender */}
      <div className="mt-3 border-t border-dotted border-slate-200 pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
            <CalendarDays className="size-4 text-[#4A7440]" aria-hidden />
            {selectedDay ? `Audit tanggal ${selectedDay.slice(8, 10)}/${selectedDay.slice(5, 7)}` : upcoming.length ? 'Jadwal Audit Terdekat' : `Agenda ${MONTHS[month]}`}
          </p>
          {selectedDay && (
            <button type="button" onClick={() => onSelectDay(null)} className="cursor-pointer text-xs font-semibold text-primary hover:underline">
              Hapus pilihan
            </button>
          )}
        </div>
        {agenda.length === 0 ? (
          <p className="rounded-2xl bg-mist px-3 py-5 text-center text-xs font-medium text-slate-500">Tidak ada audit terjadwal.</p>
        ) : (
          <ul className="scrollbar-thin flex max-h-60 flex-col gap-1 overflow-y-auto pr-0.5">
            {agenda.slice(0, 12).map((e) => {
              const Icon = e.station.method === 'Online' ? MonitorSmartphone : MapPin
              return (
                <li key={e.key}>
                  <button type="button" onClick={() => onOpen(e.station)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-[#E4EFE0]/70">
                    <span className={cn('size-2.5 shrink-0 rounded-full', DOT[e.station.status] ?? 'bg-slate-300')} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">
                        {e.station.code} <span className="font-medium text-slate-500">{e.station.name}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                        <Icon className="size-3" aria-hidden />
                        {auditDateLabel(e.station)}
                      </span>
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-slate-300" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {onOpenReminders && (
        <button
          type="button"
          onClick={onOpenReminders}
          className="mt-3 flex w-full cursor-pointer items-center gap-2.5 rounded-2xl bg-[#F1F7EF] px-3 py-2.5 text-left text-[13px] font-semibold text-forest transition-colors hover:bg-[#E4EFE0]"
        >
          <AlarmClock className="size-4 text-[#4A7440]" aria-hidden />
          <span className="flex-1">Pengingat tenggat audit</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums', reminderCount > 0 ? 'bg-rose-500 text-white' : 'bg-white text-slate-500')}>{reminderCount}</span>
        </button>
      )}
    </Card>
  )
}
