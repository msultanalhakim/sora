import {
  Check,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  KeyRound,
  LoaderCircle,
  MapPin,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { cloneElement, isValidElement, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { REGIONS, sectionTone, type Region } from '@/lib/audit-data'
import {
  createMaster,
  deleteMaster,
  fetchMaster,
  importChecklist,
  resetEmployeePassword,
  toggleMasterActive,
  updateBranch,
  updateCategory,
  updateEmployee,
  updateItem,
} from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { downloadCsv } from '@/lib/csv'
import { exportChecklistExcel, parseChecklistFile } from '@/lib/checklist-excel'
import { Card, CodeBadge, FilterPopover, FlatSelect, InlineSelect, SearchPill, Segmented, SortTh, TableToolbar } from '../shared'
import { AlertModal, Modal } from '../ui'
import { Pagination, usePagination } from '../pagination'
import { ActiveBadge, RowActions } from './row-actions'
import { IsagoBadge } from '../status'

const PAGE_SIZE = 10

/** Pembanding urut: teks tanpa peka huruf besar/kecil & angka alami ("2" < "10"), angka numerik. */
function compareValues(a: string | number, b: string | number, asc: boolean): number {
  const r =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b), 'id', { numeric: true, sensitivity: 'base' })
  return asc ? r : -r
}

type MasterTab = 'categories' | 'branches' | 'employees'

interface DynamicSubItem {
  id: number
  /** Child-list: id sub-list induk (null bila sub-list biasa) */
  parentId: number | null
  questionText: string
  reference: string
  /** Khusus audit ISAGO */
  isago: boolean
  active: boolean
  inUse: boolean
}

interface DynamicCategory {
  id: number
  name: string
  /** Seluruh isi section khusus audit ISAGO */
  isago: boolean
  active: boolean
  inUse: boolean
  items: DynamicSubItem[]
}

interface BranchRow {
  id: number
  code: string
  name: string
  region: Region
  branchClass: number
  /** Cabang yang menjalani audit ISAGO (nilai bawaan sesi baru) */
  isago: boolean
  opStatus: 'Aktif' | 'Pemeliharaan' | 'Nonaktif'
  active: boolean
  inUse: boolean
}

interface EmployeeRow {
  id: number
  email: string
  fullName: string
  position: string
  role: 'AUDITOR' | 'VERIFIER_ADMIN'
  active: boolean
  inUse: boolean
}

export function MasterDataView({ onChanged }: { onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<MasterTab>('categories')
  const [searchQuery, setSearchQuery] = useState('')
  // Filter pill tabel (hanya menyaring tampilan)
  const [regionFilter, setRegionFilter] = useState('Semua')
  const [activeFilter, setActiveFilter] = useState('Semua')
  const [visBranchCols] = useState<string[]>(['region', 'status'])
  const [visEmpCols] = useState<string[]>(['position', 'role', 'status'])
  /** Navigasi struktur ceklis: section utama terpilih lalu section judul terpilih */
  const [navCat, setNavCat] = useState<number | null>(null)
  const [navTitle, setNavTitle] = useState<number | null>(null)

  const [sortField, setSortField] = useState<string>('default')
  const [sortAsc, setSortAsc] = useState<boolean>(true)

  const [categories, setCategories] = useState<DynamicCategory[]>([])
  const [newCatModal, setNewCatModal] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [newCatIsago, setNewCatIsago] = useState(false)

  const [newSubModalOpen, setNewSubModalOpen] = useState(false)
  const [targetCatId, setTargetCatId] = useState<number>(0)
  const [newSubText, setNewSubText] = useState('')
  const [newSubParent, setNewSubParent] = useState<number | null>(null)
  /** 2 = Section Judul (1.1), 3 = Rincian (1.1.1) */
  const [newSubLevel, setNewSubLevel] = useState<2 | 3>(2)
  const [newSubRef, setNewSubRef] = useState('')
  const [newSubIsago, setNewSubIsago] = useState(false)

  const [branches, setBranches] = useState<BranchRow[]>([])
  const [newBranchModal, setNewBranchModal] = useState(false)
  const [bCode, setBCode] = useState('')
  const [bName, setBName] = useState('')
  const [bRegion, setBRegion] = useState<Region>(REGIONS[0])
  const [bClass, setBClass] = useState<number>(1)
  const [bIsago, setBIsago] = useState(false)

  const [employees, setEmployees] = useState<EmployeeRow[]>([])
  const [newEmpModal, setNewEmpModal] = useState(false)
  const [eEmail, setEEmail] = useState('')
  const [eName, setEName] = useState('')
  const [ePos, setEPos] = useState('')
  const [eRole, setERole] = useState<'AUDITOR' | 'VERIFIER_ADMIN'>('AUDITOR')
  const [ePass, setEPass] = useState('')

  // Dialog konfirmasi (hapus / deactivate / activate)
  const [dialog, setDialog] = useState<{
    kind: 'delete' | 'deactivate' | 'activate'
    title: string
    message: ReactNode
    confirmLabel: string
    run: () => Promise<unknown>
  } | null>(null)
  const [dialogBusy, setDialogBusy] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)

  // Status simpan untuk seluruh modal formulir (tambah & edit)
  const [formBusy, setFormBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Dialog edit: satu state untuk keempat jenis master data
  type EditState =
    | { kind: 'category'; id: number; name: string; isago: boolean }
    | { kind: 'item'; id: number; categoryId: number; parentId: number | null; hasChildren: boolean; text: string; ref: string; isago: boolean }
    | { kind: 'branch'; code: string; name: string; region: Region; cls: number; opStatus: BranchRow['opStatus']; isago: boolean }
    | { kind: 'employee'; id: number; email: string; fullName: string; position: string; role: EmployeeRow['role']; password: string }
  const [edit, setEdit] = useState<EditState | null>(null)
  // Reset sandi acak oleh verifikator: sandi hanya tampil sekali di jendela edit, lalu dibuang dari memori
  const [resetPw, setResetPw] = useState<{ id: number; password: string } | null>(null)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetCopied, setResetCopied] = useState(false)
  useEffect(() => {
    if (!edit || edit.kind !== 'employee') {
      setResetPw(null)
      setResetCopied(false)
    }
  }, [edit])

  async function handleResetPassword(id: number, name: string) {
    if (resetBusy) return
    if (!window.confirm(`Buat sandi acak baru untuk ${name}? Sandi lama tidak berlaku dan akun tersebut akan keluar dari semua perangkat.`)) return
    setResetBusy(true)
    setFormError(null)
    setResetCopied(false)
    try {
      const { password } = await resetEmployeePassword(id)
      setResetPw({ id, password })
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Gagal membuat sandi acak')
    } finally {
      setResetBusy(false)
    }
  }

  async function copyResetPassword() {
    if (!resetPw) return
    try {
      await navigator.clipboard.writeText(resetPw.password)
      setResetCopied(true)
    } catch {
      setFormError('Salin otomatis gagal. Salin sandi secara manual dari kotak di atas.')
    }
  }

  const askToggle = (table: 'categories' | 'items' | 'branches' | 'employees', id: number, active: boolean, label: string, name: string) => {
    setDialogError(null)
    setDialog(
      active
        ? {
            kind: 'deactivate',
            title: `Deactivate ${label}?`,
            message: (
              <>
                <strong className="font-semibold text-ink">{name}</strong> tidak akan muncul pada pilihan baru. Histori audit tetap tersimpan.
              </>
            ),
            confirmLabel: 'Deactivate',
            run: () => toggleMasterActive(table, id),
          }
        : {
            kind: 'activate',
            title: `Activate ${label}?`,
            message: (
              <>
                <strong className="font-semibold text-ink">{name}</strong> akan tersedia kembali untuk digunakan.
              </>
            ),
            confirmLabel: 'Activate',
            run: () => toggleMasterActive(table, id),
          },
    )
  }

  const askDelete = (table: 'categories' | 'items' | 'branches' | 'employees', id: number, label: string, name: string) => {
    setDialogError(null)
    setDialog({
      kind: 'delete',
      title: `Hapus ${label}?`,
      message: (
        <>
          <strong className="font-semibold text-ink">{name}</strong> akan dihapus permanen dan tidak dapat dikembalikan.
        </>
      ),
      confirmLabel: 'Hapus',
      run: () => deleteMaster(table, id),
    })
  }

  async function confirmDialog() {
    if (!dialog || dialogBusy) return
    setDialogBusy(true)
    setDialogError(null)
    try {
      await dialog.run()
      setDialog(null)
      setError(null)
      await Promise.all([load(), onChanged()])
    } catch (e) {
      setDialogError(e instanceof Error ? e.message : 'Terjadi kesalahan')
    } finally {
      setDialogBusy(false)
    }
  }

  /** Jalankan simpan; modal baru ditutup bila berhasil, bila gagal pesan tampil di dalam modal. */
  async function submitForm(task: () => Promise<unknown>, onDone: () => void) {
    if (formBusy) return
    setFormBusy(true)
    setFormError(null)
    try {
      await task()
      onDone()
      setError(null)
      await Promise.all([load(), onChanged()])
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Gagal menyimpan data')
    } finally {
      setFormBusy(false)
    }
  }

  function handleSaveEdit() {
    if (!edit) return
    if (edit.kind === 'category') {
      if (!edit.name.trim()) return setFormError('Nama kategori wajib diisi.')
      return void submitForm(() => updateCategory(edit.id, { name: edit.name.trim(), isago: edit.isago }), () => setEdit(null))
    }
    if (edit.kind === 'item') {
      if (!edit.text.trim()) return setFormError('Parameter pemeriksaan wajib diisi.')
      return void submitForm(
        () => updateItem(edit.id, { question_text: edit.text.trim(), reference_standard: edit.ref.trim(), category_id: edit.categoryId, parent_id: edit.parentId, isago: edit.isago }),
        () => setEdit(null),
      )
    }
    if (edit.kind === 'branch') {
      if (!edit.name.trim()) return setFormError('Nama cabang wajib diisi.')
      return void submitForm(
        () => updateBranch(edit.code, { branch_name: edit.name.trim(), region: edit.region, branch_class: edit.cls, operational_status: edit.opStatus, is_isago: edit.isago }),
        () => setEdit(null),
      )
    }
    if (!edit.email.trim() || !edit.fullName.trim()) return setFormError('Email dan nama lengkap wajib diisi.')
    if (edit.password && edit.password.length < 8) return setFormError('Kata sandi minimal 8 karakter.')
    void submitForm(
      () =>
        updateEmployee(edit.id, {
          email: edit.email.trim().toLowerCase(),
          full_name: edit.fullName.trim(),
          position: edit.position.trim() || undefined,
          role: edit.role,
          ...(edit.password ? { password: edit.password } : {}),
        }),
      () => setEdit(null),
    )
  }

  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function handleImportFile(file: File | undefined) {
    if (!file) return
    setImporting(true)
    setImportMsg(null)
    try {
      const rows = await parseChecklistFile(file)
      const r = await importChecklist(rows)
      const n = (v: number | undefined) => Number(v ?? 0)
      setImportMsg({ ok: true, text: `Impor berhasil: ${n(r?.sections)} section, ${n(r?.titles)} judul, ${n(r?.details)} rincian baru${n(r?.updated) ? `, ${n(r?.updated)} teks diperbarui` : ''}${n(r?.skipped) ? ` (${n(r?.skipped)} rincian sudah sama dan dilewati)` : ''}.` })
      await load()
      await onChanged()
    } catch (e) {
      setImportMsg({ ok: false, text: e instanceof Error ? e.message : 'Impor gagal' })
    } finally {
      setImporting(false)
    }
  }

  const load = useCallback(async () => {
    try {
      const m = await fetchMaster()
      setCategories(
        m.categories.map((c) => ({
          id: c.id,
          name: c.category_name,
          isago: c.audit_scope === 'ISAGO',
          active: Boolean(c.is_active),
          inUse: Boolean(c.in_use),
          items: m.items
            .filter((i) => i.category_id === c.id)
            .map((i) => ({ id: i.id, parentId: i.parent_id, questionText: i.question_text, reference: i.reference_standard ?? '', isago: i.audit_scope === 'ISAGO', active: Boolean(i.is_active), inUse: Boolean(i.in_use) })),
        })),
      )
      setBranches(
        m.branches.map((b) => ({
          id: b.id,
          code: b.branch_code,
          name: b.branch_name,
          region: b.region,
          branchClass: b.branch_class,
          isago: Boolean(b.is_isago),
          opStatus: b.operational_status,
          active: Boolean(b.is_active),
          inUse: Boolean(b.in_use),
        })),
      )
      setEmployees(
        m.employees.map((e) => ({
          id: e.id,
          email: e.email,
          fullName: e.full_name,
          position: e.position,
          role: e.role,
          active: Boolean(e.is_active),
          inUse: Boolean(e.in_use),
        })),
      )
      setTargetCatId((t) => t || (m.categories[0]?.id ?? 0))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat master data')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setFormError(null)
  }, [newCatModal, newSubModalOpen, newBranchModal, newEmpModal, edit])

  function handleSort(field: string) {
    if (sortField === field) {
      setSortAsc((prev) => !prev)
    } else {
      setSortField(field)
      setSortAsc(true)
    }
  }

  function handleSwitchTab(next: MasterTab) {
    setTab(next)
    setSearchQuery('')
    setSortField('default')
    setSortAsc(true)
  }

  /**
   * Penomoran mengikuti form audit: hanya kategori aktif yang memiliki sub-list aktif yang diberi nomor,
   * dan sub-list nonaktif dilewati sehingga nomor berikutnya tidak lompat (1.1, 1.2, 1.3 tanpa celah).
   */
  const numbering = useMemo(() => {
    const catNum = new Map<number, number | null>()
    const subCode = new Map<number, string | null>()
    let n = 0
    categories.forEach((cat) => {
      // Tampil di form audit hanya bila punya rincian (1.1.1) aktif di bawah section judul aktif
      const activeTitles = new Set(cat.items.filter((i) => i.parentId === null && i.active).map((i) => i.id))
      const visible = cat.active && cat.items.some((i) => i.active && i.parentId !== null && activeTitles.has(i.parentId))
      if (!visible) {
        catNum.set(cat.id, null)
        cat.items.forEach((i) => subCode.set(i.id, null))
        return
      }
      n += 1
      catNum.set(cat.id, n)
      // Sub-list aktif diberi nomor n.k; child-list aktif dari sub-list aktif diberi nomor n.k.j
      let k = 0
      const tops = cat.items.filter((i) => i.parentId === null)
      tops.forEach((i) => {
        if (!i.active) {
          subCode.set(i.id, null)
          cat.items.filter((c) => c.parentId === i.id).forEach((c) => subCode.set(c.id, null))
          return
        }
        // Section judul tanpa rincian aktif tidak tampil di form audit sehingga tidak diberi nomor
        if (!cat.items.some((c) => c.parentId === i.id && c.active)) {
          subCode.set(i.id, null)
          return
        }
        k += 1
        subCode.set(i.id, `${n}.${k}`)
        let j = 0
        cat.items
          .filter((c) => c.parentId === i.id)
          .forEach((c) => {
            if (c.active) {
              j += 1
              subCode.set(c.id, `${n}.${k}.${j}`)
            } else subCode.set(c.id, null)
          })
      })
    })
    return { catNum, subCode }
  }, [categories])

  const countLabel = (items: DynamicSubItem[]) => {
    const heads = items.filter((i) => i.parentId === null).length
    return `${heads} Judul · ${items.length - heads} Rincian`
  }
  const catItems = (catId: number) => categories.find((c) => c.id === catId)?.items ?? []
  /** Pilihan induk (edit): section judul pada kategori terpilih; rincian tidak dapat menjadi induk */
  const parentOptions = (catId: number, selfId: number | null) => [
    { value: '', label: 'Tidak ada (sebagai Section Judul)' },
    ...titleOptions(catId, selfId),
  ]
  /** Daftar Section Judul (1.1) pada kategori, untuk dipilih sebagai induk Rincian (1.1.1) */
  const titleOptions = (catId: number, selfId: number | null) =>
    catItems(catId)
      .filter((i) => i.parentId === null && i.id !== selfId)
      .map((i) => ({ value: String(i.id), label: `${numbering.subCode.get(i.id) ?? '-'} ${i.questionText}`.slice(0, 90) }))

  const categoryOptions = useMemo(
    () =>
      categories.map((c) => {
        const num = numbering.catNum.get(c.id)
        return { value: String(c.id), label: num ? `${num}. ${c.name}` : c.name }
      }),
    [categories, numbering],
  )

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = categories
      .map((c, idx) => ({ ...c, orderNum: idx + 1, displayNum: numbering.catNum.get(c.id) ?? null }))
      .filter((c) => !q || c.name.toLowerCase().includes(q))
      .filter((c) => activeFilter === 'Semua' || (activeFilter === 'Aktif') === c.active)

    return [...list].sort((a, b) => {
      let valA: string | number = a.orderNum
      let valB: string | number = b.orderNum
      if (sortField === 'name') {
        valA = a.name
        valB = b.name
      } else if (sortField === 'count') {
        valA = a.items.length
        valB = b.items.length
      }
      return compareValues(valA, valB, sortAsc)
    })
  }, [categories, numbering, searchQuery, activeFilter, sortField, sortAsc])

  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = branches.filter(
      (b) =>
        !q ||
        b.code.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.region.toLowerCase().includes(q),
    ).filter((b) => (regionFilter === 'Semua' || b.region === regionFilter) && (activeFilter === 'Semua' || (activeFilter === 'Aktif') === b.active))
    return [...list].sort((a, b) => {
      let valA: string = a.code
      let valB: string = b.code
      if (sortField === 'name') {
        valA = a.name
        valB = b.name
      } else if (sortField === 'region') {
        valA = a.region
        valB = b.region
      }
      return compareValues(valA, valB, sortAsc)
    })
  }, [branches, searchQuery, regionFilter, activeFilter, sortField, sortAsc])

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = employees.filter(
      (e) =>
        !q ||
        e.email.toLowerCase().includes(q) ||
        e.fullName.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q),
    ).filter((e) => activeFilter === 'Semua' || (activeFilter === 'Aktif') === e.active)
    return [...list].sort((a, b) => {
      let valA: string = a.email
      let valB: string = b.email
      if (sortField === 'fullName') {
        valA = a.fullName
        valB = b.fullName
      } else if (sortField === 'position') {
        valA = a.position
        valB = b.position
      }
      return compareValues(valA, valB, sortAsc)
    })
  }, [employees, searchQuery, activeFilter, sortField, sortAsc])

  function handleAddCategory() {
    if (!newCatName.trim()) return setFormError('Nama kategori wajib diisi.')
    void submitForm(
      () => createMaster('categories', { name: newCatName.trim(), isago: newCatIsago }),
      () => {
        setNewCatName('')
        setNewCatIsago(false)
        setNewCatModal(false)
      },
    )
  }

  /** Buka form tambah: level 2 = Section Judul (1.1), level 3 = Rincian (1.1.1) di bawah induk tertentu */
  function openNewItem(level: 2 | 3, catId?: number, parentId?: number) {
    const cat = catId ?? categories[0]?.id ?? 0
    setTargetCatId(cat)
    setNewSubLevel(level)
    setNewSubParent(level === 3 ? parentId ?? null : null)
    setNewSubModalOpen(true)
  }

  function handleAddSubItem() {
    if (!targetCatId) return setFormError('Pilih kategori induk terlebih dahulu.')
    if (newSubLevel === 3 && !newSubParent) return setFormError('Pilih Section Judul sebagai induk.')
    if (!newSubText.trim()) return setFormError(newSubLevel === 3 ? 'Teks rincian wajib diisi.' : 'Judul section wajib diisi.')
    void submitForm(
      () =>
        createMaster('items', {
          category_id: targetCatId,
          level: newSubLevel,
          parent_id: newSubLevel === 3 ? newSubParent : null,
          question_text: newSubText.trim(),
          reference_standard: newSubRef.trim(),
          isago: newSubIsago,
        }),
      () => {
        setNewSubIsago(false)
        setNewSubText('')
        setNewSubParent(null)
        setNewSubLevel(2)
        setNewSubRef('')
        setNewSubModalOpen(false)
      },
    )
  }

  function handleAddBranch() {
    const code = bCode.trim().toUpperCase()
    if (!code || !bName.trim()) return setFormError('Kode dan nama cabang wajib diisi.')
    if (!/^[A-Z0-9][A-Z0-9/-]{1,9}$/.test(code)) return setFormError('Kode cabang 2-10 karakter (huruf, angka, / atau -).')
    void submitForm(
      () => createMaster('branches', { branch_code: code, branch_name: bName.trim(), region: bRegion, branch_class: bClass, is_isago: bIsago }),
      () => {
        setBIsago(false)
        setBCode('')
        setBName('')
        setBClass(1)
        setNewBranchModal(false)
      },
    )
  }

  function handleAddEmployee() {
    if (!eEmail.trim() || !eName.trim()) return setFormError('Email dan nama lengkap wajib diisi.')
    if (!ePass) return setFormError('Kata sandi awal wajib diisi (minimal 8 karakter).')
    if (ePass.length < 8) return setFormError('Kata sandi minimal 8 karakter.')
    void submitForm(
      () =>
        createMaster('employees', {
          email: eEmail.trim().toLowerCase(),
          full_name: eName.trim(),
          position: ePos.trim(),
          role: eRole,
          password: ePass,
        }),
      () => {
        setEEmail('')
        setEName('')
        setEPos('')
        setEPass('')
        setERole('AUDITOR')
        setNewEmpModal(false)
      },
    )
  }

  // Pagination per tab: halaman kembali ke 1 saat tab, pencarian, filter, atau urutan berubah
  const resetKey = `${tab}|${searchQuery}|${regionFilter}|${activeFilter}|${sortField}|${sortAsc}`
  // Posisi navigasi struktur ceklis (turun dari section utama ke judul lalu rincian)
  const curCat = navCat !== null ? categories.find((c) => c.id === navCat) ?? null : null
  const curTitle = curCat && navTitle !== null ? curCat.items.find((i) => i.id === navTitle && i.parentId === null) ?? null : null
  const navLevel: 'cat' | 'title' | 'detail' = !curCat ? 'cat' : !curTitle ? 'title' : 'detail'
  const branchPager = usePagination(filteredBranches, PAGE_SIZE, resetKey)
  const empPager = usePagination(filteredEmployees, PAGE_SIZE, resetKey)

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {error}
        </p>
      )}

      {/* Pemilih entitas (kapsul) + toolbar filter kapsul di atas tabel */}
      <div className="flex flex-col gap-3">
        <Segmented<MasterTab>
          label="Jenis master data"
          value={tab}
          onChange={handleSwitchTab}
          options={[
            { value: 'categories', label: `Struktur Ceklis (${categories.length})` },
            { value: 'branches', label: `Cabang Bandara (${branches.length})` },
            { value: 'employees', label: `Akun Karyawan (${employees.length})` },
          ]}
        />
        <TableToolbar
          search={
            <SearchPill
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={
                tab === 'categories'
                  ? navLevel === 'cat'
                    ? 'Cari section utama...'
                    : navLevel === 'title'
                      ? 'Cari section judul...'
                      : 'Cari rincian atau referensi...'
                  : tab === 'branches'
                    ? 'Cari kode, nama bandara, atau daerah...'
                    : 'Cari email, nama, atau jabatan...'
              }
            />
          }
          addLabel={
            tab === 'categories'
              ? navLevel === 'cat'
                ? 'Tambah section utama'
                : navLevel === 'title'
                  ? 'Tambah section judul'
                  : 'Tambah rincian'
              : tab === 'branches'
                ? 'Tambah cabang bandara'
                : 'Tambah akun karyawan'
          }
          onAdd={() => {
            if (tab === 'branches') return setNewBranchModal(true)
            if (tab === 'employees') return setNewEmpModal(true)
            if (navLevel === 'cat') setNewCatModal(true)
            else if (navLevel === 'title') openNewItem(2, curCat?.id)
            else openNewItem(3, curCat?.id, curTitle?.id)
          }}
          onExport={
            tab === 'branches'
              ? () => downloadCsv('master-cabang.csv', [['Kode', 'Nama Bandara', 'Wilayah', 'Status'], ...filteredBranches.map((b) => [b.code, b.name, b.region, b.active ? 'Aktif' : 'Nonaktif'])])
              : tab === 'employees'
                ? () => downloadCsv('master-karyawan.csv', [['Email', 'Nama', 'Jabatan', 'Peran', 'Status'], ...filteredEmployees.map((e) => [e.email, e.fullName, e.position, e.role === 'VERIFIER_ADMIN' ? 'Verifier Admin' : 'Auditor', e.active ? 'Aktif' : 'Nonaktif'])])
                : undefined
          }
        >
          <FilterPopover
            activeCount={[regionFilter !== 'Semua', activeFilter !== 'Semua'].filter(Boolean).length}
            onReset={() => {
              setRegionFilter('Semua')
              setActiveFilter('Semua')
            }}
          >
            {tab === 'branches' && (
              <>
                <InlineSelect id="m-region" label="Wilayah" value={regionFilter} onChange={setRegionFilter} className="w-full" options={[{ value: 'Semua', label: 'Semua Pulau' }, ...REGIONS.map((r) => ({ value: r, label: r }))]} />
              </>
            )}
            <InlineSelect id="m-active" label="Status" value={activeFilter} onChange={setActiveFilter} className="w-full" options={['Semua', 'Aktif', 'Nonaktif'].map((v) => ({ value: v, label: v }))} />
          </FilterPopover>
        </TableToolbar>
        {tab === 'categories' && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void exportChecklistExcel(categories)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-semibold text-forest shadow-sm ring-1 ring-slate-200/70 transition-colors hover:bg-[#F1F7EF]">
              <Download className="size-4" aria-hidden />
              Export Excel
            </button>
            <label className={cn('inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#4A7440] px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#3B6132]', importing && 'pointer-events-none opacity-60')}>
              {importing ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <FileUp className="size-4" aria-hidden />}
              Import Excel
              <input
                type="file"
                accept=".xlsx"
                className="sr-only"
                disabled={importing}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  void handleImportFile(file)
                }}
              />
            </label>
            {importMsg && (
              <p role={importMsg.ok ? 'status' : 'alert'} className={cn('min-w-0 flex-1 rounded-xl px-3 py-2 text-xs font-medium', importMsg.ok ? 'bg-[#F1F7EF] text-forest' : 'bg-danger/10 text-danger')}>
                {importMsg.text}
              </p>
            )}
          </div>
        )}
      </div>

      {tab === 'categories' && (() => {
        const q = searchQuery.trim().toLowerCase()
        const catIdx = curCat ? categories.indexOf(curCat) : 0
        const tone = sectionTone((curCat ? numbering.catNum.get(curCat.id) ?? catIdx + 1 : 1) - 1)
        const catNumLabel = curCat ? numbering.catNum.get(curCat.id) ?? '-' : '-'
        const titles = curCat ? curCat.items.filter((i) => i.parentId === null && (!q || i.questionText.toLowerCase().includes(q)) && (activeFilter === 'Semua' || (activeFilter === 'Aktif') === i.active)) : []
        const details = curTitle && curCat ? curCat.items.filter((i) => i.parentId === curTitle.id && (!q || i.questionText.toLowerCase().includes(q) || i.reference.toLowerCase().includes(q)) && (activeFilter === 'Semua' || (activeFilter === 'Aktif') === i.active)) : []
        const editItem = (i: DynamicSubItem, catId: number) =>
          setEdit({ kind: 'item', id: i.id, categoryId: catId, parentId: i.parentId, hasChildren: catItems(catId).some((x) => x.parentId === i.id), text: i.questionText, ref: i.reference, isago: i.isago })
        const heading = navLevel === 'cat' ? 'Master Section Utama' : navLevel === 'title' ? 'Master Section Judul' : 'Master Rincian Ceklis'
        const hint =
          navLevel === 'cat'
            ? 'Kelompok utama pada form audit.'
            : navLevel === 'title'
              ? 'Judul kelompok di dalam section terpilih.'
              : 'Poin yang dijawab auditor (C, NC, NA).'
        const countText = navLevel === 'cat' ? `${filteredCategories.length} Section` : navLevel === 'title' ? `${titles.length} Judul` : `${details.length} Rincian`
        return (
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 pb-1 pt-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold tracking-tight text-slate-900">{heading}</h3>
                <p className="text-xs text-slate-500">{hint}</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-bold text-forest">{countText}</span>
            </div>
            {curCat && (
              <div className="px-4 py-1.5 sm:px-5">
                <nav aria-label="Posisi struktur ceklis" className="flex flex-wrap items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setNavCat(null)
                    setNavTitle(null)
                    setSearchQuery('')
                  }}
                  className={cn('cursor-pointer rounded-md px-1.5 py-0.5 font-semibold hover:bg-mist', navLevel === 'cat' ? 'text-ink' : 'text-primary')}
                >
                  Section Utama
                </button>
                {curCat && (
                  <>
                    <ChevronRight className="size-3.5 text-slate-300" aria-hidden />
                    <button
                      type="button"
                      onClick={() => {
                        setNavTitle(null)
                        setSearchQuery('')
                      }}
                      className={cn('max-w-64 cursor-pointer truncate rounded-md px-1.5 py-0.5 font-semibold hover:bg-mist', navLevel === 'title' ? 'text-ink' : 'text-primary')}
                    >
                      {catNumLabel}. {curCat.name}
                    </button>
                  </>
                )}
                {curTitle && (
                  <>
                    <ChevronRight className="size-3.5 text-slate-300" aria-hidden />
                    <span className="max-w-72 truncate px-1.5 py-0.5 font-semibold text-ink">
                      {numbering.subCode.get(curTitle.id) ?? '-'} {curTitle.questionText}
                    </span>
                  </>
                )}
              </nav>
              </div>
            )}

            <ul className="flex flex-col gap-0.5 p-2">
              {navLevel === 'cat' &&
                filteredCategories.map((cat) => {
                  const t = sectionTone((cat.displayNum ?? cat.orderNum) - 1)
                  return (
                    <StructRow
                      key={cat.id}
                      code={String(cat.displayNum ?? '-')}
                      codeCls={cat.displayNum ? cn('text-white', t.solid) : 'bg-slate-100 text-slate-400'}
                      borderCls={cat.displayNum ? t.bar : 'border-slate-200'}
                      title={cat.name}
                      titleCls="text-sm font-bold"
                      badge={<IsagoBadge show={cat.isago} />}
                      meta={countLabel(cat.items)}
                      active={cat.active}
                      onOpen={() => {
                        setNavCat(cat.id)
                        setNavTitle(null)
                        setSearchQuery('')
                      }}
                      actions={
                        <RowActions
                          active={cat.active}
                          onEdit={() => setEdit({ kind: 'category', id: cat.id, name: cat.name, isago: cat.isago })}
                          inUse={cat.inUse}
                          onToggle={() => askToggle('categories', cat.id, cat.active, 'Section Utama', cat.name)}
                          onDelete={() => askDelete('categories', cat.id, 'Section Utama', cat.name)}
                        />
                      }
                    />
                  )
                })}

              {navLevel === 'title' &&
                curCat &&
                titles.map((ti) => {
                  const kids = curCat.items.filter((c) => c.parentId === ti.id)
                  const activeKids = kids.filter((c) => c.active).length
                  return (
                    <StructRow
                      key={ti.id}
                      code={numbering.subCode.get(ti.id) ?? '-'}
                      codeCls={cn('border', numbering.subCode.get(ti.id) ? tone.pill : 'border-slate-200 bg-white text-slate-400')}
                      borderCls={tone.rail}
                      title={ti.questionText}
                      titleCls="text-sm font-semibold"
                      badge={<IsagoBadge show={curCat.isago || ti.isago} />}
                      meta={
                        activeKids === 0 ? (
                          <span className="font-medium text-warning-ink">Belum ada rincian aktif</span>
                        ) : (
                          `${activeKids} rincian`
                        )
                      }
                      reference={ti.reference}
                      active={ti.active}
                      onOpen={() => {
                        setNavTitle(ti.id)
                        setSearchQuery('')
                      }}
                      actions={
                        <RowActions
                          active={ti.active}
                          onEdit={() => editItem(ti, curCat.id)}
                          inUse={ti.inUse}
                          onToggle={() => askToggle('items', ti.id, ti.active, 'Section Judul', ti.questionText)}
                          onDelete={() => askDelete('items', ti.id, 'Section Judul', ti.questionText)}
                        />
                      }
                    />
                  )
                })}

              {navLevel === 'detail' &&
                curCat &&
                details.map((d) => (
                  <StructRow
                    key={d.id}
                    code={numbering.subCode.get(d.id) ?? '-'}
                    codeCls={numbering.subCode.get(d.id) ? tone.chip : 'bg-slate-100 text-slate-400'}
                    borderCls={tone.rail}
                    title={d.questionText}
                    titleCls="text-[13px] font-normal text-slate-700"
                    badge={<IsagoBadge show={curCat.isago || Boolean(curTitle?.isago) || d.isago} />}
                    reference={d.reference}
                    active={d.active}
                    actions={
                      <RowActions
                        active={d.active}
                        onEdit={() => editItem(d, curCat.id)}
                        inUse={d.inUse}
                        onToggle={() => askToggle('items', d.id, d.active, 'Rincian', d.questionText)}
                        onDelete={() => askDelete('items', d.id, 'Rincian', d.questionText)}
                      />
                    }
                  />
                ))}
            </ul>

            {((navLevel === 'cat' && filteredCategories.length === 0) || (navLevel === 'title' && titles.length === 0) || (navLevel === 'detail' && details.length === 0)) && (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <p className="text-sm font-medium text-slate-500">
                  {q ? 'Tidak ada hasil.' : navLevel === 'cat' ? 'Belum ada section.' : navLevel === 'title' ? 'Belum ada judul.' : 'Belum ada rincian.'}
                </p>
              </div>
            )}
          </Card>
        )
      })()}

      {tab === 'branches' && (
        <Card className="overflow-hidden rounded-3xl p-5">
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <div>
              <h3 className="text-base font-bold tracking-tight text-slate-900">Master Cabang Bandara</h3>
              <p className="text-xs text-slate-500">
                Daftar cabang bandara operasional PT Gapura Angkasa berdasarkan wilayah pulau.
              </p>
            </div>
            <span className="rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-semibold text-forest">
              {filteredBranches.length} Cabang
            </span>
          </div>

          <ul className="divide-y divide-slate-100 md:hidden">
            {branchPager.pageItems.map((b) => (
              <li key={b.code} className={cn('flex flex-col gap-2.5 p-4', !b.active && 'opacity-60')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CodeBadge code={b.code} />
                    <span className="min-w-0 truncate font-semibold text-ink">{b.name}</span>
                    <IsagoBadge show={b.isago} />
                  </div>
                  <ActiveBadge active={b.active} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink-soft">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5">
                    <MapPin className="size-3 text-primary" aria-hidden />
                    {b.region}
                  </span>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5">Kelas {b.branchClass}</span>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5">{b.opStatus}</span>
                </div>
                <div className="flex justify-end border-t border-slate-100 pt-2">
                  <RowActions
                    active={b.active}
                    onEdit={() => setEdit({ kind: 'branch', code: b.code, name: b.name, region: b.region, cls: b.branchClass, opStatus: b.opStatus, isago: b.isago })}
                    inUse={b.inUse}
                    onToggle={() => askToggle('branches', b.id, b.active, 'Cabang', `${b.code} - ${b.name}`)}
                    onDelete={() => askDelete('branches', b.id, 'Cabang', `${b.code} - ${b.name}`)}
                  />
                </div>
              </li>
            ))}
            {branchPager.total === 0 && <li className="px-6 py-12 text-center text-sm font-medium text-slate-500">Data tidak tersedia</li>}
          </ul>

          <div className="hidden overflow-x-auto md:block">
            <table className="mtable">
              <thead>
                <tr>
                  <SortTh label="Kode Cabang" active={sortField === 'default'} asc={sortAsc} onSort={() => handleSort('default')} className="" />
                  <SortTh label="Nama Cabang Bandara" active={sortField === 'name'} asc={sortAsc} onSort={() => handleSort('name')} className="" />
                  {visBranchCols.includes('region') && <SortTh label="Wilayah (Pulau)" active={sortField === 'region'} asc={sortAsc} onSort={() => handleSort('region')} className="" />}
                  {visBranchCols.includes('status') && <th>Status</th>}
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {branchPager.pageItems.map((b) => (
                  <tr
                    key={b.code}
                    className={cn(!b.active && 'opacity-60')}
                  >
                    <td>
                      <CodeBadge code={b.code} />
                    </td>
                    <td className="font-semibold text-ink">
                      {b.name}
                      {b.isago && <IsagoBadge show className="ml-2 align-middle" />}
                    </td>
                    {visBranchCols.includes('region') && (
                      <td>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-ink-soft">
                          <MapPin className="size-3 text-primary" aria-hidden />
                          {b.region}
                        </span>
                      </td>
                    )}
                    {visBranchCols.includes('status') && (
                      <td>
                        <ActiveBadge active={b.active} />
                      </td>
                    )}
                    <td className="text-right">
                      <RowActions
                        active={b.active}
                        onEdit={() => setEdit({ kind: 'branch', code: b.code, name: b.name, region: b.region, cls: b.branchClass, opStatus: b.opStatus, isago: b.isago })}
                        inUse={b.inUse}
                        onToggle={() => askToggle('branches', b.id, b.active, 'Cabang', `${b.code} - ${b.name}`)}
                        onDelete={() => askDelete('branches', b.id, 'Cabang', `${b.code} - ${b.name}`)}
                      />
                    </td>
                  </tr>
                ))}
                {filteredBranches.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-sm text-slate-500 font-medium">
                      Data tidak tersedia
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination {...branchPager} onPage={branchPager.setPage} unit="cabang" />
        </Card>
      )}

      {tab === 'employees' && (
        <Card className="overflow-hidden rounded-3xl p-5">
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <div>
              <h3 className="text-base font-bold tracking-tight text-slate-900">Master Akun Karyawan & Otorisasi</h3>
              <p className="text-xs text-slate-500">
                Akun personel Divisi SSQ beserta peran dan hak akses di sistem.
              </p>
            </div>
            <span className="rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-semibold text-forest">
              {filteredEmployees.length} Akun
            </span>
          </div>
          <ul className="divide-y divide-slate-100 md:hidden">
            {empPager.pageItems.map((emp) => (
              <li key={emp.id} className={cn('flex flex-col gap-2.5 p-4', !emp.active && 'opacity-60')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{emp.fullName}</p>
                    <p className="break-all text-xs text-slate-500">{emp.email}</p>
                  </div>
                  <ActiveBadge active={emp.active} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink-soft">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5">
                    {emp.role === 'VERIFIER_ADMIN' && <ShieldCheck className="size-3.5 text-primary" aria-hidden />}
                    {emp.role === 'VERIFIER_ADMIN' ? 'Verifier Admin' : 'Auditor'}
                  </span>
                  {emp.position && <span className="text-slate-500">{emp.position}</span>}
                </div>
                <div className="flex justify-end border-t border-slate-100 pt-2">
                  <RowActions
                    active={emp.active}
                    onEdit={() => setEdit({ kind: 'employee', id: emp.id, email: emp.email, fullName: emp.fullName, position: emp.position, role: emp.role, password: '' })}
                    inUse={emp.inUse}
                    onToggle={() => askToggle('employees', emp.id, emp.active, 'Akun', emp.fullName)}
                    onDelete={() => askDelete('employees', emp.id, 'Akun', emp.fullName)}
                  />
                </div>
              </li>
            ))}
            {empPager.total === 0 && <li className="px-6 py-12 text-center text-sm font-medium text-slate-500">Data tidak tersedia</li>}
          </ul>

          <div className="hidden overflow-x-auto md:block">
            <table className="mtable">
              <thead>
                <tr>
                  <SortTh label="Email Karyawan" active={sortField === 'default'} asc={sortAsc} onSort={() => handleSort('default')} className="" />
                  <SortTh label="Nama Lengkap" active={sortField === 'fullName'} asc={sortAsc} onSort={() => handleSort('fullName')} className="" />
                  {visEmpCols.includes('position') && <SortTh label="Jabatan" active={sortField === 'position'} asc={sortAsc} onSort={() => handleSort('position')} className="" />}
                  {visEmpCols.includes('role') && <th>Peran Sistem (Role)</th>}
                  {visEmpCols.includes('status') && <th>Status Akun</th>}
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {empPager.pageItems.map((emp) => (
                  <tr
                    key={emp.id}
                    className={cn(!emp.active && 'opacity-60')}
                  >
                    <td className="font-medium text-ink">{emp.email}</td>
                    <td className="font-semibold text-ink">{emp.fullName}</td>
                    {visEmpCols.includes('position') && <td className="text-slate-600">{emp.position}</td>}
                    {visEmpCols.includes('role') && <td>
                      {emp.role === 'VERIFIER_ADMIN' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E4EFE0] px-3 py-1 text-xs font-semibold text-forest">
                          <ShieldCheck className="size-3.5 text-primary" aria-hidden />
                          Verifier Admin
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-ink-soft">
                          Auditor
                        </span>
                      )}
                    </td>}
                    {visEmpCols.includes('status') && (
                      <td>
                        <ActiveBadge active={emp.active} />
                      </td>
                    )}
                    <td className="text-right">
                      <RowActions
                        active={emp.active}
                        onEdit={() => setEdit({ kind: 'employee', id: emp.id, email: emp.email, fullName: emp.fullName, position: emp.position, role: emp.role, password: '' })}
                        inUse={emp.inUse}
                        onToggle={() => askToggle('employees', emp.id, emp.active, 'Akun', emp.fullName)}
                        onDelete={() => askDelete('employees', emp.id, 'Akun', emp.fullName)}
                      />
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-sm text-slate-500 font-medium">
                      Data tidak tersedia
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination {...empPager} onPage={empPager.setPage} unit="akun" />
        </Card>
      )}

      <Modal
        open={newCatModal}
        onClose={() => setNewCatModal(false)}
        title="Tambah Section Utama"
        description="Nomor urut dibuat otomatis oleh sistem."
        footer={<ModalFooter onCancel={() => setNewCatModal(false)} onSave={handleAddCategory} saveLabel="Simpan" busy={formBusy} />}
      >
        <Field label="Nama Section">
          <input
            type="text"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddCategory()}
            placeholder="Contoh: Penanganan Kargo & Gudang"
            className={INPUT}
            autoFocus
          />
        </Field>
        <IsagoCheck checked={newCatIsago} onChange={setNewCatIsago} label="Khusus audit ISAGO" hint="Seluruh isi section ini hanya muncul pada audit ISAGO." />
        <FormError message={formError} />
      </Modal>

      <Modal
        open={newSubModalOpen}
        onClose={() => setNewSubModalOpen(false)}
        title={newSubLevel === 3 ? 'Tambah Rincian' : 'Tambah Section Judul'}
        description={
          newSubLevel === 3
            ? 'Poin yang dijawab auditor (C, NC, NA).'
            : 'Judul kelompok. Perlu minimal satu rincian agar tampil di form audit.'
        }
        footer={<ModalFooter onCancel={() => setNewSubModalOpen(false)} onSave={handleAddSubItem} saveLabel="Simpan" busy={formBusy} />}
      >
        <div role="radiogroup" aria-label="Tingkat" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              [2, 'Section Judul'],
              [3, 'Rincian'],
            ] as const
          ).map(([lvl, label]) => (
            <button
              key={lvl}
              type="button"
              role="radio"
              aria-checked={newSubLevel === lvl}
              onClick={() => {
                setNewSubLevel(lvl)
                if (lvl === 2) setNewSubParent(null)
              }}
              className={cn(
                'flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all',
                newSubLevel === lvl ? 'bg-white text-primary shadow-xs' : 'text-ink-soft hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <FlatSelect
          id="new-sub-category"
          label="Section Utama"
          value={String(targetCatId)}
          onChange={(v) => {
            setTargetCatId(Number(v))
            setNewSubParent(null)
          }}
          options={categoryOptions}
        />
        {newSubLevel === 3 && (
          <FlatSelect
            id="new-sub-parent"
            label="Induk: Section Judul"
            value={newSubParent === null ? '' : String(newSubParent)}
            onChange={(v) => setNewSubParent(v ? Number(v) : null)}
            options={[{ value: '', label: titleOptions(targetCatId, null).length ? 'Pilih section judul...' : 'Belum ada Section Judul di section ini' }, ...titleOptions(targetCatId, null)]}
          />
        )}
        <Field label={newSubLevel === 3 ? 'Teks Rincian' : 'Judul Section'}>
          <input
            type="text"
            value={newSubText}
            onChange={(e) => setNewSubText(e.target.value)}
            placeholder={newSubLevel === 3 ? 'Contoh: Pemeriksaan segel keamanan gerobak bagasi' : 'Contoh: Kebersihan & kerapian area counter'}
            className={INPUT}
          />
        </Field>
        <Field label="Standar Referensi" hint="Opsional">
          <input
            type="text"
            value={newSubRef}
            onChange={(e) => setNewSubRef(e.target.value)}
            placeholder="Contoh: IGOM Ch. 3.4"
            className={INPUT}
          />
        </Field>
        <IsagoCheck checked={newSubIsago} onChange={setNewSubIsago} label="Khusus audit ISAGO" hint={newSubLevel === 3 ? 'Rincian ini hanya muncul pada audit ISAGO.' : 'Seluruh rincian di bawah judul ini hanya muncul pada audit ISAGO.'} />
        <FormError message={formError} />
      </Modal>

      <Modal
        open={newBranchModal}
        onClose={() => setNewBranchModal(false)}
        title="Tambah Cabang"
        footer={<ModalFooter onCancel={() => setNewBranchModal(false)} onSave={handleAddBranch} saveLabel="Simpan" busy={formBusy} />}
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label="Kode" className="col-span-1">
            <input
              type="text"
              maxLength={10}
              value={bCode}
              onChange={(e) => setBCode(e.target.value.toUpperCase())}
              placeholder="BDO"
              className={cn(INPUT, 'font-mono font-bold')}
            />
          </Field>
          <Field label="Nama Cabang Bandara" className="col-span-2">
            <input
              type="text"
              value={bName}
              onChange={(e) => setBName(e.target.value)}
              placeholder="Husein Sastranegara"
              className={INPUT}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FlatSelect
            id="new-branch-region"
            label="Wilayah (Pulau)"
            value={bRegion}
            onChange={(v) => setBRegion(v as Region)}
            options={REGIONS.map((r) => ({ value: r, label: r }))}
          />
          <FlatSelect
            id="new-branch-class"
            label="Kelas Cabang"
            value={String(bClass)}
            onChange={(v) => setBClass(Number(v))}
            options={CLASS_OPTIONS}
          />
        </div>
        <IsagoCheck checked={bIsago} onChange={setBIsago} label="Cabang ISAGO" hint="Audit baru untuk cabang ini otomatis memakai ceklis ISAGO." />
        <FormError message={formError} />
      </Modal>

      <Modal
        open={newEmpModal}
        onClose={() => setNewEmpModal(false)}
        title="Tambah Akun"
        footer={<ModalFooter onCancel={() => setNewEmpModal(false)} onSave={handleAddEmployee} saveLabel="Simpan" busy={formBusy} />}
      >
        <Field label="Email">
          <input type="email" value={eEmail} onChange={(e) => setEEmail(e.target.value)} placeholder="Masukkan email" className={INPUT} />
        </Field>
        <Field label="Nama Lengkap">
          <input type="text" value={eName} onChange={(e) => setEName(e.target.value)} placeholder="Nama lengkap" className={INPUT} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Jabatan">
            <input type="text" value={ePos} onChange={(e) => setEPos(e.target.value)} placeholder="Quality Auditor" className={INPUT} />
          </Field>
          <FlatSelect id="new-emp-role" label="Peran" value={eRole} onChange={(v) => setERole(v as EmployeeRow['role'])} options={ROLE_OPTIONS} />
        </div>
        <Field label="Kata Sandi Awal" hint="Wajib, minimal 8 karakter">
          <input
            type="password"
            autoComplete="new-password"
            value={ePass}
            onChange={(e) => setEPass(e.target.value)}
            placeholder="Masukkan kata sandi"
            className={INPUT}
          />
        </Field>
        <FormError message={formError} />
      </Modal>

      <Modal
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={
          edit?.kind === 'category'
            ? 'Edit Section Utama'
            : edit?.kind === 'item'
              ? (edit.parentId === null ? 'Edit Section Judul' : 'Edit Rincian')
              : edit?.kind === 'branch'
                ? `Edit Cabang ${edit.code}`
                : 'Edit Akun'
        }
        description="Perubahan berlaku untuk sesi audit berikutnya."
        footer={<ModalFooter onCancel={() => setEdit(null)} onSave={handleSaveEdit} saveLabel="Simpan Perubahan" busy={formBusy} />}
      >
        {edit && (
          <>
            {edit.kind === 'category' && (
              <Field label="Nama Kategori">
                <input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={INPUT} />
              </Field>
            )}
            {edit.kind === 'category' && (
              <IsagoCheck checked={edit.isago} onChange={(v) => setEdit({ ...edit, isago: v })} label="Khusus audit ISAGO" hint="Seluruh isi section ini hanya muncul pada audit ISAGO." />
            )}
            {edit.kind === 'item' && (
              <>
                <FlatSelect
                  id="edit-item-category"
                  label="Section Utama (1)"
                  value={String(edit.categoryId)}
                  onChange={(v) => setEdit({ ...edit, categoryId: Number(v), parentId: null })}
                  options={categoryOptions}
                />
                {!edit.hasChildren && (
                  <FlatSelect
                    id="edit-item-parent"
                    label="Induk: Section Judul"
                    value={edit.parentId === null ? '' : String(edit.parentId)}
                    onChange={(v) => setEdit({ ...edit, parentId: v ? Number(v) : null })}
                    options={parentOptions(edit.categoryId, edit.id)}
                  />
                )}
                <Field label="Parameter Pemeriksaan">
                  <textarea rows={3} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} className={cn(INPUT, 'h-auto py-2')} />
                </Field>
                <Field label="Standar Referensi">
                  <input type="text" value={edit.ref} onChange={(e) => setEdit({ ...edit, ref: e.target.value })} className={INPUT} />
                </Field>
                <IsagoCheck checked={edit.isago} onChange={(v) => setEdit({ ...edit, isago: v })} label="Khusus audit ISAGO" hint={edit.parentId === null ? 'Seluruh rincian di bawah judul ini hanya muncul pada audit ISAGO.' : 'Rincian ini hanya muncul pada audit ISAGO.'} />
              </>
            )}
            {edit.kind === 'branch' && (
              <>
                <Field label="Nama Cabang Bandara">
                  <input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={INPUT} />
                </Field>
                <FlatSelect
                  id="edit-branch-region"
                  label="Wilayah (Pulau)"
                  value={edit.region}
                  onChange={(v) => setEdit({ ...edit, region: v as Region })}
                  options={REGIONS.map((r) => ({ value: r, label: r }))}
                />
                <div className="grid grid-cols-2 gap-3">
                  <FlatSelect
                    id="edit-branch-class"
                    label="Kelas Cabang"
                    value={String(edit.cls)}
                    onChange={(v) => setEdit({ ...edit, cls: Number(v) })}
                    options={CLASS_OPTIONS}
                  />
                  <FlatSelect
                    id="edit-branch-status"
                    label="Status Operasional"
                    value={edit.opStatus}
                    onChange={(v) => setEdit({ ...edit, opStatus: v as BranchRow['opStatus'] })}
                    options={OP_OPTIONS}
                  />
                </div>
                <IsagoCheck checked={edit.isago} onChange={(v) => setEdit({ ...edit, isago: v })} label="Cabang ISAGO" hint="Audit baru untuk cabang ini otomatis memakai ceklis ISAGO. Audit yang sudah ada tidak berubah." />
              </>
            )}
            {edit.kind === 'employee' && (
              <>
                <Field label="Email">
                  <input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} placeholder="Masukkan email" className={INPUT} />
                </Field>
                <Field label="Nama Lengkap">
                  <input type="text" value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} className={INPUT} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Jabatan">
                    <input type="text" value={edit.position} onChange={(e) => setEdit({ ...edit, position: e.target.value })} className={INPUT} />
                  </Field>
                  <FlatSelect
                    id="edit-emp-role"
                    label="Peran"
                    value={edit.role}
                    onChange={(v) => setEdit({ ...edit, role: v as EmployeeRow['role'] })}
                    options={ROLE_OPTIONS}
                  />
                </div>
                <Field label="Kata Sandi Baru" hint="Kosongkan bila tidak diganti">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={edit.password}
                    onChange={(e) => setEdit({ ...edit, password: e.target.value })}
                    placeholder="Masukkan kata sandi"
                    className={INPUT}
                  />
                </Field>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">Atau buat sandi acak: sandi lama dicabut dan akun keluar dari semua perangkat.</p>
                    <button
                      type="button"
                      onClick={() => void handleResetPassword(edit.id, edit.fullName || edit.email)}
                      disabled={resetBusy}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {resetBusy ? <LoaderCircle className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
                      Buat sandi acak
                    </button>
                  </div>
                  {resetPw && resetPw.id === edit.id && (
                    <div className="mt-3 rounded-lg bg-amber-50 p-3">
                      <div className="flex items-center gap-2">
                        <code className="flex-1 select-all break-all rounded-md bg-white px-2.5 py-1.5 font-mono text-sm text-slate-900">{resetPw.password}</code>
                        <button
                          type="button"
                          onClick={() => void copyResetPassword()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-amber-100"
                        >
                          {resetCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                          {resetCopied ? 'Tersalin' : 'Salin'}
                        </button>
                      </div>
                      <p className="mt-2 text-xs text-amber-800">Sandi ini hanya tampil sekali. Berikan ke pemilik akun lewat jalur aman dan minta ia menggantinya setelah login.</p>
                    </div>
                  )}
                </div>
              </>
            )}
            <FormError message={formError} />
          </>
        )}
      </Modal>

      <AlertModal
        open={dialog !== null}
        onClose={() => !dialogBusy && setDialog(null)}
        onConfirm={() => void confirmDialog()}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel ?? 'Ya'}
        tone={dialog?.kind === 'activate' ? 'success' : 'danger'}
        busy={dialogBusy}
        error={dialogError}
      />
    </div>
  )
}

const INPUT =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink outline-none transition-colors placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/15'

const CLASS_OPTIONS = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `Kelas ${n}` }))
const OP_OPTIONS = ['Aktif', 'Pemeliharaan', 'Nonaktif'].map((v) => ({ value: v, label: v }))
const ROLE_OPTIONS = [
  { value: 'AUDITOR', label: 'Auditor' },
  { value: 'VERIFIER_ADMIN', label: 'Verifier Admin' },
]

function StructRow({
  code,
  codeCls,
  title,
  titleCls,
  badge,
  meta,
  reference,
  active,
  onOpen,
  actions,
}: {
  code: string
  codeCls: string
  borderCls?: string
  title: string
  titleCls: string
  badge?: ReactNode
  meta?: ReactNode
  reference?: string
  active: boolean
  onOpen?: () => void
  actions: ReactNode
}) {
  return (
    <li className={cn('flex items-center gap-2 px-3 py-2 transition-colors sm:px-4', onOpen && 'hover:bg-[#F1F7EF]', !active && 'opacity-55')}>
      <button type="button" onClick={onOpen} disabled={!onOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 text-left disabled:cursor-default">
        <span className={cn('inline-flex h-7 min-w-9 shrink-0 items-center justify-center rounded-lg px-2 font-mono text-[11px] font-bold', codeCls)}>{code}</span>
        <span className="min-w-0 flex-1">
          <span className={cn('block leading-snug text-ink', titleCls)}>{title}{badge && <span className="ml-2 align-middle">{badge}</span>}</span>
          {meta && <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">{meta}</span>}
          {reference && (
            <span className="mt-1 block text-[11px] leading-4 text-slate-400">
              <span className="font-semibold uppercase tracking-wider">Ref</span> <span className="break-words font-mono">{reference}</span>
            </span>
          )}
        </span>
        {onOpen && <ChevronRight className="size-4 shrink-0 text-slate-300" aria-hidden />}
      </button>
      <span className="hidden sm:inline-flex">
        <ActiveBadge active={active} />
      </span>
      {actions}
    </li>
  )
}

/** Kotak centang penanda ISAGO pada formulir master data. */
function IsagoCheck({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 cursor-pointer accent-primary" />
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-ink">{label}</span>
        {hint && <span className="block text-[11.5px] text-slate-500">{hint}</span>}
      </span>
    </label>
  )
}

function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  // Hubungkan <label> dengan kontrol di dalamnya (pembaca layar & ketuk label memfokuskan input)
  const autoId = useId()
  const control = isValidElement<{ id?: string }>(children) && typeof children.type === 'string' ? children : null
  const id = control?.props.id ?? autoId
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={control ? id : undefined} className="flex items-baseline justify-between gap-2 text-xs font-semibold text-ink-soft">
        <span>{label}</span>
        {hint && <span className="text-[11px] font-normal text-slate-400">{hint}</span>}
      </label>
      {control ? cloneElement(control, { id }) : children}
    </div>
  )
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  )
}

function ModalFooter({ onCancel, onSave, saveLabel, busy }: { onCancel: () => void; onSave: () => void; saveLabel: string; busy: boolean }) {
  return (
    <>
      <button
        type="button"
        onClick={onCancel}
        disabled={busy}
        className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-ink-soft hover:bg-mist/50 disabled:opacity-60"
      >
        Batal
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={busy}
        className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
      >
        {busy ? 'Menyimpan...' : saveLabel}
      </button>
    </>
  )
}