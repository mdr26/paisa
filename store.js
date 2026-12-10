// Paisa — storage. Local copy first (instant, offline), Supabase backup + SMS inbox when signed in.
import { CONFIG } from './config.js';
import { emptyState, ingest, migrate } from './engine.js';

const KEY = 'paisa.v1';

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      return migrate(JSON.parse(raw));
    }
  } catch { /* corrupted or blocked storage: start fresh */ }
  return emptyState();
}

export function saveLocal(state) {
  state.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
  return state;
}

// ---------- Supabase ----------
export const cloudConfigured = () => !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
let clientPromise = null;
function client() {
  if (!cloudConfigured()) return Promise.resolve(null);
  clientPromise ||= import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
    .then(({ createClient }) => createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    }));
  return clientPromise;
}

export async function currentEmail() {
  const sb = await client();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.user?.email || null;
}

/** Sign in with email + password, all inside the app (no email links: on iPhone they open Safari, which can't see this app's data). */
export async function signIn(email, password) {
  const sb = await client();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** First time only: create the account. Needs "Confirm email" turned off in Supabase. */
export async function signUp(email, password) {
  const sb = await client();
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) throw error;
  if (!data.session) throw new Error('Account made, but Supabase wants email confirmation. Turn off "Confirm email" (SETUP.md Step 3) and tap Sign in.');
}

export async function signOut() {
  const sb = await client();
  await sb?.auth.signOut();
}

/**
 * Pull the backup if it's newer, read new SMS from the inbox, push the result, then clear the read SMS.
 * Returns { state, added } — never throws (offline just means nothing changes).
 */
export async function sync(state) {
  try {
    const sb = await client();
    if (!sb || !(await currentEmail())) return { state, added: 0 };

    const { data: remote } = await sb.from('paisa_state').select('data, updated_at').eq('id', 1).maybeSingle();
    if (remote && remote.updated_at > (state.updatedAt || 0)) state = migrate(remote.data);

    const { data: rows, error } = await sb.from('sms_inbox').select('id, body, received_at').order('id');
    if (error) throw error;
    let added = 0;
    if (rows?.length) {
      // Date each row by when it reached Supabase, in this phone's local time (quick-adds carry no date of their own).
      const pad = (n) => String(n).padStart(2, '0');
      const items = rows.map((r) => {
        const d = new Date(r.received_at);
        return { text: r.body, ref: 'sb' + r.id,
          date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
      });
      ({ state, added } = ingest(state, items, 'shortcut'));
    }
    state = saveLocal(state);
    const { error: upErr } = await sb.from('paisa_state').upsert({ id: 1, data: state, updated_at: state.updatedAt });
    if (upErr) throw upErr;
    if (rows?.length) await sb.from('sms_inbox').delete().in('id', rows.map((r) => r.id));
    return { state, added };
  } catch (e) {
    console.warn('Paisa sync skipped:', e?.message || e);
    return { state, added: 0, error: e?.message || String(e) };
  }
}

/** Push only (after a local change). */
let pushTimer = null;
export function schedulePush(state) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    try {
      const sb = await client();
      if (!sb || !(await currentEmail())) return;
      await sb.from('paisa_state').upsert({ id: 1, data: state, updated_at: state.updatedAt });
    } catch (e) { console.warn('Paisa push skipped:', e?.message || e); }
  }, 1500);
}
