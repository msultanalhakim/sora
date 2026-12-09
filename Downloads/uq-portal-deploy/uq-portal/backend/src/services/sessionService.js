/** Hitung ulang seluruh metrik sesi dari audit_item_results (dipanggil di dalam transaksi). */
async function recalculateSessionMetrics(conn, sessionId) {
  const [[m]] = await conn.query(
    `SELECT
       COALESCE(SUM(result_status = 'C'), 0) AS total_c,
       COALESCE(SUM(result_status = 'NC'), 0) AS total_nc,
       COALESCE(SUM(result_status = 'NA'), 0) AS total_na,
       COALESCE(SUM(result_status = 'NC' AND severity = 'MAJOR'), 0) AS major_count,
       COALESCE(SUM(result_status = 'NC' AND severity = 'MINOR'), 0) AS minor_count,
       COALESCE(SUM(result_status = 'NC' AND severity = 'OBSERVATION'), 0) AS observation_count,
       COALESCE(SUM(result_status = 'NC' AND review_status = 'ACCEPTED'), 0) AS nc_resolved,
       COALESCE(SUM(result_status = 'NC' AND review_status = 'REJECTED' AND followup_status <> 'COMPLETED'), 0) AS nc_rejected,
       MIN(CASE WHEN result_status = 'NC' AND followup_status <> 'COMPLETED' THEN due_date END) AS nearest_due_date
     FROM audit_item_results
     WHERE audit_session_id = ?`,
    [sessionId]
  );

  const c = Number(m.total_c);
  const nc = Number(m.total_nc);
  const score = c + nc > 0 ? Math.round((c / (c + nc)) * 10000) / 100 : 0;

  await conn.query(
    `UPDATE audit_sessions
        SET total_c = ?, total_nc = ?, total_na = ?,
            major_count = ?, minor_count = ?, observation_count = ?,
            nc_resolved_count = ?, revision_requested = ?, compliance_score = ?, nearest_due_date = ?
      WHERE id = ?`,
    [c, nc, Number(m.total_na), Number(m.major_count), Number(m.minor_count),
     Number(m.observation_count), Number(m.nc_resolved), Number(m.nc_rejected) > 0, score, m.nearest_due_date, sessionId]
  );
}

module.exports = { recalculateSessionMetrics };
