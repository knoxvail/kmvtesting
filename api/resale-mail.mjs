// Resale desk mail: the drop bot, and the saved body of each email.
//   GET  /api/resale-mail?id=<email id>  -> { html }   one email, as the brand sent it
//   GET or POST /api/resale-mail?pull=1  -> { ok, added, checked, at }
//        (Vercel's daily call carries no ?pull, so it is known by its user agent.)
//        Reads the drop inbox and adds any new brand email to the desk. The
//        page calls this when it opens and Vercel calls it once a day
//        (vercel.json), so the inbox fills in without anyone asking.
//
// Each check also posts any drop that is due to the group chat (api/_resale-chat.mjs),
// when TELEGRAM_BOT_TOKEN is set. A GitHub Action calls the check every 15 minutes.
//
// The inbox is an AgentMail inbox. Two settings in Vercel turn the bot on:
//   AGENTMAIL_API_KEY   a key made in the AgentMail console
//   AGENTMAIL_INBOX     the inbox address
// Without them the pull answers 503 bot_not_set_up and nothing else changes.
//
// Only mail from a brand on the desk is kept: the sender's domain has to match
// the site saved on a brand. Everything else in the inbox is left alone and
// never stored. A kept email is saved in two places: a short record (sender,
// subject, date, readable text, links, any drop it announces) in the desk's
// own row, and the full HTML in a row of its own so the desk stays small.
import { createHash } from 'node:crypto';
import { db, dbReady, setting } from './plate/_shared.mjs';
import { allow, current } from './resale.mjs';
import { notify } from './_resale-chat.mjs';

const TABLE = 'plate_state';
const ROW = 'resale';
const BOT_ROW = 'resale-bot';
const BODY = id => 'resale-mail-' + id;
const WAIT_MS = 120_000;        // two pulls closer together than this share one answer
const PAGE = 50;                // newest messages looked at per pull
const PER_PULL = 8;             // new emails read in full per pull; the rest wait for the next one
const KEEP = 80;                // emails kept on the desk
const MAX_HTML = 600_000;
const MAX_TEXT = 900;
const READER = 4;             // raised when the reading below changes, so saved emails are read again

const base = () => (setting('AGENTMAIL_BASE') || 'https://api.agentmail.to/v0').replace(/\/+$/, '');
const mailKey = () => setting('AGENTMAIL_API_KEY', 'AGENTMAIL_KEY');
const inbox = () => setting('AGENTMAIL_INBOX');

function fail(code, status) { const e = new Error(code); e.code = code; e.status = status || 502; return e; }

async function mail(path) {
  let r;
  try { r = await fetch(base() + path, { headers: { Authorization: 'Bearer ' + mailKey() } }); }
  catch (e) { throw fail('mail_unreachable'); }
  if (r.status === 401 || r.status === 403) throw fail('mail_key_rejected');
  if (r.status === 404) throw fail('mail_inbox_not_found');
  if (r.status === 429) throw fail('mail_busy');
  if (!r.ok) throw fail('mail_' + r.status);
  return r.json();
}

// ---------- reading an email ----------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', trade: '™', zwnj: '', zwj: '' };
const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, c) => {
  if (c[0] === '#') { const n = c[1].toLowerCase() === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return Object.prototype.hasOwnProperty.call(ENT, c.toLowerCase()) ? ENT[c.toLowerCase()] : m;
});
const tidy = s => decode(s).replace(/[\u200b-\u200f\u034f\u00ad\ufeff\u2060]/g, '').replace(/\s+/g, ' ').trim();
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : ''; };

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'div', 'td', 'th', 'tr', 'table', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'hr', 'center', 'section', 'article', 'header', 'footer', 'blockquote']);
const HIDDEN = /display\s*:\s*none|max-height\s*:\s*0(?![\d.])|visibility\s*:\s*hidden|opacity\s*:\s*0(?![\d.])|mso-hide\s*:\s*all/i;
// Drops repeats and everything from the unsubscribe footer down.
function visible(chunks) {
  const out = [], seen = new Set();
  for (const c of chunks) {
    if (FOOTER.test(c)) break;
    const k = c.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(c);
  }
  return out;
}
const FOOTER = /unsubscribe|no longer (want|wish) to receive|manage (your )?preferences|email preferences|view (this email )?in (your )?browser|all rights reserved/i;

// Walks the HTML once and returns what a reader would see: the visible text
// and picture captions in order, the hidden preview line most brand emails
// carry, and every link with the words on it. Hidden blocks are skipped whole.
export function read(html) {
  const src = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<![^>]*>/g, ' ').replace(/<(script|style|head|title|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const chunks = [], links = [], hiddenText = [];
  let cur = '', stack = [], hideDepth = 0, link = null;
  const push = () => { const t = tidy(cur); cur = ''; if (t) (hideDepth ? hiddenText : chunks).push(t); };
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let last = 0, m;
  const text = s => { cur += s; if (link && !hideDepth) link.t += s; };
  while ((m = re.exec(src))) {
    text(src.slice(last, m.index)); last = re.lastIndex;
    const closing = m[1] === '/', name = m[2].toLowerCase(), rest = m[3];
    if (BLOCK.has(name)) push();
    if (closing) {
      const i = stack.lastIndexOf(name);
      if (i !== -1) { for (let k = stack.length - 1; k >= i; k--) { if (hideDepth && k < hideDepth) { push(); hideDepth = 0; } stack.pop(); } }
      if (name === 'a' && link) { link.t = tidy(link.t); links.push(link); link = null; }
      continue;
    }
    if (name === 'img') {
      const alt = tidy(attr(rest, 'alt'));
      if (alt && !hideDepth && !/^\s*(logo|image|spacer|icon|custom|instagram|tiktok|pinterest|facebook|youtube|twitter|app store|google play)\s*$/i.test(alt)) { push(); chunks.push(alt); if (link && !link.t) link.t = alt; }
    }
    if (name === 'a') { link = { u: decode(attr(rest, 'href')).trim(), t: '' }; }
    if (!VOID.has(name) && !/\/\s*$/.test(rest)) {
      stack.push(name);
      if (!hideDepth && (HIDDEN.test(attr(rest, 'style')) || /\shidden(\s|=|$)/i.test(rest))) { push(); hideDepth = stack.length; }
    }
  }
  text(src.slice(last)); push();
  const out = visible(chunks);
  const pre = (hiddenText.find(t => t.length >= 8 && t.length <= 220) || '');
  return { chunks: out, pre, links };
}

const two = host => String(host || '').toLowerCase().replace(/\.$/, '').split('.').slice(-2).join('.');
const hostOf = u => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname; } catch (e) { return ''; } };
const sender = from => { const m = /<([^>]+)>/.exec(from || ''); const addr = (m ? m[1] : String(from || '')).trim().toLowerCase(); return { addr, name: tidy(String(from || '').replace(/<[^>]*>/, '').replace(/^"|"$/g, '')), domain: two(addr.split('@')[1]) }; };

// Links worth keeping: on the brand's own site, and not one of the personal
// ones (unsubscribe, confirm, account) that carry a token for this inbox.
function brandLinks(found, textPart, domain) {
  const all = found.slice();
  String(textPart || '').replace(/\[([^\]]{1,80})\]\((https:\/\/[^)\s]+)\)/g, (m, t, u) => { all.push({ t: tidy(t), u }); return m; });
  const out = [], seen = new Set();
  for (const l of all) {
    let u; try { u = new URL(l.u); } catch (e) { continue; }
    if (u.protocol !== 'https:' || two(u.hostname) !== domain) continue;
    if (u.search.length > 40 || /unsub|subscri|preferen|account|login|confirm|verify|token/i.test(u.pathname + u.search)) continue;
    u.hash = ''; const key = u.origin + u.pathname.replace(/\/$/, '');
    if (seen.has(key) || !l.t || l.t.length > 60) continue;
    seen.add(key); out.push({ t: l.t, u: u.origin + u.pathname });
    if (out.length === 3) break;
  }
  return out;
}

const KINDS = [
  [/\brestock(ed|ing|s)?\b|back in stock|back by popular demand/i, 'Restock'],
  [/early access/i, 'Early access'],
  [/\b(drop(s|ping|ped)?|launch(es|ing|ed)?|coming soon|goes live|now live|live now|just landed|just dropped|available now)\b/i, 'Drop'],
];
const ZONE = '(?:\\s?(?:pt|pst|pdt|et|est|edt|ct|cst|cdt|mt|mst|mdt))';
const CLOCK = '\\d{1,2}(?::\\d{2})?\\s?(?:am|pm|a\\.m\\.|p\\.m\\.)';
const DAY = '(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|tonight|today)';
const DATE = '(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?\\s\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)';
const WHEN = [
  new RegExp('\\b' + DAY + '\\b[^.!?|]{0,30}?\\b' + DATE + '\\b[^.!?|]{0,20}?\\b' + CLOCK + ZONE + '?', 'i'),
  new RegExp('\\b' + DATE + '\\b[^.!?|]{0,24}?\\b' + CLOCK + ZONE + '?', 'i'),
  new RegExp('\\b' + DAY + '\\b[^.!?|]{0,24}?\\b' + CLOCK + ZONE + '?', 'i'),
  new RegExp('\\b' + DAY + '\\b[^.!?|]{0,12}?\\b' + DATE, 'i'),
  new RegExp('\\b' + CLOCK + ZONE, 'i'),
  new RegExp('\\b' + DATE, 'i'),
  new RegExp('\\b' + DAY + '\\b', 'i'),
];
// A line about ordering or shipping carries a deadline, not a drop time.
const DEADLINE = /\b(order(s|ed)?|ship(ping|s|ped)?|deliver(y|ed|s)?|arriv(e|es|al)|receive|last (day|call|chance)|cut ?off)\b/i;
// Says whether an email announces a drop, and when, from its own words.
// The time has to sit with the announcement: its own line first, then the lines either side, then the subject.
export function dropIn(subject, pre, chunks) {
  const parts = [subject, pre, ...chunks].map(x => String(x || ''));
  let kind = '', at = -1;
  for (const [re, k] of KINDS) { const n = parts.findIndex(p => re.test(p)); if (n >= 0) { kind = k; at = n; break; } }
  if (!kind) return null;
  const order = [at, at + 1, at - 1, at + 2, at - 2, 0, 1].filter((n, x, a) => n >= 0 && n < parts.length && a.indexOf(n) === x);
  let when = '';
  for (const n of order) {
    if (!parts[n] || DEADLINE.test(parts[n])) continue;
    for (const re of WHEN) { const hit = re.exec(parts[n]); if (hit) { when = tidy(hit[0]).slice(0, 60); break; } }
    if (when) break;
  }
  // Under a bare heading such as "Back in stock", the next line names the piece.
  let what = '';
  const next = parts[at + 1] || '';
  if (!when && at >= 2 && parts[at].length <= 40 && next && next.length <= 70 && !DEADLINE.test(next)) what = tidy(next);
  const out = what ? { kind, when, what } : { kind, when };
  // Subject, preview or the first three blocks of the email: anything later is a line in a list, not the news.
  if (at > 4) out.lead = false;
  return out;
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const idOf = messageId => 'e' + createHash('sha1').update(String(messageId)).digest('hex').slice(0, 14);

// Takes the inbox's own address out of anything saved, since the saved copy
// can be read by anyone who has the desk's link.
function scrub(s, addresses) {
  let out = String(s || '');
  for (const a of addresses) {
    if (!a || a.indexOf('@') < 1) continue;
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(esc(a), 'gi'), 'the drop inbox').replace(new RegExp(esc(encodeURIComponent(a)), 'gi'), '');
  }
  return out;
}
const safeHtml = html => String(html || '')
  .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*>/gi, '')
  .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/<(iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, '')
  .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, '');

function record(msg, brand, domain, hide) {
  const got = read(msg.html || '');
  let chunks = got.chunks;
  if (!chunks.length && msg.text) chunks = visible(String(msg.text).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split(/\n\s*\n/).map(tidy).filter(Boolean));
  let text = '';
  for (const c of chunks) { if (text.length + c.length + 2 > MAX_TEXT) break; text += (text ? '\n\n' : '') + c; }
  const subject = tidy(msg.subject || '');
  const rec = {
    from: brand.name || sender(msg.from).name || 'Unknown', brandId: brand.id, subject,
    date: new Date(msg.timestamp || Date.now()).toISOString(), pulled: today(),
    text: scrub(text, hide), links: brandLinks(got.links, msg.text, domain), body: !!msg.html, v: READER, createdAt: Date.now(),
  };
  if (got.pre) rec.pre = scrub(got.pre, hide);
  const drop = dropIn(subject, got.pre, chunks);
  if (drop) rec.drop = drop;
  if (/confirm (your )?(subscription|email|sign[- ]?up)|verify your email|please confirm/i.test(subject)) rec.note = 'This brand will not send drops until the sign-up is confirmed. Open the email and press the button in it.';
  else if (text.length < 40 && msg.html) rec.note = 'This email is mostly pictures. Open it to see the whole thing.';
  return rec;
}

// ---------- the pull ----------

async function botState() {
  const r = await db(`${TABLE}?id=eq.${BOT_ROW}&select=data`);
  if (!r.ok) throw fail('database_unreachable');
  const rows = await r.json();
  return rows[0] ? rows[0].data || {} : null;
}
async function put(id, data, exists) {
  const body = JSON.stringify({ version: 1, data, updated_at: new Date().toISOString() });
  let r = exists
    ? await db(`${TABLE}?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body })
    : await db(TABLE, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, version: 1, data, updated_at: new Date().toISOString() }) });
  if (r.status === 409 && !exists) r = await db(`${TABLE}?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body });
  if (!r.ok) throw fail('database_unreachable');
}

async function pull() {
  const row = await current();
  if (!row || !row.data) return { ok: true, added: 0, checked: 0, note: 'desk_empty' };
  const brands = Object.entries(row.data.brands || {}).map(([id, b]) => ({ id, name: b.name, domain: two(hostOf(b.url)) })).filter(b => b.domain && b.domain.indexOf('.') > 0);
  const have = new Set(Object.entries(row.data.emails || {}).filter(([, e]) => !e.body || (e.v || 1) >= READER).map(([k]) => k));

  const list = await mail(`/inboxes/${encodeURIComponent(inbox())}/messages?limit=${PAGE}`);
  const fresh = [];
  for (const m of list.messages || []) {
    const s = sender(m.from), brand = brands.find(b => b.domain === s.domain);
    if (!brand) continue;
    if ((m.labels || []).some(l => l === 'sent' || l === 'spam' || l === 'trash' || l === 'blocked')) continue;
    const id = idOf(m.message_id);
    if (!have.has(id) && !fresh.some(x => x.id === id)) fresh.push({ id, brand, messageId: m.message_id });
  }
  const todo = fresh.slice(0, PER_PULL);
  const hide = [inbox().toLowerCase()];
  const made = await Promise.all(todo.map(async t => {
    const msg = await mail(`/inboxes/${encodeURIComponent(inbox())}/messages/${encodeURIComponent(t.messageId)}`);
    const mine = hide.concat((msg.to || []).map(a => sender(a).addr));
    const rec = record(msg, t.brand, t.brand.domain, mine);
    if (rec.body) await put(BODY(t.id), { html: scrub(safeHtml(msg.html), mine).slice(0, MAX_HTML) }, false);
    return [t.id, rec];
  }));

  if (made.length) {
    // Add them to the desk's row. If the page saved in the meantime, read the
    // newer copy and add them to that instead, so nobody's change is lost.
    for (let tries = 0; ; tries++) {
      const cur = tries ? await current() : row;
      const data = cur.data, emails = Object.assign({}, data.emails || {});
      for (const [id, rec] of made) {
        // A hand-entered copy of the same email gives way to the bot's.
        for (const [k, v] of Object.entries(emails)) if (!v.body && String(v.subject || '').trim() === rec.subject && k !== id) delete emails[k];
        emails[id] = rec;
      }
      const order = Object.keys(emails).sort((a, b) => String(emails[b].date || '').localeCompare(String(emails[a].date || '')));
      const gone = order.slice(KEEP); gone.forEach(k => delete emails[k]);
      data.emails = emails;
      const have = Number(cur.version);
      const w = await db(`${TABLE}?id=eq.${ROW}&version=eq.${have}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ version: have + 1, data, updated_at: new Date().toISOString() }) });
      if (!w.ok) throw fail('database_unreachable');
      if ((await w.json()).length) {
        await Promise.all(gone.map(k => db(`${TABLE}?id=eq.${encodeURIComponent(BODY(k))}`, { method: 'DELETE' }).catch(() => null)));
        break;
      }
      if (tries >= 4) throw fail('busy', 409);
    }
  }
  return { ok: true, added: made.length, waiting: fresh.length - made.length, checked: (list.messages || []).length };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!dbReady()) { res.status(503).json({ error: 'no_database' }); return; }
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);

  try {
    if (q.pull || (!q.id && /vercel-cron/i.test(String(req.headers['user-agent'] || '')))) {
      if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); res.status(405).json({ error: 'method_not_allowed' }); return; }
      if (!mailKey() || !inbox()) { res.status(503).json({ error: 'bot_not_set_up' }); return; }
      const was = await botState();
      const chat = async () => { const row = await current().catch(() => null); return notify(row && row.data ? row.data : {}); };
      // Inside the wait the inbox is not read again, but a reminder can still be due.
      if (was && was.at && Date.now() - Date.parse(was.at) < WAIT_MS) { res.status(200).json(Object.assign({}, was, { added: 0, recent: true, chat: await chat() })); return; }
      let out;
      try { out = await pull(); }
      catch (e) {
        out = { ok: false, error: e.code || 'bot_failed' };
        await put(BOT_ROW, Object.assign({}, out, { at: new Date().toISOString(), lastGood: was && (was.ok ? was.at : was.lastGood) || null }), !!was).catch(() => null);
        res.status(e.status || 502).json(out); return;
      }
      out.at = new Date().toISOString(); out.lastGood = out.at;
      await put(BOT_ROW, out, !!was);
      out.chat = await chat();
      res.status(200).json(out); return;
    }

    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); res.status(405).json({ error: 'method_not_allowed' }); return; }
    if (!allow(req, res)) return;
    const id = String(q.id || '');
    if (!/^e[0-9a-f]{14}$/.test(id)) { res.status(400).json({ error: 'bad_request' }); return; }
    const r = await db(`${TABLE}?id=eq.${BODY(id)}&select=data`);
    if (!r.ok) throw fail('database_unreachable');
    const rows = await r.json();
    if (!rows[0] || !rows[0].data || !rows[0].data.html) { res.status(404).json({ error: 'not_found' }); return; }
    res.status(200).json({ html: rows[0].data.html });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.code || 'database_unreachable' });
  }
}
