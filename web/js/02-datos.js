import { ENLACES } from './00-registro.js';
import { BACKEND, AuthService, Sesion, PantallaAcceso, usarDatos } from './01t-transporte.js';
import { APIH_CONFIG, BIT_TIPOS, DEC_TIPOS, ESTADOS_PRJ, ESTADOS_PROP, CALC, FL, PERM, RAGS, RISK_ESTADOS, St, _nrm, defaultCfg, diffD, esAdminReal, esProp, hitoEstado, hoy, ppInval, roi, seedState } from './01-nucleo.js';
/* =====================================================================
   CAPA DE DATOS · DataService (común a todos los ambientes). Lo propio de cada ambiente —servidor, acceso y
   transporte— vive en 01t-transporte.js
   ===================================================================== */

/* ---------------------------------------------------------------------
   1. ESQUEMA DE ENTIDADES (columnas y mapeo de dominio)
   Cada columna: n = nombre de la columna · t = tipo · k = campo de dominio
   rw = true: la columna se puede editar fuera de la app y "gana" sobre DatosJSON
   get/set = conversores personalizados. 'Title' es el título visible del registro.
   DatosJSON conserva el objeto de dominio completo (campos sin columna propia).
   --------------------------------------------------------------------- */
export const C = {
  txt: (n, k, o) => Object.assign({ n, t: 'Text', k, rw: true }, o),
  note: (n, k, o) => Object.assign({ n, t: 'Note', k, rw: true }, o),
  num: (n, k, o) => Object.assign({ n, t: 'Number', k, rw: true }, o),
  date: (n, k, o) => Object.assign({ n, t: 'Date', k, rw: true }, o),
  ch: (n, k, choices, o) => Object.assign({ n, t: 'Choice', k, ch: choices, rw: true }, o),
  der: (n, t, get, o) => Object.assign({ n, t, get, rw: false }, o)   // columna derivada (solo lectura)
};
const nextOpenHito = i => { const hs = St.hitos.filter(h => h.ini === i.id && !h.completado).sort((a, b) => a.fecha < b.fecha ? -1 : 1); return hs[0] || null; };
const HITO_ESTADOS = ['En plazo', 'Por vencer', 'Vencido', 'Completado'];
const DEC_ESTADOS_SP = ['Pendiente', 'Aprobada', 'Rechazada', 'Pospuesta', 'Aplicada'];

export const ESQUEMA = {
  projects: {
    label: 'Proyectos', cfg: 'projectsList', coll: 'ini', key: 'Codigo', idCol: 'Codigo', title: 'Titulo (Title)',
    cols: [
      C.txt('Title', 'titulo'), C.txt('Codigo', 'id', { rw: false, idCol: true }), C.txt('Sponsor', 'sponsor'), C.txt('Responsable', 'lider'), C.txt('Area', 'area'),
      C.ch('Estado', 'estado', ESTADOS_PRJ), C.ch('Prioridad', 'prioridad', ['Alta', 'Media', 'Baja']), C.ch('RAG', 'rag', RAGS),
      C.date('InicioPlan', 'inicioPlan'), C.date('FinPlan', 'finPlan'), C.date('InicioReal', 'inicioReal'), C.date('FinReal', 'finReal'),
      C.num('Avance', 'avance'), C.txt('Moneda', 'moneda'), C.num('Presupuesto', 'presupuesto'), C.num('Beneficio', 'beneficio'),
      C.der('ROI', 'Number', i => { const r = roi(i); return r == null ? null : Math.round(r * 10) / 10; }),
      C.txt('Dependencias', 'deps', { get: i => (i.deps || []).join(';'), set: (o, v) => { o.deps = v ? String(v).split(/[;,\s]+/).filter(Boolean) : []; } }),
      C.der('ProximoHito', 'Text', i => { const h = nextOpenHito(i); return h ? h.nombre + ' (' + h.fecha + ')' : ''; }),
      C.txt('Fase', 'fase'), C.txt('TipoIniciativa', 'tipoIni'), C.txt('PropuestaOrigen', 'propuestaOrigen'), C.note('MotivoEstado', 'estadoMotivo'), C.date('FechaRevision', 'estadoRev')
    ],
    filter: i => !esProp(i),
    tpl: () => ({ tipo: 'Proyecto', moneda: 'CLP', desc: '', bc: '', beneficio: 0, sponsor: '', lider: '', negocio: '', area: 'BISE', categoria: '', clasif: 'Táctico', gasto: 'OPEX', proveedor: '', contrato: '', fase: 'Planificación', estado: 'En curso', rag: 'Verde', prioridad: 'Media', presupuesto: 0, gastado: 0, ahorroReal: 0, avance: 0, inicioPlan: null, finPlan: null, inicioReal: null, finReal: null, finEst: null, deps: [], resumen: '', logros: '', proximos: '', issue: '', riesgoTxt: '', creada: hoy(), actualizada: hoy(), origen: 'usuario', est: [], hist: [], tags: [], rec: null, propuestaOrigen: null, estadoMotivo: '', estadoRev: null })
  },
  proposals: {
    label: 'Propuestas', cfg: 'proposalsList', coll: 'ini', key: 'Codigo', title: 'Titulo (Title)', filter: esProp,
    cols: [
      C.txt('Title', 'titulo'), C.txt('Codigo', 'id', { rw: false }), C.txt('Solicitante', 'solicitante'), C.txt('Sponsor', 'sponsor'), C.txt('Responsable', 'lider'), C.txt('Area', 'area'),
      C.txt('Fase', 'fase'), C.txt('TipoIniciativa', 'tipoIni'), C.ch('Estado', 'estado', ESTADOS_PROP), C.ch('Prioridad', 'prioridad', ['Alta', 'Media', 'Baja']),
      ...[['Estrategia', 'estrategia'], ['Valor', 'valor'], ['Esfuerzo', 'esfuerzo'], ['Riesgo', 'riesgo']].map(([n, k]) => C.num('Score' + n, null, { get: o => o.score ? o.score[k] : null, set: (o, v) => { if (v == null || v === '') return; o.score = o.score || {}; o.score[k] = +v; } })),
      C.num('BeneficioEstimado', 'beneficio'), C.txt('Moneda', 'moneda'), C.num('CostoEstimado', 'presupuesto'), C.date('FechaSolicitud', 'creada'), C.date('FechaObjetivo', 'finPlan'),
      C.txt('Dependencias', 'deps', { get: i => (i.deps || []).join(';'), set: (o, v) => { o.deps = v ? String(v).split(/[;,\s]+/).filter(Boolean) : []; } }),
      C.der('DiasEnFase', 'Number', i => (0, ENLACES.diasEnFase)(i)), C.txt('ProyectoGenerado', 'proyecto'), C.note('MotivoEstado', 'estadoMotivo'), C.date('FechaRevision', 'estadoRev')
    ],
    tpl: () => ({ tipo: 'Propuesta', moneda: 'CLP', desc: '', bc: '', beneficio: 0, sponsor: '', lider: '', solicitante: '', negocio: '', area: 'BISE', categoria: '', clasif: 'Táctico', gasto: 'OPEX', proveedor: '', contrato: '', fase: 'Recepción', estado: 'Vigente', rag: 'Verde', prioridad: 'Media', presupuesto: 0, gastado: 0, ahorroReal: 0, avance: 0, inicioPlan: null, finPlan: null, inicioReal: null, finReal: null, finEst: null, deps: [], resumen: '', logros: '', proximos: '', issue: '', riesgoTxt: '', creada: hoy(), actualizada: hoy(), faseDesde: hoy(), origen: 'usuario', est: [], hist: [], tags: [], rec: null, score: { estrategia: 3, valor: 3, esfuerzo: 3, riesgo: 2 }, proyecto: null, estadoMotivo: '', estadoRev: null })
  },
  risks: {
    label: 'Riesgos', cfg: 'risksList', coll: 'riesgos', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.note('Descripcion', 'desc'),
      C.num('Impacto', 'imp'), C.num('Probabilidad', 'prob'), C.der('Exposicion', 'Number', r => (r.imp || 0) * (r.prob || 0)),
      C.note('Mitigacion', 'mit'), C.txt('Owner', 'dueno'), C.ch('Estado', 'estado', RISK_ESTADOS)
    ],
    tpl: () => ({ desc: '', cat: 'Otro', prob: 3, imp: 3, mit: '', dueno: '', estado: 'Abierto', fIdent: hoy(), fRev: null })
  },
  milestones: {
    label: 'Hitos', cfg: 'milestonesList', coll: 'hitos', key: 'Codigo', title: 'Nombre (Title)',
    cols: [
      C.txt('Title', 'nombre'), C.txt('Codigo', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.txt('Fase', 'fase'), C.date('FechaPlan', 'fecha'), C.date('FechaReal', 'fechaReal'),
      C.ch('Estado', 'completado', HITO_ESTADOS, {
        get: h => { const e = hitoEstado(h).k; return e === 'done' || e === 'late' ? 'Completado' : e === 'over' ? 'Vencido' : e === 'soon' ? 'Por vencer' : 'En plazo'; },
        set: (o, v) => { if (v === 'Completado' && !o.completado) { o.completado = true; o.fechaReal = o.fechaReal || hoy(); } else if (v && v !== 'Completado' && o.completado) { o.completado = false; o.fechaReal = null; } }
      }),
      C.txt('Responsable', 'resp')
    ],
    tpl: () => ({ nombre: '', fecha: hoy(), completado: false, fechaReal: null, resp: '' })
  },
  decisions: {
    label: 'Decisiones', cfg: 'decisionsList', coll: 'decisiones', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.txt('Comite', 'comite'), C.ch('Decision', 'tipo', DEC_TIPOS), C.note('Tema', 'titulo'),
      C.txt('Responsable', 'solicita'), C.date('FechaCompromiso', 'limite'), C.ch('Estado', 'estado', DEC_ESTADOS_SP)
    ],
    tpl: () => ({ tipo: 'Mantener', titulo: '', recomendacion: '', limite: null, estado: 'Pendiente', resolucion: '', fResol: null, comite: null, solicita: '', area: '', aplicada: false })
  },
  commitments: {
    label: 'Compromisos', cfg: 'commitmentsList', coll: 'compromisos', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.note('Descripcion', 'texto'), C.txt('Responsable', 'resp'), C.txt('SolicitadoPor', 'de'),
      C.date('FechaCompromiso', 'limite'), C.date('FechaCierre', 'fechaReal'), C.ch('Estado', 'estado', ['Abierto', 'Cumplido', 'Cancelado']), C.txt('Fuente', 'origen'), C.txt('Tema', 'tema')
    ],
    tpl: () => ({ ini: null, texto: '', resp: '', de: '', limite: null, fechaReal: null, estado: 'Abierto', origen: 'manual', tema: '', creada: hoy() })
  },
  changes: {
    label: 'Cambios', cfg: 'changesList', coll: 'cambios', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.ch('Tipo', 'tipo', ['Alcance', 'Fecha', 'Presupuesto', 'Recursos', 'Otro']), C.note('Descripcion', 'desc'), C.note('Motivo', 'motivo'), C.note('Impacto', 'impacto'),
      C.txt('Solicitante', 'solicita'), C.date('FechaAnterior', 'fAnt'), C.date('FechaNueva', 'fNue'), C.num('PresupuestoAnterior', 'pAnt'), C.num('PresupuestoNuevo', 'pNue'),
      C.ch('Estado', 'estado', ['Solicitado', 'Aprobado', 'Rechazado']), C.txt('Aprobador', 'aprobador'), C.date('FechaDecision', 'fDec'), C.note('NotaDecision', 'nota'), C.date('FechaSolicitud', 'creada')
    ],
    tpl: () => ({ ini: null, tipo: 'Fecha', desc: '', motivo: '', impacto: '', solicita: '', fAnt: null, fNue: null, pAnt: 0, pNue: 0, estado: 'Solicitado', aprobador: '', fDec: null, nota: '', creada: hoy() })
  },
  notes: {
    label: 'Comentarios', cfg: 'notesList', coll: 'notas', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.txt('Area', 'area'), C.txt('Tipo', 'tipo'), C.txt('Visto', 'visto'), C.txt('VistoPor', 'vistoPor'), C.date('FechaVisto', 'fVisto'), C.txt('Vista', 'vista'), C.txt('Referencia', 'ref'), C.note('Comentario', 'texto'),
      C.txt('Autor', 'autor'), C.txt('Correo', 'correo'), C.txt('Fecha', 'ts'), C.ch('Estado', 'estado', ['Abierto', 'Abordado']), C.txt('AbordadoPor', 'por'), C.date('FechaAbordado', 'fAb')
    ],
    tpl: () => ({ ini: null, area: 'Transversal', tipo: '', visto: '', vistoPor: '', fVisto: null, vista: '', ref: '', texto: '', autor: '', correo: '', ts: hoy() + 'T00:00', estado: 'Abierto', por: '', fAb: null })
  },
  docs: {
    label: 'Documentos', cfg: 'docsList', coll: 'documentos', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'), C.txt('Nombre', 'nombre'), C.txt('Tipo', 'tipo'), C.note('Enlace', 'url'), C.note('Nota', 'nota'),
      C.txt('Autor', 'autor'), C.txt('Correo', 'correo'), C.txt('Fecha', 'ts')
    ],
    tpl: () => ({ ini: null, nombre: '', tipo: 'Otro', url: '', nota: '', autor: '', correo: '', ts: hoy() + 'T00:00' })
  },
  audit: {
    label: 'Bitácora', cfg: 'auditList', coll: 'bitacora', key: 'Title', title: 'ID (Title)',
    cols: [
      C.txt('Title', 'id', { rw: false }), C.txt('ProyectoID', 'ini'),
      { n: 'Fecha', t: 'DateTime', k: 'ts', rw: false, get: b => b.ts ? new Date(b.ts).toISOString() : null },
      C.txt('Usuario', 'autor'), C.ch('Tipo', 'tipo', BIT_TIPOS), C.note('Descripcion', 'texto'), C.txt('Tema', 'tema'), C.txt('EnPresentacion', 'inPres', { rw: false, get: b => b.inPres === false ? 'No' : 'Si' })
    ],
    tpl: () => ({ ts: hoy() + 'T00:00', tipo: 'Comentario', ini: null, autor: '', texto: '', meta: null })
  },
  committees: {
    label: 'Comités', cfg: 'committeesList', coll: 'comites', key: 'Codigo', title: 'Nombre (Title)',
    cols: [C.txt('Title', 'nombre'), C.txt('Codigo', 'id', { rw: false }), C.date('Fecha', 'fecha'), C.txt('Hora', 'hora'), C.txt('Estado', 'estado')],
    tpl: () => ({ nombre: '', fecha: hoy(), hora: '10:00', lugar: 'Teams', estado: 'Programado', resumen: '', narrativa: '', participantes: [], temas: [], decisiones: [], acciones: [], compromisos: [] })
  }
};
const DATOS_COL = { n: 'DatosJSON', t: 'Note' };
export const SETTINGS_KEYS = ['cfg', 'cfgU', 'eventos', 'pres', 'ptpl', 'ptema', 'seq'];
const settingKeys = S => [...SETTINGS_KEYS, ...Object.keys((S && S.psnap) || {}).map(i => 'psnap:' + i)];   // psnap:<id> = presentación congelada       // documentos en APIH_Config
const LOCAL_CFG = ['usuario', 'areaGlobal'];                                // preferencias de sesión: no se comparten

const spEq = (a, b) => {
  const e = x => x == null || x === '';
  if (e(a) && e(b)) return true;
  if (typeof a === 'number' || typeof b === 'number') return +a === +b;
  return a === b;
};

/* Mapeo dominio <-> campos de columna */
const MapaDatos = {
  objOf(ent, f) {
    const S = ESQUEMA[ent]; let o = null;
    try { if (f[DATOS_COL.n]) o = JSON.parse(f[DATOS_COL.n]); } catch (e) { o = null; }
    if (!o) o = Object.assign(S.tpl(), {});     // fila creada fuera de la app
    const idc = S.cols.find(c => c.k === 'id');
    if (idc && f[idc.n] && !o.id) o.id = f[idc.n];
    S.cols.forEach(c => {
      if (!c.rw || !(c.n in f)) return;
      let v = f[c.n];
      if (c.set) { c.set(o, v); return; }
      if (c.t === 'Date') { const d = v ? String(v).slice(0, 10) : null; const cur = o[c.k]; if (!cur || !d || Math.abs(diffD(d, cur)) > 1) o[c.k] = d; return; }   // tolera desfase de zona horaria (±1 día)
      if (c.t === 'Number') { if (v != null && !spEq(v, o[c.k])) o[c.k] = +v; return; }
      if (v === '' || v == null) { if (!(o[c.k] == null || o[c.k] === '')) { if (typeof o[c.k] === 'string') o[c.k] = ''; } return; }
      if (!spEq(v, o[c.k])) o[c.k] = v;
    });
    if (ent === 'risks' || ent === 'milestones' || ent === 'decisions' || ent === 'commitments' || ent === 'changes' || ent === 'notes' || ent === 'docs') { if (o.ini === '') o.ini = null; }
    if (ent === 'projects') { o.deps = o.deps || []; o.est = o.est || []; o.hist = o.hist || []; }
    return o;
  }
};

/* ---------------------------------------------------------------------
   4. DataService · carga, diff y sincronización con la API de APIH
   --------------------------------------------------------------------- */
usarDatos({ ESQUEMA, MapaDatos, DATOS_COL });   // el transporte del ambiente usa el mismo esquema
const COLLS = Object.keys(ESQUEMA);   // projects, risks, milestones, decisions, audit, committees
const backendName = () => BACKEND.nombre;
const backendLabel = () => BACKEND.etiqueta;
const newSvc = () => BACKEND.nuevo(APIH_CONFIG);
export { BACKEND, AuthService, Sesion, PantallaAcceso };
/* Última vista en este equipo (solo con «Recordar en este dispositivo»): se pinta al instante, en solo lectura, mientras llega la actual. Se borra al cerrar sesión. */
const recordado = () => !!(Sesion && Sesion.sess && Sesion.sess._st === 'l');
const correo = () => String((AuthService.user() || {}).email || '').toLowerCase();
const versionApp = () => JSON.stringify(window.APIH_BUILD || {});   // el despliegue la cambia en cada publicación
const VISTA = {
  async _op(modo, f) {
    try {
      const db = await new Promise((ok, no) => { const r = indexedDB.open('apih_vista', 1); r.onupgradeneeded = () => r.result.createObjectStore('v'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      return await new Promise((ok, no) => { const tx = db.transaction('v', modo), q = f(tx.objectStore('v')); tx.oncomplete = () => { db.close(); ok(q.result); }; tx.onerror = tx.onabort = () => { db.close(); no(tx.error); }; });
    } catch (e) { return null; }
  },
  leer(k) { return this._op('readonly', s => s.get(k)); },
  guardar(k, dato) { return this._op('readwrite', s => { s.clear(); return s.put(dato, k); }); },
  borrar() { return this._op('readwrite', s => s.clear()); }
};
export const DataService = {
  mode: 'demo', svc: null, snap: null, timer: null, poll: null, busy: false, again: false, dirty: false, tries: 0,
  st: { state: 'demo', msg: 'Sin conexión', last: null, pending: 0, err: '' },
  setStatus(o) { Object.assign(this.st, o); if (typeof ENLACES.updateSyncUI === 'function') (0, ENLACES.updateSyncUI)(); },
  resolveMode() { return BACKEND.modo(APIH_CONFIG); },
  /* arranque: devuelve el estado inicial de la aplicación */
  async init() {
    this.mode = this.resolveMode();
    if (this.mode === 'demo') { this.setStatus({ state: 'demo', msg: 'Sin servidor · solo lectura' }); return seedState(); }
    try { await AuthService.init(); }
    catch (e) { this.setStatus({ state: 'error', msg: 'Autenticación', err: e.message }); return this.fallback(e.message); }
    if (AuthService.needsLogin) { VISTA.borrar(); this.setStatus({ state: 'auth', msg: 'Inicie sesión' }); return this.fallback('Inicie sesión para conectar con ' + backendName()); }
    return (await this.vistaPrevia()) || this.connect();
  },
  olvidar() { return VISTA.borrar(); },
  async vistaPrevia() {
    if (!recordado()) { VISTA.borrar(); return null; }
    try {
      const d = JSON.parse(await VISTA.leer(correo()));
      if (!d || d.version !== versionApp() || Date.now() - d.at > 7 * 864e5) return null;
      Object.assign(CALC, d.calc, { previo: true, pend: false, pendCalc: false });
      PERM.ctx = d.ctx; PERM.edit = new Map(); FL.verComo = '';
      this.setStatus({ state: 'syncing', msg: 'Actualizando…', err: '' });
      return d.S;
    } catch (e) { return null; }
  },
  guardarVista() {
    if (!this.svc || !recordado() || !PERM.ctx || PERM.ctx.comoDe || CALC.pend || CALC.pendCalc || !ENLACES.St) return;
    try { VISTA.guardar(correo(), JSON.stringify({ version: versionApp(), at: Date.now(), S: ENLACES.St, calc: CALC, ctx: PERM.ctx })); } catch (e) { }
  },
  fallback(why) { this.mode = 'demo'; this.svc = null; this.snap = null; this.offlineWhy = why; return seedState(); },
  async connect() {
    this.mode = this.resolveMode();
    this.svc = newSvc();
    this.setStatus({ state: 'syncing', msg: 'Conectando con ' + backendName() + '…', err: '' });
    try {
      if (this.svc.stamp) this.svc.stamp().then(s => this.stampV = s).catch(() => { });   // se toma antes de leer y no retrasa el arranque
      const t0 = performance.now(), S = await this.loadRemote(true);
      this.st.msLoad = Math.round(performance.now() - t0); this.fullAt = Date.now();
      this.snap = this.snapshot(S); this.dirty = false; this.tries = 0;
      if (S.empty) { ['cfg'].forEach(k => this.snap.settings.delete(k)); this.dirty = true; setTimeout(() => this.commit(), 600); }   // base vacía: se guardan usuarios y parámetros iniciales
      this.setStatus({ state: 'ok', msg: backendLabel(), last: new Date(), pending: 0 });
      this.startPoll();
      return S;
    } catch (e) {
      console.error(e);
      CALC.previo = false; if (e.status === 401 || e.status === 403) VISTA.borrar();   // un corte pasajero no borra la última vista
      this.setStatus({ state: 'error', msg: 'Sin conexión a ' + backendName(), err: e.message });
      return this.fallback(e.message);
    }
  },
  /* Los cálculos pesados llegan después, por completar(), porque juntos se frenan entre sí en el servidor.
     diferir === true (arranque): la pantalla se pinta solo con las listas. 'tardios' (relectura): espera los indicadores y deja cielo y trabajo para después.
     Devuelve null si mientras tanto empezó otra relectura: la suya ya es vieja y no debe pisar nada. */
  async loadRemote(diferir) {
    const n = this.lectura = (this.lectura || 0) + 1, v = this.svc, previa = CALC.previo && St ? St.bitacora : null; v.edit = new Map();
    const pre = v.arranque ? await v.arranque(COLLS.filter(e => diferir !== true || e !== 'audit').concat('settings')).catch(() => null) : null;   // todo lo básico en una sola consulta; sin la función, una por lista
    const sinBitacora = this.sinBitacora = diferir === true && !!pre;   // la bitácora crece sin límite: al arrancar se pide después (completar)
    // con lectura por página, las listas pesadas llegan después de la primera pintura; si ya se muestra la última vista, se carga todo como antes
    const aplazar = !!v.paginas && !CALC.previo && !this.listasPedidas;   // con lectura por página, las listas pesadas solo se piden cuando algo las usa (pedirListas)
    const pesada = leer => aplazar ? Promise.resolve([]) : leer();
    const tardios = this.tardios(aplazar);
    const inicio = diferir === true, aparte = inicio || !!this.calcAparte, yaTardios = diferir ? null : tardios();
    const [prjs, props, riesgos, hitos, decisiones, bitacora, comites, set, compromisos, cambios, notas, docs, df, ctx, personas, calc] = await Promise.all([v.getProjects(), v.getProposals(), pesada(() => v.getRisks()), pesada(() => v.getMilestones()), pesada(() => v.getDecisions()), sinBitacora ? (previa || []).slice() : v.getAudit(), v.getCommittees(), v.getSettings(), pesada(() => v.getCommitments().catch(e => { if (e.status === 404) return []; throw e; })), pesada(() => v.getChanges().catch(e => { if (e.status === 404) return []; throw e; })), v.getNotes().catch(e => { if (e.status === 404 || e.status === 403) return []; throw e; }), v.getDocs().catch(e => { if (e.status === 404 || e.status === 403) return []; throw e; }),
      pre ? pre.defaults : v.rpc('apih_defaults', {}).catch(() => ({})),   // valores por defecto de los parámetros de negocio: del servidor
      pre ? pre.contexto : v.contexto(), pre ? pre.personas || [] : v.personas(), aparte ? null : v.calculos()]);
    const cfg = Object.assign(defaultCfg(), df, set.cfg || {});
    LOCAL_CFG.forEach(k => { cfg[k] = (St && St.cfg && St.cfg[k]) || defaultCfg()[k]; });
    const listos = diferir ? null : await yaTardios;
    if (!inicio && n !== this.lectura) return null;
    const turno = this.turno = (this.turno || 0) + 1;
    // viniendo de la vista guardada o releyendo, los valores ya calculados se mantienen a la vista hasta que lleguen los nuevos
    Object.assign(CALC, CALC.previo ? { pend: false, pendCalc: false, previo: false, viejo: true } : diferir === 'tardios' ? { pend: !!CALC.pend, pendCalc: false, viejo: true } : { hoy: '', senales: {}, trabajo: [], ini: {}, hitos: {}, riesgos: {}, cielo: null, viejo: false, pend: !listos, pendCalc: inicio }, calc || {});   // valores calculados: del servidor
    if (listos) Object.assign(CALC, { cielo: listos[0] }, listos[1] || {});
    else this.resto = this.programar(tardios, turno, aparte, 0);
    this.calcAparte = false;
    if (!ctx) {   // cuenta creada pero sin rol: queda pendiente hasta que Administra la habilite
      VISTA.borrar();
      const a = await v.rpc('apih_solicitar_acceso', { p_nombre: null }).catch(() => null);
      PantallaAcceso.espera(a && a.estado === 'inactivo' ? 'inactivo' : 'pendiente', a && a.email);
      throw new Error('Tu cuenta espera que Administra te asigne un rol.');
    }
    PERM.ctx = ctx; PERM.edit = v.edit; FL.verComo = ctx.comoDe ? ctx.nombre : ''; cfg.usuario = ctx.nombre;   // identidad y permisos: del servidor
    bitacora.sort((a, b) => a.ts < b.ts ? 1 : -1);
    const ini = [...prjs, ...props];
    let S = { v: 3, cfg, ini, hitos, riesgos, decisiones, comites, bitacora, compromisos: compromisos || [], cambios: cambios || [], notas: notas || [], documentos: docs || [], pres: set.pres || [], ptpl: set.ptpl || [], ptema: set.ptema || {}, psnap: Object.fromEntries(Object.keys(set).filter(k => k.startsWith('psnap:')).map(k => [k.slice(6), set[k]])), usuarios: personas, vAj: set._ver, eventos: set.eventos || [], cfgU: set.cfgU || {}, seq: set.seq || {} };
    S.empty = !ini.length && !hitos.length && !riesgos.length;
    if (aplazar) S.sinListas = true;   // la marca viaja con los datos: si la relectura no se aplica, siguen valiendo los anteriores
    return S;
  },
  /* si el cálculo falla (corte o demora del servidor) se reintenta a los 3, 9 y 27 s antes de pedir recargar */
  programar(tardios, turno, conCalculos, intento) {
    return new Promise(listo => setTimeout(() => this.completar(tardios, turno, conCalculos).then(listo, e => {
      console.error(e); if (this.turno !== turno) return listo();
      if (intento < 3) return listo(this.programar(tardios, turno, conCalculos, intento + 1));
      (0, ENLACES.toast)('No se pudieron calcular los indicadores: recarga la página', 'err'); listo();
    }), intento ? 1000 * 3 ** intento : 0));
  },
  async completar(tardios, turno, conCalculos, fallo = 0) {
    const v = this.svc, pintar = () => {   // no redibuja mientras se escribe en la pantalla: se verá en el siguiente dibujo
      if (typeof ENLACES.render === 'function' && !(document.activeElement && document.activeElement.matches('#app input, #app textarea'))) (0, ENLACES.render)();
    };
    const bitP = this.sinBitacora ? v.getAudit().catch(() => null) : null;   // lectura liviana: viaja junto con los cálculos, sin alargar la carga
    if (conCalculos) {
      const calc = await v.calculos();
      if (this.turno !== turno) return;   // una lectura posterior manda
      Object.assign(CALC, calc, { pendCalc: false }); pintar();
    }
    if (bitP) {
      const bit = await bitP;
      if (this.turno !== turno) return;
      if (!bit) throw new Error('No se pudo leer la bitácora');
      bit.sort((a, b) => a.ts < b.ts ? 1 : -1); ENLACES.St.bitacora = bit; this.sinBitacora = false;
      if (this.snap) this.snap.audit = this.snapshot(ENLACES.St).audit;
      pintar();
    }
    const [cielo, tr] = await tardios();
    if (this.turno !== turno) return;
    const falta = cielo === undefined || tr === undefined;   // lo que no llegó queda marcado como viejo y se reintenta a los 3, 9 y 27 s
    Object.assign(CALC, { cielo: cielo || CALC.cielo, pend: false, viejo: falta }, tr || {}); pintar();
    if (!falta) return this.guardarVista();
    if (fallo < 3) setTimeout(() => { if (this.turno === turno) this.completar(tardios, turno, false, fallo + 1).catch(e => console.error(e)); }, 1000 * 3 ** (fallo + 1));
    else (0, ENLACES.toast)('No se pudieron actualizar algunos indicadores: recarga la página', 'err');
  },
  get sinListas() { return !!(ENLACES.St && ENLACES.St.sinListas); },
  /* Trae las listas pesadas la primera vez que una pantalla o acción las necesita; desde ahí cada relectura las incluye.
     Devuelve true solo a quien las incorporó (es quien debe redibujar). */
  async pedirListas() {
    this.listasPedidas = true;
    while (this.sinListas) {
      const base = ENLACES.St, v = this.svc, sin404 = e => { if (e.status === 404) return []; throw e; };
      const l = await (this.enListas || (this.enListas = Promise.all([v.getRisks(), v.getMilestones(), v.getDecisions(), v.getCommitments().catch(sin404), v.getChanges().catch(sin404)]).finally(() => { this.enListas = null; })));
      if (ENLACES.St !== base || !base.sinListas) continue;   // hubo una relectura en medio, o ya las incorporó otro
      const [riesgos, hitos, decisiones, compromisos, cambios] = l;
      Object.assign(base, (0, ENLACES.sanSt)({ riesgos, hitos, decisiones, compromisos, cambios }));
      delete base.sinListas; ENLACES._alertCache = null;
      if (this.snap) { const foto = this.snapshot(base); ['risks', 'milestones', 'decisions', 'commitments', 'changes'].forEach(e => { this.snap[e] = foto[e]; }); }
      return true;
    }
    return false;
  },
  /* Exportar un archivo: las listas que usa se traen solo para armarlo y se sueltan; la pantalla (y sus relecturas) siguen sin ellas */
  async prestadas(nombres, fn) {
    const v = this.svc, sin404 = e => { if (e.status === 404) return []; throw e; };
    const leer = { riesgos: () => v.getRisks(), hitos: () => v.getMilestones(), decisiones: () => v.getDecisions(), compromisos: () => v.getCommitments().catch(sin404), cambios: () => v.getChanges().catch(sin404) };
    const l = await Promise.all(nombres.map(n => leer[n]()));
    const base = ENLACES.St, con = Object.assign({}, base, (0, ENLACES.sanSt)(Object.fromEntries(nombres.map((n, k) => [n, l[k]]))));
    delete con.sinListas; ENLACES._alertCache = null; ppInval(); ENLACES.St = con;
    try { fn(); } finally { ENLACES.St = base; ENLACES._alertCache = null; ppInval(); }
  },
  /* firma por registro = JSON del registro (sirve para saber si algo cambió en el servidor) */
  snapshot(S) {
    const prev = St; ENLACES.St = S; const out = {};
    try {
      COLLS.forEach(ent => { const m = new Map(); (S[ESQUEMA[ent].coll] || []).filter(ESQUEMA[ent].filter || (() => true)).forEach(o => m.set(o.id, JSON.stringify(o))); out[ent] = m; });
      out.settings = new Map(); settingKeys(S).forEach(k => out.settings.set(k, JSON.stringify(this.settingValue(S, k))));
    } finally { ENLACES.St = prev; }
    return out;
  },
  settingValue(S, k) { if (k.startsWith('psnap:')) return S.psnap[k.slice(6)]; if (k === 'cfg') { const c = Object.assign({}, S.cfg); LOCAL_CFG.forEach(x => delete c[x]); return c; } return S[k]; },
  /* llamado por save(): programa un envío diferido */
  commit() {
    this.dirty = true; this.gen = (this.gen || 0) + 1;
    if (!this.svc || !this.snap) { if (typeof ENLACES.updateSyncUI === 'function') (0, ENLACES.updateSyncUI)(); return; }
    clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 500);
  },
  /* Cambios pendientes: SOLO ajustes de usuario (preferencias, presentaciones, eventos). Todo registro de negocio se escribe con comandos del servidor (cmdServidor);
     la API rechaza la escritura genérica de las listas de dominio. */
  diff() {
    const ops = [], S = St;
    settingKeys(S).forEach(k => { const sig = JSON.stringify(this.settingValue(S, k)); if (this.snap.settings.get(k) !== sig) ops.push({ t: 's', k, v: this.settingValue(S, k), sig }); });
    return ops;
  },
  async flush() {
    if (!this.svc || !this.snap) return;
    if (this.busy) { this.again = true; return; }
    const ops = this.diff(), ver = St.vAj; this.setStatus({ pending: ops.length });
    if (!ops.length) { this.dirty = false; this.setStatus({ state: 'ok', msg: backendLabel() }); return; }
    this.busy = true; this.setStatus({ state: 'syncing', msg: 'Sincronizando ' + ops.length + ' cambio(s)…', err: '' });
    let fail = null, done = 0, ajenos = null, otros = false;
    for (const op of ops) {
      try { await this.svc.saveSetting(op.k, op.v, ver); this.snap.settings.set(op.k, op.sig); done++; this.setStatus({ pending: ops.length - done }); }
      catch (e) { fail = fail || e; if ((e.status === 409 && this.svc.controlaCambios) || e.status === 400) ajenos = e; else otros = true; }   // 400 = rechazo por regla: reintentar no lo arregla
    }
    this.busy = false;
    if (ajenos && !otros) {   // otra persona guardó antes: no se reintenta encima; se muestra lo vigente y se repite a mano
      this.tries = 0; this.dirty = false; this.again = false;
      (0, ENLACES.toast)((ajenos.detalle || ajenos.message) + '. Tu último cambio de configuración no se guardó.', 'err');
      await this.refresh(true, true); return;
    }
    if (fail) {
      this.tries++; this.setStatus({ state: 'error', msg: 'Error de sincronización', err: fail.message, pending: this.diff().length });
      if (this.tries === 1 && typeof ENLACES.toast === 'function') (0, ENLACES.toast)('No se pudo guardar en ' + backendName() + ': ' + fail.message, 'err');
      clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), Math.min(60000, 5000 * this.tries));
    } else {
      this.tries = 0; this.dirty = false;
      this.setStatus({ state: 'ok', msg: backendLabel(), last: new Date(), pending: 0 });
      if (ops.some(o => o.k === 'cfg') && ENLACES.ajustesGuardados) (0, ENLACES.ajustesGuardados)();
      if (this.again) { this.again = false; this.commit(); }
    }
  },
  /* relectura desde la API (manual o periódica). force = descarta cambios locales */
  refresh(silent, force) {
    const p = this._releer(silent, force); if (force) this.ultima = p; return p;
  },
  async _releer(silent, force) {
    for (let k = 0; force && this.busy && k < 40; k++) await new Promise(r => setTimeout(r, 250));
    if (!this.svc || !this.snap) return;
    if (this.busy || (!force && this.leyendo)) return force ? false : undefined;   // el sondeo no se cruza con una relectura en curso
    if (!force && (this.dirty || (typeof ENLACES.Modal !== 'undefined' && ENLACES.Modal.cur))) return;
    try {
      /* V9: sondeo liviano. Si ninguna lista cambió y la última lectura completa sigue vigente, no se relee nada. Vigente: con lectura de cambios, hasta que
         cambia el día (lo calculado depende de él; lo escrito fuera de la API se avisa en la marca); sin ella, 10 min. */
      if (silent && !force && this.svc.stamp) {
        let st = null; try { st = await this.svc.stamp(); } catch (e) { st = null; }
        const vigente = this.svc.cambiosDesde ? new Date(this.fullAt || 0).toDateString() === new Date().toDateString() : Date.now() - (this.fullAt || 0) < 600000;
        if (st && st === this.stampV && vigente) { this.setStatus({ state: 'ok', msg: backendLabel(), last: new Date(), err: '' }); return; }
        if (st && st !== this.stampV && vigente && String(st).split('|')[1] === String(this.stampV).split('|')[1] && await this.ponerseAlDia()) return;
        this._nextStamp = st;
      }
      if (!force && this.leyendo) return;
      const t0 = performance.now(), gen0 = this.gen || 0;
      this.leyendo = (this.leyendo || 0) + 1;
      try {
        const S = await this.loadRemote('tardios');
        if (!S) return this.ultima;   // la reemplazó una posterior: quien esperaba, espera a esa
        const turno = this.turno, resto = this.resto;
        await this.aplicar(S, silent, force, t0, gen0);   // se ve de inmediato; cielo y trabajo llegan después
        if (this.alAplicar) this.alAplicar();
        await resto;
        if (this.turno !== turno) return this.ultima;
      } finally { this.leyendo--; }
    } catch (e) { this.setStatus({ state: 'error', msg: 'Error al leer ' + backendName(), err: e.message }); if (!silent) (0, ENLACES.toast)(e.message, 'err'); return false; }
  },
  /* Sondeo: si otras personas cambiaron algo, se releen solo esos registros. false = hay que releer todo. */
  async ponerseAlDia() {
    if (!this.svc.cambiosDesde || !this.stampV) return false;
    let r;
    try { r = await this.svc.cambiosDesde(this.stampV); } catch (e) { console.error(e); return false; }
    if (!r || !r.cambios || (r.cambios.length && !await this.releerEscritos(r.cambios))) return false;
    this.stampV = r.actualizado + '|' + String(this.stampV).split('|')[1]; this.setStatus({ state: 'ok', msg: backendLabel(), last: new Date(), err: '' });
    return true;
  },
  /* Tras guardar un hito, riesgo, compromiso, decisión o solicitud de cambio o una iniciativa sin cambiarle el área, se releen solo los registros que el servidor dice haber escrito, no todas las listas.
     Devuelve false si no se puede asegurar el resultado: entonces se relee todo, como antes. */
  async releerEscritos(escritos) {
    const v = this.svc, admitidas = ['APIH_Hitos', 'APIH_Riesgos', 'APIH_Compromisos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Proyectos', 'APIH_Propuestas', 'APIH_Bitacora'];
    const libre = () => !this.busy && !this.dirty && !this.leyendo && !this.sinBitacora && !CALC.previo;
    if (!v.releidos || !escritos || !escritos.length || !this.snap || !libre() || escritos.some(x => !admitidas.includes(x[0]))) return false;
    const base = ENLACES.St, lectura = this.lectura, gen = this.gen || 0;
    let filas;
    try { filas = await v.releidos(escritos); } catch (e) { console.error(e); return false; }
    if (ENLACES.St !== base || this.lectura !== lectura || (this.gen || 0) !== gen || !libre()) return false;   // otra lectura o edición en medio
    const S = Object.assign({}, base), tocadas = new Set();
    for (const f of filas) {
      const coll = ESQUEMA[f.ent].coll;
      if (!tocadas.has(coll)) { S[coll] = base[coll].slice(); tocadas.add(coll); }
      const k = S[coll].findIndex(o => o.id === f.id);
      if (k < 0 && base.sinListas && ['hitos', 'riesgos', 'decisiones', 'compromisos', 'cambios'].includes(coll)) continue;   // lista no traída: solo se actualiza lo que ya está suelto en pantalla
      if (!f.objeto) { if (coll === 'ini') return false; if (k >= 0) S[coll].splice(k, 1); this.snap[f.ent].delete(f.id); continue; }
      (0, ENLACES.sanSt)({ [coll]: [f.objeto] });
      if (coll === 'ini' && k >= 0 && ['area', 'areas'].some(c => JSON.stringify(S[coll][k][c]) !== JSON.stringify(f.objeto[c]))) return false;   // cambia quién ve lo suyo
      if (k >= 0) S[coll][k] = f.objeto; else if (coll === 'ini') return false; else S[coll].push(f.objeto);
      this.snap[f.ent].set(f.objeto.id, JSON.stringify(f.objeto));
    }
    if (tocadas.has('bitacora')) S.bitacora.sort((a, b) => (a.ts < b.ts ? 1 : -1));
    delete S.fichas; delete S.cocina; delete S.dePersona; ENLACES.St = S; ENLACES._alertCache = null; const turno = this.turno = (this.turno || 0) + 1;   // con datos nuevos se vuelven a pedir las páginas y cifras
    Object.assign(CALC, { pendCalc: false, viejo: true });
    (0, ENLACES.render)();
    this.resto = this.programar(this.tardios(), turno, true, 0);
    return true;
  },
  /* ---- tenedores sin las listas: se piden los propios y los que la pantalla usa (los últimos 400 vuelven con cada relectura) ---- */
  usaCielo(id) {
    const s = this.cieloDe || (this.cieloDe = new Set()); s.delete(id); s.add(id);
    const P = (CALC.cielo || {}).parcial;
    if (!P || P.ids[id] || CALC.previo || !this.svc || this.cieloEnCamino) return;
    this.cieloEnCamino = setTimeout(async () => {
      const C = CALC.cielo, faltan = C && C.parcial ? [...this.cieloDe].filter(x => !C.parcial.ids[x]) : [];
      try {
        if (!faltan.length) return;
        const r = await this.leerCielo(this.svc, faltan);
        if (CALC.cielo !== C) return;   // llegó una lectura completa o nueva: ya trae lo pedido
        ['proy', 'hist', 'impecables', 'pasos'].forEach(k => Object.assign(C[k] || (C[k] = {}), r[k]));
        Object.assign(C.parcial.ids, r.parcial.ids);
      } catch (e) { console.error(e); return; }
      finally { this.cieloEnCamino = 0; }
      if (typeof ENLACES.render === 'function') (0, ENLACES.render)();
    }, 0);
  },
  /* `ids` = null: cálculo completo. El servidor admite 200 iniciativas por llamada. */
  async leerCielo(v, ids) {
    if (!ids) return v.rpc('apih_cielo', {});
    let C = null, k = 0;
    do {
      const r = await v.rpc('apih_cielo', { p_filtros: { inis: ids.slice(k, k + 200) } });
      if (!C) C = r; else ['proy', 'hist', 'impecables', 'pasos'].forEach(q => Object.assign(C[q] || (C[q] = {}), r[q]));
      k += 200;
    } while (k < ids.length);
    C.parcial = { ids: Object.fromEntries(ids.map(i => [i, true])) };
    return C;
  },
  tardios(sinListas = !!(ENLACES.St && ENLACES.St.sinListas)) { const v = this.svc; return () => Promise.all([this.leerCielo(v, v.paginas && sinListas ? [...(this.cieloDe || [])].slice(-400) : null).catch(() => undefined), v.rpc('apih_trabajo', v.paginas ? { p_filtros: { senales: [...(this.senalesDe || [])].slice(-200) } } : {}).catch(() => undefined)]); },   // undefined = falló
  async aplicar(S, silent, force, t0, gen0) {
    const snap = this.snapshot(S);
    /* si el usuario editó mientras se leía, no se pisa su trabajo con la lectura (salvo force) */
    const ocupado = () => !force && (this.dirty || this.busy || (this.gen || 0) !== gen0 || (typeof ENLACES.Modal !== 'undefined' && ENLACES.Modal.cur));
    if (ocupado()) return;
    this.setStatus({ msLoad: Math.round(performance.now() - t0) }); this.fullAt = Date.now();
    if (this.svc.stamp) {   // la marca solo sirve al sondeo: se pide sin frenar el redibujo
      const marca = this._nextStamp; this._nextStamp = null;
      if (marca) this.stampV = marca; else this.svc.stamp().then(s => this.stampV = s).catch(() => { });
    }
    const same = COLLS.every(e => { const a = snap[e], b = this.snap[e]; return a.size === b.size && [...a].every(([k, s]) => b.get(k) === s); }) && settingKeys(S).every(k => snap.settings.get(k) === this.snap.settings.get(k));
    this.setStatus({ state: 'ok', msg: backendLabel(), last: new Date(), err: '' });
    if (same && !force && !S.sinListas) { ENLACES.St.vAj = S.vAj; this.guardarVista(); return; }   // sin las listas no se puede comparar: se redibuja y se vuelven a pedir las páginas
    ENLACES.St = S; this.snap = snap; this.dirty = false; ENLACES._alertCache = null; if (typeof ENLACES.shell === 'function') { (0, ENLACES.shell)(); } (0, ENLACES.render)();
    this.guardarVista();
    if (!silent) (0, ENLACES.toast)('Datos recargados desde ' + backendName());
  },
  startPoll() {
    clearInterval(this.poll); const s = APIH_CONFIG.pollSec; if (s > 0) this.poll = setInterval(() => { if (document.visibilityState === 'visible') this.refresh(true); }, s * 1000);
  },
  async testConnection() {
    const t = newSvc(), out = [];
    await AuthService.init();
    for (const ent of [...COLLS, 'settings', 'roles']) {
      try { const n = (await t.listItems(ent)).length; out.push('✔ ' + t.listName(ent) + ': ' + n + ' registros'); }
      catch (e) { out.push('✘ ' + t.listName(ent) + ': ' + e.message); }
    }
    return out;
  }
};


// Enlaces para módulos anteriores (ver 00-registro.js)
Object.defineProperties(ENLACES, {
  AuthService: { get: () => AuthService, enumerable: true, configurable: true },
  DataService: { get: () => DataService, enumerable: true, configurable: true },
});

