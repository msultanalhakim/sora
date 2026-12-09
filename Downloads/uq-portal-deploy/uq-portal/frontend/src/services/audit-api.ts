import type { AuditorOption, ChecklistCategory, DashboardData, FollowupStage, FollowupVersion, ItemResult, Photo, Region, Severity, Station, UserAccount, YearComparison } from '@/lib/audit-data'

const API_BASE_URL = (import.meta as unknown as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL || '/api/v1'
const ASSET_ORIGIN = API_BASE_URL.replace(/\/api\/v1\/?$/, '')

const TOKEN_STORAGE_KEY = 'uq_audit_token'
const USER_STORAGE_KEY = 'uq_audit_user'
const VIEW_STORAGE_KEY = 'uq_audit_view'
const MEDIA_STORAGE_KEY = 'uq_audit_media'

let token: string | null = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_STORAGE_KEY) : null
let mediaToken: string | null = typeof window !== 'undefined' ? localStorage.getItem(MEDIA_STORAGE_KEY) : null
let onUnauthorized: () => void = () => {}

export const getAuthToken = (): string | null => {
  if (!token && typeof window !== 'undefined') {
    token = localStorage.getItem(TOKEN_STORAGE_KEY)
  }
  return token
}

export const setAuthToken = (t: string | null) => {
  token = t
  if (typeof window === 'undefined') return
  if (t) {
    localStorage.setItem(TOKEN_STORAGE_KEY, t)
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    localStorage.removeItem(USER_STORAGE_KEY)
    localStorage.removeItem(VIEW_STORAGE_KEY)
    mediaToken = null
    localStorage.removeItem(MEDIA_STORAGE_KEY)
  }
}

/** Token media: tiket baca-saja agar <img> dapat memuat foto audit (yang tidak lagi publik). */
export const setMediaToken = (t: string | null | undefined) => {
  mediaToken = t ?? null
  if (typeof window === 'undefined') return
  if (t) localStorage.setItem(MEDIA_STORAGE_KEY, t)
  else localStorage.removeItem(MEDIA_STORAGE_KEY)
}

export const getStoredUser = (): UserAccount | null => {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY)
    const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY)
    if (!raw || !savedToken) return null
    return JSON.parse(raw) as UserAccount
  } catch {
    return null
  }
}

export const setStoredUser = (user: UserAccount | null) => {
  if (typeof window === 'undefined') return
  if (user) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user))
  } else {
    localStorage.removeItem(USER_STORAGE_KEY)
  }
}

export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn
}

export const assetUrl = (path?: string | null) => {
  if (!path) return ''
  if (path.startsWith('http')) return path
  const url = `${ASSET_ORIGIN}${path}`
  return mediaToken ? `${url}${url.includes('?') ? '&' : '?'}mt=${encodeURIComponent(mediaToken)}` : url
}

async function request<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init
  const activeToken = getAuthToken()
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: {
      ...(json !== undefined && { 'Content-Type': 'application/json' }),
      ...(activeToken && { Authorization: `Bearer ${activeToken}` }),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  const body = await res.json().catch(() => ({}))
  if (res.status === 401 && activeToken && path !== '/auth/login') {
    setAuthToken(null)
    onUnauthorized()
  }
  if (!res.ok) throw new Error(body.message || 'Terjadi kesalahan pada server')
  // Endpoint tanpa `data` (mis. { success: true }) tidak boleh menghasilkan undefined agar pemanggil tidak crash saat membaca properti
  return (body.data ?? body) as T
}

const send = (method: string, json?: unknown) => ({ method, json: json ?? {} })

export async function login(email: string, password: string) {
  const res = await request<{ token: string; mediaToken: string; user: UserAccount }>('/auth/login', send('POST', { email, password }))
  // Otomatis simpan token dan data user ke localStorage begitu login sukses
  setAuthToken(res.token)
  setMediaToken(res.mediaToken)
  setStoredUser(res.user)
  return res
}

/** Setelah sandi diganti, token lama dicabut server; simpan token baru agar sesi ini tetap berjalan. */
export async function changePassword(current_password: string, new_password: string) {
  const res = await request<{ token: string; mediaToken: string }>('/auth/change-password', send('POST', { current_password, new_password }))
  if (res?.token) setAuthToken(res.token)
  if (res?.mediaToken) setMediaToken(res.mediaToken)
}

export async function fetchCurrentUser() {
  const res = await request<{ user: UserAccount; mediaToken?: string }>('/auth/me')
  if (res.mediaToken) setMediaToken(res.mediaToken)
  return res
}

export const logoutApi = () =>
  request<{ loggedOutAt: string }>('/auth/logout', send('POST')).catch(() => undefined)

export async function fetchReference() {
  const [stationData, checklist, auditors] = await Promise.all([
    request<{ stations: Station[]; years: string[] }>('/stations'),
    request<ChecklistCategory[]>('/checklist'),
    request<AuditorOption[]>('/employees/auditors'),
  ])
  return {
    stations: stationData.stations,
    years: stationData.years,
    checklist,
    auditors,
  }
}

/** Hanya daftar cabang/sesi terbaru (ringan); dipakai setelah mengisi atau mengubah audit. */
export const fetchStations = () => request<{ stations: Station[]; years: string[] }>('/stations')

/** Satu sesi persis (tanpa memuat seluruh daftar). */
export const fetchSession = (sessionId: number) => request<Station>(`/sessions/${sessionId}`)

/** Angka ringkas untuk lencana menu: tindak lanjut menunggu verifikasi dan NC terlambat. */
export const fetchSummary = () => request<{ awaiting: number; overdue: number }>('/summary')

/** Seluruh sesi (satu baris per sesi), opsional difilter tahun. Dipakai halaman Sesi Audit & Draft. */
export async function fetchSessionList(year?: string) {
  const q = year && year !== 'Semua' ? `?year=${encodeURIComponent(year)}` : ''
  const data = await request<{ stations: Station[]; years: string[] }>(`/sessions${q}`)
  return data.stations
}

/** Foto bukti dipaginasi di server (galeri bisa berisi ribuan foto). */
export async function fetchPhotos(p: { station: string; year: string; result: string; limit: number; offset: number }) {
  const q = new URLSearchParams({ limit: String(p.limit), offset: String(p.offset) })
  if (p.station !== 'Semua') q.set('station', p.station)
  if (p.year !== 'Semua') q.set('year', p.year)
  if (p.result !== 'Semua') q.set('result', p.result)
  const r = await request<{ items: Photo[]; total: number; c: number; nc: number }>(`/photos?${q}`)
  return { ...r, items: r.items.map((x) => ({ ...x, src: assetUrl(x.src) })) }
}

export const fetchDashboard = (years: string | string[], stations: string[] = [], status = 'Semua', category = 'Semua') => {
  const list = Array.isArray(years) ? years : [years]
  const q = new URLSearchParams({ years: list.join(',') })
  if (stations.length) q.set('stations', stations.join(','))
  const code = { 'On Progress': 'ON_PROGRESS', Closed: 'CLOSED' }[status]
  if (code) q.set('status', code)
  if (category !== 'Semua') q.set('category', category)
  return request<DashboardData>(`/dashboard?${q}`)
}

export const fetchComparison = (years: string[], stations: string[] = []) => {
  const q = new URLSearchParams({ years: years.join(',') })
  if (stations.length) q.set('stations', stations.join(','))
  return request<YearComparison[]>(`/dashboard/compare?${q}`)
}

export const fetchBranchHistory = (code: string) =>
  request<
    {
      year: string
      auditDate: string
      method: 'On-Site' | 'Online'
      auditors: string[]
      c: number
      nc: number
      na: number
      score: number
      status: Station['status']
    }[]
  >(`/stations/${encodeURIComponent(code)}/history`)

export async function fetchSessionResults(sessionId: number) {
  const rows = await request<ItemResult[]>(`/sessions/${sessionId}/results`)
  return rows.map((r) => ({
    ...r,
    photoUrl: r.photoUrl ? assetUrl(r.photoUrl) : null,
    followupPhotoUrl: r.followupPhotoUrl ? assetUrl(r.followupPhotoUrl) : null,
    history: (r.history ?? []).map((h: FollowupVersion) => ({ ...h, photoUrl: h.photoUrl ? assetUrl(h.photoUrl) : null })),
  }))
}

export const createSession = (payload: { branch_code: string; audit_date: string; end_date?: string | null; method: string; auditor_ids: number[]; is_isago?: boolean }) =>
  request<{ sessionId: number }>('/sessions', send('POST', payload))

export const autosaveChecklistItem = (
  sessionId: number,
  itemId: string,
  payload: { result_status: 'C' | 'NC' | 'NA' | null; severity: Severity; auditor_notes: string; nc_reference?: string; clear_evidence?: boolean },
) => request(`/sessions/${sessionId}/items/${itemId}/autosave`, send('PATCH', payload))

/** Foto temuan audit. Tindak lanjut (bukti perbaikan) diunggah pihak bandara lewat tautan, bukan di sini. */
export function uploadAuditPhoto(sessionId: number, itemId: string, file: File) {
  const form = new FormData()
  form.append('photo', file)
  return request<{ url: string }>(`/sessions/${sessionId}/items/${itemId}/upload-photo`, { method: 'POST', body: form })
}

export const submitSession = (sessionId: number) => request(`/sessions/${sessionId}/submit`, send('POST'))

/** Tutup audit (Closed): hanya berhasil bila seluruh NC sudah diterima. */
export const closeSession = (sessionId: number, notes?: string) => request(`/sessions/${sessionId}/verify`, send('POST', { action: 'APPROVE_CLOSE', notes }))

/** Terima atau minta revisi tindak lanjut satu NC. Alasan wajib saat meminta revisi. */
export const reviewFinding = (sessionId: number, itemId: string, action: 'ACCEPT' | 'REJECT', notes?: string) =>
  request(`/sessions/${sessionId}/items/${itemId}/review`, send('PATCH', { action, notes }))

// Master data
export interface MasterData {
  branches: {
    id: number
    branch_code: string
    branch_name: string
    region: Station['region']
    branch_class: number
    is_isago: number
    operational_status: Station['operationalStatus']
    is_active: number
    in_use: number
  }[]
  employees: { id: number; email: string; full_name: string; position: string; role: UserAccount['role']; is_active: number; in_use: number }[]
  categories: { id: number; category_name: string; audit_scope: 'UMUM' | 'ISAGO'; is_active: number; in_use: number }[]
  items: { id: number; category_id: number; parent_id: number | null; item_level?: 2 | 3; audit_scope: 'UMUM' | 'ISAGO'; question_text: string; reference_standard: string | null; default_severity: Severity; is_active: number; in_use: number }[]
  regions: Region[]
}

export const fetchMaster = () => request<MasterData>('/master')

export const toggleMasterActive = (table: 'branches' | 'employees' | 'categories' | 'items', id: number) =>
  request(`/master/${table}/${id}/toggle-active`, send('PATCH'))

export const createMaster = (resource: 'categories' | 'items' | 'branches' | 'employees', payload: Record<string, unknown>) =>
  request(`/master/${resource}`, send('POST', payload))

/** Impor massal struktur ceklis dari baris Excel (Section, Judul, Rincian, Referensi). */
export const importChecklist = (rows: { section: string; title: string; detail: string; reference: string }[]) =>
  request<{ success: boolean; sections: number; titles: number; details: number; skipped: number; updated?: number }>('/master/checklist/import', send('POST', { rows }))

export const updateBranch = (
  code: string,
  payload: { branch_name?: string; region?: string; branch_class?: number; audit_interval_years?: number | null; operational_status?: string; is_isago?: boolean },
) =>
  request(`/master/branches/${encodeURIComponent(code)}`, send('PATCH', payload))

export const updateCategory = (id: number, change: string | { name?: string; isago?: boolean }) =>
  request(`/master/categories/${id}`, send('PATCH', typeof change === 'string' ? { name: change } : change))

export const updateItem = (
  id: number,
  payload: { question_text?: string; reference_standard?: string; default_severity?: Severity; category_id?: number; parent_id?: number | null; isago?: boolean },
) => request(`/master/items/${id}`, send('PATCH', payload))

export const updateEmployee = (
  id: number,
  payload: { email?: string; full_name?: string; position?: string; role?: UserAccount['role']; password?: string },
) => request(`/master/employees/${id}`, send('PATCH', payload))

/** Reset sandi akun oleh verifikator: server membuat sandi acak dan mengembalikannya sekali saja. */
export const resetEmployeePassword = (id: number) =>
  request<{ password: string }>(`/master/employees/${id}/reset-password`, send('POST'))

/** Hapus permanen: server menolak bila data sudah berelasi/digunakan. */
export const deleteMaster = (table: 'branches' | 'employees' | 'categories' | 'items', id: number) =>
  request(`/master/${table}/${id}`, send('DELETE'))

// Manajemen sesi (auditor & verifikator)
export const updateSession = (sessionId: number, payload: { audit_date?: string; end_date?: string | null; method?: string; auditor_ids?: number[]; is_isago?: boolean }) =>
  request(`/sessions/${sessionId}`, send('PATCH', payload))

/** Koreksi hasil satu item oleh verifikator (C/NC/NA, tingkat temuan, catatan audit). */
export const adminEditItem = (
  sessionId: number,
  itemId: string,
  payload: { result_status: 'C' | 'NC' | 'NA'; severity: Severity | null; auditor_notes: string; nc_reference?: string },
) => request(`/sessions/${sessionId}/items/${itemId}/admin-edit`, send('PATCH', payload))

/** Ubah status sesi oleh verifikator. */
export const adminSetSessionStatus = (sessionId: number, status: 'DRAFT' | 'OPEN' | 'IN_PROCESS' | 'CLOSED', notes?: string) =>
  request(`/sessions/${sessionId}/status`, send('PATCH', { status, notes }))

export const deleteSession = (sessionId: number) => request(`/sessions/${sessionId}`, send('DELETE'))

// Tautan tindak lanjut untuk pihak bandara (dibuat auditor; tanpa login bagi pihak bandara)
export interface FollowupLinkInfo {
  active: boolean
  label?: string | null
  createdAt?: string
  expiresAt?: string | null
  lastUsedAt?: string | null
  /** Ada selama link dibuat setelah migrasi 011; link lama tidak punya token dan perlu dibuat ulang */
  token?: string
}

export const fetchFollowupLink = (sessionId: number) => request<FollowupLinkInfo>(`/sessions/${sessionId}/followup-link`)

export const createFollowupLink = (sessionId: number, payload: { label?: string; expires_in_months?: number }) =>
  request<FollowupLinkInfo>(`/sessions/${sessionId}/followup-link`, send('POST', payload))

export const revokeFollowupLink = (sessionId: number) => request(`/sessions/${sessionId}/followup-link`, send('DELETE'))

/** Alamat tautan untuk pihak bandara. Token ditaruh di fragmen (#) agar tidak masuk log server / header Referer. */
export const followupLinkUrl = (token: string) => `${window.location.origin}/tl/${token}`

// Halaman publik pihak bandara (tanpa Authorization)
export interface PublicFinding {
  itemId: string
  title: string
  groupTitle: string | null
  reference: string | null
  severity: Severity
  auditorNote: string
  ncReference?: string | null
  dueDate: string | null
  daysRemaining: number | null
  stage: FollowupStage
  reviewNotes: string | null
  followupNote: string
  followupBy: string | null
  followupByEmail: string | null
  followupAt: string | null
  findingPhotoUrl: string | null
  followupPhotoUrl: string | null
}

export interface PublicFollowup {
  branchCode: string
  branchName: string
  region: string
  year: string
  auditDate: string
  label: string | null
  expiresAt: string | null
  editable: boolean
  closed: boolean
  findings: PublicFinding[]
}

async function publicRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.message || 'Terjadi kesalahan pada server')
  return (body.data ?? body) as T
}

export async function fetchPublicFollowup(token: string) {
  const data = await publicRequest<PublicFollowup>(`/public/followup/${encodeURIComponent(token)}`)
  const abs = (u: string | null) => (u ? `${ASSET_ORIGIN}${u}` : null)
  return {
    ...data,
    findings: data.findings.map((f) => ({ ...f, findingPhotoUrl: abs(f.findingPhotoUrl), followupPhotoUrl: abs(f.followupPhotoUrl) })),
  }
}

export function submitPublicFollowup(token: string, itemId: string, p: { notes: string; name: string; email: string; photo?: File }) {
  const form = new FormData()
  form.append('followup_notes', p.notes)
  form.append('submitter_name', p.name)
  form.append('submitter_email', p.email)
  if (p.photo) form.append('photo', p.photo)
  return publicRequest(`/public/followup/${encodeURIComponent(token)}/items/${itemId}`, { method: 'POST', body: form })
}

// Log aktivitas (khusus verifikator)
export interface ActivityLog {
  id: number
  actor: string
  actorType: 'STAFF' | 'LINK' | 'SYSTEM'
  action: string
  sessionId: number | null
  branch: string | null
  year: string | null
  summary: string
  at: string
}

export const fetchActivityLogs = (p: { limit: number; offset: number; action?: string; q?: string; from?: string; to?: string }) => {
  const q = new URLSearchParams({ limit: String(p.limit), offset: String(p.offset) })
  if (p.action) q.set('action', p.action)
  if (p.q) q.set('q', p.q)
  if (p.from) q.set('from', p.from)
  if (p.to) q.set('to', p.to)
  return request<{ items: ActivityLog[]; total: number }>(`/activity-logs?${q}`)
}
