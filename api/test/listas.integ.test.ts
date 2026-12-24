/* V010: la lista de hitos resuelta en Azure SQL debe dar lo mismo que el cálculo sobre las filas, por perfil y filtro; y sostener volumen. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import sql from 'mssql';
import { AzureSqlBackend } from '../src/store/azuresql.js';
import { UnitOfWork, relojReal } from '../src/store/uow.js';
import { Ctx } from '../src/domain/ctx.js';
import { escribirFila, borrarFila } from '../src/domain/pipeline.js';
import { listaHitos } from '../src/commands/listas.js';
import { perfil } from './helpers.js';

const SERVER = process.env.SQL_TEST_SERVER;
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
    pool = await new sql.ConnectionPool({ server: SERVER!, database: base.base, user: base.usuario, password: base.clave!, options: { encrypt: true, trustServerCertificate: true }, requestTimeout: 300000 }).connect();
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
    await pool?.request().query("DELETE FROM apih.registros WHERE id LIKE 'v10-%' OR id LIKE 'V10-%'; DELETE FROM apih.perfiles WHERE email LIKE 'v10.%'");
    await pool?.close(); await b?.cerrar();
  }, 300_000);

  const filtros: any[] = [{}, { est: 'over' }, { est: 'soon' }, { est: 'done' }, { est: 'ok' }, { cat: 'Técnico' }, { cat: '—' }, { q: 'título v10-5' }, { ini: 'V10-2' }, { resp: 'Omar Op' }, { persona: 'Omar Op' }, { area: 'V10A' }, { area: 'Transversal' }, { tipo: 'prj' }, { tipo: 'prop' }];
  const soloV10 = async (email: string, f: any, referencia: boolean) => {
    const out: any[] = []; let cursor: string | null = null, primera: any = null;
    do { const r: any = await como(email, c => listaHitos(c, { p_filtros: f, p_limite: 3, p_cursor: cursor }, referencia)); primera ??= r; out.push(...r.filas); cursor = r.cursor; } while (cursor);
    return { filas: out, total: primera.total, totales: primera.totales, semanas: primera.semanas };
  };

  it('mismas filas, totales y permisos que el cálculo de referencia', async () => {
    let distintas = 0;
    for (const email of [ADM, ED, RES, TODO]) for (const f of filtros) {
      const [sqlr, ref] = [await soloV10(email, f, false), await soloV10(email, f, true)];
      expect(sqlr, `${email} ${JSON.stringify(f)}`).toEqual(ref);
      if (ref.total) distintas++;
    }
    expect(distintas).toBeGreaterThan(20);   // la comparación no puede pasar porque todo venga vacío
  }, 300_000);

  it('la copia indexada sigue a los cambios y borrados', async () => {
    await poner('APIH_Hitos', 'v10-h02', { ini: 'V10-1', nombre: 'Renombrado', fecha: dia(3) });
    await como(null, c => borrarFila(c, 'APIH_Hitos', 'v10-h01'), true);
    await poner('APIH_Proyectos', 'V10-2', { titulo: 'Movido', area: 'V10A', estado: 'En curso', lider: 'Ada Admin' });
    expect(await soloV10(ADM, {}, false)).toEqual(await soloV10(ADM, {}, true));
    expect(await soloV10(ED, {}, false)).toEqual(await soloV10(ED, {}, true));
    const r = await pool.request().query("SELECT nombre FROM apih.hitos WHERE id IN ('v10-h01','v10-h02')");
    expect(r.recordset.map(x => x.nombre)).toEqual(['Renombrado']);
  }, 120_000);

  it('con 100.000 hitos una página sigue respondiendo en menos de 1 s', async () => {
    await pool.request().query(`WITH n AS (SELECT TOP (100000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS k FROM sys.all_columns a CROSS JOIN sys.all_columns b)
      INSERT INTO apih.registros (lista, id, datos, area)
      SELECT N'APIH_Hitos', CONCAT(N'v10-vol', k), CONCAT(N'p1.{"ini":"V10-1","nombre":"Volumen ', k, N'","fecha":"', CONVERT(nvarchar(10), DATEADD(day, k % 900 - 450, CAST(SYSUTCDATETIME() AS date)), 23), N'"}'), N'V10A,@V10-1' FROM n`);
    const medir = async (email: string, f: any) => { const t0 = Date.now(); const r: any = await como(email, c => listaHitos(c, { p_filtros: f })); const ms = Date.now() - t0; console.log(`volumen 100k ${email.split('@')[0]} ${JSON.stringify(f)}: ${ms} ms, total ${r.total}`); return { ms, r }; };
    for (const [email, f] of [[ADM, {}], [ED, {}], [ED, { est: 'soon' }], [ED, { q: 'volumen 99999' }]] as [string, any][]) {
      const { ms, r } = await medir(email, f);
      expect(r.total).toBeGreaterThan(0); expect(ms).toBeLessThan(1000);
    }
  }, 600_000);
});
