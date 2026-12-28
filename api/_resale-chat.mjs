// Reese's Pieces group chat: the drop bot posts to a Telegram group.
//
// One setting in Vercel turns it on:
//   TELEGRAM_BOT_TOKEN   the token BotFather gives when the bot is made
// Then add the bot to the group. The next inbox check finds the group, says
// hello there, and from then on posts:
//   - one message when a brand on the desk sends a drop, restock or early-access email
//   - a reminder about 30 minutes before the drop time, when the email names one
// Optional: TELEGRAM_CHAT_ID pins the chat instead of finding it.
//
// What has been posted is kept in the plate_state row "resale-chat", so nothing
// is posted twice. Drop emails already on the desk when the group is found are
// counted as posted, so the group does not open on a pile of old news.
// The token only ever goes in the address of Telegram's own API.
import { db, setting } from './plate/_shared.mjs';

const TABLE = 'plate_state';
const ROW = 'resale-chat';
const NEW_FOR = 3 * 864e5;          // a drop email older than this when first seen is not posted
const REMIND_FROM = 60 * 60e3;      // the reminder goes out in the hour before the drop
const REMIND_UNTIL = 5 * 60e3;      // and not later than five minutes after it
const KEEP_SENT = 45 * 864e5;
const DESK = () => (setting('RESALE_URL') || 'https://kmvtesting.vercel.app/resale/').replace(/\/?$/, '/');
const base = () => (setting('TELEGRAM_BASE') || 'https://api.telegram.org').replace(/\/+$/, '');
const token = () => setting('TELEGRAM_BOT_TOKEN', 'TELEGRAM_TOKEN');

async function tg(method, body) {
  let r;
  try { r = await fetch(base() + '/bot' + token() + '/' + method, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); }
  catch (e) { return { ok: false, error: 'chat_unreachable' }; }
  let j = null;
  try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (j && j.ok) return { ok: true, result: j.result };
  const migrate = j && j.parameters && j.parameters.migrate_to_chat_id;
  if (migrate) return { ok: false, error: 'chat_moved', migrate };
  if (r.status === 401 || r.status === 404) return { ok: false, error: 'chat_token_rejected' };
  if (r.status === 403) return { ok: false, error: 'chat_removed' };
  if (r.status === 429) return { ok: false, error: 'chat_busy' };
  return { ok: false, error: 'chat_' + r.status };
}

// ---------- the saved state ----------

async function load() {
  const r = await db(`${TABLE}?id=eq.${ROW}&select=version,data`);
  if (!r.ok) throw new Error('database_unreachable');
  const rows = await r.json();
  return rows[0] ? { version: Number(rows[0].version) || 1, data: rows[0].data || {} } : null;
}
// Saves only if nobody else saved since it was read. Returns the saved copy, or null if someone did.
async function save(was, data) {
  const at = new Date().toISOString();
  if (!was) {
    const r = await db(TABLE, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id: ROW, version: 1, data, updated_at: at }) });
    if (r.status === 409) return null;
    if (!r.ok) throw new Error('database_unreachable');
    return { version: 1, data };
  }
  const r = await db(`${TABLE}?id=eq.${ROW}&version=eq.${was.version}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ version: was.version + 1, data, updated_at: at }) });
  if (!r.ok) throw new Error('database_unreachable');
  return (await r.json()).length ? { version: was.version + 1, data } : null;
}

// ---------- reading a drop time ----------

const ZONES = { p: ['America/Los_Angeles', 'PT'], e: ['America/New_York', 'ET'], c: ['America/Chicago', 'CT'], m: ['America/Denver', 'MT'] };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function parts(ts, zone) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' });
  const o = {};
  for (const p of f.formatToParts(new Date(ts))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, wd: DAYS.indexOf(String(o.weekday).slice(0, 3).toLowerCase()) };
}
function inZone(y, m, d, h, mi, zone) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off = ts => { const p = parts(ts, zone); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - ts; };
  let t = guess - off(guess);
  t = guess - off(t);
  return t;
}

// Turns the "when" the bot read ("wednesday 12/23 at 9am PT", "Tuesday at 7am PT",
// "tomorrow at 10am") into a moment, counting days from when the email was sent.
// Gives null when there is no clock time or no day to put it on.
export function dropTime(when, sent) {
  const s = String(when || '').toLowerCase();
  const clock = /\b(\d{1,2})(?::(\d{2}))?\s?(am|pm|a\.m\.|p\.m\.)/.exec(s);
  const ref = Date.parse(sent);
  if (!clock || !isFinite(ref)) return null;
  let h = +clock[1];
  if (h < 1 || h > 12) return null;
  h = h % 12 + (clock[3][0] === 'p' ? 12 : 0);
  const mi = +(clock[2] || 0);
  const z = /\b([pecm])(?:s|d)?t\b/.exec(s);
  const [zone, label] = ZONES[z ? z[1] : 'p'];
  const r = parts(ref, zone);
  let y = r.y, m = 0, d = 0;
  const num = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(s);
  const name = new RegExp('\\b(' + MONTHS.join('|') + ')[a-z]*\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?\\b').exec(s);
  if (num || name) {
    m = num ? +num[1] : MONTHS.indexOf(name[1]) + 1;
    d = num ? +num[2] : +name[2];
    if (num && num[3]) y = num[3].length === 2 ? 2000 + +num[3] : +num[3];
    else if (m < r.m - 6) y = r.y + 1;     // a December email about 1/5 means next year
  } else {
    let add = null;
    if (/\b(today|tonight)\b/.test(s)) add = 0;
    else if (/\btomorrow\b/.test(s)) add = 1;
    else {
      const wd = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)day\b/.exec(s);
      if (wd) add = (DAYS.indexOf(wd[1].slice(0, 3)) - r.wd + 7) % 7;
    }
    if (add === null) return null;
    const day = new Date(Date.UTC(r.y, r.m - 1, r.d + add));
    y = day.getUTCFullYear(); m = day.getUTCMonth() + 1; d = day.getUTCDate();
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const at = inZone(y, m, d, h, mi, zone);
  if (at < ref - 864e5 || at > ref + 60 * 864e5) return null;
  return { at, zone, label, assumed: !z };
}

// ---------- the messages ----------

const num = v => { const x = Number(v); return isFinite(x) ? x : 0; };
function topPick(desk, brandId) {
  const p = Object.entries(desk.picks || {}).map(([id, x]) => ({ id, ...x })).filter(x => x.brandId === brandId).sort((a, b) => num(a.rank) - num(b.rank))[0];
  if (!p) return null;
  const prod = (desk.products || {})[p.productId] || null;
  const prices = (prod && Array.isArray(prod.listings) ? prod.listings : []).map(l => num(l && l.p)).filter(x => x > 0);
  const retail = prod ? num(prod.retail) : 0;
  const mult = retail && prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length / retail : 0;
  const url = typeof p.url === 'string' && p.url.indexOf('https://') === 0 ? p.url : '';
  return { name: prod ? prod.name : (p.name || 'Unnamed'), mult, url };
}
const brandName = (desk, id) => ((desk.brands || {})[id] || {}).name || 'A brand';
const brandLink = id => DESK() + '#brand/' + encodeURIComponent(id);
const clockText = t => new Intl.DateTimeFormat('en-US', { timeZone: t.zone, hour: 'numeric', minute: '2-digit' }).format(new Date(t.at)) + (t.assumed ? ' Pacific (the email gave no time zone)' : ' ' + t.label);

function pickLines(desk, e) {
  const top = topPick(desk, e.brandId);
  if (!top) return [];
  return ['Top pick: ' + top.name + (top.mult ? ', ' + top.mult.toFixed(1) + 'x retail' : ''), top.url].filter(Boolean);
}
function dropText(desk, e) {
  const d = e.drop, head = brandName(desk, e.brandId) + ': ' + d.kind + (d.when ? ', ' + d.when : d.what ? ': ' + d.what : '');
  return { text: [head, 'From the email "' + (e.subject || 'No subject') + '"', ...pickLines(desk, e), brandLink(e.brandId)].join('\n'), preview: !!(topPick(desk, e.brandId) || {}).url };
}
function reminderText(desk, e, t, now) {
  const mins = Math.max(0, Math.round((t.at - now) / 6e4 / 5) * 5);
  const head = brandName(desk, e.brandId) + ' ' + e.drop.kind.toLowerCase() + (mins > 0 ? ' in about ' + mins + ' minutes, at ' : ' starting now, at ') + clockText(t) + '.';
  return { text: [head, ...pickLines(desk, e), brandLink(e.brandId)].join('\n'), preview: !!(topPick(desk, e.brandId) || {}).url };
}
function helloText(desk) {
  const names = Object.values(desk.brands || {}).filter(b => b.list === 'hot').map(b => b.name).filter(Boolean);
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : names[0] || 'a brand on the desk';
  return "Reese's Pieces is hooked up to this chat. It posts here when " + list + ' sends a drop, restock or early-access email, and again about 30 minutes before the drop time when the email gives one.\n' + DESK();
}
// A drop worth a message: one the email leads with, not one buried in a list further down.
const counts = e => e && e.drop && e.drop.kind && e.drop.lead !== false;

// ---------- finding the group ----------

async function findGroup(st) {
  const pinned = setting('TELEGRAM_CHAT_ID');
  if (pinned) return { found: { id: pinned, title: '' }, offset: st.offset || 0 };
  const up = await tg('getUpdates', { offset: st.offset || 0, timeout: 0, allowed_updates: ['message', 'my_chat_member'] });
  if (!up.ok) return { error: up.error, offset: st.offset || 0 };
  let found = null, offset = st.offset || 0;
  for (const u of up.result || []) {
    offset = Math.max(offset, Number(u.update_id) + 1);
    const mm = u.my_chat_member, joined = mm && mm.new_chat_member && (mm.new_chat_member.status === 'member' || mm.new_chat_member.status === 'administrator');
    const c = (joined && mm.chat) || (u.message && u.message.chat);
    if (c && (c.type === 'group' || c.type === 'supergroup')) found = { id: c.id, title: String(c.title || '').slice(0, 80) };
  }
  return { found, offset };
}

// ---------- the one call the inbox check makes ----------

// Posts whatever is due. Never throws: a chat problem must not stop the inbox check.
export async function notify(desk, now = Date.now()) {
  if (!token()) return { state: 'off' };
  try {
    let was = await load();
    const data = Object.assign({ sent: {} }, was ? was.data : {});
    data.sent = Object.assign({}, data.sent);
    const due = [];
    if (!data.chat) {
      const g = await findGroup(data);
      const moved = g.offset !== (data.offset || 0);
      data.offset = g.offset;
      if (!g.found) {
        if (moved) await save(was, data);
        return g.error ? { state: 'waiting', error: g.error } : { state: 'waiting' };
      }
      data.chat = Object.assign(g.found, { at: new Date(now).toISOString() });
      for (const [id, e] of Object.entries(desk.emails || {})) if (counts(e)) { data.sent['d:' + id] = data.chat.at; data.sent['r:' + id] = data.chat.at; }
      due.push({ key: 'hello', text: helloText(desk), preview: false });
    }
    const list = Object.entries(desk.emails || {}).sort((a, b) => String(a[1].date || '').localeCompare(String(b[1].date || '')));
    for (const [id, e] of list) {
      if (!counts(e)) continue;
      if (!data.sent['d:' + id] && now - Date.parse(e.date) < NEW_FOR) due.push({ key: 'd:' + id, ...dropText(desk, e) });
      const t = dropTime(e.drop.when, e.date);
      if (t && !data.sent['r:' + id] && now >= t.at - REMIND_FROM && now < t.at + REMIND_UNTIL) due.push({ key: 'r:' + id, ...reminderText(desk, e, t, now) });
    }
    const title = data.chat.title || '';
    if (!due.length) return { state: 'on', title };

    // Claim the messages before posting them, so two checks at once cannot both post.
    const stamp = new Date(now).toISOString();
    for (const m of due) data.sent[m.key] = stamp;
    for (const [k, v] of Object.entries(data.sent)) if (now - Date.parse(v) > KEEP_SENT) delete data.sent[k];
    was = await save(was, data);
    if (!was) return { state: 'on', title, sent: 0, note: 'another_check_posted' };

    let sent = 0, error = '', fixed = false;
    for (const m of due) {
      const body = { chat_id: data.chat.id, text: m.text, link_preview_options: { is_disabled: !m.preview } };
      let r = await tg('sendMessage', body);
      if (!r.ok && r.migrate) { data.chat.id = r.migrate; body.chat_id = r.migrate; fixed = true; r = await tg('sendMessage', body); }
      if (r.ok) { sent++; continue; }
      error = r.error; fixed = true;
      delete data.sent[m.key];
      if (r.error === 'chat_removed') { data.chat = null; delete data.sent.hello; break; }
    }
    if (fixed) await save(was, data).catch(() => null);
    const out = { state: data.chat ? 'on' : 'waiting', title: data.chat ? data.chat.title || '' : '', sent };
    if (error) out.error = error;
    return out;
  } catch (e) {
    return { state: 'error', error: 'chat_failed' };
  }
}
