// Entry module: 3D Pebble + pop game, then Supabase auth and per-user saving.
import './proto-pebble.js';
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const AUTH = (window.AUTH = { enabled: !!(url && key) });
window.dispatchEvent(new Event('p3-ready'));

if (AUTH.enabled) {
  const sb = createClient(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } });
  let uid = null, timer = null, pending = null;

  AUTH.signIn = () => sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } },
  }).then(({ error }) => { if (error) throw error; });

  AUTH.signOut = async () => { await flush(); await sb.auth.signOut(); uid = null; };

  // Save her state to her own row (row-level security: only she can read or write it).
  AUTH.push = (S) => { if (!uid) return; pending = S; clearTimeout(timer); timer = setTimeout(flush, 700); };
  async function flush() {
    if (!pending || !uid) return;
    const state = JSON.parse(JSON.stringify(pending)); pending = null;
    const { error } = await sb.from('app_state').upsert({ user_id: uid, state, updated_at: new Date().toISOString() });
    if (error) console.warn('save failed', error.message);
  }

  async function onSession(session) {
    if (!session) { uid = null; window.APP?.signedOut(); return; }
    if (uid === session.user.id) return;
    uid = session.user.id;
    const m = session.user.user_metadata || {};
    const name = String(m.given_name || m.full_name || m.name || 'there').split(' ')[0];
    const { data, error } = await sb.from('app_state').select('state').eq('user_id', uid).maybeSingle();
    if (error) console.warn('load failed', error.message);
    // tidy the ?code= from the address bar after Google sends her back
    if (location.search.includes('code=')) history.replaceState(null, '', location.pathname);
    window.APP?.signedIn(name, data?.state || null, uid);
  }

  // Product events → public.events (insert-only for the app; nobody can read raw rows through the API).
  // Sent in small batches with keepalive so the last ones survive closing the tab.
  const evBuf = []; let evT = null, evOff = false, token = null;
  sb.auth.onAuthStateChange((_e, session) => { token = session?.access_token || null; });
  function sendEv() {
    clearTimeout(evT); if (evOff || !evBuf.length) return;
    const rows = evBuf.splice(0, 40).map(e => ({ anon_id: e.anon_id, session_id: e.session_id, name: e.name, props: e.props || {} }));
    fetch(url + '/rest/v1/events', { method: 'POST', keepalive: true, headers: { apikey: key, Authorization: 'Bearer ' + (token || key), 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(rows) })
      .then(r => { if (r.status === 404) evOff = true; else if (!r.ok) r.text().then(t => console.warn('events', r.status, t)); })
      .catch(() => {});
  }
  AUTH.track = e => { if (evOff) return; evBuf.push(e); clearTimeout(evT); evT = setTimeout(sendEv, 2000); if (evBuf.length >= 20) sendEv(); };
  (window.EVQ || []).splice(0).forEach(AUTH.track);

  sb.auth.getSession().then(({ data }) => onSession(data.session));
  sb.auth.onAuthStateChange((_event, session) => { setTimeout(() => onSession(session), 0); });
  addEventListener('pagehide', () => { flush(); sendEv(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { flush(); sendEv(); } });
}
