/* =====================================================================
   TRANSPORTE · lo propio del ambiente (APIH Corporativo): API de APIH + Microsoft Entra ID.
   Es el único archivo de la SPA que difiere entre el Prototipo y el Corporativo (junto con 10b-acceso.js);
   el resto de js/ es idéntico y lo comprueba tools/paridad (ver docs/paridad.md).
   ===================================================================== */
import { APIH_CONFIG, St, _nrm, esAdminReal } from './01-nucleo.js';

/*
==========================================================================
   Acceso y servicio de datos · APIH Corporativo
   - Acceso: Microsoft Entra ID (MSAL en el navegador; dentro de Teams, ventana de autenticación de Teams). Sin contraseñas propias.
   - Datos: API de APIH (/api/v1). El rol sale de los grupos de Entra y la autorización la aplica el servidor.
   - `datos` = 'p1.' + JSON en texto (mismo formato de registro que el prototipo).
   ==========================================================================
*/

/* Esquema y mapeo de datos: los define 02-datos.js (común) y los entrega al cargar, con usarDatos() */
let ESQUEMA = {}, MapaDatos = null, DATOS_COL = null;
export function usarDatos(d) { ({ ESQUEMA, MapaDatos, DATOS_COL } = d); }

export const BACKEND = {
  nombre: 'la API de APIH', etiqueta: 'Servidor seguro · acceso individual',
  modo: c => ((c.auth.provider === 'entra' || c.auth.provider === 'dev') && c.api && typeof c.api.url === 'string' ? 'servidor' : 'demo'),
  nuevo: c => new ApiService(c),
};
const cfgAuth = () => APIH_CONFIG.auth || {};
const cfgApi = () => APIH_CONFIG.api || {};
const b64 = s => { try { return JSON.parse(atob(String(s).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } };

/* Sesión en memoria: el token de acceso nunca se guarda en localStorage (lo custodia MSAL en sessionStorage) */
export const Sesion = {
  sess: null, msal: null, enTeams: false, _rp: null,
  /* detecta si la SPA corre dentro de Teams (iframe + SDK) */
  async detectarTeams() {
    if (window.self === window.top) return false;   // fuera de un iframe no puede ser Teams: ni siquiera se carga el SDK
    if (!window.microsoftTeams) await new Promise(ok => { const s = document.createElement('script'); s.src = 'vendor/MicrosoftTeams.min.js'; s.onload = s.onerror = ok; document.head.appendChild(s); });
    const T = window.microsoftTeams;
    if (!T) return false;
    try { await Promise.race([T.app.initialize(), new Promise((_, no) => setTimeout(() => no(new Error('t')), 2000))]); this.enTeams = true; try { T.app.notifySuccess(); } catch (e) { } }
    catch (e) { this.enTeams = false; }
    return this.enTeams;
  },
  async init() {
    const c = cfgAuth();
    if (c.provider === 'dev') {   /* solo desarrollo local y pruebas: el servidor lo rechaza en producción */
      const t = String(c.devToken || ''), p = t.split(':');
      if (p[0] === 'dev' && p[1]) this.sess = { email: p[1].toLowerCase(), nombre: p[1].split('@')[0], access: t, exp: Infinity };
      return;
    }
    if (c.provider !== 'entra') return;
    if (!c.clientId || !c.tenantId || !c.scope) throw new Error('auth.tenantId / auth.clientId / auth.scope sin configurar');
    await this.detectarTeams();
    if (this.enTeams) { try { const r = sessionStorage.getItem('APIH_TEAMS'); if (r) { const s = JSON.parse(r); if (s.exp * 1000 > Date.now() + 60000) this.sess = s; } } catch (e) { } return; }
    if (!window.msal) throw new Error('Falta vendor/msal-browser.min.js');
    this.msal = new window.msal.PublicClientApplication({
      auth: { clientId: c.clientId, authority: 'https://login.microsoftonline.com/' + c.tenantId, redirectUri: location.origin + '/', navigateToLoginRequestUrl: false },
      cache: { cacheLocation: 'sessionStorage' }
    });
    await this.msal.initialize();
    const r = await this.msal.handleRedirectPromise().catch(e => { console.warn('MSAL', e); return null; });
    const cuenta = (r && r.account) || this.msal.getAllAccounts()[0];
    if (cuenta) { this.msal.setActiveAccount(cuenta); this._poner(cuenta, r && r.accessToken, r && r.expiresOn); }
  },
  _poner(cuenta, access, expiresOn) {
    const email = String(cuenta.username || (cuenta.idTokenClaims && (cuenta.idTokenClaims.preferred_username || cuenta.idTokenClaims.email)) || '').toLowerCase();
    this.sess = { email, nombre: cuenta.name || email.split('@')[0], access: access || null, exp: expiresOn ? Math.floor(new Date(expiresOn).getTime() / 1000) : 0 };
  },
  /* inicio de sesión interactivo */
  async login() {
    const c = cfgAuth();
    if (this.enTeams) {
      const T = window.microsoftTeams;
      const raw = await T.authentication.authenticate({ url: location.origin + '/auth-start.html', width: 560, height: 640 });
      const s = JSON.parse(raw); this.sess = s; try { sessionStorage.setItem('APIH_TEAMS', raw); } catch (e) { }
      return;
    }
    if (!this.msal) throw new Error('El acceso con Microsoft no está configurado');
    await this.msal.loginRedirect({ scopes: [c.scope], prompt: 'select_account' });
  },
  async token() {
    const s = this.sess;
    if (!s) throw new Error('Sesión no iniciada');
    if (cfgAuth().provider === 'dev') return s.access;
    if (s.access && s.exp - 60 > Date.now() / 1000) return s.access;
    return this.refrescar();
  },
  /* una sola renovación a la vez */
  refrescar() {
    if (this._rp) return this._rp;
    this._rp = (async () => {
      try {
        if (this.enTeams) { this.sess = null; try { sessionStorage.removeItem('APIH_TEAMS'); } catch (e) { } PantallaAcceso.show('Tu sesión expiró. Ingresa nuevamente.'); throw new Error('Sesión expirada'); }
        const c = cfgAuth(), cuenta = this.msal && (this.msal.getActiveAccount() || this.msal.getAllAccounts()[0]);
        if (!cuenta) throw new Error('Sesión no iniciada');
        try { const r = await this.msal.acquireTokenSilent({ scopes: [c.scope], account: cuenta }); this._poner(cuenta, r.accessToken, r.expiresOn); return r.accessToken; }
        catch (e) { if (e && /interaction_required|login_required|consent_required|no_tokens|invalid_grant/i.test(String(e.errorCode || e.name || e.message))) { await this.msal.acquireTokenRedirect({ scopes: [c.scope], account: cuenta }); throw new Error('Redirigiendo a Microsoft…'); } throw new Error('Sin conexión para renovar la sesión'); }
      } finally { this._rp = null; }
    })();
    return this._rp;
  },
  logout() {
    const c = cfgAuth(); this.sess = null; try { sessionStorage.removeItem('APIH_TEAMS'); } catch (e) { }
    if (c.provider === 'entra' && this.msal && !this.enTeams) return this.msal.logoutRedirect({ postLogoutRedirectUri: location.origin + '/' });
  }
};

/* Pantallas de acceso: inicio con Microsoft y cuenta pendiente/desactivada */
export const PantallaAcceso = {
  show(msg) {
    const prev = document.getElementById('sb-login');
    if (prev) { const m = document.getElementById('sb-msg'); if (m && msg) m.textContent = msg; return; }
    const d = document.createElement('div'); d.id = 'sb-login'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Iniciar sesión');
    d.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:var(--bg,#f3f4f6);padding:16px';
    d.innerHTML = `<div class="sb-card"><h1>APIH</h1><p class="sb-sub">Portfolio Intelligence Hub</p>
      <p>Ingresa con tu cuenta corporativa de Microsoft. Tu rol se define por los grupos de acceso de tu organización.</p>
      <button class="btn pri" id="sb-go" type="button">Iniciar sesión con Microsoft</button><p id="sb-msg" role="alert">${msg ? esc0(msg) : ''}</p>
      <small style="text-align:center;opacity:.6;margin-top:6px">APIH ${(window.APIH_BUILD || {}).v || ''}</small></div>`;
    document.body.appendChild(d);
    const b = d.querySelector('#sb-go'), m = d.querySelector('#sb-msg');
    b.addEventListener('click', async () => {
      b.disabled = true; m.style.color = ''; m.textContent = 'Abriendo Microsoft…';
      try { await Sesion.login(); location.reload(); } catch (e) { m.style.color = '#c0392b'; m.textContent = (e && e.message) || 'No se pudo iniciar sesión'; b.disabled = false; }
    });
    setTimeout(() => b.focus(), 50);
  },
  /* cuenta sin acceso: pantalla de espera (cubre la aplicación; no se ve ningún dato) */
  espera(estado, email) {
    if (document.getElementById('sb-espera')) return;
    const d = document.createElement('div'); d.id = 'sb-espera'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Acceso no habilitado');
    d.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:var(--bg,#f3f4f6);padding:16px';
    const em = email || (Sesion.sess && Sesion.sess.email) || '';
    d.innerHTML = `<div class="sb-card"><h1>APIH</h1>${estado === 'inactivo'
      ? `<h2>Acceso desactivado</h2><p class="sb-sub">${esc0(em)}</p><p>Tu acceso fue desactivado por Administra. Si crees que es un error, pídele que lo revise.</p>`
      : `<h2>Sin acceso asignado</h2><p class="sb-sub">${esc0(em)}</p><p>Tu cuenta no pertenece a ningún grupo de acceso de APIH. Pide a TI que te agregue al grupo que corresponda y presiona «Revisar de nuevo».</p>`}
      <button class="btn pri" id="sb-re">Revisar de nuevo</button><button type="button" class="sb-lnk" id="sb-out">Cerrar sesión</button></div>`;
    document.body.appendChild(d);
    d.querySelector('#sb-re').addEventListener('click', () => location.reload());
    d.querySelector('#sb-out').addEventListener('click', async () => { await Sesion.logout(); location.reload(); });
  }
};
const esc0 = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---- AuthService · fachada que usa el resto de la interfaz ---- */
export const AuthService = {
  get cfg() { return APIH_CONFIG.auth; },
  get provider() { return this.cfg.provider || 'none'; },
  get needsLogin() { return (this.provider === 'entra' || this.provider === 'dev') && !Sesion.sess; },
  user() {
    if (this.provider === 'none' || !Sesion.sess) return null;
    const e = Sesion.sess.email;
    return { name: Sesion.sess.nombre || e.split('@')[0].split(/[._-]/).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(' '), email: e };
  },
  async init() {
    if (this.provider === 'none') return;
    await Sesion.init();
    if (!Sesion.sess) PantallaAcceso.show();
  },
  getToken() { return this.provider === 'none' ? null : Sesion.token(); },
  async login() { PantallaAcceso.show(); throw new Error('Presiona «Iniciar sesión con Microsoft»'); },
  async logout() { await Sesion.logout(); }
};

/* ---- Servicio de datos (API de APIH) ---- */
const VERSIONADOS = /^(cfg|eventos|pres|ptpl|ptema)$/;   // ajustes compartidos que no deben pisarse entre personas
const ENT_DE = { APIH_Proyectos: 'projects', APIH_Propuestas: 'proposals', APIH_Riesgos: 'risks', APIH_Hitos: 'milestones', APIH_Decisiones: 'decisions', APIH_Compromisos: 'commitments', APIH_Cambios: 'changes', APIH_Bitacora: 'audit' };
const LECTURAS = new Set(['apih_finanzas', 'apih_tenedores_cartera', 'apih_iniciativas_de', 'apih_inicio', 'apih_pantalla_capacidad', 'apih_pantalla_hojaruta', 'apih_pantalla_analisis', 'apih_pantalla_resumen', 'apih_contadores', 'apih_responsables', 'apih_lista_ficha', 'apih_lista_registros', 'apih_contexto', 'apih_usuarios', 'apih_personas', 'apih_calculos', 'apih_cielo', 'apih_trabajo', 'apih_defaults', 'apih_arranque', 'apih_cambios', 'apih_ver_como', 'apih_etapas', 'apih_pres_evaluar', 'apih_lista_hitos', 'apih_lista_bitacora', 'apih_lista_riesgos', 'apih_lista_decisiones', 'apih_lista_cambios', 'apih_lista_compromisos', 'apih_lista_iniciativas', 'apih_lista_portafolio', 'apih_lista_tablero', 'apih_lista_cronograma', 'apih_lista_roadmap', 'apih_lista_calendario']);
export class ApiService {
  constructor(cfg) {
    this.cfg = cfg;
    this.ids = {};                       // ent -> { id: id del registro }
    Object.keys(ESQUEMA).forEach(e => this.ids[e] = {}); this.ids.settings = {}; this.ids.roles = {};
  }
  get mode() { return 'servidor'; }
  get controlaCambios() { return true; }   // la API rechaza pisar lo que otra persona cambió
  get paginas() { return true; }
  inicio(p_filtros) { return this.rpc('apih_inicio', { p_filtros }); }
  finanzas(p_ids, p_grupo) { return this.rpc('apih_finanzas', { p_ids, p_grupo }); }
  contadores(p_filtros) { return this.rpc('apih_contadores', { p_filtros }); }
  responsables() { return this.rpc('apih_responsables', {}); }
  iniciativasDe(persona) { return this.rpc('apih_iniciativas_de', { p_filtros: { persona } }); }
  capacidad(p_filtros) { return this.rpc('apih_pantalla_capacidad', { p_filtros }); }
  hojaruta(p_filtros) { return this.rpc('apih_pantalla_hojaruta', { p_filtros }); }
  analisis(p_filtros) { return this.rpc('apih_pantalla_analisis', { p_filtros }); }
  resumenEj(p_filtros) { return this.rpc('apih_pantalla_resumen', { p_filtros }); }
  buscarIni(p_filtros) { return this.rpc('apih_lista_iniciativas', { p_filtros, p_limite: 20 }); }   // la API resuelve las tablas por página (apih_lista_*)
  /* Registros por código, ya con la misma forma que los de la carga completa: [{ coll, objeto, puedeEditar }] */
  _sueltos(r) { return r.filas.map(x => { const ent = ENT_DE[x.lista]; return { coll: ESQUEMA[ent].coll, objeto: MapaDatos.objOf(ent, { [this._idCol(ent)]: x.id, [DATOS_COL.n]: JSON.stringify(x.registro) }), puedeEditar: x.puedeEditar }; }); }
  async hijas(inis, desde) { const out = []; for (let k = 0; k < inis.length; k += 50) out.push(...this._sueltos(await this.rpc('apih_lista_ficha', { p_filtros: { inis: inis.slice(k, k + 50), desde }, p_cursor: null, p_limite: 1 }))); return out; }
  /* mis compromisos, también los de iniciativas que no lidero */
  async misCompromisos() {
    const ids = []; let cursor = null;
    do { const r = await this.rpc('apih_lista_compromisos', { p_filtros: { vista: 'debo', estado: '' }, p_cursor: cursor, p_limite: 100 }); ids.push(...r.filas.filter(x => x.src !== 'com').map(x => x.id)); cursor = r.cursor; } while (cursor);
    const out = []; for (let k = 0; k < ids.length; k += 200) out.push(...this._sueltos(await this.porCodigo(['APIH_Compromisos'], ids.slice(k, k + 200))));
    return out;
  }
  async ficha(ini) { return this._sueltos(await this.rpc('apih_lista_ficha', { p_filtros: { ini }, p_cursor: null, p_limite: 1 })); }
  /* Búsqueda global en el servidor: por inicio de palabra, con las lecturas de cada tabla; un código exacto se pide directo. Devuelve [{ t, id, l, s }] */
  async buscar(q) {
    const lee = (cmd, filtros) => this.rpc(cmd, { p_filtros: filtros, p_cursor: null, p_limite: 9 }).then(r => r.filas);
    const ini = x => ({ t: 'ini', id: x.id, l: x.registro.titulo, s: x.id + ' · ' + (x.registro.fase || '') }), risk = (id, x) => ({ t: 'risk', id, l: x.desc, s: id + ' · riesgo ' + (x.expo ?? (+x.prob || 0) * (+x.imp || 0)) });
    const hito = (id, x, de) => ({ t: 'hito', id, l: x.nombre, s: 'Hito' + (de ? ' · ' + de : '') }), dec = (id, x) => ({ t: 'dec', id, l: x.titulo, s: id + ' · decisión ' + (x.tipo || '') });
    const codigo = /^[a-z]+-?\d+$/i.test(q) ? this.porCodigo(['APIH_Proyectos', 'APIH_Propuestas', 'APIH_Riesgos', 'APIH_Hitos', 'APIH_Decisiones'], [...new Set([q, q.toUpperCase(), q.toLowerCase()])]) : null;
    const [exactos, is, rs, hs, ds] = await Promise.all([codigo, lee('apih_lista_portafolio', { q }), lee('apih_lista_riesgos', { q }), lee('apih_lista_hitos', { q }), lee('apih_lista_decisiones', { q, estado: '' })]);
    const de = { APIH_Proyectos: x => ini(x), APIH_Propuestas: x => ini(x), APIH_Riesgos: x => risk(x.id, x.registro), APIH_Hitos: x => hito(x.id, x.registro), APIH_Decisiones: x => dec(x.id, x.registro) };
    const todos = [...(exactos ? exactos.filas.map(x => de[x.lista](x)) : []), ...is.map(ini), ...rs.map(x => risk(x.id, x)), ...hs.map(x => hito(x.id, x, x.iniTitulo)), ...ds.map(x => dec(x.id, x))];
    return todos.filter((x, k) => todos.findIndex(y => y.t === x.t && y.id === x.id) === k);
  }
  porCodigo(listas, ids) { return this.rpc('apih_lista_registros', { p_filtros: { listas, ids }, p_cursor: null, p_limite: ids.length }); }   // solo lo visible de esos códigos
  get api() { return this.cfg.api || {}; }
  listName(ent) { return ent === 'settings' ? this.cfg.settingsList : ent === 'roles' ? (this.cfg.rolesList || 'APIH_Roles') : this.cfg[ESQUEMA[ent].cfg]; }
  /* --- API de dominio (lectura) --- */
  async _read(ent) {
    const items = await this.listItems(ent);
    this.ids[ent] = {};
    return items.map(it => { const o = MapaDatos.objOf(ent, it.f); this.ids[ent][o.id] = it.spid; return o; })
      .filter(o => o.id || ent === 'committees');
  }
  getProjects() { return this._read('projects'); }
  async getProject(id) {
    return (await this.getProjects()).find(p => p.id === id) || null;
  }
  getProposals() { return this._read('proposals'); }
  getRisks() { return this._read('risks'); }
  getMilestones() { return this._read('milestones'); }
  getDecisions() { return this._read('decisions'); }
  getCommitments() { return this._read('commitments'); }
  getChanges() { return this._read('changes'); }
  getNotes() { return this._read('notes'); }
  getDocs() { return this._read('docs'); }
  getAudit() { return this._read('audit'); }
  getCommittees() { return this._read('committees'); }
  async _leerAjustes() {
    const items = await this.listItems('settings'), out = {}; this.ids.settings = {}; this.ids.roles = {};
    const ver = {}; items.forEach(it => { if (VERSIONADOS.test(it.f.Title)) ver[it.f.Title] = (this.ver || {})['settings:' + it.f.Title] || ''; });
    const raw = {}; items.forEach(it => { const k = it.f.Title; if (!k) return; this.ids.settings[k] = it.spid; raw[k] = it.f[DATOS_COL.n]; });
    out._ver = ver;
    Object.keys(raw).forEach(k => { if (/#\d+$/.test(k)) return; try { let v = JSON.parse(raw[k]); if (v && v.__chunks) { let s = ''; for (let n = 1; n <= v.__chunks; n++) s += raw[k + '#' + n] || ''; v = JSON.parse(s); } out[k] = v; } catch (e) { } });
    return out;
  }

  /* --- API de dominio (escritura) --- */
  /* Única vía de escritura de ajustes y preferencias: el servidor valida la clave, el permiso y los rangos (apih_guardar_ajuste) */
  /* `ver` = versiones de las filas tal como se leyeron los datos que están en pantalla (viaja con ellos, en St.vAj): si otra persona guardó después,
     el servidor responde conflicto (409). La preferencia personal (cfgU) no la lleva: la reescribe el propio servidor (pendientes, importancia). */
  async _guardarAjuste(k, v, ver) {
    const args = { p_clave: k, p_valor: v };
    if (ver && VERSIONADOS.test(k)) {
      const duda = (this.dudas || (this.dudas = new Map())).get(k);
      if (duda !== undefined) {   // no se supo si el guardado anterior entró: si la fila quedó como se envió, su versión es la propia
        const fila = (await this.listItems('settings')).find(it => it.spid === k);
        if (fila && fila.f[DATOS_COL.n] === duda) ver[k] = (this.ver || {})['settings:' + k] || '';
        this.dudas.delete(k);
      }
      args.p_version = ver[k] || '';
    }
    try { const r = await this.rpc('apih_guardar_ajuste', args); if (ver && r && r.version) ver[k] = r.version; }
    catch (e) { if (args.p_version !== undefined && e.status !== 409) this.dudas.set(k, JSON.stringify(v)); throw e; }
  }

  _idCol(ent) { return ent === 'settings' || ent === 'roles' ? 'Title' : ESQUEMA[ent].key; }
  /* Llamada HTTP a la API: reintentos ante cortes, renovación del token ante 401 y error con el mismo formato de siempre ({message, hint}) */
  async _http(path, opt = {}, tries = 3) {
    const lectura = !opt.method || opt.method === 'GET' || opt.lectura, dudoso = () => Object.assign(new Error('No se pudo confirmar si se guardó: revisa antes de repetirlo'), { incierto: true });   // una escritura no se repite sola: pudo haberse aplicado
    const mk = async () => Object.assign({ Authorization: 'Bearer ' + await Sesion.token(), 'Content-Type': 'application/json' }, opt.headers || {});
    let h = await mk(), res, ref = false;
    for (let n = 0; n < tries; n++) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 30000);
      try { res = await fetch((this.api.url || '') + '/api/v1/' + path, { method: opt.method || 'GET', headers: h, body: opt.body, signal: ac.signal }); }
      catch (e) { clearTimeout(to); if (lectura && n < tries - 1) { await new Promise(r => setTimeout(r, 800 * (n + 1))); continue; } if (!lectura) throw dudoso(); throw new Error(e.name === 'AbortError' ? 'El servidor tardó demasiado en responder' : 'Sin conexión con el servidor'); }
      clearTimeout(to);
      if (res.status === 401 && !ref && cfgAuth().provider !== 'dev') { ref = true; try { Sesion.sess && (Sesion.sess.exp = 0); h = await mk(); n--; continue; } catch (e) { throw e; } }
      if (res.status === 429 || (lectura && [502, 503, 504].includes(res.status))) { await new Promise(r => setTimeout(r, 800 * (n + 1))); continue; }
      break;
    }
    if (!lectura && [502, 503, 504].includes(res.status)) throw dudoso();
    if (!res.ok) { let m = '', campo = ''; try { const j = await res.json(); m = j.message || j.hint || ''; campo = (j.message && j.hint) || ''; } catch (e) { } const err = new Error('HTTP ' + res.status + (m ? ' · ' + m : '')); err.status = res.status; if (/operación ya se había guardado/.test(m)) err.yaGuardado = true; if (/^APIH:/.test(m)) { err.detalle = m.replace(/^APIH:\s*/, ''); if (campo) err.campo = campo; } if ((res.status === 401 || res.status === 403) && !err.detalle) err.message = 'Sin permiso para esta acción en el servidor (' + res.status + ')'; throw err; }
    if (res.status === 204) return { data: null, res };
    const t = await res.text(); return { data: t ? JSON.parse(t) : null, res };
  }
  /* Permisos y directorio: los entrega el servidor (apih_contexto / apih_personas); la interfaz solo los lee */
  async contexto() { return (await this.rpc('apih_contexto', {})) || null; }
  async usuarios() { return (await this.rpc('apih_usuarios', {})) || []; }
  async personas() { return (await this.rpc('apih_personas', {})) || []; }
  async calculos() { return (await this.rpc('apih_calculos', {})) || { hoy: '', ini: {}, hitos: {}, riesgos: {}, hallazgos: [], puntajes: {}, evm: {}, sem: {}, cambios: {}, capacidad: null, personas: [], mision: {}, notif: null, resumen: null }; }
  async verComo(correo) { return await this.rpc('apih_ver_como', { p_email: correo || null }); }
  async listItems(ent) {
    const l = encodeURIComponent(this.listName(ent)), idc = this._idCol(ent), out = [], PAGE = 1000;
    for (let off = 0; ; off += PAGE) {
      const { data } = await this._http('registros?lista=' + l + '&limit=' + PAGE + '&offset=' + off);
      for (const r of data || []) {
        let txt;
        if (String(r.datos).startsWith('p1.')) txt = r.datos.slice(3);
        else throw new Error('«' + r.id + '» tiene un formato antiguo y no se puede leer. Avisa al administrador.');
        (this.ver = this.ver || {})[ent + ':' + r.id] = r.actualizado || null; (this.edit = this.edit || new Map()).set(r.id, !!r.puede_editar);
        out.push({ spid: r.id, f: { [idc]: r.id, [DATOS_COL.n]: txt } });
      }
      if (!data || data.length < PAGE) break;
    }
    return out;
  }
  async cambiosDesde(marca) { const { data } = await this._http('cambios?desde=' + encodeURIComponent(String(marca).split('|')[0])); return data; }
  async stamp() { const { data } = await this._http('stamp'); return ((data && data.actualizado) || '0') + '|' + ((data && data.n) != null ? data.n : '?'); }
  /* Comandos del servidor: la lógica transaccional vive en la API, no en el navegador */
  async _rpc(nombre, args, opt) {
    const { data, res } = await this._http('comandos/' + nombre, { method: 'POST', body: JSON.stringify(args || {}), ...opt });
    if (!opt.lectura) { const c = res.headers.get('x-apih-cambios'); this.escritos = c ? JSON.parse(decodeURIComponent(c)) : null; }   // qué registros tocó el último guardado
    return data;
  }
  /* Los registros que tocó el último guardado, con la forma de la carga completa; lo que no vuelve se borró (o dejó de verse) */
  async releidos(escritos) {
    const r = await this.porCodigo([...new Set(escritos.map(x => x[0]))], [...new Set(escritos.map(x => x[1]))]);
    const hay = new Map(r.filas.map(x => [x.lista + '|' + x.id, x]));
    return escritos.map(([lista, id]) => {
      const ent = ENT_DE[lista], x = hay.get(lista + '|' + id);
      if (!x) return { ent, id, objeto: null };
      const objeto = this._sueltos({ filas: [x] })[0].objeto;
      this.ids[ent][objeto.id] = id; (this.ver = this.ver || {})[ent + ':' + id] = x.actualizado || null; (this.edit = this.edit || new Map()).set(id, !!x.puedeEditar);
      return { ent, id, objeto };
    });
  }
  /* Cada escritura lleva un identificador de operación: el servidor las atiende de a una y no aplica dos veces la misma.
     Si no se supo el resultado, el identificador se conserva para que repetir el mismo envío no duplique nada. */
  async rpc(nombre, args) {
    const body = JSON.stringify(args || {}), lectura = LECTURAS.has(nombre), k = nombre + body, ops = this.ops || (this.ops = new Map());
    if (!lectura && !ops.has(k)) ops.set(k, Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));
    try {
      const data = await this._rpc(nombre, args, { lectura, headers: lectura ? undefined : { 'x-apih-op': ops.get(k) } });
      ops.delete(k); return data;
    } catch (e) { if (!e.incierto) ops.delete(k); throw e; }
  }
  /* Configuración por alcance: cada persona guarda sus preferencias en su propio registro «cfgU:<correo>» (el servidor solo deja escribirlo a su dueño o al admin). */
  _emailPropio() { const u = typeof AuthService !== 'undefined' && AuthService.user && AuthService.user(); return _nrm(u && (u.email || u.username)); }
  _cfgUKey(nombre) {
    const u = (typeof St !== 'undefined' && St && St.usuarios || []).find(x => _nrm(x.n) === _nrm(nombre)), mio = this._emailPropio();
    const correo = _nrm(u && u.correo) || (typeof St !== 'undefined' && St && St.cfg && _nrm(St.cfg.usuario) === _nrm(nombre) ? mio : '');
    return 'cfgU:' + (correo || '~' + _nrm(nombre));
  }
  async getSettings() {
    const out = await this._leerAjustes(), m = Object.assign({}, out.cfgU || {}); this._cfgUsig = {};
    Object.keys(out).forEach(k => { if (!k.startsWith('cfgU:')) return; const r = out[k]; delete out[k]; if (r && r.n) { m[r.n] = r.v; this._cfgUsig[r.n] = JSON.stringify(r.v); } });
    out.cfgU = m; return out;
  }
  async saveSetting(k, v, ver) {
    if (k !== 'cfgU') return this._guardarAjuste(k, v, ver);
    const mio = 'cfgU:' + this._emailPropio();
    for (const [nombre, val] of Object.entries(v || {})) {
      const sig = JSON.stringify(val); if ((this._cfgUsig || {})[nombre] === sig) continue;
      const key = this._cfgUKey(nombre); if (key !== mio && !esAdminReal()) continue;   // la preferencia de otra persona solo la escribe el admin
      await this._guardarAjuste(key, { n: nombre, v: val }); (this._cfgUsig = this._cfgUsig || {})[nombre] = sig;
    }
  }
}
