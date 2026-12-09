import { useCallback, useEffect, useState } from 'react'
import { setReference, setStations, type AuditorOption, type Station } from '@/lib/audit-data'
import { fetchReference, fetchStations } from '@/services/audit-api'

/**
 * Memuat data referensi (cabang, ceklis, auditor) dari database setelah login.
 * - `refresh`: hanya cabang/sesi (dipanggil setelah mengisi/mengubah audit) sehingga ringan.
 * - `refreshAll`: termasuk ceklis & auditor (dipanggil setelah Master Data berubah).
 */
export function useAuditStore(enabled: boolean) {
  const [state, setState] = useState<{ stations: Station[]; auditors: AuditorOption[] }>({ stations: [], auditors: [] })
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)

  const refreshAll = useCallback(async () => {
    try {
      const data = await fetchReference()
      setReference(data)
      setState({ stations: data.stations, auditors: data.auditors })
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat data')
    } finally {
      setLoading(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const data = await fetchStations()
      setStations(data.stations, data.years)
      setState((prev) => ({ ...prev, stations: data.stations }))
    } catch {
      // Muat ulang ringan yang gagal tidak mengganti halaman dengan layar galat; data lama tetap tampil
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    setLoading(true)
    void refreshAll()
  }, [enabled, refreshAll])

  return { ...state, loading, error, refresh, refreshAll }
}
