/** Export & impor Excel untuk Struktur Ceklis (Section > Judul > Rincian Pertanyaan + Referensi). */
export interface ChecklistRow {
  section: string
  title: string
  detail: string
  reference: string
}

const HEADERS = ['Section', 'Judul', 'Rincian Pertanyaan', 'Referensi'] as const

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
/** Seperti norm, tetapi mempertahankan baris baru (butir a., b. di dalam satu rincian); spasi berlebih per baris dirapikan. */
const normMulti = (v: unknown) =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')

interface ExportCategory {
  name: string
  items: { id: number; parentId: number | null; questionText: string; reference: string }[]
}

/** Export struktur ceklis saat ini ke .xlsx dengan kolom yang sama seperti format impor (bisa diimpor kembali). */
export async function exportChecklistExcel(categories: ExportCategory[]) {
  const XLSX = await import('xlsx')
  const aoa: string[][] = [[...HEADERS]]
  categories.forEach((cat) => {
    cat.items
      .filter((i) => i.parentId === null)
      .forEach((title) => {
        const kids = cat.items.filter((i) => i.parentId === title.id)
        if (kids.length === 0) aoa.push([cat.name, title.questionText, '', title.reference ?? ''])
        kids.forEach((k) => aoa.push([cat.name, title.questionText, k.questionText, k.reference ?? '']))
      })
  })
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 30 }, { wch: 70 }, { wch: 70 }, { wch: 14 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Ceklis')
  XLSX.writeFile(wb, `struktur-ceklis-${new Date().toISOString().slice(0, 10)}.xlsx`)
}

/** Baca & validasi file .xlsx unggahan. Melempar Error berpesan jelas bila format tidak sesuai. */
export async function parseChecklistFile(file: File): Promise<ChecklistRow[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('File harus berformat .xlsx')
  if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran file maksimal 5 MB')
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  const sheet = wb.Sheets['Ceklis'] ?? wb.Sheets[wb.SheetNames[0]]
  if (!sheet) throw new Error('File tidak memiliki sheet')
  const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: false })
  if (data.length === 0) throw new Error('File kosong')
  const head = (data[0] ?? []).map((h) => norm(h).toLowerCase())
  const idx = HEADERS.map((h) => head.indexOf(h.toLowerCase()))
  if (idx.some((i) => i < 0)) throw new Error(`Header kolom tidak sesuai. Gunakan kolom: ${HEADERS.join(', ')}. Unduh format Excel untuk contohnya.`)
  const rows: ChecklistRow[] = []
  const problems: string[] = []
  data.slice(1).forEach((r, i) => {
    const line = i + 2
    const row = { section: norm(r[idx[0]]), title: normMulti(r[idx[1]]), detail: normMulti(r[idx[2]]), reference: norm(r[idx[3]]) }
    if (!row.section && !row.title && !row.detail && !row.reference) return
    if (!row.section) problems.push(`Baris ${line}: Section kosong`)
    else if (row.section.length > 150) problems.push(`Baris ${line}: Section lebih dari 150 karakter`)
    if (!row.title) problems.push(`Baris ${line}: Judul kosong`)
    if (row.reference.length > 100) problems.push(`Baris ${line}: Referensi lebih dari 100 karakter`)
    rows.push(row)
  })
  if (problems.length) throw new Error(problems.slice(0, 6).join('; ') + (problems.length > 6 ? ` (+${problems.length - 6} masalah lain)` : ''))
  if (rows.length === 0) throw new Error('Tidak ada baris data pada file')
  if (rows.length > 3000) throw new Error('Maksimal 3000 baris per impor')
  return rows
}
