import { statusLabel, type ChecklistCategory, type Finding, type ItemResult, type Station } from './audit-data'

/** Logo utama; bila belum ada, dipakai logo lama sebagai cadangan. */
const LOGO_CANDIDATES = ['/gapura-angkasa.png', '/gapura-airport.png', '/logo-gapura.png']

export async function loadLogo(): Promise<{ data: string; w: number; h: number } | null> {
  for (const src of LOGO_CANDIDATES) {
    try {
      const res = await fetch(src)
      if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) continue
      const blob = await res.blob()
      const data = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader()
        fr.onload = () => resolve(String(fr.result))
        fr.onerror = reject
        fr.readAsDataURL(blob)
      })
      const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
        img.onerror = reject
        img.src = data
      })
      return { data, ...dims }
    } catch {
      /* coba kandidat berikutnya */
    }
  }
  return null
}

type RGB = [number, number, number]
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const C = {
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
  rose: hex('#E11D48'),
  roseSoft: hex('#FFF1F2'),
  amber: hex('#B45309'),
  amberSoft: hex('#FFFBEB'),
  blue: hex('#3B6FBE'),
  blueSoft: hex('#EFF6FF'),
  slate: hex('#64748B'),
  white: [255, 255, 255] as RGB,
}
const scoreColor = (v: number): RGB => (v >= 90 ? C.primary : v >= 75 ? C.amber : C.rose)

export interface AuditPdfInput {
  station: Station
  results: ItemResult[]
  checklist: ChecklistCategory[]
  findings: Finding[]
}

const SEV_LABEL: Record<string, string> = { MAJOR: 'Major', MINOR: 'Minor', OBSERVATION: 'Observasi' }
const SEV_TONE: Record<string, { fg: RGB; bg: RGB }> = {
  MAJOR: { fg: C.rose, bg: C.roseSoft },
  MINOR: { fg: C.amber, bg: C.amberSoft },
  OBSERVATION: { fg: C.blue, bg: C.blueSoft },
}

/** Tanggal "13 Nov 2026" dari ISO (YYYY-MM-DD). */
function shortDate(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '-'
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Rentang tanggal audit; satu hari bila tanggal selesai kosong atau sama. */
function dateRange(start?: string | null, end?: string | null): string {
  const a = shortDate(start)
  if (!end || end === start) return a
  return `${a} - ${shortDate(end)}`
}

/** Buang nomor depan ("1.2.3 ") dan rapikan spasi; butir romawi yang tertulis satu baris dipecah per baris. */
function cleanTitle(t: string): string {
  let text = t.replace(/^\s*\d+(\.\d+)*\.?\s+/, '').replace(/[ \t]+/g, ' ').trim()
  if (!text.includes('\n') && /\si\.\s/.test(text) && /\sii\.\s/.test(text)) text = text.replace(/\s+(?=(?:x?(?:ix|iv|v?i{1,3}))\.\s)/gi, '\n')
  return text
}

type Doc = InstanceType<typeof import('jspdf').jsPDF>
const fill = (d: Doc, c: RGB) => d.setFillColor(c[0], c[1], c[2])
const stroke = (d: Doc, c: RGB) => d.setDrawColor(c[0], c[1], c[2])
const ink = (d: Doc, c: RGB) => d.setTextColor(c[0], c[1], c[2])
const font = (d: Doc, weight: 'normal' | 'bold', size: number, c: RGB) => {
  d.setFont('helvetica', weight).setFontSize(size)
  ink(d, c)
}
function fit(d: Doc, text: string, w: number): string {
  if (d.getTextWidth(text) <= w) return text
  let s = text
  while (s.length > 1 && d.getTextWidth(`${s}...`) > w) s = s.slice(0, -1)
  return `${s.trimEnd()}...`
}

/** Tanda jawaban yang digambar (bukan huruf X): centang hijau, silang merah, strip abu-abu. */
function drawMark(d: Doc, kind: 'C' | 'NC' | 'NA', cx: number, cy: number) {
  d.setLineCap('round')
  if (kind === 'C') {
    stroke(d, C.primary)
    d.setLineWidth(0.55).line(cx - 1.4, cy + 0.1, cx - 0.4, cy + 1.2).line(cx - 0.4, cy + 1.2, cx + 1.6, cy - 1.3)
  } else if (kind === 'NC') {
    stroke(d, C.rose)
    d.setLineWidth(0.55).line(cx - 1.2, cy - 1.2, cx + 1.2, cy + 1.2).line(cx + 1.2, cy - 1.2, cx - 1.2, cy + 1.2)
  } else {
    stroke(d, C.slate)
    d.setLineWidth(0.55).line(cx - 1.3, cy, cx + 1.3, cy)
  }
  d.setLineCap('butt')
}

/**
 * PDF hasil audit berbentuk CEKLIS: seluruh item pemeriksaan per kategori dengan kolom C / NC / NA,
 * tingkat temuan, dan keterangan ringkas.
 *
 * Struktur ceklis tidak seragam: sebagian sub-list (1.1) punya child-list (1.1.1) dan sebagian tidak.
 *  - Sub-list BERISI child-list  -> pita judul kelompok (tidak dijawab), child-list menjorok di bawahnya.
 *  - Sub-list TANPA child-list   -> pertanyaan utuh: satu baris yang dijawab langsung, tanpa pita kosong,
 *                                   rata kiri sehingga sejajar dengan pita kelompok.
 * Dengan begitu tidak ada baris judul yang menggantung tanpa isi, dan tidak ada pertanyaan yang hilang.
 */
export async function exportAuditPdf({ station, results, checklist }: AuditPdfInput) {
  const [{ jsPDF }, autoTableModule, logo] = await Promise.all([import('jspdf'), import('jspdf-autotable'), loadLogo()])
  const m = autoTableModule as unknown as Record<string, unknown>
  const autoTable = ((m.autoTable as unknown) ?? (typeof m.default === 'function' ? m.default : (m.default as Record<string, unknown>)?.default)) as typeof import('jspdf-autotable').default

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 12
  const CW = W - 2 * M
  const resultById = new Map(results.map((r) => [r.itemId, r]))
  const printed = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })

  // ---- ringkasan jumlah
  const count = { C: 0, NC: 0, NA: 0, none: 0, major: 0, minor: 0, obs: 0 }
  const perCat = new Map<number, { total: number; answered: number; nc: number }>()
  checklist.forEach((c) => {
    const agg = { total: 0, answered: 0, nc: 0 }
    c.items.forEach((i) => {
      agg.total++
      const r = resultById.get(i.id)
      if (!r || !r.status) count.none++
      else {
        agg.answered++
        count[r.status]++
        if (r.status === 'NC') {
          agg.nc++
          if (r.severity === 'MAJOR') count.major++
          else if (r.severity === 'MINOR') count.minor++
          else count.obs++
        }
      }
    })
    perCat.set(c.id, agg)
  })
  const answeredTotal = count.C + count.NC + count.NA
  const total = answeredTotal + count.none

  /* ---------- Kop ---------- */
  fill(doc, C.mist)
  doc.rect(0, 0, W, 24, 'F')
  fill(doc, C.sage)
  doc.rect(0, 24, W, 0.8, 'F')
  let tx = M
  if (logo) {
    const h = 12
    const w = Math.min((logo.w / logo.h) * h, 42)
    doc.addImage(logo.data, 'PNG', M, 6, w, w / (logo.w / logo.h))
    tx = M + w + 6
  }
  font(doc, 'bold', 14, C.forest)
  doc.text('CEKLIS HASIL AUDIT', tx, 11.5)
  font(doc, 'normal', 8, C.soft)
  doc.text('Safety, Security & Quality Assurance - PT Gapura Angkasa', tx, 17)
  font(doc, 'bold', 10.5, C.primary)
  doc.text(`Tahun ${station.year}`, W - M, 11.5, { align: 'right' })
  font(doc, 'normal', 7.6, C.soft)
  doc.text(`Dicetak ${printed}`, W - M, 17, { align: 'right' })

  /* ---------- Kartu identitas + skor ---------- */
  let y = 31
  const infoH = 25
  fill(doc, C.white)
  stroke(doc, C.line)
  doc.setLineWidth(0.25).roundedRect(M, y, CW, infoH, 2.6, 2.6, 'FD')
  const scoreW = 40
  const leftW = CW - scoreW - 4
  const info: [string, string][] = [
    ['CABANG', `${station.code} - ${station.name}`],
    ['TANGGAL AUDIT', dateRange(station.auditDateIso, station.auditEndDateIso)],
    ['AUDITOR', station.auditors.join(', ') || '-'],
    ['STATUS', statusLabel(station)],
  ]
  info.forEach(([k, v], i) => {
    const col = i % 2
    const row = Math.floor(i / 2)
    const colW = leftW / 2 - 3
    const x = M + 5 + col * (leftW / 2 + 1)
    const yy = y + 7 + row * 10.5
    font(doc, 'bold', 6, C.mute)
    doc.text(k, x, yy)
    font(doc, 'bold', 8.6, C.ink)
    doc.text(fit(doc, v, colW), x, yy + 4.4)
  })
  // pemisah + blok skor
  stroke(doc, C.line)
  doc.setLineWidth(0.25).line(M + CW - scoreW - 2, y + 4, M + CW - scoreW - 2, y + infoH - 4)
  const sx = M + CW - scoreW / 2 - 2
  font(doc, 'bold', 6, C.mute)
  doc.text('SKOR KEPATUHAN', sx, y + 7.2, { align: 'center' })
  const score = station.score
  font(doc, 'bold', 19, score === null ? C.mute : scoreColor(score))
  doc.text(score === null ? '-' : `${score.toFixed(1).replace('.', ',')}%`, sx, y + 16.6, { align: 'center' })
  fill(doc, C.track)
  doc.roundedRect(sx - 14, y + 19.2, 28, 1.8, 0.9, 0.9, 'F')
  if (score !== null) {
    fill(doc, scoreColor(score))
    doc.roundedRect(sx - 14, y + 19.2, Math.max(1.8, (28 * Math.min(score, 100)) / 100), 1.8, 0.9, 0.9, 'F')
  }
  y += infoH + 4

  /* ---------- 4 kartu ringkasan C / NC / NA / belum dijawab ---------- */
  const gap = 3
  const cw = (CW - gap * 3) / 4
  const tiles: { label: string; value: string; color: RGB; sub?: string }[] = [
    { label: 'Conformity (C)', value: String(count.C), color: C.primary, sub: total ? `${Math.round((count.C / total) * 100)}% dari ${total} item` : undefined },
    { label: 'Non-Conformity (NC)', value: String(count.NC), color: C.rose, sub: `Major ${count.major}  |  Minor ${count.minor}  |  Obs ${count.obs}` },
    { label: 'Tidak Berlaku (NA)', value: String(count.NA), color: C.slate, sub: total ? `${Math.round((count.NA / total) * 100)}% dari ${total} item` : undefined },
    { label: 'Belum Dijawab', value: String(count.none), color: C.mute, sub: count.none === 0 ? 'Semua item terisi' : `${answeredTotal} dari ${total} terisi` },
  ]
  tiles.forEach((t, i) => {
    const x = M + i * (cw + gap)
    fill(doc, C.tile)
    stroke(doc, C.line)
    doc.setLineWidth(0.2).roundedRect(x, y, cw, 17, 2.4, 2.4, 'FD')
    fill(doc, t.color)
    doc.roundedRect(x + 0.1, y + 3.5, 1, 10, 0.5, 0.5, 'F')
    font(doc, 'bold', 6, C.mute)
    doc.text(fit(doc, t.label.toUpperCase(), cw - 8), x + 4, y + 5)
    font(doc, 'bold', 13, t.color)
    doc.text(t.value, x + 4, y + 11.4)
    if (t.sub) {
      font(doc, 'normal', 6, C.mute)
      doc.text(fit(doc, t.sub, cw - 8), x + 4, y + 15)
    }
  })
  y += 17 + 4

  /* ---------- Legenda ---------- */
  let lx = M
  font(doc, 'normal', 7, C.soft)
  const legendMarks: [string, 'C' | 'NC' | 'NA'][] = [['Conformity', 'C'], ['Non-Conformity', 'NC'], ['Tidak berlaku', 'NA']]
  legendMarks.forEach(([label, kind]) => {
    drawMark(doc, kind, lx + 1.6, y - 1)
    font(doc, 'normal', 7, C.soft)
    doc.text(label, lx + 4.4, y)
    lx += 4.4 + doc.getTextWidth(label) + 5
  })
  ;(['MAJOR', 'MINOR', 'OBSERVATION'] as const).forEach((k) => {
    fill(doc, SEV_TONE[k].bg)
    stroke(doc, SEV_TONE[k].fg)
    doc.setLineWidth(0.25).roundedRect(lx, y - 3, 4.6, 3.6, 0.8, 0.8, 'FD')
    font(doc, 'normal', 7, C.soft)
    doc.text(SEV_LABEL[k], lx + 6.4, y)
    lx += 6.4 + doc.getTextWidth(SEV_LABEL[k]) + 5
  })
  y += 4

  /* ---------- Tabel ceklis per kategori ---------- */
  type Cell = string | { content: string; colSpan?: number; styles?: Record<string, unknown> }
  const body: Cell[][] = []
  // Metadata per baris (indeks baris tabel -> info) untuk pewarnaan dan gambar tanda
  const meta = new Map<number, { status?: 'C' | 'NC' | 'NA' | null; severity?: string | null; child?: boolean; header?: boolean }>()
  checklist.forEach((cat, ci) => {
    if (cat.items.length === 0) return
    const agg = perCat.get(cat.id) ?? { total: 0, answered: 0, nc: 0 }
    meta.set(body.length, { header: true })
    body.push([
      {
        content: `${ci + 1}.  ${cat.title.toUpperCase()}`,
        colSpan: 3,
        styles: { fillColor: C.primary, textColor: C.white, fontStyle: 'bold', fontSize: 8.4, cellPadding: { top: 2.6, bottom: 2.6, left: 3, right: 2 } },
      },
      {
        content: `${agg.answered}/${agg.total} terisi${agg.nc ? `  |  ${agg.nc} NC` : ''}`,
        styles: { fillColor: C.primary, textColor: [226, 238, 222], fontStyle: 'normal', fontSize: 7, halign: 'right', cellPadding: { top: 2.6, bottom: 2.6, left: 2, right: 3 } },
      },
    ])
    let lastGroup = ''
    cat.items.forEach((it) => {
      if (it.groupId && it.groupId !== lastGroup) {
        lastGroup = it.groupId
        meta.set(body.length, { header: true })
        body.push([
          { content: it.groupCode ?? '', styles: { fillColor: C.track, textColor: C.forest, fontStyle: 'bold', halign: 'center' } },
          {
            content: `${cleanTitle(it.groupTitle ?? '')}${it.groupRef ? `\nRef: ${it.groupRef}` : ''}`,
            colSpan: 3,
            styles: { fillColor: C.track, textColor: C.forest, fontStyle: 'bold' },
          },
        ])
      } else if (!it.groupId) lastGroup = ''
      const child = Boolean(it.groupId)
      const r = resultById.get(it.id)
      const notes: string[] = []
      if (r?.status === 'NC') {
        if (r.notes) notes.push(r.notes.trim())
        if (r.reference) notes.push(`Ref. ketidaksesuaian: ${r.reference}`)
        if (r.dueDate) notes.push(`Tenggat: ${r.dueDate}`)
      } else if (r?.status === 'NA' && r.notes) notes.push(r.notes.trim())
      const sevLabel = r?.status === 'NC' ? (SEV_LABEL[r.severity ?? ''] ?? 'Observasi') : ''
      meta.set(body.length, { status: r?.status ?? null, severity: r?.status === 'NC' ? (r.severity ?? 'OBSERVATION') : null, child })
      const title = cleanTitle(it.title)
      body.push([
        { content: it.code ?? '', styles: { halign: 'center', textColor: C.mute, fontStyle: child ? 'normal' : 'bold' } },
        // Child-list menjorok (spasi di depan); pertanyaan utuh rata kiri
        `${child ? '   ' : ''}${title}${it.ref && !child ? `\nRef: ${it.ref}` : ''}`,
        '',
        [sevLabel ? sevLabel.toUpperCase() : '', ...notes].filter(Boolean).join('\n'),
      ])
    })
  })

  // Empat kolom: No | Item | tiga kotak jawaban C/NC/NA (satu kolom, digambar manual) | Keterangan
  const sevOf = (row: number) => meta.get(row)?.severity ?? null
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M, top: 16, bottom: 16 },
    head: [['No', 'Item Pemeriksaan', 'C / NC / NA', 'Keterangan']],
    body: body as never,
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 7.8, cellPadding: { top: 2, bottom: 2, left: 2.2, right: 2.2 }, lineColor: C.line, lineWidth: 0, textColor: C.ink, valign: 'middle', overflow: 'linebreak' },
    headStyles: { fillColor: C.forest, textColor: C.white, fontStyle: 'bold', halign: 'center', fontSize: 7.4 },
    columnStyles: {
      0: { cellWidth: 13, halign: 'center' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 27, halign: 'center' },
      3: { cellWidth: 56, fontSize: 7, textColor: C.soft },
    },
    didParseCell: (d) => {
      if (d.section !== 'body') return
      const mt = meta.get(d.row.index)
      if (!mt || mt.header) return
      const sev = sevOf(d.row.index)
      if (sev) {
        d.cell.styles.fillColor = SEV_TONE[sev].bg
        if (d.column.index === 3) d.cell.styles.textColor = C.soft
      }
    },
    didDrawCell: (d) => {
      if (d.section !== 'body') return
      const mt = meta.get(d.row.index)
      const x = d.cell.x
      const yy = d.cell.y
      const h = d.cell.height
      // garis pemisah halus antar baris
      stroke(doc, C.line)
      doc.setLineWidth(0.15).line(x, yy + h, x + d.cell.width, yy + h)
      if (!mt || mt.header) return
      // pita aksen tingkat temuan di tepi kiri
      if (d.column.index === 0 && mt.severity) {
        fill(doc, SEV_TONE[mt.severity].fg)
        doc.rect(x, yy, 0.9, h, 'F')
      }
      // tiga kotak jawaban C | NC | NA
      if (d.column.index === 2) {
        const slot = d.cell.width / 3
        const cy = yy + h / 2
        const kinds: ('C' | 'NC' | 'NA')[] = ['C', 'NC', 'NA']
        kinds.forEach((k, i) => {
          const cx = x + slot * i + slot / 2
          if (mt.status === k) {
            fill(doc, k === 'C' ? C.track : k === 'NC' ? hex('#FFE4E6') : hex('#E2E8F0'))
            doc.circle(cx, cy, 2.5, 'F')
            drawMark(doc, k, cx, cy)
          } else {
            stroke(doc, hex('#D5DDD2'))
            doc.setLineWidth(0.2).circle(cx, cy, 2.5, 'S')
          }
        })
      }
    },
    didDrawPage: (d) => {
      if (d.pageNumber > 1) {
        font(doc, 'bold', 7.5, C.forest)
        doc.text('CEKLIS HASIL AUDIT', M, 9)
        font(doc, 'normal', 7.5, C.mute)
        doc.text(`${station.code} - ${station.name}  |  Tahun ${station.year}`, W - M, 9, { align: 'right' })
        fill(doc, C.sage)
        doc.rect(M, 11, CW, 0.5, 'F')
      }
    },
  })

  /* ---------- Tanda tangan ---------- */
  const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y
  let sy = last + 10
  if (sy + 36 > H - 16) {
    doc.addPage()
    sy = 24
  }
  const colW = (CW - 8) / 2
  ;['Auditor', 'Auditee'].forEach((role, i) => {
    const x = M + i * (colW + 8)
    fill(doc, C.tile)
    stroke(doc, C.line)
    doc.setLineWidth(0.2).roundedRect(x, sy, colW, 34, 2.4, 2.4, 'FD')
    font(doc, 'bold', 8.4, C.forest)
    doc.text(role, x + colW / 2, sy + 6.5, { align: 'center' })
    stroke(doc, hex('#9AA79A'))
    doc.setLineWidth(0.25).line(x + 12, sy + 26, x + colW - 12, sy + 26)
    font(doc, 'normal', 7, C.mute)
    doc.text('Nama & tanda tangan', x + colW / 2, sy + 30.2, { align: 'center' })
  })

  /* ---------- Footer & nomor halaman ---------- */
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    stroke(doc, C.line)
    doc.setLineWidth(0.2).line(M, H - 11, W - M, H - 11)
    font(doc, 'normal', 7, C.mute)
    doc.text(`Ceklis Audit ${station.code} - ${station.year}`, M, H - 7)
    doc.text(`Halaman ${p} dari ${pages}`, W - M, H - 7, { align: 'right' })
  }
  doc.save(`Ceklis-Audit-${station.code}-${station.year}.pdf`)
}
