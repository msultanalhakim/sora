import { ChevronLeft, ChevronRight, CircleCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { DeadlineAlert } from '@/lib/deadline-alerts'
import { cn } from '@/lib/utils'
import { Modal } from './ui'

/** Jumlah temuan per halaman (urut dari yang paling mendesak) */
const PAGE_SIZE = 10
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

/** Tanggal jatuh tempo sebagai badge kalender mungil: bulan di atas, tanggal tebal di bawah. */
function DueDateBadge({ iso }: { iso: string }) {
  // Menerima YYYY-MM-DD, atau label server "Terlambat 3 hari (21/11/2026)" sebagai cadangan
  const iso4 = /(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  const dmy = /(\d{2})\/(\d{2})\/(\d{4})/.exec(iso)
  const m = iso4 ?? (dmy ? [dmy[0], dmy[3], dmy[2], dmy[1]] : null)
  if (!m) return null
  return (
    <span title={`${m[3]}/${m[2]}/${m[1]}`} className="flex w-12 shrink-0 flex-col items-center rounded-xl bg-[#F1F7EF] py-1.5 ring-1 ring-[#E4EFE0]">
      <span className="text-[9px] font-bold uppercase leading-none tracking-wide text-primary">{MONTHS[Number(m[2]) - 1] ?? ''}</span>
      <span className="mt-0.5 text-sm font-extrabold leading-none tabular-nums text-forest">{m[3]}</span>
    </span>
  )
}

/** Modal "Pengingat Tenggat Audit": daftar rapat tanpa border, urut dari yang paling mendesak. */
export function DeadlineReminderModal({ open, onClose, alerts, onOpenAlert }: { open: boolean; onClose: () => void; alerts: DeadlineAlert[]; onOpenAlert: (code: string) => void }) {
  const [page, setPage] = useState(1)
  const totalPages = Math.max(1, Math.ceil(alerts.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  useEffect(() => {
    if (open) setPage(1)
  }, [open])
  const items = useMemo(() => alerts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [alerts, safePage])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pengingat Tenggat Audit"
      description={alerts.length ? 'Temuan terdekat' : undefined}
      size="lg"
    >
      {alerts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-[#E4EFE0] text-[#4A7440]">
            <CircleCheck className="size-5" aria-hidden />
          </span>
          <p className="text-sm font-semibold text-ink">Semua tenggat aman</p>
        </div>
      ) : (
        <div className="py-2">
          <div className="grid grid-cols-[3.5rem_4.5rem_minmax(0,1fr)_7rem] items-center gap-5 px-4 pb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span>Tanggal</span>
            <span>Kode</span>
            <span>Nama Cabang</span>
            <span className="text-right">Temuan</span>
          </div>
          <ul className="flex flex-col gap-1">
            {items.map((a) => (
              <li key={`${a.code}-${a.type}`}>
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onOpenAlert(a.code)
                  }}
                  className="grid w-full cursor-pointer grid-cols-[3.5rem_4.5rem_minmax(0,1fr)_7rem] items-center gap-5 rounded-2xl px-4 py-3.5 text-left transition-colors hover:bg-[#F1F7EF]"
                >
                  <DueDateBadge iso={a.deadline} />
                  <span className="font-mono text-lg font-extrabold tracking-tight text-forest">{a.code}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{a.name}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {a.days < 0 ? <span className="font-semibold text-rose-700">Terlambat {-a.days} hari</span> : a.days === 0 ? 'Jatuh tempo hari ini' : `${a.days} hari lagi`}
                    </span>
                  </span>
                  <span className="flex justify-end">
                    <span className={cn('rounded-full px-3 py-1 text-xs font-bold', a.type === 'Major' ? 'bg-rose-50 text-rose-700' : a.type === 'Minor' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600')}>
                      {a.count} {a.type}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {alerts.length > PAGE_SIZE && (
        <div className="mt-1 flex w-full items-center justify-between gap-3 border-t border-slate-100 px-1 pt-3">
          <span className="text-xs text-slate-500">
            {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(safePage * PAGE_SIZE, alerts.length)} dari {alerts.length} temuan
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={safePage === 1} onClick={() => setPage(safePage - 1)} aria-label="Halaman sebelumnya" className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 hover:text-forest disabled:cursor-not-allowed disabled:opacity-40">
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-ink">
              {safePage} / {totalPages}
            </span>
            <button type="button" disabled={safePage === totalPages} onClick={() => setPage(safePage + 1)} aria-label="Halaman berikutnya" className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-slate-200/60 hover:text-forest disabled:cursor-not-allowed disabled:opacity-40">
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
