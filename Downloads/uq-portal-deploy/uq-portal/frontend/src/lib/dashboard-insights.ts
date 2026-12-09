import { TARGET_SCORE, type DashboardData } from './audit-data'

export type InsightTone = 'good' | 'warn' | 'bad' | 'info'
export interface Insight {
  tone: InsightTone
  title: string
  text: string
}

const f1 = (v: number) => v.toFixed(1).replace('.', ',')

/** Sorotan otomatis dari data dashboard. Dipakai di layar dan PDF agar isinya selalu sama. */
export function buildInsights(data: DashboardData, rows: { code: string; score: number }[], year: string): Insight[] {
  const { kpi } = data
  const out: Insight[] = []

  if (kpi.score === null) {
    return [{ tone: 'info', title: 'Belum ada data', text: `Belum ada audit selesai pada ${year} untuk filter yang dipilih.` }]
  }

  // 1. Posisi terhadap target
  const gap = Math.round((kpi.score - TARGET_SCORE) * 10) / 10
  out.push({
    tone: kpi.score >= TARGET_SCORE ? 'good' : kpi.score >= 75 ? 'warn' : 'bad',
    title: 'Posisi terhadap target',
    text:
      gap >= 0
        ? `Skor ${f1(kpi.score)}%, ${f1(gap)} poin di atas target ${TARGET_SCORE}%.`
        : `Skor ${f1(kpi.score)}%, masih ${f1(Math.abs(gap))} poin di bawah target ${TARGET_SCORE}%.`,
  })

  // 2. Arah tren (tahun lalu + 3 tahun)
  const scored = (data.yearly ?? []).filter((y) => y.score !== null)
  const prevYear = String(Number(year) - 1)
  if (kpi.delta !== null) {
    const d = Math.round(kpi.delta * 10) / 10
    const longRun =
      scored.length >= 3 && scored[0].score !== null && scored[scored.length - 1].score !== null
        ? ` Dalam ${scored.length} tahun ${scored[scored.length - 1].score! >= scored[0].score! ? 'naik' : 'turun'} ${f1(Math.abs(scored[scored.length - 1].score! - scored[0].score!))} poin.`
        : ''
    out.push({
      tone: d > 0 ? 'good' : d < 0 ? 'bad' : 'info',
      title: `Dibanding ${prevYear}`,
      text: d === 0 ? `Skor tetap dibanding ${prevYear}.${longRun}` : `Skor ${d > 0 ? 'naik' : 'turun'} ${f1(Math.abs(d))} poin dari ${prevYear}.${longRun}`,
    })
  } else {
    out.push({ tone: 'info', title: `Dibanding ${prevYear}`, text: `Belum ada data audit ${prevYear} sebagai pembanding.` })
  }

  // 3. Cabang
  if (rows.length) {
    const below = rows.filter((r) => r.score < TARGET_SCORE)
    const lowest = rows.reduce((a, b) => (b.score < a.score ? b : a))
    out.push(
      below.length === 0
        ? { tone: 'good', title: 'Hasil per cabang', text: `Seluruh ${rows.length} cabang mencapai target.` }
        : {
            tone: lowest.score < 75 ? 'bad' : 'warn',
            title: 'Hasil per cabang',
            text: `${below.length} dari ${rows.length} cabang di bawah target. Terendah: ${lowest.code} (${f1(lowest.score)}%).`,
          },
    )
  }

  // 4. Tindak lanjut
  const overdue = kpi.overdue ?? 0
  const awaiting = kpi.awaiting ?? 0
  out.push(
    overdue > 0
      ? { tone: 'bad', title: 'Tindak lanjut', text: `${overdue} NCR melewati tenggat${awaiting ? `, ${awaiting} menunggu verifikasi auditor` : ''}.` }
      : awaiting > 0
        ? { tone: 'warn', title: 'Tindak lanjut', text: `${awaiting} NCR menunggu verifikasi auditor. Tidak ada yang terlambat.` }
        : { tone: 'good', title: 'Tindak lanjut', text: 'Tidak ada NCR terlambat maupun menunggu verifikasi.' },
  )

  // 5. Area temuan terbanyak
  const top = data.categories[0]
  if (top) {
    const ch = top.prev === null || top.prev === undefined ? '' : top.count === top.prev ? ` Sama seperti ${prevYear}.` : ` ${top.count > top.prev ? 'Naik' : 'Turun'} ${Math.abs(top.count - top.prev)} dari ${prevYear}.`
    out.push({ tone: 'info', title: 'Area temuan terbanyak', text: `${top.name}: ${top.count} temuan.${ch}` })
  }
  return out
}
