#!/usr/bin/env python3
"""Bangun SQL data audit riil dari Rekap_NCR_2024-2026.xlsx.
Usage: build_seed.py <rekap.xlsx> <items.tsv> <branches.tsv> <out.sql> <report.json>
items.tsv: id, category_id, parent_id, item_level, audit_scope, is_active, question_text(escaped \\n)
branches.tsv: id, branch_code
"""
import sys, json, re, math, datetime as dt, collections
import openpyxl

xlsx, items_tsv, br_tsv, out_sql, out_rep = sys.argv[1:6]
TODAY = dt.date(2026, 11, 23)
FILL_CONFORMING = True   # butir yang tidak tercantum di rekap NCR dianggap Conform pada audit yang sudah dilaksanakan

# ---------- master dari DB ----------
branches = {}
for ln in open(br_tsv, encoding='utf8'):
    i, c = ln.rstrip('\n').split('\t'); branches[c] = int(i)
items = {}
for ln in open(items_tsv, encoding='utf8'):
    p = ln.rstrip('\n').split('\t')
    items[int(p[0])] = dict(id=int(p[0]), cat=int(p[1]), parent=None if p[2] == 'NULL' else int(p[2]), level=int(p[3]),
                            scope=p[4], active=p[5] == '1', text=p[6].replace('\\n', '\n'))
kids = collections.defaultdict(list)
for it in items.values():
    if it['parent']: kids[it['parent']].append(it['id'])
def is_leaf(it):
    if not it['active']: return False
    if it['parent'] is not None:
        return items[it['parent']]['active']
    return not any(items[k]['active'] for k in kids[it['id']])
leaves = [it for it in items.values() if is_leaf(it) and it['scope'] == 'UMUM'
          and (it['parent'] is None or items[it['parent']]['scope'] == 'UMUM')]
leaf_ids = [it['id'] for it in leaves]

# ---------- pemetaan teks ----------
STOP = set('''cabang harus memiliki prosedur untuk yang dan atau dengan di ke dari pada dalam sesuai adalah ini itu telah belum tidak
sebagai oleh agar serta bahwa jika apabila setiap semua dapat akan ada saat hasil ditemukan temuan berdasarkan melakukan terdapat
the of to and a for in is'''.split())
def tok(s):
    return [w for w in re.findall(r'[a-z0-9]+', s.lower()) if len(w) > 2 and w not in STOP]
def itext(it):
    t = items[it['parent']]['text'] + ' ' if it['parent'] else ''
    return t + it['text']
docs = {it['id']: tok(itext(it)) for it in leaves}
df = collections.Counter(w for d in docs.values() for w in set(d))
N = len(docs)
idf = {w: math.log((N + 1) / (c + 1)) + 1 for w, c in df.items()}
def vec(ws):
    tf = collections.Counter(ws); v = {w: (1 + math.log(c)) * idf.get(w, 1.0) for w, c in tf.items()}
    n = math.sqrt(sum(x * x for x in v.values())) or 1; return {w: x / n for w, x in v.items()}
dvec = {i: vec(d) for i, d in docs.items()}
def cos(a, b): return sum(x * b.get(w, 0) for w, x in a.items())

CAT = {'Organization & Management': 1, 'Safety Management System': 2, 'Ground Operation Training Program': 3, 'Load Control': 4,
       'Ramp Handling': 5, 'Passenger Handling': 6, 'Baggage Handling': 7, 'GSE Maintenance': 8, 'Cargo & Mail Handling': 9}
AREA_CATS = {
    'Orgs, Dok, Quality': [1], 'HSE': [2, 5], 'Safety': [2], 'Training & Qualification': [3], 'GSE Maintenance': [8],
    'GSE Operations': [5, 8], 'Airside Operations': [5, 4], 'Landside Operations': [6, 7], 'Security': [6, 7, 9, 5], 'Facility': [8, 5],
}
CARGO = re.compile(r'\b(cargo|kargo|gudang|warehouse|awb|uld|dg|dangerous)\b', re.I)

def pick(desc, area, cat_label, used):
    q = vec(tok(f'{desc} {area} {cat_label}'))
    pref = set(AREA_CATS.get(area, []))
    if CARGO.search(desc or ''): pref.add(9)
    best = None
    for it in leaves:
        if it['id'] in used: continue
        s = cos(q, dvec[it['id']]) + (0.12 if it['cat'] in pref else 0)
        if best is None or s > best[0]: best = (s, it['id'])
    return best

# ---------- baca Excel ----------
def d(v):
    if v is None or v == '' or v == '-': return None
    if isinstance(v, dt.datetime): return v.date()
    if isinstance(v, dt.date): return v
    if isinstance(v, str):
        try: return dt.datetime.strptime(v.strip()[:10], '%Y-%m-%d').date()
        except ValueError: return None
    return None
SEV = {'major': 'MAJOR', 'minor': 'MINOR', 'obs': 'OBSERVATION', 'observasi': 'OBSERVATION', 'observation': 'OBSERVATION'}

wb = openpyxl.load_workbook(xlsx, data_only=True)
raw = []
for sheet in ('2024', '2025', '2026'):
    for r in wb[sheet].iter_rows(min_row=2, values_only=True):
        if not r[7]: continue
        r = list(r[:20])
        raw.append(dict(sheet=sheet, program=(r[2] or '').strip(), plan_open=d(r[3]), plan_close=d(r[4]), open=d(r[5]), close=d(r[6]),
                        code=str(r[7]).strip().upper(), ncno=r[8], cls=SEV.get(str(r[9]).strip().lower()), desc=str(r[10] or '').strip(),
                        target=d(r[11]), status=str(r[12]).strip().upper(), duestat=str(r[13] or '').strip().upper(), closed_on=d(r[14]),
                        area=(r[18] or '').strip(), cat=(r[19] or '').strip(), year=int(r[1])))
report = dict(total_rows=len(raw), skipped=collections.Counter(), warnings=[])
sessions = collections.OrderedDict()
for n in raw:
    if n['code'] not in branches:
        report['skipped'][n['code']] += 1; continue
    if not n['cls'] or not n['open'] or not n['close']:
        report['warnings'].append(f"baris tidak lengkap: {n['sheet']} {n['code']} NC#{n['ncno']}"); continue
    key = (n['code'], n['open'], n['close'], n['program'])
    sessions.setdefault(key, []).append(n)
report['skipped'] = dict(report['skipped'])

def q(v):
    if v is None: return 'NULL'
    if isinstance(v, bool): return '1' if v else '0'
    if isinstance(v, (int, float)): return str(v)
    if isinstance(v, dt.datetime): return "'" + v.strftime('%Y-%m-%d %H:%M:%S') + "'"
    if isinstance(v, dt.date): return "'" + v.isoformat() + "'"
    return "'" + str(v).replace('\\', '\\\\').replace("'", "''").replace('\n', '\\n').replace('\r', '') + "'"

sess_rows, auditor_rows, cat_rows, res_rows, summary = [], [], [], [], []
sid = 0
for key in sorted(sessions, key=lambda k: (k[1], k[0])):
    code, op, cl, prog = key; ncs = sessions[key]; sid += 1
    yr = op.year
    mism = [n for n in ncs if n['year'] != yr]
    if mism: report['warnings'].append(f"tahun kolom TAHUN != tahun audit: {code} {op}")
    used = set(); results = []
    for n in sorted(ncs, key=lambda x: int(x['ncno']) if str(x['ncno']).isdigit() else 0):
        s, iid = pick(n['desc'], n['area'], n['cat'], used); used.add(iid)
        closed = n['status'] == 'CLOSED'
        due = n['target']
        results.append(dict(item=iid, sev=n['cls'], due=due, days=(due - cl).days if due else None, n=n, closed=closed, score=round(s, 3)))
    open_cnt = sum(not r['closed'] for r in results)
    late = any(r['n']['duestat'] == 'OVERDUE DATE' or (not r['closed'] and r['due'] and r['due'] < TODAY) for r in results)
    if open_cnt == 0: status = 'CLOSED'
    elif any(r['closed'] for r in results): status = 'IN_PROCESS'
    else: status = 'OPEN'
    held = cl <= TODAY
    fill = FILL_CONFORMING and held
    nc_item_ids = {r['item'] for r in results}
    c_cnt = (len(leaf_ids) - len(nc_item_ids)) if fill else 0
    nc = len(results)
    score = round(c_cnt / (c_cnt + nc) * 100, 2) if (c_cnt + nc) else 0
    maj = sum(r['sev'] == 'MAJOR' for r in results); mino = sum(r['sev'] == 'MINOR' for r in results); obs = sum(r['sev'] == 'OBSERVATION' for r in results)
    resolved = sum(r['closed'] for r in results)
    nearest = min((r['due'] for r in results if not r['closed'] and r['due']), default=None)
    close_dates = [r['n']['closed_on'] for r in results if r['closed'] and r['n']['closed_on']]
    verified_at = dt.datetime.combine(max(close_dates), dt.time(9, 0)) if (status == 'CLOSED' and close_dates) else None
    vnotes = 'Seluruh temuan telah ditindaklanjuti dan diverifikasi. Sesi audit ditutup. (Data historis dari Rekap NCR)' if status == 'CLOSED' else None
    po = n['plan_open']
    created = dt.datetime.combine(po or op, dt.time(9, 0))
    updated = dt.datetime.combine(max(close_dates + [cl]) if close_dates else cl, dt.time(9, 0))
    sess_rows.append(f"({sid}, {branches[code]}, {yr}, {q(op)}, {q(cl)}, 'On-Site', 0, '{status}', {c_cnt}, {nc}, 0, {maj}, {mino}, {obs}, {resolved}, {1 if late else 0}, {score}, {q(nearest)}, 0, NULL, NULL, {q(verified_at)}, {q(vnotes)}, NULL, {q(created)}, {q(updated)})")
    for cid in range(1, 10): cat_rows.append(f"({sid}, {cid}, 1)")
    for r in results:
        n = r['n']
        ref = f"NCR #{n['ncno']} · {n['area']} / {n['cat']}".strip(' /·')
        cdt = dt.datetime.combine(n['closed_on'], dt.time(9, 0)) if (r['closed'] and n['closed_on']) else None
        fu_notes = 'Tindak lanjut selesai dan diterima (data historis dari Rekap NCR).' if r['closed'] else None
        fu = 'COMPLETED' if r['closed'] else 'OPEN'
        res_rows.append(
            f"({sid}, {r['item']}, 'NC', '{r['sev']}', {q(r['days'])}, {q(r['due'])}, 0, {q(n['desc'])}, {q(ref[:500])}, NULL, NULL, "
            f"'{fu}', {q(fu_notes)}, NULL, NULL, NULL, {q('ACCEPTED') if r['closed'] else 'NULL'}, NULL, NULL, {q(cdt)}, NULL, {q(cdt)}, NULL)")
    if fill:
        for iid in leaf_ids:
            if iid not in nc_item_ids:
                res_rows.append(f"({sid}, {iid}, 'C', NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL, 'NONE', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)")
    summary.append(dict(sid=sid, code=code, program=prog, open=str(op), close=str(cl), status=status, nc=nc, major=maj, minor=mino, obs=obs, closed=resolved, was_late=late, score=score,
                        mapping=[dict(nc=r['n']['ncno'], item=r['item'], area=r['n']['area'], score=r['score']) for r in results]))

cols_res = '(`audit_session_id`, `checklist_item_id`, `result_status`, `severity`, `due_days`, `due_date`, `is_repeat_finding`, `auditor_notes`, `nc_reference`, `pic`, `finding_photos`, `followup_status`, `followup_notes`, `followup_photos`, `followup_by_name`, `followup_by_email`, `review_status`, `review_notes`, `reviewed_by_id`, `reviewed_at`, `followup_updated_by_id`, `followup_updated_at`, `last_updated_by_id`)'
cols_sess = '(`id`, `branch_id`, `audit_year`, `audit_date`, `audit_end_date`, `method`, `is_isago`, `status`, `total_c`, `total_nc`, `total_na`, `major_count`, `minor_count`, `observation_count`, `nc_resolved_count`, `was_late`, `compliance_score`, `nearest_due_date`, `revision_requested`, `revision_notes`, `verified_by_id`, `verified_at`, `verification_notes`, `created_by_id`, `created_at`, `updated_at`)'

def chunks(rows, n=200):
    for i in range(0, len(rows), n): yield rows[i:i + n]

out = []
out.append("""-- =====================================================================
-- DATA AUDIT RIIL (Rekap NCR 2024-2026) menggantikan data sesi audit dummy.
-- Master Cabang (branches), Akun (employees) dan Ceklis TIDAK diubah.
-- Aman dijalankan pada database gapura_uq_portal yang sudah ada; seluruhnya dalam satu transaksi.
-- Catatan: auditor tidak tercatat di rekap NCR, sehingga sesi belum memiliki tim auditor (isi lewat Edit Sesi).
-- =====================================================================
SET NAMES utf8mb4;
START TRANSACTION;
SET FOREIGN_KEY_CHECKS = 0;
DELETE FROM `followup_versions`;
DELETE FROM `followup_links`;
DELETE FROM `activity_logs` WHERE `session_id` IS NOT NULL;
DELETE FROM `audit_item_results`;
DELETE FROM `audit_session_categories`;
DELETE FROM `audit_session_auditors`;
DELETE FROM `audit_sessions`;
ALTER TABLE `audit_item_results` AUTO_INCREMENT = 1;
ALTER TABLE `audit_sessions` AUTO_INCREMENT = 1;
ALTER TABLE `followup_versions` AUTO_INCREMENT = 1;
ALTER TABLE `followup_links` AUTO_INCREMENT = 1;
SET FOREIGN_KEY_CHECKS = 1;
""")
for ch in chunks(sess_rows): out.append(f"INSERT INTO `audit_sessions` {cols_sess} VALUES\n" + ",\n".join(ch) + ";\n")
for ch in chunks(cat_rows, 500): out.append("INSERT INTO `audit_session_categories` (`audit_session_id`, `category_id`, `is_included`) VALUES\n" + ",\n".join(ch) + ";\n")
for ch in chunks(res_rows, 250): out.append(f"INSERT INTO `audit_item_results` {cols_res} VALUES\n" + ",\n".join(ch) + ";\n")
out.append("COMMIT;\n")
open(out_sql, 'w', encoding='utf8').write("\n".join(out))
report.update(sessions=len(sess_rows), results=len(res_rows), leaf_items=len(leaf_ids), summary=summary)
json.dump(report, open(out_rep, 'w', encoding='utf8'), ensure_ascii=False, indent=1, default=str)
print('sessions', len(sess_rows), 'result rows', len(res_rows), 'skipped', report['skipped'], 'warnings', len(report['warnings']))
