import { ArrowRight, CalendarDays, Check, Clock, ImageIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getChecklistItem, toFindings, type Finding, type Photo, type Station } from '@/lib/audit-data'
import { findingPhoto } from '@/lib/finding-photo'
import { cn } from '@/lib/utils'
import { fetchSessionResults } from '@/services/audit-api'
import { CodeBadge, MiniProgress, ScoreRing, SeverityBadge, cleanItemTitle, getComplianceFill, getComplianceHex } from '../shared'
import { AuditStatusBadge, IsagoBadge } from '../status'
import { Drawer } from '../ui'

/** Panel geser dari kanan: ringkasan cabang, daftar temuan, dan satu tombol menuju halaman audit cabang. */
export function StationDrawer({
  station,
  onClose,
  onOpenPhoto,
  onOpenAuditDetail,
}: {
  station: Station | undefined
  onClose: () => void
  onOpenPhoto: (p: Photo) => void
  onOpenAuditDetail: (code: string) => void
}) {
  const [findings, setFindings] = useState<Finding[]>([])
  const [loading, setLoading] = useState(false)
  const sessionId = station?.sessionId

  useEffect(() => {
    if (!station || !sessionId) return setFindings([])
    let active = true
    setLoading(true)
    fetchSessionResults(sessionId)
      .then((rows) => active && setFindings(toFindings(station, rows)))
      .catch(() => active && setFindings([]))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [station, sessionId])

  const done = findings.filter((f) => f.status === 'Closed').length
  const late = findings.filter((f) => f.status !== 'Closed' && f.daysRemaining < 0).length
  const waiting = station?.pendingReview ?? 0

  return (
    <Drawer
      open={station !== undefined}
      onClose={onClose}
      title={station ? station.name : ''}
      eyebrow={
        station && (
          <>
            <CodeBadge code={station.code} />
            <IsagoBadge show={station.isIsago} />
            <AuditStatusBadge station={station} />
          </>
        )
      }
      description={station && `Audit ${station.auditDate ?? `tahun ${station.year}`}`}
      aside={
        station && (
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            <ScoreRing value={station.score} size={56} stroke={5} color={station.score === null ? '#CDD8CB' : getComplianceFill(station.score)}>
              <span className="text-[13px]" style={{ color: station.score === null ? undefined : getComplianceHex(station.score) }}>
                {station.score === null ? '-' : Math.round(station.score)}
              </span>
            </ScoreRing>
            <span className="text-[10px] font-semibold text-slate-500">Skor %</span>
          </div>
        )
      }
      footer={
        station && (
          <button
            type="button"
            onClick={() => onOpenAuditDetail(station.code)}
            className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#4A7440] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3B6132]"
          >
            Buka halaman audit {station.code}
            <ArrowRight className="size-4" aria-hidden />
          </button>
        )
      }
    >
      {station && (
        <div className="flex flex-col gap-2.5 px-3.5 py-3">
          {/* Ringkasan: tiga angka + progres dalam satu blok ringkas */}
          <div className="rounded-2xl bg-[#F7F9F6] p-2.5">
            <div className="grid grid-cols-3 gap-1.5 text-center">
              {[
                { label: 'Selesai', n: done, cls: 'text-[#2D4F28]' },
                { label: 'Terlambat', n: late, cls: late > 0 ? 'text-rose-700' : 'text-slate-500' },
                { label: 'Verifikasi', n: waiting, cls: waiting > 0 ? 'text-amber-800' : 'text-slate-500' },
              ].map((x) => (
                <div key={x.label} className="rounded-xl bg-white px-1.5 py-1.5">
                  <p className={cn('text-base font-extrabold leading-none tabular-nums', x.cls)}>{x.n}</p>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-500">{x.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2.5 px-0.5">
              <MiniProgress value={findings.length ? (done / findings.length) * 100 : 100} label="Progres tindak lanjut" className="h-1.5 flex-1" />
              <span className="shrink-0 text-[11px] font-semibold tabular-nums text-ink-soft">
                {done}/{findings.length}
              </span>
            </div>
          </div>

          <h3 className="px-0.5 pt-0.5 text-xs font-bold text-ink">Daftar temuan</h3>
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-500">Memuat temuan...</p>
          ) : findings.length === 0 ? (
            <p className="py-6 text-center text-sm font-medium text-slate-500">Tidak ada temuan pada audit ini.</p>
          ) : (
            <ul className="flex flex-col">
              {findings.map((f) => {
                const item = getChecklistItem(f.itemId)
                const photo = findingPhoto(station, f)
                const isClosed = f.status === 'Closed'
                return (
                  <li key={f.id} className="flex items-start gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-[#F1F7EF]">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <SeverityBadge severity={f.severity} />
                        {isClosed ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D4F28]">
                            <Check className="size-3" aria-hidden />
                            Selesai
                          </span>
                        ) : (
                          <span className={cn('inline-flex items-center gap-1 text-[11px] font-semibold', f.daysRemaining >= 0 ? 'text-amber-800' : 'text-rose-700')}>
                            <Clock className="size-3" aria-hidden />
                            {f.daysRemaining >= 0 ? `Sisa ${f.daysRemaining} hari` : `Terlambat ${-f.daysRemaining} hari`}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <CalendarDays className="size-3" aria-hidden />
                          {f.dueDate}
                        </span>
                      </div>
                      <p className="mt-1 text-[13px] font-semibold leading-snug text-ink">{cleanItemTitle(item?.title)}</p>
                      <p className="line-clamp-2 text-xs leading-snug text-slate-500">{f.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(photo)}
                      title="Lihat foto bukti"
                      aria-label="Lihat foto bukti"
                      className="mt-0.5 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-[#4A7440] shadow-sm ring-1 ring-slate-200/60 transition-colors hover:bg-[#E4EFE0]"
                    >
                      <ImageIcon className="size-3.5" aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </Drawer>
  )
}
