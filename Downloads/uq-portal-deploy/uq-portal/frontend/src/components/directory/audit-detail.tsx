import {
  ArrowLeft,
  CalendarDays,
  Camera,
  Check,
  Copy,
  Link2,
  ChevronRight,
  FileDown,
  Pencil,
  Clock,
  ImageIcon,
  Info,
  LoaderCircle,
  MapPin,
  MonitorSmartphone,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { checklistFor, auditDateLabel, getChecklistItem, groupHeaderAt, sectionTone, toFindings, type Finding, type ItemResult, type Photo, type Severity, type Station } from '@/lib/audit-data'
import { findingPhoto } from '@/lib/finding-photo'
import { adminEditItem, adminSetSessionStatus, closeSession, uploadAuditPhoto, createFollowupLink, fetchFollowupLink, fetchSessionResults, followupLinkUrl, reviewFinding, revokeFollowupLink, type FollowupLinkInfo } from '@/services/audit-api'
import { exportAuditPdf } from '@/lib/export-audit-pdf'
import { cn } from '@/lib/utils'
import {
  Card,
  Chip,
  CodeBadge,
  GroupHeader,
  ItemText,
  PhotoFrame,
  PhotoLightbox,
  RedGreenProgressBar,
  ScoreRing,
  Tabs,
  getComplianceFill,
  SEVERITY_STYLE,
  SeverityBadge,
  StatusBadge,
  cleanItemTitle,
} from '../shared'
import { AuditStatusBadge, IsagoBadge } from '../status'
import { Modal } from '../ui'

type DetailTab = 'summary' | 'evidence' | 'log'

const BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-medium'
const BTN_OUTLINE = `${BTN} border border-slate-200 bg-white text-ink-soft hover:bg-slate-50`

export function AuditDetail({
  station,
  onBack,
  onChanged,
}: {
  station: Station
  onBack: () => void
  onChanged: () => Promise<void>
}) {
  const { verification } = station
  // Ceklis yang berlaku untuk sesi ini (item khusus ISAGO hanya pada sesi ISAGO)
  const checklist = useMemo(() => checklistFor(station.isIsago), [station.isIsago])
  const [verifyInfoOpen, setVerifyInfoOpen] = useState(false)
  const [confirm, setConfirm] = useState<'verify' | null>(null)
  // Rincian satu NC (temuan, tindak lanjut, riwayat) dan link pihak bandara dibuka lewat modal agar halaman tetap ringkas
  const [detailItemId, setDetailItemId] = useState<string | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [reviewBusy, setReviewBusy] = useState<string | null>(null)
  const [view, setView] = useState<'all' | 'nc' | 'awaiting' | 'revision' | 'overdue'>('all')
  const [tab, setTab] = useState<DetailTab>('summary')
  const [evFilter, setEvFilter] = useState<'all' | 'pending' | 'done' | 'other'>('pending')
  const [lightbox, setLightbox] = useState<Photo | null>(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  // Koreksi oleh verifikator
  const [editItem, setEditItem] = useState<{
    itemId: string
    code: string
    title: string
    status: 'C' | 'NC' | 'NA'
    severity: Severity
    notes: string
  } | null>(null)
  const [editSaving, setEditSaving] = useState(false)
  const [uploadingItem, setUploadingItem] = useState<string | null>(null)
  const [editError, setEditError] = useState<string | null>(null)
  const [statusModalOpen, setStatusModalOpen] = useState(false)
  const [newStatus, setNewStatus] = useState<'DRAFT' | 'OPEN' | 'IN_PROCESS' | 'CLOSED'>('OPEN')
  const [statusNote, setStatusNote] = useState('')
  const [statusSaving, setStatusSaving] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)

  const [results, setResults] = useState<ItemResult[]>([])
  const [error, setError] = useState<string | null>(null)
  const localFindings = useMemo(() => toFindings(station, results), [station, results])

  const loadResults = useCallback(async () => {
    if (station.sessionId) setResults(await fetchSessionResults(station.sessionId).catch(() => []))
  }, [station.sessionId])

  useEffect(() => {
    void loadResults()
  }, [loadResults, station.status, station.ncDone])

  const isClosed = station.status === 'CLOSED'
  const resolvedCount = localFindings.filter((f) => f.stage === 'ACCEPTED').length
  const totalCount = localFindings.length
  const awaitingCount = localFindings.filter((f) => f.stage === 'SUBMITTED').length
  const revisionCount = localFindings.filter((f) => f.stage === 'REJECTED').length
  const overdueCount = localFindings.filter((f) => f.stage !== 'ACCEPTED' && f.stage !== 'SUBMITTED' && f.daysRemaining < 0).length
  // Audit baru dapat ditutup setelah seluruh NC diterima auditor
  const ready = totalCount > 0 && resolvedCount === totalCount
  const overallProgress = totalCount > 0 ? Math.round((resolvedCount / totalCount) * 100) : 100

  // Tenggat terdekat: hanya satu temuan Major/Minor yang belum selesai dengan batas waktu paling dekat
  const nearestDue = useMemo(() => {
    if (isClosed) return null
    return (
      localFindings
        .filter((f) => (f.severity === 'MAJOR' || f.severity === 'MINOR') && f.status !== 'Closed' && f.dueDate !== '-')
        .sort((a, b) => a.daysRemaining - b.daysRemaining)[0] ?? null
    )
  }, [localFindings, isClosed])
  const dueText = (n: number) => (n >= 0 ? `${n} hari lagi` : `Terlambat ${-n} hari`)

  const findingOf = (itemId: string) => localFindings.find((f) => f.itemId === itemId)
  const visible = (itemId: string) => {
    const f = findingOf(itemId)
    switch (view) {
      case 'nc':
        return Boolean(f)
      case 'awaiting':
        return f?.stage === 'SUBMITTED'
      case 'revision':
        return f?.stage === 'REJECTED'
      case 'overdue':
        return Boolean(f) && f?.stage !== 'ACCEPTED' && f?.stage !== 'SUBMITTED' && (f?.daysRemaining ?? 0) < 0
      default:
        return true
    }
  }

  /** Foto bukti temuan boleh diunggah belakangan (selama audit belum ditutup). */
  async function handleUploadPhoto(itemId: string, file?: File) {
    if (!file || !station.sessionId || uploadingItem) return
    if (!file.type.startsWith('image/')) return setError('File harus berupa gambar (JPG, PNG, atau WebP).')
    setUploadingItem(itemId)
    try {
      await uploadAuditPhoto(station.sessionId, itemId, file)
      await onChanged()
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mengunggah foto')
    } finally {
      setUploadingItem(null)
    }
  }

  async function handleReview(itemId: string, action: 'ACCEPT' | 'REJECT', notes?: string) {
    if (!station.sessionId || reviewBusy) return
    setReviewBusy(itemId)
    try {
      await reviewFinding(station.sessionId, itemId, action, notes)
      await onChanged()
      await loadResults()
      setDetailItemId(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan peninjauan')
    } finally {
      setReviewBusy(null)
    }
  }

  async function handleExportPdf() {
    if (pdfBusy) return
    setPdfBusy(true)
    try {
      await exportAuditPdf({ station, results, checklist, findings: localFindings })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membuat PDF')
    } finally {
      setPdfBusy(false)
    }
  }

  function openEditItem(itemId: string, code: string, title: string, defaultSeverity?: Severity) {
    const res = results.find((r) => r.itemId === itemId)
    setEditError(null)
    setEditItem({
      itemId,
      code,
      title,
      status: res?.status ?? 'C',
      severity: res?.severity ?? defaultSeverity ?? 'MINOR',
      notes: res?.notes ?? '',
    })
  }

  async function handleSaveEdit() {
    if (!editItem || !station.sessionId || editSaving) return
    setEditSaving(true)
    setEditError(null)
    try {
      await adminEditItem(station.sessionId, editItem.itemId, {
        result_status: editItem.status,
        severity: editItem.status === 'NC' ? editItem.severity : null,
        auditor_notes: editItem.notes,
      })
      await Promise.all([onChanged(), loadResults()])
      setEditItem(null)
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Gagal menyimpan perubahan')
    } finally {
      setEditSaving(false)
    }
  }

  function openStatusModal() {
    setStatusError(null)
    setStatusNote('')
    const cur = station.status as string
    setNewStatus((['DRAFT', 'OPEN', 'IN_PROCESS', 'CLOSED'].find((x) => x !== cur) ?? 'OPEN') as typeof newStatus)
    setStatusModalOpen(true)
  }

  async function handleSaveStatus() {
    if (!station.sessionId || statusSaving) return
    setStatusSaving(true)
    setStatusError(null)
    try {
      await adminSetSessionStatus(station.sessionId, newStatus, statusNote.trim() || undefined)
      await Promise.all([onChanged(), loadResults()])
      setStatusModalOpen(false)
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : 'Gagal mengubah status')
    } finally {
      setStatusSaving(false)
    }
  }

  function closeConfirm() {
    setConfirm(null)
  }

  async function handleConfirm() {
    if (!station.sessionId || !confirm) return
    try {
      await closeSession(station.sessionId)
      await onChanged()
      closeConfirm()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memperbarui status audit')
    }
  }

  // Langkah berikutnya: satu kalimat yang memberi tahu pengguna apa yang perlu dilakukan sekarang
  const nextStep: { tone: 'sage' | 'amber' | 'rose' | 'slate'; text: string; action?: { label: string; run: () => void } } = isClosed
    ? { tone: 'sage', text: 'Audit ini sudah selesai dan terverifikasi. Tidak ada tindakan lagi.' }
    : awaitingCount > 0
      ? { tone: 'amber', text: `${awaitingCount} bukti tindak lanjut sudah dikirim pihak bandara dan menunggu Anda tinjau.`, action: { label: 'Tinjau sekarang', run: () => setTab('evidence') } }
      : ready
        ? { tone: 'sage', text: 'Semua temuan sudah diterima. Audit siap ditutup.', action: { label: 'Tutup Audit', run: () => setConfirm('verify') } }
        : totalCount > 0
          ? { tone: overdueCount > 0 ? 'rose' : 'slate', text: `${totalCount - resolvedCount} temuan belum selesai${overdueCount > 0 ? `, ${overdueCount} melewati tenggat` : ''}. Kirim link tindak lanjut ke pihak bandara.`, action: station.sessionId && station.status !== 'DRAFT' ? { label: 'Link tindak lanjut', run: () => setLinkOpen(true) } : undefined }
          : { tone: 'sage', text: 'Tidak ada temuan pada audit ini.' }

  // Riwayat verifikasi: pengiriman bukti, keputusan auditor, dan penutupan audit, urut terbaru dulu
  const logEntries = useMemo(() => {
    const out: { key: string; at: string; who: string; title: string; note?: string | null; tone: 'success' | 'danger' | 'orange' | 'info' }[] = []
    for (const f of localFindings) {
      const label = cleanItemTitle(getChecklistItem(f.itemId)?.title).split('\n')[0]
      for (const h of f.history) {
        out.push({ key: `${f.itemId}-s-${h.version}`, at: h.at, who: h.by, title: `Mengirim tindak lanjut v${h.version}: ${label}`, note: h.notes, tone: 'info' })
        if (h.reviewStatus) {
          out.push({ key: `${f.itemId}-r-${h.version}`, at: h.reviewedAt ?? h.at, who: h.reviewedBy ?? '-', title: `${h.reviewStatus === 'ACCEPTED' ? 'Menerima' : 'Meminta revisi'}: ${label}`, note: h.reviewNotes, tone: h.reviewStatus === 'ACCEPTED' ? 'success' : 'orange' })
        }
      }
    }
    if (verification) out.push({ key: 'closed', at: verification.at, who: verification.by, title: 'Audit ditutup (Closed)', note: verification.note, tone: 'success' })
    const t = (s: string) => {
      const n = Date.parse(s)
      return Number.isNaN(n) ? 0 : n
    }
    return out.sort((a, b) => t(b.at) - t(a.at))
  }, [localFindings, verification])

  const evidenceFindings = localFindings.filter((f) => f.stage !== 'OPEN' || Boolean(f.followupNote))
  // Pemisahan bukti: perlu diverifikasi auditor (SUBMITTED), sudah diverifikasi (ACCEPTED), belum/perlu revisi (sisanya)
  const evPending = evidenceFindings.filter((f) => f.stage === 'SUBMITTED')
  const evDone = evidenceFindings.filter((f) => f.stage === 'ACCEPTED')
  const evOther = evidenceFindings.filter((f) => f.stage !== 'SUBMITTED' && f.stage !== 'ACCEPTED')
  const evidenceShown = evFilter === 'pending' ? evPending : evFilter === 'done' ? evDone : evFilter === 'other' ? evOther : [...evPending, ...evOther, ...evDone]

  const heroBtn = 'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-ink-soft transition-colors hover:border-sage hover:bg-mist hover:text-forest disabled:cursor-wait disabled:opacity-60'

  return (
    <div className="flex flex-col gap-3.5">
      {/* Ringkasan eksekutif: siapa, kapan, skor, status, dan aksi utama dalam satu blok */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <button
            type="button"
            onClick={onBack}
            title="Kembali ke Daftar Sesi"
            aria-label="Kembali ke Daftar Sesi"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition-colors hover:bg-mist hover:text-primary"
          >
            <ArrowLeft className="size-4" aria-hidden />
          </button>
          <ScoreRing value={station.score} size={54} color={station.score === null ? '#CDD8CB' : getComplianceFill(station.score)}>
            <span className="text-[13px]">{station.score === null ? '-' : Math.round(station.score)}</span>
          </ScoreRing>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <CodeBadge code={station.code} />
              <h2 className="min-w-0 truncate text-base font-bold text-ink">{station.name}</h2>
              <IsagoBadge show={station.isIsago} />
              {isClosed ? (
                <button
                  type="button"
                  onClick={() => setVerifyInfoOpen(true)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-primary px-2.5 text-[11px] font-semibold text-white hover:bg-primary-hover"
                >
                  <ShieldCheck className="size-3.5" aria-hidden />
                  Closed (Verified)
                  <Info className="size-3 opacity-85" aria-hidden />
                </button>
              ) : (
                <AuditStatusBadge station={station} />
              )}
            </div>
            <dl className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
              <div className="inline-flex items-center gap-1.5" title="Tanggal pelaksanaan">
                <CalendarDays className="size-3.5 text-primary" aria-hidden />
                <dd className="font-semibold text-ink">{station.auditDate ? auditDateLabel(station) : '-'}</dd>
              </div>
              <div className="inline-flex items-center gap-1.5" title="Metode audit">
                {station.method === 'Online' ? <MonitorSmartphone className="size-3.5 text-primary" aria-hidden /> : <MapPin className="size-3.5 text-primary" aria-hidden />}
                <dd className="font-semibold text-ink">{station.method}</dd>
              </div>
              <div className="inline-flex min-w-0 items-center gap-1.5" title="Tim auditor bertugas">
                <Users className="size-3.5 shrink-0 text-primary" aria-hidden />
                <dd className="truncate font-semibold text-ink">{station.auditors.join(', ') || '-'}</dd>
              </div>
              <span className="text-slate-500">
                Tahun {station.year}, Kelas {station.branchClass}
              </span>
              {nearestDue && (
                <span title="Tenggat tindak lanjut temuan terdekat" className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold', SEVERITY_STYLE[nearestDue.severity].soft)}>
                  <Clock className="size-3" aria-hidden />
                  {nearestDue.dueDateFull} ({dueText(nearestDue.daysRemaining)})
                </span>
              )}
            </dl>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#E4EFE0] px-2 py-1 text-xs font-semibold text-[#2D4F28]" title="Conformity: sesuai standar">
              C <b className="tabular-nums">{station.c}</b>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700" title="Non-Conformity: temuan ketidaksesuaian">
              NC <b className="tabular-nums">{station.nc}</b>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600" title="Not Applicable: tidak berlaku">
              N/A <b className="tabular-nums">{station.na}</b>
            </span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <button type="button" onClick={() => void handleExportPdf()} disabled={pdfBusy} title="Unduh ringkasan audit sebagai PDF" className={heroBtn}>
            {pdfBusy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <FileDown className="size-3.5" aria-hidden />}
            Export PDF
          </button>
          <button type="button" onClick={openStatusModal} title="Ubah status audit" className={heroBtn}>
            <Pencil className="size-3.5" aria-hidden />
            Ubah Status
          </button>
          {ready && !isClosed && (
            <button type="button" onClick={() => setConfirm('verify')} className="ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#4A7440] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#3B6132]">
              <ShieldCheck className="size-3.5" aria-hidden />
              Tutup Audit
            </button>
          )}
        </div>
      </Card>

      <div
        role="status"
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3 py-2 text-[13px] font-medium ring-1 ring-inset',
          nextStep.tone === 'sage' && 'bg-[#E4EFE0] text-[#2D4F28] ring-[#96bf8a]/40',
          nextStep.tone === 'amber' && 'bg-amber-50 text-amber-800 ring-amber-400/30',
          nextStep.tone === 'rose' && 'bg-rose-50 text-rose-700 ring-rose-400/30',
          nextStep.tone === 'slate' && 'bg-slate-100 text-slate-700 ring-slate-300/50',
        )}
      >
        <span className="min-w-0 flex-1">
          <b className="font-bold">Langkah berikutnya:</b> {nextStep.text}
        </span>
        {nextStep.action && (
          <button type="button" onClick={nextStep.action.run} className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white px-2.5 text-xs font-bold text-forest shadow-sm ring-1 ring-inset ring-[#96bf8a]/50 hover:bg-[#F1F7EF]">
            {nextStep.action.label}
            <ChevronRight className="size-3.5" aria-hidden />
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between rounded-lg border border-danger/25 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {error}
          <button type="button" onClick={() => setError(null)} className="cursor-pointer text-sm font-semibold hover:underline">
            Tutup
          </button>
        </div>
      )}

      <Tabs<DetailTab>
        label="Bagian detail audit"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'summary', label: 'Ringkasan & Temuan', count: totalCount },
          { value: 'evidence', label: 'Bukti Tindak Lanjut', count: evidenceFindings.length },
          { value: 'log', label: 'Log Verifikasi', count: logEntries.length },
        ]}
      />

      {tab === 'summary' && totalCount > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-white px-3 py-2">
          <div className="flex shrink-0 items-center gap-2.5">
            <div className="w-24">
              <RedGreenProgressBar value={overallProgress} />
            </div>
            <p className="whitespace-nowrap text-xs font-semibold text-ink">
              {resolvedCount}/{totalCount} temuan diterima
            </p>
          </div>
          <div role="group" aria-label="Filter hasil ceklis" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
            {(
              [
                ['all', 'Semua', 0],
                ['nc', 'Non-Conformity', totalCount],
                ['awaiting', 'Menunggu', awaitingCount],
                ['revision', 'Revisi', revisionCount],
                ['overdue', 'Terlambat', overdueCount],
              ] as const
            ).map(([key, label, count]) => (
              <Chip key={key} active={view === key} onClick={() => setView(key)} count={count > 0 ? count : undefined} tone={key === 'awaiting' || key === 'overdue' ? 'alert' : 'default'}>
                {label}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {tab === 'evidence' && (
        <div className="flex flex-col gap-2.5">
          {evidenceFindings.length > 0 && (
            <div role="group" aria-label="Filter bukti tindak lanjut" className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2">
              {(
                [
                  ['pending', 'Perlu Diverifikasi', evPending.length],
                  ['done', 'Sudah Diverifikasi', evDone.length],
                  ['other', 'Belum / Revisi', evOther.length],
                  ['all', 'Semua', evidenceFindings.length],
                ] as const
              ).map(([key, label, count]) => (
                <Chip key={key} active={evFilter === key} onClick={() => setEvFilter(key)} count={count > 0 ? count : undefined} tone={key === 'pending' ? 'alert' : 'default'}>
                  {label}
                </Chip>
              ))}
            </div>
          )}
          {evidenceFindings.length === 0 ? (
            <Card className="px-6 py-10 text-center text-sm text-slate-500">Belum ada bukti tindak lanjut dari pihak bandara.</Card>
          ) : evidenceShown.length === 0 ? (
            <Card className="px-6 py-10 text-center text-sm text-slate-500">
              {evFilter === 'pending' ? 'Tidak ada bukti yang perlu Anda verifikasi saat ini.' : evFilter === 'done' ? 'Belum ada bukti yang diverifikasi.' : 'Tidak ada bukti pada kelompok ini.'}
            </Card>
          ) : (
            evidenceShown.map((f) => {
              const st = STAGE[f.stage] ?? STAGE.OPEN
              return (
                <Card key={f.itemId} className={cn('flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start', f.stage === 'SUBMITTED' && 'border-amber-400/50 bg-amber-50/30')}>
                  {f.followupPhoto ? (
                    <PhotoFrame src={f.followupPhoto} alt="Foto bukti tindak lanjut" className="aspect-[4/3] w-full shrink-0 rounded-lg sm:w-32" />
                  ) : (
                    <div className="flex aspect-[4/3] w-full shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400 sm:w-32">Tanpa foto</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={f.severity} />
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                    </div>
                    <p className="mt-1.5 text-[13px] font-bold leading-snug text-ink">{cleanItemTitle(getChecklistItem(f.itemId)?.title).split('\n')[0]}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{f.followupNote || 'Belum ada catatan tindak lanjut.'}</p>
                    {(f.followupBy || f.followupAt) && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Dikirim oleh <span className="font-semibold text-ink-soft">{f.followupBy ?? '-'}</span>
                        {f.followupAt ? `, ${f.followupAt}` : ''}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailItemId(f.itemId)}
                    className={cn(
                      'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors',
                      f.stage === 'SUBMITTED' ? 'bg-[#4A7440] text-white hover:bg-[#3B6132]' : 'border border-slate-200 bg-white text-ink-soft hover:border-sage hover:text-primary',
                    )}
                  >
                    {f.stage === 'SUBMITTED' ? 'Tinjau' : 'Rincian'}
                    <ChevronRight className="size-3.5" aria-hidden />
                  </button>
                </Card>
              )
            })
          )}
        </div>
      )}

      {tab === 'log' && (
        <Card className="overflow-hidden">
          {logEntries.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-slate-500">Belum ada aktivitas verifikasi.</p>
          ) : (
            <ol className="divide-y divide-line">
              {logEntries.map((e) => (
                <li key={e.key} className="flex items-start gap-3 px-4 py-2.5">
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', e.tone === 'success' ? 'bg-sage' : e.tone === 'orange' ? 'bg-amber-400' : e.tone === 'danger' ? 'bg-rose-500' : 'bg-slate-400')} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold leading-snug text-ink">{e.title}</p>
                    {e.note && <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{e.note}</p>}
                  </div>
                  <p className="shrink-0 text-right text-[11px] text-slate-500">
                    <span className="block font-semibold text-ink-soft">{e.who}</span>
                    {e.at}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      {tab === 'summary' && (
      <div className="flex flex-col gap-3">
        {checklist.map((cat) => {
          const tone = sectionTone(0)
          if (view !== 'all' && !cat.items.some((it) => visible(it.id))) return null
          const catNc = cat.items.filter((it) => findingOf(it.id)).length
          return (
            <Card key={cat.id} className="overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-line bg-mist/60 px-4 py-2.5 sm:px-5">
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <h4 className="min-w-0 text-base font-bold tracking-tight text-ink sm:text-lg">{cat.title}</h4>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {catNc > 0 && (
                    <span className="inline-flex items-center rounded-md bg-danger/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-danger sm:text-xs">{catNc} Non-Conformity</span>
                  )}
                  <span className="inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500 ring-1 ring-slate-200 sm:text-xs">{cat.items.length} item</span>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {cat.items.map((item, itemIdx) => {
                  if (!visible(item.id)) return null
                  const subCode = cat.title // hanya untuk label aksesibilitas/judul dialog; nomor urut tidak ditampilkan
                  const f = findingOf(item.id)
                  const res = results.find((r) => r.itemId === item.id)
                  const isNC = Boolean(f)
                  const stage = f ? (STAGE[f.stage] ?? STAGE.OPEN) : null
                                    const cPhoto: Photo | undefined =
                    res?.status === 'C' && res.photoUrl
                      ? {
                          id: `c-${item.id}`,
                          station: station.code,
                          year: station.year,
                          itemId: item.id,
                          result: 'C',
                          findingStatus: null,
                          note: res.notes,
                          auditor: station.auditors[0] ?? '-',
                          date: station.auditDate ? auditDateLabel(station) : '-',
                          src: res.photoUrl,
                        }
                      : undefined
                  const note = isNC ? f?.auditorNote : res?.status === 'C' ? res.notes : ''
                  return (
                    <Fragment key={item.id}>
                      {(() => {
                        const g = groupHeaderAt(cat.items, itemIdx)
                        return g ? <GroupHeader code={g.code} title={g.title} reference={g.ref} tone={tone} /> : null
                      })()}
                      <div className={cn('px-4 py-3 sm:px-5', isNC ? 'border-l-[6px] border-danger bg-danger/8' : 'border-l-[6px] border-transparent')}>
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
                          <div className="flex min-w-0 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {isNC && (
                                <span className="inline-flex items-center rounded-md bg-danger px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">Non-Conformity</span>
                              )}
                              {item.ref && <span className="rounded-md bg-mist px-2 py-0.5 text-[11px] font-semibold text-slate-600">{item.ref}</span>}
                            </div>
                            <ItemText title={item.title} className={isNC ? 'font-medium' : undefined} />
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5 lg:justify-end">
                            {res?.status === 'NA' ? (
                              <StatusBadge tone="neutral">N/A</StatusBadge>
                            ) : isNC && f && stage ? (
                              <>
                                <SeverityBadge severity={f.severity} />
                                <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
                                <button
                                  type="button"
                                  onClick={() => setDetailItemId(item.id)}
                                  className={cn(
                                    'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                                    f.stage === 'SUBMITTED'
                                      ? 'border-danger bg-danger text-white shadow-sm ring-2 ring-danger/25 hover:bg-danger/90'
                                      : 'border-slate-200 bg-white text-ink-soft hover:border-primary hover:text-primary',
                                  )}
                                >
                                  {f.stage === 'SUBMITTED' && (
                                    <span className="relative flex size-2" aria-hidden>
                                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
                                      <span className="relative inline-flex size-2 rounded-full bg-white" />
                                    </span>
                                  )}
                                  {f.stage === 'SUBMITTED' ? 'Tinjau' : 'Rincian'}
                                  <ChevronRight className="size-3.5" aria-hidden />
                                </button>
                              </>
                            ) : (
                              <>
                                <StatusBadge tone="success">Conformity</StatusBadge>
                                {cPhoto && (
                                  <button
                                    type="button"
                                    onClick={() => setLightbox(cPhoto)}
                                    title="Lihat foto bukti"
                                    aria-label={`Lihat foto bukti ${subCode}`}
                                    className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition-colors hover:border-primary hover:text-primary"
                                  >
                                    <ImageIcon className="size-4" aria-hidden />
                                  </button>
                                )}
                              </>
                            )}
                            {isNC && f && !f.photo && !isClosed && station.sessionId && (
                              <label
                                title="Unggah foto bukti (opsional)"
                                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3 text-xs font-semibold text-ink-soft transition-colors hover:border-primary hover:text-primary"
                              >
                                {uploadingItem === item.id ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Camera className="size-3.5" aria-hidden />}
                                Foto bukti
                                <input type="file" accept="image/*" className="hidden" onChange={(e) => { void handleUploadPhoto(item.id, e.target.files?.[0]); e.target.value = '' }} />
                              </label>
                            )}
                            {!isClosed && (
                              <button
                                type="button"
                                onClick={() => openEditItem(item.id, subCode, cleanItemTitle(item.title), item.defaultSeverity)}
                                title="Edit hasil item"
                                aria-label={`Edit item ${subCode}`}
                                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition-colors hover:border-primary hover:text-primary"
                              >
                                <Pencil className="size-3.5" aria-hidden />
                              </button>
                            )}
                          </div>
                        </div>
                        {note && (
                          <div
                            className={cn(
                              'mt-3 rounded-xl border p-3 sm:px-4',
                              isNC ? 'border-danger/25 bg-white' : 'border-[#96bf8a]/50 bg-[#F1F7EF]',
                            )}
                          >
                            <p className={cn('text-xs font-bold', isNC ? 'text-danger' : 'text-primary')}>{isNC ? 'Rincian ketidaksesuaian' : 'Catatan Conformity'}</p>
                            <p className="mt-1 text-sm leading-relaxed text-slate-700">{note}</p>
                          </div>
                        )}
                      </div>
                    </Fragment>
                  )
                })}
              </div>
            </Card>
          )
        })}
      </div>

      )}

      {(() => {
        const f = detailItemId ? findingOf(detailItemId) : undefined
        if (!f) return null
        let code = ''
        checklist.forEach((cat, ci) => cat.items.forEach((it, ii) => it.id === f.itemId && (code = it.code ?? `${ci + 1}.${ii + 1}`)))
        return (
          <FindingModal
            key={f.itemId}
            finding={f}
            code={code}
            title={cleanItemTitle(getChecklistItem(f.itemId)?.title)}
            reference={getChecklistItem(f.itemId)?.ref}
            evidence={findingPhoto(station, f)}
            closed={isClosed}
            busy={reviewBusy === f.itemId}
            onClose={() => !reviewBusy && setDetailItemId(null)}
            onOpenPhoto={setLightbox}
            onAccept={() => void handleReview(f.itemId, 'ACCEPT')}
            onReject={(note) => void handleReview(f.itemId, 'REJECT', note)}
          />
        )
      })()}

      {station.sessionId && <AirportLinkModal sessionId={station.sessionId} open={linkOpen} onClose={() => setLinkOpen(false)} />}

      <Modal
        open={verifyInfoOpen}
        onClose={() => setVerifyInfoOpen(false)}
        title="Rincian Verifikasi"
        description={station.name}
        footer={
          <button type="button" onClick={() => setVerifyInfoOpen(false)} className={BTN_OUTLINE}>
            Tutup
          </button>
        }
      >
        {verification ? (
          <dl className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-slate-500">Diverifikasi oleh</dt>
              <dd className="font-semibold text-ink">{verification.by}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Waktu</dt>
              <dd className="font-semibold text-ink">{verification.at}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Catatan</dt>
              <dd className="text-ink-soft">{verification.note}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-slate-500">Data verifikasi belum tersedia.</p>
        )}
      </Modal>

      <Modal
        open={confirm !== null}
        onClose={closeConfirm}
        title="Verify & Set Closed?"
        description={`Seluruh temuan cabang ${station.code} sudah diterima. Sesi audit akan ditutup (Closed) dan tindak lanjut tidak dapat diubah lagi.`}
        footer={
          <>
            <button type="button" onClick={closeConfirm} className={BTN_OUTLINE}>
              Batal
            </button>
            <button type="button" onClick={() => void handleConfirm()} className={`${BTN} bg-primary text-white hover:bg-primary-hover`}>
              Verify & Set Closed
            </button>
          </>
        }
      />

      <Modal
        open={editItem !== null}
        onClose={() => !editSaving && setEditItem(null)}
        title="Edit Hasil Pemeriksaan"
        description={editItem?.title}
        footer={
          <>
            <button type="button" onClick={() => setEditItem(null)} disabled={editSaving} className={BTN_OUTLINE}>
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleSaveEdit()}
              disabled={editSaving}
              className={`${BTN} bg-primary text-white hover:bg-primary-hover disabled:opacity-60`}
            >
              {editSaving && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </>
        }
      >
        {editItem && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-ink-soft">Hasil Pemeriksaan</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                {(['C', 'NC', 'NA'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setEditItem({ ...editItem, status: v })}
                    className={cn(
                      'h-9 cursor-pointer rounded-md text-xs font-bold transition-colors sm:text-sm',
                      editItem.status === v
                        ? v === 'C'
                          ? 'bg-primary text-white'
                          : v === 'NC'
                            ? 'bg-danger text-white'
                            : 'bg-ink-soft text-white'
                        : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {v === 'C' ? 'Conformity' : v === 'NC' ? 'Non-Conformity' : 'N/A'}
                  </button>
                ))}
              </div>
            </div>
            {editItem.status === 'NC' && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-ink-soft">Tingkat Temuan</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                  {(['MAJOR', 'MINOR', 'OBSERVATION'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setEditItem({ ...editItem, severity: v })}
                      className={cn(
                        'h-9 cursor-pointer rounded-md text-xs font-semibold transition-colors',
                        editItem.severity === v ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink',
                      )}
                    >
                      {v === 'OBSERVATION' ? 'Observasi' : SEVERITY_STYLE[v].label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">Mengubah tingkat temuan menghitung ulang tenggat tindak lanjut (Major 60 hari, lainnya 90 hari).</p>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="edit-notes" className="text-xs font-medium text-ink-soft">
                {editItem.status === 'NC' ? 'Rincian ketidaksesuaian' : 'Catatan'}
              </label>
              <textarea
                id="edit-notes"
                rows={4}
                value={editItem.notes}
                onChange={(e) => setEditItem({ ...editItem, notes: e.target.value })}
                disabled={editItem.status === 'NA'}
                placeholder={editItem.status === 'NA' ? 'Item N/A tidak memiliki catatan' : editItem.status === 'NC' ? 'Tuliskan rincian ketidaksesuaian...' : 'Catatan (opsional)'}
                className="w-full rounded-lg border border-slate-200 p-3 text-sm text-ink outline-none focus:border-primary disabled:bg-slate-50"
              />
            </div>
            {editError && (
              <p role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
                {editError}
              </p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={statusModalOpen}
        onClose={() => !statusSaving && setStatusModalOpen(false)}
        title="Ubah Status Audit"
        description={`${station.code} (${station.name}) · saat ini ${station.status.replace('_', ' ')}`}
        footer={
          <>
            <button type="button" onClick={() => setStatusModalOpen(false)} disabled={statusSaving} className={BTN_OUTLINE}>
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleSaveStatus()}
              disabled={statusSaving}
              className={`${BTN} bg-primary text-white hover:bg-primary-hover disabled:opacity-60`}
            >
              {statusSaving && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              Simpan Status
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['DRAFT', 'Draft'],
                ['OPEN', 'Open'],
                ['IN_PROCESS', 'In Process'],
                ['CLOSED', 'Closed'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                disabled={station.status === v}
                onClick={() => setNewStatus(v)}
                className={cn(
                  'h-10 cursor-pointer rounded-lg border text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                  newStatus === v ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-ink-soft hover:bg-slate-50',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="status-note" className="text-xs font-medium text-ink-soft">
              Catatan (opsional)
            </label>
            <textarea
              id="status-note"
              rows={3}
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              placeholder="Alasan perubahan status..."
              className="w-full rounded-lg border border-slate-200 p-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
          {statusError && (
            <p role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
              {statusError}
            </p>
          )}
        </div>
      </Modal>

      <PhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </div>
  )
}

const dueText = (n: number) => (n >= 0 ? `${n} hari lagi` : `Terlambat ${-n} hari`)

const fmtDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'

const STAGE: Record<string, { label: string; tone: 'danger' | 'orange' | 'success' | 'info' }> = {
  OPEN: { label: 'Belum ditindaklanjuti', tone: 'danger' },
  SUBMITTED: { label: 'Menunggu verifikasi', tone: 'orange' },
  ACCEPTED: { label: 'Diterima', tone: 'success' },
  REJECTED: { label: 'Perlu revisi', tone: 'info' },
}

/**
 * Rincian satu NC dalam modal bertab (Temuan, Tindak Lanjut, Riwayat) sehingga halaman utama tetap ringkas.
 * Auditor menerima atau meminta revisi per NC; NC lain berjalan sendiri-sendiri.
 */
function FindingModal({
  finding: f,
  title,
  reference,
  evidence,
  closed,
  busy,
  onClose,
  onOpenPhoto,
  onAccept,
  onReject,
}: {
  finding: Finding
  code: string
  title: string
  reference?: string
  evidence: Photo | null
  closed: boolean
  busy: boolean
  onClose: () => void
  onOpenPhoto: (p: Photo) => void
  onAccept: () => void
  onReject: (note: string) => void
}) {
  const stage = STAGE[f.stage] ?? STAGE.OPEN
  const [tab, setTab] = useState<'finding' | 'followup' | 'history'>(f.stage === 'SUBMITTED' || f.stage === 'ACCEPTED' ? 'followup' : 'finding')
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const latest = f.history[f.history.length - 1]
  const hasFollowup = Boolean(f.followupNote || f.followupPhoto)
  const canReview = f.stage === 'SUBMITTED' && !closed
  const toPhoto = (src: string, id: string, text: string): Photo | null => (evidence ? { ...evidence, id: `${f.id}-${id}`, src, note: text, findingStatus: f.status } : null)

  const tabs: { key: 'finding' | 'followup' | 'history'; label: string }[] = [
    { key: 'finding', label: 'Temuan' },
    { key: 'followup', label: 'Tindak Lanjut' },
    ...(f.history.length > 1 ? [{ key: 'history' as const, label: `Riwayat (${f.history.length})` }] : []),
  ]

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={reference ? `Non-Conformity · ${reference}` : 'Non-Conformity'}
      description={title}
      footer={
        rejecting ? (
          <>
            <button type="button" disabled={busy} onClick={() => setRejecting(false)} className={BTN_OUTLINE}>
              Batal
            </button>
            <button
              type="button"
              disabled={busy || !note.trim()}
              onClick={() => onReject(note.trim())}
              className={`${BTN} bg-danger text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              Kirim Permintaan Revisi
            </button>
          </>
        ) : canReview ? (
          <>
            <button type="button" disabled={busy} onClick={() => setRejecting(true)} className={BTN_OUTLINE}>
              <RotateCcw className="size-4" aria-hidden />
              Minta Revisi
            </button>
            <button type="button" disabled={busy} onClick={onAccept} className={`${BTN} bg-primary text-white hover:bg-primary-hover disabled:opacity-60`}>
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
              Terima
            </button>
          </>
        ) : (
          <button type="button" onClick={onClose} className={BTN_OUTLINE}>
            Tutup
          </button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={f.severity} />
          <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
          <span className="inline-flex items-center gap-1.5 text-sm text-ink-soft">
            <Clock className="size-4" aria-hidden />
            {f.stage === 'ACCEPTED' ? 'Selesai' : f.stage === 'SUBMITTED' ? 'Sudah dikirim' : dueText(f.daysRemaining)} · Tenggat {f.dueDateFull}
          </span>
        </div>

        <div role="tablist" className="flex gap-1 border-b border-slate-200">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                '-mb-px cursor-pointer border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors',
                tab === t.key ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-ink',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'finding' && (
          <div className="grid gap-4 sm:grid-cols-2">
            {f.photo ? (
              <button type="button" onClick={() => evidence && onOpenPhoto(evidence)} title="Klik untuk memperbesar" className="block cursor-zoom-in self-start overflow-hidden rounded-xl border border-slate-200 hover:border-primary">
                <PhotoFrame src={f.photo} alt="Bukti temuan" />
              </button>
            ) : (
              <div className="flex aspect-[16/10] items-center justify-center rounded-xl border border-dashed border-slate-300 text-sm text-slate-500">Belum ada foto</div>
            )}
            <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-ink">
              <div>
                <p className="text-xs font-semibold text-slate-500">Rincian ketidaksesuaian</p>
                <p className="mt-1 whitespace-pre-line">{f.auditorNote || '-'}</p>
              </div>
              {reference && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Referensi</p>
                  <p className="mt-1 text-sm text-ink-soft">{reference}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'followup' &&
          (hasFollowup ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {f.followupPhoto ? (
                <button
                  type="button"
                  onClick={() => {
                    const ph = toPhoto(f.followupPhoto as string, 'fu', f.followupNote ?? '')
                    if (ph) onOpenPhoto(ph)
                  }}
                  title="Klik untuk memperbesar"
                  className="block cursor-zoom-in self-start overflow-hidden rounded-xl border border-slate-200 hover:border-primary"
                >
                  <PhotoFrame src={f.followupPhoto} alt="Bukti perbaikan" />
                </button>
              ) : null}
              <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-ink">
                <div>
                  <p className="text-xs font-semibold text-slate-500">Tindakan korektif{latest ? ` · versi ${latest.version}` : ''}</p>
                  <p className="mt-1 whitespace-pre-line">{f.followupNote || '-'}</p>
                </div>
                <p className="text-sm text-ink-soft">
                  Diisi oleh <span className="font-semibold text-ink">{f.followupBy ?? '-'}</span>
                  {f.followupByEmail && <span className="text-slate-500"> ({f.followupByEmail})</span>} · {fmtDateTime(f.followupAt)}
                </p>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">
              {closed ? 'Tidak ada rincian tindak lanjut.' : 'Belum ada tindak lanjut dari pihak bandara.'}
            </p>
          ))}

        {tab === 'history' && (
          <ol className="flex flex-col gap-4 border-l-2 border-slate-200 pl-4">
            {[...f.history].reverse().map((v) => (
              <li key={v.version} className="flex gap-3">
                {v.photoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      const ph = toPhoto(v.photoUrl as string, `v${v.version}`, v.notes)
                      if (ph) onOpenPhoto(ph)
                    }}
                    className="block w-24 shrink-0 cursor-zoom-in self-start overflow-hidden rounded-lg border border-slate-200"
                  >
                    <PhotoFrame src={v.photoUrl} alt={`Versi ${v.version}`} />
                  </button>
                )}
                <div className="min-w-0 text-sm leading-relaxed text-ink-soft">
                  <p className="font-semibold text-ink">
                    Versi {v.version} · {v.by}{v.byEmail ? ` (${v.byEmail})` : ''} · {fmtDateTime(v.at)}
                  </p>
                  <p className="mt-0.5 whitespace-pre-line">{v.notes}</p>
                  {v.reviewStatus && (
                    <p className={cn('mt-1 font-medium', v.reviewStatus === 'ACCEPTED' ? 'text-primary' : 'text-warning-ink')}>
                      {v.reviewStatus === 'ACCEPTED' ? 'Diterima' : 'Revisi diminta'}
                      {v.reviewedBy ? ` oleh ${v.reviewedBy}` : ''}
                      {v.reviewNotes ? `: ${v.reviewNotes}` : ''}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        {f.stage === 'REJECTED' && f.reviewNotes && (
          <p className="rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm leading-relaxed text-warning-ink">
            <span className="font-bold">Revisi diminta: </span>
            {f.reviewNotes}
          </p>
        )}

        {rejecting && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reject-note" className="text-sm font-medium text-ink">
              Alasan / bagian yang perlu diperbaiki <span className="text-danger">*wajib</span>
            </label>
            <textarea
              id="reject-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={2000}
              autoFocus
              placeholder="Mis. foto belum menunjukkan area yang diperbaiki."
              className="w-full rounded-lg border border-slate-200 p-3 text-[15px] text-ink outline-none focus:border-primary"
            />
            <p className="text-xs text-slate-500">Pihak bandara akan melihat alasan ini dan hanya temuan ini yang dibuka kembali untuk diisi.</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

/**
 * Link unik untuk pihak bandara: tanpa akun, hanya bisa melihat temuan audit ini dan mengisi tindak lanjutnya.
 * Link tetap bisa ditampilkan kembali oleh auditor selama masih berlaku.
 */
function AirportLinkModal({ sessionId, open, onClose }: { sessionId: number; open: boolean; onClose: () => void }) {
  const [info, setInfo] = useState<FollowupLinkInfo | null>(null)
  const [label, setLabel] = useState('')
  const [months, setMonths] = useState('3')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    setInfo(null)
    setError(null)
    fetchFollowupLink(sessionId)
      .then((i) => active && setInfo(i))
      .catch(() => active && setInfo({ active: false }))
    return () => {
      active = false
    }
  }, [sessionId, open])

  async function create() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await createFollowupLink(sessionId, { label: label.trim() || undefined, expires_in_months: Number(months) })
      setInfo(res)
      setCopied(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membuat link')
    } finally {
      setBusy(false)
    }
  }

  async function revoke() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await revokeFollowupLink(sessionId)
      setInfo({ active: false })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mencabut link')
    } finally {
      setBusy(false)
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setError('Gagal menyalin otomatis. Blok teks link lalu salin manual.')
    }
  }

  const url = info?.token ? followupLinkUrl(info.token) : null
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Link Tindak Lanjut Pihak Bandara"
      description="Pihak bandara tidak perlu akun. Link ini hanya menampilkan temuan audit ini dan form tindak lanjutnya."
      footer={
        <button type="button" onClick={onClose} className={BTN_OUTLINE}>
          Tutup
        </button>
      }
    >
      <div className="flex flex-col gap-4">
        {info === null ? (
          <LoaderCircle className="mx-auto size-5 animate-spin text-primary" aria-label="Memuat" />
        ) : info.active ? (
          <>
            {url ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={url}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="Link tindak lanjut"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-ink outline-none"
                  />
                  <button type="button" onClick={() => void copy(url)} className={`${BTN} shrink-0 bg-primary text-white hover:bg-primary-hover`}>
                    {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                    {copied ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Mohon tindak lanjut temuan audit SSQ melalui tautan berikut (tanpa login):\n${url}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="self-start text-sm font-semibold text-primary hover:underline"
                >
                  Bagikan lewat WhatsApp
                </a>
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3.5 py-3 text-sm leading-relaxed text-ink-soft">
                Link{info.label ? ` untuk ${info.label}` : ''} dibuat sebelum fitur tampil ulang, sehingga tidak bisa ditampilkan. Buat ulang link; link lama otomatis tidak berlaku.
              </p>
            )}
            <p className="text-sm text-slate-500">
              Berlaku sampai {fmtDateTime(info.expiresAt)} · terakhir dibuka {fmtDateTime(info.lastUsedAt)}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void create()} className={`${BTN_OUTLINE} disabled:opacity-60`}>
                <RotateCcw className="size-4" aria-hidden />
                Buat Ulang Link
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void revoke()}
                className={`${BTN} border border-danger/30 bg-danger/10 text-danger hover:bg-danger hover:text-white disabled:opacity-60`}
              >
                Cabut Link
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fu-label" className="text-sm font-medium text-ink">
                Untuk siapa (opsional)
              </label>
              <input
                id="fu-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={120}
                placeholder="mis. Unit Operasi Bandara CGK"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[15px] text-ink outline-none focus:border-primary"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fu-days" className="text-sm font-medium text-ink">
                Masa berlaku
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="fu-days"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={24}
                  step={1}
                  value={months}
                  onChange={(e) => setMonths(e.target.value)}
                  className="h-10 w-24 rounded-lg border border-slate-200 bg-white px-3 text-[15px] text-ink outline-none focus:border-primary"
                />
                <span className="text-sm text-ink-soft">bulan (1-24)</span>
              </div>
            </div>
            <button type="button" disabled={busy} onClick={() => void create()} className={`${BTN} self-start bg-primary text-white hover:bg-primary-hover disabled:opacity-60`}>
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
              Buat Link
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
