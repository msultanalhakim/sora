import { BookMarked, Camera, LoaderCircle, RefreshCw } from 'lucide-react'
import type { Severity } from '@/lib/audit-data'
import { cn } from '@/lib/utils'

const SEVERITY_OPTIONS: { value: Severity; label: string; on: string; dot: string }[] = [
  { value: 'MAJOR', label: 'Major', on: 'bg-rose-600 text-white shadow-sm', dot: 'bg-rose-500' },
  { value: 'MINOR', label: 'Minor', on: 'bg-amber-500 text-white shadow-sm', dot: 'bg-amber-500' },
  { value: 'OBSERVATION', label: 'Observasi', on: 'bg-slate-600 text-white shadow-sm', dot: 'bg-slate-400' },
]

/** Pemilih tingkat temuan untuk Non-Conformity: pill segmented (Major / Minor / Observasi). */
export function SeverityPicker({ value, onChange, readOnly = false, inputId }: { value: Severity; onChange: (v: Severity) => void; readOnly?: boolean; inputId: string }) {
  return (
    <div>
      <span id={`${inputId}-label`} className="mb-1 block text-xs font-semibold text-ink-soft">
        Tingkat temuan
      </span>
      <div role="radiogroup" aria-labelledby={`${inputId}-label`} className="inline-flex gap-1 rounded-full bg-slate-100 p-1">
        {SEVERITY_OPTIONS.map((o) => {
          const active = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={readOnly}
              onClick={() => onChange(o.value)}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all disabled:cursor-default',
                active ? o.on : 'text-slate-600 hover:bg-white hover:text-ink',
              )}
            >
              {!active && <span className={cn('size-1.5 rounded-full', o.dot)} aria-hidden />}
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Isian bukti satu item, ringkas dalam satu baris: kolom teks + kotak foto.
 * Non-Conformity: rincian ketidaksesuaian wajib, foto opsional (dapat diunggah belakangan).
 * Conformity: catatan dan foto dokumentasi opsional.
 */
export function EvidenceFields({
  inputId,
  label,
  placeholder,
  noteRequired = false,
  notes,
  onNotes,
  photoUrl,
  photoName,
  uploading,
  onUpload,
  onPreview,
  readOnly = false,
  reference,
  onReference,
}: {
  inputId: string
  label: string
  placeholder: string
  /** Hanya teks yang wajib; foto selalu opsional. */
  noteRequired?: boolean
  notes: string
  onNotes: (v: string) => void
  photoUrl?: string
  photoName?: string
  uploading: boolean
  onUpload: (file: File | null) => void
  onPreview?: () => void
  readOnly?: boolean
  /** Referensi ketidaksesuaian (klausul/regulasi/manual yang dilanggar). Field tampil bila onReference diberikan. */
  reference?: string
  onReference?: (v: string) => void
}) {
  const noteMissing = noteRequired && !notes.trim()
  const pick = (
    <input
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => {
        onUpload(e.target.files?.[0] || null)
        e.target.value = ''
      }}
    />
  )

  return (
    <div className="flex items-stretch gap-2.5">
      <div className="min-w-0 flex-1">
        <label htmlFor={inputId} className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold text-ink-soft">
          {label}
          {noteMissing && <span className="text-[11px] font-bold text-danger">Wajib diisi</span>}
        </label>
        <textarea
          id={inputId}
          rows={2}
          value={notes}
          readOnly={readOnly}
          onChange={(e) => onNotes(e.target.value)}
          placeholder={placeholder}
          className={cn(
            'min-h-[4rem] w-full resize-y rounded-xl border bg-white px-3 py-2 text-sm leading-relaxed text-ink outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:ring-4 focus:ring-sage/30',
            noteMissing ? 'border-danger/50' : 'border-slate-200',
          )}
        />
        {onReference && (
          <div className="mt-2.5">
            <label htmlFor={`${inputId}-ref`} className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
              <BookMarked className="size-3.5 text-primary" aria-hidden />
              Referensi Ketidaksesuaian
              <span className="font-normal text-slate-400">(opsional)</span>
            </label>
            <input
              id={`${inputId}-ref`}
              type="text"
              maxLength={500}
              value={reference ?? ''}
              readOnly={readOnly}
              onChange={(e) => onReference(e.target.value)}
              placeholder="Mis. klausul / regulasi / manual standar yang dilanggar"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:ring-4 focus:ring-sage/30"
            />
          </div>
        )}
      </div>

      <div className="flex w-[4.75rem] shrink-0 flex-col sm:w-24">
        <span className="mb-1 text-xs font-semibold text-ink-soft">Foto</span>
        {uploading ? (
          <div role="status" aria-live="polite" className="flex h-16 flex-1 items-center justify-center rounded-xl border border-sage bg-sage-soft/40">
            <LoaderCircle className="size-5 animate-spin text-primary" aria-label="Mengunggah foto" />
          </div>
        ) : photoUrl ? (
          <div className="group relative h-16 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <button type="button" onClick={onPreview} aria-label="Lihat foto" title={photoName || 'Lihat foto'} className="size-full cursor-zoom-in">
              <img src={photoUrl} alt="Foto bukti" className="size-full object-cover" />
            </button>
            {!readOnly && (
              <label title="Ganti foto" className="absolute bottom-1 right-1 inline-flex size-6 cursor-pointer items-center justify-center rounded-md bg-white/90 text-ink-soft shadow-sm transition-colors hover:text-primary">
                <RefreshCw className="size-3" aria-hidden />
                {pick}
              </label>
            )}
          </div>
        ) : readOnly ? (
          <div className="flex h-16 flex-1 items-center justify-center rounded-xl border border-dashed border-slate-300 text-[11px] text-slate-400">-</div>
        ) : (
          <label className="flex h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-slate-300 bg-mist/30 text-center transition-colors hover:border-primary hover:bg-sage-soft/40">
            <Camera className="size-4 text-primary" aria-hidden />
            <span className="text-[10px] font-semibold leading-tight text-slate-500">Opsional</span>
            {pick}
          </label>
        )}
      </div>
    </div>
  )
}
