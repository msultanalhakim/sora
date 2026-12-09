import type { AuditStatus, Station } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import type { Tone } from './shared'

export function auditTone(status: Station['status']): Tone {
  switch (status) {
    case 'CLOSED':
      return 'success'
    case 'IN_PROCESS':
    case 'OPEN':
      return 'orange'
    case 'DRAFT':
      return 'neutral'
    default:
      return 'neutral'
  }
}

/**
 * Poin 18: Urutan prioritas status audit cabang
 * 1: OPEN (Paling atas)
 * 2: IN_PROCESS
 * 3: DRAFT
 * 4: CLOSED (Paling bawah)
 */
export function getAuditStatusSortOrder(status: AuditStatus): number {
  switch (status) {
    case 'OPEN':
      return 1
    case 'IN_PROCESS':
      return 2
    case 'DRAFT':
      return 3
    case 'CLOSED':
      return 4
    default:
      return 5
  }
}

/** Gaya tiap status audit: pill (latar+teks), titik, dan latar baris lembut. Empat status, empat warna yang kontras. */
export const AUDIT_STATUS_STYLE: Record<string, { label: string; pill: string; dot: string; row: string }> = {
  NOT_AUDITED: { label: 'Tidak Dijadwalkan', pill: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400', row: '' },
  DRAFT: { label: 'Draft', pill: 'bg-sky-100 text-sky-800', dot: 'bg-sky-500', row: 'bg-sky-50/70 hover:bg-sky-100/70' },
  OPEN: { label: 'Open', pill: 'bg-amber-100 text-amber-800', dot: 'bg-amber-500', row: 'bg-amber-50/70 hover:bg-amber-100/60' },
  CLOSED: { label: 'Closed', pill: 'bg-[#DCEBD6] text-[#2D4F28]', dot: 'bg-[#4A7440]', row: 'bg-[#F1F7EF] hover:bg-[#E4EFE0]' },
}

/** Kunci gaya: sesi OPEN dan IN_PROCESS sama-sama tampil sebagai "Open". */
export const auditStyleKey = (status: Station['status']) => (status === 'IN_PROCESS' ? 'OPEN' : status)

/** Badge status audit: Tidak Dijadwalkan / Draft / Open / Closed. Rincian NC dan progres ditampilkan di tempat lain. */
export function AuditStatusBadge({ station }: { station: Station }) {
  const st = AUDIT_STATUS_STYLE[auditStyleKey(station.status)] ?? AUDIT_STATUS_STYLE.NOT_AUDITED
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${st.pill}`}>
      <span className={`size-1.5 shrink-0 rounded-full ${st.dot}`} aria-hidden />
      {st.label}
    </span>
  )
}

/** Jumlah temuan per tingkat: tiga chip angka kecil berwarna lembut (Major / Minor / Observasi); nol dibuat pudar. */
export function SeverityCounts({ major, minor, obs, className = '' }: { major: number; minor: number; obs: number; className?: string }) {
  const items = [
    { label: 'Major', n: major, on: 'bg-rose-50 text-rose-700' },
    { label: 'Minor', n: minor, on: 'bg-amber-50 text-amber-800' },
    { label: 'Observasi', n: obs, on: 'bg-slate-100 text-slate-700' },
  ]
  return (
    <span role="group" aria-label={`Temuan: ${major} Major, ${minor} Minor, ${obs} Observasi`} className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
      {items.map((it) => (
        <span key={it.label} title={`${it.label}: ${it.n}`} className={`inline-flex size-7 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${it.n > 0 ? it.on : 'bg-white/60 text-slate-300'}`}>
          {it.n}
        </span>
      ))}
    </span>
  )
}

/** Penanda audit/cabang ISAGO. Tidak tampil bila bukan ISAGO. */
export function IsagoBadge({ show, className }: { show?: boolean; className?: string }) {
  if (!show) return null
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-violet-700', className)} title="Audit dengan ceklis ISAGO">
      ISAGO
    </span>
  )
}
