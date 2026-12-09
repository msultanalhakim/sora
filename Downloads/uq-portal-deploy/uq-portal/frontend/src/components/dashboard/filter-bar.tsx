import { AVAILABLE_YEARS, REGIONS, defaultYear } from '@/lib/audit-data'
import { FilterPopover, InlineSelect, MultiSelect } from '../shared'

export interface DashboardFilters {
  /** Tahun yang dicentang. Kosong = semua tahun yang punya data (sama seperti filter cabang). */
  years: string[]
  stations: string[]
  status: string
  /** Wilayah/pulau: dipetakan ke daftar kode cabang saat memanggil API. 'Semua' = tanpa batas wilayah. */
  region: string
  /** Kategori temuan: hanya memfokuskan distribusi temuan (tampilan), tidak memanggil API. 'Semua' = semua kategori. */
  category: string
}

export const getDefaultFilters = (): DashboardFilters => ({ years: [defaultYear()], stations: [], status: 'Semua', region: 'Semua', category: 'Semua' })

/** Tahun yang benar-benar dipakai (terbaru dulu). Tanpa centang = seluruh tahun yang tersedia. */
export const effectiveYears = (f: DashboardFilters): string[] => {
  const list = f.years.length ? f.years : AVAILABLE_YEARS
  return [...list].sort((a, b) => Number(b) - Number(a))
}

/** Teks ringkas untuk judul/subjudul: "2026", "2026 & 2025", atau "Semua tahun". */
export const yearsLabel = (f: DashboardFilters): string => {
  if (f.years.length === 0 || f.years.length >= AVAILABLE_YEARS.length) return AVAILABLE_YEARS.length > 1 ? 'semua tahun' : (AVAILABLE_YEARS[0] ?? '')
  return effectiveYears(f).join(', ')
}

/** Jumlah filter yang menyimpang dari kondisi awal (untuk indikator pada tombol Filter). */
export function countActiveFilters(f: DashboardFilters): number {
  const d = getDefaultFilters()
  const sameYears = f.years.length === d.years.length && f.years.every((y) => d.years.includes(y))
  return [!sameYears, f.stations.length > 0, f.status !== d.status, f.region !== d.region, f.category !== d.category].filter(Boolean).length
}

/** Tombol "Filter" tunggal; seluruh opsi (tahun, wilayah, cabang, status audit, kategori temuan) ada di popover. */
export function DashboardFilterPopover({
  filters,
  onChange,
  branchOptions,
  categoryOptions,
}: {
  filters: DashboardFilters
  onChange: (f: DashboardFilters) => void
  /** Kode cabang yang pernah memiliki sesi audit */
  branchOptions: string[]
  /** Nama kategori temuan yang tersedia pada filter aktif */
  categoryOptions: string[]
}) {
  const setField = <K extends keyof DashboardFilters>(key: K, value: DashboardFilters[K]) => onChange({ ...filters, [key]: value })
  const yearOptions = [...AVAILABLE_YEARS].sort((a, b) => Number(b) - Number(a))

  return (
    <FilterPopover activeCount={countActiveFilters(filters)} onReset={() => onChange(getDefaultFilters())} align="right" width="w-80">
      <MultiSelect label="Tahun" allLabel="Semua" options={yearOptions} selected={filters.years} onChange={(v) => setField('years', v)} className="w-full" />
      <InlineSelect
        id="f-region"
        label="Wilayah"
        value={filters.region}
        onChange={(v) => setField('region', v)}
        options={[{ value: 'Semua', label: 'Semua' }, ...REGIONS.map((r) => ({ value: r, label: r.replace(/^Pulau /, '').replace(/^Kepulauan /, '') }))]}
        className="w-full"
      />
      <MultiSelect label="Cabang" allLabel="Semua" options={branchOptions} selected={filters.stations} onChange={(v) => setField('stations', v)} className="w-full" />
      <InlineSelect id="f-status" label="Status Audit" value={filters.status} onChange={(v) => setField('status', v)} options={[{ value: 'Semua', label: 'Semua' }, { value: 'On Progress', label: 'Open' }, { value: 'Closed', label: 'Closed' }]} className="w-full" />
      <InlineSelect id="f-category" label="Kategori Temuan" value={filters.category} onChange={(v) => setField('category', v)} options={[{ value: 'Semua', label: 'Semua' }, ...categoryOptions.map((c) => ({ value: c, label: c }))]} className="w-full" />
    </FilterPopover>
  )
}
