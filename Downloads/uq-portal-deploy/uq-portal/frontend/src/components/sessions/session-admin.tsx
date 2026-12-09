import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AuditorOption, Station } from '@/lib/audit-data'
import { deleteSession, updateSession } from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { Modal } from '../ui'

const BTN_OUTLINE =
  'inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-mist/50'

/** Ubah tim auditor & metode sesi audit (khusus Verifikator). */
export function EditSessionModal({
  station,
  auditors,
  onClose,
  onDone,
}: {
  station: Station | null
  auditors: AuditorOption[]
  onClose: () => void
  onDone: (message: string) => Promise<void>
}) {
  const [team, setTeam] = useState<number[]>([])
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [method, setMethod] = useState<'On-Site' | 'Online'>('On-Site')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!station) return
    setTeam(station.auditorIds)
    setStartDate(station.auditDateIso ?? '')
    setEndDate(station.auditEndDateIso ?? '')
    setMethod(station.method === 'Online' ? 'Online' : 'On-Site')
    setError(null)
  }, [station])

  async function save() {
    if (!station?.sessionId) return
    if (team.length === 0) return setError('Minimal satu auditor harus ditugaskan')
    if (!startDate) return setError('Tanggal mulai wajib diisi')
    if (endDate && endDate < startDate) return setError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai')
    setSaving(true)
    try {
      await updateSession(station.sessionId, { auditor_ids: team, method, audit_date: startDate, end_date: endDate || null })
      await onDone(`Sesi audit ${station.code} berhasil diperbarui.`)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memperbarui sesi')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={station !== null}
      onClose={onClose}
      title={`Ubah Sesi Audit ${station?.code ?? ''}`}
      description="Atur tim auditor yang tercatat pada sesi ini, tanggal, dan metode pelaksanaannya. Seluruh auditor tetap dapat membuka dan mengisi sesi."
      footer={
        <>
          <button type="button" onClick={onClose} className={BTN_OUTLINE}>
            Batal
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
          >
            Simpan Perubahan
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 py-1">
        {error && (
          <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600">Tanggal Mulai</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600">Tanggal Selesai</label>
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600">Lokasi / Metode Audit</label>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {(['On-Site', 'Online'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={cn(
                  'h-10 cursor-pointer rounded-xl border text-xs font-semibold transition-colors',
                  method === m ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-mist/50',
                )}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600">Auditor Bertugas</label>
          <select
            value=""
            onChange={(e) => {
              const id = Number(e.target.value)
              if (id && !team.includes(id)) setTeam((p) => [...p, id])
            }}
            className="mt-1 h-10 w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          >
            <option value="">+ Tambah auditor dari daftar...</option>
            {auditors
              .filter((a) => !team.includes(a.id))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.position}
                </option>
              ))}
          </select>
          <div className="mt-2 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {team.length === 0 && <span className="text-xs text-slate-400">Belum ada auditor dipilih</span>}
            {team.map((id, i) => {
              const name = auditors.find((a) => a.id === id)?.name ?? `Auditor #${id}`
              return (
              <span key={id} className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700">
                {name}
                {i === 0 && <span className="text-[10px] font-bold text-primary">LEAD</span>}
                <button type="button" aria-label={`Hapus ${name}`} onClick={() => setTeam((p) => p.filter((x) => x !== id))} className="cursor-pointer text-slate-400 hover:text-danger">
                  <X className="size-3.5" aria-hidden />
                </button>
              </span>
              )
            })}
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** Konfirmasi hapus sesi audit beserta seluruh isian dan foto buktinya (khusus Verifikator). */
export function DeleteSessionModal({
  station,
  onClose,
  onDone,
}: {
  station: Station | null
  onClose: () => void
  onDone: (message: string) => Promise<void>
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')

  useEffect(() => {
    setError(null)
    setTyped('')
  }, [station])

  async function confirm() {
    if (!station?.sessionId) return
    setBusy(true)
    try {
      await deleteSession(station.sessionId)
      await onDone(`Sesi audit ${station.code} berhasil dihapus.`)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menghapus sesi')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={station !== null}
      onClose={onClose}
      title={`Hapus Sesi Audit ${station?.code ?? ''}?`}
      description={`Seluruh isian ceklis, temuan, tindak lanjut, dan foto bukti pada sesi ${station?.name ?? ''} akan dihapus permanen dan tidak dapat dikembalikan.`}
      footer={
        <>
          <button type="button" onClick={onClose} className={BTN_OUTLINE}>
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy || typed.trim().toUpperCase() !== station?.code}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Hapus Permanen
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="delete-confirm" className="text-xs font-medium text-ink-soft">
            Ketik kode cabang <span className="font-mono font-bold text-ink">{station?.code}</span> untuk mengonfirmasi
          </label>
          <input
            id="delete-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm uppercase text-ink outline-none focus:border-danger"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
