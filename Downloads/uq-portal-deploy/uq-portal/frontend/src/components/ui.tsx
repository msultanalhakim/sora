import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

/** Tumpukan overlay: hanya overlay paling atas yang merespons Esc dan Tab. */
const stack: symbol[] = []

function useOverlay(onClose: () => void, panel: RefObject<HTMLDivElement | null>) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const id = Symbol('overlay')
    stack.push(id)
    const prevFocus = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel.current) return
      const f = Array.from(
        panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])'),
      )
      if (f.length === 0) {
        e.preventDefault()
        return
      }
      const first = f[0]
      const last = f[f.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      stack.splice(stack.indexOf(id), 1)
      document.body.style.overflow = prevOverflow
      prevFocus?.focus()
    }
  }, [panel])
}

function Layer({
  onClose,
  label,
  side,
  sheet = false,
  className,
  children,
}: {
  onClose: () => void
  label: string
  side: 'center' | 'right'
  /** Di layar kecil, dialog tampil sebagai bottom-sheet (lebih mudah dijangkau ibu jari). */
  sheet?: boolean
  className?: string
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  useOverlay(onClose, panel)
  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex',
        side === 'right' ? 'justify-end' : sheet ? 'items-end justify-center sm:items-center sm:p-4' : 'items-center justify-center p-4',
      )}
    >
      <div className="anim-fade absolute inset-0 bg-[#1B2419]/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cn('relative outline-none', side === 'right' ? 'anim-drawer h-full w-full' : sheet ? 'anim-sheet w-full' : 'anim-pop w-full', className)}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function CloseButton({ onClose, className }: { onClose: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Tutup"
      className={cn('inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-mist hover:text-slate-700', className)}
    >
      <X className="size-4" aria-hidden />
    </button>
  )
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  bare = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg'
  /** bare: tanpa header teks (untuk lightbox foto); judul tetap dibaca pembaca layar. */
  bare?: boolean
}) {
  if (!open) return null
  return (
    <Layer
      onClose={onClose}
      label={title}
      side="center"
      sheet={!bare}
      className={cn(
        'border border-line bg-white shadow-[0_20px_50px_-12px_rgba(27,36,25,0.28)]',
        bare
          ? 'max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl'
          : 'flex max-h-[92dvh] flex-col overflow-hidden rounded-t-xl border-b-0 sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl sm:border-b',
        size === 'lg' ? 'max-w-3xl' : 'max-w-md',
      )}
    >
      {bare ? (
        <>
          <h2 className="sr-only">{title}</h2>
          <CloseButton onClose={onClose} className="absolute right-3 top-3 z-10 border border-slate-200 bg-white/95" />
          {children}
        </>
      ) : (
        <>
          <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-slate-200 sm:hidden" aria-hidden />
          <div className="flex shrink-0 items-start gap-3 p-4 pb-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-bold tracking-tight text-slate-900">{title}</h2>
              {description && <p className="mt-0.5 text-[13px] leading-snug text-slate-500">{description}</p>}
            </div>
            <CloseButton onClose={onClose} className="-mr-1 -mt-1" />
          </div>
          {children && <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pb-4 pt-2">{children}</div>}
          {footer && (
            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              {footer}
            </div>
          )}
        </>
      )}
    </Layer>
  )
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  eyebrow,
  aside,
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  eyebrow?: ReactNode
  /** Elemen di sisi kanan judul (mis. cincin skor). */
  aside?: ReactNode
  /** Bilah aksi yang menempel di bawah panel. */
  footer?: ReactNode
  children: ReactNode
}) {
  if (!open) return null
  return (
    <Layer onClose={onClose} label={title} side="right" className="sm:max-w-lg">
      <div className="flex h-full flex-col border-l border-line bg-white shadow-2xl">
        <div className="relative flex shrink-0 items-center gap-3 border-b border-line bg-gradient-to-b from-[#F1F7EF] to-white py-3.5 pl-4 pr-12">
          <CloseButton onClose={onClose} className="absolute right-2.5 top-2.5" />
          <div className="min-w-0 flex-1">
            {eyebrow && <div className="mb-1.5 flex flex-wrap items-center gap-1.5">{eyebrow}</div>}
            <h2 className="text-base font-bold leading-tight tracking-tight text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
          {aside}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="shrink-0 border-t border-line bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </Layer>
  )
}


/**
 * Dialog konfirmasi ringkas: ikon, judul singkat, satu kalimat pesan, dan dua tombol.
 * tone "danger" memakai tanda seru merah (hapus / deactivate), "success" untuk aksi positif.
 */
export function AlertModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  tone = 'danger',
  busy = false,
  error,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  message: ReactNode
  confirmLabel: string
  tone?: 'danger' | 'success'
  busy?: boolean
  error?: string | null
}) {
  const Icon = tone === 'danger' ? CircleAlert : CircleCheck
  return (
    <Modal open={open} onClose={onClose} title={title} bare>
      <div className="flex flex-col items-center gap-3.5 p-5 pt-6 text-center">
        <span
          className={cn(
            'flex size-12 items-center justify-center rounded-full',
            tone === 'danger' ? 'bg-rose-50 text-rose-500' : 'bg-[#E4EFE0] text-primary',
          )}
        >
          <Icon className="size-7" aria-hidden />
        </span>
        <div className="flex flex-col gap-1.5">
          <h3 className="text-base font-bold text-ink">{title}</h3>
          <p className="text-sm leading-relaxed text-slate-500">{message}</p>
        </div>
        {error && (
          <p role="alert" className="w-full rounded-xl border border-danger/25 bg-danger/10 px-3 py-2 text-left text-xs font-medium text-danger">
            {error}
          </p>
        )}
        <div className="flex w-full gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-ink-soft hover:bg-mist disabled:opacity-60"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={cn(
              'inline-flex h-9 flex-1 cursor-pointer items-center justify-center rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-60',
              tone === 'danger' ? 'bg-danger hover:bg-rose-700' : 'bg-primary hover:bg-primary-hover',
            )}
          >
            {busy ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}
