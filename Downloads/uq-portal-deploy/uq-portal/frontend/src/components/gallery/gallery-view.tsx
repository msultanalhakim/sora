import { CircleCheck, Images, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AVAILABLE_YEARS, defaultYear, getChecklistItem, type Photo, type Station } from '@/lib/audit-data'
import { fetchPhotos } from '@/services/audit-api'
import { cn } from '@/lib/utils'
import { Card, FilterPopover, cleanItemTitle, InlineSelect, PhotoLightbox, PhotoThumb, SearchPill } from '../shared'

const PAGE_SIZE = 48

/** Galeri dimuat bertahap dari server sesuai filter, bukan seluruh foto sekaligus. */
export function GalleryView({ stations }: { stations: Station[] }) {
  const stationOptions = useMemo(
    () => [
      { value: 'Semua', label: 'Semua Cabang' },
      ...stations.filter((s) => s.sessionId !== null).map((s) => ({ value: s.code, label: `${s.code} (${s.name})` })),
    ],
    [stations],
  )

  const defaultStation = 'Semua'
  const initialYear = defaultYear()
  const defaultResult = 'Semua'

  const [station, setStation] = useState<string>(defaultStation)
  const [year, setYear] = useState<string>(initialYear)
  const [resultFilter, setResultFilter] = useState<string>(defaultResult)
  const [lightbox, setLightbox] = useState<Photo | null>(null)
  // Pencarian lokal pada foto yang sudah dimuat (kode cabang, judul item, catatan, auditor)
  const [query, setQuery] = useState('')

  const [photos, setPhotos] = useState<Photo[]>([])
  const [total, setTotal] = useState(0)
  const [counts, setCounts] = useState({ c: 0, nc: 0 })
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0) // abaikan respons usang saat filter berganti cepat


  const load = useCallback(
    async (offset: number) => {
      const id = ++seq.current
      if (offset === 0) setLoading(true)
      else setLoadingMore(true)
      try {
        const r = await fetchPhotos({ station, year, result: resultFilter, limit: PAGE_SIZE, offset })
        if (id !== seq.current) return
        setPhotos((prev) => (offset === 0 ? r.items : [...prev, ...r.items]))
        setTotal(r.total)
        setCounts({ c: r.c, nc: r.nc })
        setError(null)
      } catch (e) {
        if (id === seq.current) setError(e instanceof Error ? e.message : 'Gagal memuat galeri')
      } finally {
        if (id === seq.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [station, year, resultFilter],
  )

  useEffect(() => {
    void load(0)
  }, [load])

  const visiblePhotos = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return photos
    return photos.filter((p) => `${p.station} ${cleanItemTitle(getChecklistItem(p.itemId)?.title)} ${p.note} ${p.auditor}`.toLowerCase().includes(q))
  }, [photos, query])
  const activeFilters = [station !== defaultStation, year !== initialYear, resultFilter !== defaultResult].filter(Boolean).length

  return (
    <div className="flex flex-col gap-4">
      {/* Ringkasan: tiga pill putih bergaya kartu dashboard */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Total foto', value: total, icon: Images, tint: 'bg-[#E4EFE0] text-[#4A7440]' },
          { label: 'Conformity', value: counts.c, icon: CircleCheck, tint: 'bg-[#F1F7EF] text-[#4A7440]' },
          { label: 'Non-Conformity', value: counts.nc, icon: TriangleAlert, tint: 'bg-rose-50 text-rose-600' },
        ].map((k) => (
          <div key={k.label} className="flex items-center gap-3 rounded-2xl border border-slate-200/50 bg-white px-4 py-3 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
            <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', k.tint)}>
              <k.icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xl font-extrabold leading-none tabular-nums text-ink">{k.value}</p>
              <p className="mt-1 truncate text-xs font-medium text-slate-500">{k.label}</p>
            </div>
          </div>
        ))}
      </div>

      <div role="search" aria-label="Cari dan filter galeri bukti foto" className="flex flex-wrap items-center gap-2">
        <FilterPopover
          activeCount={activeFilters}
          onReset={() => {
            setStation(defaultStation)
            setYear(initialYear)
            setResultFilter(defaultResult)
          }}
        >
          <InlineSelect id="g-station" label="Cabang" value={station} onChange={setStation} options={stationOptions} className="w-full" />
          <InlineSelect id="g-year" label="Tahun" value={year} onChange={setYear} options={[{ value: 'Semua', label: 'Semua Tahun' }, ...AVAILABLE_YEARS.map((y) => ({ value: y, label: `Tahun ${y}` }))]} className="w-full" />
          <InlineSelect id="g-result" label="Kategori" value={resultFilter} onChange={setResultFilter} options={[{ value: 'Semua', label: 'Semua Bukti' }, { value: 'C', label: 'Conformity' }, { value: 'NC', label: 'Non-Conformity' }]} className="w-full" />
        </FilterPopover>
        <SearchPill value={query} onChange={setQuery} placeholder="Cari cabang, item, atau catatan..." className="min-w-56 flex-1 sm:max-w-md" />
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
          <span>{error}</span>
          <button type="button" onClick={() => void load(0)} className="shrink-0 cursor-pointer text-xs font-bold underline">
            Coba lagi
          </button>
        </div>
      )}

      {loading ? (
        <Card className="flex items-center justify-center gap-2 py-16 text-sm font-medium text-slate-500">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Memuat galeri...
        </Card>
      ) : visiblePhotos.length > 0 ? (
        <>
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {visiblePhotos.map((p) => (
              <PhotoThumb key={p.id} photo={p} onOpen={setLightbox} />
            ))}
          </div>
          <div className="flex flex-col items-center gap-2 py-2">
            <p className="text-xs text-slate-500">
              Menampilkan <span className="font-semibold text-ink">{visiblePhotos.length}</span> dari <span className="font-semibold text-ink">{total}</span> foto
            </p>
            {photos.length < total && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void load(photos.length)}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-ink-soft shadow-sm ring-1 ring-slate-200/60 transition-colors hover:text-primary hover:ring-sage disabled:opacity-60"
              >
                {loadingMore && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
                {loadingMore ? 'Memuat...' : 'Muat lebih banyak'}
              </button>
            )}
          </div>
        </>
      ) : (
        !error && (
          <Card className="py-16 text-center">
            <p className="text-sm font-semibold text-ink-soft">Tidak ada dokumentasi bukti foto yang sesuai dengan pencarian dan filter.</p>
            <p className="mt-1 text-xs text-slate-500">Ubah kata kunci pencarian atau pilihan pada tombol Filter.</p>
          </Card>
        )
      )}

      <PhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </div>
  )
}
