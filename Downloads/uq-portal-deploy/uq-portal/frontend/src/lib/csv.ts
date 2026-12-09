/** Unduh baris data sebagai berkas CSV (UTF-8 dengan BOM agar Excel membaca aksara dengan benar). Murni sisi klien. */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    let t = v === null || v === undefined ? '' : String(v)
    // Cegah sel dibaca sebagai rumus di Excel
    if (typeof v === 'string' && /^[=+\-@]/.test(t)) t = `'${t}`
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const csv = `\uFEFF${rows.map((r) => r.map(esc).join(',')).join('\r\n')}`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
