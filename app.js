// Cuentas de Casa RV — quién pagó, de quién era y cuánto se deben.
// Datos: g/<id> = un gasto o un pago · meta/people = { a:{name}, b:{name}, uids:{<uid>:'a'|'b'} }
// Montos en centavos (enteros) para que las sumas no se descuadren.
import * as Y from './sync.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }, del(k) { try { localStorage.removeItem(k); } catch (e) { } } };
const MXN = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = c => MXN.format(Math.round(c) / 100);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); };
const ym = s => s.slice(0, 7);
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

const CATS = [
  ['super', '🛒', 'Súper', /s[uú]per|walmart|soriana|chedraui|costco|sam'?s|bodega|aurrer|mercado|fruta|verdura|carne|pollo|tortill|despensa|heb|la comer|city market|oxxo|7.?eleven|abarrote/i],
  ['comida', '🍽️', 'Comida fuera', /restaur|tacos?|caf[eé]|starbucks|pizza|hamburg|sushi|uber ?eats|didi ?food|rappi|comida|cena|desayuno|antojo|helado|birria|torta|lonche|mariscos/i],
  ['servicios', '💡', 'Servicios', /\bluz\b|cfe|agua|siapa|\bgas\b|internet|telmex|izzi|totalplay|megacable|tel[eé]fono|celular|recarga|netflix|spotify|disney|hbo|max\b|prime|youtube|icloud|suscrip/i],
  ['casa', '🏠', 'Casa', /renta|home ?depot|mueble|limpieza|detergente|jab[oó]n|ferreter|plomer|reparaci|decoraci|liverpool|coppel|ikea|cocina|lavander/i],
  ['auto', '⛽', 'Auto', /gasolin|pemex|\bgas ?station|estacionamiento|caseta|peaje|lavado|verificaci|tenencia|refrendo|llanta|aceite|uber\b|didi\b|taxi|camioneta|seguro del? (auto|coche|carro)/i],
  ['bebe', '🍼', 'Bebé', /beb[eé]|pa[ñn]al|f[oó]rmula|toallitas|pediatr|guarder|carriola/i],
  ['salud', '💊', 'Salud', /farmacia|doctor|m[eé]dic|consulta|dentista|laboratorio|an[aá]lisis|hospital|vitamina|guadalajara\b farm|benavides|similares/i],
  ['gustos', '🎉', 'Salidas y gustos', /cine|regalo|viaje|hotel|vuelo|concierto|fiesta|bar\b|cerveza|vino|ropa|zapato|amazon|mercado ?libre|shein/i],
  ['otro', '📦', 'Otro', null],
];
const CAT = Object.fromEntries(CATS.map(([k, e, n]) => [k, { e, n }]));
const guessCat = d => { for (const [k, , , r] of CATS) if (r && r.test(d)) return k; return ''; };

const S = { uid: '', hid: '', hh: null, names: {}, people: null, me: null, items: [], month: ym(today()), sheet: null, live: 'connecting', needsSql: false, loaded: false };
let ST = null, SUBS = [];

/* ---------- cálculo ---------- */
const other = k => (k === 'a' ? 'b' : 'a');
const nm = k => (S.people && S.people[k] && S.people[k].name) || (k === 'a' ? 'Persona 1' : 'Persona 2');
// Cuánto queda a favor de "a" con este movimiento (negativo: a favor de "b")
function favorA(g) {
  const amt = +g.amt || 0;
  if (g.t === 'pago') return g.paid === 'a' ? amt : -amt;
  const shareA = g.for === 'ab' ? amt / 2 : g.for === 'a' ? amt : 0;
  return (g.paid === 'a' ? amt : 0) - shareA;
}
const forMe = v => (S.me === 'b' ? -v : v);
const balance = () => forMe(S.items.reduce((s, g) => s + favorA(g), 0)); // >0: me deben · <0: debo
const sorted = list => [...list].sort((x, y) => (y.date || '').localeCompare(x.date || '') || (y.at || 0) - (x.at || 0));

function effectText(g) {
  const e = forMe(favorA(g)), o = nm(other(S.me));
  if (g.t === 'pago') return ['zero', 'para saldar'];
  if (Math.abs(e) < 1) return ['zero', g.for === S.me ? 'era tuyo' : `era de ${o}`];
  return e > 0 ? ['pos', `${o} te debe ${money(e)}`] : ['neg', `le debes ${money(-e)}`];
}
function rowSub(g) {
  if (g.t === 'pago') return g.paid === S.me ? `Le pagaste a ${nm(other(S.me))}` : `${nm(g.paid)} te pagó`;
  const who = g.paid === S.me ? 'Pagaste tú' : `Pagó ${nm(g.paid)}`;
  const de = g.for === 'ab' ? 'a medias' : g.for === S.me ? 'era tuyo' : `era de ${nm(g.for)}`;
  return `${who} · ${de}`;
}

/* ---------- vistas ---------- */
const app = $('#app'), fab = $('#fab');
function render() {
  if (!ST) return;
  const ready = S.loaded || S.items.length || S.people;
  if (!ready) { app.innerHTML = '<div class="load">Abriendo sus cuentas…</div>'; fab.hidden = true; return; }
  if (!S.people || !S.people.a || !S.people.b) { app.innerHTML = setupHTML(); fab.hidden = true; return; }
  if (!S.me) { app.innerHTML = whoHTML(); fab.hidden = true; return; }
  app.innerHTML = heroHTML() + `<div class="wrap">${S.needsSql ? sqlBanner() : ''}${monthHTML()}</div>`;
  fab.hidden = false;
}
const sqlBanner = () => `<div class="banner"><b>Falta un paso en Supabase.</b> Corre <code>cuentas.sql</code> en el SQL Editor (viene en el README). Lo que anotes se queda guardado en este teléfono y se sube solo en cuanto exista la tabla.</div>`;

function heroHTML() {
  const b = balance(), o = nm(other(S.me));
  const shared = S.items.filter(g => g.t !== 'pago' && ym(g.date || '') === ym(today()) && g.for === 'ab').reduce((s, g) => s + g.amt, 0);
  const sub = shared ? `Este mes llevan ${money(shared)} en gastos a medias` : 'Anota cada gasto y aquí verás el saldo al instante';
  if (Math.abs(b) < 1) return `<section class="hero even"><div class="wrap"><div class="who">${esc(o)} y tú</div><div class="big">Están a mano 🤝</div><div class="sub">${sub}</div></div></section>`;
  return `<section class="hero"><div class="wrap">
    <div class="who">${b > 0 ? `${esc(o)} te debe` : `Le debes a ${esc(o)}`}</div>
    <div class="big num">${money(Math.abs(b))}</div><div class="sub">${sub}</div>
    <div class="acts"><button class="btn lime" data-act="settle">Saldar cuentas</button></div></div></section>`;
}

function monthHTML() {
  const months = [...new Set(S.items.map(g => ym(g.date || today())))].sort();
  const first = months[0] || S.month, cur = ym(today());
  const list = sorted(S.items.filter(g => ym(g.date || '') === S.month));
  const label = parseYmd(S.month + '-01').toLocaleDateString('es-MX', { month: 'long', year: S.month.slice(0, 4) === cur.slice(0, 4) ? undefined : 'numeric' });
  const gastos = list.filter(g => g.t !== 'pago'), total = gastos.reduce((s, g) => s + g.amt, 0);
  let html = `<div class="mbar"><button class="ib" data-act="month" data-d="-1" ${S.month <= first ? 'disabled' : ''} aria-label="Mes anterior">‹</button>
    <div class="ml"><b>${esc(label)}</b><small>${gastos.length ? `${money(total)} en ${gastos.length} gasto${gastos.length === 1 ? '' : 's'}` : 'Sin gastos'}</small></div>
    <button class="ib" data-act="month" data-d="1" ${S.month >= cur ? 'disabled' : ''} aria-label="Mes siguiente">›</button></div>`;
  if (gastos.length) html += summaryHTML(gastos, total);
  if (!list.length) return html + `<div class="list"><div class="empty"><b>${S.month === cur ? 'Nada anotado este mes' : 'Ese mes no tiene movimientos'}</b>${S.month === cur ? 'Toca “Anotar gasto” cuando alguien pague algo.' : ''}</div></div>`;
  const days = {};
  list.forEach(g => { (days[g.date] = days[g.date] || []).push(g); });
  for (const d of Object.keys(days)) {
    html += `<h3 class="day">${dayLabel(d)}</h3><div class="list">${days[d].map(rowHTML).join('')}</div>`;
  }
  return html;
}
function dayLabel(d) {
  if (d === today()) return 'Hoy';
  if (d === yesterday()) return 'Ayer';
  return parseYmd(d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' });
}
function rowHTML(g) {
  const [cls, txt] = effectText(g), pay = g.t === 'pago';
  const em = pay ? '🤝' : (CAT[g.cat] || CAT.otro).e;
  const title = pay ? 'Pago para saldar' : g.desc || (CAT[g.cat] || CAT.otro).n;
  return `<button class="row" data-act="edit" data-id="${esc(g.id)}"><span class="em ${pay ? 'pay' : ''}" aria-hidden="true">${em}</span>
    <span><span class="t" style="display:block">${esc(title)}</span><span class="s" style="display:block">${esc(rowSub(g))}${g.note ? ' · ' + esc(g.note) : ''}</span></span>
    <span class="r"><b class="num">${money(g.amt)}</b>${txt ? `<span class="${cls}">${esc(txt)}</span>` : ''}</span></button>`;
}
function summaryHTML(gastos, total) {
  const paid = { a: 0, b: 0 }, cats = {};
  let shared = 0;
  gastos.forEach(g => { paid[g.paid] += g.amt; if (g.for === 'ab') shared += g.amt; cats[g.cat || 'otro'] = (cats[g.cat || 'otro'] || 0) + g.amt; });
  const me = S.me, o = other(me), max = Math.max(...Object.values(cats));
  const rows = Object.entries(cats).sort((x, y) => y[1] - x[1]).map(([k, v]) => { const c = CAT[k] || CAT.otro; return `<div class="bar"><span aria-hidden="true">${c.e}</span><span>${esc(c.n)}<span class="tk" style="display:block"><i style="width:${Math.max(3, v / max * 100)}%"></i></span></span><b class="num">${money(v)}</b></div>`; }).join('');
  return `<details class="sum"><summary>Resumen del mes</summary><div class="sumin">
    <div class="kv"><span>Gastado en total</span><b class="num">${money(total)}</b></div>
    <div class="kv"><span>A medias</span><b class="num">${money(shared)}</b></div>
    <div class="kv"><span>Pagaste tú</span><b class="num">${money(paid[me])}</b></div>
    <div class="kv"><span>Pagó ${esc(nm(o))}</span><b class="num">${money(paid[o])}</b></div>
    <div class="bars">${rows}</div></div></details>`;
}

function setupHTML() {
  const names = Object.entries(S.names || {}).filter(([id]) => id !== S.uid).map(([, n]) => n).filter(Boolean);
  const mine = (S.names && S.names[S.uid]) || ls.get('menu-casa-name', '') || '';
  const p = S.people || {};
  return `<div class="wrap" style="padding-top:22px"><div class="panel"><h3>¿Quiénes comparten los gastos?</h3>
    <p class="muted">Una sola vez. Lo ven los dos.</p>
    <form data-form="people" style="margin-top:12px">
      <div class="two"><input class="in" name="a" required maxlength="20" placeholder="Tú" value="${esc((p.a && p.a.name) || mine)}" aria-label="Tu nombre">
      <input class="in" name="b" required maxlength="20" placeholder="Tu pareja" value="${esc((p.b && p.b.name) || names[0] || '')}" aria-label="Nombre de tu pareja"></div>
      <button class="btn pri full" style="margin-top:12px">Empezar</button></form></div></div>`;
}
function whoHTML() {
  return `<div class="wrap" style="padding-top:22px"><div class="panel"><h3>¿Quién eres tú en este teléfono?</h3>
    <p class="muted">Así la app te dice “te debe” o “le debes”.</p>
    <div class="two" style="margin-top:12px"><button class="btn full" data-act="iam" data-k="a">${esc(nm('a'))}</button><button class="btn full" data-act="iam" data-k="b">${esc(nm('b'))}</button></div></div></div>`;
}

/* ---------- hojas ---------- */
const sheetBox = $('#sheet');
function openSheet(s) {
  S.sheet = s;
  if (!(history.state && history.state.sheet)) history.pushState({ sheet: 1 }, '');
  drawSheet();
}
function closeSheet() { const back = history.state && history.state.sheet; hideSheet(); if (back) history.back(); }
function hideSheet() { S.sheet = null; sheetBox.innerHTML = ''; document.body.style.overflow = ''; }
addEventListener('popstate', () => { if (S.sheet) hideSheet(); });
function drawSheet() {
  const s = S.sheet; if (!s) return;
  const inner = s.k === 'gasto' ? gastoSheet(s) : s.k === 'pago' ? pagoSheet(s) : settingsSheet();
  sheetBox.innerHTML = `<div class="veil" data-act="veil"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="shT"><div class="grip"></div>${inner}</div></div>`;
  document.body.style.overflow = 'hidden';
  if (s.k !== 'settings') { updatePreview(); const a = $('#amt'); if (a && !s.id) setTimeout(() => a.focus(), 60); }
}
const seg = (name, opts, val) => `<fieldset class="seg"><legend>${name}</legend>${opts.map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${t}</span></label>`).join('')}</fieldset>`;
const centsToInput = c => (c ? (c / 100).toFixed(2).replace(/\.00$/, '') : '');

function gastoSheet(s) {
  const g = s.id ? S.items.find(x => x.id === s.id) : null;
  const me = S.me, o = other(me);
  const v = g || { paid: me, for: 'ab', cat: '', date: today() };
  const descs = [...new Set(sorted(S.items).filter(x => x.t !== 'pago' && x.desc).map(x => x.desc))].slice(0, 30);
  return `<form data-form="gasto" autocomplete="off">
    <div class="shead"><h2 id="shT">${g ? 'Editar gasto' : 'Nuevo gasto'}</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <label class="amt"><span>$</span><input id="amt" name="amt" inputmode="decimal" placeholder="0" value="${esc(centsToInput(v.amt))}" aria-label="Monto en pesos" required><small class="calc" id="calc"></small></label>
    <input class="in" name="desc" list="descs" maxlength="60" placeholder="¿Qué fue? Súper, gasolina, pañales…" value="${esc(v.desc || '')}" aria-label="Descripción">
    <datalist id="descs">${descs.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
    <p class="q">¿Quién pagó?</p>${seg('paid', [[me, 'Yo'], [o, esc(nm(o))]], v.paid)}
    <p class="q">¿De quién es?</p>${seg('for', [['ab', 'De los dos'], [me, 'Solo mío'], [o, `Solo de ${esc(nm(o))}`]], v.for)}
    <p class="q">Categoría</p><div class="chips" role="radiogroup" aria-label="Categoría">${CATS.map(([k, e, n]) => `<label><input type="radio" name="cat" value="${k}" ${k === v.cat ? 'checked' : ''}><span>${e} ${n}</span></label>`).join('')}</div>
    <p class="q">Fecha</p><div class="drow"><button type="button" class="mini" data-act="day" data-v="${today()}">Hoy</button><button type="button" class="mini" data-act="day" data-v="${yesterday()}">Ayer</button><input class="in" type="date" name="date" value="${esc(v.date)}" max="${today()}" required aria-label="Fecha"></div>
    <div class="pv" id="pv"></div>
    <button class="btn pri full" style="min-height:54px;font-size:18px">${g ? 'Guardar cambios' : 'Guardar'}</button>
    ${g ? `<div class="acts" style="justify-content:center;margin-top:8px"><button type="button" class="link" data-act="del" style="color:var(--neg)">Borrar este gasto</button></div>` : ''}
  </form>`;
}
function pagoSheet(s) {
  const g = s.id ? S.items.find(x => x.id === s.id) : null;
  const me = S.me, o = other(me), b = balance();
  const payer = g ? g.paid : b < 0 ? me : o;
  const amt = g ? g.amt : Math.round(Math.abs(b));
  return `<form data-form="pago" autocomplete="off">
    <div class="shead"><h2 id="shT">${g ? 'Editar pago' : 'Saldar cuentas'}</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <p class="muted" style="margin:0 2px 10px">Anota cuando uno le pasa dinero al otro para quedar a mano (transferencia o efectivo).</p>
    ${seg('paid', [[me, `Yo le pagué a ${esc(nm(o))}`], [o, `${esc(nm(o))} me pagó`]], payer)}
    <label class="amt" style="margin-top:12px"><span>$</span><input id="amt" name="amt" inputmode="decimal" placeholder="0" value="${esc(centsToInput(amt))}" aria-label="Monto del pago" required><small class="calc" id="calc"></small></label>
    <input class="in" name="note" maxlength="40" placeholder="Nota (opcional): transferencia, efectivo…" value="${esc((g && g.note) || '')}" aria-label="Nota">
    <p class="q">Fecha</p><div class="drow"><button type="button" class="mini" data-act="day" data-v="${today()}">Hoy</button><button type="button" class="mini" data-act="day" data-v="${yesterday()}">Ayer</button><input class="in" type="date" name="date" value="${esc(g ? g.date : today())}" max="${today()}" required aria-label="Fecha"></div>
    <div class="pv" id="pv"></div>
    <button class="btn pri full" style="min-height:54px;font-size:18px">${g ? 'Guardar cambios' : 'Registrar pago'}</button>
    ${g ? `<div class="acts" style="justify-content:center;margin-top:8px"><button type="button" class="link" data-act="del" style="color:var(--neg)">Borrar este pago</button></div>` : ''}
  </form>`;
}
function settingsSheet() {
  const cloud = ST && ST.kind === 'cloud', hh = S.hh;
  const link = cloud ? `${location.origin}${location.pathname}?unirse=${S.hid}` : '';
  const members = hh ? (hh.members || []).map(id => esc(id === S.uid ? `${S.names[id] || 'Tú'} (tú)` : (S.names[id] || 'Alguien'))).join(' · ') : '';
  return `<div class="shead"><h2 id="shT">Ajustes</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></div>
  <div class="panel"><h3>Nombres</h3><form data-form="people"><div class="two"><input class="in" name="a" required maxlength="20" value="${esc(nm('a'))}" aria-label="Nombre 1"><input class="in" name="b" required maxlength="20" value="${esc(nm('b'))}" aria-label="Nombre 2"></div><button class="btn full" style="margin-top:10px">Guardar nombres</button></form></div>
  <div class="panel"><h3>Este teléfono es de</h3>${seg('me', [['a', esc(nm('a'))], ['b', esc(nm('b'))]], S.me)}</div>
  ${cloud ? `<div class="panel"><h3>${esc((hh && hh.name) || 'Casa')}</h3><p>${members || 'Cargando…'}</p>
    <p class="small muted">Es el mismo hogar de Menú de Casa RV. Para entrar desde otro teléfono, manda este enlace (o el código):</p><div class="code">${esc(S.hid)}</div>
    <div class="acts" style="margin-top:10px"><button class="btn" data-act="invite" data-link="${esc(link)}">${navigator.share ? 'Compartir invitación' : 'Copiar invitación'}</button></div></div>`
    : `<div class="panel"><h3>Modo local</h3><p>Todo se guarda solo en este teléfono. Para compartir con tu pareja, conecta Supabase (README).</p></div>`}
  <div class="panel"><h3>Respaldo</h3><p class="small muted">Descarga todos los movimientos en un archivo que abre Excel.</p><button class="btn" data-act="csv" style="margin-top:8px">Descargar CSV</button></div>
  ${cloud ? `<div class="acts" style="justify-content:center"><button class="link" data-act="logout">${S.confirm === 'logout' ? '¿Seguro? Toca otra vez para salir' : Y.isAnon() ? 'Salir de este teléfono' : 'Cerrar sesión'}</button></div>` : ''}`;
}

/* ---------- monto: acepta "1,250.50" o sumas como "120+35.5" ---------- */
function parseAmt(raw) {
  const s = String(raw || '').replace(/[$\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(/,/g, '.');
  if (!s) return { c: 0, sum: false };
  if (!/^[\d.+\-]+$/.test(s)) return { c: NaN, sum: false };
  const parts = s.match(/[+\-]?[^+\-]+/g) || [];
  let t = 0;
  for (const p of parts) { const n = parseFloat(p); if (!isFinite(n)) return { c: NaN, sum: false }; t += n; }
  return { c: Math.round(t * 100), sum: parts.length > 1 };
}
let catTouched = false;
function updatePreview() {
  const f = $('#sheet form'); if (!f) return;
  const fd = new FormData(f), { c, sum } = parseAmt(fd.get('amt')), pv = $('#pv'), calc = $('#calc');
  if (calc) calc.textContent = sum && c > 0 ? '= ' + money(c) : '';
  const o = nm(other(S.me));
  let cls = 'zero', txt = 'Escribe el monto';
  if (c > 0) {
    if (f.dataset.form === 'gasto') {
      const e = forMe(favorA({ amt: c, paid: fd.get('paid'), for: fd.get('for') }));
      if (Math.abs(e) < 1) { cls = 'zero'; txt = 'No genera deuda: lo pagó quien le toca'; }
      else if (e > 0) { cls = 'pos'; txt = `Con esto, ${o} te debe ${money(e)}`; }
      else { cls = 'neg'; txt = `Con esto, le debes ${money(-e)} a ${o}`; }
    } else {
      const edit = S.sheet && S.sheet.id ? S.items.find(x => x.id === S.sheet.id) : null;
      const after = balance() - (edit ? forMe(favorA(edit)) : 0) + forMe(favorA({ t: 'pago', amt: c, paid: fd.get('paid') }));
      if (Math.abs(after) < 1) { cls = 'pos'; txt = 'Quedan a mano 🤝'; }
      else if (after > 0) { cls = 'pos'; txt = `Después, ${o} te deberá ${money(after)}`; }
      else { cls = 'neg'; txt = `Después, le deberás ${money(-after)}`; }
    }
  } else if (c !== 0 || isNaN(c)) txt = 'Ese monto no se entiende';
  if (pv) { pv.className = 'pv ' + cls; pv.textContent = txt; }
}

/* ---------- escribir ---------- */
const run = p => Promise.resolve(p).catch(e => { console.warn(e); toast('No se pudo guardar'); });
function saveDoc(id, data) { run(ST.set('g/' + id, data)); }
function removeDoc(g) {
  const { id, ...data } = g;
  run(ST.del('g/' + id));
  toast(g.t === 'pago' ? 'Pago borrado' : 'Gasto borrado', { label: 'Deshacer', fn: () => run(ST.set('g/' + id, data)) });
}
function savePeople(a, b) {
  const cur = S.people || {};
  const uids = { ...(cur.uids || {}) };
  if (S.me && S.uid) uids[S.uid] = S.me;
  run(ST.set('meta/people', { a: { name: a }, b: { name: b }, uids }));
}
function setMe(k) {
  S.me = k; ls.set('cuentas-yo-' + (S.hid || 'local'), k);
  if (S.people && S.uid) run(ST.set('meta/people', { ...S.people, uids: { ...(S.people.uids || {}), [S.uid]: k } }));
  render();
}
function resolveMe() {
  const p = S.people; if (!p || !p.a) { S.me = null; return; }
  const saved = ls.get('cuentas-yo-' + (S.hid || 'local'), null);
  let k = (p.uids && p.uids[S.uid]) || saved;
  if (!k) {
    const mine = String((S.names && S.names[S.uid]) || ls.get('menu-casa-name', '') || '').trim().toLowerCase();
    if (mine) { if (nm('a').toLowerCase() === mine) k = 'a'; else if (nm('b').toLowerCase() === mine) k = 'b'; }
  }
  if (k === 'a' || k === 'b') { S.me = k; if (saved !== k) ls.set('cuentas-yo-' + (S.hid || 'local'), k); } else S.me = null;
}

/* ---------- eventos ---------- */
function shareText(text, title, url) {
  if (navigator.share) return navigator.share({ title, text, url }).catch(() => { });
  const t = `${text} ${url}`;
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Invitación copiada'), () => prompt('Copia la invitación:', t));
}
function csv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Fecha', 'Tipo', 'Descripción', 'Categoría', 'Pagó', 'De quién', 'Monto (MXN)', 'Nota']];
  sorted(S.items).reverse().forEach(g => rows.push([g.date, g.t === 'pago' ? 'Pago' : 'Gasto', g.t === 'pago' ? `${nm(g.paid)} → ${nm(other(g.paid))}` : g.desc || '', g.t === 'pago' ? '' : (CAT[g.cat] || CAT.otro).n, nm(g.paid), g.t === 'pago' ? '' : g.for === 'ab' ? 'Los dos' : nm(g.for), (g.amt / 100).toFixed(2), g.note || '']));
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `cuentas-de-casa-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const ACT = {
  add: () => { catTouched = false; openSheet({ k: 'gasto' }); },
  settle: () => openSheet({ k: 'pago' }),
  settings: () => { if (ST && S.people && S.me) openSheet({ k: 'settings' }); },
  edit: b => { const g = S.items.find(x => x.id === b.dataset.id); if (!g) return; catTouched = true; openSheet({ k: g.t === 'pago' ? 'pago' : 'gasto', id: g.id }); },
  close: () => closeSheet(),
  veil: (b, e) => { if (e.target === b) closeSheet(); },
  month: b => { const d = parseYmd(S.month + '-01'); d.setMonth(d.getMonth() + +b.dataset.d); S.month = ym(ymd(d)); render(); },
  iam: b => setMe(b.dataset.k),
  day: b => { const i = $('#sheet input[name="date"]'); if (i) i.value = b.dataset.v; },
  del: () => { const g = S.items.find(x => x.id === S.sheet.id); if (!g) return; closeSheet(); removeDoc(g); },
  invite: b => shareText('Te invito a nuestras Cuentas de Casa RV: anotamos los gastos y vemos cuánto nos debemos.', 'Cuentas de Casa RV', b.dataset.link),
  csv: () => csv(),
  logout: () => { if (S.confirm !== 'logout') { S.confirm = 'logout'; drawSheet(); setTimeout(() => { if (S.confirm === 'logout') { S.confirm = ''; if (S.sheet && S.sheet.k === 'settings') drawSheet(); } }, 4000); return; } S.confirm = ''; hideSheet(); Y.forgetHousehold(); Y.logout(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || !ACT[b.dataset.act]) return;
  ACT[b.dataset.act](b, e);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sheet) closeSheet(); });
document.addEventListener('input', e => {
  if (!e.target.closest('#sheet form')) return;
  const f = e.target.form;
  if (e.target.name === 'cat') catTouched = true;
  if (e.target.name === 'desc' && !catTouched && f) {
    const k = guessCat(e.target.value);
    f.querySelectorAll('input[name="cat"]').forEach(r => { r.checked = r.value === k; });
  }
  updatePreview();
});
document.addEventListener('change', e => {
  if (e.target.name === 'me' && e.target.closest('#sheet')) { setMe(e.target.value); toast(`Listo: este teléfono es de ${nm(e.target.value)}`); }
  else if (e.target.closest('#sheet form')) updatePreview();
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]'); if (!f || f.closest('#gate')) return;
  e.preventDefault();
  const fd = new FormData(f), k = f.dataset.form;
  if (k === 'people') {
    const a = String(fd.get('a') || '').trim(), b = String(fd.get('b') || '').trim();
    if (!a || !b) return;
    const first = !S.people;
    savePeople(a, b);
    if (first) setMe('a'); else { toast('Nombres guardados'); drawSheet(); }
    return;
  }
  const { c } = parseAmt(fd.get('amt'));
  if (!(c > 0)) { toast('Escribe un monto válido'); const a = $('#amt'); if (a) a.focus(); return; }
  if (c > 100000000) { toast('Ese monto es demasiado grande'); return; }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(fd.get('date')) ? fd.get('date') : today();
  const id = (S.sheet && S.sheet.id) || rid();
  const old = S.sheet && S.sheet.id ? S.items.find(x => x.id === id) : null;
  const base = { amt: c, date, paid: fd.get('paid') === 'b' ? 'b' : 'a', by: old ? old.by : S.uid, at: old ? old.at : Date.now() };
  if (old) base.edited = Date.now();
  if (k === 'gasto') {
    const desc = String(fd.get('desc') || '').trim().slice(0, 60);
    const fr = fd.get('for'), cat = fd.get('cat') || guessCat(desc) || 'otro';
    saveDoc(id, { ...base, t: 'gasto', desc, for: ['ab', 'a', 'b'].includes(fr) ? fr : 'ab', cat });
    toast(old ? 'Cambios guardados' : 'Gasto anotado');
  } else {
    saveDoc(id, { ...base, t: 'pago', note: String(fd.get('note') || '').trim().slice(0, 40) });
    toast(old ? 'Cambios guardados' : 'Pago registrado');
  }
  if (ym(date) !== S.month) { S.month = ym(date); }
  closeSheet(); render();
});

/* ---------- avisos ---------- */
let toastT = null;
function toast(msg, action) {
  const box = $('#toastBox'); clearTimeout(toastT);
  box.innerHTML = `<div class="toast${S.sheet ? ' top' : ''}"><span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}</div>`;
  if (action) box.querySelector('button').onclick = () => { box.innerHTML = ''; action.fn(); };
  toastT = setTimeout(() => { box.innerHTML = ''; }, action ? 6000 : 2600);
}
function setSync() {
  const el = $('#sync'); if (!el) return;
  const s = S.live;
  const [cls, t] = s === 'live' ? ['ok', 'Al día'] : s === 'saving' ? ['warn', 'Guardando…'] : s === 'offline' ? ['warn', 'Sin señal'] : s === 'local' ? ['', 'Solo aquí'] : ['', 'Conectando…'];
  el.className = 'sync ' + cls; el.textContent = t;
}

/* ---------- datos ---------- */
function subscribeAll() {
  SUBS.push(ST.onStatus(s => { S.live = s; setSync(); }));
  SUBS.push(ST.watchColl('g', list => { S.items = list.filter(g => g && g.amt > 0); if (ST.loaded()) S.loaded = true; render(); }));
  SUBS.push(ST.watchDoc('meta/people', d => { S.people = d && d.a ? d : null; if (ST.loaded()) S.loaded = true; resolveMe(); render(); if (S.sheet && S.sheet.k === 'settings') drawSheet(); }));
}

/* ---------- entrada: cuenta y hogar (el mismo de Menú de Casa RV) ---------- */
const gate = $('#gate'), gin = $('#gateIn');
const pendingJoin = (() => { const q = new URLSearchParams(location.search).get('unirse'); if (q) { ls.set('cuentas-join', q); history.replaceState(null, '', location.pathname + location.hash); } return ls.get('cuentas-join', '') || ''; })();
const showGate = html => { gin.innerHTML = `<div class="glogo"><img src="icons/cc-logo.png" alt="Cuentas de Casa RV"></div>${html}`; gate.hidden = false; };
const hideGate = () => { gate.hidden = true; };
const codeFrom = raw => { let c = String(raw || ''); const m = c.match(/unirse=([a-z0-9]+)/i); if (m) c = m[1]; return c; };
const INTRO = 'Los gastos de la casa entre los dos: quién pagó y cuánto se deben.';
function welcomeGate(msg) {
  showGate(`<h1>Cuentas de Casa RV</h1><p>${pendingJoin ? 'Te invitaron a sus cuentas de la casa.' : INTRO}</p>
  <form class="card" id="fHi"><h2>¿Cómo te llamas?</h2>
    <div class="field"><input id="gname" name="name" required maxlength="30" autocomplete="given-name" placeholder="Tu nombre" value="${esc(ls.get('menu-casa-name', ''))}" aria-label="Tu nombre"></div>
    ${pendingJoin ? '<button class="btn pri full" name="go" value="join">Entrar</button>'
      : `<div class="field"><input id="gc" name="code" autocomplete="off" placeholder="Enlace o código de su casa" aria-label="Código de invitación"></div><button class="btn pri full" name="go" value="join">Unirme a nuestra casa</button>
      <p class="small muted" style="margin:8px 0 0">Si ya usan Menú de Casa RV, es el mismo código (Ajustes del menú).</p>
      <div class="or">o, si es la primera vez</div><button class="btn full" name="go" value="new">Crear una casa nueva</button>`}
    <p class="err" id="gErr">${esc(msg || '')}</p></form>
  <div class="center"><button class="lk" id="gMail" type="button">Entrar con correo y contraseña</button></div>`);
  const err = m => { $('#gErr').textContent = m; };
  $('#gMail').onclick = () => loginGate();
  $('#fHi').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), go = (e.submitter && e.submitter.value) || 'join', name = String(f.get('name') || '').trim();
    const code = codeFrom(pendingJoin || f.get('code'));
    if (go === 'join' && !code.trim()) return err('Pega el enlace o código de su casa.');
    e.target.querySelectorAll('button').forEach(b => b.disabled = true); err('');
    S.gateBusy = true;
    try {
      await Y.signInAnon(name);
      const hid = go === 'new' ? await Y.createHousehold('Casa') : await Y.joinHousehold(code);
      ls.del('cuentas-join');
      S.gateBusy = false; enterHousehold(hid);
      toast(go === 'new' ? 'Casa creada. Invita a tu pareja desde Ajustes.' : 'Listo, ya están conectados');
    } catch (x) { S.gateBusy = false; err(x && x.message && !x.code ? x.message : Y.authError(x)); e.target.querySelectorAll('button').forEach(b => b.disabled = false); }
  };
}
function loginGate(msg) {
  showGate(`<h1>Cuentas de Casa RV</h1><p>Con la misma cuenta de Menú de Casa RV.</p>
  <form class="card" id="fLogin"><h2>Entrar</h2>
    <div class="field"><label for="ge">Correo</label><input id="ge" name="email" type="email" autocomplete="email" required></div>
    <div class="field"><label for="gp">Contraseña</label><input id="gp" name="pw" type="password" autocomplete="current-password" minlength="6" required></div>
    <button class="btn pri full" id="gGo">Entrar</button><p class="err" id="gErr">${esc(msg || '')}</p></form>
  <div class="center"><button class="lk" id="gNoMail" type="button">← Entrar sin correo</button></div>`);
  $('#gNoMail').onclick = () => welcomeGate();
  $('#fLogin').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target); $('#gGo').disabled = true; $('#gErr').textContent = '';
    try { await Y.signIn(String(f.get('email')).trim(), f.get('pw')); } catch (x) { $('#gErr').textContent = Y.authError(x); $('#gGo').disabled = false; }
  };
}
function householdGate(msg) {
  showGate(`<h1>Su casa</h1><p>Únete a la casa que ya tienen en Menú de Casa RV, o crea una.</p>
  <form class="card" id="fJoin"><h2>Unirme con un código</h2><div class="field"><label for="gc">Código o enlace de invitación</label><input id="gc" name="code" autocomplete="off" value="${esc(pendingJoin)}" required></div><button class="btn pri full">Unirme</button></form>
  <form class="card" id="fNew"><h2>Crear una casa nueva</h2><button class="btn full">Crear casa</button></form>
  <p class="err" id="gErr" style="color:#ffd2c6;text-align:center">${esc(msg || '')}</p><div class="center"><button class="lk" id="gOut" type="button">Cerrar sesión</button></div>`);
  const err = m => { $('#gErr').textContent = m; };
  $('#gOut').onclick = () => Y.logout();
  $('#fJoin').onsubmit = async e => { e.preventDefault(); try { const hid = await Y.joinHousehold(codeFrom(new FormData(e.target).get('code'))); ls.del('cuentas-join'); enterHousehold(hid); } catch (x) { err(x.message); } };
  $('#fNew').onsubmit = async e => { e.preventDefault(); try { const hid = await Y.createHousehold('Casa'); enterHousehold(hid); toast('Casa creada. Invita a tu pareja desde Ajustes.'); } catch (x) { err('No se pudo crear: ' + (x.message || x)); } };
}
let hhUnsub = null;
function stopAll() { SUBS.forEach(u => u()); SUBS = []; if (hhUnsub) hhUnsub(); hhUnsub = null; if (ST && ST.close) ST.close(); ST = null; S.items = []; S.people = null; S.me = null; S.loaded = false; S.needsSql = false; hideSheet(); }
function start() { hideGate(); subscribeAll(); render(); setSync(); }
function enterHousehold(hid) {
  stopAll(); S.hid = hid; S.live = 'connecting'; setSync();
  ST = Y.cloudStore(hid, e => {
    console.warn(e);
    if (Y.missingTable(e)) { if (!S.needsSql) { S.needsSql = true; S.loaded = true; render(); } return; }
    toast(e && e.code === '42501' ? 'Sin permiso para guardar en esta casa' : 'Un cambio no se pudo guardar');
  });
  hhUnsub = Y.watchHousehold(hid, (d, fresh) => {
    if (!d) return;
    S.hh = d; S.names = d.names || {};
    if (fresh && S.uid && d.members.length && !d.members.includes(S.uid)) { stopAll(); Y.forgetHousehold(); householdGate('Ya no eres parte de esa casa.'); return; }
    if (!S.me) resolveMe();
    render(); if (S.sheet && S.sheet.k === 'settings') drawSheet();
  });
  start();
}
async function onUser(u) {
  if (!u) { stopAll(); S.uid = ''; welcomeGate(); return; }
  S.uid = u.uid;
  if (S.gateBusy) return;
  showGate('<h1>Cuentas de Casa RV</h1><p>Abriendo sus cuentas…</p>');
  let hid = null;
  try { hid = await Y.myHousehold(); } catch (e) { }
  if (pendingJoin && pendingJoin !== hid) { try { hid = await Y.joinHousehold(pendingJoin); ls.del('cuentas-join'); toast('Te uniste a la casa'); } catch (e) { return householdGate(e.message); } }
  if (!hid) return householdGate();
  enterHousehold(hid);
}
async function boot() {
  setSync();
  if (!Y.configured) { ST = Y.localStore(); S.live = 'local'; S.uid = 'local'; S.loaded = true; start(); return; }
  try { await Y.initCloud(onUser, () => loginGate('Abre la app de Menú de Casa RV para cambiar tu contraseña.')); }
  catch (e) { console.error(e); ST = Y.localStore(); S.live = 'local'; S.uid = 'local'; S.loaded = true; start(); toast('No se pudo conectar con Supabase; modo local.'); }
}
// Al volver a la app después de un rato, el mes y el "Hoy" se actualizan solos
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3) { S.month = ym(today()); render(); } });
boot();
