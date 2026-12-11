import { createClient } from './vendor.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const configured =
  !!window.__TEST_BACKEND__ ||
  (SUPABASE_URL && !SUPABASE_URL.startsWith('YOUR_') && SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.startsWith('YOUR_'));

const sb = configured && !window.__TEST_BACKEND__ ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

// ---------------------------------------------------------------------
// Small data layer: every screen talks to the database through these.
// ---------------------------------------------------------------------
const supaDb = {
  async list(table, { eq = {}, inn = {}, order = ['created_at', true] } = {}) {
    const out = [];
    const size = 1000; // Supabase returns at most 1000 rows per request
    for (let from = 0; ; from += size) {
      let q = sb.from(table).select('*');
      for (const [k, v] of Object.entries(eq)) q = q.eq(k, v);
      for (const [k, v] of Object.entries(inn)) q = q.in(k, v);
      q = q.order(order[0], { ascending: order[1] !== false }).range(from, from + size - 1);
      const { data, error } = await q;
      fail(error);
      out.push(...data);
      if (data.length < size) break;
    }
    return out;
  },
  async insert(table, row) {
    const { data, error } = await sb.from(table).insert(row).select();
    fail(error);
    return Array.isArray(row) ? data : data[0];
  },
  async update(table, match, patch) {
    let q = sb.from(table).update(patch);
    for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
    const { data, error } = await q.select();
    fail(error);
    if (!data || data.length === 0) throw new Error('Nothing was updated (no permission, or it was already changed).');
    return data[0];
  },
  async remove(table, match) {
    let q = sb.from(table).delete();
    for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
    const { data, error } = await q.select();
    fail(error);
    if (!data || data.length === 0) throw new Error('Nothing was deleted (no permission, or it was already removed).');
  },
  async rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    fail(error);
    return data;
  },
};

const supaAuth = {
  async getSession() { const { data } = await sb.auth.getSession(); return data.session; },
  onChange(cb) { const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s)); return () => data.subscription.unsubscribe(); },
  async signIn(email, password) { const { error } = await sb.auth.signInWithPassword({ email, password }); fail(error); },
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password }); fail(error);
    return { needsConfirm: !data.session };
  },
  async signOut() { await sb.auth.signOut(); },
};

export const db = window.__TEST_BACKEND__?.db || supaDb;
export const auth = window.__TEST_BACKEND__?.auth || supaAuth;

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------
export const DAY = 86400000;
export const daysSince = (iso) => (Date.now() - new Date(iso).getTime()) / DAY;
export const dayKey = (iso) => new Date(iso).toLocaleDateString('en-CA'); // YYYY-MM-DD local

export function fmtDate(iso, withTime = true) {
  const d = new Date(iso);
  const opts = { day: '2-digit', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  const s = d.toLocaleDateString('en-GB', opts);
  return withTime ? `${s}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : s;
}

export function timeAgo(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const d = Math.floor(ms / DAY);
  if (d === 1) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  return fmtDate(iso, false);
}

export function dayLabel(key) {
  const today = dayKey(new Date().toISOString());
  const yest = dayKey(new Date(Date.now() - DAY).toISOString());
  if (key === today) return 'Today';
  if (key === yest) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short' });
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

export function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Starter setup for a new Power Platform project
export const POWER_PLATFORM_TEMPLATE = {
  environments: ['Dev', 'UAT', 'Stage', 'Prod'],
  solutions: [
    { name: 'Application', categories: ['Tables', 'Columns', 'Forms', 'Views', 'Business Rules', 'Workflows', 'Business Process Flows', 'Plugins', 'Web Resources', 'Security Roles'] },
    { name: 'Flows', categories: ['Power Automate Flows', 'Connection References', 'Environment Variables'] },
    { name: 'Portal', categories: ['Site Components', 'Site Settings', 'Web Templates', 'Web Pages', 'Content Snippets', 'Table Permissions', 'Web Roles'] },
  ],
};
