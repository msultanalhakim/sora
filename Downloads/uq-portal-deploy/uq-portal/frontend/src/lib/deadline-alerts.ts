import { dueDays, type Station } from './audit-data'

export interface DeadlineAlert {
  code: string
  name: string
  type: 'Major' | 'Minor' | 'Observasi'
  /** Tanggal jatuh tempo (YYYY-MM-DD) bila tersedia; jika tidak, label tenggat dari server */
  deadline: string
  /** Sisa hari ke tenggat terdekat; negatif = terlambat */
  days: number
  /** Jumlah temuan tingkat ini yang belum tuntas pada cabang tersebut */
  count: number
}

/** Selisih hari kalender dari hari ini ke tanggal YYYY-MM-DD (negatif = sudah lewat). */
function daysUntilIso(iso: string | null | undefined): number | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null
  if (!m) return null
  const due = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((due - today) / 86_400_000)
}

/**
 * Pengingat tenggat audit (satu sumber untuk badge sidebar, modal pengingat, dan halaman Sesi Audit):
 * temuan yang BELUM tuntas dengan sisa waktu < 15 hari (Major) atau < 30 hari (Minor & Observasi), termasuk yang sudah terlambat.
 * Sisa hari dihitung dari tanggal jatuh tempo sebenarnya di database. Sesi Draft, Closed, dan cabang belum diaudit tidak dihitung.
 */
export function computeDeadlineAlerts(stations: Station[]): DeadlineAlert[] {
  const list: DeadlineAlert[] = []
  stations.forEach((s) => {
    if (s.status === 'NOT_AUDITED' || s.status === 'CLOSED' || s.status === 'DRAFT') return
    const groups = [
      { type: 'Major' as const, limit: 15, open: s.majorOpen, label: s.nearestMajorDue, iso: s.nearestMajorDueDate, fallback: s.majorCount },
      { type: 'Minor' as const, limit: 30, open: s.minorOpen, label: s.nearestMinorDue, iso: s.nearestMinorDueDate, fallback: s.minorCount },
      { type: 'Observasi' as const, limit: 30, open: s.obsOpen, label: s.nearestObsDue, iso: s.nearestObsDueDate, fallback: s.observationCount },
    ]
    groups.forEach((g) => {
      const days = daysUntilIso(g.iso) ?? dueDays(g.label)
      const count = g.open ?? g.fallback
      if (count > 0 && g.label && days !== null && days < g.limit) {
        list.push({ code: s.code, name: s.name, type: g.type, deadline: g.iso ?? g.label, days, count })
      }
    })
  })
  return list.sort((a, b) => a.days - b.days || a.code.localeCompare(b.code))
}
