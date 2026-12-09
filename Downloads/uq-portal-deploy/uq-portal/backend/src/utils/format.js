const toDate = (v) => (v ? new Date(v) : null);
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const fmtDay = (v) => {
  const d = toDate(v);
  return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : null;
};

/** Tanggal lokal format YYYY-MM-DD (aman untuk diurutkan sebagai teks). */
const isoDay = (v) => {
  const d = toDate(v);
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const daysUntil = (v) => Math.round((dayStart(toDate(v)) - dayStart(new Date())) / 864e5);

/** Label tenggat: "12 hari lagi (21/11/2026)" atau "Terlambat 3 hari (21/11/2026)". */
const fmtDue = (v) => {
  const n = daysUntil(v);
  return n >= 0 ? `${n} hari lagi (${fmtDay(v)})` : `Terlambat ${-n} hari (${fmtDay(v)})`;
};

const FINDING_STATUS = { OPEN: 'Open', IN_PROCESS: 'In Process', CLOSED: 'Closed' };

module.exports = { fmtDay, fmtDue, isoDay, daysUntil, FINDING_STATUS };
