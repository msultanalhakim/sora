import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Download, ImageOff, Plus, SlidersHorizontal, ZoomIn } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ElementType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { getChecklistItem, getStation, type Photo, type SectionTone, type Severity } from '@/lib/audit-data'
import { cn } from '@/lib/utils'
import { Modal } from './ui'

export type Tone = 'success' | 'danger' | 'warning' | 'orange' | 'neutral' | 'info'

export const cleanItemTitle = (title?: string) => (title ?? '').replace(/^\d+(\.\d+)*\s+/, '')

/** Warna merek Sage Green dan turunannya (satu sumber agar grafik, progres, dan badge selalu senada). */
export const SAGE = { brand: '#96bf8a', dark: '#4A7440', darker: '#3B6132', forest: '#2D4F28', hover: '#7DA871', soft: '#E4EFE0', tint: '#F1F7EF', line: '#E5ECE3' }
export const AMBER = '#EAB308'
export const ROSE = '#F43F5E'

/** Skor kepatuhan untuk TEKS & garis tegas: hijau tua (>= 90), amber tua (>= 75), rose (di bawahnya). */
export function getComplianceHex(value: number): string {
  const v = Number(value) || 0
  return v >= 90 ? SAGE.dark : v >= 75 ? '#B45309' : '#E11D48'
}

/** Skor kepatuhan untuk ISIAN bidang/bar: sage merek (>= 90), amber (>= 75), rose (di bawahnya). */
export function getComplianceFill(value: number): string {
  const v = Number(value) || 0
  return v >= 90 ? SAGE.brand : v >= 75 ? AMBER : ROSE
}

export function getComplianceBgClass(value: number): string {
  const v = Number(value) || 0
  return v >= 90 ? 'bg-sage' : v >= 75 ? 'bg-amber-400' : 'bg-rose-500'
}

export function getFindingRatioBgClass(ratio: number): string {
  const r = Number(ratio) || 0
  return r >= 70 ? 'bg-rose-500' : r >= 40 ? 'bg-amber-400' : 'bg-sage'
}

/** Status semantik: Selesai = sage, Proses = amber, Terlambat/Kritis = rose, Terjadwal/Info = abu lembut. Tiap nada: [latar+teks, warna titik]. */
const TONES: Record<Tone, { pill: string; dot: string }> = {
  success: { pill: 'bg-[#E4EFE0] text-[#2D4F28]', dot: 'bg-[#4A7440]' },
  danger: { pill: 'bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  orange: { pill: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  warning: { pill: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  neutral: { pill: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' },
  info: { pill: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' },
}

/** Pill status penuh dengan titik warna di kiri teks (gaya referensi tabel modern). */
export function StatusBadge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const t = TONES[tone]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium', t.pill, className)}>
      <span className={cn('size-1.5 shrink-0 rounded-full', t.dot)} aria-hidden />
      {children}
    </span>
  )
}

/**
 * Warna klasifikasi temuan mengikuti gaya badge status sesi audit (soft + border tipis):
 * Major = merah (danger), Minor = oranye (warning), Observasi = abu-abu (netral).
 */
export const SEVERITY_STYLE: Record<Severity, { label: string; days: number; tone: string; chip: string; soft: string }> = {
  MAJOR: {
    label: 'Major',
    days: 60,
    tone: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-400/30',
    chip: 'border-danger/40 bg-danger/15 text-danger',
    soft: 'border-danger/25 bg-danger/10 text-danger',
  },
  MINOR: {
    label: 'Minor',
    days: 90,
    tone: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-400/30',
    chip: 'border-warning/50 bg-warning/20 text-warning-ink',
    soft: 'border-warning/30 bg-warning/10 text-warning-ink',
  },
  OBSERVATION: {
    label: 'Observation',
    days: 90,
    tone: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300/50',
    chip: 'border-slate-300 bg-slate-200 text-ink-soft',
    soft: 'border-slate-200 bg-slate-100 text-ink-soft',
  },
}

export function SeverityBadge({ severity, showLimit = false }: { severity: Severity; showLimit?: boolean }) {
  const { label, days, tone } = SEVERITY_STYLE[severity]
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', tone)}>
      {label}
      {showLimit ? ` (${days} hari)` : ''}
    </span>
  )
}

export function CodeBadge({ code, className }: { code: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md bg-[#F1F7EF] px-1.5 py-0.5 font-mono text-xs font-bold text-forest ring-1 ring-inset ring-[#E5ECE3]',
        className,
      )}
    >
      {code}
    </span>
  )
}

export function ScoreBar({ score }: { score: number | null }) {
  if (score === null) return <span className="text-slate-400">-</span>
  const bgClass = getComplianceBgClass(score)

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-ink">
      <span className={cn('size-2 rounded-full', bgClass)} aria-hidden />
      {score.toFixed(1)}%
    </span>
  )
}

export function RedGreenProgressBar({ value, className }: { value: number; className?: string }) {
  const clamped = Math.max(0, Math.min(100, value))
  const barColor = getComplianceBgClass(clamped)
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-[#E4EFE0]', className)}>
      <div className={cn('h-full rounded-full transition-all duration-300', barColor)} style={{ width: `${clamped}%` }} />
    </div>
  )
}

export function Card({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cn('rounded-2xl border border-slate-200/50 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.03)]', className)} {...props}>
      {children}
    </div>
  )
}

export function CardHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 px-5 pb-1 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h2 className="truncate text-[15px] font-bold tracking-tight text-slate-900" title={title}>{title}</h2>
        {description && <p className="mt-0.5 truncate text-xs leading-snug text-slate-500" title={description}>{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; icon?: ElementType }[]
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-full bg-[#F1F7EF] p-0.5">
      {options.map((o) => {
        const active = o.value === value
        const Icon = o.icon
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-all',
              active ? 'bg-white text-forest shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            {Icon && <Icon className="size-3.5" aria-hidden />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function FlatSelect({
  id,
  label,
  value,
  onChange,
  options,
  className,
  placeholder = 'Pilih...',
}: {
  id: string
  label?: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)

  // Dropdown dirender lewat portal agar tidak terpotong oleh modal / kontainer yang bisa di-scroll
  useLayoutEffect(() => {
    if (!open || !trigger.current) return
    const place = () => {
      const r = trigger.current!.getBoundingClientRect()
      const need = Math.min(options.length * 38 + 16, 256)
      const up = window.innerHeight - r.bottom < need + 12 && r.top > need + 12
      setRect({ left: r.left, top: up ? r.top : r.bottom, width: r.width, up })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!root.current?.contains(t) && !list.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation() // jangan ikut menutup modal di belakangnya
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const selected = options.find((o) => o.value === value)

  return (
    <div ref={root} className={cn('relative flex flex-col gap-1.5', className)}>
      {label && (
        <label
          id={`${id}-label`}
          onClick={() => setOpen((prev) => !prev)}
          className="cursor-pointer select-none text-xs font-semibold text-ink-soft"
        >
          {label}
        </label>
      )}
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border bg-white px-3 text-sm font-medium transition-all',
          open ? 'border-sage ring-2 ring-sage/30' : 'border-slate-200 hover:border-sage hover:bg-mist/60',
        )}
      >
        <span className={cn('truncate', selected ? 'text-ink' : 'font-normal text-slate-400')}>{selected?.label ?? placeholder}</span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-ink-soft transition-transform duration-150', open && 'rotate-180 text-primary')}
          aria-hidden
        />
      </button>

      {open &&
        rect &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            aria-labelledby={label ? `${id}-label` : undefined}
            style={{
              position: 'fixed',
              left: rect.left,
              width: rect.width,
              ...(rect.up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.top + 6 }),
            }}
            className="anim-pop z-[70] max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
          >
            {options.map((o) => {
              const isSelected = o.value === value
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(o.value)
                    setOpen(false)
                    trigger.current?.focus()
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    isSelected ? 'bg-[#E4EFE0] font-semibold text-forest' : 'text-ink hover:bg-mist',
                  )}
                >
                  <span className="truncate">{o.label}</span>
                  {isSelected && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </div>
  )
}

export function InlineSelect({
  id,
  label,
  value,
  onChange,
  options,
  className,
  menuRight = false,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
  /** Menu dibuka rata kanan (untuk filter paling kanan di layar sempit) */
  menuRight?: boolean
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const selectedLabel = options.find((o) => o.value === value)?.label ?? value

  return (
    <div ref={root} className={cn('relative', className)}>
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-full bg-white px-3.5 text-xs shadow-sm ring-1 transition-all sm:gap-2 sm:text-[13px]',
          open ? 'ring-2 ring-sage/60' : 'ring-slate-200/60 hover:ring-sage/60',
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{label}</span>
          <span aria-hidden className="hidden h-3.5 w-px shrink-0 bg-slate-200 sm:block" />
          <span className="truncate font-medium text-ink">{selectedLabel}</span>
        </div>
        <ChevronDown
          className={cn('size-4 shrink-0 text-ink-soft transition-transform duration-150', open && 'rotate-180 text-primary')}
          aria-hidden
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={label}
          className={cn('anim-pop absolute top-full z-40 mt-1 max-h-64 w-full min-w-[11rem] overflow-y-auto rounded-2xl border border-slate-200/50 bg-white p-1.5 shadow-lg sm:min-w-[12rem]', menuRight ? 'right-0 sm:left-0 sm:right-auto' : 'left-0')}
        >
          {options.map((o) => {
            const isSelected = o.value === value
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(o.value)
                  setOpen(false)
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors',
                  isSelected
                    ? 'bg-[#E4EFE0] font-semibold text-forest'
                    : 'text-ink hover:bg-mist',
                )}
              >
                <span className="truncate">{o.label}</span>
                {isSelected && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function MultiSelect({
  label,
  allLabel,
  options,
  selected,
  onChange,
  className,
  menuRight = false,
}: {
  label: string
  allLabel: string
  options: string[]
  selected: string[]
  onChange: (v: string[]) => void
  className?: string
  menuRight?: boolean
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const allSelected = selected.length === 0
  const summary = allSelected ? allLabel : selected.length <= 2 ? selected.join(', ') : `${selected.length} dipilih`

  function toggle(opt: string) {
    const isChecked = selected.includes(opt)
    const next = isChecked ? selected.filter((s) => s !== opt) : [...selected, opt]
    onChange(next.length === options.length ? [] : next)
  }

  return (
    <div ref={root} className={cn('relative', className)}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-full bg-white px-3.5 text-xs shadow-sm ring-1 transition-all sm:gap-2 sm:text-[13px]',
          open ? 'ring-2 ring-sage/60' : 'ring-slate-200/60 hover:ring-sage/60',
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{label}</span>
          <span aria-hidden className="hidden h-3.5 w-px shrink-0 bg-slate-200 sm:block" />
          <span className="truncate font-medium text-ink">{summary}</span>
        </div>
        <ChevronDown
          className={cn('size-4 shrink-0 text-ink-soft transition-transform duration-150', open && 'rotate-180 text-primary')}
          aria-hidden
        />
      </button>

      {open && (
        <div
          role="group"
          aria-label={label}
          className={cn('anim-pop absolute top-full z-40 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200/50 bg-white p-1.5 shadow-lg', menuRight ? 'right-0 sm:left-0 sm:right-auto' : 'left-0')}
        >
          <button
            type="button"
            onClick={() => onChange([])}
            className={cn(
              'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors',
              allSelected ? 'bg-[#E4EFE0] font-semibold text-forest' : 'font-medium text-ink hover:bg-mist',
            )}
          >
            <span
              className={cn(
                'flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors',
                allSelected ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white',
              )}
            >
              {allSelected && <Check className="size-3 stroke-[3]" aria-hidden />}
            </span>
            <span className="truncate">{allLabel}</span>
          </button>

          <div className="my-1.5 h-px bg-slate-100" />

          <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
            {options.map((opt) => {
              const checked = selected.includes(opt)
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggle(opt)}
                  className={cn(
                    'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors',
                    checked ? 'bg-[#E4EFE0] font-semibold text-ink' : 'text-ink-soft hover:bg-mist',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors',
                      checked ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white',
                    )}
                  >
                    {checked && <Check className="size-3 stroke-[3]" aria-hidden />}
                  </span>
                  <span className="truncate">{opt}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function photoBadge(photo: Photo) {
  if (photo.result === 'C') return <StatusBadge tone="success">Conformity</StatusBadge>
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {photo.severity && <SeverityBadge severity={photo.severity} />}
      <StatusBadge tone={photo.findingStatus === 'Closed' ? 'success' : photo.findingStatus === 'In Process' ? 'orange' : 'danger'}>
        {photo.findingStatus}
      </StatusBadge>
    </div>
  )
}

/** Badge hasil pemeriksaan pada kartu foto: Conformity / Non-Conformity. */
export function resultBadge(photo: Photo) {
  return photo.result === 'C' ? <StatusBadge tone="success">Conformity</StatusBadge> : <StatusBadge tone="danger">Non-Conformity</StatusBadge>
}

export function PhotoFrame({ src, alt, className, children }: { src: string; alt: string; className?: string; children?: ReactNode }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const failed = failedSrc === src
  return (
    <span className={cn('relative block aspect-[16/10] w-full overflow-hidden bg-slate-100', className)}>
      {failed ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-sm text-slate-500">
          <ImageOff className="size-6" aria-hidden />
          Foto belum tersedia
        </span>
      ) : (
        <img key={src} src={src} alt={alt} loading="lazy" onError={() => setFailedSrc(src)} className="anim-fade absolute inset-0 h-full w-full object-cover" />
      )}
      {children}
    </span>
  )
}

/**
 * Poin: Memuat teks bagian bawah modal PhotoLightbox agar lebih elegan, terstruktur rapi, 
 * dan tidak dijejer berderet begitu saja.
 */
export function PhotoLightbox({ photo, onClose }: { photo: Photo | null; onClose: () => void }) {
  const item = photo ? getChecklistItem(photo.itemId) : undefined
  const station = photo ? getStation(photo.station) : undefined
  return (
    <Modal open={photo !== null} onClose={onClose} title="Bukti Foto" size="lg" bare>
      {photo && (
        <div className="flex flex-col">
          <PhotoFrame src={photo.src} alt="Bukti foto" className="max-h-[60vh]" />
          <div className="flex flex-col gap-4 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CodeBadge code={photo.station} />
              </div>
              <div>{photoBadge(photo)}</div>
            </div>

            {/* Tanpa label judul, langsung menampilkan teks judul item */}
            <div className="flex flex-col gap-1">
              <p className="text-base font-bold leading-snug text-ink">{cleanItemTitle(item?.title).split('\n')[0]}</p>
            </div>

            <div className="flex flex-col gap-1.5 rounded-2xl bg-[#F7F9F6] p-4">
              <span className="text-xs font-semibold text-ink-soft">{photo.result === 'C' ? 'Catatan' : 'Rincian ketidaksesuaian'}</span>
              <p className="text-sm leading-relaxed text-slate-700">{photo.note}</p>
            </div>

            {/* Auditor, Waktu, dan Stasiun dipisah masing-masing baris/elemen biar rapi */}
            <div className="flex flex-col gap-2 rounded-2xl bg-[#F7F9F6] p-4 text-xs">
              <div className="flex items-center justify-between border-b border-dotted border-slate-200 pb-2">
                <span className="font-semibold text-slate-500">Auditor Pelapor</span>
                <span className="font-bold text-ink">{photo.auditor}</span>
              </div>
              <div className="flex items-center justify-between border-b border-dotted border-slate-200 pb-2">
                <span className="font-semibold text-slate-500">Waktu Sesi Audit</span>
                <span className="font-bold text-ink">{photo.date}</span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-slate-500">Cabang Bandara</span>
                <span className="font-bold text-primary">{station?.name} ({photo.station})</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function PhotoThumb({ photo, onOpen }: { photo: Photo; onOpen: (p: Photo) => void }) {
  const item = getChecklistItem(photo.itemId)
  const headline = cleanItemTitle(item?.title).split('\n')[0]
  return (
    <Card className="group flex flex-col overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-10px_rgba(45,79,40,0.22)]">
      <button type="button" onClick={() => onOpen(photo)} className="relative block w-full cursor-pointer p-2 text-left" aria-label={`Buka bukti foto ${headline}`}>
        <PhotoFrame src={photo.src} alt={`Bukti foto ${headline}`} className="aspect-[4/3] rounded-xl">
          <span className="absolute left-2.5 top-2.5 inline-flex items-center rounded-full bg-white/95 px-2.5 py-0.5 font-mono text-xs font-extrabold text-forest shadow-sm">{photo.station}</span>
          <span className="absolute inset-0 flex items-center justify-center bg-ink/0 text-white opacity-0 transition-all group-hover:bg-ink/30 group-hover:opacity-100">
            <ZoomIn className="size-6" aria-hidden />
          </span>
        </PhotoFrame>
      </button>
      <div className="flex flex-1 flex-col gap-1.5 px-3.5 pb-3.5 pt-1">
        <div className="flex items-center justify-between gap-2">{resultBadge(photo)}</div>
        <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink">{headline || 'Bukti foto'}</h3>
        <p className="mt-auto pt-1 text-[11px] text-slate-500">
          {photo.auditor}
          <span aria-hidden className="mx-1.5 text-slate-300">·</span>
          {photo.date}
        </p>
      </div>
    </Card>
  )
}

/** Header kolom yang dapat diurutkan A-Z / Z-A. */
export function SortTh({
  label,
  active,
  asc,
  onSort,
  className,
}: {
  label: string
  active: boolean
  asc: boolean
  onSort: () => void
  className?: string
}) {
  const Icon = !active ? ArrowUpDown : asc ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={active ? (asc ? 'ascending' : 'descending') : 'none'} className={cn('text-left font-semibold', className)}>
      <button
        type="button"
        onClick={onSort}
        title={active ? (asc ? 'Urut A-Z, klik untuk Z-A' : 'Urut Z-A, klik untuk A-Z') : 'Urutkan A-Z'}
        className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-md py-0.5 transition-colors hover:text-primary', active && 'text-primary')}
      >
        {label}
        <Icon className={cn('size-3', !active && 'text-slate-300')} aria-hidden />
      </button>
    </th>
  )
}

/** Judul kelompok sub-list di atas child-list. Hanya penanda (tidak dijawab), tanpa nomor. */
export function GroupHeader({ title, reference, tone, progress, open, onToggle }: { code?: string; title: string; reference?: string; tone?: SectionTone; progress?: { done: number; total: number }; open?: boolean; onToggle?: () => void }) {
  const toggle = onToggle ? { onClick: onToggle, 'aria-expanded': open !== false, role: 'button' as const, tabIndex: 0, onKeyDown: (e: { key: string; preventDefault: () => void }) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle()) } : {}
  return (
    <div {...toggle} className={cn('flex items-center justify-between gap-3 px-4 py-2 sm:px-5', tone?.sub ?? 'bg-sage-soft/50', onToggle && 'cursor-pointer transition-colors hover:brightness-[0.98]')}>
      <div className="min-w-0">
        <p className="text-sm font-bold leading-snug text-primary">{cleanItemTitle(title)}</p>
        {reference && <p className="mt-0.5 text-[11px] font-medium text-slate-500">{reference}</p>}
      </div>
      {progress && (
        <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums', progress.done === progress.total ? 'bg-primary text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200')}>
          {progress.done}/{progress.total}
        </span>
      )}
      {onToggle && <ChevronDown className={cn('size-4 shrink-0 text-slate-400 transition-transform duration-300', open !== false && 'rotate-180')} aria-hidden />}
    </div>
  )
}

const ROMAN = /^\s*(?:x{0,1}(?:ix|iv|v?i{0,3}))\.\s+/i
const LETTER = /^\s*[a-z]\.\s+/

/**
 * Teks ketentuan checklist: kalimat utama, lalu butir romawi (i., ii., iii., ...) sebagai daftar menjorok yang rapi,
 * dan sub-butir huruf (a., b., ...) menjorok lebih dalam di bawah butirnya. Nomor urut list/sub-list tidak ditampilkan.
 */
export function ItemText({ title, className }: { title?: string; className?: string }) {
  let text = cleanItemTitle(title).trim()
  // Butir romawi yang ditulis dalam satu baris dipecah juga (hanya bila minimal "i." dan "ii." sama-sama ada)
  if (!text.includes('\n') && /\si\.\s/.test(text) && /\sii\.\s/.test(text)) text = text.replace(/\s+(?=(?:x?(?:ix|iv|v?i{1,3}))\.\s)/gi, '\n')
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const main: string[] = []
  const points: { mark: string; body: string; subs: { mark: string; body: string }[] }[] = []
  const letters: { mark: string; body: string }[] = [] // sub-butir huruf tanpa butir romawi di atasnya
  for (const l of lines) {
    const m = l.match(ROMAN)
    const lm = !m ? l.match(LETTER) : null
    if (m && m[0].trim().length > 1) points.push({ mark: m[0].trim(), body: l.slice(m[0].length), subs: [] })
    else if (lm) {
      const sub = { mark: lm[0].trim(), body: l.slice(lm[0].length) }
      if (points.length) points[points.length - 1].subs.push(sub)
      else letters.push(sub)
    } else if (letters.length) letters[letters.length - 1].body += ` ${l}`
    else if (points.length) {
      const last = points[points.length - 1]
      if (last.subs.length) last.subs[last.subs.length - 1].body += ` ${l}`
      else last.body += ` ${l}`
    } else main.push(l)
  }
  const subList = (subs: { mark: string; body: string }[]) => (
    <ol className="mt-1 flex flex-col gap-1">
      {subs.map((sb, j) => (
        <li key={j} className="flex gap-2">
          <span className="w-5 shrink-0 text-right font-semibold text-primary/60">{sb.mark}</span>
          <span className="min-w-0">{sb.body}</span>
        </li>
      ))}
    </ol>
  )
  return (
    <div className={cn('text-[13px] leading-relaxed text-ink', className)}>
      {main.length > 0 && <p>{main.join(' ')}</p>}
      {letters.length > 0 && <div className="mt-1.5 text-slate-600">{subList(letters)}</div>}
      {points.length > 0 && (
        <ol className="mt-1.5 flex flex-col gap-1 text-slate-600">
          {points.map((pt, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="w-6 shrink-0 text-right font-semibold text-primary/70">{pt.mark}</span>
              <span className="min-w-0">
                {pt.body}
                {pt.subs.length > 0 && subList(pt.subs)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}


/** Bar progres mini: track sage-soft, isi sage (selesai penuh = hijau tua). Dipakai di tabel & daftar prioritas. */
export function MiniProgress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      aria-label={label ?? 'Progres'}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-[#E4EFE0]', className)}
    >
      <div className={cn('h-full rounded-full transition-all duration-500', v >= 100 ? 'bg-primary' : 'bg-sage')} style={{ width: `${v}%` }} />
    </div>
  )
}

/** Cincin progres radial. `color` default sage merek; angka di tengah (children) atau persen otomatis. */
export function ScoreRing({ value, size = 44, stroke = 5, color = SAGE.brand, children }: { value: number | null; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const w = stroke * 2.2
  const r = (100 - w) / 2
  const circ = 2 * Math.PI * r
  const v = value === null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={value === null ? 'Belum ada skor' : `${Math.round(v)} persen`}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke={SAGE.soft} strokeWidth={w} />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ - (circ * v) / 100} className="transition-all duration-700" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-[11px] font-bold tabular-nums text-ink">{children ?? (value === null ? '-' : Math.round(v))}</div>
    </div>
  )
}

/** Tab horizontal ringkas dengan garis bawah hijau. `count` opsional di sisi kanan label. */
export function Tabs<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; count?: number; icon?: ElementType }[]
  label: string
  className?: string
}) {
  return (
    <div role="tablist" aria-label={label} className={cn('scrollbar-thin flex max-w-full gap-1 overflow-x-auto border-b border-line', className)}>
      {options.map((o) => {
        const active = o.value === value
        const Icon = o.icon
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              '-mb-px inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 text-[13px] font-semibold transition-colors',
              active ? 'border-primary text-forest' : 'border-transparent text-slate-500 hover:text-ink',
            )}
          >
            {Icon && <Icon className="size-3.5" aria-hidden />}
            {o.label}
            {o.count !== undefined && (
              <span className={cn('rounded-full px-1.5 text-[11px] font-bold leading-4 tabular-nums', active ? 'bg-[#E4EFE0] text-forest' : 'bg-slate-100 text-slate-500')}>{o.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Chip pilihan cepat (pill): aktif = hijau tua + teks putih. Dipakai di toolbar filter. */
export function Chip({ active, onClick, children, count, tone = 'default' }: { active: boolean; onClick: () => void; children: ReactNode; count?: number; tone?: 'default' | 'alert' }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors',
        active
          ? 'bg-primary text-white'
          : tone === 'alert'
            ? 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-400/30 hover:bg-rose-100'
            : 'bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-mist hover:text-forest',
      )}
    >
      {children}
      {count !== undefined && <span className={cn('tabular-nums', active ? 'text-white/80' : 'text-slate-400')}>{count}</span>}
    </button>
  )
}

/* ------------------------------------------------------------------------------------------ */
/*  Primitif toolbar kapsul & sparkline (dipakai dashboard, sesi, dan semua tabel)             */
/* ------------------------------------------------------------------------------------------ */

/** Kelas dasar pill putih toolbar: kapsul penuh, bayangan halus, tanpa border kaku. */
export const PILL = 'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3.5 text-xs font-medium text-ink shadow-sm ring-1 ring-slate-200/60 transition-all hover:ring-sage/60'

/** Tombol ikon bulat (tambah, filter lanjutan, ekspor). `primary` = tombol aksi utama hijau tua. */
export function IconCircle({ children, onClick, label, primary, disabled, pressed }: { children: ReactNode; onClick?: () => void; label: string; primary?: boolean; disabled?: boolean; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        primary ? 'bg-[#4A7440] text-white hover:bg-[#3B6132]' : pressed ? 'bg-[#E4EFE0] text-forest ring-1 ring-sage/50' : 'bg-white text-ink-soft ring-1 ring-slate-200/60 hover:text-forest hover:ring-sage/60',
      )}
    >
      {children}
    </button>
  )
}

/** Kolom pencarian kapsul. */
export function SearchPill({ value, onChange, placeholder, id, className }: { value: string; onChange: (v: string) => void; placeholder: string; id?: string; className?: string }) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 fill-none stroke-slate-400" strokeWidth={2} strokeLinecap="round">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        id={id}
        type="search"
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-full bg-white pl-10 pr-4 text-[13px] text-ink shadow-sm outline-none ring-1 ring-slate-200/60 transition-all placeholder:text-slate-400 focus:ring-2 focus:ring-sage/70"
      />
    </div>
  )
}

/** Mini sparkline halus (spline) dengan area gradien tipis. Murni SVG, tanpa pustaka grafik. */
export function Sparkline({ values, color = SAGE.brand, width = 96, height = 40, id }: { values: (number | null)[]; color?: string; width?: number; height?: number; id: string }) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null)
  if (pts.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="shrink-0">
        <line x1="4" x2={width - 4} y1={height / 2} y2={height / 2} stroke={SAGE.soft} strokeWidth="2" strokeDasharray="3 4" strokeLinecap="round" />
      </svg>
    )
  }
  const min = Math.min(...pts.map((p) => p.v))
  const max = Math.max(...pts.map((p) => p.v))
  const span = max - min || 1
  const n = values.length - 1 || 1
  const pad = 4
  const xy = pts.map((p) => [pad + (p.i / n) * (width - pad * 2), height - pad - ((p.v - min) / span) * (height - pad * 2 - 2)] as const)
  // Spline Catmull-Rom -> Bezier agar kurva mulus
  let d = `M ${xy[0][0]} ${xy[0][1]}`
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[i - 1] ?? xy[i]
    const p1 = xy[i]
    const p2 = xy[i + 1]
    const p3 = xy[i + 2] ?? p2
    d += ` C ${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6}, ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6}, ${p2[0]} ${p2[1]}`
  }
  const last = xy[xy.length - 1]
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id={`spk-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L ${last[0]} ${height} L ${xy[0][0]} ${height} Z`} fill={`url(#spk-${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="#fff" stroke={color} strokeWidth="2" />
    </svg>
  )
}

/** Pilihan kolom tabel (kapsul "Kolom"): semua kolom tercentang di awal; pengguna menyembunyikan kolom yang tidak perlu. */
export function ColumnsPill({ columns, visible, onChange, label = 'Kolom' }: { columns: { key: string; label: string }[]; visible: string[]; onChange: (v: string[]) => void; label?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const toggle = (key: string) => {
    const on = visible.includes(key)
    // Minimal satu kolom tetap tampil
    if (on && visible.length === 1) return
    onChange(on ? visible.filter((k) => k !== key) : columns.map((c) => c.key).filter((k) => k === key || visible.includes(k)))
  }
  return (
    <div ref={root} className="relative">
      <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(PILL, 'cursor-pointer', open && 'ring-2 ring-sage/60')}>
        {label}
        {visible.length < columns.length && <span className="rounded-full bg-[#E4EFE0] px-1.5 text-[10px] font-bold text-forest">{visible.length}/{columns.length}</span>}
        <ChevronDown className={cn('size-4 text-ink-soft transition-transform duration-150', open && 'rotate-180 text-primary')} aria-hidden />
      </button>
      {open && (
        <div role="group" aria-label="Kolom yang ditampilkan" className="anim-pop absolute left-0 top-full z-40 mt-1 w-56 rounded-2xl border border-slate-200/50 bg-white p-1.5 shadow-lg">
          {columns.map((c) => {
            const on = visible.includes(c.key)
            return (
              <button key={c.key} type="button" onClick={() => toggle(c.key)} className={cn('flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-left text-sm transition-colors', on ? 'font-medium text-ink hover:bg-mist' : 'text-slate-500 hover:bg-mist')}>
                <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors', on ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white')}>
                  {on && <Check className="size-3 stroke-[3]" aria-hidden />}
                </span>
                <span className="truncate">{c.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * Toolbar tabel gaya referensi: deretan pill filter (children), kolom pencarian kapsul, lalu di pojok kanan
 * tombol bulat Tambah (+) dan Filter lanjutan (atur ulang), serta pill Export.
 */
export function TableToolbar({
  children,
  search,
  onAdd,
  addLabel = 'Tambah data',
  onReset,
  resetActive,
  onExport,
  exportLabel = 'Unduh data tabel sebagai CSV',
}: {
  children?: ReactNode
  search: ReactNode
  onAdd?: () => void
  addLabel?: string
  /** Mengatur ulang seluruh filter; tombol menyala bila ada filter aktif */
  onReset?: () => void
  resetActive?: boolean
  onExport?: () => void
  exportLabel?: string
}) {
  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      {children}
      <div className="min-w-56 flex-1 sm:max-w-md">{search}</div>
      <div className="ml-auto flex items-center gap-2">
        {onAdd && (
          <IconCircle label={addLabel} onClick={onAdd} primary>
            <Plus className="size-4" aria-hidden />
          </IconCircle>
        )}
        {onReset && (
          <IconCircle label="Filter lanjutan: atur ulang semua filter" onClick={onReset} pressed={resetActive}>
            <SlidersHorizontal className="size-4" aria-hidden />
          </IconCircle>
        )}
        {onExport && (
          <button type="button" onClick={onExport} title={exportLabel} className={cn(PILL, 'h-9 cursor-pointer px-4 font-semibold')}>
            <Download className="size-3.5 text-[#4A7440]" aria-hidden />
            Export
          </button>
        )}
      </div>
    </div>
  )
}

/** Kotak centang bulat-persegi bergaya sage untuk baris tabel. */
export function RowCheck({ checked, onChange, label, indeterminate }: { checked: boolean; onChange: () => void; label: string; indeterminate?: boolean }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        onChange()
      }}
      className={cn('flex size-[18px] cursor-pointer items-center justify-center rounded-md border transition-colors', checked || indeterminate ? 'border-[#4A7440] bg-[#4A7440] text-white' : 'border-slate-300 bg-white hover:border-sage')}
    >
      {checked && <Check className="size-3 stroke-[3]" aria-hidden />}
      {!checked && indeterminate && <span className="h-0.5 w-2 rounded bg-white" aria-hidden />}
    </button>
  )
}

/**
 * Tombol "Filter" tunggal: ikon + jumlah filter aktif. Klik membuka popover berisi seluruh kontrol filter halaman.
 * `children` = kontrol (InlineSelect/MultiSelect/dll.) yang disusun vertikal dengan label.
 */
export function FilterPopover({ activeCount, onReset, children, align = 'left', width = 'w-80' }: { activeCount: number; onReset?: () => void; children: ReactNode; align?: 'left' | 'right'; width?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(PILL, 'h-9 cursor-pointer px-4 font-semibold', (open || activeCount > 0) && 'ring-2 ring-sage/60')}
      >
        <SlidersHorizontal className="size-3.5 text-[#4A7440]" aria-hidden />
        Filter
        {activeCount > 0 && <span className="flex min-w-[18px] items-center justify-center rounded-full bg-[#4A7440] px-1 text-[10px] font-bold leading-[18px] text-white">{activeCount}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Filter" className={cn('anim-pop absolute top-full z-40 mt-2 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200/50 bg-white p-4 shadow-[0_12px_32px_-8px_rgba(27,36,25,0.18)]', width, align === 'right' ? 'right-0' : 'left-0')}>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-bold text-ink">Filter</p>
            {onReset && (
              <button type="button" disabled={activeCount === 0} onClick={onReset} className="cursor-pointer text-xs font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline">
                Atur ulang
              </button>
            )}
          </div>
          <div className="flex flex-col gap-3">{children}</div>
        </div>
      )}
    </div>
  )
}

/** Satu baris di dalam FilterPopover: label kecil di atas kontrol. */
export function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold text-slate-500">{label}</p>
      {children}
    </div>
  )
}
