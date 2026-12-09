import { TARGET_SCORE, type DashboardData, type YearComparison } from './audit-data'
import { loadLogo } from './export-audit-pdf'
import { yearColor } from './year-colors'

/* ------------------------------------------------------------------------------------------ */
/*  Tipe masukan. Semua data berasal dari state Dashboard sehingga PDF = isi halaman.           */
/* ------------------------------------------------------------------------------------------ */

export interface DashboardPdfRow {
  code: string
  name: string
  statusText: string
  c: number
  nc: number
  na: number
  score: number
  /** Dasar urutan grafik "Kepatuhan Audit Cabang" (tanggal audit lalu id sesi), sama dengan halaman */
  dateIso: string
  sessionId: number
}

export interface BranchCompare {
  years: string[]
  rows: { code: string; name: string; values: Record<string, number | null> }[]
}

export interface PdfInsights {
  bestBranch: { code: string; name: string; score: number } | null
  worstBranch: { code: string; name: string; score: number } | null
  topCategory: { name: string; count: number } | null
  nextAudit: { code: string; name: string; startLabel: string } | null
}

export interface DashboardPdfInput {
  /** Teks tahun filter: "2026", "2026, 2025", atau "semua tahun" */
  year: string
  selectedStations: string[]
  status: string
  category: string
  data: DashboardData
  /** Data semua tahun: sumber Area Temuan Terbanyak dan Komposisi Hasil */
  overall: DashboardData | null
  /** Seri sparkline KPI per bulan */
  series: { score: (number | null)[]; nc: (number | null)[]; critical: (number | null)[]; audits: (number | null)[] }
  /** Keterangan pembanding Total Temuan, sama dengan kartu KPI */
  ncrNote: { text: string; tone: 'up' | 'down' | 'neutral' }
  openNcr: number
  insights: PdfInsights
  rows: DashboardPdfRow[]
  /** Tahun yang dicentang pada panel perbandingan (urut lama ke baru) */
  comparison: YearComparison[]
  allYears: string[]
  allComparison: YearComparison[]
  branchCompare: BranchCompare
}

/* ------------------------------------------------------------------------------------------ */
/*  Palet & primitif gambar                                                                    */
/* ------------------------------------------------------------------------------------------ */

type RGB = [number, number, number]
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const COL = {
  primary: hex('#4A7440'),
  sage: hex('#96bf8a'),
  forest: hex('#2D4F28'),
  mist: hex('#F1F7EF'),
  tile: hex('#F7F9F6'),
  track: hex('#E4EFE0'),
  line: hex('#E5ECE3'),
  ink: hex('#1B2419'),
  soft: hex('#4B5A49'),
  mute: hex('#7E8C7B'),
  faint: hex('#A3AFA0'),
  rose: hex('#F43F5E'),
  roseDark: hex('#E11D48'),
  amber: hex('#EAB308'),
  amberDark: hex('#B45309'),
  warm: hex('#E0A93B'),
  slate: hex('#94A3B8'),
  white: [255, 255, 255] as RGB,
}
/** Sama dengan getComplianceHex pada halaman */
const scoreColor = (v: number): RGB => (v >= 90 ? COL.primary : v >= 75 ? COL.amberDark : COL.roseDark)
const CAT_COLORS = ['#4A7440', '#96bf8a', '#E0A93B', '#E8896A', '#B7C4B3'].map(hex)
const f1 = (v: number | null | undefined) => (v === null || v === undefined ? '-' : v.toFixed(1).replace('.', ','))

type Doc = InstanceType<typeof import('jspdf').jsPDF>
type Pt = [number, number]

const fill = (d: Doc, c: RGB) => d.setFillColor(c[0], c[1], c[2])
const stroke = (d: Doc, c: RGB) => d.setDrawColor(c[0], c[1], c[2])
const ink = (d: Doc, c: RGB) => d.setTextColor(c[0], c[1], c[2])
const font = (d: Doc, weight: 'normal' | 'bold', size: number, c: RGB) => {
  d.setFont('helvetica', weight).setFontSize(size)
  ink(d, c)
}

/** Potong teks dengan "..." agar muat pada lebar tertentu (font harus sudah diatur). */
function fit(d: Doc, text: string, w: number): string {
  if (d.getTextWidth(text) <= w) return text
  let s = text
  while (s.length > 1 && d.getTextWidth(`${s}...`) > w) s = s.slice(0, -1)
  return `${s.trimEnd()}...`
}

/** Poligon terisi dari daftar titik absolut. */
function poly(d: Doc, pts: Pt[], style: 'F' | 'S' | 'FD' = 'F') {
  if (pts.length < 3) return
  const rel = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]])
  d.lines(rel as never, pts[0][0], pts[0][1], [1, 1], style, true)
}

function withOpacity(d: Doc, opacity: number, draw: () => void) {
  const g = d as unknown as { GState?: new (o: { opacity: number }) => unknown; setGState?: (s: unknown) => void }
  if (g.GState && g.setGState) {
    g.setGState(new g.GState({ opacity }))
    draw()
    g.setGState(new g.GState({ opacity: 1 }))
  } else draw()
}

const rad = (deg: number) => (deg * Math.PI) / 180
const arcPts = (cx: number, cy: number, r: number, a0: number, a1: number): Pt[] => {
  const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 4))
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = rad(a0 + ((a1 - a0) * i) / n)
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Pt
  })
}

/** Cincin / setengah cincin beririsan. Sudut dalam derajat (0 = kanan, searah jarum jam, sumbu Y ke bawah). */
function ring(d: Doc, cx: number, cy: number, ro: number, ri: number, slices: { value: number; color: RGB }[], from: number, to: number, gap = 2.2) {
  const total = slices.reduce((n, s) => n + s.value, 0)
  if (total <= 0) return
  let a = from
  for (const s of slices) {
    if (s.value <= 0) continue
    const sweep = ((to - from) * s.value) / total
    const g = Math.min(gap, sweep * 0.4)
    const outer = arcPts(cx, cy, ro, a + g / 2, a + sweep - g / 2)
    const inner = arcPts(cx, cy, ri, a + sweep - g / 2, a + g / 2)
    fill(d, s.color)
    poly(d, [...outer, ...inner], 'F')
    a += sweep
  }
}

function dashedLine(d: Doc, x1: number, y1: number, x2: number, y2: number, c: RGB, w = 0.3) {
  stroke(d, c)
  d.setLineWidth(w).setLineDashPattern([1.6, 1.3], 0).line(x1, y1, x2, y2)
  d.setLineDashPattern([], 0)
}

function card(d: Doc, x: number, y: number, w: number, h: number, bg: RGB = COL.white) {
  fill(d, bg)
  stroke(d, COL.line)
  d.setLineWidth(0.25).roundedRect(x, y, w, h, 2.6, 2.6, 'FD')
}

/** Judul + deskripsi kartu, sama dengan CardHeader di halaman. */
function cardHead(d: Doc, x: number, y: number, w: number, title: string, desc?: string) {
  font(d, 'bold', 9.5, COL.ink)
  d.text(fit(d, title, w - 8), x + 5, y + 7)
  if (desc) {
    font(d, 'normal', 6.8, COL.mute)
    d.text(fit(d, desc, w - 10), x + 5, y + 11.2)
  }
}

function legendPill(d: Doc, rightX: number, y: number, items: { label: string; color: RGB }[]) {
  d.setFont('helvetica', 'normal').setFontSize(6.8)
  const widths = items.map((i) => d.getTextWidth(i.label) + 7)
  let x = rightX - widths.reduce((a, b) => a + b, 0) - (items.length - 1) * 2
  items.forEach((it, i) => {
    fill(d, it.color)
    d.roundedRect(x, y - 2.1, 2.4, 2.4, 0.6, 0.6, 'F')
    ink(d, COL.soft)
    d.text(it.label, x + 3.6, y)
    x += widths[i] + 2
  })
}

function progress(d: Doc, x: number, y: number, w: number, value: number, color: RGB, targetAt?: number, h = 2.2) {
  fill(d, COL.track)
  d.roundedRect(x, y, w, h, h / 2, h / 2, 'F')
  const v = Math.max(0, Math.min(100, value))
  if (v > 0) {
    fill(d, color)
    d.roundedRect(x, y, Math.max(h, (w * v) / 100), h, h / 2, h / 2, 'F')
  }
  if (targetAt !== undefined) {
    stroke(d, COL.ink)
    d.setLineWidth(0.4).line(x + (w * targetAt) / 100, y - 0.8, x + (w * targetAt) / 100, y + h + 0.8)
  }
}

/** Sparkline halus (Catmull-Rom) dengan arsiran tipis, meniru komponen Sparkline di halaman. */
function sparkline(d: Doc, x: number, y: number, w: number, h: number, values: (number | null)[], color: RGB) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null)
  if (pts.length < 2) {
    stroke(d, COL.track)
    d.setLineWidth(0.5).setLineDashPattern([1, 1.4], 0).line(x + 1, y + h / 2, x + w - 1, y + h / 2)
    d.setLineDashPattern([], 0)
    return
  }
  const min = Math.min(...pts.map((p) => p.v))
  const max = Math.max(...pts.map((p) => p.v))
  const span = max - min || 1
  const n = values.length - 1 || 1
  const pad = 1
  const xy = pts.map((p) => [x + pad + (p.i / n) * (w - pad * 2), y + h - pad - ((p.v - min) / span) * (h - pad * 2 - 1)] as Pt)
  const curve: Pt[] = [xy[0]]
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[i - 1] ?? xy[i]
    const p1 = xy[i]
    const p2 = xy[i + 1]
    const p3 = xy[i + 2] ?? p2
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    for (let s = 1; s <= 8; s++) {
      const t = s / 8
      const u = 1 - t
      curve.push([u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0], u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1]])
    }
  }
  fill(d, color)
  withOpacity(d, 0.16, () => poly(d, [...curve, [curve[curve.length - 1][0], y + h], [curve[0][0], y + h]], 'F'))
  stroke(d, color)
  d.setLineWidth(0.55)
  for (let i = 1; i < curve.length; i++) d.line(curve[i - 1][0], curve[i - 1][1], curve[i][0], curve[i][1])
  const last = xy[xy.length - 1]
  fill(d, COL.white)
  d.setLineWidth(0.5).circle(last[0], last[1], 0.95, 'FD')
}

type Glyph = 'gauge' | 'alert' | 'clock' | 'calendar' | 'crown' | 'down' | 'users' | 'target' | 'search'

/** Ikon kecil dari primitif jsPDF, ditaruh di kotak berwarna seperti ikon lucide pada halaman. */
function iconTile(d: Doc, x: number, y: number, size: number, glyph: Glyph, bg: RGB, fg: RGB) {
  fill(d, bg)
  d.roundedRect(x, y, size, size, size * 0.28, size * 0.28, 'F')
  const cx = x + size / 2
  const cy = y + size / 2
  const k = size / 7.5
  stroke(d, fg)
  fill(d, fg)
  d.setLineWidth(0.38)
  switch (glyph) {
    case 'gauge':
      d.circle(cx, cy + 0.2 * k, 2.3 * k, 'S')
      d.line(cx, cy + 0.2 * k, cx + 1.3 * k, cy - 1.2 * k)
      break
    case 'alert':
      poly(d, [[cx - 2.4 * k, cy + 1.9 * k], [cx + 2.4 * k, cy + 1.9 * k], [cx, cy - 2.4 * k]], 'S')
      d.line(cx, cy - 0.7 * k, cx, cy + 0.6 * k)
      d.circle(cx, cy + 1.2 * k, 0.12 * k, 'F')
      break
    case 'clock':
      d.circle(cx, cy, 2.4 * k, 'S')
      d.line(cx, cy, cx, cy - 1.4 * k)
      d.line(cx, cy, cx + 1.1 * k, cy + 0.5 * k)
      break
    case 'calendar':
      d.roundedRect(cx - 2.3 * k, cy - 1.9 * k, 4.6 * k, 4.2 * k, 0.5 * k, 0.5 * k, 'S')
      d.line(cx - 2.3 * k, cy - 0.5 * k, cx + 2.3 * k, cy - 0.5 * k)
      d.line(cx - 1 * k, cy - 2.6 * k, cx - 1 * k, cy - 1.4 * k)
      d.line(cx + 1 * k, cy - 2.6 * k, cx + 1 * k, cy - 1.4 * k)
      break
    case 'crown':
      poly(d, [[cx - 2.4 * k, cy + 1.7 * k], [cx - 2.4 * k, cy - 1.3 * k], [cx - 1 * k, cy + 0.1 * k], [cx, cy - 1.9 * k], [cx + 1 * k, cy + 0.1 * k], [cx + 2.4 * k, cy - 1.3 * k], [cx + 2.4 * k, cy + 1.7 * k]], 'F')
      break
    case 'down':
      d.line(cx - 2.3 * k, cy - 1.6 * k, cx - 0.4 * k, cy + 0.3 * k)
      d.line(cx - 0.4 * k, cy + 0.3 * k, cx + 0.6 * k, cy - 0.7 * k)
      d.line(cx + 0.6 * k, cy - 0.7 * k, cx + 2.4 * k, cy + 1.5 * k)
      d.line(cx + 2.4 * k, cy + 1.5 * k, cx + 2.4 * k, cy + 0.2 * k)
      d.line(cx + 2.4 * k, cy + 1.5 * k, cx + 1.1 * k, cy + 1.5 * k)
      break
    case 'users':
      d.circle(cx - 0.9 * k, cy - 0.9 * k, 1.1 * k, 'S')
      d.circle(cx + 1.4 * k, cy - 0.5 * k, 0.8 * k, 'S')
      d.line(cx - 2.6 * k, cy + 2 * k, cx + 0.8 * k, cy + 2 * k)
      break
    case 'target':
      d.circle(cx, cy, 2.5 * k, 'S')
      d.circle(cx, cy, 1.2 * k, 'S')
      d.circle(cx, cy, 0.25 * k, 'F')
      break
    case 'search':
      d.circle(cx - 0.4 * k, cy - 0.4 * k, 1.8 * k, 'S')
      d.line(cx + 0.9 * k, cy + 0.9 * k, cx + 2.4 * k, cy + 2.4 * k)
      break
  }
}

const TONE = {
  sage: { bg: hex('#E4EFE0'), fg: hex('#4A7440') },
  amber: { bg: hex('#FEF3C7'), fg: hex('#B45309') },
  rose: { bg: hex('#FFE4E6'), fg: hex('#E11D48') },
  teal: { bg: hex('#CCFBF1'), fg: hex('#0F766E') },
}

/** Selisih hari kalender dari hari ini ke YYYY-MM-DD (negatif = lewat). */
function daysTo(iso: string | null): number | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null
  if (!m) return null
  const now = new Date()
  return Math.round((Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000)
}

/** Kapsul teks berlatar warna (badge). Mengembalikan lebar yang terpakai. */
function badge(d: Doc, x: number, y: number, text: string, bg: RGB, fg: RGB, size = 6.2): number {
  d.setFont('helvetica', 'bold').setFontSize(size)
  const w = d.getTextWidth(text) + 4
  fill(d, bg)
  d.roundedRect(x, y - 3, w, 4.2, 2.1, 2.1, 'F')
  ink(d, fg)
  d.text(text, x + 2, y)
  return w
}

/* ------------------------------------------------------------------------------------------ */
/*  Ekspor                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export async function exportDashboardPdf(input: DashboardPdfInput) {
  const { year, selectedStations, status, category, data, overall, series, ncrNote, openNcr, insights, rows, comparison, allYears, allComparison, branchCompare } = input
  const [{ jsPDF }, autoTableModule, logo] = await Promise.all([import('jspdf'), import('jspdf-autotable'), loadLogo()])
  const m = autoTableModule as unknown as Record<string, unknown>
  const autoTable = ((m.autoTable as unknown) ?? (typeof m.default === 'function' ? m.default : (m.default as Record<string, unknown>)?.default)) as typeof import('jspdf-autotable').default

  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 12
  const CW = W - 2 * M
  const GAP = 4
  const { kpi } = data
  const yearTitle = /^\d{4}$/.test(year) ? `Tahun ${year}` : year.charAt(0).toUpperCase() + year.slice(1)
  const printed = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })

  /** Kop tiap halaman: pita sage lembut + logo. Halaman 1 lebih tinggi karena memuat filter. */
  function header(title: string, sub: string, withFilter: boolean): number {
    const bandH = 20
    fill(doc, COL.mist)
    doc.rect(0, 0, W, bandH, 'F')
    fill(doc, COL.sage)
    doc.rect(0, bandH, W, 0.8, 'F')
    let tx = M
    if (logo) {
      const h = 11
      const w = Math.min((logo.w / logo.h) * h, 42)
      doc.addImage(logo.data, 'PNG', M, (bandH - h) / 2, w, w / (logo.w / logo.h))
      tx = M + w + 6
    }
    font(doc, 'bold', 13.5, COL.forest)
    doc.text(title, tx, 9.2)
    font(doc, 'normal', 8, COL.soft)
    doc.text(sub, tx, 14.6)
    font(doc, 'bold', 11, COL.primary)
    doc.text(yearTitle, W - M, 9.2, { align: 'right' })
    font(doc, 'normal', 7.8, COL.soft)
    doc.text(`Dicetak ${printed}`, W - M, 14.6, { align: 'right' })
    if (!withFilter) return bandH + 6
    const stationText = selectedStations.length === 0 ? 'Semua cabang' : selectedStations.length <= 8 ? selectedStations.join(', ') : `${selectedStations.slice(0, 8).join(', ')} +${selectedStations.length - 8}`
    const chips = [`Periode: ${yearTitle}`, `Cabang: ${stationText}`, `Status: ${status}`, `Kategori: ${category}`]
    let cx = M
    chips.forEach((t) => {
      font(doc, 'normal', 7, COL.soft)
      const w = doc.getTextWidth(t) + 6
      fill(doc, COL.white)
      stroke(doc, COL.line)
      doc.setLineWidth(0.2).roundedRect(cx, bandH + 3.2, w, 5.4, 2.7, 2.7, 'FD')
      doc.text(t, cx + 3, bandH + 6.9)
      cx += w + 2
    })
    return bandH + 10
  }

  /* =================== HALAMAN 1: tampilan Dashboard =================== */
  let y = header('LAPORAN DASHBOARD KEPATUHAN AUDIT', 'Safety, Security & Quality Assurance - PT Gapura Angkasa', true)

  /* ---- 4 kartu KPI ---- */
  const kw = (CW - GAP * 3) / 4
  const kh = 24
  const kx = (i: number) => M + i * (kw + GAP)
  const kpiCard = (i: number, glyph: Glyph, tone: { bg: RGB; fg: RGB }, label: string, spark: (number | null)[], sparkColor: RGB) => {
    card(doc, kx(i), y, kw, kh)
    iconTile(doc, kx(i) + 4, y + 3.5, 7, glyph, tone.bg, tone.fg)
    font(doc, 'bold', 7.6, COL.soft)
    doc.text(fit(doc, label, kw - 20), kx(i) + 13, y + 8.2)
    sparkline(doc, kx(i) + kw - 27, y + 12, 23, 9, spark, sparkColor)
  }
  const kpiNote = (i: number, text: string, c: RGB = COL.soft) => {
    font(doc, 'normal', 6.8, c)
    doc.text(fit(doc, text, kw - 8), kx(i) + 4, y + 21.4)
  }
  const kpiBig = (i: number, text: string, c: RGB) => {
    font(doc, 'bold', 19, c)
    doc.text(text, kx(i) + 4, y + 18)
    return doc.getTextWidth(text)
  }

  const score = kpi.score
  kpiCard(0, 'gauge', TONE.sage, 'Skor Kepatuhan Rata-rata', series.score, COL.sage)
  kpiBig(0, score === null ? '-' : `${f1(score)}%`, score === null ? COL.mute : scoreColor(score))
  kpiNote(0, `Target ${TARGET_SCORE}%`)

  kpiCard(1, 'alert', TONE.amber, 'Total Temuan (NCR)', series.nc, COL.warm)
  kpiBig(1, String(kpi.major + kpi.minor), COL.ink)
  kpiNote(1, `${ncrNote.text}  |  ${openNcr} belum selesai`, ncrNote.tone === 'up' ? COL.roseDark : ncrNote.tone === 'down' ? COL.primary : COL.soft)

  const od = kpi.overdue ?? 0
  const soon = kpi.dueSoon ?? 0
  const crit = kpi.critical ?? od + soon
  kpiCard(2, 'clock', TONE.rose, 'Tenggat Terdekat', series.critical, COL.rose)
  kpiBig(2, String(crit), crit > 0 ? COL.roseDark : COL.ink)
  kpiNote(2, crit === 0 ? 'Semua tenggat aman' : `${od} terlambat  |  ${soon} segera jatuh tempo`)

  const scheduled = kpi.scheduled ?? 0
  const completed = kpi.completed ?? 0
  const real = scheduled > 0 ? (completed / scheduled) * 100 : 0
  kpiCard(3, 'calendar', TONE.teal, 'Realisasi Jadwal Audit', series.audits, hex('#5FB0A5'))
  const rw = kpiBig(3, `${Math.round(real)}%`, COL.ink)
  font(doc, 'bold', 8.5, COL.faint)
  doc.text(`${completed}/${scheduled}`, kx(3) + 4 + rw + 2, y + 18)
  kpiNote(3, 'Selesai / Total Terjadwal')

  y += kh + GAP

  /* ---- Baris 2: Kepatuhan Audit Cabang (7/12) + Distribusi Kategori (5/12) ---- */
  const r2h = 74
  const w7 = ((CW - GAP) * 7) / 12
  const w5 = CW - GAP - w7
  {
    const x0 = M
    card(doc, x0, y, w7, r2h)
    cardHead(doc, x0, y, w7, 'Kepatuhan Audit Cabang', `Skor tiap cabang, tahun ${year}, urut data masuk`)
    const ordered = [...rows].sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.sessionId - b.sessionId)
    const px = x0 + 14
    const pw = w7 - 14 - 6
    const py = y + 17
    const ph = r2h - 17 - 21 - 7
    const yOf = (v: number) => py + ph - ((Math.min(Math.max(v, 60), 100) - 60) / 40) * ph
    font(doc, 'normal', 6.5, COL.mute)
    for (let v = 60; v <= 100; v += 10) {
      stroke(doc, COL.line)
      doc.setLineWidth(0.15).setLineDashPattern([0.6, 1.2], 0).line(px, yOf(v), px + pw, yOf(v))
      doc.setLineDashPattern([], 0)
      doc.text(`${v}%`, px - 2, yOf(v) + 0.9, { align: 'right' })
    }
    if (ordered.length === 0) {
      font(doc, 'normal', 8.5, COL.mute)
      doc.text('Tidak ada cabang yang sesuai dengan filter.', x0 + w7 / 2, py + ph / 2, { align: 'center' })
    } else {
      dashedLine(doc, px, yOf(TARGET_SCORE), px + pw, yOf(TARGET_SCORE), COL.warm, 0.3)
      font(doc, 'normal', 6.3, hex('#92400E'))
      doc.text(`Target ${TARGET_SCORE}%`, px + pw, yOf(TARGET_SCORE) - 1, { align: 'right' })
      const n = ordered.length
      const xOf = (i: number) => (n === 1 ? px + pw / 2 : px + 2 + (i / (n - 1)) * (pw - 4))
      const pts = ordered.map((r, i) => [xOf(i), yOf(r.score)] as Pt)
      const curve: Pt[] = [pts[0]]
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] ?? pts[i]
        const p1 = pts[i]
        const p2 = pts[i + 1]
        const p3 = pts[i + 2] ?? p2
        const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
        const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
        for (let s = 1; s <= 6; s++) {
          const t = s / 6
          const u = 1 - t
          curve.push([u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0], Math.min(py + ph, Math.max(py, u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1]))])
        }
      }
      fill(doc, COL.sage)
      withOpacity(doc, 0.2, () => poly(doc, [...curve, [curve[curve.length - 1][0], py + ph], [curve[0][0], py + ph]], 'F'))
      stroke(doc, COL.sage)
      doc.setLineWidth(0.8)
      for (let i = 1; i < curve.length; i++) doc.line(curve[i - 1][0], curve[i - 1][1], curve[i][0], curve[i][1])
      stroke(doc, COL.sage)
      fill(doc, COL.white)
      doc.setLineWidth(0.4)
      pts.forEach((p) => doc.circle(p[0], p[1], n > 30 ? 0.7 : 0.95, 'FD'))
      // Label kode cabang: bila terlalu rapat, tampil berselang-seling vertikal agar tetap terbaca
      const step = (pw - 4) / Math.max(n - 1, 1)
      font(doc, 'normal', 5.4, COL.mute)
      ordered.forEach((r, i) => {
        if (step >= 5.2) doc.text(r.code, xOf(i), py + ph + 4, { align: 'center' })
        else doc.text(r.code, xOf(i) - 0.7, py + ph + 1.6, { angle: 270 })
      })
    }
    // 4 kotak statistik ringkas di dasar kartu
    const byScore = [...ordered].sort((a, b) => b.score - a.score || a.code.localeCompare(b.code))
    const reached = ordered.filter((r) => r.score >= TARGET_SCORE).length
    const stats: { glyph: Glyph; tone: { bg: RGB; fg: RGB }; label: string; value: string }[] = [
      { glyph: 'crown', tone: TONE.sage, label: 'Skor Tertinggi', value: byScore[0] ? `${f1(byScore[0].score)}%` : '-' },
      { glyph: 'down', tone: TONE.rose, label: 'Skor Terendah', value: byScore.length ? `${f1(byScore[byScore.length - 1].score)}%` : '-' },
      { glyph: 'users', tone: TONE.teal, label: 'Rata-rata Nasional', value: score === null ? '-' : `${f1(score)}%` },
      { glyph: 'target', tone: TONE.amber, label: `Target ${TARGET_SCORE}%`, value: ordered.length ? `${reached}/${ordered.length}` : '-' },
    ]
    const sw = (w7 - 10 - 3 * 2.5) / 4
    stats.forEach((s, i) => {
      const sx = x0 + 5 + i * (sw + 2.5)
      const sy = y + r2h - 17
      fill(doc, COL.tile)
      doc.roundedRect(sx, sy, sw, 12.5, 2.4, 2.4, 'F')
      iconTile(doc, sx + 2.2, sy + 2.5, 7.5, s.glyph, s.tone.bg, s.tone.fg)
      font(doc, 'normal', 6.3, COL.mute)
      doc.text(fit(doc, s.label, sw - 14), sx + 11.2, sy + 5.2)
      font(doc, 'bold', 9.5, COL.ink)
      doc.text(s.value, sx + 11.2, sy + 10)
    })
  }

  {
    const x0 = M + w7 + GAP
    card(doc, x0, y, w5, r2h)
    cardHead(doc, x0, y, w5, 'Distribusi Kategori Temuan', `5 kategori dengan temuan terbanyak, tahun ${year}`)
    const ncrOf = (c: { major: number; minor: number }) => c.major + c.minor
    const ranked = [...data.categories].sort((a, b) => ncrOf(b) - ncrOf(a))
    const slices = ranked.map((c, i) => ({ name: c.name, value: ncrOf(c), color: CAT_COLORS[i % CAT_COLORS.length] })).filter((s) => s.value > 0)
    const total = slices.reduce((n, s) => n + s.value, 0)
    if (total === 0) {
      font(doc, 'normal', 8.5, COL.mute)
      doc.text('Tidak ada temuan pada filter ini.', x0 + w5 / 2, y + r2h / 2, { align: 'center' })
    } else {
      const R = 19
      const cx = x0 + 5 + R + 1
      const cy = y + 17 + R + 2
      ring(doc, cx, cy, R, R * 0.62, slices, -90, 270, 2.4)
      font(doc, 'bold', 15, COL.ink)
      doc.text(String(total), cx, cy + 1.2, { align: 'center' })
      font(doc, 'bold', 6.2, COL.soft)
      doc.text('Total Temuan', cx, cy + 5, { align: 'center' })
      const lx = cx + R + 8
      const lw = x0 + w5 - 5 - lx
      slices.forEach((s, i) => {
        const ly = y + 22 + i * 7.4
        fill(doc, s.color)
        doc.circle(lx + 1.2, ly - 0.9, 1.2, 'F')
        font(doc, 'normal', 7.4, COL.soft)
        const pct = `${Math.round((s.value / total) * 100)}%`
        font(doc, 'bold', 7.4, COL.ink)
        const rightW = doc.getTextWidth(`${pct}  ${s.value}`)
        font(doc, 'normal', 7.4, COL.soft)
        doc.text(fit(doc, s.name, lw - rightW - 6), lx + 4, ly)
        font(doc, 'normal', 6.8, COL.faint)
        const valW = doc.getTextWidth(String(s.value))
        doc.text(String(s.value), lx + lw, ly, { align: 'right' })
        font(doc, 'bold', 7.4, COL.ink)
        doc.text(pct, lx + lw - valW - 2, ly, { align: 'right' })
      })
    }
    // Banner sorotan lembut di dasar kartu
    const top = ranked[0]
    fill(doc, COL.mist)
    doc.roundedRect(x0 + 5, y + r2h - 15, w5 - 10, 11.5, 2.6, 2.6, 'F')
    iconTile(doc, x0 + 7.5, y + r2h - 12.8, 7, 'crown', COL.track, COL.primary)
    font(doc, 'normal', 7, COL.soft)
    const bannerText = top ? `Kategori teratas: ${top.name} adalah yang paling sering muncul (${ncrOf(top)} NCR).` : 'Belum ada kategori temuan untuk ditampilkan.'
    const lines = doc.splitTextToSize(bannerText, w5 - 28) as string[]
    doc.text(lines.slice(0, 2), x0 + 17, y + r2h - (lines.length > 1 ? 10.2 : 8.2))
  }
  y += r2h + GAP

  /* ---- Baris 3: Cabang Overdue | Status Tindak Lanjut | Ringkasan Audit ---- */
  const r3h = H - 13 - y
  const w3 = (CW - 2 * GAP) / 3
  {
    const x0 = M
    card(doc, x0, y, w3, r3h)
    const overdueList = (data.openBranches ?? []).filter((b) => b.overdue > 0)
    cardHead(doc, x0, y, w3, 'Cabang Overdue', overdueList.length ? `${overdueList.length} cabang punya NCR lewat tenggat${category !== 'Semua' ? `, ${category}` : ''}` : 'NCR Major dan Minor lewat tenggat')
    if (overdueList.length === 0) {
      fill(doc, COL.track)
      doc.circle(x0 + w3 / 2, y + r3h / 2 - 3, 4.5, 'F')
      stroke(doc, COL.primary)
      doc.setLineWidth(0.6).line(x0 + w3 / 2 - 1.8, y + r3h / 2 - 3, x0 + w3 / 2 - 0.5, y + r3h / 2 - 1.7).line(x0 + w3 / 2 - 0.5, y + r3h / 2 - 1.7, x0 + w3 / 2 + 2, y + r3h / 2 - 4.6)
      font(doc, 'bold', 8.5, COL.ink)
      doc.text('Tidak ada cabang overdue', x0 + w3 / 2, y + r3h / 2 + 5, { align: 'center' })
      font(doc, 'normal', 6.8, COL.mute)
      doc.text('Tidak ada NCR Major/Minor yang melewati tenggat.', x0 + w3 / 2, y + r3h / 2 + 9, { align: 'center' })
    } else {
      const top = overdueList.slice(0, 5)
      const rowH = Math.min(9.6, (r3h - 18) / 5)
      top.forEach((b, i) => {
        const ry = y + 16 + i * rowH
        const rankTone = i === 0 ? { bg: hex('#FFE4E6'), fg: hex('#BE123C') } : i === 1 ? { bg: hex('#FEF3C7'), fg: hex('#92400E') } : { bg: COL.track, fg: hex('#3B6132') }
        fill(doc, rankTone.bg)
        doc.circle(x0 + 8.5, ry + 2.6, 2.5, 'F')
        font(doc, 'bold', 6.8, rankTone.fg)
        doc.text(String(i + 1), x0 + 8.5, ry + 3.5, { align: 'center' })
        // Kode cabang dalam kotak sage, nama di sampingnya
        font(doc, 'bold', 6.8, COL.primary)
        const cw = Math.max(doc.getTextWidth(b.code) + 4, 9)
        fill(doc, COL.mist)
        stroke(doc, COL.sage)
        doc.setLineWidth(0.2).roundedRect(x0 + 13, ry + 0.2, cw, 4.8, 1.2, 1.2, 'FD')
        doc.text(b.code, x0 + 13 + cw / 2, ry + 3.6, { align: 'center' })
        const nx = x0 + 13 + cw + 2.5
        const rightW = b.score !== null ? 13 : 0
        font(doc, 'bold', 7.6, COL.ink)
        doc.text(fit(doc, b.name, x0 + w3 - 5 - rightW - nx), nx, ry + 2.7)
        const d2 = daysTo(b.nextDue)
        const badgeTone = d2 === null ? { bg: hex('#F1F5F9'), fg: hex('#475569'), t: 'Belum berjalan' } : d2 < 0 ? { bg: hex('#FFF1F2'), fg: hex('#BE123C'), t: `Terlambat ${-d2} hari` } : { bg: hex('#FFFBEB'), fg: hex('#92400E'), t: `${d2} hari lagi` }
        const bw = badge(doc, nx, ry + 7.3, badgeTone.t, badgeTone.bg, badgeTone.fg, 5.8)
        font(doc, 'normal', 6.3, COL.mute)
        doc.text(`${b.overdue} NCR terlambat`, nx + bw + 1.8, ry + 7.3)
        if (b.score !== null) {
          font(doc, 'bold', 8.2, scoreColor(b.score))
          doc.text(`${f1(b.score)}%`, x0 + w3 - 5, ry + 3, { align: 'right' })
          font(doc, 'normal', 5.6, COL.faint)
          doc.text('skor', x0 + w3 - 5, ry + 6.4, { align: 'right' })
        }
      })
    }
  }

  {
    const x0 = M + w3 + GAP
    card(doc, x0, y, w3, r3h)
    cardHead(doc, x0, y, w3, 'Status Tindak Lanjut', category === 'Semua' ? 'NCR Major dan Minor, sesuai filter' : `NCR Major dan Minor, ${category}`)
    const f = data.followup ?? { done: 0, review: 0, process: 0, overdue: 0 }
    const items = [
      { label: 'Selesai', value: f.done, color: COL.primary, soft: hex('#E4EFE0') },
      { label: 'Menunggu Verifikasi', value: f.review, color: COL.warm, soft: hex('#FFFBEB') },
      { label: 'Dalam Proses', value: f.process, color: COL.sage, soft: COL.mist },
      { label: 'Terlambat', value: f.overdue, color: COL.rose, soft: hex('#FFF1F2') },
    ]
    const total = items.reduce((n, i) => n + i.value, 0)
    const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0)
    const gcx = x0 + w3 / 2
    const R = Math.min(19, (w3 - 24) / 2)
    const gcy = y + 17 + R + 1
    if (total === 0) {
      font(doc, 'normal', 8.5, COL.mute)
      doc.text('Belum ada temuan.', gcx, gcy - 2, { align: 'center' })
    } else {
      ring(doc, gcx, gcy, R, R * 0.68, items.map((i) => ({ value: i.value, color: i.color })), 180, 360, 2)
      font(doc, 'bold', 15, COL.ink)
      doc.text(`${pct(f.done)}%`, gcx, gcy - 1.5, { align: 'center' })
      font(doc, 'bold', 6.2, COL.soft)
      doc.text(`Selesai dari ${total} NCR`, gcx, gcy + 2.6, { align: 'center' })
    }
    const cw = (w3 - 10 - 3 * 2) / 4
    items.forEach((it, i) => {
      const cx = x0 + 5 + i * (cw + 2)
      const cy = y + r3h - 19
      fill(doc, it.soft)
      doc.roundedRect(cx, cy, cw, 15, 2.6, 2.6, 'F')
      font(doc, 'bold', 9, it.color === COL.sage ? COL.primary : it.color)
      doc.text(`${pct(it.value)}%`, cx + cw / 2, cy + 5.4, { align: 'center' })
      font(doc, 'bold', 7, COL.ink)
      doc.text(String(it.value), cx + cw / 2, cy + 9.2, { align: 'center' })
      font(doc, 'normal', 5.6, COL.mute)
      doc.text(fit(doc, it.label, cw - 2), cx + cw / 2, cy + 12.8, { align: 'center' })
    })
  }

  {
    const x0 = M + 2 * (w3 + GAP)
    card(doc, x0, y, w3, r3h)
    cardHead(doc, x0, y, w3, 'Ringkasan Audit', 'Sesuai filter aktif')
    const { bestBranch: best, worstBranch: worst, topCategory, nextAudit } = insights
    const tiles: { glyph: Glyph; tone: { bg: RGB; fg: RGB }; label: string; value: string; sub: string }[] = [
      { glyph: 'crown', tone: TONE.sage, label: 'Cabang Terbaik', value: best ? `${best.code}, ${f1(best.score)}%` : '-', sub: best ? best.name : 'Belum ada cabang yang tepat waktu' },
      { glyph: 'clock', tone: TONE.rose, label: 'Cabang Terburuk', value: worst ? `${worst.code}, ${f1(worst.score)}%` : '-', sub: worst ? worst.name : 'Tidak ada cabang yang terlambat' },
      { glyph: 'search', tone: TONE.amber, label: 'Temuan Paling Sering', value: topCategory?.name ?? '-', sub: topCategory ? `${topCategory.count} NCR` : 'Belum ada temuan' },
      { glyph: 'calendar', tone: TONE.sage, label: 'Audit Terdekat', value: nextAudit ? nextAudit.startLabel : '-', sub: nextAudit ? `${nextAudit.code}, ${nextAudit.name}` : 'Belum ada jadwal' },
    ]
    const tw = (w3 - 10 - 2.5) / 2
    const th = (r3h - 17 - 5 - 2.5) / 2
    tiles.forEach((t, i) => {
      const tx = x0 + 5 + (i % 2) * (tw + 2.5)
      const ty = y + 16 + Math.floor(i / 2) * (th + 2.5)
      fill(doc, COL.tile)
      doc.roundedRect(tx, ty, tw, th, 2.6, 2.6, 'F')
      iconTile(doc, tx + 2.8, ty + 2.6, 6.2, t.glyph, t.tone.bg, t.tone.fg)
      font(doc, 'normal', 6.4, COL.mute)
      doc.text(fit(doc, t.label, tw - 13), tx + 10.6, ty + 6.4)
      font(doc, 'bold', 8.2, COL.ink)
      doc.text(fit(doc, t.value, tw - 6), tx + 3, ty + th - 8.4)
      font(doc, 'normal', 6.3, COL.mute)
      doc.text(fit(doc, t.sub, tw - 6), tx + 3, ty + th - 4)
    })
  }

  /* =================== HALAMAN 2: Analisis lanjutan =================== */
  doc.addPage()
  y = header('ANALISIS LANJUTAN', 'Perbandingan antar tahun, area temuan, komposisi hasil, dan temuan per tingkat', false)
  const yrsAll = allYears.length ? allYears : comparison.map((r) => r.year)
  const yc = (yr: string): RGB => hex(yearColor(yr, yrsAll))

  /* ---- Perbandingan Antar Tahun (lebar penuh) ---- */
  const cmpH = 84
  card(doc, M, y, CW, cmpH)
  cardHead(doc, M, y, CW, 'Perbandingan Antar Tahun', 'Skor kepatuhan tiap cabang, diurutkan dari skor tahun terbaru tertinggi')
  const shown = branchCompare.years
  if (comparison.length >= 2) {
    const newest = comparison[comparison.length - 1]
    const oldest = comparison[0]
    if (newest.score !== null && oldest.score !== null) {
      const diff = Math.round((newest.score - oldest.score) * 10) / 10
      const up = diff > 0
      badge(doc, M + CW - 5 - 40, y + 8, `${newest.year} vs ${oldest.year}: ${up ? '+' : ''}${String(diff).replace('.', ',')} poin`, diff > 0 ? COL.track : diff < 0 ? hex('#FFF1F2') : hex('#F1F5F9'), diff > 0 ? COL.forest : diff < 0 ? hex('#BE123C') : COL.soft, 6.6)
    }
  }
  if (branchCompare.rows.length === 0 || shown.length === 0) {
    font(doc, 'normal', 9, COL.mute)
    doc.text('Belum ada skor cabang pada tahun terpilih.', M + CW / 2, y + cmpH / 2 + 3, { align: 'center' })
  } else {
    // Legenda kapsul: tahun + rata-rata skor
    let lx = M + 5
    shown.forEach((yr) => {
      const vals = branchCompare.rows.map((r) => r.values[yr]).filter((v): v is number => typeof v === 'number')
      const avg = vals.length ? vals.reduce((n, v) => n + v, 0) / vals.length : null
      const label = avg === null ? yr : `${yr}  ${f1(avg)}%`
      font(doc, 'bold', 6.8, COL.soft)
      const w = doc.getTextWidth(label) + 9
      fill(doc, COL.tile)
      stroke(doc, COL.line)
      doc.setLineWidth(0.2).roundedRect(lx, y + 13.6, w, 5.4, 2.7, 2.7, 'FD')
      fill(doc, yc(yr))
      doc.circle(lx + 3.2, y + 16.3, 1.2, 'F')
      doc.text(label, lx + 6, y + 17.5)
      lx += w + 2
    })
    dashedLine(doc, M + CW - 5 - 30, y + 16.3, M + CW - 5 - 24, y + 16.3, COL.warm, 0.5)
    font(doc, 'normal', 6.6, COL.mute)
    doc.text(`Target ${TARGET_SCORE}%`, M + CW - 5, y + 17.4, { align: 'right' })

    const sorted = [...branchCompare.rows].sort((a, b) => {
      const k = shown[shown.length - 1]
      const av = typeof a.values[k] === 'number' ? (a.values[k] as number) : -1
      const bv = typeof b.values[k] === 'number' ? (b.values[k] as number) : -1
      return bv - av || a.code.localeCompare(b.code)
    })
    const allVals = sorted.flatMap((r) => shown.map((yr) => r.values[yr])).filter((v): v is number => typeof v === 'number')
    const yMin = allVals.length && Math.min(...allVals) < 60 ? 0 : 50
    const step = yMin === 0 ? 25 : 10
    const px = M + 16
    const pw = CW - 16 - 6
    const py = y + 23
    const ph = cmpH - 23 - 12
    const yOf = (v: number) => py + ph - ((Math.max(v, yMin) - yMin) / (100 - yMin)) * ph
    font(doc, 'normal', 6.4, COL.mute)
    for (let v = yMin; v <= 100; v += step) {
      stroke(doc, COL.line)
      doc.setLineWidth(0.15).setLineDashPattern([0.6, 1.2], 0).line(px, yOf(v), px + pw, yOf(v))
      doc.setLineDashPattern([], 0)
      doc.text(`${v}%`, px - 2, yOf(v) + 0.9, { align: 'right' })
    }
    const n = sorted.length
    const gw = pw / n
    const bw = Math.min(3.2, (gw * 0.72) / shown.length)
    const clusterW = bw * shown.length
    sorted.forEach((r, i) => {
      const cx = px + gw * i + gw / 2
      shown.forEach((yr, k) => {
        const v = r.values[yr]
        if (typeof v !== 'number') return
        const bx = cx - clusterW / 2 + k * bw
        const top = yOf(v)
        fill(doc, yc(yr))
        doc.roundedRect(bx, top, bw, py + ph - top, 0.4, 0.4, 'F')
        doc.rect(bx, py + ph - 1, bw, 1, 'F')
      })
      font(doc, 'bold', gw >= 5.2 ? 5.6 : 5, COL.soft)
      if (gw >= 5.2) doc.text(r.code, cx, py + ph + 4, { align: 'center' })
      else doc.text(r.code, cx - 0.7, py + ph + 1.6, { angle: 270 })
    })
    dashedLine(doc, px, yOf(TARGET_SCORE), px + pw, yOf(TARGET_SCORE), COL.warm, 0.35)
  }
  y += cmpH + GAP

  /* ---- Tiga blok: Area Temuan Terbanyak | Komposisi Hasil | Temuan per Tingkat ---- */
  const b3h = H - 13 - y
  {
    const x0 = M
    card(doc, x0, y, w3, b3h)
    cardHead(doc, x0, y, w3, 'Area dengan Temuan Terbanyak', '5 area dengan NCR Major dan Minor tertinggi')
    legendPill(doc, x0 + w3 - 5, y + 7, [{ label: 'Major', color: COL.rose }, { label: 'Minor', color: COL.amber }])
    const cats = [...(overall?.categories ?? [])].sort((a, b) => b.major + b.minor - (a.major + a.minor)).filter((c) => c.major + c.minor > 0).slice(0, 5)
    if (cats.length === 0) {
      font(doc, 'normal', 8.5, COL.mute)
      doc.text('Tidak ada temuan pada filter ini.', x0 + w3 / 2, y + b3h / 2, { align: 'center' })
    } else {
      const maxC = Math.max(...cats.map((c) => c.major + c.minor), 1)
      const rowH = (b3h - 18) / 5
      cats.forEach((c, i) => {
        const cy = y + 20 + i * rowH
        const tot = c.major + c.minor
        font(doc, 'normal', 7.4, COL.ink)
        doc.text(fit(doc, `${i + 1}. ${c.name}`, w3 - 24), x0 + 5, cy)
        const bwid = 10
        fill(doc, COL.mist)
        doc.roundedRect(x0 + w3 - 5 - bwid, cy - 3.6, bwid, 5, 1.4, 1.4, 'F')
        font(doc, 'bold', 7.4, COL.forest)
        doc.text(String(tot), x0 + w3 - 5 - bwid / 2, cy, { align: 'center' })
        const tw = w3 - 10
        fill(doc, COL.track)
        doc.roundedRect(x0 + 5, cy + 2, tw, 2.2, 1.1, 1.1, 'F')
        const full = (tot / maxC) * tw
        const majW = (c.major / tot) * full
        if (c.major > 0) {
          fill(doc, COL.rose)
          doc.roundedRect(x0 + 5, cy + 2, Math.max(majW, 1.6), 2.2, 1.1, 1.1, 'F')
        }
        if (c.minor > 0) {
          fill(doc, COL.amber)
          doc.roundedRect(x0 + 5 + majW, cy + 2, Math.max(full - majW, 1.6), 2.2, 1.1, 1.1, 'F')
          if (c.major > 0) {
            fill(doc, COL.rose)
            doc.rect(x0 + 5 + majW - 1.1, cy + 2, 1.1, 2.2, 'F')
          }
        }
        // Rincian ditulis kecil karena PDF tidak punya hover
        font(doc, 'normal', 5.8, COL.faint)
        doc.text(`Major ${c.major}  |  Minor ${c.minor}`, x0 + 5, cy + 7)
      })
    }
  }

  {
    const x0 = M + w3 + GAP
    card(doc, x0, y, w3, b3h)
    cardHead(doc, x0, y, w3, 'Komposisi Hasil', 'Seluruh item yang diperiksa')
    const k = overall?.kpi
    const comp = [
      { name: 'Conformity', value: k?.c ?? 0, color: COL.sage },
      { name: 'Non-Conformity', value: k?.nc ?? 0, color: COL.rose },
      { name: 'N/A', value: k?.na ?? 0, color: COL.slate },
    ]
    const total = comp.reduce((n, c) => n + c.value, 0)
    if (total === 0) {
      font(doc, 'normal', 8.5, COL.mute)
      doc.text('Belum ada data.', x0 + w3 / 2, y + b3h / 2, { align: 'center' })
    } else {
      const R = 15
      const cx = x0 + w3 / 2
      const cy = y + 17 + R + 1
      ring(doc, cx, cy, R, R * 0.7, comp, -90, 270, 2)
      font(doc, 'bold', 12, COL.ink)
      doc.text(String(total), cx, cy + 1, { align: 'center' })
      font(doc, 'bold', 6, COL.soft)
      doc.text('item', cx, cy + 4.6, { align: 'center' })
      const ry0 = cy + R + 6
      const rh = Math.min(9.5, (y + b3h - 4 - ry0) / 3)
      comp.forEach((c, i) => {
        const ry = ry0 + i * rh
        fill(doc, c.color)
        doc.circle(x0 + 6.2, ry - 0.9, 1.2, 'F')
        font(doc, 'normal', 7.4, COL.soft)
        doc.text(c.name, x0 + 9.5, ry)
        font(doc, 'bold', 7.4, COL.ink)
        const pct = `(${Math.round((c.value / total) * 100)}%)`
        font(doc, 'normal', 6.4, COL.faint)
        const pw2 = doc.getTextWidth(pct)
        doc.text(pct, x0 + w3 - 5, ry, { align: 'right' })
        font(doc, 'bold', 7.4, COL.ink)
        doc.text(String(c.value), x0 + w3 - 5 - pw2 - 1.2, ry, { align: 'right' })
        progress(doc, x0 + 5, ry + 1.6, w3 - 10, (c.value / total) * 100, c.color, undefined, 1.6)
      })
    }
  }

  {
    const x0 = M + 2 * (w3 + GAP)
    card(doc, x0, y, w3, b3h)
    cardHead(doc, x0, y, w3, 'Temuan per Tingkat', 'Major, Minor, dan Observasi tiap tahun')
    legendPill(doc, x0 + w3 - 5, y + 7, [{ label: 'Major', color: COL.rose }, { label: 'Minor', color: COL.amber }, { label: 'Observasi', color: COL.slate }])
    const withData = allComparison.filter((r) => r.audits > 0).sort((a, b) => Number(a.year) - Number(b.year)).slice(-6)
    const groups = (withData.length ? withData : [{ year: year.match(/\d{4}/)?.[0] ?? '-', major: kpi.major, minor: kpi.minor, obs: kpi.obs }]).map((r) => ({ year: r.year, vals: [r.major, r.minor, r.obs] }))
    const maxV = Math.max(...groups.flatMap((g) => g.vals), 1)
    if (groups.every((g) => g.vals.every((v) => v === 0))) {
      font(doc, 'normal', 8.5, COL.mute)
      doc.text('Belum ada temuan.', x0 + w3 / 2, y + b3h / 2, { align: 'center' })
    } else {
      const niceMax = Math.max(4, Math.ceil(maxV / 4) * 4)
      const ax = x0 + 14
      const aw = w3 - 14 - 6
      const topY = y + 24
      const baseY = y + b3h - 10
      font(doc, 'normal', 6.2, COL.mute)
      for (let g = 0; g <= 4; g++) {
        const gy = baseY - ((baseY - topY) * g) / 4
        stroke(doc, COL.line)
        doc.setLineWidth(0.15).setLineDashPattern([0.6, 1.2], 0).line(ax, gy, ax + aw, gy)
        doc.setLineDashPattern([], 0)
        doc.text(String(Math.round((niceMax * g) / 4)), ax - 2, gy + 0.9, { align: 'right' })
      }
      const slot = aw / groups.length
      const barCols = [COL.rose, COL.amber, COL.slate]
      const bw = Math.min(6, (slot * 0.72) / 3)
      groups.forEach((g, gi) => {
        const startX = ax + gi * slot + (slot - bw * 3) / 2
        g.vals.forEach((v, i) => {
          const bh = ((baseY - topY) * v) / niceMax
          const bx = startX + i * bw
          if (bh > 0) {
            fill(doc, barCols[i])
            doc.roundedRect(bx, baseY - bh, bw, bh, 0.4, 0.4, 'F')
            doc.rect(bx, baseY - Math.min(bh, 1.2), bw, Math.min(bh, 1.2), 'F')
          }
          font(doc, 'bold', 6.4, COL.forest)
          doc.text(String(v), bx + bw / 2, baseY - bh - 1.4, { align: 'center' })
        })
        font(doc, 'bold', 7.2, COL.soft)
        doc.text(g.year, ax + gi * slot + slot / 2, baseY + 5, { align: 'center' })
      })
    }
  }

  /* =================== HALAMAN 3+: tabel cabang =================== */
  doc.addPage()
  const startY = header('HASIL AUDIT PER CABANG', `Urut dari skor terendah. Garis hitam pada bilah = target ${TARGET_SCORE}%.`, false)
  const sorted = [...rows].sort((a, b) => a.score - b.score)
  autoTable(doc, {
    startY,
    margin: { left: M, right: M, top: 26, bottom: 14 },
    head: [['No', 'Cabang', 'Status', 'C', 'NC', 'N/A', 'Skor', 'Pencapaian terhadap target']],
    body: sorted.length
      ? sorted.map((r, i) => [String(i + 1), `${r.code} - ${r.name}`, r.statusText, String(r.c), String(r.nc), String(r.na), `${f1(r.score)}%`, ''])
      : [[{ content: 'Tidak ada cabang pada filter ini.', colSpan: 8, styles: { halign: 'center', textColor: COL.mute } }]],
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 7.8, cellPadding: { top: 2.1, bottom: 2.1, left: 2.4, right: 2.4 }, lineColor: COL.line, lineWidth: 0, textColor: COL.ink, valign: 'middle' },
    headStyles: { fillColor: COL.primary, textColor: COL.white, fontStyle: 'bold', halign: 'center', fontSize: 7.6 },
    alternateRowStyles: { fillColor: COL.tile },
    columnStyles: {
      0: { halign: 'center', cellWidth: 11, textColor: COL.mute },
      1: { cellWidth: 82 },
      2: { cellWidth: 44, textColor: COL.soft, fontSize: 7.2 },
      3: { halign: 'center', cellWidth: 12, textColor: COL.primary, fontStyle: 'bold' },
      4: { halign: 'center', cellWidth: 12, textColor: COL.roseDark, fontStyle: 'bold' },
      5: { halign: 'center', cellWidth: 12, textColor: COL.mute },
      6: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
      7: { cellWidth: 'auto' },
    },
    didParseCell: (h) => {
      if (h.section === 'body' && h.column.index === 6 && sorted[h.row.index]) h.cell.styles.textColor = scoreColor(sorted[h.row.index].score)
    },
    didDrawCell: (h) => {
      if (h.section === 'body') {
        // garis tipis pemisah antar baris
        stroke(doc, COL.line)
        doc.setLineWidth(0.15).line(h.cell.x, h.cell.y + h.cell.height, h.cell.x + h.cell.width, h.cell.y + h.cell.height)
      }
      if (h.section !== 'body' || h.column.index !== 7 || !sorted[h.row.index]) return
      const r = sorted[h.row.index]
      progress(doc, h.cell.x + 3, h.cell.y + h.cell.height / 2 - 1.1, h.cell.width - 6, r.score, scoreColor(r.score), TARGET_SCORE)
    },
    // Halaman lanjutan tabel tetap berkop agar konsisten dengan halaman lain
    didDrawPage: (h) => {
      if (h.pageNumber > 1) header('HASIL AUDIT PER CABANG', 'Lanjutan', false)
    },
  })

  /* =================== Footer semua halaman =================== */
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    stroke(doc, COL.line)
    doc.setLineWidth(0.2).line(M, H - 10, W - M, H - 10)
    font(doc, 'normal', 7, COL.mute)
    doc.text(`Dashboard Kepatuhan Audit ${yearTitle} - Safety, Security & Quality Assurance`, M, H - 6)
    doc.text(`Halaman ${i} dari ${pages}`, W - M, H - 6, { align: 'right' })
  }

  doc.save(`Dashboard-Kepatuhan-${year.replace(/[^0-9A-Za-z]+/g, '-')}.pdf`)
}
