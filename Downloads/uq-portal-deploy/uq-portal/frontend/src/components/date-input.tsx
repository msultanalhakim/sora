import { CalendarDays } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

const isoToText = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')

/** "dd/mm/yyyy" -> "yyyy-mm-dd" bila tanggalnya nyata (mis. 31/02 ditolak), selain itu ''. */
function textToIso(text: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
  if (!m) return ''
  const d = Number(m[1])
  const mo = Number(m[2])
  const y = Number(m[3])
  const dt = new Date(y, mo - 1, d)
  if (y < 1990 || dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return ''
  return `${m[3]}-${m[2]}-${m[1]}`
}

/** Ketik otomatis berformat dd/mm/yyyy dari angka saja. */
const maskText = (raw: string) => {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join('/')
}

/**
 * Input tanggal berformat tetap dd/mm/yyyy (tidak bergantung bahasa browser), dengan tombol kalender.
 * Nilai yang dikirim ke induk selalu ISO (yyyy-mm-dd) atau '' bila belum lengkap/tidak valid.
 */
export function DateInput({ id, value, onChange, min, className }: { id: string; value: string; onChange: (iso: string) => void; min?: string; className?: string }) {
  const [text, setText] = useState(isoToText(value))
  const picker = useRef<HTMLInputElement>(null)

  // Sinkron bila nilai diubah dari luar (mis. dikosongkan), tanpa mengganggu ketikan yang belum lengkap
  useEffect(() => {
    if (value !== textToIso(text)) setText(isoToText(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const iso = textToIso(text)
  const invalid = text.length === 10 && (!iso || Boolean(min && iso < min))

  function handleText(raw: string) {
    const next = maskText(raw)
    setText(next)
    const v = textToIso(next)
    onChange(v && !(min && v < min) ? v : '')
  }

  return (
    <div className={cn('relative', className)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        value={text}
        aria-invalid={invalid || undefined}
        onChange={(e) => handleText(e.target.value)}
        className={cn(
          'h-11 w-full rounded-xl border bg-white pl-3.5 pr-11 text-sm tabular-nums text-ink outline-none transition-all placeholder:text-slate-400 focus:ring-4',
          invalid ? 'border-danger/60 focus:border-danger focus:ring-danger/10' : 'border-slate-200 focus:border-primary focus:ring-sage/30',
        )}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Buka kalender"
        onClick={() => {
          const el = picker.current
          if (!el) return
          if (typeof el.showPicker === 'function') el.showPicker()
          else el.focus()
        }}
        className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#F1F7EF] hover:text-primary"
      >
        <CalendarDays className="size-4" aria-hidden />
      </button>
      <input
        ref={picker}
        type="date"
        tabIndex={-1}
        aria-hidden
        min={min}
        value={iso}
        onChange={(e) => {
          setText(isoToText(e.target.value))
          onChange(e.target.value)
        }}
        className="pointer-events-none absolute bottom-0 right-0 size-0 opacity-0"
      />
    </div>
  )
}
