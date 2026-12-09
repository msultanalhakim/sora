/** Pembatas percobaan login sederhana (in-memory, per kunci). */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;
const hits = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
}, WINDOW_MS).unref();

const entry = (key) => {
  const e = hits.get(key);
  return e && e.resetAt > Date.now() ? e : null;
};

exports.isBlocked = (key, max = MAX_FAILS) => (entry(key)?.count || 0) >= max;
exports.recordFail = (key) => {
  const e = entry(key) || { count: 0, resetAt: Date.now() + WINDOW_MS };
  e.count += 1;
  hits.set(key, e);
};
exports.reset = (key) => hits.delete(key);
