import type { Finding, Photo, Station } from '@/lib/audit-data'

/** Foto bukti sebuah temuan, dibentuk dari data temuan. */
export function findingPhoto(station: Station, f: Finding): Photo {
  return {
    id: f.id,
    station: station.code,
    year: station.year,
    itemId: f.itemId,
    result: 'NC',
    severity: f.severity,
    findingStatus: f.status,
    note: f.description,
    auditor: station.auditors[0] ?? '-',
    date: station.auditDate ? `${station.auditDate}` : '-',
    src: f.photo,
  }
}
