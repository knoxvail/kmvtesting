// Resale desk: the saved copy of the whole desk (brands, products, items).
//   GET /api/resale  -> { version, updated_at, data }   (version 0 and data null if nothing saved yet)
//   PUT /api/resale  <- { base, data }
//        base is the version the page last saw. If the saved copy has moved
//        on since then, nothing is written and the reply is 409 with the
//        saved copy, so the page can replay its change on top and try again.
// The desk is open by default: anyone with the link can read and save. To
// lock it, set RESALE_KEY in Vercel's environment settings; every request
// must then carry that passphrase in x-resale-key. The data lives as one row (id "resale") in
// the same Supabase table Plate uses, so no new table is needed.
import { timingSafeEqual } from 'node:crypto';
import { db, dbReady } from './plate/_shared.mjs';

const TABLE = 'plate_state';
const ROW = 'resale';
const MAX_BYTES = 3_000_000;

export function allow(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const want = process.env.RESALE_KEY;
  if (!want) return true;
  let got = '';
  try { got = decodeURIComponent(String(req.headers['x-resale-key'] || '')); } catch (e) { got = ''; }
  const a = Buffer.from(got), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) { res.status(401).json({ error: 'wrong_key' }); return false; }
  return true;
}

export async function current() {
  const r = await db(`${TABLE}?id=eq.${ROW}&select=version,updated_at,data`);
  if (!r.ok) throw new Error('db_' + r.status);
  const rows = await r.json();
  return rows[0] || null;
}

const shape = d => d && typeof d === 'object' && !Array.isArray(d) &&
  ['brands', 'products', 'items'].every(k => d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // The database check comes first so a request can tell whether the server
  // side is set up before any passphrase is asked for.
  if (!dbReady()) { res.status(503).json({ error: 'no_database' }); return; }
  if (!allow(req, res)) return;

  try {
    if (req.method === 'GET') {
      const row = await current();
      res.status(200).json(row
        ? { version: Number(row.version), updated_at: row.updated_at, data: row.data }
        : { version: 0, updated_at: null, data: null });
      return;
    }

    if (req.method === 'PUT') {
      const { base, data } = req.body || {};
      if (!shape(data) || !Number.isInteger(base) || base < 0) { res.status(400).json({ error: 'bad_request' }); return; }
      if (JSON.stringify(data).length > MAX_BYTES) { res.status(413).json({ error: 'too_big' }); return; }

      const row = await current();
      const have = row ? Number(row.version) : 0;
      const conflict = r => res.status(409).json({ error: 'moved_on', version: Number(r.version), updated_at: r.updated_at, data: r.data });
      if (have !== base) { conflict(row || { version: 0, updated_at: null, data: null }); return; }

      const next = { version: have + 1, data, updated_at: new Date().toISOString() };
      // Insert the first time. After that, update only if the version is
      // still the one just read, so two saves can never both win.
      const w = row
        ? await db(`${TABLE}?id=eq.${ROW}&version=eq.${have}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(next) })
        : await db(TABLE, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id: ROW, ...next }) });
      if (w.status === 409) { conflict(await current()); return; }
      if (!w.ok) throw new Error('db_' + w.status);
      const saved = await w.json();
      if (!saved.length) { conflict(await current()); return; }
      res.status(200).json({ version: next.version, updated_at: next.updated_at });
      return;
    }

    res.setHeader('Allow', 'GET, PUT');
    res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    res.status(502).json({ error: 'database_unreachable' });
  }
}
