import { ENLACES } from './00-registro.js';
import { $, $$, PERM, CALC, APIH_CONFIG, BIT_C, CAMBIOS, DECS, DEC_C, EST_C, FASES_ACT, FASES_PRJ, FASE_COLOR, FL, HITOS, _nrm, respSel, LOGO, RAG_C, St, avatar, by, byId, completitud, desv, esAdmin, esProp, esSB, esc, esperado, expo, fmtD, fmtDL, fmtMon, fmtTS, forecast, hitoEstado, hitosDe, hoy, icon, inArea, isDone, isLive, miUsuario, monOf, nameOf, nivelRiesgo, pct, ppInval, ragSugerido, riesgosCriticos, riesgosDe, roi, save, scope, scopeP, sum, syncFases, tipoLbl } from './01-nucleo.js';
import { AuthService, BACKEND, DataService } from './02-datos.js';

/* ============================================================
   APIH · UI: shell, router, modal/form, toasts, panel, gráficos
   ============================================================ */
export const UI = { view: 'dashboard', sel: null, tab: 'resumen', panel: innerWidth > 980, f: {}, pop: null };
export const Views = {}, Acts = {}, Chg = {};
/* V4: preferencias de UI solo en memoria de la sesión (sin localStorage) */
export function loadUI() { UI.theme = (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; applyTheme(); }
function saveUI() { }
export const F = (k, def) => (UI.f[k] = Object.assign({}, def, UI.f[k] || {}));

/* ---------- componentes pequeños ---------- */
export const ragPill = r => `<span class="rag" style="--c:${RAG_C[r] || '#8A8886'}"><i></i>${esc(r || '—')}</span>`;
export const fasePill = f => `<span class="pill" style="--c:${FASE_COLOR[f] || '#8A8886'}">${esc(f)}</span>`;
export const prioPill = p => `<span class="prio p-${esc(p)}">${p === 'Alta' ? '▲' : p === 'Baja' ? '▼' : '■'} ${esc(p || '—')}</span>`;
export const estPill = e => `<span class="pill" style="--c:${EST_C[e] || '#605E5C'}">${esc(e)}</span>`;
export const tipoPill = i => `<span class="pill tp ${esProp(i) ? 'prop' : 'prj'}">${esProp(i) ? 'Propuesta' : 'Proyecto'}</span>`;
export const prog = (v, rag, h = 6) => `<span class="prog" style="height:${h}px"><b style="width:${Math.max(0, Math.min(100, v))}%;background:${RAG_C[rag] || 'var(--pri)'}"></b></span>`;
export const estTag = (i, f) => (i.est && (i.est.includes(f) || i.est.includes('all'))) ? `<sup class="est" title="Valor estimado/demo — completar con datos reales">est.</sup>` : '';
export const empty = (t, ic = 'search') => (window.V22 && V22.empty ? V22.empty(t, ic) : `<div class="empty">${icon(ic, 28)}<p>${esc(t)}</p></div>`);
export const iniLink = (id, txt) => id ? `<a class="lnk" data-act="sel" data-t="ini" data-id="${esc(id)}">${esc(txt || nameOf(id))}</a>` : '<span class="mut">—</span>';
export function pageHead(t, sub, actions = '') { if (['hitos', 'gantt', 'proyectos'].includes(UI.view) && !/data-act="cargaxl"/.test(actions)) actions += `<span class="edit-only">${btn('Cargar Excel', 'cargaxl', { ic: 'up', title: 'Cargar planificación e hitos desde Excel (con plantilla descargable)' })}</span>`; return `<div class="ph"><div><h1>${esc(t)}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="ph-act">${actions}</div></div>`; }
export const btn = (txt, act, o = {}) => `<button class="btn ${o.cls || ''}" data-act="${act}" ${Object.entries(o.d || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')} ${o.title ? `title="${esc(o.title)}"` : ''}>${o.ic ? icon(o.ic, 15) : ''}${txt ? `<span>${txt}</span>` : ''}</button>`;
export function selOpts(list, cur, all) { return (all ? `<option value="">${esc(all)}</option>` : '') + list.filter(o => all ? (typeof o === 'object' ? o.v !== '' && o.v != null : o !== '' && o != null) : true).map(o => { const v = typeof o === 'object' ? o.v : o, t = typeof o === 'object' ? o.t : o; return `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`; }).join(''); }

/* ---------- gráficos SVG ---------- */
function donut(segs, o = {}) {
  const S = o.size || 150, th = o.th || 22, r = (S - th) / 2, C = 2 * Math.PI * r, tot = sum(segs, s => s.v) || 1; let off = 0;
  const arcs = segs.filter(s => s.v > 0).map(s => { const len = s.v / tot * C, g = segs.filter(x => x.v > 0).length > 1 ? 2 : 0; const el = `<circle cx="${S / 2}" cy="${S / 2}" r="${r}" fill="none" stroke="${s.c}" stroke-width="${th}" stroke-dasharray="${Math.max(0, len - g)} ${C - len + g}" stroke-dashoffset="${-off}" transform="rotate(-90 ${S / 2} ${S / 2})"><title>${esc(s.l)}: ${s.v}</title></circle>`; off += len; return el; }).join('');
  return `<svg class="donut" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" role="img" aria-label="${esc(o.label || 'Distribución')}"><circle cx="${S / 2}" cy="${S / 2}" r="${r}" fill="none" stroke="#EDEBE9" stroke-width="${th}"/>${arcs}<text x="50%" y="${o.sub ? '48%' : '52%'}" text-anchor="middle" dominant-baseline="middle" class="d-big">${esc(o.center ?? tot)}</text>${o.sub ? `<text x="50%" y="63%" text-anchor="middle" class="d-sub">${esc(o.sub)}</text>` : ''}</svg>`;
}
export function spark(pts, w = 80, h = 22, c = 'var(--pri)') {
  if (!pts || pts.length < 2) return `<span class="mut" style="font-size:11px">—</span>`;
  const mn = Math.min(...pts), mx = Math.max(...pts), rg = (mx - mn) || 1;
  const xy = pts.map((v, i) => [i / (pts.length - 1) * (w - 4) + 2, h - 3 - (v - mn) / rg * (h - 6)]);
  return `<svg width="${w}" height="${h}" class="spark"><polyline points="${xy.map(p => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="2.4" fill="${c}"/></svg>`;
}
export function stackBar(segs, h = 14) { const t = sum(segs, s => s.v) || 1; return `<div class="stk" style="height:${h}px">${segs.filter(s => s.v > 0).map(s => `<i style="flex:${s.v};background:${s.c}" title="${esc(s.l)}: ${s.v}"></i>`).join('')}</div>`; }
export function hbars(rows, max, fmt = v => v) { const m = max || Math.max(1, ...rows.map(r => r.v)); return rows.map(r => `<div class="hb"><span class="hb-l" title="${esc(r.l)}">${esc(r.l)}</span><span class="hb-t"><b style="width:${r.v / m * 100}%;background:${r.c || 'var(--pri)'}"></b></span><span class="hb-v">${fmt(r.v)}</span></div>`).join(''); }

/* ---------- toasts ---------- */
export function toast(msg, type = 'ok') {
  const el = document.createElement('div'); el.className = 'toast ' + type; el.innerHTML = `${icon(type === 'err' ? 'warn' : 'check', 16)}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el); const d = type === 'err' ? 6000 : 2700;   // U-10: los errores duran más
  setTimeout(() => el.classList.add('out'), d); setTimeout(() => el.remove(), d + 500);
}
export const asignar_toast = v => (toast = v);

/* ---------- modal + formularios ---------- */
export const Modal = {
  open(o) {
    const ret = $('#modal') ? this._ret : document.activeElement; this.close(); this._ret = ret;
    const m = document.createElement('div'); m.className = 'modal-bg'; m.id = 'modal';
    m.innerHTML = `<div class="modal ${o.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}"><div class="m-h"><h2>${esc(o.title)}</h2><button class="icon-btn" data-act="mclose" aria-label="Cerrar">${icon('x')}</button></div><div class="m-b">${o.body}</div><div class="m-f">${o.footer || ''}</div></div>`;
    m.addEventListener('mousedown', e => { if (e.target === m) Modal.close(); });
    document.body.appendChild(m); Modal.cur = o; const f = m.querySelector('input:not([type=hidden]),select,textarea'); if (f) setTimeout(() => f.focus(), 30);
    /* el resto de la app queda inerte mientras el diálogo está abierto (foco y lectores de pantalla) */
    ['app'].forEach(id => { const e = document.getElementById(id); if (e && e !== m) e.setAttribute('inert', ''); });
    m.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const fs = [...m.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
      if (!fs.length) return; const a = fs[0], z = fs[fs.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
  },
  close() {
    const m = $('#modal'); if (m) m.remove(); Modal.cur = null;
    const app = document.getElementById('app'); if (app) app.removeAttribute('inert');
    const r = this._ret; this._ret = null; if (r && r.isConnected && typeof r.focus === 'function') { try { r.focus(); } catch (e) { } }
  }
};
const porBuscador = () => !!(DataService.svc && DataService.svc.paginas);
/* El campo oculto guarda el código; solo se llena cuando lo escrito corresponde a una iniciativa que el servidor sugirió */
function buscadorIni(f) {
  const h = $('#f_' + f.k), q = $('#q_' + f.k), dl = $('#dl_' + f.k); if (!q || !h) return;
  let n = 0, avisado = h.value;
  const elegir = () => {
    const t = q.value.trim(), op = [...dl.options].find(o => o.value === t || o.dataset.id === t.toUpperCase());
    h.value = op ? op.dataset.id : (t && h.value && t === h.value + ' · ' + nameOf(h.value) ? h.value : '');
    if ((h.value || !t) && h.value !== avisado) { avisado = h.value; h.dispatchEvent(new Event('change')); }
    return !!h.value;
  };
  const buscar = async t => {
    const k = ++n, r = await DataService.svc.buscarIni({ q: t, sb: true, tipo: f.tipo || '' });
    if (k !== n || !dl.isConnected) return;
    dl.replaceChildren(...r.filas.map(x => { const o = document.createElement('option'); o.value = x.id + ' · ' + (x.titulo || ''); o.dataset.id = x.id; return o; }));
    if (document.activeElement === q) elegir();
  };
  const pedir = t => buscar(t).catch(e => toast('No se pudo buscar: ' + e.message, 'err'));
  q.addEventListener('focus', () => { if (!dl.options.length && !q.value) pedir(''); });
  q.addEventListener('input', () => { if (!elegir() && q.value.trim()) pedir(q.value.trim()); });
}
function fieldHTML(f, v) {
  const id = 'f_' + f.k, req = f.req ? ' <b class="req">*</b>' : '', cls = 'fld' + (f.w === 2 ? ' w2' : f.w === 3 ? ' w3' : '');
  let inp = '';
  if (f.t === 'textarea') inp = `<textarea id="${id}" name="${f.k}" rows="${f.rows || 3}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}>${esc(v ?? '')}</textarea>`;
  else if (f.t === 'ini' && porBuscador()) {   // con lectura por página la iniciativa se busca: no se arma la lista completa
    const txt = v ? v + ' · ' + nameOf(v) : '';
    return `<div class="${cls}"><label for="q_${f.k}">${esc(f.l || '')}${req}</label><input type="search" id="q_${f.k}" list="dl_${f.k}" value="${esc(txt)}" placeholder="${esc(f.blank || 'Escribe código o título…')}" autocomplete="off"><datalist id="dl_${f.k}"></datalist><input type="hidden" id="${id}" name="${f.k}" value="${esc(v ?? '')}">${f.hint ? `<small>${f.hint}</small>` : ''}</div>`;
  }
  else if (f.t === 'select' || f.t === 'ini') inp = `<select id="${id}" name="${f.k}">${selOpts(typeof f.opts === 'function' ? f.opts() : f.opts, v, f.blank)}</select>`;
  else if (f.t === 'check') inp = `<label class="chk"><input type="checkbox" id="${id}" name="${f.k}" ${v ? 'checked' : ''}> <span>${esc(f.lbl || '')}</span></label>`;
  else if (f.t === 'multi') inp = `<div class="multi" id="${id}" data-k="${f.k}">${f.opts.map(o => `<label class="chk"><input type="checkbox" value="${esc(o.v)}" ${(v || []).includes(o.v) ? 'checked' : ''}> <span>${esc(o.t)}</span></label>`).join('')}</div>`;
  else if (f.t === 'range') inp = `<div class="rng"><input type="range" id="${id}" name="${f.k}" min="${f.min ?? 0}" max="${f.max ?? 100}" step="${f.step || 1}" value="${v ?? 0}" data-rng="${esc(f.suf || '')}"><b>${v ?? 0}${f.suf || ''}</b></div>`;
  else inp = `<input id="${id}" name="${f.k}" type="${f.t || 'text'}" value="${esc(v ?? '')}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.list ? `list="dl_${f.k}"` : ''}>${f.list ? `<datalist id="dl_${f.k}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
  return `<div class="${cls}"><label for="${id}">${esc(f.l || '')}${req}</label>${inp}${f.hint ? `<small>${f.hint}</small>` : ''}</div>`;
}
export function openForm(o) {
  if (o.pres) { o.fields = [...o.fields.filter(f => f.k !== 'inPres'), { k: 'inPres', l: 'Presentación', t: 'check', lbl: 'Incluir en presentación', w: 3 }]; o.values = Object.assign({}, o.values, { inPres: (o.values || {}).inPres !== false }); }   // {title, fields:[{k,l,t,opts,req,w,...}], values, onSave(vals) -> false para no cerrar, saveLabel, wide, extra, tabs:[{k,t,secs}], tabExtra:{k:html}}
  const vals = o.values || {};
  let body = '';
  if (o.tabs) {   // formulario con pestañas: las secciones se reparten por nombre; las pestañas sin secciones llevan HTML propio (tabExtra)
    const H = {}; let cur = o.tabs[0].k;
    o.fields.forEach(f => {
      if (f.sec) { const t = o.tabs.find(t => (t.secs || []).some(x => f.sec.startsWith(x))); if (t) cur = t.k; if (!f.hide) H[cur] = (H[cur] || '') + `<div class="fsec">${esc(f.sec)}</div>`; return; }
      H[cur] = (H[cur] || '') + fieldHTML(f, vals[f.k]);
    });
    body = `<div class="ftabs" role="tablist">${o.tabs.map((t, n) => `<button type="button" role="tab" class="${n ? '' : 'on'}" data-act="ftab" data-t="${t.k}">${esc(t.t)}</button>`).join('')}</div><form id="mform">${o.tabs.map((t, n) => `<div class="ftab ${n ? '' : 'on'}" data-t="${t.k}"><div class="fgrid">${H[t.k] || ''}</div>${(o.tabExtra && o.tabExtra[t.k]) || ''}</div>`).join('')}</form>${o.extra || ''}`;
  } else {
    o.fields.forEach(f => { if (f.sec) { body += `<div class="fsec">${esc(f.sec)}</div>`; return; } body += fieldHTML(f, vals[f.k]); });
    body = `<form id="mform" class="fgrid">${body}</form>${o.extra || ''}`;
  }
  Modal.open({ title: o.title, wide: o.wide, body, footer: `${o.danger ? `<button class="btn danger left" data-act="mdanger">${icon('trash', 14)}<span>${o.danger}</span></button>` : ''}<button class="btn" data-act="mclose">Cancelar</button><button class="btn pri" data-act="msave">${esc(o.saveLabel || 'Guardar')}</button>` });
  if (porBuscador()) o.fields.filter(f => f.t === 'ini').forEach(buscadorIni);
  Modal.cur.form = o; o.inicial = readForm().out; o.registro = JSON.parse(JSON.stringify(vals));   // cómo estaba el registro al abrir
}
export const asignar_openForm = v => (openForm = v);
function readForm() {
  const o = Modal.cur.form, out = {}, errs = [];
  o.fields.forEach(f => {
    if (f.sec) return; const el = $('#f_' + f.k); if (!el) return; let v;
    if (f.t === 'check') v = el.checked; else if (f.t === 'multi') v = $$('input:checked', el).map(x => x.value);
    else if (f.t === 'number' || f.t === 'range') v = el.value === '' ? (f.vacio ?? 0) : +el.value; else v = el.value.trim();
    const q = f.t === 'ini' ? $('#q_' + f.k) : null, ver = q || el;
    if ((f.req && (v === '' || v == null)) || (q && q.value.trim() && !v)) { errs.push(f.l); ver.classList.add('bad'); } else ver.classList && ver.classList.remove('bad');   // escrito sin elegir: no se guarda sin vínculo
    out[f.k] = v;
  });
  return { out, errs };
}
export function confirmBox(msg, onYes, label = 'Confirmar', danger) {
  Modal.open({ title: 'Confirmación', body: `<p style="margin:4px 0 8px;line-height:1.5">${msg}</p>`, footer: `<button class="btn" data-act="mclose">Cancelar</button><button class="btn ${danger ? 'danger' : 'pri'}" data-act="mconfirm">${esc(label)}</button>` });
  Modal.cur.yes = onYes;
}

/* ---------- popovers ---------- */
function popToggle(id) { const was = UI.pop === id; closePops(); if (!was) { const el = $('#' + id); if (el) { el.classList.add('open'); UI.pop = id; } } syncPop(); }
export function closePops() { $$('.pop.open').forEach(p => p.classList.remove('open')); UI.pop = null; syncPop(); }
export function syncPop() { $$('[data-act=pop][data-id]').forEach(b => { const t = document.getElementById(b.dataset.id); b.setAttribute('aria-expanded', t && t.classList.contains('open') ? 'true' : 'false'); if (!b.hasAttribute('aria-haspopup')) b.setAttribute('aria-haspopup', 'true'); if (t && !b.hasAttribute('aria-controls')) b.setAttribute('aria-controls', b.dataset.id); }); }

/* ---------- descarga/exportación ---------- */
export function download(name, text, mime = 'text/plain') { const b = new Blob([text], { type: mime + ';charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
export function toCSV(rows, cols) { const q = v => { const txt0 = typeof v === 'string'; v = v == null ? '' : String(v).replace(/\r?\n/g, ' '); if (txt0 && /^[=+\-@\t\r]/.test(v)) v = "'" + v;   // F-26: evita fórmulas al abrir en Excel
      return /[",;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }; return '﻿' + [cols.map(c => q(c.h)).join(';'), ...rows.map(r => cols.map(c => q(c.f(r))).join(';'))].join('\r\n'); }
export function copyText(t) { try { navigator.clipboard.writeText(t).then(() => toast('Copiado al portapapeles')); } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copiado al portapapeles'); } catch (e2) { toast('No se pudo copiar', 'err'); } ta.remove(); } }

/* ---------- navegación ---------- */
export const NAV = [
  ['dashboard', 'Dashboard', 'dashboard'], ['cielo', 'Mi cocina', 'fork'], ['portfolio', 'Portfolio', 'portfolio'], ['proyectos', 'Proyectos', 'list'], ['propuestas', 'Propuestas', 'bulb'], ['hitos', 'Hitos', 'flag'], ['riesgos', 'Riesgos', 'shield'],
  ['roadmap', 'Roadmap', 'road'], ['hojaruta', 'Hoja de ruta', 'road'], ['gantt', 'Gantt', 'gantt'], ['fases', 'Fases', 'flag'], ['comite', 'Comité', 'users'], ['decisiones', 'Decisiones', 'gavel'], ['compromisos', 'Compromisos', 'check'], ['cambios', 'Cambios', 'refresh'], ['bitacora', 'Bitácora', 'book'], ['calendario', 'Calendario', 'cal'], ['capacidad', 'Capacidad', 'users'], ['personas', 'Personas', 'person'],
  ['presentaciones', 'Presentaciones', 'slides'], ['miconfig', 'Mi configuración', 'settings'], ['admin', 'Administración', 'settings'], ['analisis', 'Análisis', 'spark'], ['proposito', 'Para qué sirve', 'help']
];
const NAV_GRUPO = ['proyectos', 'propuestas', 'hitos', 'riesgos'];   // «Iniciativas»: un solo bloque de menú
export function navBadge(k) {
  const srv = ENLACES.contador ? ENLACES.contador(k) : null;
  if (srv !== null) return srv;
  if (DataService.sinListas && !['propuestas', 'analisis'].includes(k)) return 0;
  const L = scope();
  if (k === 'propuestas') return scopeP().filter(isLive).length;
  if (k === 'riesgos') return riesgosCriticos().length;
  if (k === 'hitos') return HITOS().filter(h => !h.completado && h.fecha < hoy() && (!byId(h.ini) || inArea(byId(h.ini)))).length;
  if (k === 'compromisos') return typeof ENLACES.acuVencidos === 'function' ? (0, ENLACES.acuVencidos)() : 0;
  if (k === 'cambios') return St.cambios ? CAMBIOS().filter(c => c.estado === 'Solicitado').length : 0;
  if (k === 'decisiones') return DECS().filter(d => d.estado === 'Pendiente').length;
  if (k === 'analisis') return typeof ENLACES.motorAlertas === 'function' ? (0, ENLACES.motorAlertas)().filter(a => a.sev === 3).length : 0;
  return 0;
}
export function go(v) { if (!Views[v]) return; UI.view = v; if (location.hash !== '#/' + v) { try { history.pushState(null, '', '#/' + v); } catch (e) { } } /* sin historial en vistas previas aisladas */ closePops(); { const ap = $('#app'); if (ap) ap.classList.remove('side-open'); const tp = $('.top'); if (tp) tp.classList.remove('gs-open'); } render(); $('#main').scrollTop = 0; }
export const asignar_go = v => (go = v);
window.addEventListener('popstate', () => { const v = (location.hash || '').replace('#/', ''); if (Views[v] && v !== UI.view) { UI.view = v; render(); } });

/* ---------- shell ---------- */
export function shell() {
  $('#app').innerHTML = `
  <a class="skip" href="#main" data-act="skipmain">Saltar al contenido</a>
  <header class="top" role="banner">
    <button class="icon-btn hamb" data-act="side" aria-label="Menú">${icon('menu', 18)}</button>
    <div class="brand" data-act="go" data-v="dashboard"><img class="brand-img" src="${LOGO.arC}" alt="Aramark"><span class="b-t app"><b>APIH</b><small>Portfolio Intelligence Hub</small></span></div>
    <button class="icon-btn gstog" data-act="gstog" aria-label="Buscar">${icon('search', 18)}</button>
    <div class="gsearch"><span class="gs-i">${icon('search', 15)}</span><input id="gs" data-key="gs" type="search" placeholder="Buscar…  ( / )  ·  Ctrl+K: pantallas y acciones" autocomplete="off" data-chg="gsearch"><div class="gs-res" id="gsres"></div></div>
    <div class="top-r">
      <button class="sync" id="syncChip" data-act="syncgo" title="Estado de la conexión"></button>
      <div class="popw"><button class="btn pri" data-act="pop" data-id="pop-new">${icon('plus', 15)}<span>Nuevo</span></button>
        <div class="pop" id="pop-new" style="right:0">
          <button data-act="new" data-t="prop">${icon('bulb', 15)} Nueva propuesta</button><button data-act="new" data-t="ini">${icon('list', 15)} Nuevo proyecto (alta directa)</button>
          <button data-act="new" data-t="risk">${icon('shield', 15)} Nuevo riesgo</button><button data-act="new" data-t="hito">${icon('flag', 15)} Nuevo hito</button>
          <button data-act="new" data-t="dec">${icon('gavel', 15)} Nueva decisión</button><button data-act="new" data-t="com">${icon('users', 15)} Nuevo comité</button></div></div>
      <div class="popw"><button class="icon-btn bell" data-act="pop" data-id="pop-bell" aria-label="Avisos y alertas">${icon('bell', 18)}<b id="bellN"></b></button><div class="pop wide" id="pop-bell" style="right:0"></div></div>
      <div class="popw"><button class="icon-btn" data-act="pop" data-id="pop-more" aria-label="Más opciones" title="Más opciones">${icon('dots', 18)}</button>
        <div class="pop more" id="pop-more">
          <div class="mo-r"><span>Interfaz</span><span class="seg" id="modeSeg"></span></div>
          <label class="areasel" title="Filtro global de área"><span>Área</span><select id="areaG" data-chg="areaG"></select></label>
          <div class="mo-r"><span class="hdate" id="hdate" title="Fecha de referencia">${icon('cal', 14)} ${fmtDL(hoy())}</span></div>
          <div id="vcBox" class="mo-r"></div>
          <button data-act="cmdk">${icon('target', 16)} Comandos rápidos</button>
          <button data-act="theme"><span id="themeBtn"></span> Cambiar tema</button>
          <button data-act="panel">${icon('panel', 16)} Panel contextual</button>
          ${AuthService.needsLogin ? `<button data-act="login">${icon('user', 16)} Iniciar sesión</button>` : ''}
        </div></div>
      <div class="usr" title="${esc(St.cfg.cargo)}">${avatar(St.cfg.usuario, 30)}<span><b>${esc(St.cfg.usuario)}</b><small>${esc(AuthService.user() ? AuthService.user().email : St.cfg.cargo.split('·')[0])}</small></span>${AuthService.provider !== 'none' && AuthService.user() ? `<button class="btn sm" data-act="sbout" title="Cerrar sesión">Salir</button>` : ''}</div>
    </div>
  </header>
  <nav class="side" id="side" aria-label="Navegación principal"></nav>
  <main id="main" tabindex="-1"></main>
  <aside id="panel" aria-label="Panel contextual"></aside>`;
}
export function renderChrome() {
  const navItem = ([k, t, ic], sub) => { const b = navBadge(k); return `<a class="nav ${sub ? 'nsub' : ''} ${UI.view === k ? 'on' : ''}" data-act="go" data-v="${k}" href="#/${k}" title="${t}"${UI.view === k ? ' aria-current="page"' : ''}>${sub ? '' : icon(ic, 18)}<span>${t}</span>${b ? `<em class="${k === 'riesgos' || k === 'hitos' || k === 'analisis' ? 'red' : ''}">${b}</em>` : ''}</a>`; };
  const navG = NAV_GRUPO.map(k => NAV.find(n => n[0] === k)), gAct = NAV_GRUPO.includes(UI.view), gOpen = UI.navOpen !== false || gAct;
  const gBadge = navG.reduce((a, n) => a + (+navBadge(n[0]) || 0), 0);
  let _ng = ''; $('#side').innerHTML = NAV.filter(n => (n[0] !== 'personas' || (0, ENLACES.esAdministra)()) && (n[0] !== 'admin' || esAdmin()) && (n[0] !== 'analisis' || (0, ENLACES.puedeVerAnalisis)()) && (n[0] !== 'cielo' || (0, ENLACES.cieloOn)()) && ((0, ENLACES.modoUI)() !== 'simple' || UI.sx || ENLACES.NAV_SIMPLE.includes(n[0]))).map(n => {
    const tg = ENLACES.NAV_GRP[n[0]] !== _ng ? (_ng = ENLACES.NAV_GRP[n[0]], '<div class="nav-t">' + _ng + '</div>') : '';
    if (NAV_GRUPO.includes(n[0])) return tg + n[0] === NAV_GRUPO[0] ? `<div class="nav-g ${gOpen ? 'open' : ''}"><button class="nav nav-gh ${gAct ? 'act' : ''}" data-act="navg" aria-expanded="${gOpen}">${icon('list', 18)}<span>Iniciativas</span>${!gOpen && gBadge ? `<em class="red">${gBadge}</em>` : ''}<i class="chv">${icon('chev', 12)}</i></button>${gOpen ? `<div class="nav-gb">${navG.map(x => navItem(x, true)).join('')}</div>` : ''}</div>` : '';
    return tg + navItem(n);
  }).join('') +
    `<div class="side-f"><img class="side-logo" src="${LOGO.bwdw}" alt="Be Well. Do Well."><div id="sideSync"></div></div>`;
  const vc = $('#vcBox'); if (vc) vc.innerHTML = (0, ENLACES.verComoHTML)();
  const ms = $('#modeSeg'); if (ms) ms.innerHTML = ['simple', 'pro'].map(m => `<button class="${(0, ENLACES.modoUI)() === m ? 'on' : ''}" data-act="modo" data-m="${m}">${m === 'simple' ? 'Simple' : 'Profesional'}</button>`).join('');
  $('#app').classList.toggle('simple', (0, ENLACES.modoUI)() === 'simple'); $('#app').classList.toggle('sx', !!UI.sx);
  const as = $('#areaG'); if (as) as.innerHTML = selOpts(['Todas', ...(0, ENLACES.areasPermitidas)()], St.cfg.areaGlobal);
  (0, ENLACES.bellPop)();   // avisos y alertas vienen calculados del servidor
  $('#app').classList.toggle('nopanel', !UI.panel || (UI.view === 'presentaciones' && !UI.sel));
  $('#app').classList.toggle('ro', (0, ENLACES.soloLectura)()); $('#app').classList.toggle('previo', !!CALC.previo);
}
export const asignar_renderChrome = v => (renderChrome = v);
/* A-01/A-02: elementos clicables no nativos (divs/spans con data-act) reciben foco y Enter/Espacio */
const KB_ACT_TAGS = 'div,span,i,g,rect,path,text,label';
function scrollHints() {   /* N-U-09: avisa cuando un tablero se desplaza horizontalmente */
  $$('#main .kanban').forEach(k => { if (k.scrollWidth > k.clientWidth + 4 && !(k.previousElementSibling && k.previousElementSibling.classList.contains('scroll-hint'))) k.insertAdjacentHTML('beforebegin', '<p class="mut scroll-hint" style="font-size:12px;margin:0 0 4px;text-align:right">Hay más columnas: desplaza horizontalmente →</p>'); });
}
function kbFocusables() { $$('#main [data-act]').forEach(el => { if (el.matches('button,a,input,select,textarea,tr,td,th') || el.tabIndex >= 0 && el.hasAttribute('tabindex')) return; if (!el.matches(KB_ACT_TAGS) || el.dataset.act === 'noop') return; el.setAttribute('tabindex', '0'); if (!el.getAttribute('role')) el.setAttribute('role', 'button'); }); }
document.addEventListener('keydown', e => { if ((e.key !== 'Enter' && e.key !== ' ') || !e.target || e.target.matches('button,a,input,select,textarea') || !e.target.dataset || !e.target.dataset.act || !e.target.closest('#main')) return; if (e.target.getAttribute('role') !== 'button') return; e.preventDefault(); e.target.click(); });
/* Sin las listas pesadas solo se dibuja lo que ya sale del servidor por página; lo demás las pide (Cargando…) */
const ESPERA = '<p class="mut" role="status" id="esperaListas">Cargando…</p>';
const SIN_LISTAS = ['proyectos', 'fases', 'dashboard', 'propuestas', 'roadmap', 'portfolio', 'gantt', 'riesgos', 'hitos', 'calendario', 'bitacora', 'compromisos', 'cambios', 'analisis', 'capacidad', 'hojaruta'];
/* Solo usan las iniciativas y lo que el servidor ya calcula sobre ellas (puntaje, compuertas, semáforo): no piden nada más */
const SOLO_INI = ['propuestas', 'proposito', 'miconfig', 'personas', 'presentaciones', 'comite', 'decisiones'];   // Comité y Decisiones piden su página o sus códigos
/* Con filtro por persona: las que el servidor resuelve completas. Las demás arman «lo de esa persona» con las listas. */
const CON_PERSONA = ['proyectos', 'fases', 'dashboard', 'portfolio', 'roadmap', 'gantt', 'bitacora', 'calendario', 'hitos', 'riesgos', 'compromisos', 'cambios', 'analisis', 'capacidad', 'hojaruta'];
const LIBRES = ['imode', 'fztab', 'fzopen', 'fzall', 'fzsel', 'go', 'sel', 'gsel', 'ficha', 'ptab', 'ftab', 'panel', 'panelx', 'unsel', 'alertgo', 'flback', 'fltab', 'pop', 'theme', 'rail', 'side', 'gstog', 'navg', 'mclose', 'spretry', 'bnoff', 'bnoff2', 'login', 'pagmas', 'kmas', 'hsmas', 'psort', 'cnav', 'calmodal', 'cmtoday', 'cmnav', 'gzoom',
  'acuv', 'chge', 'anaf', 'anagr', 'anatone', 'execcopy', 'cifrasotra', 'pagotra', 'caph', 'capopen', 'cday', 'csel', 'atab', 'dtipo', 'dest', 'pfadv', 'sxtoggle', 'hsfil', 'hrsel', 'pdens', 'pclear', 'pgrp', 'pcsv', 'pxlsx', 'pjson'];   // navegar, cambiar de pestaña y paginar no las necesita (si la pantalla resultante las necesita, las pide al dibujarse)
/* Crear o editar un registro solo necesita ese registro (las iniciativas y los comités ya están; el resto lo valida el servidor) */
const tengo = (t, id) => St[SUELTOS[t][1]].some(r => r.id === id);
const DE_UNO = { hitotoggle: 'hito', resolvedec: 'dec', acuedit: 'acu', acutoggle: 'acu', chgedit: 'chg', chgdec: 'chg' };
const deUno = (a, d) => { const t = a === 'edit' ? d.t : DE_UNO[a]; return SUELTOS[t] ? [t, d.id] : null; };
const libre = (a, d) => ['msave', 'mdanger', 'mconfirm', 'comment', 'applyrag', 'acunew', 'chgnew', 'ctoggle', 'etapaacc', 'repforma', 'copiartxt', 'grptoggle'].includes(a) || ((a === 'new' || a === 'edit') && d.t === 'com') || (a === 'new' && (!!SUELTOS[d.t] || ['prop', 'ini', 'prj'].includes(d.t)));
/* acciones sobre una iniciativa: les basta lo de ella (lo mismo que la ficha) */
const DE_INI = ['etapa', 'advance', 'estado', 'etapago', 'informe', 'reporte', 'sfnew', 'sfedit', 'fnota', 'fasefechas', 'reabrirPrj', 'reopen', 'avauto'];
const DEL_REPORTE = ['repcopy', 'repdl', 'reppng', 'reppdf'];
/* dentro de Mi cocina, con lo suyo ya cargado */
const DE_COCINA = ['cielotab', 'cocsel', 'cocpg', 'hisr', 'hiscopy', 'hisdl', 'semrep', 'cambvisto', 'tareanew', 'startip', 'pasoaj', 'misgasto', 'misgastook'];
const deIni = (a, d) => (DE_INI.includes(a) || (a === 'edit' && d.t === 'ini') ? d.id : DEL_REPORTE.includes(a) ? UI.repId : null);
const sinDatos = e => { console.error(e); toast('No se pudieron cargar los datos: recarga la página', 'err'); };
const cargarListas = () => DataService.pedirListas().then(nuevas => { if (nuevas) render(); }, sinDatos);
let enEspera = false;   // una sola acción esperando: un segundo clic no la repite
function trasListas(fn) {
  toast('Cargando…'); if (enEspera) return; enEspera = true;
  DataService.pedirListas().then(() => { enEspera = false; fn(); render(); }, e => { enEspera = false; sinDatos(e); });
}
export const conListas = fn => (DataService.sinListas ? trasListas(fn) : fn());   // para lo que no entra por un clic (arrastrar)
/* Exportaciones: cada una con las listas que arma su archivo, sin dejarlas cargadas */
const TODAS = ['riesgos', 'hitos', 'decisiones', 'compromisos', 'cambios'];
const EXPORTA = { riskcsv: ['riesgos'], hitocsv: ['hitos'], roadcsv: TODAS, capcsv: TODAS, perscsv: TODAS };
/* La acción corre cuando está lo que necesita: nada, su registro (se pide por código) o las listas */
function conLoSuyo(a, d, fn) {
  if (!DataService.sinListas || LIBRES.includes(a) || libre(a, d) || (UI.view === 'cielo' && St.cocina && DE_COCINA.includes(a))) return fn();
  if (EXPORTA[a]) {
    toast('Cargando…'); if (enEspera) return; enEspera = true;
    return DataService.prestadas(EXPORTA[a], fn).then(() => { enEspera = false; }, e => { enEspera = false; sinDatos(e); });
  }
  const ini = deIni(a, d);
  if (ini && byId(ini)) return conFicha(ini, fn);
  const u = deUno(a, d);
  if (!u) return trasListas(fn);
  if (tengo(...u)) return fn();
  toast('Cargando…'); if (enEspera) return; enEspera = true;
  const svc = DataService.svc;
  svc.porCodigo([SUELTOS[u[0]][0]], [u[1]]).then(r => {
    svc._sueltos(r).forEach(y => sumar(y.coll, y.objeto, y.puedeEditar)); enEspera = false;
    if (tengo(...u)) fn(); else trasListas(fn);
    render();
  }, e => { enEspera = false; sinDatos(e); });
}
/* Sin las listas, el panel y la ficha de una iniciativa piden solo lo suyo (una vez por juego de datos); devuelve true mientras falta */
function faltaFicha(id) {
  if (St.fichas && St.fichas.has(id)) return false;
  const svc = DataService.svc;
  traer('ficha:' + id, () => svc.ficha(id).catch(e => { console.error(e); cargarListas(); return null; }),   // si falla, se traen las listas como antes
    filas => { if (filas) sumarFicha(id, filas); });
  return true;
}
function sumarFicha(id, filas) { filas.forEach(x => sumar(x.coll, x.objeto, x.puedeEditar)); St.bitacora.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0)); (St.fichas || (St.fichas = new Set())).add(id); }
function conFicha(id, fn) {
  if (St.fichas && St.fichas.has(id)) return fn();
  toast('Cargando…'); if (enEspera) return; enEspera = true;
  DataService.svc.ficha(id).then(filas => { enEspera = false; sumarFicha(id, filas); fn(); render(); }, e => { console.error(e); enEspera = false; trasListas(fn); });
}
/* Mi cocina solo necesita lo de los proyectos que lidera la persona y sus compromisos */
function faltaCocina() {
  if (!DataService.sinListas || St.cocina) return false;   // con las listas ya cargadas no hay nada que pedir
  const svc = DataService.svc, yo = _nrm(miUsuario()), mias = St.ini.filter(i => _nrm(i.lider) === yo && !esProp(i)).map(i => i.id);
  /* bitácora: lo de este mes (misiones) y lo posterior a la última visita (qué cambió) */
  const mes = hoy().slice(0, 7) + '-01', visita = (ENLACES.cfgUOf(miUsuario()).sem || {}).visita, desde = visita && visita < mes ? visita : mes;
  traer('cocina', () => Promise.all([svc.hijas(mias, desde), svc.misCompromisos()]).catch(e => { console.error(e); cargarListas(); return null; }),
    r => { if (!r) return; r.flat().forEach(x => sumar(x.coll, x.objeto, x.puedeEditar)); St.cocina = true; });
  return true;
}
/* Tablero por fase y Fases muestran pocas iniciativas: se piden los hitos, riesgos y demás solo de esas. Devuelve true mientras faltan. */
ENLACES.faltanHijas = ids => {
  if (!DataService.sinListas) return false;
  DataService.usoServidor = true;
  const ya = St.hijasDe || (St.hijasDe = new Set()), faltan = ids.filter(id => !ya.has(id) && !(St.fichas && St.fichas.has(id)));
  if (!faltan.length) return false;
  traer('hijas:' + faltan.join(), () => DataService.svc.hijas(faltan, hoy()).catch(e => { console.error(e); cargarListas(); return null; }),
    r => { if (!r) return; r.forEach(x => sumar(x.coll, x.objeto, x.puedeEditar)); faltan.forEach(id => ya.add(id)); });
  return true;
};
/* Inicio y las vistas de cartera arman «lo de esa persona»: necesita saber en qué iniciativas responde algo */
function faltaDePersona() {
  const n = respSel();
  if (!SOLO_INI.includes(UI.view) && !['dashboard', 'portfolio', 'roadmap', 'gantt', 'bitacora', 'calendario', 'ficha'].includes(UI.view)) return false;
  return pedirDePersona(n);
}
ENLACES.pedirDePersona = pedirDePersona;
function pedirDePersona(n) {
  if (!n || !DataService.sinListas || (St.dePersona || {})[n]) return false;
  traer('de:' + n, () => DataService.svc.iniciativasDe(n).catch(e => { console.error(e); cargarListas(); return null; }),
    ids => { if (ids) St.dePersona = Object.assign({}, St.dePersona, { [n]: ids }); });
  return true;
}
function cuerpo(v) {
  const m = $('#main');
  if (!DataService.sinListas) return v.render();
  if (UI.view === 'ficha') {
    if (faltaDePersona()) return ESPERA;
    const id = UI.fichaId;
    if (id && byId(id) && faltaFicha(id)) return m.dataset.ficha === id ? m.innerHTML : ESPERA;   // al releer no se borra lo que ya se ve
    m.dataset.ficha = id || ''; return v.render();
  }
  m.dataset.ficha = '';
  if (UI.view === 'cielo') {   // «Ver como» incluido (lo resuelve el servidor); con persona filtrada, además, en qué iniciativas participa
    if (pedirDePersona(respSel()) || faltaCocina()) return m.dataset.cocina ? m.innerHTML : ESPERA;
    m.dataset.cocina = '1'; return v.render();
  }
  m.dataset.cocina = '';
  if (UI.view === 'admin' && F('adm', { tab: 'param' }).tab !== 'dat') return v.render();   // solo «Datos y exportación» usa las listas («Calidad de datos» trae la completitud calculada)
  if (SOLO_INI.includes(UI.view)) return faltaDePersona() ? ESPERA : v.render();
  if (SIN_LISTAS.includes(UI.view) && (!respSel() || CON_PERSONA.includes(UI.view))) {
    if (faltaDePersona()) return ESPERA;
    DataService.usoServidor = false;
    const h = v.render();
    if (DataService.usoServidor || CALC.pendCalc) return h;   // con los cálculos en camino solo hay esqueleto: aún no se sabe qué necesita
  }
  cargarListas();
  return ESPERA;
}
/* los filtros se aplican de inmediato; cualquier otra edición o búsqueda espera las listas y se repite */
function espera(el, tipo) {
  const a = el.dataset.chg;
  if (!DataService.sinListas || ['flt', 'areaG', 'respG', 'pcol', 'ptipo'].includes(a) || libre(a, el.dataset) || (UI.view === 'cielo' && St.cocina && DE_COCINA.includes(a))) return false;
  const u = deUno(a, el.dataset); if (u && tengo(...u)) return false;
  const valor = el.value, marcado = el.checked;
  conLoSuyo(a, el.dataset, () => { if (!el.isConnected) return; el.value = valor; el.checked = marcado; el.dispatchEvent(new Event(tipo, { bubbles: true })); });
  return true;
}
export function render() {
  syncFases(); ppInval(); try { if (!CALC.previo) (0, ENLACES.mantenerSrv)(); } catch (e) { console.error(e); } try { if (typeof ENLACES.chkInsignias === 'function' && !UI.bdPrev && !CALC.previo && !DataService.sinListas) (0, ENLACES.chkInsignias)(); } catch (e) { } (0, ENLACES.guardAdmin)(); (0, ENLACES.guardAcceso)();
  const v = Views[UI.view]; if (!v) return;
  const act = document.activeElement, key = act && act.dataset ? act.dataset.key : null, ss = act && act.selectionStart != null ? [act.selectionStart, act.selectionEnd] : null;
  const keep = {}; $$('[data-keep]').forEach(e => keep[e.dataset.keep] = [e.scrollLeft, e.scrollTop]);
  const mn = $('#main'), sc = mn.scrollTop;
  try { mn.innerHTML = (FL.verComo ? '<div class="note" role="status" style="margin:0 0 8px;position:sticky;top:0;z-index:5;background:#FFF4CE;border:1px solid #E0C060;color:#4A3600"><span>Viendo como <b>' + esc(FL.verComo) + '</b> (simulación) · <button class="lnk" data-act="vercomo" data-n="">Volver a mi usuario</button></span></div>' : '') + crumbs() + '<div id="bannerBox">' + banner() + '</div>' + (0, ENLACES.filtrosHTML)() + (0, ENLACES.guiaHTML)() + cuerpo(v);  kbFocusables(); scrollHints(); } catch (e) { console.error(e); mn.innerHTML = `<div class="empty">${icon('warn', 28)}<p>Error al renderizar la vista: ${esc(e.message)}</p></div>`; }
  mn.scrollTop = sc;
  $$('[data-keep]').forEach(e => { const k = keep[e.dataset.keep]; if (k) { e.scrollLeft = k[0]; e.scrollTop = k[1]; } });
  fitMain(); try { (0, ENLACES.simplify)(); } catch (e) { console.error(e); } try { (0, ENLACES.incMarks)(); } catch (e) { console.error(e); } try { (0, ENLACES.presLayout)(); } catch (e) { console.error(e); } try { (0, ENLACES.cocFit)(); } catch (e) { console.error(e); }
  try { v.after && v.after(); } catch (e) { console.error(e); }
  if (key) { const el = $(`[data-key="${key}"]`); if (el && el !== document.activeElement) { el.focus(); if (ss && el.setSelectionRange) try { el.setSelectionRange(ss[0], ss[1]); } catch (e) { } } }
  document.title = 'APIH · ' + (NAV.find(n => n[0] === UI.view) || [0, ''])[1];
  renderChrome(); renderPanel(); updateSyncUI(); try { (0, ENLACES.ampliable)(); } catch (e) { }
}
export const asignar_render = v => (render = v);
/* páginas cortas: el bloque más alto de la vista se desplaza dentro de su caja en vez de alargar la página */
export function fitMain() {
  const mn = $('#main'); if (!mn) return;
  const skip = e => e.id === 'bannerBox' || /\b(crumbs|ph|flt-bar|guia|guia-min|kpis|strip|banner|fit)\b/.test(e.className || '');
  [...mn.children].filter(e => !skip(e) && e.offsetHeight > 0).forEach(e => { if (e.offsetHeight > 220) e.classList.add('fit'); });
}
export const asignar_fitMain = v => (fitMain = v);
/* A-1: saneamiento de ids y enums en todas las fuentes (remoto, importaciones, archivos, Excel).
   Ids: solo [A-Za-z0-9_-]. Enums: sin <>"`=\ . Aplicado a la misma transformación en todas las filas,
   así que las referencias (ini, comite, subfase, deps) siguen coincidiendo. El texto libre se escapa al render. */
const SAN_DTK = ['fecha', 'fechaReal', 'inicioPlan', 'finPlan', 'finEst', 'inicio', 'fin', 'creada', 'faseDesde', 'inicioReal', 'finReal', 'fRev', 'fIdent', 'limite', 'fResol', 'fNue', 'fAnt', 'estadoRev'];
const sanDate = v => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return v; const y = +v.slice(0, 4); return y < 1900 ? '1900-01-01' : y > 2100 ? '2100-12-31' : v; };   // N-S-03: fechas guardadas fuera de rango se acotan
const SAN_IDK = ['id', 'ini', 'comite', 'subfase', 'proyecto'], SAN_ENK = ['fase', 'estado', 'tipo', 'rag', 'prioridad', 'moneda', 'area', 'categoria', 'cat', 'dueno', 'resp', 'lider', 'sponsor', 'negocio', 'proveedor', 'origen'];
const sanId = s => typeof s === 'string' ? s.replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 30) : s;
const sanEnum = s => typeof s === 'string' ? s.replace(/[<>"`=\\]/g, '') : s;
function sanRow(r) { if (!r || typeof r !== 'object' || Array.isArray(r)) return r;
  Object.keys(r).forEach(k => { const v = r[k];
    if (SAN_IDK.includes(k)) { if (typeof v === 'string') r[k] = sanId(v); }
    else if (SAN_ENK.includes(k)) { if (typeof v === 'string') r[k] = sanEnum(v); }
    else if (SAN_DTK.includes(k)) { if (typeof v === 'string') r[k] = sanDate(v); }
    else if (k === 'deps' && Array.isArray(v)) r[k] = v.map(d => typeof d === 'string' ? sanId(d) : d);
    else if (k === 'subfases' && Array.isArray(v)) v.forEach(sanRow); });
  return r; }
export function sanSt(S) { ['ini', 'hitos', 'riesgos', 'decisiones', 'comites', 'compromisos', 'cambios', 'bitacora', 'notas', 'eventos'].forEach(k => { if (Array.isArray(S[k])) S[k].forEach(sanRow); }); return S; }
ENLACES.sanSt = sanSt;
export function refresh() { sanSt(St); save(); render(); try { if (typeof ENLACES.chkInsignias === 'function') (0, ENLACES.chkInsignias)(); } catch (e) { } }
export const asignar_refresh = v => (refresh = v);

/* ---------- panel contextual ---------- */
export function selectEntity(t, id, tab) { UI.sel = { t, id }; if (tab) UI.tab = tab; else if (t === 'ini') UI.tab = UI.tab || 'resumen'; UI.panel = true; render(); if (t === 'ini') requestAnimationFrame(() => { const c = document.querySelector('.icard.sel'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center', inline: 'nearest' }); }); }
/* Panel de un hito, riesgo o decisión que el navegador no tiene (una tabla paginada puede mostrarlo): se pide por código y se
 * suma a las listas. No se reescribe: los registros de negocio solo se guardan con comandos del servidor. */
const SUELTOS = { hito: ['APIH_Hitos', 'hitos'], risk: ['APIH_Riesgos', 'riesgos'], dec: ['APIH_Decisiones', 'decisiones'], acu: ['APIH_Compromisos', 'compromisos'], chg: ['APIH_Cambios', 'cambios'] }, pedidos = new Map();
function sumar(coll, objeto, puedeEditar) { if (!St[coll].some(y => y.id === objeto.id)) { sanSt({ [coll]: [objeto] }); St[coll].push(objeto); PERM.edit.set(objeto.id, puedeEditar); } }
/* Pide una sola vez por juego de datos; devuelve true mientras la respuesta no llega (si no vino, no existe o no es visible) */
function traer(k, pedir, aplicar) {
  const datos = St, p = pedidos.get(k);
  if (p && p.datos === datos) return p.pidiendo;
  const estado = { datos, pidiendo: true }; pedidos.set(k, estado);
  pedir().then(r => { estado.pidiendo = false; if (St === datos) aplicar(r); })
    .catch(e => { estado.pidiendo = false; pedidos.delete(k); toast(e.detalle || e.message, 'err'); }).finally(() => render());
  return true;
}
function pedirSuelto(sel) {
  const c = sel && SUELTOS[sel.t], svc = DataService.svc;
  if (!c || !svc || !svc.paginas || St[c[1]].some(r => r.id === sel.id)) return false;
  return traer(sel.t + ':' + sel.id, () => svc.porCodigo([c[0]], [sel.id]), r => svc._sueltos(r).forEach(y => sumar(y.coll, y.objeto, y.puedeEditar)));
}
/* Las filas que una tarjeta del servidor nombra y el navegador no tiene */
export function pedirVarios(t, ids) {
  const c = SUELTOS[t], svc = DataService.svc;
  if (!c || !svc || !svc.paginas) return;
  const faltan = ids.filter(id => !St[c[1]].some(r => r.id === id));
  if (faltan.length) traer(t + ':' + faltan.join(), () => svc.porCodigo([c[0]], faltan), r => svc._sueltos(r).forEach(y => sumar(y.coll, y.objeto, y.puedeEditar)));
}
/* Lo mismo para una iniciativa completa (panel y ficha): ella, lo que cuelga de ella y aquellas de las que depende */
export function pedirFicha(id) {
  const svc = DataService.svc;
  if (!id || !svc || !svc.paginas || byId(id)) return false;
  return traer('ficha:' + id, () => svc.ficha(id), filas => { filas.forEach(x => sumar(x.coll, x.objeto, x.puedeEditar)); St.bitacora.sort((a, b) => (a.ts < b.ts ? 1 : -1)); });
}
/* Con lectura por página las señales se piden por iniciativa: la del panel que se abre (las ya abiertas vuelven con cada relectura) */
const senalesEnCamino = new Set();
function faltaSenales(id) {
  const svc = DataService.svc;
  if (!svc || !svc.paginas) return false;
  (DataService.senalesDe || (DataService.senalesDe = new Set())).add(id);
  if ((CALC.senales || {})[id]) return false;
  if (!senalesEnCamino.has(id)) {
    senalesEnCamino.add(id);
    svc.rpc('apih_trabajo', { p_filtros: { senales: [id] } }).catch(e => { console.error(e); return null; })
      .then(r => { senalesEnCamino.delete(id); CALC.senales = Object.assign({}, CALC.senales, { [id]: (r && r.senales[id]) || [] }); render(); });
  }
  return true;
}
function renderPanel() {
  const p = $('#panel'); if (!p) return; const s = UI.sel; let h = '';
  const espera = '<p class="mut" role="status">Cargando…</p>', ini = s && s.t === 'ini' && byId(s.id) ? s.id : '', de = DataService.sinListas ? ini : '';
  if (s && pedirDePersona(respSel())) { p.innerHTML = espera; return; }   // con persona filtrada se necesita saber en qué iniciativas participa
  const sinFicha = de && faltaFicha(de), sinSenales = ini && faltaSenales(ini);   // se piden a la vez
  if (sinFicha || sinSenales) { if (p.dataset.ini !== ini) p.innerHTML = espera; return; }
  p.dataset.ini = ini;
  try {
    if (s && s.t === 'ini' && byId(s.id)) h = panelIni(byId(s.id));
    else if (s && s.t === 'risk' && St.riesgos.find(r => r.id === s.id)) h = panelRisk(St.riesgos.find(r => r.id === s.id));
    else if (s && s.t === 'hito' && St.hitos.find(r => r.id === s.id)) h = panelHito(St.hitos.find(r => r.id === s.id));
    else if (s && s.t === 'dec' && St.decisiones.find(r => r.id === s.id)) h = panelDec(St.decisiones.find(r => r.id === s.id));
    else if (s && (s.t === 'ini' ? pedirFicha(s.id) : pedirSuelto(s))) h = '<div class="empty" aria-live="polite">Cargando…</div>';
    else h = panelHome();
  } catch (e) { console.error(e); h = `<div class="empty">${esc(e.message)}</div>`; }
  const sc = $('.pn-b', p) ? $('.pn-b', p).scrollTop : 0;
  p.innerHTML = h; const b = $('.pn-b', p); if (b) b.scrollTop = sc;
}
export function pnHead(kicker, title, pills, actions) { return `<div class="pn-h"><div class="pn-k">${kicker}<button class="icon-btn sm" data-act="panelx" title="Cerrar panel" aria-label="Cerrar panel">${icon('x', 15)}</button></div><h3>${title}</h3><div class="pn-p">${pills || ''}</div><div class="pn-a">${actions || ''}</div></div>`; }
export const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
function panelHome() {
  const me = miUsuario(), mine = St.ini.filter(i => i.lider === me && isLive(i) && FASES_ACT.includes(i.fase));
  const al = typeof ENLACES.motorAlertas === 'function' ? (0, ENLACES.motorAlertas)().slice(0, 5) : [];
  return `<div class="pn-h"><div class="pn-k">Panel contextual<button class="icon-btn sm" data-act="panelx" title="Cerrar panel" aria-label="Cerrar panel">${icon('x', 15)}</button></div><h3>Resumen del portafolio</h3><p class="mut" style="margin:4px 0 0;font-size:12px">Selecciona un proyecto, propuesta, riesgo, hito o decisión para ver su detalle aquí.</p></div>
  <div class="pn-b"><div class="pn-sec"><h4>Alertas de reglas</h4>${al.map(a => `<button class="al" data-act="alertgo" data-id="${esc(a.ini || '')}"><span class="sev s-${a.sev}"></span><span><b>${esc(a.titulo)}</b><small>${esc(a.grupo)}${a.ini ? ' · ' + esc(nameOf(a.ini)) : ''}</small></span></button>`).join('') || '<p class="mut">Sin alertas.</p>'}</div>
  <div class="pn-sec"><h4>Mis proyectos activos (${mine.length})</h4>${mine.slice(0, 6).map(i => `<button class="al" data-act="sel" data-t="ini" data-id="${i.id}">${ragPill(i.rag)}<span><b>${esc(i.titulo)}</b><small>${pct(i.avance)} · fin ${fmtD(forecast(i))}</small></span></button>`).join('') || '<p class="mut">—</p>'}</div>
  <div class="pn-sec"><h4>Atajos</h4><div class="chips">${btn('Nuevo riesgo', 'new', { d: { t: 'risk' }, ic: 'shield' })}${btn('Nueva decisión', 'new', { d: { t: 'dec' }, ic: 'gavel' })}${btn('Ver análisis', 'go', { d: { v: 'analisis' }, ic: 'spark' })}</div></div></div>`;
}
export function panelIni(i) {
  const PR = esProp(i);
  const tabs = [['resumen', 'Resumen'], ['hitos', 'Hitos (' + hitosDe(i.id).length + ')'], ['riesgos', 'Riesgos (' + riesgosDe(i.id).length + ')'], ['actividad', 'Actividad'], ['alertas', 'Alertas']];
  if (APIH_CONFIG.analisis === false) tabs.splice(tabs.findIndex(t => t[0] === 'alertas'), 1);
  const t = tabs.some(x => x[0] === UI.tab) ? UI.tab : 'resumen';
  let b = '';
  if (t === 'resumen' && PR) { b = (0, ENLACES.propResumen)(i); }
  else if (t === 'resumen') {
    const sug = ragSugerido(i), c = completitud(i), r = roi(i), f = forecast(i), d = desv(i);
    const idx = FASES_PRJ.indexOf(i.fase), nxt = FASES_PRJ[idx + 1];
    b = `${i.propuestaOrigen ? `<div class="pn-sec"><div class="note">${icon('bulb', 14)}<span>Nació de la propuesta ${iniLink(i.propuestaOrigen, i.propuestaOrigen + ' · ' + nameOf(i.propuestaOrigen))}</span></div></div>` : ''}${i.estadoMotivo ? `<div class="pn-sec"><div class="note warn">${icon('warn', 14)}<span><b>${esc(i.estado)}:</b> ${esc(i.estadoMotivo)}${i.estadoRev ? ' · revisión ' + fmtD(i.estadoRev) : ''}</span></div></div>` : ''}<div class="pn-sec"><div class="flow">${FASES_PRJ.map((x, k) => `<span class="${k < idx ? 'done' : k === idx ? 'cur' : ''}" title="${x}"></span>`).join('')}</div><div class="flow-l"><span>${i.fase}</span>${nxt && !isDone(i) ? `<a class="lnk" data-act="advance" data-id="${i.id}">Avanzar a ${nxt} →</a>` : ''}</div></div>
    <div class="pn-sec"><p class="desc">${esc(i.resumen || i.desc || 'Sin descripción.')}</p>${i.issue ? `<div class="note warn">${icon('warn', 14)} <span><b>Issue:</b> ${esc(i.issue)}</span></div>` : ''}</div>
    <div class="pn-sec"><div class="kvs mxk"><div class="mx-g"><h5>Avance</h5><div class="mx-t"><div><span>Real</span><b>${pct(i.avance)}</b>${prog(i.avance, i.rag, 5)}</div><div><span>Esperado</span><b>${FASES_ACT.includes(i.fase) ? pct(esperado(i)) : '—'}</b><small>según plan</small></div></div></div>
    <div class="mx-g"><h5>Finanzas</h5><div class="mx-t"><div><span>Presupuesto</span><b>${fmtMon(i.presupuesto, monOf(i)) + estTag(i, 'presupuesto')}</b></div><div><span>Consumido</span><b>${fmtMon(i.gastado, monOf(i))}</b><small>${i.presupuesto ? Math.round(i.gastado / i.presupuesto * 100) : 0}% del presupuesto</small></div><div><span>Beneficio esperado</span><b>${fmtMon(i.beneficio, monOf(i)) + estTag(i, 'beneficio')}</b></div><div><span>ROI</span><b>${r == null ? '—' : Math.round(r) + '%'}</b></div></div></div>
    <div class="mx-g"><h5>Plazos<em>${(St.cambios || []).filter(c => c.ini === i.id && c.estado === 'Aprobado').length} cambios aprobados</em></h5><div class="mx-t"><div><span>Inicio plan</span><b>${fmtD(i.inicioPlan)}</b></div><div><span>Fin plan</span><b>${fmtD(i.finPlan)}</b></div><div><span>Fin proyectado</span><b>${fmtD(f)}</b></div><div><span>Desviación</span><b>${d ? `<span style="color:var(--red)">+${d} d</span>` : '0 d'}</b></div></div></div></div></div>
    ${(0, ENLACES.controlHTML)(i)}<div class="pn-sec"><div class="kvs">${i.tipoIni ? kv('Tipo', esc(i.tipoIni)) : ''}${kv('Sponsor', esc(i.sponsor || '—') + estTag(i, 'sponsor'))}${kv('Líder', esc(i.lider || '—'))}${kv('Resp. negocio', esc(i.negocio || '—'))}${kv('Área', esc(i.area))}${kv('Categoría', esc(i.categoria))}${kv('Clasificación', esc(i.clasif) + ' · ' + esc(i.gasto))}${kv('Proveedor', esc(i.proveedor || '—'))}${kv('Origen', i.origen === 'real' ? 'Gene (real)' : i.origen === 'propuesta' ? 'Gene (propuesta)' : 'Demo / contexto')}</div></div>
    <div class="pn-sec"><h4>Salud (RAG)</h4><div class="rag-cmp">${ragPill(i.rag)} <span class="mut">actual</span> ${icon('chev', 13)} ${ragPill(sug.rag)} <span class="mut">sugerido</span></div>${sug.why.length ? `<small class="mut">Por: ${esc(sug.why.join(', '))}</small>` : '<small class="mut">Sin señales de alerta.</small>'}${sug.rag !== i.rag ? `<div style="margin-top:6px">${btn('Aplicar RAG sugerido', 'applyrag', { d: { id: i.id, rag: sug.rag }, cls: 'sm' })}</div>` : ''}</div>
    ${i.deps.length ? `<div class="pn-sec"><h4>Dependencias</h4>${i.deps.map(d => { const x = byId(d); return x ? `<button class="al" data-act="sel" data-t="ini" data-id="${x.id}">${ragPill(x.rag)}<span><b>${esc(x.titulo)}</b><small>${x.fase} · fin ${fmtD(forecast(x))}</small></span></button>` : ''; }).join('')}</div>` : ''}
    ${(() => { const dn = St.ini.filter(x => x.deps.includes(i.id)); return dn.length ? `<div class="pn-sec"><h4>Habilita a</h4>${dn.map(x => `<button class="al" data-act="sel" data-t="ini" data-id="${x.id}">${ragPill(x.rag)}<span><b>${esc(x.titulo)}</b><small>${x.fase}</small></span></button>`).join('')}</div>` : ''; })()}
    ${i.logros ? `<div class="pn-sec"><h4>Logros del ciclo</h4><p class="pre">${esc(i.logros)}</p></div>` : ''}${i.proximos ? `<div class="pn-sec"><h4>Próximos pasos</h4><p class="pre">${esc(i.proximos)}</p></div>` : ''}
    ${i.rec ? `<div class="pn-sec"><h4>Recomendación del último ciclo</h4><div class="note"><b style="color:${DEC_C[i.rec.accion]}">${i.rec.accion}</b> — ${esc(i.rec.motivo)}</div></div>` : ''}
    <div class="pn-sec"><h4>Calidad de datos · ${c.pct}%</h4>${prog(c.pct, c.pct > 80 ? 'Verde' : c.pct > 60 ? 'Ámbar' : 'Rojo', 5)}<small class="mut">${c.crit.length ? 'Críticos: ' + esc(c.crit.join(', ')) + '. ' : ''}${c.rec.length ? 'Recomendados: ' + esc(c.rec.join(', ')) + '.' : ''}</small></div>`;
  } else if (t === 'hitos') {
    b = `<div class="pn-sec"><div style="margin-bottom:8px">${btn('Nuevo hito', 'new', { d: { t: 'hito', ini: i.id }, ic: 'plus', cls: 'sm' })}</div>${hitosDe(i.id).sort(by('fecha')).map(h => { const e = hitoEstado(h); return `<div class="hrow"><input type="checkbox" ${h.completado ? 'checked' : ''} data-chg="hitotoggle" data-id="${h.id}" aria-label="Completado"><div><b class="${h.completado ? 'strike' : ''}">${esc(h.nombre)}</b><small style="color:${e.c}">${fmtD(h.fecha)} · ${e.t}</small></div>${(0, ENLACES.incChk)('hito', h.id)}<button class="icon-btn sm" data-act="edit" data-t="hito" data-id="${h.id}" aria-label="Editar">${icon('edit', 14)}</button></div>`; }).join('') || '<p class="mut">Sin hitos.</p>'}</div>`;
  } else if (t === 'riesgos') {
    b = `<div class="pn-sec"><div style="margin-bottom:8px">${btn('Nuevo riesgo', 'new', { d: { t: 'risk', ini: i.id }, ic: 'plus', cls: 'sm' })}</div>${riesgosDe(i.id).sort(by(r => -expo(r))).map(r => { const n = nivelRiesgo(r); return `<div class="al-w"><button class="al" data-act="sel" data-t="risk" data-id="${r.id}"><span class="expo" style="background:${n.c}">${expo(r)}</span><span><b>${esc(r.desc)}</b><small>${r.estado} · ${esc(r.dueno || 'sin dueño')}</small></span></button>${(0, ENLACES.incChk)('rsk', r.id)}</div>`; }).join('') || '<p class="mut">Sin riesgos registrados.</p>'}</div>`;
  } else if (t === 'actividad') {
    b = `<div class="pn-sec"><div class="composer"><input id="cmt" placeholder="Agregar comentario…" data-key="cmt"><button class="btn pri sm" data-act="comment" data-id="${i.id}">${icon('send', 13)}</button></div>${St.bitacora.filter(x => x.ini === i.id).slice(0, 25).map(x => `<div class="act"><span class="adot" style="background:${BIT_C[x.tipo]}"></span><div style="flex:1"><b>${esc(x.tipo)}</b> <small>${fmtTS(x.ts)} · ${esc(x.autor)}</small><label class="chk inc-l edit-only" title="Incluir esta nota en las presentaciones"><input type="checkbox" data-chg="bitpres" data-id="${esc(x.id)}" ${x.inPres === false ? '' : 'checked'}> <span>En presentación</span></label><p>${esc(x.texto)}</p></div></div>`).join('') || '<p class="mut">Sin actividad.</p>'}</div>`;
  } else if (t === 'alertas') {
    const fs = typeof ENLACES.insightsFor === 'function' ? (0, ENLACES.insightsFor)(i) : [];
    b = `<div class="pn-sec"><h4>Hallazgos de reglas</h4>${fs.map(f => `<div class="note ${f.sev === 3 ? 'bad' : f.sev === 2 ? 'warn' : ''}"><b>${esc(f.grupo)}:</b> ${esc(f.titulo)}<br><small>${esc(f.detalle)}</small></div>`).join('') || '<p class="mut">Sin hallazgos: cumple las reglas.</p>'}</div>
    <div class="pn-sec"><h4>Historial de avance</h4><div style="margin:6px 0">${spark(i.hist.map(x => x[1]), 300, 46)}</div><small class="mut">${i.hist.length} registros de ciclo</small></div>`;
  }
  const fin = isDone(i), canAprobar = PR && !fin && i.fase === 'Aprobación' && i.estado === 'Vigente';   // (Stand By no aprueba)
  return pnHead(`${tipoLbl(i)} ${i.id} · ${esc(i.area)}`, esc(i.titulo), `${PR ? '' : ragPill(i.rag)} ${(0, ENLACES.faseTag)(i)} ${estPill(i.estado)} ${prioPill(i.prioridad)} ${PR ? '' : (0, ENLACES.starsMini)(i)}`,
    `${!PR ? btn('1 a 1', 'reporte', { d: { id: i.id }, ic: 'slides', cls: 'sm', title: 'Reporte de avance 1 a 1 (forma A o B; guardar como PNG, PDF o HTML)' }) : ''}${btn('Informe', 'informe', { d: { id: i.id }, ic: 'slides', cls: 'sm', title: 'Informe de estado listo para copiar' })}<span class="edit-only">${!PR && !fin && !esSB(i) ? btn('Actualizar', 'wk', { d: { id: i.id }, ic: 'refresh', cls: 'sm pri', title: 'Actualización semanal en 60 segundos' }) : ''}${btn('Con archivo', 'proyarch', { d: { id: i.id }, ic: 'spark', cls: 'sm', title: 'Descargar este proyecto para completarlo con un archivo y subir lo completado' })}${btn('Editar', 'edit', { d: { t: 'ini', id: i.id }, ic: 'edit', cls: 'sm' })}${fin ? '' : btn(canAprobar ? 'Aprobar / cambiar etapa' : 'Cambiar etapa', 'etapa', { d: { id: i.id }, ic: 'chev', cls: 'sm' + (canAprobar ? ' pri' : ''), title: 'Mover de fase, cambiar el estado, aprobar o finalizar (con sus compuertas)' })}${fin && !PR ? btn('Reabrir', 'reabrirPrj', { d: { id: i.id }, ic: 'refresh', cls: 'sm', title: 'Solo Administra: vuelve el proyecto a En curso' }) : ''}${PR && ['Rechazada', 'Retirada'].includes(i.estado) ? btn('Reabrir', 'reopen', { d: { id: i.id }, ic: 'undo', cls: 'sm' }) : ''}</span>${PR ? '' : btn('Gantt', 'ganttfocus', { d: { id: i.id }, ic: 'gantt', cls: 'sm' })}${btn('Presentar', 'presentar', { d: { id: i.id }, ic: 'slides', cls: 'sm' })}`) +
    `<div class="tabs sm">${tabs.map(([k, n]) => `<button class="${t === k ? 'on' : ''}" data-act="ptab" data-tab="${k}">${n}</button>`).join('')}</div><div class="pn-b">${b}</div>`;
}
export const asignar_panelIni = v => (panelIni = v);
export function panelRisk(r) {
  const n = nivelRiesgo(r), i = byId(r.ini);
  return pnHead('Riesgo · ' + r.id, esc(r.desc), `<span class="pill" style="--c:${n.c}">${n.n} · ${expo(r)}</span> <span class="pill soft">${r.estado}</span> <span class="pill soft">${esc(r.cat)}</span>`, `<span class="edit-only">${btn('Editar', 'edit', { d: { t: 'risk', id: r.id }, ic: 'edit', cls: 'sm' })}</span>`) +
    `<div class="pn-b"><div class="pn-sec"><div class="kvs">${kv('Iniciativa', iniLink(r.ini))}${kv('Probabilidad', r.prob + ' / 5')}${kv('Impacto', r.imp + ' / 5')}${kv('Exposición', `<span style="color:${n.c}">${expo(r)}</span>`)}${kv('Dueño', esc(r.dueno || '—'))}${kv('Identificado', fmtD(r.fIdent))}${kv('Próxima revisión', fmtD(r.fRev))}</div></div><div class="pn-sec"><h4>Plan de mitigación</h4><p class="desc">${esc(r.mit || 'Sin plan de mitigación definido.')}</p></div></div>`;
}
export const asignar_panelRisk = v => (panelRisk = v);
export function panelHito(h) {
  const e = hitoEstado(h);
  return pnHead('Hito · ' + h.id, esc(h.nombre), `<span class="pill" style="--c:${e.c}">${e.t}</span>`, `<span class="edit-only">${btn('Editar', 'edit', { d: { t: 'hito', id: h.id }, ic: 'edit', cls: 'sm' })}${btn(h.completado ? 'Reabrir' : 'Completar', 'hitotoggle', { d: { id: h.id }, ic: 'check', cls: 'sm' })}</span>`) +
    `<div class="pn-b"><div class="pn-sec"><div class="kvs">${kv('Iniciativa', iniLink(h.ini))}${kv('Fecha plan', fmtD(h.fecha))}${kv('Fecha real', fmtD(h.fechaReal))}${kv('Responsable', esc(h.resp || '—'))}</div></div></div>`;
}
export const asignar_panelHito = v => (panelHito = v);
export function panelDec(d) {
  return pnHead('Decisión · ' + d.id, esc(d.titulo), `<span class="pill" style="--c:${DEC_C[d.tipo]}">${d.tipo}</span> <span class="pill soft">${d.estado}</span>`, `<span class="edit-only">${d.estado === 'Pendiente' ? btn('Resolver', 'resolvedec', { d: { id: d.id }, ic: 'check', cls: 'sm pri' }) : ''}${btn('Editar', 'edit', { d: { t: 'dec', id: d.id }, ic: 'edit', cls: 'sm' })}</span>`) +
    `<div class="pn-b"><div class="pn-sec"><div class="kvs">${kv('Iniciativa', iniLink(d.ini))}${kv('Fecha límite', fmtD(d.limite) + (d.estado === 'Pendiente' && d.limite < hoy() ? ' <span style="color:var(--red)">vencida</span>' : ''))}${kv('Solicitada por', esc(d.solicita))}${kv('Comité', esc(d.comite || '—'))}${kv('Resolución', fmtD(d.fResol))}</div></div><div class="pn-sec"><h4>Recomendación</h4><p class="desc">${esc(d.recomendacion || '—')}</p></div>${d.resolucion ? `<div class="pn-sec"><h4>Resolución</h4><p class="desc">${esc(d.resolucion)}</p></div>` : ''}</div>`;
}
export const asignar_panelDec = v => (panelDec = v);

/* ---------- búsqueda global ---------- */
let gsTurno = 0, gsEspera = 0;
/* Subfases: viven dentro de la iniciativa y el servidor aún no las busca; salen de lo que el navegador tenga cargado */
const gsSubfases = q => St.ini.flatMap(i => (i.subfases || []).filter(sf => String(sf.nombre || '').toLowerCase().includes(q)).map(sf => ({ t: 'ini', id: i.id, l: sf.nombre, s: 'Subfase · ' + i.titulo, ic: 'list' })));   /* N-U-16 */
const GS_IC = { ini: 'list', risk: 'shield', hito: 'flag', dec: 'gavel' };
function gsPinta(m) {
  const box = $('#gsres'); if (!box) return;
  box.innerHTML = m.slice(0, 9).map(x => `<button data-act="gsel" data-t="${x.t}" data-id="${esc(x.id)}">${icon(x.ic || GS_IC[x.t], 15)}<span><b>${esc(x.l)}</b><small>${esc(x.s)}</small></span></button>`).join('') || '<div class="empty-s">Sin resultados</div>';
  box.classList.add('open');
}
function gsearch(q) {
  clearTimeout(gsEspera);
  const box = $('#gsres'), turno = ++gsTurno; q = (q || '').trim().toLowerCase(); if (!q) { box.classList.remove('open'); return; }
  const svc = DataService.svc;
  if (svc && svc.paginas) {   // el servidor busca: no necesita la cartera en el navegador
    gsEspera = setTimeout(() => svc.buscar(q).then(m => { if (turno === gsTurno) gsPinta(m.concat(gsSubfases(q))); }).catch(e => { if (turno === gsTurno) toast(e.detalle || e.message, 'err'); }), 200);   // una consulta al dejar de escribir
    return;
  }
  const m = [];
  St.ini.forEach(i => { if ((i.titulo + ' ' + i.id + ' ' + i.lider + ' ' + i.sponsor + ' ' + i.proveedor).toLowerCase().includes(q)) m.push({ t: 'ini', id: i.id, l: i.titulo, s: i.id + ' · ' + i.fase, ic: 'list' }); });
  St.riesgos.forEach(r => { if ((r.desc + ' ' + r.id).toLowerCase().includes(q)) m.push({ t: 'risk', id: r.id, l: r.desc, s: r.id + ' · riesgo ' + expo(r), ic: 'shield' }); });
  HITOS().forEach(h => { if (h.nombre.toLowerCase().includes(q)) m.push({ t: 'hito', id: h.id, l: h.nombre, s: 'Hito · ' + nameOf(h.ini), ic: 'flag' }); });
  DECS().forEach(d => { if ((d.titulo + d.id).toLowerCase().includes(q)) m.push({ t: 'dec', id: d.id, l: d.titulo, s: d.id + ' · decisión ' + d.tipo, ic: 'gavel' }); });
  gsPinta(m.concat(gsSubfases(q)));
}

/* ---------- eventos globales ---------- */
document.addEventListener('click', e => {
  if (!e.target.closest('.popw')) closePops();
  if (!e.target.closest('.gsearch')) { const g = $('#gsres'); if (g) g.classList.remove('open'); }
  if (e.target.closest('[data-nostop]')) return;   // el control maneja su propio clic (no abre la fila)
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act; if (Acts[a]) { e.preventDefault(); conLoSuyo(a, el.dataset, () => Acts[a](el.dataset, el, e)); }
});
document.addEventListener('input', e => { const r = e.target; if (r && r.dataset && r.dataset.rng != null && r.nextElementSibling) r.nextElementSibling.textContent = r.value + r.dataset.rng; });
document.addEventListener('submit', e => { if (e.target && e.target.id === 'mform') e.preventDefault(); }, true);
/* el navegador recorta sin avisar lo que se pega (o arrastra) sobre un campo con maxlength: se rechaza completo y se dice por qué */
['paste', 'drop'].forEach(ev => document.addEventListener(ev, e => {
  const el = e.target, max = el && el.maxLength, d = e.clipboardData || e.dataTransfer; if (!(max > 0) || !d) return;
  const t = d.getData('text').replace(/\r\n/g, '\n'), sel = ev === 'paste' ? (el.selectionEnd - el.selectionStart) || 0 : 0;
  if (el.value.length - sel + t.length > max) { e.preventDefault(); toast('El texto no cabe (máximo ' + max + ' caracteres): no se pegó nada', 'err'); }
}, true));
document.addEventListener('input', e => { const el = e.target.closest('[data-chg]'); if (!el) return; if (['text', 'search'].includes(el.type) || el.tagName === 'TEXTAREA') { const f = Chg[el.dataset.chg]; if (f && el.dataset.live !== 'no' && !espera(el, 'input')) { clearTimeout(Chg._dt); Chg._dt = setTimeout(() => f(el, e), 180); } } });
document.addEventListener('change', e => { const el = e.target.closest('[data-chg]'); if (!el) return; if (['text', 'search'].includes(el.type) || el.tagName === 'TEXTAREA') return; const f = Chg[el.dataset.chg]; if (f && !espera(el, 'change')) f(el, e); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if ($('#modal')) Modal.close(); else closePops(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('article.icard[data-act],[role=button][data-act]:not(button)') && e.target === document.activeElement) { e.preventDefault(); e.target.click(); }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$('#modal')) { e.preventDefault(); $('#gs').focus(); }
  if (e.key === 'Enter' && $('#modal') && e.target.tagName === 'INPUT' && Modal.cur && Modal.cur.form) { e.preventDefault(); Acts.msave(); }
});
Acts.mclose = () => Modal.close();
Acts.ftab = d => { $$('.ftabs button').forEach(b => b.classList.toggle('on', b.dataset.t === d.t)); $$('.ftab').forEach(x => x.classList.toggle('on', x.dataset.t === d.t)); };
Acts.msave = () => { const o = Modal.cur && Modal.cur.form; if (!o || o.guardando) return; const { out, errs } = readForm(); if (errs.length) { toast('Completa: ' + errs.join(', '), 'err'); const bad = $('#mform .bad'); if (bad) { const tp = bad.closest('.ftab'); if (tp && !tp.classList.contains('on')) Acts.ftab({ t: tp.dataset.t }); bad.scrollIntoView({ block: 'center' }); bad.focus(); } return; } const r = o.onSave(out); if (r && typeof r.then === 'function') { const bt = $('#mform') && $('[data-act="msave"]'); if (bt) bt.disabled = true; o.guardando = true; r.then(ok => { if (ok !== false && Modal.cur && Modal.cur.form === o) Modal.close(); }).finally(() => { o.guardando = false; if (bt) bt.disabled = false; }); return; } if (r !== false) Modal.close(); };
Acts.mdanger = () => { const o = Modal.cur.form; if (o.onDanger) { const f = o.onDanger; Modal.close(); f(); } };
Acts.mconfirm = () => { const y = Modal.cur && Modal.cur.yes; Modal.close(); if (y) y(); };
Acts.go = d => go(d.v);
Acts.pop = d => popToggle(d.id);
Acts.side = () => $('#app').classList.toggle('side-open');
Acts.gstog = () => { const t = $('.top'); if (!t) return; t.classList.toggle('gs-open'); if (t.classList.contains('gs-open')) setTimeout(() => { const g = $('#gs'); if (g) g.focus(); }, 30); };
document.addEventListener('click', e => { const ap = $('#app'); if (ap && ap.classList.contains('side-open') && !e.target.closest('#side, [data-act=side]')) ap.classList.remove('side-open'); const t = $('.top'); if (t && t.classList.contains('gs-open') && !e.target.closest('.gsearch, [data-act=gstog]')) t.classList.remove('gs-open'); });
Acts.panel = () => { UI.panel = !UI.panel; renderChrome(); saveUI(); };
Acts.sel = d => selectEntity(d.t, d.id);
Acts.gfix = d => { Modal.close(); selectEntity('ini', d.id); };   // U-12: lleva a la ficha para corregir la compuerta
Acts.panelx = () => { UI.sel = null; UI.panel = false; renderChrome(); renderPanel(); saveUI(); };
Acts.unsel = () => { UI.sel = null; renderPanel(); saveUI(); };
document.addEventListener('keydown', e => {   /* N-U-16: ↓/↑/Enter en la búsqueda global */
  const g = e.target && e.target.id === 'gs' ? e.target : null, box = $('#gsres'); if (!g || !box || !box.classList.contains('open')) return;
  const bs = $$('button', box); if (!bs.length) return; const cur = bs.findIndex(b => b.classList.contains('kb'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = (cur + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length; bs.forEach((b, k) => b.classList.toggle('kb', k === n)); bs[n].scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'Enter') { e.preventDefault(); (bs[cur >= 0 ? cur : 0]).click(); }
  else if (e.key === 'Escape') box.classList.remove('open');
});
Acts.gsel = d => { $('#gsres').classList.remove('open'); $('#gs').value = ''; selectEntity(d.t, d.id); };
Acts.ptab = d => { UI.tab = d.tab; renderPanel(); };
Acts.alertgo = d => { closePops(); if (d.id) selectEntity('ini', d.id, 'alertas'); else go('analisis'); };
Chg.gsearch = el => gsearch(el.value);
Chg.areaG = el => { St.cfg.areaGlobal = el.value; refresh(); };

Acts.navg = () => { UI.navOpen = UI.navOpen === false; renderChrome(); };

/* =====================================================================
   UX transversal V4: tema oscuro, breadcrumbs, banner de conexión, estado de
   sincronización, comandos rápidos (Ctrl+K) y exportación Excel (.xlsx nativo)
   ===================================================================== */

/* ---------- tema ---------- */
export function applyTheme() {
  document.documentElement.dataset.theme = UI.theme || 'light';
  const b = $('#themeBtn'); if (b) b.innerHTML = icon(UI.theme === 'dark' ? 'sun' : 'moon', 18);
}
Acts.theme = () => { UI.theme = UI.theme === 'dark' ? 'light' : 'dark'; applyTheme(); render(); };

/* ---------- breadcrumbs ---------- */
function crumbs() {
  const sec = (NAV.find(n => n[0] === UI.view) || [0, ''])[1], s = UI.sel; let leaf = '';
  if (s) {
    if (s.t === 'ini' && byId(s.id)) leaf = byId(s.id).titulo;
    else if (s.t === 'risk') { const r = St.riesgos.find(x => x.id === s.id); if (r) leaf = r.id + ' · ' + r.desc; }
    else if (s.t === 'hito') { const h = St.hitos.find(x => x.id === s.id); if (h) leaf = h.nombre; }
    else if (s.t === 'dec') { const d = St.decisiones.find(x => x.id === s.id); if (d) leaf = d.titulo; }
  }
  const ar = St.cfg.areaGlobal !== 'Todas' ? `<span class="cr-tag">Área: ${esc(St.cfg.areaGlobal)}</span>` : '';
  return `<nav class="crumbs" aria-label="Ruta"><a data-act="go" data-v="dashboard" href="#/dashboard">APIH</a>${icon('chev', 12)}<a data-act="go" data-v="${UI.view}" href="#/${UI.view}">${esc(sec)}</a>${leaf ? icon('chev', 12) + `<span class="cr-leaf">${esc(leaf.length > 70 ? leaf.slice(0, 68) + '…' : leaf)}</span>` : ''}${ar}</nav>`;
}

/* ---------- estado de sincronización ---------- */
export function syncInfo() {
  const d = DataService, s = d.st;
  if (d.svc && s.state === 'syncing') return { c: 'sy', t: 'Guardando' + (s.pending ? ' · ' + s.pending : '') + '…', tip: s.msg };
  if (d.svc && s.state === 'error') return { c: 'er', t: 'Error de sync' + (s.pending ? ' · ' + s.pending : ''), tip: s.err };
  if (d.svc) return { c: 'ok', t: 'Guardado', tip: 'Conectado a ' + BK() + (s.last ? ' · último sync ' + s.last.toTimeString().slice(0, 5) : '') + (s.pending ? ' · ' + s.pending + ' pendiente(s)' : '') + (s.msLoad ? ' · carga ' + (s.msLoad / 1000).toFixed(1) + ' s' : '') + (s.msSave ? ' · último guardado ' + (s.msSave / 1000).toFixed(1) + ' s' : '') };
  if (s.state === 'auth') return { c: 'au', t: 'Iniciar sesión', tip: s.msg };
  if (s.state === 'error' || d.offlineWhy) return { c: 'er', t: 'Sin servidor · demo', tip: s.err || d.offlineWhy };
  return { c: 'de', t: 'Sin conexión', tip: 'Sin el servidor no hay datos ni se puede editar. Configure la conexión en Administración.' };
}
export function updateSyncUI() {
  const i = syncInfo(), c = $('#syncChip'); if (c) { c.className = 'sync ' + i.c; c.innerHTML = '<i></i>' + esc(i.t); c.title = i.tip; }
  const f = $('#sideSync'); if (f) f.innerHTML = `<span class="dot-s ${i.c}"></span> ${esc(i.t)}<br><small>${esc(i.tip.length > 60 ? i.tip.slice(0, 58) + '…' : i.tip)}</small>`;
  const b = $('#bannerBox'); if (b) b.innerHTML = banner();
  const t = $('#themeBtn'); if (t && !t.innerHTML) t.innerHTML = icon(UI.theme === 'dark' ? 'sun' : 'moon', 18);
  const h = $('#hdate'); if (h) h.innerHTML = icon('cal', 14) + ' ' + fmtDL(hoy());
}
Acts.syncgo = () => { F('adm', {}).tab = 'sp'; go('admin'); };

/* ---------- banner contextual ---------- */
export function banner() {
  const d = DataService, s = d.st, out = [];
  if (AuthService.needsLogin && s.state === 'auth') out.push(['info', 'Inicie sesión con su correo corporativo para cargar los datos.', btn('Iniciar sesión', 'login', { cls: 'pri sm' })]);
  else if (!d.svc && d.offlineWhy && !UI.bnOff) out.push(['warn', '<b>Sin conexión a ' + BK() + ':</b> ' + esc(d.offlineWhy) + '. Sin el servidor la aplicación queda en solo lectura: no hay datos ni cambios locales.', btn('Reintentar', 'spretry', { cls: 'sm' }) + btn('Configurar', 'syncgo', { cls: 'sm' }) + btn('Ocultar', 'bnoff', { cls: 'sm' })]);
  if (d.svc && St.empty && !UI.bnOff2) out.push(['info', '<b>Las listas de ' + BK() + ' están vacías.</b> Comience registrando propuestas o cargue iniciativas desde Administración.', btn('Ocultar', 'bnoff2', { cls: 'sm' })]);
  if (d.svc && s.state === 'error' && s.pending) out.push(['bad', '<b>Cambios sin sincronizar (' + s.pending + ').</b> ' + esc(s.err || ''), btn('Reintentar ahora', 'spretry', { cls: 'sm' })]);
  return out.map(([k, t, a]) => `<div class="banner ${k}">${icon(k === 'info' ? 'db' : 'warn', 16)}<span>${t}</span><div class="chips">${a || ''}</div></div>`).join('');
}
export const asignar_banner = v => (banner = v);
Acts.bnoff = () => { UI.bnOff = true; updateSyncUI(); };
Acts.bnoff2 = () => { UI.bnOff2 = true; updateSyncUI(); };
Acts.login = async () => {
  try { await AuthService.login(); toast('Sesión iniciada'); await Acts.spretry(); }
  catch (e) { toast('No se pudo iniciar sesión: ' + e.message, 'err'); }
};
Acts.spretry = async () => {
  const d = DataService;
  if (d.svc) { await d.flush(); return d.refresh(false, false); }
  const S = await d.init(); ENLACES.St = S; UI.sel = null; shell(); render(); toast(d.svc ? 'Conectado a ' + BK() : 'Sigue sin conexión: ' + (d.offlineWhy || d.st.err), d.svc ? 'ok' : 'err');
};
export function BK() { return BACKEND.nombre; }
/* Avance de la fase activa (V23): calculado con sus subfases e hitos; sin unidades en la fase, el avance general. Ya no hay valor manual por fase. */
export function avFase(i) {
  const w = (0, ENLACES.fasesVentana)(i).find(x => x.actual);
  if (w && w.unidades) return { v: w.avance, src: 'hitos' };
  return { v: Math.round((0, ENLACES.avanceEf)(i)), src: 'general' };
}
export const avFaseTip = i => avFase(i).src === 'hitos' ? 'Fase ' + i.fase + ': calculado con sus subfases e hitos' : 'Fase ' + i.fase + ': sin hitos en la fase, se usa el avance general';
/* ---------- comandos rápidos (Ctrl+K) ---------- */
const CK = { items: [], sel: 0 };
function ckCommands() {
  const C = [];
  NAV.forEach(([k, t, ic]) => C.push({ g: 'Ir a', t, ic, run: () => go(k) }));
  [['prop', 'Nueva propuesta', 'bulb'], ['prj', 'Nuevo proyecto (alta directa)', 'list'], ['risk', 'Nuevo riesgo', 'shield'], ['hito', 'Nuevo hito', 'flag'], ['dec', 'Nueva decisión', 'gavel'], ['com', 'Nuevo comité', 'users']]
    .forEach(([t, l, ic]) => C.push({ g: 'Crear', t: l, ic, run: () => Acts.new({ t }) }));
  C.push({ g: 'Acción', t: 'Cambiar tema claro / oscuro', ic: 'sun', run: () => Acts.theme() });
  C.push({ g: 'Acción', t: 'Mostrar / ocultar panel contextual', ic: 'panel', run: () => Acts.panel() });
  C.push({ g: 'Acción', t: 'Exportar Portfolio a Excel', ic: 'down', run: () => Acts.pxlsx() });
  C.push({ g: 'Acción', t: 'Exportar Portfolio a JSON', ic: 'down', run: () => Acts.pjson() });
  C.push({ g: 'Acción', t: 'Generar presentación ejecutiva', ic: 'slides', run: () => go('presentaciones') });
  C.push({ g: BK(), t: 'Sincronizar ahora / recargar desde ' + BK(), ic: 'refresh', run: () => Acts.spretry() });
  C.push({ g: BK(), t: 'Configuración de conexión', ic: 'db', run: () => Acts.syncgo() });
  if (St.cfg.areas) St.cfg.areas.forEach(a => C.push({ g: 'Filtro global', t: 'Filtrar por área: ' + a, ic: 'filter', run: () => { St.cfg.areaGlobal = a; refresh(); } }));
  C.push({ g: 'Filtro global', t: 'Quitar filtro de área', ic: 'filter', run: () => { St.cfg.areaGlobal = 'Todas'; refresh(); } });
  return C;
}
function ckList(q) {
  q = (q || '').trim().toLowerCase(); let L = ckCommands();
  if (q) {
    L = L.filter(c => (c.g + ' ' + c.t).toLowerCase().includes(q));
    if (q.length >= 2) St.ini.forEach(i => { if ((i.titulo + ' ' + i.id + ' ' + (i.lider || '')).toLowerCase().includes(q)) L.push({ g: 'Iniciativa', t: i.titulo, sub: i.id + ' · ' + i.fase, ic: 'list', run: () => selectEntity('ini', i.id) }); });
  }
  return L.slice(0, 12);
}
function ckRender() {
  const box = $('#ckList'); if (!box) return;
  box.innerHTML = CK.items.map((c, n) => `<button class="${n === CK.sel ? 'on' : ''}" data-act="ckrun" data-n="${n}">${icon(c.ic, 16)}<span><b>${esc(c.t)}</b>${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</span><em>${esc(c.g)}</em></button>`).join('') || '<div class="empty-s">Sin coincidencias</div>';
}
Acts.cmdk = () => {
  if ($('#cmdk')) return ckClose();
  const m = document.createElement('div'); m.id = 'cmdk'; m.className = 'modal-bg ck-bg';
  m.innerHTML = `<div class="ck" role="dialog" aria-label="Comandos rápidos"><div class="ck-i">${icon('search', 16)}<input id="ckIn" placeholder="Escribe un comando o busca un proyecto o propuesta…" autocomplete="off"><kbd>Esc</kbd></div><div id="ckList" class="ck-l"></div><div class="ck-f"><span>↑↓ navegar</span><span>↵ ejecutar</span><span>Ctrl+K cerrar</span></div></div>`;
  m.addEventListener('mousedown', e => { if (e.target === m) ckClose(); });
  document.body.appendChild(m); CK.sel = 0; CK.items = ckList(''); ckRender(); $('#ckIn').focus();
  $('#ckIn').addEventListener('input', e => { CK.sel = 0; CK.items = ckList(e.target.value); ckRender(); });
  $('#ckIn').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); CK.sel = Math.min(CK.items.length - 1, CK.sel + 1); ckRender(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); CK.sel = Math.max(0, CK.sel - 1); ckRender(); }
    else if (e.key === 'Enter') { e.preventDefault(); Acts.ckrun({ n: CK.sel }); }
    else if (e.key === 'Escape') { e.stopPropagation(); ckClose(); }
  });
};
function ckClose() { const m = $('#cmdk'); if (m) m.remove(); }
Acts.ckrun = d => { const c = CK.items[+d.n]; ckClose(); if (c) c.run(); };
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (DataService.sinListas) return trasListas(() => Acts.cmdk()); Acts.cmdk(); } });
