import { Check, Eye, EyeOff, KeyRound, LoaderCircle } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { changePassword } from '@/services/audit-api'
import { Modal } from '../ui'

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  hint,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
  hint?: string
}) {
  const [show, setShow] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-ink-soft">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Masukkan kata sandi"
          className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-3 pr-11 text-sm text-ink outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
          className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-mist"
        >
          {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      </div>
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  )
}

/** Pengaturan akun (desktop): ganti kata sandi. */
export function ChangePasswordModal({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged?: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (open) {
      setCurrent('')
      setNext('')
      setConfirm('')
      setError(null)
      setDone(false)
    }
  }, [open])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (next.length < 8) return setError('Kata sandi baru minimal 8 karakter')
    if (next !== confirm) return setError('Konfirmasi kata sandi tidak sama')
    if (next === current) return setError('Kata sandi baru harus berbeda dari yang lama')
    setBusy(true)
    try {
      await changePassword(current, next)
      setDone(true)
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengganti kata sandi')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pengaturan Akun"
      description="Ganti kata sandi untuk menjaga keamanan akun Anda."
    >
      {done ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Check className="size-6" aria-hidden />
          </span>
          <p className="text-sm font-semibold text-ink">Kata sandi berhasil diperbarui</p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            Selesai
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3.5 pb-3">
          <PasswordField id="pw-current" label="Kata sandi saat ini" value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordField id="pw-new" label="Kata sandi baru" value={next} onChange={setNext} autoComplete="new-password" hint="Minimal 8 karakter." />
          <PasswordField id="pw-confirm" label="Ulangi kata sandi baru" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {error && (
            <p role="alert" className="rounded-xl bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger">
              {error}
            </p>
          )}
          <div className="mt-1 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-ink-soft hover:bg-mist/50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy || !current || !next || !confirm}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />}
              Simpan
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
