import { ArrowRight, Eye, EyeOff, Lock, LoaderCircle, Mail, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { UserAccount } from '@/lib/audit-data'
import { login } from '@/services/audit-api'

/** Berkas diletakkan di frontend/public/ */
const LOGO_SRC = '/gapura-angkasa.png'
const BG_SRC = '/airport-services.jpg'

/* Input terang. Varian autofill (pilihan email tersimpan) dikunci ke warna putih + teks gelap
   agar tidak berubah gaya/tak terbaca saat browser mengisi otomatis. */
const INPUT =
  'h-12 w-full rounded-xl border border-slate-200/80 bg-white/85 pl-11 text-sm text-ink outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-primary focus:ring-4 focus:ring-sage/30 ' +
  '[&:-webkit-autofill]:[-webkit-text-fill-color:#1B2419] [&:-webkit-autofill]:[caret-color:#1B2419] [&:-webkit-autofill]:shadow-[inset_0_0_0_100px_#ffffff] [&:-webkit-autofill:focus]:shadow-[inset_0_0_0_100px_#ffffff]'

function Logo({ className }: { className: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <ShieldCheck className="size-12 text-primary" aria-hidden />
  return <img src={LOGO_SRC} alt="Gapura Airport Services" onError={() => setFailed(true)} className={className} draggable={false} />
}

export function LoginView({ onLogin }: { onLogin: (user: UserAccount) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [bgError, setBgError] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const { user } = await login(email.trim().toLowerCase(), password)
      onLogin(user)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk, silakan coba lagi')
      setSubmitting(false)
    }
  }

  return (
    <div style={{ colorScheme: 'light' }} className="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-gradient-to-br from-mist via-white to-sage-soft p-4 sm:p-8">
      {/* Latar: foto bandara diburamkan + lapisan terang agar kartu kaca tetap terbaca */}
      {!bgError && <img src={BG_SRC} alt="" aria-hidden onError={() => setBgError(true)} className="absolute inset-0 -z-20 size-full scale-110 object-cover blur-md" />}
      <div aria-hidden className="absolute inset-0 -z-10 bg-white/35" />
      <div aria-hidden className="absolute -left-32 -top-32 -z-10 size-[28rem] rounded-full bg-sage/30 blur-3xl" />
      <div aria-hidden className="absolute -bottom-40 -right-24 -z-10 size-[30rem] rounded-full bg-sage/25 blur-3xl" />

      <div className="grid w-full max-w-4xl overflow-hidden rounded-[1.75rem] border border-white/60 bg-white/55 shadow-[0_24px_60px_-24px_rgba(20,38,15,0.45)] backdrop-blur-2xl lg:min-h-[32rem] lg:grid-cols-[1fr_1fr]">
        {/* Panel logo */}
        <div className="hidden items-center justify-center border-r border-white/60 bg-white/40 px-10 py-12 lg:flex">
          <Logo className="w-64 max-w-full select-none object-contain" />
        </div>

        {/* Form */}
        <div className="flex flex-col justify-center px-6 py-10 sm:px-12">
          <div className="mb-8 flex justify-center lg:hidden">
            <Logo className="w-52 max-w-full select-none object-contain" />
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-ink">Selamat datang</h2>
          <p className="mt-1 text-sm text-ink-soft">Masuk untuk melanjutkan ke SSQ Audit Portal.</p>

          <form onSubmit={handleSubmit} aria-busy={submitting} className="mt-8 flex flex-col gap-5">
            <div>
              <label htmlFor="login-email" className="block text-[13px] font-semibold text-ink-soft">
                Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (error) setError(null)
                  }}
                  autoComplete="email"
                  autoFocus
                  inputMode="email"
                  placeholder="Masukkan email"
                  required
                  className={`${INPUT} pr-3.5`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-pass" className="block text-[13px] font-semibold text-ink-soft">
                Kata sandi
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  id="login-pass"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (error) setError(null)
                  }}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  required
                  className={`${INPUT} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink"
                >
                  {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="group mt-1 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-white shadow-[0_10px_20px_-10px_rgba(74,116,64,0.8)] transition-all hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
            >
              {submitting ? 'Memeriksa...' : 'Masuk'}
              {submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />}
            </button>
          </form>

          <p className="mt-8 text-center text-[11px] text-slate-500">© Gapura Airport Services</p>
        </div>
      </div>
    </div>
  )
}
