/* V3 · integración con un SQL Server REAL (no corre sin SQL_TEST_SERVER; en CI lo hace el job «sql» con un contenedor).
   Dos instancias de la API (dos réplicas) escriben a la vez contra la misma base: el bloqueo de aplicación debe serializar entre instancias,
   sin errores 500, sin ids repetidos y sin perder escrituras. */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import sql from 'mssql';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { AzureSqlBackend } from '../src/store/azuresql.js';
import type { Config } from '../src/http/config.js';

const SERVER = process.env.SQL_TEST_SERVER;
const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
const ADM = { authorization: 'Bearer dev:ana@aramark.cl:G-ADM' };

describe.skipIf(!SERVER)('Azure SQL real · dos réplicas de la API', () => {
  const backends: AzureSqlBackend[] = [];
  const apps: Awaited<ReturnType<typeof crearApp>>[] = [];
  let ini = '';
  const cmd = (i: number, n: string, p: any) => apps[i].inject({ method: 'POST', url: '/api/v1/comandos/' + n, headers: ADM, payload: p });

  beforeAll(async () => {
    for (let i = 0; i < 2; i++) {
      const b = new AzureSqlBackend({ servidor: SERVER!, base: process.env.SQL_TEST_DB ?? 'apih_ci', usuario: process.env.SQL_TEST_USER ?? 'sa', clave: process.env.SQL_TEST_PASSWORD, identidadAdministrada: false, confiarCertificado: true, tamanoPool: 10 });
      backends.push(b);
      apps.push(await crearApp({ servicio: new Servicio(b), verificador: new VerificadorDev(), config }));
    }
    expect(await backends[0].ping()).toBe(true);
    expect((await cmd(0, 'apih_contexto', {})).statusCode).toBe(200);
    const r = await cmd(0, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Concurrencia', lider: 'Ana', area: 'TI', motivoAlta: 'prueba', inicioPlan: '2026-10-01', finPlan: '2027-03-31' } });
    expect(r.statusCode, r.body).toBe(200);
    ini = r.json().id;
  }, 120_000);
  afterAll(async () => { for (const b of backends) await b.cerrar(); });

  it('20 altas simultáneas desde dos réplicas: todas 200, ids distintos, ninguna se pierde', async () => {
    const t0 = Date.now();
    const rs = await Promise.all(Array.from({ length: 20 }, (_, k) => cmd(k % 2, 'apih_guardar_hito', { p_datos: { ini, nombre: `Hito ${k}`, fecha: '2026-11-05' } })));
    const ms = Date.now() - t0;
    console.log(`concurrencia: 20 escrituras en ${ms} ms (${(ms / 20).toFixed(0)} ms por escritura)`);
    expect(rs.map(r => r.statusCode)).toEqual(Array(20).fill(200));
    const ids = rs.map(r => r.json().id);
    expect(new Set(ids).size).toBe(20);
    const lista = await backends[1].loadList('APIH_Hitos');
    expect(lista.filter(x => ids.includes(x.id)).length).toBe(20);
  }, 120_000);

  it('sondeo por cambios: la marca avanza y otra réplica informa solo lo escrito', async () => {
    const pedir = (i: number, url: string) => apps[i].inject({ url, headers: ADM }).then(r => r.json());
    const antes = (await pedir(1, '/api/v1/stamp')).actualizado;
    expect(await pedir(1, '/api/v1/cambios?desde=' + antes)).toEqual({ actualizado: antes, cambios: [] });
    const id = (await cmd(0, 'apih_guardar_hito', { p_datos: { ini, nombre: 'Para el sondeo', fecha: '2026-11-07' } })).json().id;
    const r = await pedir(1, '/api/v1/cambios?desde=' + antes);
    expect(Number(r.actualizado)).toBeGreaterThan(Number(antes));
    expect(r.cambios).toContainEqual(['APIH_Hitos', id]);
  }, 120_000);

  it('la misma operación enviada a dos réplicas se aplica una sola vez', async () => {
    const op = 'integ-' + Date.now(), enviar = (i: number) => apps[i].inject({ method: 'POST', url: '/api/v1/comandos/apih_guardar_hito', headers: { ...ADM, 'x-apih-op': op }, payload: { p_datos: { ini, nombre: 'Una vez', fecha: '2026-11-07' } } });
    const rs = await Promise.all([enviar(0), enviar(1)]);
    expect(rs.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await backends[0].loadList('APIH_Hitos')).filter(x => x.datos.includes('Una vez')).length).toBe(1);
  }, 120_000);

  it('lecturas mientras se escribe: no fallan ni quedan bloqueadas', async () => {
    const escribir = Array.from({ length: 6 }, (_, k) => cmd(k % 2, 'apih_guardar_hito', { p_datos: { ini, nombre: `Mixto ${k}`, fecha: '2026-11-06' } }));
    const leer = Array.from({ length: 12 }, (_, k) => apps[k % 2].inject({ url: '/api/v1/registros?lista=APIH_Hitos', headers: ADM }));
    const rs = await Promise.all([...escribir, ...leer]);
    expect(rs.every(r => r.statusCode === 200)).toBe(true);
  }, 120_000);

  it('un rechazo de negocio no deja la base bloqueada ni escrituras a medias', async () => {
    const antes = (await backends[0].loadList('APIH_Hitos')).length;
    const mal = await cmd(0, 'apih_guardar_hito', { p_datos: { ini, nombre: '', fecha: '2026-11-06' } });
    expect(mal.statusCode).toBe(400);
    const bien = await cmd(1, 'apih_guardar_hito', { p_datos: { ini, nombre: 'Después', fecha: '2026-11-07' } });
    expect(bien.statusCode, bien.body).toBe(200);
    expect((await backends[0].loadList('APIH_Hitos')).length).toBe(antes + 1);
  }, 60_000);

  it('la vía genérica no se salta con mayúsculas ni espacios, las altas no sobrescriben y el esquema está al día', async () => {
    const post = (url: string, payload: any) => apps[0].inject({ method: 'POST', url: '/api/v1/' + url, headers: ADM, payload });
    for (const lista of ['APIH_proyectos', 'APIH_Proyectos ']) {
      expect((await post('registros/lote', { items: [{ lista, id: ini, datos: 'p1.{"titulo":"Falso"}' }] })).statusCode, lista).toBe(403);
      expect((await post('registros/borrar', { lista, ids: [ini] })).statusCode, lista).toBe(403);
    }
    expect((await backends[0].loadRow('APIH_Proyectos', ini))?.datos).toContain('Concurrencia');

    const id = 'Rol-' + Date.now(), poner = (x: string) => post('registros/lote', { items: [{ lista: 'APIH_Roles', id: x, datos: 'p1.{}' }] }).then(r => r.json()[0]);
    expect((await poner(id)).ok).toBe(true);
    expect(await poner(id.toUpperCase())).toMatchObject({ ok: false, status: 409 });
    await post('registros/borrar', { lista: 'APIH_Roles', ids: [id.toUpperCase()] });
    const fila = await backends[0].loadRow('APIH_Roles', id);
    expect(fila?.id).toBe(id);
    await expect(backends[0].commit([{ t: 'put', row: { ...fila!, id: id.toLowerCase() }, nuevo: true }])).rejects.toMatchObject({ code: '23505' });
    await post('registros/borrar', { lista: 'APIH_Roles', ids: [id] });

    await apps[0].inject({ method: 'POST', url: '/api/v1/comandos/apih_contexto', headers: { authorization: 'Bearer dev:integ.ed@aramark.cl:G-ED' }, payload: {} });
    const u = await cmd(0, 'apih_guardar_usuario', { p_email: 'integ.ed@aramark.cl', p_datos: { appRol: 'Colaborador', activo: false } });
    expect(u.statusCode, u.body).toBe(200);
    expect((await backends[1].loadAuditoria(5)).map(a => a.accion)).toContain('usuario: Colaborador (inactivo)');
    expect((await apps[1].inject('/listo')).statusCode).toBe(200);
  }, 120_000);

  it('las vistas de Power BI leen lo guardado', async () => {
    const pool = await new sql.ConnectionPool({ server: SERVER!, database: process.env.SQL_TEST_DB ?? 'apih_ci', user: process.env.SQL_TEST_USER ?? 'sa', password: process.env.SQL_TEST_PASSWORD, options: { encrypt: true, trustServerCertificate: true } }).connect();
    try {
      const una = async (q: string) => (await pool.request().input('i', ini).query(q)).recordset;
      expect((await una('SELECT titulo, fin_plan FROM bi.iniciativas WHERE id = @i'))[0]?.titulo).toBe('Concurrencia');
      expect((await una('SELECT nombre FROM bi.hitos WHERE iniciativa = @i')).length).toBeGreaterThanOrEqual(20);
      for (const v of ['riesgos', 'decisiones', 'cambios', 'auditoria']) await una(`SELECT TOP 1 * FROM bi.${v}`);
    } finally { await pool.close(); }
  }, 60_000);
});
