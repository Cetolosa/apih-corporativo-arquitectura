/* V010: la lista de hitos resuelta en Azure SQL debe dar lo mismo que el cálculo sobre las filas, por perfil y filtro; y sostener volumen. */
import { listaRegistros, listaFicha } from '../src/commands/listaRegistros.js';
import { listar } from '../src/domain/registros.js';
import { listaCalendario } from '../src/commands/listaCalendario.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import sql from 'mssql';
import { AzureSqlBackend } from '../src/store/azuresql.js';
import { UnitOfWork, relojReal } from '../src/store/uow.js';
import { Ctx } from '../src/domain/ctx.js';
import { escribirFila, borrarFila } from '../src/domain/pipeline.js';
import { listaHitos, listaIniciativas, listaBitacora, listaRiesgos } from '../src/commands/listas.js';
import { listaPortafolio, listaTablero, listaCronograma, listaRoadmap } from '../src/commands/listaPortafolio.js';
import { cargarResumenes } from '../src/tools/resumir.js';
import { pantallaCapacidad } from '../src/commands/capacidad.js';
import { pantallaAnalisis, hallazgosDeRiesgos, hallazgosDeHitosYDecisiones, hallazgosDeProyectos, hallazgosDeRoadmap } from '../src/commands/analisis.js';
import { pantallaHojaRuta } from '../src/commands/hojaruta.js';
import { resumenEjecutivo } from '../src/commands/resumenEjecutivo.js';
import { inicio } from '../src/commands/inicio.js';
import { contadores, filtroGlobal, responsables, iniciativasDe } from '../src/commands/contadores.js';
import { listaTramites } from '../src/commands/listasTramites.js';
import { COMANDOS } from '../src/commands/index.js';
import { perfil } from './helpers.js';
import { trabajo } from '../src/commands/trabajo.js';
import { carteraTenedores } from '../src/commands/tenedores.js';
import { cielo } from '../src/commands/cielo.js';
import { stamp } from '../src/domain/registros.js';
import { cargarTenedores } from '../src/tools/tenedores.js';
import { ponerTenedoresAlDia } from '../src/commands/tenedores.js';

const SERVER = process.env.SQL_TEST_SERVER;
const VOL = Number(process.env.APIH_VOLUMEN ?? 100_000);
// Meta aprobada (26-12-2026): 100.000 iniciativas con 1.000.000 de hitos, riesgos y bitácora. La CI corre 100.000 de cada cosa.
const VOL_INI = Number(process.env.APIH_VOLUMEN_INI ?? Math.min(VOL, 100_000));
const base = { servidor: SERVER!, base: process.env.SQL_TEST_DB ?? 'apih_ci', usuario: process.env.SQL_TEST_USER ?? 'sa', clave: process.env.SQL_TEST_PASSWORD, identidadAdministrada: false, confiarCertificado: true };
const ADM = 'v10.admin@aramark.cl', ED = 'v10.ed@aramark.cl', RES = 'v10.rest@aramark.cl', TODO = 'v10.todo@aramark.cl';

describe.skipIf(!SERVER)('Azure SQL real · lista de hitos indexada', () => {
  let b: AzureSqlBackend, pool: sql.ConnectionPool;
  const como = <T>(email: string | null, fn: (c: Ctx) => Promise<T>, service = false): Promise<T> => b.exclusivo(async () => {
    const uow = new UnitOfWork(b, relojReal), r = await fn(new Ctx(uow, { email, service })); await uow.commit(); return r;
  });
  const poner = (lista: string, id: string, j: any) => como(null, c => escribirFila(c, lista, id, 'p1.' + JSON.stringify({ ...j, id })), true);
  const dia = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

  beforeAll(async () => {
    b = new AzureSqlBackend(base);
    pool = await new sql.ConnectionPool({ server: SERVER!, database: base.base, user: base.usuario, password: base.clave!, options: { encrypt: true, trustServerCertificate: true }, requestTimeout: 900000 }).connect();
    await pool.request().query('ALTER DATABASE CURRENT SET RECOVERY SIMPLE');   // la carga de volumen no debe llenar el registro de transacciones
    await como(null, async c => {
      for (const p of [perfil({ email: ADM, rol: 'admin', app_rol: 'Administra' }), perfil({ email: ED, areas: ['V10A'] }), perfil({ email: RES, proyectos: ['V10-2'] }), perfil({ email: TODO, ve_todo: true })]) await c.uow.putPerfil(p);
    }, true);
    const ini = (id: string, area: string, extra = {}) => poner('APIH_Proyectos', id, { titulo: 'Título ' + id, area, tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', ...extra });
    await ini('V10-1', 'V10A'); await ini('V10-2', 'V10B'); await ini('V10-3', 'V10A', { estado: 'Stand By' }); await ini('V10-4', ''); await ini('V10-5', 'V10B,Transversal');
    let n = 0;
    for (const i of ['V10-1', 'V10-2', 'V10-3', 'V10-4', 'V10-5']) for (const d of [-20, 2, 15, 40]) {
      n++; await poner('APIH_Hitos', `v10-h${String(n).padStart(2, '0')}`, { ini: i, nombre: 'Hito ' + n, fecha: dia(d), cat: n % 3 ? 'Técnico' : '', resp: n % 4 ? '' : 'Omar Op', completado: n % 7 === 0, fechaReal: n % 7 === 0 ? dia(d + (n % 2)) : null });
    }
  }, 120_000);
  afterAll(async () => {
    await pool?.request().query("WHILE 1 = 1 BEGIN DELETE TOP (20000) FROM apih.registros WHERE id LIKE 'v10-%'; IF @@ROWCOUNT = 0 BREAK; CHECKPOINT; END; DELETE FROM apih.perfiles WHERE email LIKE 'v10.%'");
    await pool?.close(); await b?.cerrar();
  }, 900_000);

  const filtros: any[] = [{}, { est: 'over' }, { est: 'soon' }, { est: 'done' }, { est: 'ok' }, { cat: 'Técnico' }, { cat: '—' }, { q: 'título v10-5' }, { q: 'hito 1' }, { q: 'HITO título' }, { q: 'ito' }, { q: 'v10-2', est: 'over' }, { ini: 'V10-2' }, { resp: 'Omar Op' }, { persona: 'Omar Op' }, { area: 'V10A' }, { area: 'Transversal' }, { tipo: 'prj' }, { tipo: 'prop' },
    { cat: 'Técnico', est: 'over' }, { area: 'V10A', est: 'soon' }, { persona: 'Ada Admin', est: 'ok' }, { persona: 'Omar Op', cat: '—' }, { tipo: 'prj', est: 'done' }];
  const soloV10 = async (email: string, f: any, referencia: boolean) => {
    const out: any[] = []; let cursor: string | null = null, primera: any = null;
    do { const r: any = await como(email, c => listaHitos(c, { p_filtros: f, p_limite: 3, p_cursor: cursor }, referencia)); primera ??= r; out.push(...r.filas); cursor = r.cursor; } while (cursor);
    return { filas: out, total: primera.total, totales: primera.totales, semanas: primera.semanas };
  };

  it('cada página de registros es el recorte exacto de la lista completa, por perfil (H21)', async () => {
    for (const email of [ADM, ED, RES, TODO]) {
      const todo = await como(email, c => listar(c, 'APIH_Hitos', 0, 1_000_000));
      for (let off = 0; off <= todo.length; off += 7) expect(await como(email, c => listar(c, 'APIH_Hitos', off, 7))).toEqual(todo.slice(off, off + 7));
    }
  }, 120_000);

  it('la marca cuenta lo escrito fuera de la API y no los guardados propios', async () => {
    const n = () => como(ADM, c => stamp(c)).then(s => s.n);
    const antes = await n();
    await poner('APIH_Notas', 'v10-ext', { texto: 'por la API' });
    expect(await n()).toBe(antes);
    await pool.request().query("UPDATE apih.registros SET actualizado = SYSUTCDATETIME() WHERE lista = N'APIH_Notas' AND id = N'v10-ext'");
    expect(await n()).toBe(antes + 1);
    await pool.request().query("UPDATE apih.perfiles SET nombre = nombre WHERE email = N'v10.ed@aramark.cl'");
    expect(await n()).toBe(antes + 2);
  });

  it('mismas filas, totales y permisos que el cálculo de referencia', async () => {
    let distintas = 0;
    for (const email of [ADM, ED, RES, TODO]) for (const f of filtros) {
      const [sqlr, ref] = [await soloV10(email, f, false), await soloV10(email, f, true)];
      expect(sqlr, `${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (ref.total) distintas++;
    }
    expect(distintas).toBeGreaterThan(20);   // la comparación no puede pasar porque todo venga vacío
  }, 300_000);

  it('buscador de iniciativas: mismas filas, total y permisos que el cálculo de referencia', async () => {
    const todas = async (email: string, f: any, referencia: boolean) => {
      const out: any[] = []; let cursor: string | null = null, total = 0;
      do { const r: any = await como(email, c => listaIniciativas(c, { p_filtros: f, p_limite: 2, p_cursor: cursor }, referencia)); total = r.total; out.push(...r.filas); cursor = r.cursor; } while (cursor);
      return { filas: out.filter(x => x.id.startsWith('V10-')), total: f.q ? total : 0 };   // sin texto puede haber iniciativas de otras pruebas
    };
    let conFilas = 0;
    for (const email of [ADM, ED, RES, TODO]) for (const f of [{ q: 'título v10' }, { q: 'v10 2' }, { q: 'ítulo' }, {}, { sb: true }, { q: 'v10', sb: true }, { area: 'V10A' }, { area: 'Transversal' }, { tipo: 'prj' }, { tipo: 'prop' }, { persona: 'Ada Admin' }]) {
      const ref = await todas(email, f, true);
      expect(await todas(email, f, false), `${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (ref.filas.length) conFilas++;
    }
    expect(conFilas).toBeGreaterThan(10);
  }, 120_000);

  it('«Mi trabajo» leyendo solo lo de la persona da lo mismo que leyendo todo', async () => {
    const yo = 'v10.ed';
    await poner('APIH_Proyectos', 'V10-T1', { titulo: 'Trabajo propio', area: 'V10A', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: yo, finPlan: dia(-5), presupuesto: 100, gastado: 90, actualizada: dia(-40) });
    await poner('APIH_Proyectos', 'V10-T2', { titulo: 'Trabajo ajeno', area: 'V10B', tipo: 'Proyecto', estado: 'En curso', lider: 'Omar Op' });
    await poner('APIH_Hitos', 'v10-t1', { ini: 'V10-T1', nombre: 'Vencido', fecha: dia(-3) });
    await poner('APIH_Riesgos', 'v10-tr', { ini: 'V10-T2', desc: 'Mío en ajena', dueno: yo, prob: 5, imp: 5, estado: 'Abierto', fRev: dia(1) });
    await poner('APIH_Decisiones', 'v10-td', { ini: 'V10-T2', titulo: 'Pido', solicita: yo, estado: 'Pendiente', limite: dia(2) });
    await poner('APIH_Compromisos', 'v10-tc', { ini: 'V10-T2', texto: 'Compromiso', resp: yo, estado: 'Abierto', limite: dia(-1) });
    await poner('APIH_Comites', 'v10-tk', { nombre: 'Comité', acciones: [{ id: 'a1', ini: 'V10-T1', texto: 'Acción', resp: yo, estado: 'Abierta', limite: dia(4) }] });
    await cargarResumenes(b, 2);
    expect(await como(ED, c => c.uow.backend.candidatosTrabajo!(yo)), 'no quedan pendientes: se usan los índices').not.toBeNull();
    for (const email of [ADM, ED, RES, TODO]) for (const pedidas of [[], ['V10-T1'], ['V10-T2', 'V10-2', 'NO-EXISTE']])
      expect(await como(email, c => trabajo(c, pedidas)), `${email} ${pedidas.join()}`).toEqual(await como(email, c => trabajo(c, pedidas, true)));
    expect((await como(ED, c => trabajo(c, [])) as any).trabajo.length).toBeGreaterThan(2);
  });

  it('tenedores: el resumen por proyecto da la misma cartera que el cálculo completo, sigue a los guardados y no vale si está atrasado', async () => {
    const proy = (id: string, area: string, extra = {}) => poner('APIH_Proyectos', id, { titulo: 'Tenedor ' + id, area, tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: 'Ada Admin', creada: dia(-200), inicioPlan: dia(-90), finPlan: dia(30), avance: 40, actualizada: dia(-1), hist: [[dia(-20), 20], [dia(-6), 40]], ...extra });
    await proy('V31-1', 'V10A'); await proy('V31-2', 'V10B', { finPlan: dia(-20), actualizada: dia(-40), hist: [] }); await proy('V31-3', 'V10A,V10B', { fase: 'Cierre' });
    await poner('APIH_Hitos', 'v31-h1', { ini: 'V31-1', nombre: 'vencido', fecha: dia(-12) });
    await poner('APIH_Compromisos', 'v31-c1', { ini: 'V31-2', texto: 'c', estado: 'Abierto', limite: dia(-9), creada: dia(-60) });
    await poner('APIH_Riesgos', 'v31-r1', { ini: 'V31-1', desc: 'r', estado: 'Abierto', prob: 5, imp: 5, fRev: dia(-2) });
    await poner('APIH_Bitacora', 'v31-b1', { ini: 'V31-1', tipo: 'Actualización', ts: dia(0) + 'T10:00:00', texto: 'avance' });
    const hoy = await como(ADM, c => c.hoy()), alc = { todo: true, proyectos: null, areas: [] };
    const guardado = () => como(ADM, c => c.uow.backend.tenedoresCartera!({ alcance: alc, area: '', hoy }));
    expect(await guardado(), 'antes de la tarea diaria no vale').toBeNull();
    const comparar = async (momento: string) => {
      expect(await guardado(), 'se usa el resumen: ' + momento).not.toBeNull();
      for (const email of [ADM, ED, RES, TODO]) for (const area of ['Todas', 'V10A', 'V10B', 'NO-EXISTE']) {
        const a = { p_filtros: { area } };
        expect(await como(email, c => carteraTenedores(c, a)), `${momento} ${email} ${area}`).toEqual(await como(email, c => carteraTenedores(c, a, true)));
      }
      // apih_cielo acotado: cada dato igual al del cálculo completo
      for (const email of [ADM, ED, RES, TODO]) for (const pide of [{ inis: ['V31-1'], persona: '' }, { inis: ['V31-2', 'V31-3'], persona: 'Ada Admin' }]) {
        const ref: any = await como(email, c => cielo(c)), a: any = await como(email, c => cielo(c, pide)), caso = `${momento} ${email} ${JSON.stringify(pide)}`;
        for (const k of ['W', 'tareas', 'yo'] as const) expect(a[k], `${k} ${caso}`).toEqual(ref[k]);
        for (const k of ['proy', 'hist', 'impecables', 'pasos', 'personas'] as const) for (const id of Object.keys(a[k])) expect(a[k][id], `${k} ${id} ${caso}`).toEqual(ref[k][id]);
        for (const id of pide.inis) for (const k of ['proy', 'hist', 'pasos'] as const) expect(a[k][id], `pedida ${k} ${id} ${caso}`).toEqual(ref[k][id]);
      }
    };
    expect(await cargarTenedores(b, 3)).toBeGreaterThan(2);
    // lo que cuenta en las insignias de Ada fuera de sus iniciativas
    await proy('V31-4', 'V10B', { lider: 'Otra Persona' });
    await poner('APIH_Cambios', 'v31-k1', { ini: 'V31-4', tipo: 'Fecha', estado: 'Aprobado', solicita: 'Ada Admin', fAnt: dia(10), creada: dia(-25) });
    await poner('APIH_Compromisos', 'v31-c2', { ini: 'V31-4', texto: 'c', estado: 'Cumplido', resp: 'Ada Admin', limite: dia(-3), fechaReal: dia(-4), creada: dia(-60) });
    await poner('APIH_Bitacora', 'v31-b3', { ini: 'V31-4', tipo: 'Actualización', autor: 'Ada Admin', ts: dia(-2) + 'T10:00:00', texto: 'Actualización semanal: listo' });
    await cargarResumenes(b, 50);
    await comparar('tras la tarea');
    // entre la medianoche y el fin de la tarea del día valen las cifras de ayer; con más atraso o configuración cambiada, no
    // relativo al «hoy» del servidor (hora de Chile), no al de dia(), que va en UTC
    const rel = (n: number) => new Date(Date.parse(hoy + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const marcar = (h: number | null, l: number | null) => pool.request().input('h', sql.Date, h === null ? null : rel(h)).input('l', sql.Date, l === null ? null : rel(l))
      .query('UPDATE apih.tenedores_estado SET hoy = @h, listo = @l');
    const cifras = await guardado();
    await marcar(-1, -1);
    expect(await guardado(), 'antes de que parta la tarea').toEqual(cifras);
    await b.exclusivo(() => b.tenedoresNuevoDia!(hoy));
    expect(await guardado(), 'con la tarea a medias').toEqual(cifras);
    await marcar(-2, -2);
    expect(await guardado(), 'con dos días de atraso no vale').toBeNull();
    await marcar(null, -1);
    expect(await guardado(), 'con la configuración cambiada no vale').toBeNull();
    await cargarTenedores(b, 50);
    await poner('APIH_Hitos', 'v31-h1', { ini: 'V31-1', nombre: 'vencido', fecha: dia(-12), completado: true, fechaReal: dia(-12) });
    await poner('APIH_Bitacora', 'v31-b2', { ini: 'V31-2', tipo: 'Actualización', ts: dia(0) + 'T11:00:00', texto: 'Sin novedades' });
    await cargarResumenes(b, 2);
    await comparar('tras guardar');
    await como(null, c => borrarFila(c, 'APIH_Proyectos', 'V31-3'), true);
    await comparar('tras borrar un proyecto');
    const cfg = await como(null, c => c.cfg(), true);
    await poner('APIH_Config', 'cfg', { ...cfg, umbralCritico: 26 });
    expect(await guardado(), 'un cambio de configuración lo invalida').toBeNull();
    await cargarTenedores(b, 50);
    await comparar('tras recalcular');
    // las demás pruebas comparten la base: se deja como estaba
    await poner('APIH_Config', 'cfg', cfg);
    for (const [lista, id] of [['APIH_Hitos', 'v31-h1'], ['APIH_Compromisos', 'v31-c1'], ['APIH_Riesgos', 'v31-r1'], ['APIH_Bitacora', 'v31-b1'], ['APIH_Bitacora', 'v31-b2'], ['APIH_Bitacora', 'v31-b3'], ['APIH_Compromisos', 'v31-c2'], ['APIH_Cambios', 'v31-k1'], ['APIH_Proyectos', 'V31-4'], ['APIH_Proyectos', 'V31-1'], ['APIH_Proyectos', 'V31-2']] as const)
      await como(null, c => borrarFila(c, lista, id), true);
    await cargarResumenes(b, 50);
  }, 600000);

  it('portafolio: el resumen guardado da lo mismo que el cálculo completo, por perfil, filtro y orden, y sigue a los cambios', async () => {
    const extra: any[] = [
      { inicioPlan: '2026-01-05', finPlan: dia(-30), avance: 40, fase: 'Ejecución', rag: 'Rojo', prioridad: 'Alta', presupuesto: 100, gastado: 10, beneficio: 30, moneda: 'USD', sponsor: 'Sonia Sponsor', tipoIni: 'Mejora' },
      { inicioPlan: '2026-03-01', finPlan: dia(90), finEst: dia(120), fase: 'Planificación', rag: 'Verde', prioridad: 'Baja', presupuesto: 500, proveedor: 'Acme', categoria: 'Menús', desc: 'integración de menús', avanceManual: 70 },
      { estado: 'Finalizado', fase: 'Cierre', finPlan: dia(-100), finReal: dia(-80), rag: 'Ámbar', presupuesto: 50 },
    ];
    for (const [k, e] of extra.entries()) await poner('APIH_Proyectos', `V10-P${k + 1}`, { titulo: `Cartera ${3 - k}`, area: k === 1 ? 'V10B' : 'V10A', tipo: 'Proyecto', estado: 'En curso', lider: k ? 'Omar Op' : 'Ada Admin', ...e });
    await poner('APIH_Propuestas', 'V10-Q1', { titulo: 'Cartera propuesta', area: 'V10A', tipo: 'Propuesta', estado: 'Vigente', fase: 'Evaluación', lider: 'Ada Admin' });
    await poner('APIH_Hitos', 'v10-p1', { ini: 'V10-P1', nombre: 'Uno', fase: 'Ejecución', fecha: dia(-3) });
    await poner('APIH_Hitos', 'v10-p2', { ini: 'V10-P1', nombre: 'Dos', fase: 'Ejecución', fecha: dia(20), completado: true });
    await poner('APIH_Hitos', 'v10-p3', { ini: 'V10-P2', nombre: 'Tres', fase: 'Planificación', fecha: dia(200) });
    await cargarResumenes(b, 2);   // lo que ya existía antes de V019
    const todo = async (email: string, f: any, referencia: boolean) => {
      const out: any[] = []; let cursor: string | null = null, primera: any = null, vueltas = 0;
      do { const r: any = await como(email, c => listaPortafolio(c, { p_filtros: f, p_limite: 3, p_cursor: cursor }, referencia)); primera ??= r; out.push(...r.filas); cursor = r.cursor; } while (cursor && ++vueltas < 100);
      return { filas: out, total: primera.total, universo: primera.universo, totales: primera.totales, grupos: primera.grupos?.map((g: any) => ({ ...g, avance: Math.round(g.avance * 1000) / 1000 })) };
    };
    const indexada = () => como(ADM, c => c.uow.backend.portafolioPagina!({ alcance: { todo: true, proyectos: null, areas: [] }, veMontos: true, area: '', tipo: '', q: '', fase: '', estado: '', rag: '', tini: '', prio: '', resp: '', hideDone: false, orden: 'id', dir: 1, grupo: '', cap: 5, hoy: dia(0), cursor: null, limite: 1, tolerancia: { org: 7, lideres: {} } }));
    expect(await indexada(), 'no quedan pendientes: se usa el resumen').not.toBeNull();
    const SUYAS = ['V10-P1', 'V10-P3', 'V10-Q1', 'NO-EXISTE'];
    const filtros: any[] = [{}, { inis: SUYAS }, { inis: [] }, { inis: SUYAS, tipo: 'prj', q: 'cartera' }, { tipo: 'prj' }, { tipo: 'prop' }, { q: 'cartera' }, { q: 'acme' }, { q: 'menús integr' }, { q: 'v10-p1' }, { fase: 'Ejecución' }, { estado: 'En curso' }, { rag: 'Rojo' }, { tini: 'Mejora' }, { prio: 'Alta' }, { resp: 'Omar Op' }, { hideDone: true }, { area: 'V10A' },
      ...['titulo', 'lider', 'fase', 'estado', 'rag', 'prioridad', 'avance', 'afase', 'desv', 'hitosn', 'inicioPlan', 'finPlan', 'presupuesto', 'dfase', 'score'].flatMap(orden => [{ orden }, { orden, dir: -1 }]),
      ...['area', 'fase', 'rag', 'lider', 'prioridad', 'categoria', 'estado'].flatMap(group => [{ group }, { group, orden: 'presupuesto', dir: -1 }]), { group: 'area', inis: SUYAS }, { group: 'lider', inis: [] }];
    const comparar = async (emails: string[], fs: any[]) => { for (const email of emails) for (const f of fs) expect(await todo(email, f, false), `${email} ${JSON.stringify(f)}`).toEqual(await todo(email, f, true)); };
    await comparar([ADM], filtros);
    const cronos: any[] = [{}, { inis: SUYAS }, { inis: SUYAS, group: 'area' }, { inis: [] }, { group: 'area' }, { group: 'fase' }, { fases: 'act', group: 'area' }, { fases: 'pipe' }, { fases: 'live', group: 'fase' }, { tipo: 'prj' }, { q: 'cartera' }, { area: 'V10A' }];
    for (const email of [ADM, ED, RES, TODO]) for (const f of cronos) {
      const leer = async (ref: boolean) => {
        const out: any[] = []; let cursor: string | null = null, total = 0, vueltas = 0;
        do { const r: any = await como(email, c => listaCronograma(c, { p_filtros: f, p_limite: 2, p_cursor: cursor }, ref)); out.push(...r.filas); total = r.total; cursor = r.cursor; } while (cursor && ++vueltas < 100);
        return { out, total };
      };
      expect(await leer(false), `cronograma ${email} ${JSON.stringify(f)}`).toEqual(await leer(true));
    }
    const roads: any[] = [{}, { inis: SUYAS }, { inis: SUYAS, lane: 'area' }, { inis: [] }, { lane: 'area' }, { lane: 'lider', hideDone: true }, { lane: 'fase', tipo: 'prj' }, { lane: 'area', q: 'cartera' }, { area: 'V10A', lane: 'lider' }];
    for (const email of [ADM, ED, RES, TODO]) for (const f of roads) for (const desde of ['2026-01-01', '2026-10-01']) {
      const leer = async (ref: boolean) => {
        const out: any[] = []; let cursor: string | null = null, resto: any = {}, vueltas = 0;
        do { const r: any = await como(email, c => listaRoadmap(c, { p_filtros: { ...f, desde }, p_limite: 2, p_cursor: cursor }, ref)); out.push(...r.filas); const { filas: _f, cursor: c2, ...tot } = r; resto = tot; cursor = c2; } while (cursor && ++vueltas < 100);
        return { out, resto };
      };
      expect(await leer(false), `roadmap ${email} ${desde} ${JSON.stringify(f)}`).toEqual(await leer(true));
    }
    const rangos: any[] = [{ desde: '2026-10-26', hasta: '2026-12-06', listaDesde: '2026-11-01', listaHasta: '2026-11-30' }, { desde: '2025-12-29', hasta: '2026-02-08' }, { desde: '2026-09-28', hasta: '2026-11-08', listaDesde: '2026-10-28', listaHasta: '2026-10-28' }, { desde: '2027-01-01', hasta: '2027-03-01' }];
    const filtrosCal: any[] = [{}, { tipos: ['Hito'] }, { tipos: ['Entrega', 'Vencimiento'] }, { area: 'V10A' }, { tipos: [] }, { persona: 'Omar Op', inis: ['V10-1', 'V10-2'] }, { persona: 'Ada Admin', inis: [], area: 'V10A' }, { persona: 'Ada Admin', inis: ['V10-1'], tipos: ['Vencimiento'] }];
    for (const email of [ADM, ED, RES, TODO]) for (const rango of rangos) for (const f of filtrosCal) {
      const leer = async (ref: boolean) => {
        const out: any[] = []; let cursor: string | null = null, resto: any = {}, vueltas = 0;
        do { const r: any = await como(email, c => listaCalendario(c, { p_filtros: { ...rango, ...f }, p_limite: 3, p_cursor: cursor }, ref)); out.push(...r.filas); const { filas: _f, cursor: c2, ...tot } = r; resto = tot; cursor = c2; } while (cursor && ++vueltas < 200);
        return { out, resto };
      };
      expect(await leer(false), `calendario ${email} ${rango.desde} ${JSON.stringify(f)}`).toEqual(await leer(true));
    }
    const tableros: any[] = [{}, { inis: SUYAS }, { inis: [] }, { hideDone: true }, { tipo: 'prj' }, { tipo: 'prop' }, { q: 'cartera' }, { resp: 'Omar Op' }, { area: 'V10A' }, { limites: { 'Ejecución': 1, 'Cierre': 1 } }];
    for (const email of [ADM, ED, RES, TODO]) for (const f of tableros) {
      const leer = (ref: boolean) => como(email, c => listaTablero(c, { p_filtros: f }, ref));
      expect(await leer(false), `tablero ${email} ${JSON.stringify(f)}`).toEqual(await leer(true));
    }
    await comparar([ED, RES, TODO], [{}, { orden: 'desv', dir: -1 }, { orden: 'presupuesto', dir: -1 }, { q: 'cartera' }, { area: 'V10A' }]);
    // quien lidera fija su propia tolerancia: cambia los atrasados sin recalcular resúmenes
    await poner('APIH_Config', 'cfgU:' + ADM, { v: { cfg: { tolDesv: 365 } } });
    await comparar([ADM, ED], [{}, { resp: 'Ada Admin' }, { resp: 'Omar Op' }]);
    await poner('APIH_Hitos', 'v10-p3', { ini: 'V10-P1', nombre: 'Movido', fase: 'Ejecución', fecha: dia(300) });   // cambia de iniciativa
    await como(null, c => borrarFila(c, 'APIH_Hitos', 'v10-p1'), true);
    await poner('APIH_Proyectos', 'V10-P2', { titulo: 'Zeta', area: 'V10A', tipo: 'Proyecto', estado: 'Pausado', lider: 'Ada Admin' });
    await comparar([ADM, ED], [{}, { orden: 'desv', dir: -1 }, { orden: 'hitosn' }, { orden: 'afase', dir: -1 }, { q: 'zeta' }]);
    // cambia solo campos que no están en apih.iniciativas
    await poner('APIH_Proyectos', 'V10-P2', { titulo: 'Zeta', area: 'V10A', tipo: 'Proyecto', estado: 'Pausado', lider: 'Ada Admin', presupuesto: 900, avanceManual: 30, rag: 'Rojo' });
    await comparar([ADM], [{}, { orden: 'presupuesto', dir: -1 }, { orden: 'avance' }]);
    expect(await indexada()).not.toBeNull();
    // Inicio: desde el resumen da lo mismo que recorrer las listas
    await poner('APIH_Riesgos', 'v10-ri1', { ini: 'V10-P1', desc: 'Grave', prob: 5, imp: 5, estado: 'Abierto' });
    await poner('APIH_Riesgos', 'v10-ri2', { ini: 'V10-P2', desc: 'Leve', prob: 1, imp: 2, estado: 'Abierto' });
    await poner('APIH_Decisiones', 'v10-di1', { ini: 'V10-P1', titulo: 'Decidir', estado: 'Pendiente', limite: dia(3) });
    await poner('APIH_Decisiones', 'v10-di2', { ini: null, titulo: 'Sin plazo', estado: 'Pendiente' });
    await cargarResumenes(b, 200);
    for (const email of [ADM, ED, RES, TODO]) for (const f of [{}, { area: 'V10A' }]) {
      const [a, ref] = [await como(email, c => inicio(c, { p_filtros: f })), await como(email, c => inicio(c, { p_filtros: f }, true))];
      expect(a, `inicio ${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (email === ADM) { expect((ref as any).kpis.total).toBeGreaterThan(3); expect((ref as any).criticos.length).toBeGreaterThan(0); expect((ref as any).riesgos.top.length).toBeGreaterThan(1); }
    }
    // Inicio y resumen ejecutivo con persona: desde el resumen, acotados a las iniciativas enviadas, igual que recorriendo las listas
    let conDatos = 0;
    for (const email of [ADM, ED, RES, TODO]) for (const persona of ((await como(email, c => responsables(c))) as string[]).slice(0, 4)) {
      const inis = await como(email, async c => { const g = await filtroGlobal(c, '', persona); return [...g.inis.keys()].filter(g.enFiltro).sort(); });
      for (const f of [{ persona }, { persona, area: 'V10A' }]) {
        const ref: any = await como(email, c => inicio(c, { p_filtros: f }, true));
        expect(await como(email, c => inicio(c, { p_filtros: { ...f, inis } })), `inicio ${email} ${JSON.stringify(f)}`).toEqual(ref);
        expect(await como(email, c => resumenEjecutivo(c, { p_filtros: { ...f, inis } })), `resumen ${email} ${JSON.stringify(f)}`).toEqual(await como(email, c => resumenEjecutivo(c, { p_filtros: f }, true)));
        conDatos += ref.kpis.total;
      }
    }
    expect(conDatos).toBeGreaterThan(0);
    // Hoja de ruta: mismas prioritarias y orden, sin las no vigentes
    for (const [id, at, estado] of [['V10-P1', 'En seguimiento prioritario', 'En curso'], ['V10-P2', 'Urgencia actual', 'En curso'], ['V10-P3', '', 'Cancelado']])
      await poner('APIH_Proyectos', id, { titulo: 'Prioritaria ' + id, area: id === 'V10-P2' ? 'V10B' : 'V10A', tipo: 'Proyecto', estado, lider: 'Ada Admin', prioritaria: true, atencion: at });
    await poner('APIH_Proyectos', 'V10-P4', { titulo: 'Sin nivel', area: 'V10A', tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', prioritaria: true });
    await cargarResumenes(b, 200);
    for (const email of [ADM, ED, RES, TODO]) for (const f of [{}, { area: 'V10A' }]) {
      const [a, ref] = [await como(email, c => pantallaHojaRuta(c, { p_filtros: f })), await como(email, c => pantallaHojaRuta(c, { p_filtros: f }, true))];
      expect(a, `hoja de ruta ${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (email === ADM && !(f as any).area) expect((ref as any).ids.filter((x: string) => x.startsWith('V10-'))).toEqual(['V10-P2', 'V10-P1', 'V10-P4']);
    }
    // con persona filtrada: acotada a las iniciativas enviadas, igual que recorriendo las listas
    const suyasDe = (email: string, persona: string) => como(email, async c => { const g = await filtroGlobal(c, '', persona); return [...g.inis.keys()].filter(g.enFiltro).sort(); });
    for (const email of [ADM, ED, RES, TODO]) for (const persona of ['Ada Admin', 'Omar Op']) for (const extra of [{}, { area: 'V10A' }]) {
      const f = { persona, ...extra }, inis = await suyasDe(email, persona);
      expect(await como(email, c => pantallaHojaRuta(c, { p_filtros: { ...f, inis } })), `hoja de ruta ${email} ${JSON.stringify(f)}`).toEqual(await como(email, c => pantallaHojaRuta(c, { p_filtros: f }, true)));
    }
    // Capacidad: desde el resumen da lo mismo que recorrer las listas, con candidatas evaluadas y sin evaluar
    const score = { valor: 5, estrategia: 5, esfuerzo: 1, riesgo: 1 };
    await poner('APIH_Propuestas', 'V10-Q2', { titulo: 'Evaluada', area: 'V10A', tipo: 'Propuesta', estado: 'Vigente', fase: 'Evaluación', lider: 'Ada Admin', score, presupuesto: 100, beneficio: 250 });
    await poner('APIH_Propuestas', 'V10-Q3', { titulo: 'Por aprobar', area: 'V10B', tipo: 'Propuesta', estado: 'Vigente', fase: 'Aprobación', lider: 'Omar Op', score: { ...score, valor: 2 } });
    await poner('APIH_Propuestas', 'V10-Q4', { titulo: 'Sin evaluar', area: 'V10A', tipo: 'Propuesta', estado: 'Vigente', fase: 'Aprobación', lider: '' });
    await cargarResumenes(b, 200);
    for (const email of [ADM, ED, RES, TODO]) for (const f of [{}, { area: 'V10A' }, { abierta: 'Ada Admin' }, { area: 'V10A', abierta: 'Omar Op' }]) {
      const [a, ref] = [await como(email, c => pantallaCapacidad(c, { p_filtros: f })), await como(email, c => pantallaCapacidad(c, { p_filtros: f }, true))];
      const orden = (d: any) => ({ ...d, gente: [...d.gente].sort((x: any, y: any) => (x.n < y.n ? -1 : 1)) });
      expect(orden(a), `capacidad ${email} ${JSON.stringify(f)}`).toEqual(orden(ref));
      if (email === ADM && !(f as any).area) { expect((ref as any).candidatas.length).toBeGreaterThan(2); expect((ref as any).gente.length).toBeGreaterThan(0); if ((f as any).abierta) expect((ref as any).gente.find((p: any) => p.n === 'Ada Admin').ps.length).toBeGreaterThan(0); }
    }
    for (const email of [ADM, ED, RES, TODO]) for (const persona of ['Ada Admin', 'Omar Op']) for (const extra of [{}, { area: 'V10A' }, { abierta: 'Ada Admin' }]) {
      const f = { persona, ...extra }, inis = await suyasDe(email, persona);
      const [a, ref] = [await como(email, c => pantallaCapacidad(c, { p_filtros: { ...f, inis } })), await como(email, c => pantallaCapacidad(c, { p_filtros: f }, true))];
      expect(a, `capacidad ${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (email === ADM && persona === 'Ada Admin' && !(extra as any).area) expect((ref as any).gente.map((p: any) => p.n)).toEqual(['Ada Admin']);
    }
  }, 600_000);

  it('la copia indexada sigue a los cambios y borrados', async () => {
    await poner('APIH_Hitos', 'v10-h02', { ini: 'V10-1', nombre: 'Renombrado', fecha: dia(3) });
    await como(null, c => borrarFila(c, 'APIH_Hitos', 'v10-h01'), true);
    await poner('APIH_Proyectos', 'V10-2', { titulo: 'Movido', area: 'V10A', estado: 'En curso', lider: 'Ada Admin' });
    expect(await soloV10(ADM, {}, false)).toEqual(await soloV10(ADM, {}, true));
    expect(await soloV10(ED, {}, false)).toEqual(await soloV10(ED, {}, true));
    const r = await pool.request().query("SELECT nombre FROM apih.hitos WHERE id IN ('v10-h01','v10-h02')");
    expect(r.recordset.map(x => x.nombre)).toEqual(['Renombrado']);
  }, 120_000);

  it('los conteos siguen a cambios de estado y de área de la iniciativa', async () => {
    for (const [estado, area] of [['Stand By', 'V10A'], ['En curso', 'V10B,V10A'], ['Cancelado', ''], ['En curso', '']]) {
      await poner('APIH_Proyectos', 'V10-1', { titulo: 'Título V10-1', area, tipo: 'Proyecto', estado, lider: 'Ada Admin' });
      for (const e of [ADM, ED]) expect(await soloV10(e, {}, false), `${estado} ${area} ${e}`).toEqual(await soloV10(e, {}, true));
    }
  }, 120_000);

  it('bitácora: mismas entradas, totales, temas, permisos y montos que el cálculo de referencia', async () => {
    const tipos = ['Cambio', 'Actualización', 'Riesgo', 'Comentario', 'Edición'];
    let n = 0;
    for (const i of ['V10-1', 'V10-2', 'V10-4', 'V10-5', '', 'NO-EXISTE']) for (let k = 0; k < 4; k++) {
      n++; await poner('APIH_Bitacora', `v10-b${String(n).padStart(2, '0')}`, { ini: i || null, tipo: tipos[n % 5], tema: n % 3 ? 'Tema ' + (n % 3) : '', autor: 'Ada Admin', ts: dia(-k) + 'T10:0' + (n % 10), texto: n % 4 ? 'Nota ' + n : `Presupuesto: ${n}000; nota ${n}`, inPres: n % 6 !== 0 });
    }
    const todo = async (email: string, f: any, referencia: boolean) => {
      const out: any[] = []; let cursor: string | null = null, primera: any = null;
      do { const r: any = await como(email, c => listaBitacora(c, { p_filtros: f, p_limite: 3, p_cursor: cursor }, referencia)); primera ??= r; out.push(...r.filas); cursor = r.cursor; } while (cursor);
      return { filas: out, total: primera.total, temas: primera.temas };
    };
    const casos: any[] = [{}, { inis: ['V10-2', 'V10-4'] }, { inis: [] }, { inis: ['V10-2'], q: 'nota 1' }, { inis: ['V10-4', 'V10-5'], area: 'V10A', tema: 'Tema 1' }, { tipos: ['Cambio'] }, { tipos }, { ini: 'V10-2' }, { ini: '__gen' }, { tema: 'Tema 1' }, { area: 'V10A' }, { q: 'nota 1' }, { q: '8000' }, { q: 'presupuesto' }, { q: 'título v10-5' }, { q: 'ota' }, { q: 'presu 8' }, { q: 'ada TÍTULO' }, { q: '...' }];
    let distintas = 0;
    for (const email of [ADM, ED, RES, TODO]) for (const f of casos) {
      const [sqlr, ref] = [await todo(email, f, false), await todo(email, f, true)];
      expect(sqlr, `${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (ref.total) distintas++;
    }
    expect(distintas).toBeGreaterThan(20);
    expect((await todo(ED, { q: '8000' }, false)).total).toBe(0);   // sin permiso de montos no se encuentran buscando
    expect((await todo(ADM, { q: '8000' }, false)).total).toBeGreaterThan(0);
    // la marca «sin iniciativa» sigue al alta y a la baja de la iniciativa, en cualquier orden
    const porArea = async () => { for (const e of [ADM, ED, RES]) for (const f of [{ area: 'V10A' }, { area: 'V10B' }, {}]) expect(await todo(e, f, false), `${e} ${JSON.stringify(f)}`).toEqual(await todo(e, f, true)); };
    await poner('APIH_Bitacora', 'v10-b90', { ini: 'V10-9', tipo: 'Cambio', autor: 'Ada', ts: dia(0) + 'T23:00', texto: 'antes de la iniciativa' });
    await porArea();
    await poner('APIH_Proyectos', 'V10-9', { titulo: 'Nueve', area: 'V10B', estado: 'En curso', lider: 'Ada Admin' });
    await porArea();
    await como(null, c => borrarFila(c, 'APIH_Proyectos', 'V10-9'), true);
    await porArea();
  }, 300_000);

  it('riesgos: mismas filas, totales, matriz y permisos que el cálculo de referencia, con umbral propio de quien lidera', async () => {
    const estados = ['Abierto', 'En mitigación', 'Materializado', 'Cerrado'];
    let n = 0;
    for (const i of ['V10-1', 'V10-2', 'V10-3', 'V10-4', 'V10-5', '', 'NO-EXISTE']) for (let k = 0; k < 4; k++) {
      n++; await poner('APIH_Riesgos', `v10-r${String(n).padStart(2, '0')}`, { ini: i || null, desc: 'Falla proveedor ' + n, cat: n % 3 ? 'Técnico' : 'Alcance', prob: 1 + (n % 5), imp: 1 + ((n * 3) % 5), estado: estados[n % 4], dueno: n % 4 === 1 ? 'Omar Op' : '', mit: 'Plan ' + n });
    }
    const todo = async (email: string, f: any, referencia: boolean) => {
      const out: any[] = []; let cursor: string | null = null, primera: any = null;
      do { const r: any = await como(email, c => listaRiesgos(c, { p_filtros: f, p_limite: 3, p_cursor: cursor }, referencia)); primera ??= r; out.push(...r.filas); cursor = r.cursor; } while (cursor);
      return { ...primera, filas: out, cursor: null };
    };
    const casos: any[] = [{}, { ocultarCerrados: false }, { estado: 'Abierto' }, { cat: 'Alcance' }, { nivel: 'Crítico' }, { nivel: 'Alto' }, { nivel: 'Medio' }, { nivel: 'Bajo' }, { prob: 2, imp: 4 }, { ini: 'V10-2' }, { dueno: 'Omar Op' },
      { q: 'falla prov' }, { q: 'título v10-5' }, { q: 'omar' }, { area: 'V10A' }, { tipo: 'prj' }, { tipo: 'prop' }, { persona: 'Ada Admin' }, { persona: 'Omar Op', nivel: 'Alto' }, { area: 'V10A', cat: 'Técnico', ocultarCerrados: false }];
    const comparar = async (etapa: string) => {
      for (const email of [ADM, ED, RES, TODO]) for (const f of casos) expect(await todo(email, f, false), `${etapa} ${email} ${JSON.stringify(f)}`).toEqual(await todo(email, f, true));
    };
    await poner('APIH_Proyectos', 'V10-F', { titulo: 'Terminada', area: 'V10A', tipo: 'Proyecto', estado: 'Finalizado', lider: 'Ada Admin' });
    for (const [k, ini, mit] of [[1, 'V10-F', ''], [2, 'V10-2', 'Plan B'], [3, 'V10-2', '']] as const) await poner('APIH_Riesgos', `v10-rh${k}`, { ini, desc: 'Riesgo de regla ' + k, cat: 'Técnico', prob: 5, imp: 3, estado: 'Abierto', mit });
    const reglas = async (etapa: string) => {
      for (const email of [ADM, ED, RES, TODO]) for (const area of ['', 'V10A', 'V10B']) {
        const ref: any = await como(email, c => pantallaAnalisis(c, { p_filtros: { area, grupo: 'Riesgos' } }, true));
        expect(ref.n, 'la referencia debe caber entera').toBeLessThan(200);
        const esperado = ref.filas.filter((x: any) => x.regla !== 'Dependencias críticas').map(({ uid, ...x }: any) => x);
        const r = (await como(email, c => hallazgosDeRiesgos(c, area)))!;
        expect(r.filas, `hallazgos de riesgos ${etapa} ${email} ${area}`).toEqual(esperado);
        expect(Object.values(r.porSev).reduce((a, x) => a + x, 0)).toBe(esperado.length);
      }
    };
    await comparar('base');
    await reglas('base');
    expect((await todo(ADM, {}, false)).totales.criticos).toBeGreaterThan(0);
    // umbral propio de quien lidera y cambios de estado de la iniciativa
    await como(null, async c => { await c.uow.putPerfil(perfil({ email: ADM, rol: 'admin', app_rol: 'Administra', nombre: 'Ada Admin' })); }, true);
    const antes = (await todo(ADM, {}, false)).totales.criticos;
    await poner('APIH_Config', 'cfgU:' + ADM, { v: { cfg: { umbralCritico: 6 } } });
    expect((await todo(ADM, {}, false)).totales.criticos).toBeGreaterThan(antes);
    await comparar('umbral propio');
    await reglas('umbral propio');
    await poner('APIH_Proyectos', 'V10-1', { titulo: 'Título V10-1', area: 'V10A', tipo: 'Proyecto', estado: 'Stand By', lider: 'Ada Admin' });
    await comparar('stand by');
    await poner('APIH_Proyectos', 'V10-1', { titulo: 'Título V10-1', area: 'V10A', tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin' });
    await como(null, c => borrarFila(c, 'APIH_Riesgos', 'v10-r01'), true);
    await comparar('borrado');
    await como(null, c => borrarFila(c, 'APIH_Config', 'cfgU:' + ADM), true);
  }, 600_000);

  it('análisis: hitos y decisiones vencidos, igual que las reglas de referencia', async () => {
    for (const [id, ini, n] of [['v10-ha1', 'V10-1', -45], ['v10-ha2', 'V10-1', -40], ['v10-ha3', 'V10-1', -35], ['v10-ha4', 'V10-1', -3], ['v10-ha5', 'V10-5', -2], ['v10-ha6', 'V10-3', -50]] as const)
      await poner('APIH_Hitos', id, { ini, nombre: 'Atrasado ' + id, fecha: dia(n), completado: false });
    for (const [id, ini, n, estado] of [['v10-da1', 'V10-1', -3, 'Pendiente'], ['v10-da2', 'V10-2', -40, 'Pendiente'], ['v10-da3', '', -40, 'Pendiente'], ['v10-da4', 'NO-EXISTE', -40, 'Pendiente'], ['v10-da5', 'V10-3', -2, 'Pendiente'], ['v10-da6', 'V10-1', 5, 'Pendiente'], ['v10-da7', 'V10-1', -40, 'Aprobada']] as const)
      await poner('APIH_Decisiones', id, { ini: ini || null, titulo: 'Decidir ' + id, tipo: 'Mantener', solicita: 'Omar Op', estado, limite: dia(n) });
    for (const email of [ADM, ED, RES, TODO]) for (const area of ['', 'V10A', 'V10B']) {
      const ref: any = await como(email, c => pantallaAnalisis(c, { p_filtros: { area, grupo: 'PMO' } }, true));
      expect(ref.n, 'la referencia debe caber entera').toBeLessThan(200);
      const esperado = ref.filas.filter((x: any) => ['Hito vencido', 'Decisión vencida', 'Decisión escalada'].includes(x.regla)).map(({ uid, ...x }: any) => x);
      const r = (await como(email, c => hallazgosDeHitosYDecisiones(c, area)))!;
      expect(r.filas, `hitos y decisiones ${email} ${area}`).toEqual(esperado);
      expect(Object.values(r.porSev).reduce((a, x) => a + x, 0)).toBe(esperado.length);
      if (email === ADM && !area) expect(new Set(esperado.map((x: any) => x.regla)).size).toBe(3);
    }
    // un hito sin fecha tampoco cuenta como vencido en Inicio
    for (const id of ['v10-ha7', 'v10-ha8', 'v10-ha9']) await poner('APIH_Hitos', id, { ini: 'V10-2', nombre: 'Sin fecha', fecha: '', completado: false });
    await cargarResumenes(b, 200);
    expect(await como(ADM, c => inicio(c, { p_filtros: {} }))).toEqual(await como(ADM, c => inicio(c, { p_filtros: {} }, true)));
  }, 600_000);

  it('análisis: reglas PMO por iniciativa, igual que las reglas de referencia', async () => {
    const base = { area: 'V10A', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: 'Ada Admin', inicioPlan: dia(-200), finPlan: dia(100), actualizada: dia(0), rag: 'Verde' };
    const casos: any[] = [
      { finPlan: dia(-45), avance: 40 },                                                      // atrasado grave
      { finPlan: dia(-12), avance: 90, rag: 'Rojo', actualizada: dia(-20) },                   // atrasado y sin actualización leve
      { actualizada: dia(-60), lider: 'Omar Op' },                                            // sin actualización grave
      { actualizada: '' },                                                                    // nunca actualizado
      { base: { pres: 1000, inicio: dia(-100), fin: dia(100) }, gastado: 900, avance: 30 },   // línea base: SPI y CPI
      { base: { pres: 1000, inicio: dia(-100), fin: dia(100) }, gastado: 100, avance: 40 },   // línea base: solo SPI, leve
      { base: { pres: 1000, inicio: dia(10), fin: dia(100) }, gastado: 0, avance: 0 },        // aún no parte: sin regla
      { base: { pres: 1000, inicio: '', fin: dia(100) }, gastado: 900, avance: 1 },           // línea base incompleta
      { estado: 'Pausado', estadoRev: dia(-2), estadoMotivo: 'Presupuesto' },
      { estado: 'Pausado', estadoRev: dia(5) },
      { estado: 'Stand By', finPlan: dia(-90) },
    ];
    for (const [k, e] of casos.entries()) await poner('APIH_Proyectos', `V10-M${k + 1}`, { ...base, titulo: `Seguimiento ${k + 1}`, avance: 50, ...e });
    // límites propios de quien lidera: van por la tabla temporal y deben dar lo mismo
    await poner('APIH_Config', 'cfgU:' + ADM, { v: { cfg: { tolDesv: 30, diasSinUpdate: 3 } } });
    await cargarResumenes(b, 200);
    const reglas = ['Proyecto atrasado', 'Desempeño vs línea base', 'Sin actualización'];
    for (const email of [ADM, ED, RES, TODO]) for (const area of ['', 'V10A', 'V10B']) {
      const ref: any = await como(email, c => pantallaAnalisis(c, { p_filtros: { area, grupo: 'PMO' } }, true));
      expect(ref.n, 'la referencia debe caber entera').toBeLessThan(200);
      const esperado = ref.filas.filter((x: any) => reglas.includes(x.regla)).map(({ uid, ...x }: any) => x);
      const r = (await como(email, c => hallazgosDeProyectos(c, area)))!;
      const orden = (a: any, b: any) => b.sev - a.sev;
      expect([...r.filas].sort(orden), `PMO ${email} ${area}`).toEqual(esperado);
      expect(Object.values(r.porSev).reduce((a, x) => a + x, 0)).toBe(esperado.length);
      if (email === ADM && !area) {
        expect(new Set(esperado.map((x: any) => x.regla)).size).toBe(3);
        expect(new Set(esperado.map((x: any) => x.sev))).toEqual(new Set([1, 2, 3]));
      }
    }
  }, 600_000);

  it('análisis: dependencias y roadmap, igual que las reglas de referencia', async () => {
    const base = { area: 'V10A', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: 'Lia Carga', inicioPlan: dia(-200), finPlan: dia(200), actualizada: dia(0), rag: 'Verde', avance: 50 };
    const prj: any[] = [
      { rag: 'Rojo', finPlan: dia(-45), lider: 'Ada Admin' },          // R1: predecesora en rojo y atrasada
      { deps: ['V10-R1', 'NO-EXISTE', 'V10-R3'], fase: 'Planificación', inicioPlan: dia(5) },   // depende de R1 y R3; parte antes de que terminen
      { finPlan: dia(150), finEst: dia(300), lider: 'Ada Admin' },      // R3: se corre de trimestre
      { fase: 'Planificación', prioridad: 'Baja' }, {}, {}, {},         // líder sobre su capacidad y uno para pausar
      { deps: ['V10-R1'], estado: 'Finalizado' },                       // terminado: no depende
    ];
    for (const [k, e] of prj.entries()) await poner('APIH_Proyectos', `V10-R${k + 1}`, { ...base, titulo: `Ruta ${k + 1}`, ...e });
    const score = { valor: 5, estrategia: 5, esfuerzo: 1, riesgo: 1 };
    const prop = { area: 'V10A', tipo: 'Propuesta', estado: 'Vigente', fase: 'Evaluación', lider: 'Ada Admin', sponsor: 'Sonia', faseDesde: dia(0), score };
    const props: any[] = [
      { faseDesde: dia(-400) }, { faseDesde: dia(-40) }, { estado: 'En espera', estadoRev: dia(-3), estadoMotivo: 'Sin fondos' },
      { fase: 'Aprobación', sponsor: '' }, { fase: 'Aprobación', bc: 'Caso', presupuesto: 100, beneficio: 500 }, { fase: 'Caso de Negocio', lider: 'Lia Carga' }, { estado: 'Retirada', faseDesde: dia(-400) },
    ];
    for (const [k, e] of props.entries()) await poner('APIH_Propuestas', `V10-S${k + 1}`, { ...prop, titulo: `Idea ${k + 1}`, ...e });
    await poner('APIH_Riesgos', 'v10-rdep', { ini: 'V10-R1', desc: 'Atraso', prob: 5, imp: 5, estado: 'Abierto' });
    await poner('APIH_Config', 'cfgU:' + ADM, { v: { cfg: { tolDesv: 60 } } });
    await cargarResumenes(b, 200);
    const nombres = ['Dependencias críticas', 'Sobrecarga de líder', 'Secuencia de dependencias', 'Desfase de trimestre', 'Candidatos a iniciar', 'Propuesta estancada', 'Propuesta incompleta'];
    for (const email of [ADM, ED, RES, TODO]) for (const area of ['', 'V10A', 'V10B']) {
      const ref: any[] = [];
      for (const grupo of ['Riesgos', 'Roadmap']) {
        const r: any = await como(email, c => pantallaAnalisis(c, { p_filtros: { area, grupo } }, true));
        expect(r.n, 'la referencia debe caber entera').toBeLessThan(200);
        ref.push(...r.filas.filter((x: any) => nombres.includes(x.regla)).map(({ uid, ...x }: any) => x));
      }
      const r = (await como(email, c => hallazgosDeRoadmap(c, area)))!;
      const orden = (a: any, b: any) => b.sev - a.sev;
      expect([...r.filas].sort(orden), `roadmap ${email} ${area}`).toEqual([...ref].sort(orden));
      expect(Object.values(r.porSev).reduce((a, x) => a + x, 0)).toBe(ref.length);
      if (email === ADM && !area) expect([...new Set(ref.map((x: any) => x.regla))].sort()).toEqual([...nombres].sort());
    }
  }, 600_000);

  it('análisis: la pantalla indexada da lo mismo que la referencia, con filtros y con más hallazgos que el tope', async () => {
    const comparar = async (emails: string[], filtros: any[]) => {
      for (const email of emails) for (const f of filtros) {
        const sinUid = (r: any) => ({ ...r, filas: r.filas.map(({ uid, ...x }: any) => x) });
        const ref: any = await como(email, c => pantallaAnalisis(c, { p_filtros: f }, true));
        const r: any = await como(email, c => pantallaAnalisis(c, { p_filtros: f }));
        expect(sinUid(r), `pantalla ${email} ${JSON.stringify(f)}`).toEqual(sinUid(ref));
      }
    };
    const filtros = [{}, { area: 'V10A' }, { area: 'V10B' }, { grupo: 'PMO' }, { grupo: 'Riesgos' }, { grupo: 'Roadmap' }, { sev: 1 }, { sev: 2 }, { sev: 3 }, { grupo: 'Riesgos', sev: 2, area: 'V10A' }];
    await comparar([ADM, ED, RES, TODO], filtros);
    for (let k = 0; k < 210; k++) await poner('APIH_Riesgos', `v10-t${String(k).padStart(3, '0')}`, { ini: 'V10-R4', desc: 'Tope ' + k, prob: 5, imp: 5, estado: 'Abierto' });
    await cargarResumenes(b, 200);
    await comparar([ADM, ED], [{}, { grupo: 'Riesgos' }, { grupo: 'Roadmap' }, { sev: 3 }]);
    // con persona filtrada: las cuatro lecturas acotadas a las iniciativas enviadas, igual que recorriendo las listas
    const sinUid = (r: any) => ({ ...r, filas: r.filas.map(({ uid, ...x }: any) => x) });
    let conHallazgos = 0;
    for (const email of [ADM, ED, RES, TODO]) for (const persona of ((await como(email, c => responsables(c))) as string[]).slice(0, 4)) {
      const inis = await como(email, async c => { const g = await filtroGlobal(c, '', persona); return [...g.inis.keys()].filter(g.enFiltro).sort(); });
      for (const extra of [{}, { area: 'V10A' }, { grupo: 'Riesgos' }, { grupo: 'PMO' }, { grupo: 'Roadmap' }]) {
        const f = { persona, ...extra };
        const ref: any = await como(email, c => pantallaAnalisis(c, { p_filtros: f }, true));
        const r: any = await como(email, c => pantallaAnalisis(c, { p_filtros: { ...f, inis } }));
        expect(sinUid(r), `pantalla ${email} ${JSON.stringify(f)}`).toEqual(sinUid(ref));
        conHallazgos += ref.n;
      }
    }
    expect(conHallazgos).toBeGreaterThan(0);
  }, 600_000);

  it('resumen ejecutivo: desde las tablas indexadas, igual que recorrer las listas', async () => {
    const base = { area: 'V10A', tipo: 'Proyecto', lider: 'Ada Admin', fase: 'Cierre', estado: 'Finalizado', finPlan: dia(-20) };
    for (let k = 0; k < 12; k++) await poner('APIH_Proyectos', `V10-F${String(k).padStart(2, '0')}`, { ...base, titulo: `Cerrado ${k}`, finReal: dia(k === 11 ? -90 : -3) });
    for (let k = 0; k < 6; k++) await poner('APIH_Hitos', `v10-f${k}`, { ini: 'V10-R4', nombre: 'Hecho ' + k, fecha: dia(-5), fechaReal: dia(k === 5 ? -60 : -2), completado: true });
    for (let k = 0; k < 8; k++) await poner('APIH_Hitos', `v10-g${k}`, { ini: 'V10-R5', nombre: 'Viene ' + k, fecha: dia(8 - k), completado: false });
    await cargarResumenes(b, 200);
    for (const email of [ADM, ED, RES, TODO]) for (const area of ['', 'V10A', 'V10B']) {
      const ref: any = await como(email, c => resumenEjecutivo(c, { p_filtros: { area } }, true));
      const r: any = await como(email, c => resumenEjecutivo(c, { p_filtros: { area } }));
      expect(r, `resumen ${email} ${area}`).toEqual(ref);
      if (email === ADM && !area) { expect(ref.cerrados.n).toBeGreaterThan(10); expect(ref.hitos.n).toBeGreaterThan(4); expect(ref.proximos.length).toBe(6); expect(ref.foco.length).toBe(4); expect(ref.riesgos.length).toBe(4); expect(ref.decisiones.n).toBeGreaterThan(0); }
    }
  }, 600_000);

  it('ficha: en SQL trae lo mismo que filtrar las listas completas', async () => {
    for (const email of [ADM, ED, RES, TODO]) for (const id of ['V10-1', 'V10-2', 'V10-3']) {
      const r: any = await como(email, c => listaFicha(c, { p_filtros: { ini: id } }));
      const ref: string[] = [];
      for (const l of ['APIH_Proyectos', 'APIH_Hitos']) for (const x of await como(email, c => listar(c, l, 0, 1_000_000))) if (l === 'APIH_Proyectos' ? x.id === id : JSON.parse(x.datos.slice(3)).ini === id) ref.push(x.id);
      expect(r.filas.filter((x: any) => x.lista === 'APIH_Proyectos' || x.lista === 'APIH_Hitos').map((x: any) => x.id).sort()).toEqual(ref.sort());
    }
  });
  it('registros por código: mismas filas, permisos y montos que la lista completa', async () => {
    const listas = ['APIH_Proyectos', 'APIH_Hitos'], ids = ['V10-1', 'V10-2', 'V10-3', 'V10-4', 'V10-5', 'v10-h01', 'v10-h05', 'no-existe'];
    for (const email of [ADM, ED, RES, TODO]) {
      const ref: any[] = [];
      for (const l of listas) for (const r of await como(email, c => listar(c, l, 0, 1_000_000))) if (ids.includes(r.id)) ref.push({ id: r.id, lista: l, registro: JSON.parse(r.datos.slice(3)), puedeEditar: r.puede_editar, actualizado: r.actualizado });
      ref.sort((x, y) => (x.id < y.id ? -1 : 1));
      const r: any = await como(email, c => listaRegistros(c, { p_filtros: { listas, ids } }));
      expect(r.filas).toEqual(ref);
    }
  });
  it('decisiones, cambios y compromisos: mismas filas, contadores y permisos que el cálculo de referencia', async () => {
    const quien = ['Ada Admin', 'Omar Op', 'v10.ed', ''];
    let n = 0;
    for (const i of ['V10-1', 'V10-2', 'V10-3', 'V10-4', 'V10-5', '', 'NO-EXISTE']) for (let k = 0; k < 4; k++) {
      n++; const id = String(n).padStart(2, '0'), fecha = k === 3 ? '' : dia([-9, 0, 5, 30][(n + k) % 4]);
      await poner('APIH_Decisiones', 'v10-d' + id, { ini: i || null, titulo: 'Aprobar equipo ' + n, recomendacion: 'Comprar ' + n, tipo: ['Iniciar', 'Mantener', 'Pausar'][n % 3], estado: ['Pendiente', 'Aprobada', 'Pendiente', 'Rechazada'][k], solicita: quien[n % 4], limite: fecha || null });
      await poner('APIH_Cambios', 'v10-c' + id, { ini: i || null, desc: 'Mover fecha ' + n, motivo: 'Proveedor', tipo: ['Fecha', 'Alcance'][n % 2], estado: ['Solicitado', 'Aprobado', 'Rechazado', 'Solicitado'][k], solicita: quien[(n + 1) % 4], creada: fecha, pNue: 9000 + n });
      await poner('APIH_Compromisos', 'v10-a' + id, { ini: i || null, texto: 'Enviar informe ' + n, resp: quien[n % 3], de: quien[(n + 2) % 4], estado: ['Abierto', 'Cumplido', 'Abierto', 'Cancelado'][k], limite: fecha || null, tema: n % 2 ? 'Cierre' : '' });
    }
    const acta = (m: number) => ({ nombre: 'Comité ' + m, fecha: dia(-m), estado: 'Cerrado', acciones: [{ id: 'ACC-' + m, texto: 'Revisar contrato ' + m, resp: 'Ada Admin', estado: 'Abierta', limite: dia(m), ini: 'V10-1' }, { id: 'ACC-' + (m + 50), texto: 'Cerrar acta', resp: 'Omar Op', estado: 'Cerrada', ini: '' }], compromisos: [{ id: 'CMP-' + m, texto: 'Informar avance', resp: 'v10.ed', estado: 'Abierto', ini: 'V10-2' }] });
    await poner('APIH_Comites', 'v10-com1', acta(1)); await poner('APIH_Comites', 'v10-com2', acta(2));
    const todo = async (clase: any, email: string, f: any, referencia: boolean) => {
      const out: any[] = []; let cursor: string | null = null, primera: any = null;
      do { const r: any = await como(email, c => listaTramites(c, clase, { p_filtros: f, p_limite: 4, p_cursor: cursor }, referencia)); primera ??= r; out.push(...r.filas); cursor = r.cursor; } while (cursor);
      return { ...primera, filas: out, cursor: null };
    };
    const casos: Record<string, any[]> = {
      dec: [{}, { estado: '' }, { estado: 'Aprobada' }, { tipo: 'Pausar' }, { q: 'aprob equi' }, { q: 'título v10-5', estado: '' }, { ini: 'V10-2' }, { area: 'V10A' }, { persona: 'Ada Admin' }, { area: 'V10A', persona: 'Omar Op', estado: '' }],
      cam: [{}, { estado: '' }, { estado: 'Aprobado' }, { tipo: 'Alcance', estado: '' }, { q: 'mover prov' }, { ini: 'V10-1' }, { area: 'V10A' }, { persona: 'Omar Op' }],
      acu: [{}, { vista: 'deben' }, { vista: 'todos' }, { vista: 'todos', estado: '' }, { vista: 'todos', estado: 'Cerrado' }, { vista: 'todos', q: 'informe' }, { vista: 'todos', q: 'revisar contr' }, { vista: 'todos', ini: '__gen' }, { vista: 'todos', area: 'V10A' }, { vista: 'todos', persona: 'Omar Op' }],
    };
    const comparar = async (etapa: string) => {
      for (const clase of ['dec', 'cam', 'acu']) for (const email of [ADM, ED, RES, TODO]) for (const f of casos[clase]) expect(await todo(clase, email, f, false), `${etapa} ${clase} ${email} ${JSON.stringify(f)}`).toEqual(await todo(clase, email, f, true));
    };
    // contadores del menú: la base cuenta lo mismo que el cálculo sobre las listas
    await poner('APIH_Riesgos', 'v10-rc1', { ini: 'V10-1', desc: 'Grave', prob: 5, imp: 5, estado: 'Abierto' });
    await poner('APIH_Riesgos', 'v10-rc2', { ini: 'V10-2', desc: 'Grave', prob: 5, imp: 5, estado: 'Abierto' });
    await poner('APIH_Propuestas', 'V10-QC', { titulo: 'Propuesta a contar', area: 'V10A', tipo: 'Propuesta', estado: 'Vigente' });
    const contar = async (etapa: string) => {
      for (const email of [ADM, ED, RES, TODO]) { const nombres = await como(email, c => responsables(c)); expect(nombres, `responsables ${etapa} ${email}`).toEqual(await como(email, c => responsables(c, true)));
        for (const persona of (nombres as string[]).slice(0, 5)) expect(await como(email, c => iniciativasDe(c, { p_filtros: { persona } })), `iniciativas de ${persona} ${etapa} ${email}`).toEqual(await como(email, c => iniciativasDe(c, { p_filtros: { persona } }, true))); }
      for (const email of [ADM, ED, RES, TODO]) for (const f of [{}, { sb: true }, { q: 'v10', sb: true }, { area: 'V10A' }, { area: 'Transversal' }]) {
        const [a, ref] = [await como(email, c => contadores(c, { p_filtros: f })), await como(email, c => contadores(c, { p_filtros: f }, true))];
        expect(a, `contadores ${etapa} ${email} ${JSON.stringify(f)}`).toEqual(ref);
        if (email === ADM && !(f as any).area) for (const k of ['propuestas', 'riesgos', 'hitos', 'cambios', 'decisiones']) expect(Number((ref as any)[k]), k).toBeGreaterThan(0);
      }
      // con persona: la base cuenta acotada a las iniciativas enviadas y da lo mismo que el cálculo sobre las listas
      for (const email of [ADM, ED, RES, TODO]) for (const persona of ((await como(email, c => responsables(c))) as string[]).slice(0, 4)) {
        const inis = await como(email, async c => { const g = await filtroGlobal(c, '', persona); return [...g.inis.keys()].filter(g.enFiltro).sort(); });
        for (const f of [{ persona }, { persona, area: 'V10A' }]) expect(await como(email, c => contadores(c, { p_filtros: { ...f, inis } })), `contadores ${etapa} ${email} ${JSON.stringify(f)}`).toEqual(await como(email, c => contadores(c, { p_filtros: f }, true)));
      }
    };
    await contar('base');
    await comparar('base');
    expect((await todo('dec', ADM, { estado: '' }, false)).total).toBeGreaterThan(20);
    expect((await todo('acu', ADM, { vista: 'todos', q: 'revisar contr' }, false)).total).toBeGreaterThan(0);
    await poner('APIH_Proyectos', 'V10-2', { titulo: 'Título V10-2', area: 'V10A', tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin' });
    await comparar('cambio de área');
    await poner('APIH_Proyectos', 'V10-1', { titulo: 'Título V10-1', area: 'V10A', tipo: 'Proyecto', estado: 'Stand By', lider: 'Ada Admin' });
    await comparar('stand by');
    await contar('stand by');
    await poner('APIH_Proyectos', 'V10-1', { titulo: 'Título V10-1', area: 'V10A', tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin' });
    await como(null, async c => { await borrarFila(c, 'APIH_Comites', 'v10-com1'); await borrarFila(c, 'APIH_Decisiones', 'v10-d01'); }, true);
    await comparar('borrado');
  }, 900_000);

  const areasCaso = "CASE k % 6 WHEN 0 THEN N'V10A' WHEN 1 THEN N'V10B' WHEN 2 THEN N'V10C' WHEN 3 THEN N'V10D,V10A' WHEN 4 THEN N'' ELSE N'Transversal' END";
  const nums = (n: number, d = 0) => `WITH n AS (SELECT TOP (${n}) ${d} + ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS k FROM sys.all_columns a CROSS JOIN sys.all_columns b CROSS JOIN sys.objects c)`;
  const INIS = 2000, TANDA = 100_000;
  let conIniciativas = false;
  const iniciativasDeVolumen = async () => {
    if (conIniciativas) return;
    conIniciativas = true;
    await pool.request().query(`${nums(INIS)}
      INSERT INTO apih.registros (lista, id, datos, area)
      SELECT N'APIH_Proyectos', CONCAT(N'v10-ini', k), CONCAT(N'p1.{"id":"v10-ini', k, N'","titulo":"Iniciativa ', k, N'","tipo":"Proyecto","fase":"Planificación","avance":0,"area":"', ${areasCaso}, N'","estado":"En curso","lider":"Persona ', k % 150, N'"}'), CONCAT(${areasCaso}, CASE WHEN k % 6 = 4 THEN N'' ELSE N',' END, N'@v10-ini', k) FROM n`);
  };

  it('indicadores: fase propia, máximo personal, cancelados e hitos delegados dan lo mismo indexado que en la referencia', async () => {
    const cfg = await como(null, c => c.cfg(), true);
    await poner('APIH_Config', 'cfg', { ...cfg, metodo: { ...(cfg.metodo ?? {}), fasesPrj: ['Planificación', 'Ejecución', 'Piloto', 'Transición', 'Cierre'] }, capPers: { 'capacidad uno': 1 } });
    const base = { area: 'V10A', tipo: 'Proyecto', estado: 'En curso', fase: 'Piloto', lider: 'Capacidad Uno', inicioPlan: dia(-60), finPlan: dia(60), actualizada: dia(0), rag: 'Verde', presupuesto: 100, beneficio: 200 };
    await poner('APIH_Proyectos', 'V10-X1', { ...base, titulo: 'Piloto' });
    await poner('APIH_Proyectos', 'V10-X2', { ...base, titulo: 'Sucesora', deps: ['V10-X3'] });
    await poner('APIH_Proyectos', 'V10-X3', { ...base, titulo: 'Cancelada', estado: 'Cancelado' });
    await poner('APIH_Hitos', 'v10-x1', { ini: 'V10-X3', nombre: 'De cancelado', fecha: dia(3) });
    await poner('APIH_Hitos', 'v10-x2', { ini: 'V10-X1', nombre: 'Delegado', fecha: dia(-2), resp: 'v10.ed' });
    await poner('APIH_Riesgos', 'v10-xr', { ini: 'V10-X3', desc: 'De cancelado', prob: 5, imp: 5, estado: 'Abierto' });
    await poner('APIH_Compromisos', 'v10-xc', { ini: 'V10-X1', texto: 'Anulado', resp: 'v10.ed', estado: 'Cancelado', limite: dia(1) });
    await cargarResumenes(b, 200);
    const sinUid = (r: any) => ({ ...r, filas: r.filas.map(({ uid, ...x }: any) => x) });
    for (const email of [ADM, ED]) for (const area of ['', 'V10A']) {
      const a = { p_filtros: { area } }, caso = `${email} ${area}`;
      expect(await como(email, c => inicio(c, a)), 'inicio ' + caso).toEqual(await como(email, c => inicio(c, a, true)));
      expect(await como(email, c => resumenEjecutivo(c, a)), 'resumen ' + caso).toEqual(await como(email, c => resumenEjecutivo(c, a, true)));
      expect(await como(email, c => contadores(c, a)), 'contadores ' + caso).toEqual(await como(email, c => contadores(c, a, true)));
      expect(sinUid(await como(email, c => pantallaAnalisis(c, a))), 'análisis ' + caso).toEqual(sinUid(await como(email, c => pantallaAnalisis(c, a, true))));
      expect(await como(email, c => listaTramites(c, 'acu', { p_filtros: { area, vista: 'todos', estado: '' } })), 'compromisos ' + caso)
        .toEqual(await como(email, c => listaTramites(c, 'acu', { p_filtros: { area, vista: 'todos', estado: '' } }, true)));
    }
    expect(await como(ED, c => trabajo(c, []))).toEqual(await como(ED, c => trabajo(c, [], true)));
    expect((await como(ED, c => trabajo(c, [])) as any).trabajo.map((x: any) => x.id)).toContain('v10-x2');
    // las demás pruebas comparten la base: se deja como estaba
    await poner('APIH_Config', 'cfg', cfg);
    for (const [lista, id] of [['APIH_Hitos', 'v10-x1'], ['APIH_Hitos', 'v10-x2'], ['APIH_Riesgos', 'v10-xr'], ['APIH_Compromisos', 'v10-xc'], ['APIH_Proyectos', 'V10-X2'], ['APIH_Proyectos', 'V10-X1'], ['APIH_Proyectos', 'V10-X3']] as const)
      await como(null, c => borrarFila(c, lista, id), true);
    await cargarResumenes(b, 200);
  }, 600_000);

  it(`bitácora con ${VOL.toLocaleString('es-CL')} entradas: una página en menos de 1 s`, async () => {
    await iniciativasDeVolumen();
    await como(null, async c => { await c.uow.putPerfil(perfil({ email: RES, proyectos: ['v10-ini1', 'v10-ini2', 'v10-ini3'] })); }, true);
    for (let d = 0; d < VOL; d += 100_000) await pool.request().query(`WITH n AS (SELECT TOP (${Math.min(100_000, VOL - d)}) ${d} + ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS k FROM sys.all_columns a CROSS JOIN sys.all_columns b CROSS JOIN sys.objects c)
      INSERT INTO apih.registros (lista, id, datos, area)
      SELECT N'APIH_Bitacora', CONCAT(N'v10-bvol', k), CONCAT(N'p1.{"ini":"v10-ini', 1 + k % 2000, N'","tipo":"', CASE k % 3 WHEN 0 THEN N'Cambio' WHEN 1 THEN N'Comentario' ELSE N'Edición' END, N'","tema":"', CASE WHEN k % 7 = 0 THEN CONCAT(N'Tema ', k % 40) ELSE N'' END,
        N'","autor":"Ada","ts":"', CONVERT(nvarchar(19), DATEADD(second, -k * 30, SYSUTCDATETIME()), 126), N'","texto":"Entrada ', k, N'"}'), CONCAT(CASE (1 + k % 2000) % 6 WHEN 0 THEN N'V10A' WHEN 1 THEN N'V10B' WHEN 2 THEN N'V10C' WHEN 3 THEN N'V10D,V10A' WHEN 4 THEN N'' ELSE N'Transversal' END, CASE WHEN (1 + k % 2000) % 6 = 4 THEN N'' ELSE N',' END, N'@v10-ini', 1 + k % 2000) FROM n`);
    const lentas: string[] = [];
    const guardado = Date.now(); await como(ADM, c => COMANDOS.apih_comentar.run(c, { p_ini: null, p_texto: 'Comentario de volumen' })); const g = Date.now() - guardado;
    console.log(`volumen ${VOL}: publicar un comentario: ${g} ms`); if (g >= 1500) lentas.push('comentar ' + g);
    for (const [email, f, exigir] of [[ADM, {}, true], [ED, {}, true], [ED, { tema: 'Tema 7' }, true], [ED, { ini: 'v10-ini5' }, true], [ED, { area: 'V10A' }, true], [ADM, { area: 'V10B' }, true], [RES, {}, true], [RES, { area: 'V10A' }, true], [ED, { q: 'entr' }, true], [ADM, { q: `entrada ${VOL - 1}` }, true], [ADM, { q: 'comentario volumen' }, true], [RES, { q: 'entr' }, true]] as [string, any, boolean][]) {
      const t0 = Date.now(); let texto: string, ms = 0;
      try { const r: any = await como(email, c => listaBitacora(c, { p_filtros: f })); ms = Date.now() - t0; texto = `${ms} ms, total ${r.total}`; if (exigir) expect(r.total).toBeGreaterThan(0); }
      catch (e: any) { if (e?.name === 'AssertionError') throw e; ms = Date.now() - t0; texto = `FALLÓ a los ${ms} ms: ${e.message.slice(0, 80)}`; }
      if (exigir && (ms >= 1000 || texto.startsWith('FALLÓ'))) lentas.push(`${email} ${JSON.stringify(f)} ${texto}`);
      console.log(`volumen bitácora ${VOL} ${email.split('@')[0]} ${JSON.stringify(f)}: ${texto}`);
    }
    expect(lentas).toEqual([]);
  }, 3_000_000);

  it(`con ${VOL.toLocaleString('es-CL')} hitos una página sigue respondiendo en menos de 1 s`, async () => {
    await iniciativasDeVolumen();
    const cargas: number[] = [];
    for (let d = 0; d < VOL; d += TANDA) {
      const t0 = Date.now();
      await pool.request().query(`${nums(Math.min(TANDA, VOL - d), d)}
        INSERT INTO apih.registros (lista, id, datos, area)
        SELECT N'APIH_Hitos', CONCAT(N'v10-vol', k), CONCAT(N'p1.{"ini":"v10-ini', 1 + k % ${INIS}, N'","nombre":"Volumen ', k, N'","cat":"', CASE k % 4 WHEN 0 THEN N'Técnico' WHEN 1 THEN N'Pago' ELSE N'' END,
          N'","resp":"', CASE WHEN k % 3 = 0 THEN CONCAT(N'Persona ', k % 150) ELSE N'' END, N'","completado":', CASE WHEN k % 5 = 0 THEN N'true' ELSE N'false' END,
          N',"fecha":"', CONVERT(nvarchar(10), DATEADD(day, k % 900 - 450, CAST(SYSUTCDATETIME() AS date)), 23), N'"}'), CONCAT(CASE (1 + k % ${INIS}) % 6 WHEN 0 THEN N'V10A' WHEN 1 THEN N'V10B' WHEN 2 THEN N'V10C' WHEN 3 THEN N'V10D,V10A' WHEN 4 THEN N'' ELSE N'Transversal' END, CASE WHEN (1 + k % ${INIS}) % 6 = 4 THEN N'' ELSE N',' END, N'@v10-ini', 1 + k % ${INIS}) FROM n`);
      cargas.push(Date.now() - t0);
    }
    console.log(`volumen: carga de ${VOL} hitos en tandas de 100.000: ${cargas.join(', ')} ms`);
    await como(null, async c => { await c.uow.putPerfil(perfil({ email: RES, proyectos: ['v10-ini1', 'v10-ini2', 'v10-ini3'] })); }, true);
    const lentos: string[] = [];
    // tiempo por operación del almacén, para saber dónde se va un guardado
    const usos: string[] = [];
    for (const k of ['loadList', 'loadRow', 'loadAll', 'loadPerfiles', 'loadSesion', 'loadMeta', 'hijas', 'maxNum', 'yaAplicada', 'commit'] as const) {
      const f = (b as any)[k].bind(b);
      (b as any)[k] = async (...a: any[]) => { const t = Date.now(), r = await f(...a); usos.push(`${k}${typeof a[0] === 'string' ? ':' + a[0] : ''}=${Date.now() - t}${Array.isArray(r) ? '/' + r.length : ''}`); return r; };
    }
    const guardar = async (etiqueta: string, p: any) => { usos.length = 0; const t0 = Date.now(); const r: any = await como(ADM, c => COMANDOS.apih_guardar_hito.run(c, p)); const ms = Date.now() - t0; console.log(`volumen ${VOL}: ${etiqueta}: ${ms} ms — ${usos.join(' ')}`); if (ms >= (etiqueta.startsWith('primer') ? 3000 : 1000)) lentos.push(`${etiqueta} ${ms}`); return r.id as string; };
    const nuevoHito = await guardar('primer guardado tras la carga (en frío)', { p_datos: { ini: 'v10-ini11', nombre: 'Un guardado', fecha: dia(1) } });
    await guardar('editar un hito', { p_id: nuevoHito, p_datos: { nombre: 'Editado' } });
    await guardar('crear otro', { p_datos: { ini: 'v10-ini12', nombre: 'Otro', fecha: dia(2) } });
    await como(null, c => borrarFila(c, 'APIH_Hitos', nuevoHito), true);
    const lentas: string[] = [];
    const casos: [string, any, boolean][] = [[ADM, {}, true], [ADM, { est: 'over' }, true], [ADM, { est: 'ok' }, true], [ED, {}, true], [ED, { est: 'soon' }, true], [ED, { area: 'V10A', cat: 'Pago' }, true], [ED, { est: 'done' }, true],
      [ADM, { persona: 'Persona 7' }, true], [ED, { ini: 'v10-ini6' }, true], [ADM, { resp: 'Persona 3' }, true], [RES, {}, true], [ED, { q: 'volumen' }, true], [ED, { q: `volumen ${VOL - 1995}` }, true]];   // un hito de un área que ED ve (ini 6)
    for (const [email, f, exigir] of casos) {
      const t0 = Date.now(); let texto: string;
      try { const r: any = await como(email, c => listaHitos(c, { p_filtros: f })); const ms = Date.now() - t0; texto = `${ms} ms, total ${r.total}`; if (exigir && ms >= 1000) lentas.push(`${email} ${JSON.stringify(f)} ${ms}`); if (exigir) expect(r.total).toBeGreaterThan(0); }
      catch (e: any) { if (e?.name === 'AssertionError') throw e; texto = `FALLÓ a los ${Date.now() - t0} ms: ${e.message.slice(0, 80)}`; if (exigir) lentas.push(texto); }
      console.log(`volumen ${VOL} ${email.split('@')[0]} ${JSON.stringify(f)}: ${texto}`);
    }
    for (const [email, area] of [[ADM, ''], [ED, 'V10A']] as const) {
      const t0 = Date.now(), r = (await como(email, c => hallazgosDeHitosYDecisiones(c, area)))!, ms = Date.now() - t0;
      console.log(`volumen hallazgos de hitos ${VOL} ${email.split('@')[0]} ${area}: ${ms} ms, ${JSON.stringify(r.porSev)}`);
      if (ms >= 2000) lentas.push(`hallazgos de hitos ${email} ${area} ${ms} ms`);
    }
    expect([...lentos, ...lentas]).toEqual([]);
  }, 3_000_000);

  /** Cartera sintética directamente en el resumen: se mide la lectura, no el guardado. */
  const cargarCartera = async (n: number) => {
    await pool.request().input('v', sql.Int, n).query(`
      WITH n AS (SELECT TOP (@v) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS k FROM sys.all_objects a CROSS JOIN sys.all_objects b CROSS JOIN sys.all_objects c)
      SELECT k, CONCAT(N'vol-r', RIGHT(CONCAT(N'0000000', k), 7)) AS id INTO #n FROM n;
      INSERT INTO apih.iniciativa_resumen (id, lista, titulo_orden, lider, tini, fase, estado, rag, prioridad, fase_n, estado_n, rag_n, prio_n, es_prop, hecho, avance, afase, listos, total_hitos, hitos_r, fc, sube, fin_plan, inicio, fin, presupuesto, gastado, moneda, texto, beneficio, cuenta_atraso)
      SELECT id, N'APIH_Proyectos', CONCAT(N'iniciativa ', k % 100000), CONCAT(N'Persona ', k % 500), N'', N'Ejecución', N'En curso', N'Verde', N'Media', 5, 0, k % 3, k % 3, 0, 0, k % 101, k % 101, k % 4, 4, (k % 4) / 4.0,
             DATEADD(day, k % 700 - 350, CAST(SYSUTCDATETIME() AS date)), 1, CAST(SYSUTCDATETIME() AS date), N'2026-01-01', N'2026-12-31', k % 1000, 0, N'CLP', CONCAT(N'Iniciativa ', k % 100000), k % 100, 1
      FROM #n;
      INSERT INTO apih.registros (lista, id, datos, actualizado) SELECT N'APIH_Bitacora_vol', id, N'p1.{}', SYSUTCDATETIME() FROM #n;
      UPDATE apih.iniciativa_resumen SET lista = N'APIH_Bitacora_vol' WHERE id LIKE N'vol-r%';
      DROP TABLE #n;`);
  };

  it(`con ${VOL_INI.toLocaleString('es-CL')} iniciativas una página de la tabla responde en menos de 3 s`, async () => {
    // carga directa en el resumen (lo que mide es la lectura); el costo por guardado lo cubre la prueba anterior
    await cargarCartera(VOL_INI);
    await cargarResumenes(b);   // lo que marcaron las cargas directas anteriores
    try {
      for (const f of [{}, { orden: 'desv', dir: -1 }, { orden: 'avance' }, { orden: 'titulo' }, { q: '4321' }, { resp: 'Persona 7' }]) {
        const t0 = Date.now(), r: any = await como(ADM, c => listaPortafolio(c, { p_filtros: f }));
        const ms = Date.now() - t0;
        console.log(`volumen portafolio ${VOL_INI} ${JSON.stringify(f)}: ${ms} ms, total ${r.total}`);
        expect(r.filas.length).toBeGreaterThan(0);
        expect(ms).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
      }
      for (const fc of [{}, { group: 'area' }, { group: 'fase', fases: 'act' }]) {
        const t2 = Date.now(), g: any = await como(ADM, c => listaCronograma(c, { p_filtros: fc })), gms = Date.now() - t2;
        console.log(`volumen cronograma ${VOL_INI} ${JSON.stringify(fc)}: ${gms} ms, total ${g.total}`);
        expect(gms).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
      }
      for (const lane of ['area', 'lider']) {
        const t2 = Date.now(), g: any = await como(ADM, c => listaRoadmap(c, { p_filtros: { lane, desde: '2026-01-01' } })), gms = Date.now() - t2;
        console.log(`volumen roadmap ${VOL_INI} ${lane}: ${gms} ms, total ${g.total}, carriles ${g.carriles.length}`);
        expect(gms).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
      }
      for (const fc of [{}, { tipos: ['Vencimiento'] }]) {
        const t2 = Date.now(), g: any = await como(ADM, c => listaCalendario(c, { p_filtros: { desde: '2026-10-26', hasta: '2026-12-06', listaDesde: '2026-11-01', listaHasta: '2026-11-30', ...fc } })), gms = Date.now() - t2;
        console.log(`volumen calendario ${VOL_INI} ${JSON.stringify(fc)}: ${gms} ms, mes ${g.total}, todas ${g.universo}`);
        expect(gms).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
      }
      // Inicio recorre todas las iniciativas: se copian las de volumen a la tabla indexada
      await pool.request().query("INSERT INTO apih.iniciativas (id, titulo, lider, estado, es_prop, comun, con_ficha) SELECT id, titulo_orden, lider, estado, es_prop, 1, 0 FROM apih.iniciativa_resumen WHERE id LIKE N'vol-r%'");
      for (const email of [ADM, ED]) {
        const t3 = Date.now(), r: any = await como(email, c => inicio(c, { p_filtros: {} })), ims = Date.now() - t3;
        console.log(`volumen inicio ${VOL_INI} ${email}: ${ims} ms, total ${r.kpis.total}, salud ${r.salud.ids.length}`);
        expect(ims).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
      }
      await pool.request().query("UPDATE apih.iniciativa_resumen SET lista = N'APIH_Proyectos' WHERE id LIKE N'vol-r%'");   // Capacidad solo mira proyectos
      for (const email of [ADM, ED]) {
        const t4 = Date.now(), r: any = await como(email, c => pantallaCapacidad(c, { p_filtros: { abierta: 'Persona 7' } })), cms = Date.now() - t4;
        console.log(`volumen capacidad ${VOL_INI} ${email}: ${cms} ms, personas ${r.gente.length}`);
        expect(r.gente.length).toBeGreaterThan(100);
        expect(cms).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
      }
      await pool.request().query("UPDATE apih.iniciativa_resumen SET prioritaria = 1 WHERE id LIKE N'vol-r%' AND listos % 50 = 0");
      const t5 = Date.now(), h: any = await como(ADM, c => pantallaHojaRuta(c, { p_filtros: {} })), hms = Date.now() - t5;
      console.log(`volumen hoja de ruta ${VOL_INI}: ${hms} ms, marcadas ${h.total}, devueltas ${h.ids.length}`);
      expect(h.ids.length).toBe(200);
      expect(hms).toBeLessThan(1500);
      const t6 = Date.now(), p = (await como(ADM, c => hallazgosDeProyectos(c, '')))!, pms = Date.now() - t6;   // sin documentos de prueba: mide conteo y orden
      console.log(`volumen hallazgos de proyectos ${VOL_INI}: ${pms} ms, ${JSON.stringify(p.porSev)}`);
      expect(pms).toBeLessThan(VOL_INI > 100_000 ? 20_000 : 3000);
      const t7 = Date.now(), q = (await como(ADM, c => hallazgosDeRoadmap(c, '')))!, qms = Date.now() - t7;
      console.log(`volumen hallazgos de roadmap ${VOL_INI}: ${qms} ms, ${JSON.stringify(q.porSev)}`);
      expect(qms).toBeLessThan(VOL_INI > 100_000 ? 40_000 : 8000);
      const t8 = Date.now(), an: any = await como(ADM, c => pantallaAnalisis(c, { p_filtros: {} })), ams = Date.now() - t8;
      console.log(`volumen análisis ${VOL_INI}: ${ams} ms, total ${an.total}, filas ${an.filas.length}`);
      expect(an.filas.length).toBe(200);
      expect(ams).toBeLessThan(VOL_INI > 100_000 ? 60_000 : 12_000);
      const t9 = Date.now(), re: any = await como(ADM, c => resumenEjecutivo(c, { p_filtros: {} })), rms = Date.now() - t9;
      console.log(`volumen resumen ejecutivo ${VOL_INI}: ${rms} ms, activos ${re.kpis.activos}, foco ${re.foco.length}`);
      expect(rms).toBeLessThan(VOL_INI > 100_000 ? 60_000 : 8000);
      const t1 = Date.now(), k: any = await como(ADM, c => listaTablero(c, { p_filtros: {} })), tms = Date.now() - t1;
      console.log(`volumen tablero ${VOL_INI}: ${tms} ms, total ${k.total}, tarjetas ${k.filas.length}`);
      expect(k.filas.length).toBeLessThanOrEqual(8 * 50);
      expect(tms).toBeLessThan(VOL_INI > 100_000 ? 8000 : 3000);
    } finally {
      await pool.request().query("DELETE FROM apih.registros WHERE lista = N'APIH_Bitacora_vol'; DELETE FROM apih.iniciativas WHERE id LIKE N'vol-r%'; DELETE FROM apih.iniciativa_resumen WHERE id LIKE N'vol-r%'; DELETE FROM apih.resumen_palabras WHERE id LIKE N'vol-r%'");
    }
  }, 900_000);

  it(`con ${VOL.toLocaleString('es-CL')} riesgos una página responde en menos de 1 s`, async () => {
    await iniciativasDeVolumen();
    // propio de esta prueba: corre en un grupo de la CI sin la de bitácora, que también lo pone
    await como(null, async c => { await c.uow.putPerfil(perfil({ email: RES, proyectos: ['v10-ini1', 'v10-ini2', 'v10-ini3'] })); }, true);
    await poner('APIH_Riesgos', 'v10-rres', { ini: 'v10-ini1', desc: 'Crítico propio del restringido', prob: 5, imp: 5, estado: 'Abierto' });   // para que tenga hallazgos
    for (let d = 0; d < VOL; d += 100_000) await pool.request().query(`WITH n AS (SELECT TOP (${Math.min(100_000, VOL - d)}) ${d} + ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS k FROM sys.all_columns a CROSS JOIN sys.all_columns b CROSS JOIN sys.objects c)
      INSERT INTO apih.registros (lista, id, datos, area)
      SELECT N'APIH_Riesgos', CONCAT(N'v10-rvol', k), CONCAT(N'p1.{"ini":"v10-ini', 1 + k % 2000, N'","desc":"Riesgo de volumen ', k, N'","cat":"', CASE k % 2 WHEN 0 THEN N'Técnico' ELSE N'Alcance' END, N'","prob":', 1 + k % 5, N',"imp":', 1 + (k / 5) % 5,
        N',"estado":"', CASE WHEN k % 4 = 0 THEN N'Cerrado' ELSE N'Abierto' END, N'","dueno":"Persona ', k % 150, N'"}'), CONCAT(CASE (1 + k % 2000) % 6 WHEN 0 THEN N'V10A' WHEN 1 THEN N'V10B' WHEN 2 THEN N'V10C' WHEN 3 THEN N'V10D,V10A' WHEN 4 THEN N'' ELSE N'Transversal' END, CASE WHEN (1 + k % 2000) % 6 = 4 THEN N'' ELSE N',' END, N'@v10-ini', 1 + k % 2000) FROM n`);
    const lentas: string[] = [];
    // el primer guardado prepara las consultas (en frío): se informa aparte y se exige el siguiente
    const f0 = Date.now(); await como(ADM, c => COMANDOS.apih_guardar_riesgo.run(c, { p_id: null, p_datos: { ini: 'v10-ini6', desc: 'Primer riesgo', prob: 1, imp: 1 } })); console.log(`volumen ${VOL}: primer guardado de un riesgo: ${Date.now() - f0} ms`);
    const t = Date.now(); await como(ADM, c => COMANDOS.apih_guardar_riesgo.run(c, { p_id: null, p_datos: { ini: 'v10-ini6', desc: 'Riesgo nuevo de volumen', prob: 2, imp: 2 } })); const g = Date.now() - t;
    expect((await como(ADM, c => listaRiesgos(c, { p_filtros: { q: 'nuevo de volumen' } })) as any).total).toBe(1);
    console.log(`volumen ${VOL}: guardar un riesgo: ${g} ms`); if (g >= 1000) lentas.push('guardar ' + g);
    for (const [email, f] of [[ADM, {}], [ED, {}], [ED, { ocultarCerrados: false }], [ED, { nivel: 'Bajo' }], [ED, { prob: 1, imp: 1 }], [ED, { ini: 'v10-ini6' }], [ED, { area: 'V10A' }], [ADM, { persona: 'Persona 7' }], [ADM, { dueno: 'Persona 3' }], [RES, {}], [ED, { q: 'volu' }], [ADM, { q: `volumen ${VOL - 1}` }]] as [string, any][]) {
      const t0 = Date.now(); let texto: string, ms = 0;
      try { const r: any = await como(email, c => listaRiesgos(c, { p_filtros: f })); ms = Date.now() - t0; texto = `${ms} ms, total ${r.total}`; expect(r.total).toBeGreaterThan(0); }
      catch (e: any) { if (e?.name === 'AssertionError') throw e; ms = Date.now() - t0; texto = `FALLÓ a los ${ms} ms: ${e.message.slice(0, 120)}`; }
      if (ms >= 1000 || texto.startsWith('FALLÓ')) lentas.push(`${email} ${JSON.stringify(f)} ${texto}`);
      console.log(`volumen riesgos ${VOL} ${email.split('@')[0]} ${JSON.stringify(f)}: ${texto}`);
    }
    for (const [email, area] of [[ADM, ''], [ED, ''], [ED, 'V10A'], [RES, '']] as const) {
      const t0 = Date.now(), r = (await como(email, c => hallazgosDeRiesgos(c, area)))!, ms = Date.now() - t0;
      console.log(`volumen hallazgos de riesgos ${VOL} ${email.split('@')[0]} ${area}: ${ms} ms, ${JSON.stringify(r.porSev)}`);
      expect(r.filas.length).toBeGreaterThan(0);
      if (ms >= 2000) lentas.push(`hallazgos ${email} ${area} ${ms} ms`);
    }
    expect(lentas).toEqual([]);
  }, 3_000_000);

  it(`con ${VOL.toLocaleString('es-CL')} compromisos, decisiones y cambios, una página responde en menos de 1 s`, async () => {
    await iniciativasDeVolumen();
    const carga = async (lista: string, total: number, doc: string) => {
      for (let d = 0; d < total; d += 100_000) await pool.request().query(`WITH n AS (SELECT TOP (${Math.min(100_000, total - d)}) ${d} + ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS k FROM sys.all_columns a CROSS JOIN sys.all_columns b CROSS JOIN sys.objects c)
        INSERT INTO apih.registros (lista, id, datos, area)
        SELECT N'${lista}', CONCAT(N'v10-t${lista.slice(5, 8)}', k), CONCAT(N'p1.{"ini":"v10-ini', 1 + k % 2000, N'",', ${doc}, N'}'), CONCAT(CASE (1 + k % 2000) % 6 WHEN 0 THEN N'V10A' WHEN 1 THEN N'V10B' WHEN 2 THEN N'V10C' WHEN 3 THEN N'V10D,V10A' WHEN 4 THEN N'' ELSE N'Transversal' END, CASE WHEN (1 + k % 2000) % 6 = 4 THEN N'' ELSE N',' END, N'@v10-ini', 1 + k % 2000) FROM n`);
    };
    const fecha = "CONVERT(nvarchar(10), DATEADD(day, k % 700 - 350, SYSUTCDATETIME()), 126)";
    await carga('APIH_Compromisos', VOL, `N'"texto":"Acuerdo de volumen ', k, N'","resp":"Persona ', k % 150, N'","de":"Persona ', k % 97, N'","estado":"', CASE WHEN k % 4 = 0 THEN N'Cumplido' ELSE N'Abierto' END, N'","limite":"', ${fecha}, N'"'`);
    await carga('APIH_Decisiones', VOL / 10, `N'"titulo":"Decisión de volumen ', k, N'","tipo":"', CASE k % 2 WHEN 0 THEN N'Mantener' ELSE N'Pausar' END, N'","solicita":"Persona ', k % 150, N'","estado":"', CASE WHEN k % 4 = 0 THEN N'Aprobada' ELSE N'Pendiente' END, N'","limite":"', ${fecha}, N'"'`);
    await carga('APIH_Cambios', VOL / 10, `N'"desc":"Cambio de volumen ', k, N'","tipo":"Fecha","solicita":"Persona ', k % 150, N'","estado":"', CASE WHEN k % 4 = 0 THEN N'Aprobado' ELSE N'Solicitado' END, N'","creada":"', ${fecha}, N'"'`);
    await como(null, async c => { await c.uow.putPerfil(perfil({ email: ADM, rol: 'admin', app_rol: 'Administra', nombre: 'Persona 7' })); }, true);
    const lentas: string[] = [];
    const guardar = () => como(ADM, c => COMANDOS.apih_guardar_compromiso.run(c, { p_id: null, p_datos: { ini: 'v10-ini6', texto: 'Compromiso nuevo', resp: 'Persona 7', limite: dia(5) } }));
    let t = Date.now(); await guardar(); console.log(`volumen ${VOL}: primer guardado de un compromiso: ${Date.now() - t} ms`);
    t = Date.now(); await guardar(); const g = Date.now() - t; console.log(`volumen ${VOL}: guardar un compromiso: ${g} ms`); if (g >= 1000) lentas.push('guardar ' + g);
    for (const [clase, email, f] of [['acu', ADM, {}], ['acu', ADM, { vista: 'deben' }], ['acu', ADM, { vista: 'todos' }], ['acu', ED, { vista: 'todos', estado: 'Cerrado' }], ['acu', ED, { vista: 'todos', area: 'V10A' }], ['acu', ED, { vista: 'todos', ini: 'v10-ini6' }], ['acu', RES, { vista: 'todos' }], ['acu', ED, { vista: 'todos', q: 'acue' }],
      ['acu', ADM, { vista: 'todos', q: `volumen ${VOL - 1}` }], ['acu', ADM, { vista: 'todos', persona: 'Persona 3' }], ['dec', ED, {}], ['dec', ED, { area: 'V10A', tipo: 'Pausar' }], ['cam', ED, {}]] as [any, string, any][]) {
      const t0 = Date.now(); let texto: string, ms = 0;
      try { const r: any = await como(email, c => listaTramites(c, clase, { p_filtros: f })); ms = Date.now() - t0; texto = `${ms} ms, total ${r.total}`; expect(r.total).toBeGreaterThan(0); }
      catch (e: any) { if (e?.name === 'AssertionError') throw new Error(`sin filas: ${clase} ${email} ${JSON.stringify(f)}`); ms = Date.now() - t0; texto = `FALLÓ a los ${ms} ms: ${e.message.slice(0, 120)}`; }
      if (ms >= 1000 || texto.startsWith('FALLÓ')) lentas.push(`${clase} ${email} ${JSON.stringify(f)} ${texto}`);
      console.log(`volumen trámites ${VOL} ${clase} ${email.split('@')[0]} ${JSON.stringify(f)}: ${texto}`);
    }
    for (const [email, f] of [[ADM, {}], [ED, {}], [ED, { area: 'V10A' }]] as const) {
      const t0 = Date.now(), r: any = await como(email, c => contadores(c, { p_filtros: f })), ms = Date.now() - t0;
      console.log(`volumen contadores ${VOL} ${email.split('@')[0]} ${JSON.stringify(f)}: ${ms} ms ${JSON.stringify(r)}`);
      const t1 = Date.now(), h: any = await como(email, c => hallazgosDeHitosYDecisiones(c, (f as any).area ?? '')), hms = Date.now() - t1;
      console.log(`volumen hallazgos de decisiones ${VOL / 10} ${email.split('@')[0]} ${JSON.stringify(f)}: ${hms} ms ${JSON.stringify(h.porSev)}`);
      if (hms >= 2000) lentas.push(`hallazgos de decisiones ${email} ${hms} ms`);
      if (ms >= 2000) lentas.push(`contadores ${email} ${JSON.stringify(f)} ${ms} ms`);
    }
    expect(lentas).toEqual([]);
  }, 3_000_000);

  // Tenedores con volumen: tarea diaria, cartera y apih_cielo acotado frente al completo. Solo informa: no fija límites.
  const medirTenedores = async () => {
    const t = async <T>(que: string, f: () => Promise<T>): Promise<T> => { const t0 = Date.now(), r = await f(); console.log(`tenedores ${que}: ${Date.now() - t0} ms`); return r; };
    const uno = async (s: string) => Number((await pool.request().query(s)).recordset[0].n);
    const hoy = await como(ADM, c => c.hoy());
    await como(null, async c => { await c.uow.putPerfil(perfil({ email: ADM, rol: 'admin', app_rol: 'Administra', nombre: 'Persona 7' })); }, true);
    await b.exclusivo(() => b.tenedoresNuevoDia!(hoy));
    const total = await uno("SELECT COUNT_BIG(*) AS n FROM apih.tenedores_pendiente");
    // primero un grupo de la forma anterior (una consulta por proyecto y lista) y otro agrupado
    const agrupado = b.hijasVarias!.bind(b);
    (b as any).hijasVarias = undefined;
    await t('200 proyectos, consultando uno a uno', () => b.exclusivo(() => ponerTenedoresAlDia(b, 200)));
    delete (b as any).hijasVarias;
    expect(typeof b.hijasVarias, 'se recupera la consulta agrupada').toBe(typeof agrupado);
    await t('200 proyectos, agrupados', () => b.exclusivo(() => ponerTenedoresAlDia(b, 200)));
    const hechos = await t(`tarea diaria completa (${total} proyectos con sus listas)`, () => cargarTenedores(b));
    expect(hechos).toBe(total);
    await t('cartera (administrador)', () => como(ADM, c => carteraTenedores(c, { p_filtros: {} })));
    await t('cartera (editor de un área)', () => como(ED, c => carteraTenedores(c, { p_filtros: {} })));
    const pedidas = (await pool.request().query("SELECT TOP (200) id FROM apih.iniciativas WHERE id LIKE N'v10-ini%' ORDER BY id")).recordset.map((x: any) => x.id as string);
    const leer = <T>(email: string, f: (c: Ctx) => Promise<T>): Promise<T> => f(new Ctx(new UnitOfWork(b, relojReal), { email, service: false }));
    const solo: any = await t('apih_cielo acotado, solo lo propio', () => como(ADM, c => cielo(c, { inis: [], persona: '' })));
    const una: any = await t('apih_cielo acotado, propio + 1 ficha', () => como(ADM, c => cielo(c, { inis: pedidas.slice(0, 1), persona: '' })));
    const muchas: any = await t('apih_cielo acotado, propio + 200 iniciativas', () => como(ADM, c => cielo(c, { inis: pedidas, persona: '' })));
    console.log(`tenedores apih_cielo acotado: ${Object.keys(solo.proy).length} · ${Object.keys(una.proy).length} · ${Object.keys(muchas.proy).length} proyectos`);
    const completo: any = await t('apih_cielo completo', () => leer(ADM, c => cielo(c)));
    for (const k of Object.keys(muchas.proy)) expect(muchas.proy[k], k).toEqual(completo.proy[k]);
    // cartera con 100.000 proyectos: el resumen se llena directo (se mide la lectura, no la tarea)
    await pool.request().query(`INSERT INTO apih.tenedores (id, con, sin, lleno, h_on0, h_on1, h_on2, h_on3, h_on4, h_on5, h_on6, h_on7, h_off0, h_off1, h_off2, h_off3, h_off4, h_off5, h_off6, h_off7)
      SELECT id, 3, 1, 0, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1 FROM apih.iniciativas WHERE id LIKE N'vol-r%'`);
    const n = await uno('SELECT COUNT_BIG(*) AS n FROM apih.tenedores');
    for (const vez of [1, 2]) await t(`cartera con ${n} proyectos, administrador (${vez})`, () => como(ADM, c => carteraTenedores(c, { p_filtros: {} })));
    await t(`cartera con ${n} proyectos, editor`, () => como(ED, c => carteraTenedores(c, { p_filtros: {} })));
    await pool.request().query("DELETE FROM apih.tenedores; DELETE FROM apih.tenedores_pendiente; UPDATE apih.tenedores_estado SET hoy = NULL");
  };

  it(`meta: ${VOL_INI.toLocaleString('es-CL')} iniciativas con todas las listas cargadas: Inicio, resumen ejecutivo y Análisis`, async () => {
    await cargarResumenes(b);
    await cargarCartera(VOL_INI);
    await cargarResumenes(b);
    try {
      await pool.request().query("INSERT INTO apih.iniciativas (id, titulo, lider, estado, es_prop, comun, con_ficha) SELECT id, titulo_orden, lider, estado, es_prop, 1, 0 FROM apih.iniciativa_resumen WHERE id LIKE N'vol-r%'");
      const [hn, rn] = (await pool.request().query('SELECT (SELECT COUNT_BIG(*) FROM apih.hitos) AS h, (SELECT COUNT_BIG(*) FROM apih.riesgos) AS r')).recordset.map((x: any) => [Number(x.h), Number(x.r)])[0];
      console.log(`meta ${VOL_INI}: con ${hn} hitos y ${rn} riesgos cargados`);
      expect(hn).toBeGreaterThanOrEqual(VOL);
      expect(rn).toBeGreaterThanOrEqual(VOL);
      const medir = async (nombre: string, f: () => Promise<any>) => {
        for (const vez of [1, 2]) { const t = Date.now(), r = await f(), ms = Date.now() - t; console.log(`meta ${nombre} (${vez}): ${ms} ms`); if (vez === 2) { expect(r).toBeTruthy(); tiempos.push(`${nombre} ${ms}`); if (ms >= LIMITE) lentas.push(`${nombre} ${ms}`); } }
      };
      const tiempos: string[] = [], lentas: string[] = [], LIMITE = 3500;
      // como el servidor: las lecturas van sin transacción
      const leer = <T>(email: string, f: (c: Ctx) => Promise<T>): Promise<T> => f(new Ctx(new UnitOfWork(b, relojReal), { email, service: false }));
      for (const email of [ADM, ED]) await medir('inicio ' + email.split('@')[0], () => leer(email, c => inicio(c, { p_filtros: {} })));
      await medir('resumen', () => leer(ADM, c => resumenEjecutivo(c, { p_filtros: {} })));
      await medir('analisis', () => leer(ADM, c => pantallaAnalisis(c, { p_filtros: {} })));
      // en paralelo (sin transacción) y en fila (con ella) deben dar lo mismo
      expect(await leer(ADM, c => pantallaAnalisis(c, { p_filtros: {} }))).toEqual(await como(ADM, c => pantallaAnalisis(c, { p_filtros: {} })));
      console.log(`meta ${VOL_INI}: ${tiempos.join(' · ')}`);
      await medirTenedores();
      expect(lentas).toEqual([]);
    } finally {
      await pool.request().query("DELETE FROM apih.iniciativas WHERE id LIKE N'vol-r%'; DELETE FROM apih.iniciativa_resumen WHERE id LIKE N'vol-r%'; DELETE FROM apih.registros WHERE lista = N'APIH_Bitacora_vol'; DELETE FROM apih.resumen_palabras WHERE id LIKE N'vol-r%'");
    }
  }, 3_000_000);
});
