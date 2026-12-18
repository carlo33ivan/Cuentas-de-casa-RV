// Capa de datos. Usa el MISMO proyecto de Supabase y el MISMO hogar que Menú de Casa RV
// (tablas mc_households / mc_members); los gastos viven en su propia tabla cc_docs.
// Con Supabase configurado: cuentas, hogar compartido y cambios en tiempo real.
// Los datos del hogar viven también en el teléfono (caché + cola de cambios), así que la app
// abre y se puede usar sin señal; lo pendiente se sube solo al volver la conexión.
// Sin configurar: todo se queda en este teléfono.
import { SUPABASE } from './supabase-config.js';

export const configured = !!(SUPABASE && SUPABASE.url && SUPABASE.anonKey);

/* ---------- almacén en memoria con caché local (base de los dos modos) ---------- */
const clone = v => JSON.parse(JSON.stringify(v));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }, del(k) { try { localStorage.removeItem(k); } catch (e) { } } };

function memStore(key, kind) {
  let data = ls.get(key, {});
  const subs = new Set();
  let status = kind === 'local' ? 'local' : 'connecting';
  const statusSubs = new Set();
  const save = () => ls.set(key, data);
  const notify = () => subs.forEach(f => f());
  const sub = f => { subs.add(f); setTimeout(f); return () => subs.delete(f); };
  const meta = () => ({ fromCache: status !== 'live' && status !== 'local', status });
  const apply = {
    set: (p, d) => { data[p] = clone(d); },
    merge: (p, d) => { data[p] = { ...(data[p] || {}), ...clone(d) }; },
    keys: (p, d, field) => { const o = { ...(data[p] || {}) }; o[field] = { ...(o[field] || {}), ...clone(d) }; data[p] = o; },
    del: p => { delete data[p]; },
  };
  return {
    kind, apply, notify, save,
    raw: () => data, replace(next) { data = next; save(); notify(); },
    setStatus(s) { if (s !== status) { status = s; statusSubs.forEach(f => f(s)); notify(); } },
    status: () => status, onStatus: f => { statusSubs.add(f); f(status); return () => statusSubs.delete(f); },
    watchDoc: (p, cb) => sub(() => cb(p in data ? data[p] : null, meta())),
    watchColl: (c, cb) => sub(() => {
      const n = c.split('/').length + 1;
      cb(Object.keys(data).filter(k => k.startsWith(c + '/') && k.split('/').length === n).map(k => ({ id: k.split('/').pop(), ...data[k] })), meta());
    }),
    get: async p => (p in data ? data[p] : null),
  };
}

export function localStore() {
  const m = memStore('cuentas-local-v1', 'local');
  const w = (op) => async (p, d, f) => { m.apply[op](p, d, f); m.save(); m.notify(); };
  return { ...m, loaded: () => true, set: w('set'), merge: w('merge'), update: (p, patch, field) => w('keys')(p, patch, field), del: w('del') };
}

// La tabla cc_docs aún no existe (falta correr cuentas.sql): los cambios se quedan en cola, no se pierden.
export const missingTable = e => !!e && (e.code === 'PGRST205' || e.code === '42P01' || /cc_docs/.test(e.message || ''));

/* ---------- Supabase ---------- */
let sb = null, user = null;

export async function initCloud(onUser, onRecovery) {
  const { createClient } = await import('./vendor/supabase.js');
  sb = createClient(SUPABASE.url, SUPABASE.anonKey, { auth: { storageKey: 'menu-casa-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  let lastId; // undefined hasta el primer evento
  sb.auth.onAuthStateChange((ev, session) => {
    const u = session ? session.user : null; user = u;
    if (ev === 'PASSWORD_RECOVERY') { setTimeout(() => onRecovery && onRecovery()); return; }
    const id = u ? u.id : null;
    if (id === lastId) return;
    lastId = id;
    setTimeout(() => onUser(u ? { uid: u.id, email: u.email, name: (u.user_metadata && u.user_metadata.name) || '' } : null));
  });
}

const AUTH_MSG = [
  [/anonymous sign-?ins are disabled/i, 'Falta activar "Allow anonymous sign-ins" en Supabase → Authentication → Sign In / Providers.'],
  [/invalid login credentials/i, 'Correo o contraseña incorrectos.'],
  [/email not confirmed/i, 'Falta confirmar tu correo: abre el enlace que te llegó y vuelve a entrar.'],
  [/already registered|already exists/i, 'Ya existe una cuenta con ese correo: entra con él.'],
  [/password should be|at least 6/i, 'La contraseña necesita al menos 6 caracteres.'],
  [/invalid.*email|unable to validate email/i, 'Ese correo no parece válido.'],
  [/rate limit|too many/i, 'Demasiados intentos; espera unos minutos.'],
  [/signups not allowed|signup.*disabled/i, 'En tu proyecto de Supabase están desactivados los registros nuevos (Authentication → Sign In / Providers).'],
  [/failed to fetch|network/i, 'Sin conexión. Intenta de nuevo cuando tengas señal.'],
];
export const authError = e => { const m = (e && (e.message || e.error_description)) || String(e); for (const [r, t] of AUTH_MSG) if (r.test(m)) return t; return 'No se pudo: ' + m; };
const ok = r => { if (r.error) throw r.error; return r.data; };
const here = () => location.origin + location.pathname;

// Entrar sin correo: sesión anónima de Supabase; el acceso a la casa lo da el código de invitación.
export async function signInAnon(name) {
  if (name) ls.set('menu-casa-name', name);
  const { data: { session } } = await sb.auth.getSession();
  if (session) { if (name) sb.auth.updateUser({ data: { name } }).catch(() => { }); return; }
  ok(await sb.auth.signInAnonymously({ options: { data: { name } } }));
}
export const isAnon = () => !!(user && user.is_anonymous);
export async function signIn(email, pw) { ok(await sb.auth.signInWithPassword({ email, password: pw })); }
export async function signUp(email, pw, name) {
  if (name) ls.set('menu-casa-name', name);
  const d = ok(await sb.auth.signUp({ email, password: pw, options: { data: { name }, emailRedirectTo: here() } }));
  return { needsConfirm: !d.session };
}
export async function resetPw(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: here() })); }
export async function setNewPassword(pw) { ok(await sb.auth.updateUser({ password: pw })); }
export async function logout() { await sb.auth.signOut(); }

const myName = () => (user && user.user_metadata && user.user_metadata.name) || ls.get('menu-casa-name', '') || ((user && user.email) || '').split('@')[0] || 'Alguien';

export async function myHousehold() {
  const saved = ls.get('menu-casa-hid-' + user.id, null);
  try {
    const rows = ok(await sb.from('mc_members').select('household_id, joined_at').eq('user_id', user.id).order('joined_at', { ascending: false }).limit(1));
    const hid = rows[0] ? rows[0].household_id : null;
    if (hid) ls.set('menu-casa-hid-' + user.id, hid); else ls.del('menu-casa-hid-' + user.id);
    return hid;
  } catch (e) {
    return saved; // sin señal: usa el último hogar conocido
  }
}
export async function createHousehold(name) {
  const hid = ok(await sb.rpc('mc_create_household', { p_name: name || 'Casa', p_member: myName() }));
  ls.set('menu-casa-hid-' + user.id, hid);
  return hid;
}
export async function joinHousehold(raw) {
  const code = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (code.length < 12) throw new Error('El código está incompleto.');
  const r = await sb.rpc('mc_join_household', { p_code: code, p_member: myName() });
  if (r.error) throw new Error(/not_found/.test(r.error.message) ? 'Ese código no existe. Revísalo con quien te lo mandó.' : /full/.test(r.error.message) ? 'Ese hogar ya está lleno.' : 'No se pudo unir: ' + r.error.message);
  ls.set('menu-casa-hid-' + user.id, code);
  return code;
}
export function forgetHousehold() { if (user) ls.del('menu-casa-hid-' + user.id); }

export function watchHousehold(hid, cb) {
  let alive = true;
  const load = async () => {
    try {
      const [h, m] = await Promise.all([sb.from('mc_households').select('name').eq('id', hid).maybeSingle(), sb.from('mc_members').select('user_id, name').eq('household_id', hid)]);
      if (!alive || h.error || m.error) return;
      const d = { name: h.data ? h.data.name : 'Casa', members: m.data.map(x => x.user_id), names: Object.fromEntries(m.data.map(x => [x.user_id, x.name || ''])) };
      ls.set('cuentas-hh-' + hid, d); cb(d, true);
    } catch (e) { }
  };
  const cached = ls.get('cuentas-hh-' + hid, null); if (cached) cb(cached, false);
  load();
  const ch = sb.channel('cc-members-' + hid).on('postgres_changes', { event: '*', schema: 'public', table: 'mc_members', filter: `household_id=eq.${hid}` }, load).subscribe();
  const vis = () => { if (document.visibilityState === 'visible') load(); };
  document.addEventListener('visibilitychange', vis);
  const stop = () => { alive = false; sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis); };
  stop.reload = load;
  return stop;
}

export function cloudStore(hid, onError) {
  const m = memStore('cuentas-cache-' + hid, 'cloud');
  const OUT = 'cuentas-outbox-' + hid;
  let loaded = false, outbox = ls.get(OUT, []), flushing = false, retry = null, channelOk = false, closed = false;
  const pendingPaths = () => new Set(outbox.map(o => o.p));
  const refreshStatus = () => m.setStatus(!navigator.onLine || !channelOk ? 'offline' : outbox.length ? 'saving' : 'live');

  async function send(o) {
    if (o.op === 'set') return ok(await sb.from('cc_docs').upsert({ household_id: hid, path: o.p, data: o.d, updated_at: new Date().toISOString() }));
    if (o.op === 'merge') return ok(await sb.rpc('mc_merge', { p_h: hid, p_path: o.p, p_patch: o.d }));
    if (o.op === 'keys') return ok(await sb.rpc('mc_set_keys', { p_h: hid, p_path: o.p, p_field: o.f, p_patch: o.d }));
    if (o.op === 'del') return ok(await sb.from('cc_docs').delete().eq('household_id', hid).eq('path', o.p));
  }
  const isNet = e => missingTable(e) || !navigator.onLine || /fetch|network|timeout|load failed/i.test((e && e.message) || '') || (e && (e.status === 0 || e.code === '' || e.status >= 500));
  async function flush() {
    if (flushing || closed) return; flushing = true; clearTimeout(retry);
    while (outbox.length && !closed) {
      try { await send(outbox[0]); outbox.shift(); ls.set(OUT, outbox); }
      catch (e) {
        if (isNet(e)) { retry = setTimeout(flush, 5000); break; }
        console.warn('cambio rechazado', outbox[0], e); outbox.shift(); ls.set(OUT, outbox); onError && onError(e);
      }
    }
    flushing = false; refreshStatus();
    if (!outbox.length) fetchAll();
  }
  function write(op, p, d, f) {
    m.apply[op](p, d, f); m.save(); m.notify();
    outbox.push({ op, p, d: d === undefined ? null : clone(d), f }); ls.set(OUT, outbox);
    refreshStatus(); flush();
    return Promise.resolve();
  }
  async function fetchAll() {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return; // sin sesión válida RLS devolvería vacío: no tocar la caché
      const rows = ok(await sb.from('cc_docs').select('path, data').eq('household_id', hid).range(0, 9999));
      const keep = pendingPaths(), cur = m.raw(), next = {};
      rows.forEach(r => { next[r.path] = r.data; });
      keep.forEach(p => { if (p in cur) next[p] = cur[p]; else delete next[p]; });
      loaded = true; m.replace(next);
    } catch (e) { if (!isNet(e) || missingTable(e)) onError && onError(e); }
  }
  function onChange(pl) {
    const row = pl.eventType === 'DELETE' ? pl.old : pl.new;
    if (!row || row.household_id !== hid || pendingPaths().has(row.path)) return;
    if (pl.eventType === 'DELETE') m.apply.del(row.path); else m.apply.set(row.path, row.data);
    m.save(); m.notify();
  }
  const ch = sb.channel('cc-docs-' + hid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cc_docs', filter: `household_id=eq.${hid}` }, onChange)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cc_docs', filter: `household_id=eq.${hid}` }, onChange)
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'cc_docs' }, onChange)
    .subscribe(s => { channelOk = s === 'SUBSCRIBED'; refreshStatus(); if (channelOk) { fetchAll(); flush(); } });
  const online = () => { refreshStatus(); flush(); fetchAll(); };
  const vis = () => { if (document.visibilityState === 'visible') online(); };
  addEventListener('online', online); addEventListener('offline', refreshStatus); document.addEventListener('visibilitychange', vis);
  fetchAll(); flush();

  return {
    ...m,
    set: (p, d) => write('set', p, d),
    merge: (p, d) => write('merge', p, d),
    update: (p, patch, field) => write('keys', p, patch, field),
    del: p => write('del', p),
    pending: () => outbox.length,
    loaded: () => loaded,
    close() { closed = true; clearTimeout(retry); sb.removeChannel(ch); removeEventListener('online', online); removeEventListener('offline', refreshStatus); document.removeEventListener('visibilitychange', vis); },
  };
}
