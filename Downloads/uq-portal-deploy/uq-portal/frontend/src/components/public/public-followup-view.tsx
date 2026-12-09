import { ArrowRight, Camera, Check, Clock, ImageOff, Lock, LoaderCircle, Mail, ShieldCheck, TriangleAlert, Upload, User, Wrench } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { fetchPublicFollowup, submitPublicFollowup, type PublicFinding, type PublicFollowup } from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { Card, CodeBadge, MiniProgress, SeverityBadge, StatusBadge, cleanItemTitle } from '../shared'
import { Modal } from '../ui'

const NAME_KEY = 'uq_followup_name'
const EMAIL_KEY = 'uq_followup_email'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const remembered = (key: string) => {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
const STAGE = {
  OPEN: { label: 'Belum ditindaklanjuti', tone: 'orange' },
  SUBMITTED: { label: 'Terkirim, menunggu verifikasi auditor', tone: 'info' },
  ACCEPTED: { label: 'Diterima auditor', tone: 'success' },
  REJECTED: { label: 'Perlu revisi', tone: 'danger' },
} as const

const dueText = (n: number) => (n >= 0 ? `${n} hari lagi` : `Terlambat ${-n} hari`)
const fmtDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'

function Photo({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-500">
        <ImageOff className="size-5" aria-hidden />
        Foto belum tersedia
      </div>
    )
  }
  return (
    <a href={src} target="_blank" rel="noreferrer" title="Buka foto ukuran penuh" className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className="aspect-[4/3] w-full object-cover" />
    </a>
  )
}

const INPUT_CLS = 'h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-base text-ink outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:ring-4 focus:ring-sage/30'

/**
 * Halaman pihak bandara (tanpa login), dibuka lewat tautan unik per audit.
 * Alur: (1) isi nama & email -> (2) daftar temuan -> (3) tombol "Tindak Lanjut" membuka modal pengisian.
 */
export function PublicFollowupView({ token }: { token: string }) {
  const [data, setData] = useState<PublicFollowup | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState(() => remembered(NAME_KEY))
  const [email, setEmail] = useState(() => remembered(EMAIL_KEY))
  // Gerbang identitas: isi konten baru tampil setelah nama & email diisi (diingat selama tab terbuka)
  const [identified, setIdentified] = useState(() => remembered(NAME_KEY).trim().length > 0 && EMAIL_RE.test(remembered(EMAIL_KEY).trim()))
  const [gateError, setGateError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await fetchPublicFollowup(token))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat data')
    }
  }, [token])

  useEffect(() => {
    document.title = 'Tindak Lanjut Temuan Audit - SSQ Audit Portal Gapura Angkasa'
    void load()
  }, [load])

  function persist(key: string, v: string) {
    try {
      sessionStorage.setItem(key, v)
    } catch {
      /* penyimpanan tidak tersedia: cukup diisi ulang */
    }
  }

  function continueToFindings() {
    if (!name.trim()) return setGateError('Nama lengkap wajib diisi.')
    if (!EMAIL_RE.test(email.trim())) return setGateError('Isi email aktif yang benar, misalnya nama@perusahaan.com.')
    persist(NAME_KEY, name.trim())
    persist(EMAIL_KEY, email.trim())
    setGateError(null)
    setIdentified(true)
  }

  const done = data?.findings.filter((f) => f.stage === 'SUBMITTED' || f.stage === 'ACCEPTED').length ?? 0
  const total = data?.findings.length ?? 0

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-line border-t-4 border-t-sage bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
          <ShieldCheck className="size-6 text-primary" aria-hidden />
          <p className="truncate text-base font-bold text-ink">Gapura Angkasa</p>
          <span className="text-slate-300">/</span>
          <p className="truncate text-sm text-slate-500">Tindak Lanjut Temuan Audit</p>
        </div>
      </header>

      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:py-8">
        {error ? (
          <Card className="flex flex-col items-center gap-3 p-10 text-center">
            <TriangleAlert className="size-8 text-danger" aria-hidden />
            <p className="text-base font-semibold text-ink">{error}</p>
            <p className="text-sm text-slate-500">Hubungi auditor yang mengirim tautan ini untuk meminta tautan baru.</p>
          </Card>
        ) : !data ? (
          <div className="flex h-48 items-center justify-center">
            <LoaderCircle className="size-7 animate-spin text-primary" aria-label="Memuat data" />
          </div>
        ) : !identified ? (
          /* ---- Langkah 1: identitas pengisi ---- */
          <Card className="mx-auto flex w-full max-w-md flex-col gap-6 p-7 sm:p-8">
            <div className="flex flex-col items-center gap-2 text-center">
              <span className="flex size-14 items-center justify-center rounded-full bg-[#E4EFE0] text-[#4A7440]">
                <User className="size-7" aria-hidden />
              </span>
              <h1 className="text-xl font-bold text-ink">Sebelum melanjutkan</h1>
              <p className="text-sm leading-relaxed text-slate-500">
                Isi nama dan email Anda untuk membuka temuan audit <strong className="text-ink-soft">{data.branchName}</strong>.
              </p>
            </div>
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                continueToFindings()
              }}
            >
              <div>
                <label htmlFor="pf-name" className="mb-1.5 block text-sm font-semibold text-ink-soft">
                  Nama lengkap
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" placeholder="Nama lengkap dan jabatan" className={INPUT_CLS} />
                </div>
              </div>
              <div>
                <label htmlFor="pf-email" className="mb-1.5 block text-sm font-semibold text-ink-soft">
                  Email aktif
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input id="pf-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} autoComplete="email" placeholder="Masukkan email" className={INPUT_CLS} />
                </div>
              </div>
              {gateError && (
                <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/10 px-3.5 py-2.5 text-sm font-medium text-danger">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {gateError}
                </p>
              )}
              <button type="submit" className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#4A7440] px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[#3B6132]">
                Lanjut
                <ArrowRight className="size-5" aria-hidden />
              </button>
            </form>
          </Card>
        ) : (
          /* ---- Langkah 2: daftar temuan ---- */
          <>
            <Card className="flex flex-col gap-4 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <CodeBadge code={data.branchCode} />
                    <h1 className="text-lg font-bold text-ink">{data.branchName}</h1>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-500">
                    Audit {data.year} · {data.auditDate}
                    {data.label ? ` · ${data.label}` : ''}
                  </p>
                </div>
                <div className="shrink-0 rounded-xl bg-[#E4EFE0] px-4 py-2 text-center">
                  <p className="text-lg font-bold leading-tight text-forest">
                    {done}/{total}
                  </p>
                  <p className="text-xs font-medium text-forest/80">terkirim</p>
                </div>
              </div>
              <MiniProgress value={total > 0 ? (done / total) * 100 : 0} label="Temuan yang sudah dikirim" className="h-2.5" />
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 pt-3 text-sm text-slate-500">
                <User className="size-4" aria-hidden />
                <span className="font-semibold text-ink-soft">{name}</span>
                <span>({email})</span>
                <button type="button" onClick={() => setIdentified(false)} className="cursor-pointer font-semibold text-primary hover:underline">
                  Ubah
                </button>
              </p>
              {data.closed && <p className="rounded-xl bg-[#E4EFE0] px-4 py-3 text-sm font-medium text-forest">Audit sudah Closed. Halaman hanya untuk dibaca.</p>}
            </Card>

            {data.findings.length === 0 && <Card className="p-10 text-center text-base font-semibold text-ink">Tidak ada temuan ketidaksesuaian pada audit ini.</Card>}
            {data.findings.map((f, i) => (
              <FindingCard key={f.itemId} index={i + 1} f={f} token={token} name={name} email={email} editable={data.editable} onSaved={load} />
            ))}
          </>
        )}
      </main>
    </div>
  )
}

function FindingCard({ index, f, token, name, email, editable, onSaved }: { index: number; f: PublicFinding; token: string; name: string; email: string; editable: boolean; onSaved: () => Promise<void> }) {
  // Tombol tindak lanjut hanya ada bila belum diisi atau diminta revisi; setelah terkirim, temuan terkunci
  const canFill = editable && (f.stage === 'OPEN' || f.stage === 'REJECTED')
  const draftKey = `uq_followup_draft_${token.slice(0, 12)}_${f.itemId}`
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState(() => {
    try {
      return sessionStorage.getItem(draftKey) ?? (f.stage === 'REJECTED' ? f.followupNote : '')
    } catch {
      return f.stage === 'REJECTED' ? f.followupNote : ''
    }
  })
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  // Draf tulisan tersimpan otomatis agar tidak hilang bila halaman termuat ulang atau koneksi putus
  useEffect(() => {
    try {
      if (notes) sessionStorage.setItem(draftKey, notes)
      else sessionStorage.removeItem(draftKey)
    } catch {
      /* abaikan */
    }
  }, [notes, draftKey])

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function pick(next: File | undefined) {
    if (!next) return
    if (!next.type.startsWith('image/')) return setError('File harus berupa gambar (JPG, PNG, atau WebP).')
    if (next.size > 15 * 1024 * 1024) return setError('Ukuran file melebihi batas 15 MB.')
    setError(null)
    setFile(next)
  }

  async function save() {
    if (busy) return
    if (!notes.trim()) return setError('Tindakan korektif wajib diisi.')
    if (!file) return setError('Foto bukti perbaikan wajib diunggah.')
    setBusy(true)
    setError(null)
    try {
      await submitPublicFollowup(token, f.itemId, { notes: notes.trim(), name: name.trim(), email: email.trim(), photo: file })
      setFile(null)
      try {
        sessionStorage.removeItem(draftKey)
      } catch {
        /* abaikan */
      }
      await onSaved()
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan tindak lanjut')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={cn('overflow-hidden border', f.stage === 'ACCEPTED' ? 'border-[#96bf8a]' : f.stage === 'SUBMITTED' ? 'border-slate-300' : f.stage === 'REJECTED' ? 'border-amber-400/70' : 'border-rose-200')}>
      <div className="flex flex-col gap-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex size-8 items-center justify-center rounded-lg bg-[#4A7440] text-sm font-bold text-white">{index}</span>
          <SeverityBadge severity={f.severity} />
          <StatusBadge tone={STAGE[f.stage].tone}>{STAGE[f.stage].label}</StatusBadge>
        </div>
        {f.groupTitle && <p className="text-sm font-medium text-slate-500">{cleanItemTitle(f.groupTitle)}</p>}
        <h2 className="text-base font-bold leading-relaxed text-ink sm:text-lg">{cleanItemTitle(f.title)}</h2>
        {f.dueDate && canFill && f.daysRemaining !== null && (
          <p className={cn('inline-flex items-center gap-2 text-sm font-semibold', f.daysRemaining < 0 ? 'text-danger' : 'text-ink-soft')}>
            <Clock className="size-4" aria-hidden />
            {dueText(f.daysRemaining)} · Tenggat {f.dueDate}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[11rem_1fr] sm:items-start">
          <Photo src={f.findingPhotoUrl} alt={`Bukti temuan ${index}`} />
          <div className="rounded-xl bg-[#F7F9F6] p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Catatan Auditor</p>
            <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-ink">{f.auditorNote || '-'}</p>
            {(f.ncReference || f.reference) && (
              <p className="mt-3 text-sm text-slate-500">
                <span className="font-semibold text-ink-soft">Referensi:</span> {f.ncReference || f.reference}
              </p>
            )}
          </div>
        </div>

        {f.stage === 'REJECTED' && f.reviewNotes && (
          <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-warning-ink">
            <p className="text-xs font-bold uppercase tracking-wide">Auditor meminta revisi</p>
            <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed">{f.reviewNotes}</p>
          </div>
        )}

        {(f.stage === 'SUBMITTED' || f.stage === 'ACCEPTED') && (
          <div className="flex flex-col gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-primary">
              <Wrench className="size-4" aria-hidden />
              Tindakan korektif
            </div>
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{f.followupNote}</p>
            {f.followupPhotoUrl && (
              <div className="max-w-xs">
                <Photo src={f.followupPhotoUrl} alt={`Bukti perbaikan ${index}`} />
              </div>
            )}
            <p className="text-sm text-slate-500">
              Diisi oleh <span className="font-semibold text-ink-soft">{f.followupBy ?? '-'}</span>
              {f.followupByEmail ? ` (${f.followupByEmail})` : ''} · {fmtDateTime(f.followupAt)}
            </p>
            {f.stage === 'SUBMITTED' && editable && (
              <p className="flex items-center gap-2 text-sm font-medium text-slate-500">
                <Lock className="size-4" aria-hidden />
                Terkunci sampai auditor memeriksa. Akan terbuka lagi bila diminta revisi.
              </p>
            )}
          </div>
        )}

        {canFill && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-rose-600 px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-rose-700 sm:w-auto sm:self-start"
          >
            <Wrench className="size-5" aria-hidden />
            {f.stage === 'REJECTED' ? 'Perbaiki Tindak Lanjut' : 'Tindak Lanjut'}
          </button>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        size="lg"
        title="Tindak Lanjut Temuan"
        description={<span className="line-clamp-2 text-sm">{cleanItemTitle(f.title)}</span>}
        footer={
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="h-12 cursor-pointer rounded-xl border border-slate-200 bg-white px-6 text-base font-semibold text-ink-soft transition-colors hover:bg-mist disabled:opacity-60">
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#4A7440] px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[#3B6132] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Check className="size-5" aria-hidden />}
              {busy ? 'Mengirim...' : 'Kirim Tindak Lanjut'}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-5 py-1">
          <div className="flex flex-col gap-2">
            <label htmlFor={`pf-notes-${f.itemId}`} className="text-sm font-semibold text-ink-soft">
              Tindakan korektif dan perbaikan <span className="text-danger">*</span>
            </label>
            <textarea
              id={`pf-notes-${f.itemId}`}
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Uraikan tindakan perbaikan yang sudah dilaksanakan..."
              className="w-full rounded-xl border border-slate-200 bg-white p-4 text-base leading-relaxed text-ink outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:ring-4 focus:ring-sage/30"
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-soft">
              Foto bukti perbaikan <span className="text-danger">*</span>
            </span>
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(false)
                pick(e.dataTransfer?.files?.[0])
              }}
              className={cn('flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-5 text-center transition-colors', dragging ? 'border-[#4A7440] bg-[#E4EFE0]' : preview ? 'border-[#96bf8a] bg-[#F1F7EF]' : 'border-slate-300 bg-white')}
            >
              {preview ? (
                <>
                  <img src={preview} alt="Pratinjau foto bukti perbaikan" className="aspect-[16/10] max-h-56 w-full rounded-lg object-cover" />
                  <p className="text-sm font-semibold text-forest">
                    <Check className="mr-1 inline size-4" aria-hidden />
                    {file?.name} ({file ? Math.max(1, Math.round(file.size / 1024)) : 0} KB). Siap dikirim.
                  </p>
                </>
              ) : (
                <>
                  <span className="flex size-12 items-center justify-center rounded-full bg-[#E4EFE0] text-[#4A7440]">
                    <Upload className="size-6" aria-hidden />
                  </span>
                  <p className="text-sm leading-relaxed text-slate-600">
                    <b className="font-semibold text-ink">Tarik foto ke sini</b>, atau pilih lewat tombol di bawah. JPG, PNG, atau WebP, maksimal 15 MB.
                  </p>
                </>
              )}
              <div className="flex flex-wrap justify-center gap-2.5">
                <label className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#4A7440] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#3B6132]">
                  <Camera className="size-5" aria-hidden />
                  Ambil Foto
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      pick(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                </label>
                <label className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#96bf8a] bg-white px-5 text-sm font-semibold text-forest transition-colors hover:bg-[#E4EFE0]">
                  <Upload className="size-5" aria-hidden />
                  {preview ? 'Ganti Foto' : 'Pilih dari Galeri'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      pick(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
        </div>
      </Modal>
    </Card>
  )
}
