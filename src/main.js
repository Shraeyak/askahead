// Entry module: 3D Pebble + pop game, then Supabase auth and per-user saving.
import './proto-pebble.js';
import { createClient } from '@supabase/supabase-js';
import mixpanel from 'mixpanel-browser';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const AUTH = (window.AUTH = { enabled: !!(url && key) });
window.dispatchEvent(new Event('p3-ready'));

// Every product event goes to each sink: Mixpanel (funnels, retention, cohorts) and our own Supabase table (backup + /metrics.html).
const sinks = [];
AUTH.track = e => sinks.forEach(f => { try { f(e); } catch (x) { /* never break the app for analytics */ } });

// Mixpanel. The project token is public by design (it ships in every web page that uses Mixpanel).
// No name, email or phone is ever sent; ip:false stops IP-based location. distinct id = random device id, then the Supabase user id after sign-in.
const MP_TOKEN = import.meta.env.VITE_MIXPANEL_TOKEN || '';
const MP_HOST = import.meta.env.VITE_MIXPANEL_HOST || 'https://api-js.mixpanel.com';
let mpOn = false;
if (MP_TOKEN) {
  mixpanel.init(MP_TOKEN, { api_host: MP_HOST, ip: false, track_pageview: false, autocapture: false, record_sessions_percent: 0, persistence: 'localStorage', property_blacklist: ['$current_url', '$initial_referrer', '$referrer'] });
  mixpanel.register({ app: 'askahead', platform: matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'installed' : 'web' });
  mpOn = true;
  sinks.push(e => mixpanel.track(e.name, Object.assign({ anon_id: e.anon_id, session_id: e.session_id }, e.props || {})));
}
AUTH.mpIdentify = uid => { if (mpOn && uid) mixpanel.identify(uid); };
AUTH.mpReset = () => { if (mpOn) mixpanel.reset(); };


if (AUTH.enabled) {
  const sb = createClient(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } });
  let uid = null, timer = null, pending = null;

  AUTH.signIn = () => sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } },
  }).then(({ error }) => { if (error) throw error; });

  AUTH.signOut = async () => { await flush(); await sb.auth.signOut(); uid = null; AUTH.mpReset(); };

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
    AUTH.mpIdentify(uid);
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
  sinks.push(e => { if (evOff) return; evBuf.push(e); clearTimeout(evT); evT = setTimeout(sendEv, 2000); if (evBuf.length >= 20) sendEv(); });

  sb.auth.getSession().then(({ data }) => onSession(data.session));
  sb.auth.onAuthStateChange((_event, session) => { setTimeout(() => onSession(session), 0); });
  addEventListener('pagehide', () => { flush(); sendEv(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { flush(); sendEv(); } });
}

// events fired before this module loaded
(window.EVQ || []).splice(0).forEach(AUTH.track);
