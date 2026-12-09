/** Warna tetap per tahun: tahun terbaru hijau tua, lalu amber dan biru slate, tiga warna berbeda tegas namun lembut. */
export const YEAR_PALETTE = ['#3F7A38', '#E3A94B', '#5B80A8', '#B9788A', '#7C6FAE', '#4C9A8E', '#8A8F98', '#B5835A']

export function yearColor(year: string, allYears: string[]): string {
  const sorted = [...allYears].sort((a, b) => Number(b) - Number(a))
  const i = sorted.indexOf(year)
  return YEAR_PALETTE[(i < 0 ? 0 : i) % YEAR_PALETTE.length]
}
