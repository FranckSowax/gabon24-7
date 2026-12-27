/** Base en mémoire qui comprend les requêtes Supabase utilisées par la veille. */
const { randomUUID } = require('crypto');

function createMiniSupabase(db = {}) {
  const from = (table) => {
    const rows = () => (db[table] = db[table] || []);
    const filters = []; let op = 'select'; let payload; let single = false; let head = false; let max = Infinity; let onConflict;
    const where = (test) => { filters.push(test); return q; };
    const run = () => {
      if (op === 'insert' || op === 'upsert') {
        const known = (row) => op === 'upsert' && rows().find((r) => onConflict.onConflict.split(',').every((c) => r[c] === row[c]));
        if (!onConflict?.ignoreDuplicates) [].concat(payload).forEach((row) => { if (known(row)) Object.assign(known(row), row); });
        const list = [].concat(payload).filter((row) => !known(row)).map((row) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...row }));
        rows().push(...list); return list;
      }
      const hit = rows().filter((row) => filters.every((test) => test(row)));
      if (op === 'update') hit.forEach((row) => Object.assign(row, payload));
      if (op === 'delete') db[table] = rows().filter((row) => !hit.includes(row));
      return hit.slice(0, max);
    };
    const q = {
      select: (_, o) => { head = Boolean(o?.head); return q; }, order: () => q, range: () => q,
      limit: (n) => { max = n; return q; },
      eq: (c, v) => where((r) => r[c] === v), is: (c, v) => where((r) => (r[c] ?? null) === v),
      in: (c, v) => where((r) => v.includes(r[c])), gt: (c, v) => where((r) => r[c] > v), lt: (c, v) => where((r) => r[c] < v),
      insert: (p) => { op = 'insert'; payload = p; return q; },
      upsert: (p, o) => { op = 'upsert'; payload = p; onConflict = o; return q; },
      update: (p) => { op = 'update'; payload = p; return q; },
      delete: () => { op = 'delete'; return q; },
      single: () => { single = true; return q; }, maybeSingle: () => { single = true; return q; },
      then: (ok, ko) => Promise.resolve().then(() => {
        const hit = run();
        if (head) return { data: null, count: hit.length, error: null };
        const copy = JSON.parse(JSON.stringify(hit));
        return { data: single ? copy[0] || null : copy, error: null };
      }).then(ok, ko),
    };
    return q;
  };
  return {
    from,
    auth: { getUser: async (token) => (/^t-/.test(token)
      ? { data: { user: { id: token.slice(2), email: `${token.slice(2, 4)}@exemple.ga` } }, error: null }
      : { data: { user: null }, error: { message: 'refusé' } }) },
  };
}
module.exports = { createMiniSupabase };
