import { Pencil, Power, RotateCcw, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const BTN =
  'group relative inline-flex size-10 cursor-pointer md:size-8 items-center justify-center rounded-full border border-transparent text-slate-500 transition-colors focus-visible:outline-2'

function IconButton({
  label,
  onClick,
  tone,
  children,
}: {
  label: string
  onClick: () => void
  tone: 'default' | 'danger' | 'primary'
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        BTN,
        tone === 'default' && 'hover:border-slate-200 hover:bg-mist hover:text-ink',
        tone === 'primary' && 'hover:border-primary/25 hover:bg-primary/10 hover:text-primary',
        tone === 'danger' && 'hover:border-red-200 hover:bg-red-50 hover:text-red-600',
      )}
    >
      {children}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11px] font-medium text-white group-hover:block group-focus-visible:block">
        {label}
      </span>
    </button>
  )
}

/** Aksi baris master data: Edit, Deactivate/Activate, dan Delete (disembunyikan bila data sudah dipakai). */
export function RowActions({
  active,
  onEdit,
  onToggle,
  onDelete,
  inUse = false,
}: {
  active: boolean
  onEdit: () => void
  onToggle: () => void
  onDelete: () => void
  /** Data sudah dipakai audit/relasi: tombol hapus disembunyikan, hanya bisa Deactivate. */
  inUse?: boolean
}) {
  return (
    <div className="inline-flex items-center justify-end gap-1 md:gap-0.5">
      <IconButton label="Edit" onClick={onEdit} tone="default">
        <Pencil className="size-4" aria-hidden />
      </IconButton>
      <IconButton label={active ? 'Deactivate' : 'Activate'} onClick={onToggle} tone={active ? 'default' : 'primary'}>
        {active ? <Power className="size-4" aria-hidden /> : <RotateCcw className="size-4" aria-hidden />}
      </IconButton>
      {!inUse && (
        <IconButton label="Delete" onClick={onDelete} tone="danger">
          <Trash2 className="size-4" aria-hidden />
        </IconButton>
      )}
    </div>
  )
}

/** Badge status yang bersih: titik berwarna + teks. */
export function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
        active ? 'bg-[#E4EFE0] text-[#2D4F28]' : 'bg-slate-100 text-slate-600',
      )}
    >
      <span className={cn('size-1.5 rounded-full', active ? 'bg-[#4A7440]' : 'bg-slate-400')} aria-hidden />
      {active ? 'Active' : 'Deactivated'}
    </span>
  )
}
