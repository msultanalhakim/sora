export type AuditStatus = 'DRAFT' | 'OPEN' | 'IN_PROCESS' | 'CLOSED' | 'NOT_AUDITED'
export type AuditMethod = 'On-Site' | 'Online' | '-'
export type Region =
  | 'Pulau Jawa'
  | 'Pulau Sumatera'
  | 'Pulau Kalimantan'
  | 'Pulau Sulawesi'
  | 'Bali & Nusa Tenggara'
  | 'Kepulauan Maluku'
  | 'Pulau Papua'
export type FindingStatus = 'Open' | 'In Process' | 'Closed'
export type Severity = 'MAJOR' | 'MINOR' | 'OBSERVATION'
export type OperationalStatus = 'Aktif' | 'Pemeliharaan' | 'Nonaktif'
export type Role = 'AUDITOR' | 'VERIFIER_ADMIN'
/** Tahap tindak lanjut satu NC: belum diisi, menunggu verifikasi auditor, diterima, atau perlu revisi. */
export type FollowupStage = 'OPEN' | 'SUBMITTED' | 'ACCEPTED' | 'REJECTED'

/** Auditor dirujuk lewat ID (unik); nama hanya untuk tampilan. */
export interface AuditorOption {
  id: number
  name: string
  position: string
}

/** Satu kiriman tindak lanjut (riwayat versi). */
export interface FollowupVersion {
  version: number
  notes: string
  photoUrl: string | null
  by: string
  byEmail?: string | null
  source: 'LINK' | 'STAFF'
  at: string
  reviewStatus: 'ACCEPTED' | 'REJECTED' | null
  reviewNotes: string | null
  reviewedBy: string | null
  reviewedAt: string | null
}

export const REGIONS: Region[] = [
  'Pulau Jawa',
  'Pulau Sumatera',
  'Pulau Kalimantan',
  'Pulau Sulawesi',
  'Bali & Nusa Tenggara',
  'Kepulauan Maluku',
  'Pulau Papua',
]

/** Batas waktu tindak lanjut temuan (hari sejak audit dikirim). NC biasanya tuntas 2-3 bulan, jadi dibuat selaras. */
/** Target skor kepatuhan nasional (%). */
export const TARGET_SCORE = 90

export const DUE_DAYS: Record<Severity, number> = { MAJOR: 60, MINOR: 90, OBSERVATION: 90 }

export interface UserAccount {
  id: number
  email: string
  name: string
  position: string
  role: Role
  isAdmin: boolean
}

export interface Verification {
  by: string
  at: string
  note: string
}

export interface Station {
  code: string
  name: string
  region: Region
  branchClass: number
  /** Sesi ini diaudit dengan ceklis ISAGO (sesi yang ada memakai penanda miliknya; cabang tanpa sesi mengikuti cabang) */
  isIsago?: boolean
  /** Cabang berstatus ISAGO (nilai bawaan sesi baru) */
  branchIsago?: boolean
  /** Interval wajib audit (tahun): level 1 = 1 tahun, level 2 & 3 = 2 tahun, atau sesuai pengaturan cabang */
  auditIntervalYears?: number
  auditIntervalCustom?: boolean
  operationalStatus: OperationalStatus
  sessionId: number | null
  year: string
  method: AuditMethod
  score: number | null
  status: AuditStatus
  ncTotal: number
  ncDone: number
  majorCount: number
  minorCount: number
  observationCount: number
  nearestMajorDue: string | null
  nearestMinorDue: string | null
  nearestObsDue: string | null
  /** Tanggal tenggat terdekat (YYYY-MM-DD) untuk tiap tingkat temuan */
  /** Jumlah temuan yang belum tuntas per tingkat (data rill dari database) */
  majorOpen?: number
  minorOpen?: number
  obsOpen?: number
  nearestMajorDueDate?: string | null
  nearestMinorDueDate?: string | null
  nearestObsDueDate?: string | null
  auditDate: string | null
  /** Tanggal audit YYYY-MM-DD, dipakai untuk pengurutan yang benar. */
  auditDateIso?: string | null
  /** Tanggal selesai audit YYYY-MM-DD (rentang jadwal); null = satu hari. */
  auditEndDateIso?: string | null
  /** Seluruh auditor/verifikator boleh mengisi sesi; false hanya bila sesi tidak ada. */
  canEdit?: boolean
  auditors: string[]
  auditorIds: number[]
  /** Jumlah NC yang sudah dikirim pihak bandara dan menunggu ditinjau auditor */
  pendingReview?: number
  /** Pernah terlambat menindaklanjuti NCR (penanda permanen dari database) */
  wasLate?: boolean
  c: number
  nc: number
  na: number
  draftProgress?: number
  verification?: Verification
  revisionNote?: string
}

export interface ChecklistItem {
  id: string
  title: string
  ref?: string
  defaultSeverity?: Severity
  /** Item khusus audit ISAGO: hanya tampil pada sesi ISAGO */
  isago?: boolean
  /** Child-list: id & judul sub-list induk (judul kelompok yang tidak dijawab) */
  groupId?: string
  groupTitle?: string
  groupRef?: string
  /** Nomor tampilan: 1.2 (sub-list) atau 1.2.3 (child-list). Diisi oleh numberChecklist. */
  code?: string
  groupCode?: string
}

export interface ChecklistCategory {
  id: number
  title: string
  /** Seluruh section khusus ISAGO */
  isago?: boolean
  items: ChecklistItem[]
}

export interface Photo {
  id: string
  station: string
  year: string
  itemId: string
  result: 'C' | 'NC'
  severity?: Severity
  findingStatus: FindingStatus | null
  note: string
  auditor: string
  date: string
  src: string
}

/** Hasil satu item pada sesi audit (bentuk respons API). */
export interface ItemResult {
  itemId: string
  status: 'C' | 'NC' | 'NA' | null
  severity: Severity | null
  notes: string
  /** Referensi ketidaksesuaian (klausul/regulasi/manual yang dilanggar), hanya untuk NC */
  reference?: string
  photoUrl: string | null
  updatedAt: string | null
  pic: string | null
  dueDaysLimit: number | null
  dueDate: string | null
  dueDateFull?: string | null
  daysRemaining: number | null
  findingStatus: FindingStatus | null
  followupNote: string | null
  followupPhotoUrl: string | null
  /** Pengisi tindak lanjut (pihak bandara menulis namanya sendiri) dan waktunya */
  followupBy?: string | null
  followupByEmail?: string | null
  followupAt?: string | null
  stage: FollowupStage | null
  reviewNotes: string | null
  history: FollowupVersion[]
}

export interface Finding {
  id: string
  station: string
  itemId: string
  severity: Severity
  dueDaysLimit: number
  daysRemaining: number
  dueDate: string
  dueDateFull: string
  description: string
  auditorNote: string
  status: FindingStatus
  progress: number
  pic: string
  photo: string
  followupNote?: string
  followupPhoto?: string
  followupBy?: string
  followupByEmail?: string
  followupAt?: string
  stage: FollowupStage
  reviewNotes?: string
  history: FollowupVersion[]
}

/** Satu tahun pada panel perbandingan; quarters = skor tiap kuartal Q1-Q4 (null bila belum ada audit). */
export interface YearComparison {
  year: string
  audits: number
  score: number | null
  nc: number
  major: number
  minor: number
  obs: number
  quarters: (number | null)[]
}

export interface DashboardData {
  kpi: {
    score: number | null
    delta: number | null
    c: number
    nc: number
    na: number
    major: number
    minor: number
    obs: number
    open: number
    process: number
    closed: number
    audited: number
    branches: number
    /** Cabang yang tidak wajib diaudit pada tahun terpilih (belum jatuh siklus) */
    exempt?: number
    /** NC lewat tenggat dan NC yang menunggu verifikasi auditor */
    overdue?: number
    awaiting?: number
    /** NC belum tuntas yang tenggatnya terdekat (Major < 15 hari, lainnya < 30 hari) */
    dueSoon?: number
    /** Temuan kritis = overdue + dueSoon */
    critical?: number
    /** Total sesi audit terjadwal pada tahun terpilih dan yang sudah dikirim (selesai) */
    scheduled?: number
    completed?: number
    /** Total NCR (Major + Minor) tahun sebelumnya; null bila tahun itu belum ada audit */
    prevNcr?: number | null
  }
  /** Status tindak lanjut NCR (Major + Minor), sudah mengikuti kategori yang dipilih */
  followup?: { done: number; review: number; overdue: number; process: number }
  /** Cabang yang masih punya NCR (Major/Minor) belum close, urut terlambat lalu NCR terbanyak. Ikut kategori terpilih. */
  openBranches?: { code: string; name: string; score: number | null; total: number; major: number; minor: number; overdue: number; nextDue: string | null }[]
  /** prev = jumlah temuan kategori yang sama pada tahun sebelumnya (null bila tahun lalu belum ada audit) */
  categories: { name: string; count: number; major: number; minor: number; obs: number; prev?: number | null }[]
  /** Skor per tahun (opsional, dipakai ringkasan wawasan tren jika tersedia) */
  yearly?: { year: string; score: number | null }[]
}

/**
 * Data referensi dari database. Diisi sekali setelah login (lihat use-audit-store)
 * dan dibaca bersama oleh seluruh tampilan. Array diisi di tempat agar referensi impor tetap valid.
 */
export const STATIONS: Station[] = []
export const CHECKLIST: ChecklistCategory[] = []
export const AVAILABLE_YEARS: string[] = []

/** Penomoran list (1), sub-list (1.1), dan child-list (1.1.1) mengikuti urutan dari server. */
export function numberChecklist(cats: ChecklistCategory[]) {
  cats.forEach((cat, ci) => {
    let k = 0
    let j = 0
    let lastGroup: string | undefined
    cat.items.forEach((it) => {
      if (!it.groupId) {
        k += 1
        it.code = `${ci + 1}.${k}`
        it.groupCode = undefined
        lastGroup = undefined
        return
      }
      if (it.groupId !== lastGroup) {
        k += 1
        j = 0
        lastGroup = it.groupId
      }
      j += 1
      it.groupCode = `${ci + 1}.${k}`
      it.code = `${ci + 1}.${k}.${j}`
    })
  })
}

/**
 * Warna tegas per section utama (poin 1, 2, 3, ...) agar mudah dibedakan.
 * Kelas ditulis utuh (bukan disusun dinamis) supaya terdeteksi Tailwind.
 */
export interface SectionTone {
  /** Badge nomor section utama */
  solid: string
  /** Latar header section utama */
  head: string
  /** Garis tebal di sisi kiri header section utama */
  bar: string
  /** Latar section judul (1.1) */
  sub: string
  /** Teks berwarna */
  text: string
  /** Pil kode section judul (1.1) */
  pill: string
  /** Garis tipis rincian (1.1.1) */
  rail: string
  /** Chip jumlah / label */
  chip: string
}

export const SECTION_TONES: SectionTone[] = [
  { solid: 'bg-primary', head: 'bg-mist/60', bar: 'border-primary', sub: 'bg-sage-soft/50', text: 'text-primary', pill: 'border-sage bg-white text-primary', rail: 'border-sage/50', chip: 'bg-sage-soft text-primary' },
]

/** Warna section utama ke-n (0-based); berulang bila section lebih dari enam. */
export const sectionTone = (index: number): SectionTone => SECTION_TONES[((index % SECTION_TONES.length) + SECTION_TONES.length) % SECTION_TONES.length]

/** Judul kelompok sub-list yang harus ditampilkan tepat sebelum item ke-idx (hanya pada child pertama tiap kelompok). */
export function groupHeaderAt(items: ChecklistItem[], idx: number): { code: string; title: string; ref?: string } | null {
  const it = items[idx]
  if (!it?.groupId || (idx > 0 && items[idx - 1].groupId === it.groupId)) return null
  return { code: it.groupCode ?? '', title: it.groupTitle ?? '', ref: it.groupRef }
}

/** Perbarui hanya daftar cabang/sesi (tanpa memuat ulang ceklis & auditor) setelah perubahan data audit. */
export function setStations(stations: Station[], years: string[]) {
  STATIONS.splice(0, STATIONS.length, ...stations)
  AVAILABLE_YEARS.splice(0, AVAILABLE_YEARS.length, ...years)
}

export function setReference(data: { stations: Station[]; checklist: ChecklistCategory[]; years: string[] }) {
  STATIONS.splice(0, STATIONS.length, ...data.stations)
  CHECKLIST.splice(0, CHECKLIST.length, ...data.checklist.filter((c) => c.items.length > 0))
  numberChecklist(CHECKLIST)
  AVAILABLE_YEARS.splice(0, AVAILABLE_YEARS.length, ...data.years)
}

/**
 * Ceklis yang berlaku untuk satu sesi: sesi ISAGO memakai seluruh item, sesi biasa tanpa item khusus ISAGO.
 * Nomor tampilan (code) tetap mengikuti master sehingga rujukan antar sesi konsisten.
 */
export function checklistFor(isIsago?: boolean): ChecklistCategory[] {
  if (isIsago) return CHECKLIST
  return CHECKLIST.filter((c) => !c.isago)
    .map((c) => ({ ...c, items: c.items.filter((i) => !i.isago) }))
    .filter((c) => c.items.length > 0)
}

/** YYYY-MM-DD menjadi dd/mm/yyyy. */
export const fmtIso = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '-')

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

/** YYYY-MM-DD menjadi "20 November 2026". */
export const fmtLongDate = (iso: string | null | undefined) => {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null
  return m ? `${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : '-'
}

/** Tanggal audit dd/mm/yyyy; bila beberapa hari: "dd/mm/yyyy – dd/mm/yyyy". */
export function auditDateLabel(s: Pick<Station, 'auditDate' | 'auditDateIso' | 'auditEndDateIso'>) {
  if (s.auditDateIso && s.auditEndDateIso && s.auditEndDateIso > s.auditDateIso) return `${fmtIso(s.auditDateIso)} – ${fmtIso(s.auditEndDateIso)}`
  return s.auditDate ?? '-'
}

export const defaultYear = () => AVAILABLE_YEARS[0] ?? String(new Date().getFullYear())

export function getStation(code: string) {
  return STATIONS.find((s) => s.code === code)
}

export function getChecklistItem(id: string) {
  for (const category of CHECKLIST) {
    const item = category.items.find((i) => i.id === id)
    if (item) return { ...item, category }
  }
  return undefined
}

export function statusLabel(s: Station) {
  switch (s.status) {
    case 'CLOSED':
      return 'Closed'
    // Selama masih ada NC yang belum tuntas (bisa 2-3 bulan), audit tetap On Progress
    case 'IN_PROCESS':
    case 'OPEN':
      return s.ncTotal > 0 ? `On Progress (${s.ncDone}/${s.ncTotal} NCR)` : 'On Progress'
    case 'DRAFT':
      return `Draft (${s.draftProgress ?? 0}%)`
    default:
      return 'Tidak Dijadwalkan'
  }
}

/** Sisa hari dari label tenggat ("12 hari lagi", "Terlambat 3 hari"); null jika belum berjalan atau selesai. */
export function dueDays(label: string | null): number | null {
  const m = label?.match(/^(\d+) hari lagi|^Terlambat (\d+) hari/)
  return m ? (m[1] !== undefined ? Number(m[1]) : -Number(m[2])) : null
}

/** Ubah hasil item berstatus NC menjadi daftar temuan. */
export function toFindings(station: Station, results: ItemResult[]): Finding[] {
  return results
    .filter((r) => r.status === 'NC' && r.severity)
    .sort((a, b) => Number(a.itemId) - Number(b.itemId))
    .map((r, i) => {
      const status = r.findingStatus ?? 'Open'
      return {
        id: `${station.code}-NC-${i + 1}`,
        station: station.code,
        itemId: r.itemId,
        severity: r.severity!,
        dueDaysLimit: r.dueDaysLimit ?? DUE_DAYS[r.severity!],
        daysRemaining: r.daysRemaining ?? 0,
        dueDate: r.dueDate ?? '-',
        dueDateFull: r.dueDateFull ?? r.dueDate ?? '-',
        description: r.notes,
        auditorNote: r.notes,
        status,
        progress: status === 'Closed' ? 100 : status === 'In Process' ? 60 : 25,
        pic: r.pic ?? '',
        photo: r.photoUrl ?? '',
        followupNote: r.followupNote ?? undefined,
        followupPhoto: r.followupPhotoUrl ?? undefined,
        followupBy: r.followupBy ?? undefined,
        followupByEmail: r.followupByEmail ?? undefined,
        followupAt: r.followupAt ?? undefined,
        stage: r.stage ?? 'OPEN',
        reviewNotes: r.reviewNotes ?? undefined,
        history: r.history ?? [],
      }
    })
}
