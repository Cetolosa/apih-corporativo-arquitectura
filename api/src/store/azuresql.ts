/* Almacén Azure SQL. Las escrituras corren en una transacción SERIALIZABLE (V3) y además se serializan con un bloqueo de aplicación (sp_getapplock): vale entre instancias de la API.
   V9: sin esperas largas dentro de la petición. Tiempo máximo por sentencia 15 s, espera del bloqueo 5 s y, ante un error transitorio de Azure SQL,
   a lo más 2 reintentos cortos (250 ms y 750 ms) de la transacción completa; los errores de negocio nunca se reintentan. */
import { porMoneda, type Sumas } from '../domain/finanzas.js';
import sql from 'mssql';
import { ApihError } from '../lib/j.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { terminos, TOPE_BUSQUEDA } from '../domain/palabras.js';
import { textoSinMontos } from '../domain/montos.js';
import { capacidadDe } from '../domain/capacidad.js';
import { norm, type Obj } from '../lib/j.js';
import type { CarteraTenedores, ConsultaTenedores, Audit, Backend, Cambio, ConsultaContadores, ConsultaCapacidad, ConsultaHojaRuta, ConsultaHallazgosRiesgos, ConsultaHallazgosProyectos, HallazgoProyecto, ConsultaHallazgosRoadmap, HallazgoRoadmap, ConsultaHallazgosPmo, HallazgosPmo, HallazgoRiesgo, DatosCapacidad, ConsultaInicio, Tolerancia, DatosResumen, Contadores, ConsultaHitos, ConsultaPortafolio, PaginaPortafolio, ConsultaTablero, PaginaTablero, ConsultaCronograma, PaginaCronograma, ConsultaRoadmap, PaginaRoadmap, ConsultaCalendario, PaginaCalendario, Resumen, ConsultaIniciativas, PaginaIniciativas, PaginaHitos, ConsultaBitacora, PaginaBitacora, ConsultaRiesgos, PaginaRiesgos, ConsultaTramites, PaginaTramites, Meta, Perfil, Row, SesionComo, ClaveFila } from './types.js';

export interface OpcionesSql { servidor: string; base: string; usuario?: string; clave?: string; identidadAdministrada: boolean; clientId?: string; tamanoPool?: number; /** V9: reintentos y esperas (por defecto 2, [250, 750] ms, bloqueo 5000 ms) */ reintentos?: number; esperasMs?: number[]; esperaBloqueoMs?: number; /** solo pruebas con SQL Server de contenedor (certificado autofirmado) */ confiarCertificado?: boolean }
/** número de la última migración que este código necesita; subirlo junto con cada migración nueva de la que dependa la API */
export const ESQUEMA_MINIMO = 36;
const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());
const j = (s: string | null): any => (s ? JSON.parse(s) : []);
/** Errores transitorios de Azure SQL (documentados por Microsoft) y cortes de conexión: se pueden reintentar porque la transacción se revirtió completa. */
const TRANSITORIOS = new Set([1205, 4060, 4221, 10928, 10929, 40143, 40197, 40501, 40540, 40613, 49918, 49919, 49920]);
const CODIGOS_RED = new Set(['ESOCKET', 'ECONNRESET', 'ECONNCLOSED', 'ETIMEOUT', 'ETIMEDOUT']);
export function esTransitorio(e: any): boolean {
  if (!e || (typeof e.status === 'number' && e.status !== 503)) return false;
  if (e.ocupado) return true;
  const n = e.number ?? e.originalError?.info?.number ?? e.originalError?.number;
  return (typeof n === 'number' && TRANSITORIOS.has(n)) || CODIGOS_RED.has(e.code) || CODIGOS_RED.has(e.originalError?.code);
}
const masDias = (f: string, n: number): string => new Date(Date.parse(f + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const textoPublico = (datos: string): string | null => { try { const t = JSON.parse(datos.slice(3))?.texto; return typeof t === 'string' ? textoSinMontos(t) : null; } catch { return null; } };
const dormir = (ms: number) => new Promise(r => setTimeout(r, ms));

/* Columnas de apih.iniciativa_resumen además del id */
const COLS_RESUMEN: Record<keyof Resumen, string> = {
  lista: 'nvarchar(40)', titulo_orden: 'nvarchar(400)', lider: 'nvarchar(200)', tini: 'nvarchar(200)', fase: 'nvarchar(100)', estado: 'nvarchar(40)', rag: 'nvarchar(40)', prioridad: 'nvarchar(40)',
  fase_n: 'int', estado_n: 'int', rag_n: 'int', prio_n: 'int', es_prop: 'bit', hecho: 'bit', avance: 'float', afase: 'float', listos: 'int', total_hitos: 'int', hitos_r: 'float',
  prox_id: 'nvarchar(100)', prox_nombre: 'nvarchar(400)', prox_fecha: 'nvarchar(40)', fc: 'date', sube: 'bit', fin_plan: 'date', inicio: 'nvarchar(40)', fin: 'nvarchar(40)',
  presupuesto: 'float', gastado: 'float', moneda: 'nvarchar(3)', texto: 'nvarchar(max)', beneficio: 'float', cuenta_atraso: 'bit', area: 'nvarchar(400)', cap_ini: 'date', pun_base: 'float', prioritaria: 'bit', atencion: 'nvarchar(200)',
  base_pres: 'float', base_ini: 'date', base_fin: 'date', act: 'date', est_rev: 'date', deps: 'nvarchar(max)', fin_real: 'date', desde: 'date', sin_sponsor: 'bit', sin_bc: 'bit', categoria: 'nvarchar(100)', avance_reg: 'float',
};

/** Todos los resúmenes del guardado en una sola ida: escritos de a uno, cada pedido ocupa dos paquetes y la red suma unos 40 ms por fila. */
async function escribirResumenes(q: sql.Request, resumenes: Map<string, Resumen | null>): Promise<void> {
  const cols = Object.keys(COLS_RESUMEN) as (keyof Resumen)[];
  const filas = [...resumenes].filter(([, r]) => r).map(([id, r]) => ({ id, ...r }));
  await q.input('ids', sql.NVarChar(sql.MAX), JSON.stringify([...resumenes.keys()])).input('filas', sql.NVarChar(sql.MAX), JSON.stringify(filas)).query(`
    DELETE r FROM apih.iniciativa_resumen r WHERE r.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@ids));
    INSERT INTO apih.iniciativa_resumen (id, ${cols.join(', ')})
    SELECT id, ${cols.join(', ')} FROM OPENJSON(@filas) WITH (id nvarchar(100), ${cols.map(c => `${c} ${COLS_RESUMEN[c]}`).join(', ')});
    DELETE FROM apih.resumen_pendiente WHERE id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@ids));`);
}

/** Límite (tolerancia, días) propio de quien lidera. Solo cuentan los distintos del general: sin ninguno es una constante;
 *  con alguno van a una tabla temporal con clave, para no leer el JSON una vez por fila. */
function limite(req: sql.Request, tabla: string, t: Tolerancia, org: string): { preparar: string; de: (col: string) => string } {
  const propios = Object.fromEntries(Object.entries(t.lideres).filter(([, v]) => v !== t.org));
  if (!Object.keys(propios).length) return { preparar: '', de: () => org };
  req.input(tabla, sql.NVarChar(sql.MAX), JSON.stringify(propios));
  return {
    preparar: `CREATE TABLE #${tabla} (k nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL PRIMARY KEY, v float NOT NULL);
      INSERT INTO #${tabla} (k, v) SELECT [key], CONVERT(float, [value]) FROM OPENJSON(@${tabla});`,
    de: col => `ISNULL((SELECT v FROM #${tabla} WHERE k = LOWER(TRIM(${col})) COLLATE Latin1_General_BIN2), ${org})`,
  };
}

/** filtro por persona sobre el código de una iniciativa (parámetro @inis); sin filtro no agrega nada: la consulta queda igual que sin persona */
const yPersona = (id: string, inis?: string[] | null): string => (inis ? ` AND ${id} IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@inis))` : '');

export class AzureSqlBackend implements Backend {
  private pool: sql.ConnectionPool;
  private tx = new AsyncLocalStorage<sql.Transaction>();
  private cola: Promise<unknown> = Promise.resolve();
  private reintentos: number; private esperas: number[]; private esperaBloqueo: number;
  constructor(o: OpcionesSql) {
    this.reintentos = o.reintentos ?? 2; this.esperas = o.esperasMs ?? [250, 750]; this.esperaBloqueo = o.esperaBloqueoMs ?? 5000;
    const cfg: sql.config = {
      server: o.servidor, database: o.base, pool: { max: o.tamanoPool ?? 10, min: 0, idleTimeoutMillis: 30000 },
      options: { appName: 'apih-api', encrypt: true, trustServerCertificate: o.confiarCertificado ?? false, enableArithAbort: true }, requestTimeout: 15000, connectionTimeout: 15000,
      ...(o.identidadAdministrada
        ? { authentication: { type: 'azure-active-directory-default', options: { clientId: o.clientId ?? process.env.AZURE_CLIENT_ID } } as any }
        : { user: o.usuario, password: o.clave }),
    };
    this.pool = new sql.ConnectionPool(cfg);
  }
  private conectado?: Promise<unknown>;
  private async conectar(): Promise<sql.ConnectionPool> { if (!this.conectado) this.conectado = this.pool.connect(); await this.conectado; return this.pool; }
  private async req(): Promise<sql.Request> { const p = await this.conectar(); const t = this.tx.getStore(); return t ? new sql.Request(t) : p.request(); }

  private fila = (r: any): Row => ({ lista: r.lista, id: r.id, datos: r.datos, actualizado: iso(r.actualizado), modificado_por: r.modificado_por ?? null, area: r.area ?? null, propietario: r.propietario ?? null });
  private static COLS = 'lista, id, datos, actualizado, modificado_por, area, propietario';

  async loadList(lista: string): Promise<Row[]> {
    const r = await (await this.req()).input('l', sql.NVarChar(40), lista).query(`SELECT ${AzureSqlBackend.COLS} FROM apih.registros WHERE lista = @l ORDER BY id`);
    return r.recordset.map(this.fila);
  }
  async claves(lista: string): Promise<ClaveFila[]> {
    const r = await (await this.req()).input('l', sql.NVarChar(40), lista).query('SELECT lista, id, area, propietario FROM apih.registros WHERE lista = @l');
    return r.recordset.map((x: any): ClaveFila => ({ lista: x.lista, id: x.id, area: x.area ?? null, propietario: x.propietario ?? null }));
  }
  async loadRow(lista: string, id: string): Promise<Row | null> {
    const r = await (await this.req()).input('l', sql.NVarChar(40), lista).input('i', sql.NVarChar(100), id).query(`SELECT ${AzureSqlBackend.COLS} FROM apih.registros WHERE lista = @l AND id = @i`);
    return r.recordset[0] ? this.fila(r.recordset[0]) : null;
  }
  async porIds(lista: string, ids: string[]): Promise<Row[]> {
    const r = await (await this.req()).input('l', sql.NVarChar(40), lista).input('ids', sql.NVarChar(sql.MAX), JSON.stringify(ids))
      .query(`SELECT ${AzureSqlBackend.COLS} FROM apih.registros WHERE lista = @l AND id IN (SELECT CONVERT(nvarchar(100), value) FROM OPENJSON(@ids))`);
    return r.recordset.map(this.fila);
  }
  async loadAll(): Promise<Row[]> { return (await (await this.req()).query(`SELECT ${AzureSqlBackend.COLS} FROM apih.registros`)).recordset.map(this.fila); }
  async loadPerfiles(): Promise<Perfil[]> {
    const r = await (await this.req()).query('SELECT * FROM apih.perfiles');
    return r.recordset.map((p: any): Perfil => ({ email: p.email, nombre: p.nombre, rol: p.rol, app_rol: p.app_rol, areas: j(p.areas), ve_todo: !!p.ve_todo, ve_montos: !!p.ve_montos, gobierna: !!p.gobierna, activo: !!p.activo, cargo: p.cargo ?? '', capacidad: p.capacidad, proyectos: j(p.proyectos), pendiente: !!p.pendiente, solicitado: p.solicitado ? iso(p.solicitado) : null }));
  }
  async loadSesion(admin: string): Promise<SesionComo | null> {
    const r = await (await this.req()).input('a', sql.NVarChar(200), admin).query('SELECT admin, como, hasta FROM apih.sesion_como WHERE admin = @a');
    const s = r.recordset[0]; return s ? { admin: s.admin, como: s.como, hasta: iso(s.hasta) } : null;
  }
  async loadMeta(): Promise<Meta> {
    // en secuencia: dentro de la transacción exclusiva todo comparte una sola conexión
    const c = await (await this.req()).query('SELECT clave FROM apih.claves_monto ORDER BY clave');
    const f = await (await this.req()).query('SELECT lista, campo FROM apih.campos_permitidos');
    const d = await (await this.req()).query('SELECT dominio FROM apih.dominios ORDER BY dominio');
    const campos: Record<string, string[]> = {};
    for (const x of f.recordset) (campos[x.lista] ??= []).push(x.campo);
    return { claves_monto: c.recordset.map((x: any) => x.clave), campos, dominios: d.recordset.map((x: any) => x.dominio) };
  }
  async loadAuditoria(limit: number): Promise<Audit[]> {
    const r = await (await this.req()).input('n', sql.Int, limit).query('SELECT TOP (@n) n, ts, email, accion, lista, id_registro, area, toco_montos, campos FROM apih.auditoria ORDER BY n DESC');
    return r.recordset.map((a: any): Audit => ({ n: Number(a.n), ts: iso(a.ts), email: a.email, accion: a.accion, lista: a.lista, id_registro: a.id_registro, area: a.area, toco_montos: !!a.toco_montos, campos: a.campos ? JSON.parse(a.campos) : null }));
  }
  async marca(): Promise<number> {
    const r = await (await this.req()).query('SELECT TOP (1) n FROM apih.auditoria ORDER BY n DESC');
    return Number(r.recordset[0]?.n ?? 0);
  }
  /** escrituras hechas fuera de la API (V033) */
  async externos(): Promise<number> {
    const r = await (await this.req()).query('SELECT v FROM apih.externos');
    return Number(r.recordset[0]?.v ?? 0);
  }
  async auditoriaDesde(desde: number, max: number): Promise<Pick<Audit, 'accion' | 'lista' | 'id_registro' | 'area' | 'campos'>[]> {
    const r = await (await this.req()).input('d', sql.BigInt, desde).input('m', sql.Int, max).query('SELECT TOP (@m) accion, lista, id_registro, area, campos FROM apih.auditoria WHERE n > @d ORDER BY n');
    return r.recordset.map((a: any) => ({ accion: a.accion, lista: a.lista, id_registro: a.id_registro, area: a.area, campos: a.campos ? JSON.parse(a.campos) : null }));
  }
  async hijas(lista: string, ini: string): Promise<Row[] | null> {
    if (['APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos'].includes(lista)) {
      const t = await (await this.req()).input('i', sql.NVarChar(100), ini).input('l', sql.NVarChar(40), lista).query(`SELECT ${AzureSqlBackend.COLS.split(', ').map(c => 'r.' + c).join(', ')}
        FROM apih.tramites h JOIN apih.registros r ON r.lista = @l AND r.id = h.reg COLLATE DATABASE_DEFAULT WHERE h.ini = @i AND h.origen = @l`);
      return t.recordset.map(this.fila);
    }
    const tabla = lista === 'APIH_Hitos' ? 'apih.hitos' : lista === 'APIH_Riesgos' ? 'apih.riesgos' : lista === 'APIH_Bitacora' ? 'apih.bitacora' : null;
    if (!tabla) return null;
    const r = await (await this.req()).input('i', sql.NVarChar(100), ini).input('l', sql.NVarChar(40), lista).query(`SELECT ${AzureSqlBackend.COLS.split(', ').map(c => 'r.' + c).join(', ')}
      FROM ${tabla} h JOIN apih.registros r ON r.lista = @l AND r.id = h.id COLLATE DATABASE_DEFAULT WHERE h.ini = @i`);
    return r.recordset.map(this.fila);
  }
  async hijasVarias(lista: string, inis: string[]): Promise<Row[] | null> {
    const tramite = ['APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos'].includes(lista);
    const tabla = tramite ? 'apih.tramites' : lista === 'APIH_Hitos' ? 'apih.hitos' : lista === 'APIH_Riesgos' ? 'apih.riesgos' : lista === 'APIH_Bitacora' ? 'apih.bitacora' : null;
    if (!tabla) return null;
    const r = await (await this.req()).input('ids', sql.NVarChar(sql.MAX), JSON.stringify(inis)).input('l', sql.NVarChar(40), lista).query(`SELECT ${AzureSqlBackend.COLS.split(', ').map(c => 'r.' + c).join(', ')}
      FROM ${tabla} h JOIN apih.registros r ON r.lista = @l AND r.id = h.${tramite ? 'reg' : 'id'} COLLATE DATABASE_DEFAULT
      WHERE h.ini IN (SELECT CONVERT(nvarchar(100), value) COLLATE Latin1_General_BIN2 FROM OPENJSON(@ids))${tramite ? ' AND h.origen = @l' : ''}`);
    return r.recordset.map(this.fila);
  }
  async maxNum(lista: string, pre: string): Promise<number | null> {
    if (['APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos'].includes(lista)) {
      const t = await (await this.req()).input('p', sql.NVarChar(100), pre).input('l', sql.NVarChar(40), lista).query('SELECT MAX(consec) AS num FROM apih.tramites WHERE origen = @l AND pre = @p');
      return Number(t.recordset[0]?.num ?? 0);
    }
    const tabla = lista === 'APIH_Hitos' ? 'apih.hitos' : lista === 'APIH_Riesgos' ? 'apih.riesgos' : null;
    if (!tabla) return null;
    const r = await (await this.req()).input('p', sql.NVarChar(100), pre).query(`SELECT MAX(num) AS num FROM ${tabla} WHERE pre = @p`);
    return Number(r.recordset[0]?.num ?? 0);
  }
  /** Página y totales de hitos desde las tablas indexadas (V010). Los permisos se resuelven dentro de la consulta. */
  async resumenPendiente(n: number, fases: string): Promise<string[]> {
    const r = await (await this.req()).input('f', sql.NVarChar(sql.MAX), fases).input('n', sql.Int, n).query(`
      IF NOT EXISTS (SELECT 1 FROM apih.resumen_config WHERE fases = @f)
      BEGIN
        IF EXISTS (SELECT 1 FROM apih.resumen_config)
          INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
        DELETE FROM apih.resumen_config; INSERT INTO apih.resumen_config (fases) VALUES (@f);
      END
      SELECT TOP (@n) id FROM apih.resumen_pendiente ORDER BY id`);
    return r.recordset.map((x: any) => x.id);
  }

  async tenedoresPendientes(n: number): Promise<string[]> {
    const r = await (await this.req()).input('n', sql.Int, n).query('SELECT TOP (@n) id FROM apih.tenedores_pendiente ORDER BY id');
    return r.recordset.map((x: any) => x.id);
  }

  async tenedoresNuevoDia(hoy: string): Promise<void> {
    await (await this.req()).input('h', sql.Date, hoy).query(`
      DELETE t FROM apih.tenedores t WHERE NOT EXISTS (SELECT 1 FROM apih.registros r WHERE r.lista = N'APIH_Proyectos' AND r.id = t.id COLLATE DATABASE_DEFAULT);
      INSERT INTO apih.tenedores_pendiente (id) SELECT r.id FROM apih.registros r WHERE r.lista = N'APIH_Proyectos'
        AND NOT EXISTS (SELECT 1 FROM apih.tenedores_pendiente p WHERE p.id = r.id COLLATE Latin1_General_BIN2);
      UPDATE apih.tenedores_estado SET listo = CASE WHEN hoy IS NULL THEN NULL ELSE listo END, hoy = @h;`);
  }

  async tenedoresListo(hoy: string): Promise<void> {
    await (await this.req()).input('h', sql.Date, hoy).query('UPDATE apih.tenedores_estado SET listo = @h WHERE hoy = @h');
  }

  async tenedoresCartera(c: ConsultaTenedores): Promise<CarteraTenedores | null> {
    const vale = await (await this.req()).input('h', sql.Date, c.hoy).query(`SELECT 1 AS v FROM apih.tenedores_estado WHERE hoy IS NOT NULL
      AND (listo = DATEADD(day, -1, @h) OR (hoy = @h AND NOT EXISTS (SELECT 1 FROM apih.tenedores_pendiente)))`);   // hasta que termine la tarea de hoy vale la de ayer
    if (!vale.recordset.length) return null;
    const ve: string[] = [];
    if (!c.alcance.todo) ve.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    const delArea = c.area ? ['EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = t.id AND g.area = @area)'] : [];
    const desde = (w: string[]): string => `FROM apih.tenedores t ${c.alcance.todo ? '' : 'JOIN apih.iniciativas i ON i.id = t.id '}${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const pedir = async (): Promise<sql.Request> => (await this.req()).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('area', sql.NVarChar(200), c.area);
    const semanas = [...Array(8).keys()];
    const s = (await (await pedir()).query(`SELECT COUNT_BIG(*) AS n, SUM(CAST(t.con AS bigint)) AS con, SUM(CAST(t.sin AS bigint)) AS sin, SUM(CAST(t.lleno AS int)) AS llenas,
      SUM(CASE WHEN t.sin > 0 THEN 1 ELSE 0 END) AS faltan, ${semanas.map(k => `SUM(CAST(t.h_on${k} AS bigint)) AS on${k}, SUM(CAST(t.h_off${k} AS bigint)) AS off${k}`).join(', ')}
      ${desde([...ve, ...delArea])} OPTION (RECOMPILE)`)).recordset[0];
    const ayuda = (await (await pedir()).query(`SELECT TOP (4) t.id ${desde([...ve, ...delArea, 't.sin > 0'])} ORDER BY t.sin DESC, t.id OPTION (RECOMPILE)`)).recordset;
    const total = (await (await pedir()).query(`SELECT SUM(CAST(t.con AS bigint)) AS con, SUM(CAST(t.sin AS bigint)) AS sin ${desde(ve)} OPTION (RECOMPILE)`)).recordset[0];
    const v = (x: unknown): number => Number(x ?? 0);
    return { n: v(s.n), on: v(s.con), off: v(s.sin), llenas: v(s.llenas), serie: semanas.map(k => [v(s[`on${k}`]), v(s[`off${k}`])] as [number, number]),
      ayuda: { ids: ayuda.map((x: any) => x.id), total: v(s.faltan) }, total: { on: v(total.con), off: v(total.sin) } };
  }

  /** JSON [{lider, c}] de quienes tienen máximo propio; el nombre se resuelve con la misma función que el cálculo de referencia */
  private async capsPorLider(capPers: Obj | undefined, general: number): Promise<string> {
    const nombres = Object.keys(capPers ?? {});
    if (!nombres.length) return '[]';
    const r = (await (await this.req()).input('n', sql.NVarChar(sql.MAX), JSON.stringify(nombres.map(norm)))
      .query('SELECT DISTINCT r.lider FROM apih.iniciativa_resumen r WHERE LTRIM(RTRIM(r.lider)) COLLATE Latin1_General_CI_AI IN (SELECT value COLLATE Latin1_General_CI_AI FROM OPENJSON(@n))')).recordset;
    return JSON.stringify(r.map((x: any) => ({ lider: x.lider as string, c: capacidadDe(x.lider, capPers!, general) })));
  }

  async portafolioPagina(c: ConsultaPortafolio): Promise<PaginaPortafolio | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    // fin proyectado: si la iniciativa sigue viva no puede quedar antes de hoy
    const desv = 'ISNULL(CASE WHEN DATEDIFF(day, r.fin_plan, CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < @hoy) THEN @hoy ELSE r.fc END) > 0 THEN DATEDIFF(day, r.fin_plan, CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < @hoy) THEN @hoy ELSE r.fc END) END, 0)';
    const COL: Record<string, string> = { id: 'r.id', titulo: 'r.titulo_orden', lider: 'r.lider', fase: 'r.fase_n', estado: 'r.estado_n', rag: 'r.rag_n', prioridad: 'r.prio_n', avance: 'r.avance', afase: 'r.afase',
      desv, hitosn: 'r.hitos_r', inicioPlan: 'r.inicio', finPlan: 'r.fin', presupuesto: c.veMontos ? 'r.presupuesto' : 'CAST(0 AS float)',
      // días en fase y puntaje: la misma cuenta que Capacidad (quien ya lleva proyectos suma menos; el retorno solo para quien ve montos)
      dfase: 'DATEDIFF(day, ISNULL(r.desde, @hoy), @hoy)', score: `CASE WHEN r.es_prop = 0 OR r.pun_base IS NULL THEN 0 ELSE FLOOR((r.pun_base
        + CASE WHEN @montos = 1 AND r.presupuesto > 0 THEN CASE WHEN (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 < 0 THEN 0 WHEN (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 > 1 THEN 1 ELSE (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 END * 75 ELSE 0 END
        + CASE WHEN r.lider = N'' THEN 0 ELSE CASE WHEN 1 - ISNULL(l.n, 0) / ISNULL(k.c, @cap) < 0 THEN 0 ELSE 1 - ISNULL(l.n, 0) / ISNULL(k.c, @cap) END * 50 END) / 5.0 + 0.5) END` };
    const col = COL[c.orden] ?? 'r.id', sentido = c.dir === -1 ? 'DESC' : 'ASC', mas = c.dir === -1 ? '<' : '>';
    // agrupada: primero el grupo (ascendente, por código de carácter como la pantalla) y dentro el orden pedido
    const g = c.grupo ? `r.${c.grupo} COLLATE Latin1_General_BIN2` : '';
    const universo = ['1 = 1'];
    const conIni = !c.alcance.todo;
    if (!c.alcance.todo) universo.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    const ve = universo.slice(1);   // lo visible para el perfil, sin los filtros de pantalla
    if (c.area) universo.push('EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = r.id AND g.area = @area)');
    if (c.inis) universo.push('r.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@inis))');
    const tabla = [...universo];
    if (c.tipo) tabla.push(`r.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    for (const [v, k] of [[c.fase, 'fase'], [c.estado, 'estado'], [c.rag, 'rag'], [c.tini, 'tini'], [c.prio, 'prioridad'], [c.resp, 'lider']]) if (v) tabla.push(`r.${k} = @f_${k}`);
    if (c.hideDone) tabla.push('r.hecho = 0');
    const busca = terminos(c.q);
    for (const k of busca.keys()) tabla.push(`r.id IN (SELECT w.id FROM apih.resumen_palabras w WHERE w.palabra LIKE @q${k})`);
    const desde = `FROM apih.iniciativa_resumen r ${conIni ? 'JOIN apih.iniciativas i ON i.id = r.id ' : ''}WHERE `;
    // el puntaje necesita cuántos proyectos lleva cada líder, entre todo lo visible
    const cargas = c.orden !== 'score' ? '' : `LEFT JOIN (SELECT r.lider, COUNT_BIG(*) AS n ${desde}${[...ve, "r.es_prop = 0 AND r.lider <> N'' AND r.estado NOT IN (N'', N'Finalizado', N'Cancelado', N'Stand By')"].join(' AND ')} GROUP BY r.lider) l ON l.lider = r.lider LEFT JOIN OPENJSON(@caps) WITH (lider nvarchar(200), c float) k ON k.lider COLLATE DATABASE_DEFAULT = r.lider COLLATE DATABASE_DEFAULT `;
    const desdeFilas = desde.replace(/WHERE $/, `${cargas}WHERE `);
    const caps = await this.capsPorLider(c.capPers, c.cap);
    const pedir = async (): Promise<sql.Request> => {
      const q = busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%'), await this.req())
        .input('hoy', sql.Date, c.hoy).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? [])).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
        .input('area', sql.NVarChar(200), c.area).input('f_fase', sql.NVarChar(100), c.fase).input('f_estado', sql.NVarChar(40), c.estado).input('f_rag', sql.NVarChar(40), c.rag)
        .input('f_tini', sql.NVarChar(200), c.tini).input('f_prioridad', sql.NVarChar(40), c.prio).input('f_lider', sql.NVarChar(200), c.resp).input('n', sql.Int, c.limite + 1)
        .input('cap', sql.Float, c.cap).input('caps', sql.NVarChar(sql.MAX), caps).input('montos', sql.Bit, c.veMontos);
      if (c.cursor) q.input('cv', typeof c.cursor[0] === 'number' ? sql.Float : sql.NVarChar(400), c.cursor[0]).input('ci', sql.NVarChar(100), c.cursor[1]).input('cg', sql.NVarChar(400), c.cursor[2] ?? '');
      return q;
    };
    // sin permiso de montos el presupuesto es una constante, que SQL Server no admite en ORDER BY: ahí queda el orden por id
    const porId = c.orden === 'id' ? `${col} ${sentido}` : c.orden === 'presupuesto' && !c.veMontos ? 'r.id' : `${col} ${sentido}, r.id`;
    // en secuencia: dentro de una transacción todo comparte una sola conexión
    const despues = !c.cursor ? [] : [c.orden === 'id' ? `r.id ${mas} @ci` : `(${col} ${mas} @cv OR (${col} = @cv AND r.id > @ci))`];
    const tras = g && despues.length ? [`(${g} > @cg OR (${g} = @cg AND ${despues[0]}))`] : despues;
    const filas = (await (await pedir()).query(`SELECT e.*, x.datos FROM (
        SELECT TOP (@n) r.id, r.lista, r.avance, r.afase, ${desv} AS desv, r.listos, r.total_hitos, r.prox_id, r.prox_nombre, r.prox_fecha, ${col} AS v, ${g || "N''"} AS grupo ${desdeFilas}${[...tabla, ...tras].join(' AND ')}
        ORDER BY ${g ? g + ', ' : ''}${porId}) e
      JOIN apih.registros x ON x.lista = e.lista COLLATE DATABASE_DEFAULT AND x.id = e.id COLLATE DATABASE_DEFAULT
      ORDER BY ${g ? 'e.grupo COLLATE Latin1_General_BIN2, ' : ''}e.v ${sentido}, e.id OPTION (RECOMPILE)`)).recordset;
    // cabeceras: sobre todas las filas filtradas, no solo las de la página
    const porGrupo = !g ? [] : (await (await pedir()).query(`SELECT ${g} AS g, r.moneda, COUNT_BIG(*) AS n, SUM(r.presupuesto) AS p, SUM(r.avance_reg) AS av ${desde}${tabla.join(' AND ')} GROUP BY ${g}, r.moneda OPTION (RECOMPILE)`)).recordset;
    const grupos = new Map<string, { g: string; n: number; presupuesto: Record<string, number>; suma: number }>();
    for (const x of porGrupo) {
      const a = grupos.get(x.g) ?? { g: x.g as string, n: 0, presupuesto: {} as Record<string, number>, suma: 0 };
      a.n += Number(x.n); a.suma += Number(x.av); if (c.veMontos && x.p) a.presupuesto[x.moneda] = Number(x.p);
      grupos.set(x.g, a);
    }
    const tipos = (await (await pedir()).query(`SELECT r.es_prop AS p, COUNT_BIG(*) AS n ${desde}${universo.join(' AND ')} GROUP BY r.es_prop OPTION (RECOMPILE)`)).recordset;
    const responsables = (await (await pedir()).query(`SELECT DISTINCT r.lider AS l ${desde}${[...universo, "r.lider <> N''"].join(' AND ')} ORDER BY r.lider OPTION (RECOMPILE)`)).recordset.map((x: any) => x.l as string);
    const sumas = (await (await pedir()).query(`SELECT r.moneda, COUNT_BIG(*) AS n, SUM(r.presupuesto) AS p, SUM(CASE WHEN r.es_prop = 0 THEN r.gastado ELSE 0 END) AS g,
      SUM(r.beneficio) AS b, SUM(CASE WHEN r.es_prop = 0 THEN 1 ELSE 0 END) AS np, SUM(CASE WHEN r.es_prop = 0 THEN r.avance ELSE 0 END) AS av,
      SUM(CASE WHEN r.es_prop = 0 AND r.estado <> N'Cancelado' AND r.presupuesto > 0 THEN r.presupuesto ELSE 0 END) AS cp, SUM(CASE WHEN r.es_prop = 0 AND r.estado <> N'Cancelado' AND r.presupuesto > 0 THEN r.gastado ELSE 0 END) AS cg, SUM(CASE WHEN r.es_prop = 0 AND r.estado <> N'Cancelado' AND r.presupuesto > 0 THEN r.beneficio ELSE 0 END) AS cb ${desde}${tabla.join(' AND ')} GROUP BY r.moneda OPTION (RECOMPILE)`)).recordset;
    // atrasados: la desviación depende del día y la tolerancia de quien lidera
    const atrasados = (await (await pedir()).input('org', sql.Float, c.tolerancia.org).input('tol', sql.NVarChar(sql.MAX), JSON.stringify(c.tolerancia.lideres)).query(
      `SELECT COUNT_BIG(*) AS n ${desde.replace(/WHERE $/, "LEFT JOIN OPENJSON(@tol) t ON t.[key] COLLATE DATABASE_DEFAULT = LOWER(LTRIM(RTRIM(r.lider))) COLLATE DATABASE_DEFAULT WHERE ")}${[...tabla, 'r.es_prop = 0', 'r.cuenta_atraso = 1', `${desv} > ISNULL(CAST(t.value AS float), @org)`].join(' AND ')} OPTION (RECOMPILE)`)).recordset[0].n;
    const n = (k: 'np' | 'av'): number => sumas.reduce((s: number, x: any) => s + Number(x[k]), 0);
    const por = (k: 'p' | 'g' | 'b'): Record<string, number> => Object.fromEntries(c.veMontos ? sumas.filter((x: any) => x[k]).map((x: any) => [x.moneda, Number(x[k])]) : []);
    const deTipo = (p: boolean): number => Number(tipos.find((x: any) => !!x.p === p)?.n ?? 0);
    return {
      filas, total: sumas.reduce((s: number, x: any) => s + Number(x.n), 0),
      ...(g ? { grupos: [...grupos.values()].sort((a, b) => (a.g < b.g ? -1 : 1)).map(({ suma, ...a }) => ({ ...a, avance: suma / a.n })) } : {}),
      universo: { proyectos: deTipo(false), propuestas: deTipo(true), responsables }, totales: {
        presupuesto: por('p'), gastado: por('g'), beneficio: por('b'),
        avance: n('np') ? Math.round(n('av') / n('np') * 100) / 100 : 0, atrasados: Number(atrasados),
        fin: c.veMontos ? porMoneda(Object.fromEntries(sumas.map((x: any) => [x.moneda, { p: Number(x.cp), g: Number(x.cg), b: Number(x.cb) }]))) : {},
      },
    };
  }

  /** Tablero por fase desde el resumen: cada columna lee solo sus primeras tarjetas por el índice (fase, id). */
  async tableroPagina(c: ConsultaTablero): Promise<PaginaTablero | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const w = ["r.estado <> N'Stand By'"], busca = terminos(c.q);
    if (!c.alcance.todo) w.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    if (c.inis) w.push('r.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@inis))');
    if (c.area) w.push('EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = r.id AND g.area = @area)');
    if (c.tipo) w.push(`r.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    if (c.resp) w.push('r.lider = @lider');
    if (c.hideDone) w.push('r.hecho = 0');
    for (const k of busca.keys()) w.push(`r.id IN (SELECT w.id FROM apih.resumen_palabras w WHERE w.palabra LIKE @q${k})`);
    const desde = `FROM apih.iniciativa_resumen r ${c.alcance.todo ? '' : 'JOIN apih.iniciativas i ON i.id = r.id '}WHERE ${w.join(' AND ')}`;
    const pedir = async (): Promise<sql.Request> => busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%'), await this.req())
      .input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? [])).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
      .input('area', sql.NVarChar(200), c.area).input('lider', sql.NVarChar(200), c.resp);
    const grupos = (await (await pedir()).query(`SELECT r.fase_n, COUNT_BIG(*) AS total, SUM(CASE WHEN r.es_prop = 1 THEN 1 ELSE 0 END) AS propuestas, AVG(r.afase) AS afase ${desde} GROUP BY r.fase_n OPTION (RECOMPILE)`)).recordset
      .map((x: any) => ({ fase_n: Number(x.fase_n), total: Number(x.total), propuestas: Number(x.propuestas), afase: Number(x.afase) }));
    const filas = (await (await pedir()).input('lim', sql.NVarChar(sql.MAX), JSON.stringify(c.limites)).query(`SELECT e.id, x.datos FROM OPENJSON(@lim) n
      CROSS APPLY (SELECT TOP (CAST(n.value AS int)) r.id, r.lista, r.fase_n ${desde} AND r.fase_n = CAST(n.[key] AS int) ORDER BY r.id) e
      JOIN apih.registros x ON x.lista = e.lista COLLATE DATABASE_DEFAULT AND x.id = e.id COLLATE DATABASE_DEFAULT
      ORDER BY e.fase_n, e.id OPTION (RECOMPILE)`)).recordset;
    return { grupos, filas };
  }

  /** Cronograma desde el resumen: cursor por (grupo, inicio, id) */
  async cronogramaPagina(c: ConsultaCronograma): Promise<PaginaCronograma | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const w = ["r.estado <> N'Stand By'", "r.estado <> N'Cancelado'", "r.inicio <> N''", "r.fin <> N''"], busca = terminos(c.q);
    if (!c.alcance.todo) w.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    if (c.inis) w.push('r.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@inis))');
    if (c.area) w.push('EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = r.id AND g.area = @area)');
    if (c.tipo) w.push(`r.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    if (c.enFases) w.push('r.fase IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@enf))');
    if (c.fases === 'act' || c.fases === 'live') w.push('r.hecho = 0');
    for (const k of busca.keys()) w.push(`r.id IN (SELECT w.id FROM apih.resumen_palabras w WHERE w.palabra LIKE @q${k})`);
    const g = c.grupo === 'area' ? 'r.area' : c.grupo === 'fase' ? 'r.fase_n' : '';
    const desde = `FROM apih.iniciativa_resumen r ${c.alcance.todo ? '' : 'JOIN apih.iniciativas i ON i.id = r.id '}WHERE ${w.join(' AND ')}`;
    const pedir = async (): Promise<sql.Request> => {
      const q = busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%'), await this.req())
        .input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? [])).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
        .input('area', sql.NVarChar(200), c.area).input('enf', sql.NVarChar(sql.MAX), JSON.stringify(c.enFases ?? [])).input('n', sql.Int, c.limite + 1);
      if (c.cursor) q.input('cg', typeof c.cursor[0] === 'number' ? sql.Int : sql.NVarChar(400), c.cursor[0]).input('ci', sql.NVarChar(40), c.cursor[1]).input('cid', sql.NVarChar(100), c.cursor[2]);
      return q;
    };
    const tras = '(r.inicio > @ci OR (r.inicio = @ci AND r.id > @cid))';
    const despues = !c.cursor ? '' : g ? ` AND (${g} > @cg OR (${g} = @cg AND ${tras}))` : ` AND ${tras}`;
    const orden = `${g ? g + ', ' : ''}r.inicio, r.id`;
    const filas = (await (await pedir()).query(`SELECT e.id, e.grupo, e.inicio, x.datos FROM (
        SELECT TOP (@n) r.id, r.lista, ${g || "N''"} AS grupo, r.inicio ${desde}${despues} ORDER BY ${orden}) e
      JOIN apih.registros x ON x.lista = e.lista COLLATE DATABASE_DEFAULT AND x.id = e.id COLLATE DATABASE_DEFAULT
      ORDER BY e.grupo, e.inicio, e.id OPTION (RECOMPILE)`)).recordset;
    const total = (await (await pedir()).query(`SELECT COUNT_BIG(*) AS n ${desde} OPTION (RECOMPILE)`)).recordset[0].n;
    return { filas, total: Number(total) };
  }

  /** Roadmap desde el resumen: la página es de entregas dentro de la ventana; carriles y trimestres se agregan en la base */
  async roadmapPagina(c: ConsultaRoadmap): Promise<PaginaRoadmap | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const w = ["r.estado <> N'Stand By'", "r.estado <> N'Cancelado'"], busca = terminos(c.q);
    if (!c.alcance.todo) w.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    if (c.inis) w.push('r.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@inis))');
    if (c.area) w.push('EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = r.id AND g.area = @area)');
    if (c.tipo) w.push(`r.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    if (c.hideDone) w.push('r.hecho = 0');
    for (const k of busca.keys()) w.push(`r.id IN (SELECT w.id FROM apih.resumen_palabras w WHERE w.palabra LIKE @q${k})`);
    const col = c.carril === 'area' ? 'r.area' : c.carril === 'lider' ? 'r.lider' : c.carril === 'fase' ? 'r.fase' : '';
    const carril = col ? `${col} COLLATE Latin1_General_100_BIN2` : "N''";
    // fin proyectado: si la iniciativa sigue viva no puede quedar antes de hoy
    const fin = "ISNULL(CONVERT(nvarchar(10), CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < @hoy) THEN @hoy ELSE r.fc END, 23), N'')";
    const base = `SELECT r.id, r.lista, ${carril} AS carril, ${fin} AS fin, r.presupuesto, r.moneda FROM apih.iniciativa_resumen r ${c.alcance.todo ? '' : 'JOIN apih.iniciativas i ON i.id = r.id '}WHERE ${w.join(' AND ')}`;
    const pedir = async (): Promise<sql.Request> => {
      const q = busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%'), await this.req())
        .input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? [])).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
        .input('area', sql.NVarChar(200), c.area).input('hoy', sql.NVarChar(10), c.hoy).input('n', sql.Int, c.limite + 1);
      c.cortes.forEach((v, k) => q.input(`c${k}`, sql.NVarChar(10), v));
      if (c.cursor) q.input('cl', sql.NVarChar(400), c.cursor[0]).input('cf', sql.NVarChar(10), c.cursor[1]).input('cid', sql.NVarChar(100), c.cursor[2]);
      return q;
    };
    const despues = c.cursor ? ' AND (e.carril > @cl OR (e.carril = @cl AND (e.fin > @cf OR (e.fin = @cf AND e.id > @cid))))' : '';
    const filas = (await (await pedir()).query(`SELECT e.id, e.carril, e.fin, x.datos FROM (
        SELECT TOP (@n) e.id, e.lista, e.carril, e.fin FROM (${base}) e WHERE e.fin >= @c0 AND e.fin < @c4${despues} ORDER BY e.carril, e.fin, e.id) e
      JOIN apih.registros x ON x.lista = e.lista COLLATE DATABASE_DEFAULT AND x.id = e.id COLLATE DATABASE_DEFAULT
      ORDER BY e.carril, e.fin, e.id OPTION (RECOMPILE)`)).recordset;
    const grupos = (await (await pedir()).query(`SELECT e.carril, e.moneda, COUNT_BIG(*) AS n, SUM(e.presupuesto) AS p,
        SUM(CASE WHEN e.fin <> N'' AND e.fin < @c0 THEN 1 ELSE 0 END) AS antes, SUM(CASE WHEN e.fin >= @c4 THEN 1 ELSE 0 END) AS despues,
        SUM(CASE WHEN e.fin >= @c0 AND e.fin < @c1 THEN 1 ELSE 0 END) AS q0, SUM(CASE WHEN e.fin >= @c1 AND e.fin < @c2 THEN 1 ELSE 0 END) AS q1,
        SUM(CASE WHEN e.fin >= @c2 AND e.fin < @c3 THEN 1 ELSE 0 END) AS q2, SUM(CASE WHEN e.fin >= @c3 AND e.fin < @c4 THEN 1 ELSE 0 END) AS q3
      FROM (${base}) e GROUP BY e.carril, e.moneda OPTION (RECOMPILE)`)).recordset;
    const carriles = new Map<string, { carril: string; n: number; presupuesto: Record<string, number> }>(), entregas = [0, 0, 0, 0];
    let antes = 0, tarde = 0;
    for (const g of grupos) {
      const x = carriles.get(g.carril) ?? { carril: String(g.carril), n: 0, presupuesto: {} as Record<string, number> };
      x.n += Number(g.n);
      if (c.veMontos && Number(g.p)) x.presupuesto[g.moneda] = (x.presupuesto[g.moneda] ?? 0) + Number(g.p);
      carriles.set(g.carril, x);
      antes += Number(g.antes); tarde += Number(g.despues);
      entregas.forEach((_, k) => { entregas[k] += Number(g[`q${k}`]); });
    }
    return { filas, total: entregas.reduce((a, b) => a + b, 0), carriles: [...carriles.values()], entregas, antes, despues: tarde };
  }

  /** Calendario: cada origen aporta claves (fecha, origen, código) desde su índice por fecha; los registros se leen solo para lo que se entrega */
  async calendarioPagina(c: ConsultaCalendario): Promise<PaginaCalendario | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos;
    const veIni = c.alcance.todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    // la misma regla que las pantallas de decisiones, compromisos y riesgos
    const permiso = c.alcance.todo ? '1 = 1' : porFicha ? `h.ficha IN (SELECT N'' COLLATE Latin1_General_BIN2 UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `(h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    const valida = (x: string) => `TRY_CONVERT(date, LEFT(${x}, 10), 23) IS NOT NULL`;
    const txt = (x: string) => `CAST(${x} AS nvarchar(100)) ${bin}`;
    // con persona, `p` marca lo suyo; los hitos ajenos y las entregas de otras iniciativas no entran ni en el universo
    const soloSi = (x: string) => (c.persona ? ` AND ${x}` : '');
    const esSuyo = (quien: string) => (c.persona ? `CASE WHEN ${quien} <> N'' THEN CASE WHEN ${quien} = @persona ${bin} THEN 1 ELSE 0 END WHEN h.ini IN (SELECT value ${bin} FROM OPENJSON(@inis)) THEN 1 ELSE 0 END` : '1');
    const fuentes = (rango: boolean): string => {
      const partes: string[] = [];
      const entre = (x: string) => (rango ? ` AND ${x} >= @desde AND ${x} < @tope` : '');
      if (c.tipos.includes('Hito')) partes.push(`SELECT LEFT(h.fecha, 10) ${bin} AS f, 0 AS o, ${txt('h.id')} AS id, ${txt('h.ini')} AS ini, ${txt('h.id')} AS reg, ${txt("N''")} AS col, 0 AS pos, ${txt("N'APIH_Hitos'")} AS lista, 1 AS p
        FROM apih.hitos h JOIN apih.iniciativas i ON i.id = h.ini WHERE h.completado IN (0, 1) AND ${valida('h.fecha')}${entre('h.fecha')} AND i.estado <> N'Stand By' AND ${veIni}${soloSi(`(h.resp = @persona ${bin} OR (h.resp = N'' AND i.lider ${bin} = @persona))`)}`);
      if (c.tipos.includes('Entrega')) {
        const fin = 'CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < CAST(@hoy AS date)) THEN CAST(@hoy AS date) ELSE r.fc END';
        const porFecha = rango ? ` AND ((r.fc >= CAST(@desde AS date) AND r.fc <= CAST(@hasta AS date)) OR (@hoy BETWEEN @desde AND @hasta AND r.sube = 1 AND (r.fc IS NULL OR r.fc < CAST(@hoy AS date))))` : '';
        partes.push(`SELECT CONVERT(nvarchar(10), ${fin}, 23) ${bin}, 1, ${txt('r.id')}, ${txt('r.id')}, ${txt('r.id')}, ${txt("N''")}, 0, ${txt('r.lista')}, ${c.persona ? `CASE WHEN r.lider ${bin} = @persona THEN 1 ELSE 0 END` : '1'}
        FROM apih.iniciativa_resumen r JOIN apih.iniciativas i ON i.id = r.id WHERE r.hecho = 0 AND r.fase IN (SELECT value ${bin} FROM OPENJSON(@entregan))${porFecha} AND (${fin}) IS NOT NULL${rango ? ` AND (${fin}) BETWEEN CAST(@desde AS date) AND CAST(@hasta AS date)` : ''} AND ${veIni}${soloSi(`r.id IN (SELECT value ${bin} FROM OPENJSON(@inis))`)}`);
      }
      if (c.tipos.includes('Vencimiento')) {
        const clave = rango ? " AND h.clave >= CONCAT(N'0|', @desde) AND h.clave < CONCAT(N'0|', @tope)" : " AND h.clave < N'1|'";
        partes.push(`SELECT LEFT(h.fecha, 10) ${bin}, 2, ${txt('h.id')}, ${txt('h.ini')}, ${txt('h.reg')}, ${txt("N''")}, 0, ${txt('h.origen')}, ${esSuyo('h.persona')}
        FROM apih.tramites h WHERE h.clase = N'dec' AND h.estado = N'Pendiente' AND h.sb = 0${clave} AND ${valida('h.fecha')} AND ${permiso}`);
        partes.push(`SELECT v.fecha ${bin}, 3, ${txt('h.id')}, ${txt('h.ini')}, ${txt('h.id')}, ${txt("N''")}, 0, ${txt("N'APIH_Riesgos'")}, ${esSuyo('h.dueno')}
        FROM apih.riesgo_revision v JOIN apih.riesgos h ON h.id = v.id WHERE h.estado <> N'Cerrado' AND h.sb = 0${rango ? ' AND v.fecha >= @desde AND v.fecha <= @hasta' : ''} AND ${permiso}`);
        partes.push(`SELECT LEFT(h.fecha, 10) ${bin}, 4, ${txt("CASE WHEN h.id = N'' THEN CONCAT(h.reg, N'-', h.k, N'-', h.pos) ELSE h.id END")}, ${txt('h.ini')}, ${txt('h.reg')}, ${txt('h.k')}, h.pos, ${txt('h.origen')}, ${esSuyo('h.persona')}
        FROM apih.tramites h WHERE h.clase = N'acu' AND h.origen = N'APIH_Comites'${clave} AND ${valida('h.fecha')} AND ${permiso}`);
      }
      return partes.length ? partes.join(' UNION ALL ') : `SELECT ${txt("N''")} AS f, 0 AS o, ${txt("N''")} AS id, ${txt("N''")} AS ini, ${txt("N''")} AS reg, ${txt("N''")} AS col, 0 AS pos, ${txt("N''")} AS lista, 1 AS p WHERE 1 = 0`;
    };
    // filtros globales: el área es la de la iniciativa del evento, y solo si la persona la ve
    const filtros = [c.area ? `EXISTS (SELECT 1 FROM apih.iniciativas i JOIN apih.iniciativa_areas g ON g.ini = i.id WHERE i.id = e.ini AND g.area = @area AND ${veIni})` : '1 = 1', c.ini ? 'e.ini = @ini' : '1 = 1', c.persona ? 'e.p = 1' : '1 = 1'].join(' AND ');
    const q = (await this.req())
      .input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
      .input('hoy', sql.NVarChar(10), c.hoy).input('desde', sql.NVarChar(10), c.desde).input('hasta', sql.NVarChar(10), c.hasta).input('tope', sql.NVarChar(11), c.hasta + '~')
      .input('ld', sql.NVarChar(10), c.listaDesde).input('lh', sql.NVarChar(10), c.listaHasta).input('area', sql.NVarChar(200), c.area).input('ini', sql.NVarChar(100), c.ini)
      .input('n', sql.Int, c.limite + 1).input('max', sql.Int, c.tope)
      .input('persona', sql.NVarChar(200), c.persona).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? [])).input('entregan', sql.NVarChar(sql.MAX), JSON.stringify(c.entregan));
    if (c.cursor) q.input('cf', sql.NVarChar(10), c.cursor[0]).input('co', sql.Int, c.cursor[1]).input('cid', sql.NVarChar(100), c.cursor[2]).input('creg', sql.NVarChar(100), c.cursor[3]);
    const despues = c.cursor ? ' AND (e.f > @cf OR (e.f = @cf AND (e.o > @co OR (e.o = @co AND (e.id > @cid OR (e.id = @cid AND e.reg > @creg))))))' : '';
    const leer = (tabla: string) => `SELECT e.f, e.o, e.id, e.ini, e.reg, e.col, e.pos, x.datos, t.titulo FROM ${tabla} e
      JOIN apih.registros x ON x.lista = e.lista COLLATE DATABASE_DEFAULT AND x.id = e.reg COLLATE DATABASE_DEFAULT
      OUTER APPLY (SELECT i.titulo FROM apih.iniciativas i WHERE i.id = e.ini AND ${veIni}) t ORDER BY e.f, e.o, e.id, e.reg`;
    const r: any = await q.query(`SET NOCOUNT ON;
      SELECT e.* INTO #ev FROM (${fuentes(true)}) e(f, o, id, ini, reg, col, pos, lista, p) WHERE ${filtros} OPTION (RECOMPILE);
      SELECT f, COUNT(*) AS n FROM #ev GROUP BY f;
      SELECT * INTO #top FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY f ORDER BY o, id, reg) AS rn FROM #ev) z WHERE z.rn <= @max;
      ${leer('#top')};
      SELECT TOP (@n) e.* INTO #pag FROM #ev e WHERE e.f >= @ld AND e.f <= @lh${despues} ORDER BY e.f, e.o, e.id, e.reg;
      ${leer('#pag')};
      SELECT COUNT(*) AS n FROM #ev e WHERE e.f >= @ld AND e.f <= @lh;
      SELECT COUNT_BIG(*) AS n FROM (${fuentes(false)}) e(f, o, id, ini, reg, col, pos, lista, p) OPTION (RECOMPILE);
      ${c.area || c.ini || c.persona ? `SELECT COUNT_BIG(*) AS n FROM (${fuentes(false)}) e(f, o, id, ini, reg, col, pos, lista, p) WHERE ${filtros} OPTION (RECOMPILE);` : ''}
      DROP TABLE #ev; DROP TABLE #top; DROP TABLE #pag;`);
    const [dias, top, filas, total, universo, filtrados] = r.recordsets;
    return { dias: dias.map((x: any) => ({ f: String(x.f), n: Number(x.n) })), top, filas, total: Number(total[0].n), universo: Number(universo[0].n), filtrados: Number((filtrados ?? universo)[0].n) };
  }

  async iniciativasPagina(c: ConsultaIniciativas): Promise<PaginaIniciativas> {
    const w = [c.sb ? '1 = 1' : "i.estado <> N'Stand By'"], busca = terminos(c.q);   // los formularios también vinculan lo que está en Stand By
    if (!c.alcance.todo) w.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    if (c.area) w.push('EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = i.id AND g.area = @area)');
    if (c.tipo) w.push(`i.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    if (c.persona) w.push('i.lider = @persona');
    for (const k of busca.keys()) w.push(`i.id IN (SELECT w.id FROM apih.iniciativas_palabras w WHERE w.palabra LIKE @q${k})`);
    const pedir = async (): Promise<sql.Request> => busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%'), await this.req())
      .input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
      .input('area', sql.NVarChar(200), c.area).input('persona', sql.NVarChar(200), c.persona).input('cur', sql.NVarChar(100), c.cursor).input('n', sql.Int, c.limite + 1);
    const filas = (await (await pedir()).query(`SELECT TOP (@n) i.id, i.titulo, i.es_prop AS prop FROM apih.iniciativas i WHERE ${[...w, 'i.id > @cur'].join(' AND ')} ORDER BY i.id OPTION (RECOMPILE)`)).recordset;
    const total = (await (await pedir()).query(`SELECT COUNT_BIG(*) AS n FROM (SELECT TOP (${TOPE_BUSQUEDA + 1}) 1 AS x FROM apih.iniciativas i WHERE ${w.join(' AND ')}) y OPTION (RECOMPILE)`)).recordset[0].n;
    return { filas: filas.map((x: any) => ({ id: x.id, titulo: x.titulo, prop: !!x.prop })), total: Number(total) };
  }

  /** contadores del menú desde las tablas indexadas; las mismas reglas que el cálculo de referencia */
  async contadores(c: ConsultaContadores): Promise<Contadores> {
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos;
    const veIni = c.alcance.todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const permiso = c.alcance.todo ? '1 = 1' : porFicha ? `h.ficha IN (SELECT N'' COLLATE Latin1_General_BIN2 UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `(h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    // filtros globales de la pantalla: área y persona (sus iniciativas)
    const enArea = [c.area ? 'EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = i.id AND g.area = @area)' : '1 = 1',
      ...(c.inis ? [`i.id IN (SELECT value ${bin} FROM OPENJSON(@inis))`] : [])].join(' AND ');
    // la iniciativa del registro, solo si la persona la ve: si no la ve, el registro cuenta como sin iniciativa
    const suIni = `LEFT JOIN apih.iniciativas i ON i.id = h.ini AND ${veIni}`;
    const noSB = "(i.id IS NULL OR i.estado <> N'Stand By')";
    const abierta = "i.estado NOT IN (N'Stand By', CASE WHEN i.es_prop = 1 THEN N'Aprobada' ELSE N'Finalizado' END, CASE WHEN i.es_prop = 1 THEN N'Rechazada' ELSE N'Cancelado' END, CASE WHEN i.es_prop = 1 THEN N'Retirada' ELSE N'Cancelado' END)";
    const r = (await (await this.req()).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('yo', sql.NVarChar(200), c.yo).input('hoy', sql.NVarChar(40), c.hoy).input('umbral', sql.Int, c.umbral).input('um', sql.NVarChar(sql.MAX), JSON.stringify(c.propios))
      .input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []))
      .query(`SELECT
        (SELECT COUNT_BIG(*) FROM apih.iniciativas i WHERE i.es_prop = 1 AND ${abierta} AND ${veIni} AND ${enArea}) AS propuestas,
        (SELECT COUNT_BIG(*) FROM apih.riesgos h ${suIni}
          LEFT JOIN OPENJSON(@um) WITH (lider nvarchar(200), u int) o ON o.lider ${bin} = LOWER(LTRIM(RTRIM(i.lider)))
          WHERE ${permiso} AND h.cerrado = 0 AND h.prob * h.imp >= COALESCE(o.u, @umbral) AND (i.id IS NULL OR (${abierta} AND ${enArea}))) AS riesgos,
        (SELECT COUNT_BIG(*) FROM apih.hitos h JOIN apih.iniciativas i ON i.id = h.ini
          WHERE h.completado = 0 AND h.fecha < @hoy AND i.es_prop = 0 AND ${abierta} AND ${veIni} AND ${enArea}) AS hitos,
        (SELECT COUNT_BIG(*) FROM apih.tramites h ${suIni}
          WHERE h.clase = N'acu' AND h.persona = @yo AND h.abierto = 1 AND h.fecha <> N'' AND h.fecha < @hoy AND ${permiso} AND (i.id IS NULL OR (i.estado <> N'Stand By' AND ${enArea}))) AS compromisos,
        (SELECT COUNT_BIG(*) FROM apih.tramites h ${suIni} WHERE h.clase = N'cam' AND h.estado = N'Solicitado' AND ${permiso} AND ${noSB}) AS cambios,
        (SELECT COUNT_BIG(*) FROM apih.tramites h ${suIni} WHERE h.clase = N'dec' AND h.estado = N'Pendiente' AND ${permiso} AND ${noSB}) AS decisiones
        OPTION (RECOMPILE)`)).recordset[0] as Record<string, unknown>;
    return { propuestas: Number(r.propuestas), riesgos: Number(r.riesgos), hitos: Number(r.hitos), compromisos: Number(r.compromisos), cambios: Number(r.cambios), decisiones: Number(r.decisiones) };
  }
  /** nombres distintos de responsables de hitos, dueños de riesgos y solicitantes de decisiones, según lo que la persona ve */
  responsables(c: Pick<ConsultaContadores, 'alcance'>): Promise<string[]> { return this.dePersonas(c); }
  iniciativasDe(c: Pick<ConsultaContadores, 'alcance'>, persona: string): Promise<string[]> { return this.dePersonas(c, persona); }
  /** sin persona: los nombres que responden algo; con persona: las iniciativas en que responde. Las mismas reglas de visibilidad. */
  private async dePersonas(c: Pick<ConsultaContadores, 'alcance'>, persona?: string): Promise<string[]> {
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos;
    const veIni = porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const permiso = c.alcance.todo ? '1 = 1' : porFicha ? `h.ficha IN (SELECT N'' COLLATE Latin1_General_BIN2 UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `(h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    const hitoVisible = c.alcance.todo ? '1 = 1' : `EXISTS (SELECT 1 FROM apih.iniciativas i WHERE i.id = h.ini AND ${veIni})`;
    const suIni = `LEFT JOIN apih.iniciativas i ON i.id = h.ini AND ${c.alcance.todo ? '1 = 1' : veIni}`;
    const que = (col: string) => (persona === undefined ? col : 'ini'), quien = (col: string) => (persona === undefined ? `h.${col} <> N''` : `h.${col} = @persona COLLATE Latin1_General_BIN2`);
    const r = await (await this.req()).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('persona', sql.NVarChar(200), persona ?? '')
      .query(`SELECT h.${que('resp')} AS n FROM apih.hitos h WHERE ${quien('resp')} AND h.ini <> N'' AND ${hitoVisible}
        UNION SELECT h.${que('dueno')} FROM apih.riesgos h WHERE ${quien('dueno')} AND h.ini <> N'' AND ${permiso}
        UNION SELECT h.${que('persona')} FROM apih.tramites h ${suIni} WHERE h.clase = N'dec' AND h.origen = N'APIH_Decisiones' AND ${quien('persona')} AND h.ini <> N'' AND (i.id IS NULL OR i.estado <> N'Stand By') AND ${permiso}
        OPTION (RECOMPILE)`);
    return r.recordset.map((x: any) => String(x.n));
  }
  /** Inicio desde el resumen por iniciativa y las tablas indexadas: un solo viaje, con las mismas reglas que el cálculo de referencia (sin filtro por persona) */
  async candidatosTrabajo(persona: string): Promise<{ inis: string[]; riesgos: string[]; decisiones: string[]; compromisos: string[] } | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const rs = (await (await this.req()).input('p', sql.NVarChar(200), persona).query(`
      SELECT id COLLATE DATABASE_DEFAULT AS id FROM apih.iniciativa_resumen WHERE lider = @p
        UNION SELECT ini COLLATE DATABASE_DEFAULT FROM apih.hitos WHERE resp = @p AND completado = 0 AND ini <> N'';
      SELECT id FROM apih.riesgos WHERE dueno = @p;
      SELECT reg AS id FROM apih.tramites WHERE clase = N'dec' AND persona = @p;
      SELECT reg AS id FROM apih.tramites WHERE clase = N'acu' AND persona = @p AND origen = N'APIH_Compromisos';`)).recordsets as unknown as { id: string }[][];
    const [inis, riesgos, decisiones, compromisos] = rs.map(r => r.map(x => x.id));
    return { inis, riesgos, decisiones, compromisos };
  }
  async candidatosCielo(yo: string, personas: string[], inis: string[]): Promise<{ inis: string[]; cambios: string[]; compromisos: string[]; bitacora: string[] } | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const rs = (await (await this.req()).input('yo', sql.NVarChar(200), yo).input('p', sql.NVarChar(sql.MAX), JSON.stringify(personas)).input('i', sql.NVarChar(sql.MAX), JSON.stringify(inis)).query(`
      SELECT id FROM apih.iniciativa_resumen WHERE lider IN (SELECT value COLLATE DATABASE_DEFAULT FROM OPENJSON(@p))
        UNION SELECT value COLLATE DATABASE_DEFAULT FROM OPENJSON(@i);
      SELECT reg AS id FROM apih.tramites WHERE clase = N'cam' AND persona = @yo;
      SELECT reg AS id FROM apih.tramites WHERE clase = N'acu' AND persona = @yo AND origen = N'APIH_Compromisos';
      SELECT id FROM apih.bitacora WHERE autor = @yo AND tipo = N'Actualización';`)).recordsets as unknown as { id: string }[][];
    const [suyas, cambios, compromisos, bitacora] = rs.map(r => r.map(x => x.id));
    return { inis: suyas, cambios, compromisos, bitacora };
  }
  async inicio(c: ConsultaInicio): Promise<Record<string, unknown> | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos;
    const veIni = c.alcance.todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const permiso = c.alcance.todo ? '1 = 1' : porFicha ? `h.ficha IN (SELECT N'' COLLATE Latin1_General_BIN2 UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `(h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    // filtros globales de la pantalla sobre una iniciativa: área y persona (sus iniciativas)
    const enArea = (x: string) => [c.area ? `EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = ${x}.id AND g.area = @area)` : '1 = 1',
      ...(c.inis ? [`${x}.id IN (SELECT value ${bin} FROM OPENJSON(@inis))`] : [])].join(' AND ');
    const fc = 'CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < @hoy) THEN CAST(@hoy AS date) ELSE r.fc END';
    const desv = `ISNULL(CASE WHEN DATEDIFF(day, r.fin_plan, ${fc}) > 0 THEN DATEDIFF(day, r.fin_plan, ${fc}) END, 0)`;
    // la iniciativa del registro, solo si la persona la ve: si no la ve, el registro cuenta como sin iniciativa
    const suIni = `LEFT JOIN apih.iniciativas i ON i.id = h.ini AND ${veIni} LEFT JOIN apih.iniciativa_resumen r ON r.id = i.id`;
    const noSB = "(i.id IS NULL OR i.estado <> N'Stand By')";
    const sana = `(i.id IS NULL OR (i.estado <> N'Stand By' AND r.hecho = 0 AND ${enArea('i')}))`;
    const critico = 'h.cerrado = 0 AND h.prob * h.imp >= COALESCE(o.u, @umbral)';
    const conUmbral = `LEFT JOIN OPENJSON(@um) WITH (lider nvarchar(200), u int) o ON o.lider ${bin} = LOWER(LTRIM(RTRIM(i.lider)))`;
    const req = await this.req();
    const lt = limite(req, 'tol', c.tolerancia, '@org');
    req.input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('hoy', sql.NVarChar(10), c.hoy).input('umbral', sql.Int, c.umbral).input('um', sql.NVarChar(sql.MAX), JSON.stringify(c.propios))
      .input('org', sql.Float, c.tolerancia.org).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []));
    const R = c.resumen;
    if (R) req.input('cierre', sql.Int, R.cierreDias).input('hdias', sql.Int, R.hitosDias).input('pdias', sql.Int, R.proximosDias);
    const dia = (x: string) => `TRY_CONVERT(date, NULLIF(LEFT(${x}, 10), N''), 23)`;
    const cerrado = "b.es_prop = 0 AND b.estado = N'Finalizado' AND b.fin_real IS NOT NULL AND DATEDIFF(day, b.fin_real, CAST(@hoy AS date)) <= @cierre";
    const suyos = 'FROM apih.hitos h JOIN #b b ON b.id = h.ini AND b.es_prop = 0';
    const reciente = `b.estado <> N'Cancelado' AND h.completado = 1 AND DATEDIFF(day, ${dia('h.fecha_real')}, CAST(@hoy AS date)) <= @hdias`;
    const extra = !R ? '' : `
      SELECT COUNT_BIG(*) AS n FROM #b b WHERE ${cerrado};
      SELECT TOP (10) y.titulo FROM #b b JOIN apih.iniciativas y ON y.id = b.id WHERE ${cerrado} ORDER BY b.id;
      SELECT COUNT_BIG(*) AS n ${suyos} WHERE ${reciente} OPTION (RECOMPILE);
      SELECT TOP (4) h.nombre ${suyos} WHERE ${reciente} ORDER BY h.id OPTION (RECOMPILE);
      SELECT TOP (6) LEFT(h.fecha, 10) AS fecha, h.nombre, y.titulo AS proyecto ${suyos} JOIN apih.iniciativas y ON y.id = b.id
        WHERE b.hecho = 0 AND h.completado = 0 AND ${dia('h.fecha')} >= CAST(@hoy AS date) AND DATEDIFF(day, CAST(@hoy AS date), ${dia('h.fecha')}) <= @pdias ORDER BY LEFT(h.fecha, 10), h.id OPTION (RECOMPILE);
      SELECT g.datos, f.desv,
        (SELECT COUNT(*) FROM apih.hitos h WHERE h.ini = f.id AND h.completado = 0 AND ${dia('h.fecha')} < CAST(@hoy AS date)) AS hv,
        (SELECT COUNT(*) FROM apih.riesgos h JOIN apih.iniciativas i ON i.id = h.ini ${conUmbral} WHERE h.ini = f.id AND ${permiso} AND ${critico}) AS rc
      FROM (SELECT TOP (4) id, desv, crit FROM #v WHERE cuenta_atraso = 1 ORDER BY crit DESC, id) f
      JOIN apih.iniciativa_resumen r ON r.id = f.id JOIN apih.registros g ON g.lista = r.lista COLLATE DATABASE_DEFAULT AND g.id = f.id COLLATE DATABASE_DEFAULT
      ORDER BY f.crit DESC, f.id OPTION (RECOMPILE);
      SELECT TOP (4) h.descripcion AS [desc], i.titulo AS proyecto, h.prob * h.imp AS expo FROM apih.riesgos h ${suIni} ${conUmbral} WHERE ${permiso} AND ${critico} AND ${sana} ORDER BY h.id OPTION (RECOMPILE);
      SELECT TOP (6) g.datos FROM apih.tramites h ${suIni} JOIN apih.registros g ON g.lista = h.origen COLLATE DATABASE_DEFAULT AND g.id = h.reg COLLATE DATABASE_DEFAULT
        WHERE h.clase = N'dec' AND h.estado = N'Pendiente' AND ${permiso} AND ${noSB} ORDER BY CASE WHEN h.fecha = N'' THEN 1 ELSE 0 END, h.fecha, h.id OPTION (RECOMPILE);`;
    const rs = (await req.query(`
      ${lt.preparar}
      SELECT r.id, r.es_prop, r.estado, r.fase, r.cuenta_atraso, r.rag, r.prioridad, r.hecho, r.moneda, r.presupuesto, r.gastado, r.beneficio,
        ${desv} AS desv, ${fc} AS fc, r.fin_real,
        CAST(CASE WHEN r.es_prop = 0 AND r.cuenta_atraso = 1 AND ${desv} > ${lt.de('r.lider')} THEN 1 ELSE 0 END AS bit) AS atrasado
      INTO #b
      FROM apih.iniciativa_resumen r JOIN apih.iniciativas i ON i.id = r.id
      WHERE r.estado <> N'Stand By' AND ${veIni} AND ${enArea('r')} OPTION (RECOMPILE);

      SELECT es_prop, estado, fase, cuenta_atraso, rag, hecho, moneda, atrasado, COUNT_BIG(*) AS n, SUM(presupuesto) AS p, SUM(gastado) AS g, SUM(beneficio) AS b,
        SUM(CASE WHEN presupuesto > 0 THEN presupuesto ELSE 0 END) AS cp, SUM(CASE WHEN presupuesto > 0 THEN gastado ELSE 0 END) AS cg, SUM(CASE WHEN presupuesto > 0 THEN beneficio ELSE 0 END) AS cb
      FROM #b GROUP BY es_prop, estado, fase, cuenta_atraso, rag, hecho, moneda, atrasado;

      -- puntaje de atención de cada proyecto vivo (misma fórmula que apih_calculos)
      SELECT b.id, b.fase, b.cuenta_atraso, b.rag, b.desv, b.fc,
        CASE b.rag WHEN N'Rojo' THEN 40 WHEN N'Ámbar' THEN 20 ELSE 0 END + CASE WHEN b.desv / 2.0 > 30 THEN 30 ELSE b.desv / 2.0 END + ISNULL(x.s, 0) / 2.0
          + CASE b.prioridad WHEN N'Alta' THEN 12 WHEN N'Media' THEN 6 ELSE 0 END + ISNULL(v.n, 0) * 4 AS crit
      INTO #v FROM #b b
      LEFT JOIN (SELECT h.ini, SUM(h.prob * h.imp) AS s FROM apih.riesgos h WHERE h.cerrado = 0 AND ${permiso} GROUP BY h.ini) x ON x.ini = b.id
      LEFT JOIN (SELECT h.ini, COUNT_BIG(*) AS n FROM apih.hitos h WHERE h.completado = 0 AND TRY_CONVERT(date, NULLIF(LEFT(h.fecha, 10), N''), 23) < @hoy GROUP BY h.ini) v ON v.ini = b.id
      WHERE b.es_prop = 0 AND b.hecho = 0 OPTION (RECOMPILE);

      SELECT TOP (6) id FROM #v WHERE cuenta_atraso = 1 OR fase = N'Cierre' ORDER BY crit DESC, id;
      SELECT TOP (200) id FROM #v ORDER BY CASE rag WHEN N'Rojo' THEN 0 WHEN N'Ámbar' THEN 1 WHEN N'Verde' THEN 2 ELSE 3 END, desv DESC, id;
      SELECT q, n, id FROM (SELECT DATEPART(quarter, fc) AS q, id, COUNT_BIG(*) OVER (PARTITION BY DATEPART(quarter, fc)) AS n,
        ROW_NUMBER() OVER (PARTITION BY DATEPART(quarter, fc) ORDER BY crit DESC, id) AS k FROM #v WHERE YEAR(fc) = YEAR(CAST(@hoy AS date))) y WHERE k <= 2 ORDER BY q, k;

      SELECT (SELECT COUNT_BIG(*) FROM apih.riesgos h ${suIni} WHERE ${permiso} AND h.cerrado = 0 AND ${sana}) AS abiertos,
        (SELECT COUNT_BIG(*) FROM apih.riesgos h ${suIni} ${conUmbral} WHERE ${permiso} AND ${critico} AND ${sana}) AS criticos OPTION (RECOMPILE);
      SELECT TOP (6) h.id FROM apih.riesgos h ${suIni} WHERE ${permiso} AND h.cerrado = 0 AND ${sana} ORDER BY h.clave OPTION (RECOMPILE);

      SELECT COUNT_BIG(*) AS n FROM apih.hitos h JOIN #v v ON v.id = h.ini WHERE h.completado = 0 AND h.fecha < @hoy OPTION (RECOMPILE);
      SELECT TOP (6) h.id FROM apih.hitos h JOIN #v v ON v.id = h.ini WHERE h.completado = 0 AND h.fecha >= @hoy ORDER BY h.fecha, h.id OPTION (RECOMPILE, HASH JOIN);

      SELECT COUNT_BIG(*) AS n FROM apih.tramites h ${suIni} WHERE h.clase = N'dec' AND h.estado = N'Pendiente' AND ${permiso} AND ${noSB} OPTION (RECOMPILE);
      SELECT TOP (5) h.id FROM apih.tramites h ${suIni} WHERE h.clase = N'dec' AND h.estado = N'Pendiente' AND ${permiso} AND ${noSB} ORDER BY h.clave OPTION (RECOMPILE);
      ${extra}
      DROP TABLE #v; DROP TABLE #b;`)).recordsets as unknown as any[][];
    const [grupos, criticos, salud, trim, riesgos, top, vencidos, proximos, nDec, decs, nCer, cer, nRec, rec, prox, foco, rc, pend] = rs;
    const resumen: DatosResumen | undefined = !R ? undefined : {
      cerrados: { n: Number(nCer[0].n), titulos: cer.map(x => x.titulo as string) }, hitos: { n: Number(nRec[0].n), nombres: rec.map(x => x.nombre as string) },
      proximos: prox.map(x => ({ fecha: x.fecha as string, nombre: x.nombre as string, proyecto: x.proyecto as string })),
      foco: foco.map(x => ({ doc: String(x.datos).slice(3), desv: Number(x.desv), hv: Number(x.hv), rc: Number(x.rc) })),
      riesgos: rc.map(x => ({ desc: x.desc as string, proyecto: x.proyecto as string | null, expo: Number(x.expo) })),
      decisiones: { n: Number(nDec[0].n), docs: pend.map(x => String(x.datos).slice(3)) },
    };
    const n = (f: (x: any) => boolean): number => grupos.reduce((s, x) => s + (f(x) ? Number(x.n) : 0), 0);
    const L = (x: any) => !x.es_prop, P = (x: any) => !!x.es_prop, vivo = (x: any) => !x.hecho;
    const act = (x: any) => L(x) && !!x.cuenta_atraso && x.estado === 'En curso';
    const contar = (f: (x: any) => boolean, k: 'estado' | 'fase'): Record<string, number> => grupos.filter(f).reduce((m: Record<string, number>, x) => { m[x[k]] = (m[x[k]] ?? 0) + Number(x.n); return m; }, {});
    const suma = (f: (x: any) => boolean, k: 'p' | 'g' | 'b'): Record<string, number> => {
      if (!c.veMontos) return {};
      const m = grupos.filter(f).reduce((a: Record<string, number>, x) => { a[x.moneda] = (a[x.moneda] ?? 0) + Number(x[k]); return a; }, {});
      return Object.fromEntries(Object.entries(m).filter(([, v]) => v));
    };
    const fin = (f: (x: any) => boolean) => c.veMontos ? porMoneda(grupos.filter(f).reduce((a: Record<string, Sumas>, x) => { const s = a[x.moneda] ??= { p: 0, g: 0, b: 0 }; s.p += Number(x.cp); s.g += Number(x.cg); s.b += Number(x.cb); return a; }, {})) : {};
    const ids = (l: any[]): string[] => l.map(x => x.id as string);
    const vivos = n(x => L(x) && vivo(x));
    return {
      kpis: {
        total: n(L), activos: n(act), atrasados: n(x => L(x) && vivo(x) && x.atrasado), riesgosCrit: Number(riesgos[0].criticos),
        ontrack: n(x => act(x) && x.rag === 'Verde' && !x.atrasado), live: vivos, pipe: n(x => P(x) && vivo(x)),
        propAprob: n(x => P(x) && vivo(x) && x.fase === 'Aprobación' && x.estado === 'Vigente'), cerradas: n(x => L(x) && x.estado === 'Finalizado'),
      },
      montos: { fin: fin(x => L(x) && x.estado !== 'Cancelado'), finPipe: fin(x => P(x) && vivo(x)), pres: suma(x => L(x) && x.estado !== 'Cancelado', 'p'), gas: suma(x => L(x) && x.estado !== 'Cancelado', 'g'),
        presPipe: suma(x => P(x) && vivo(x), 'p'), valorPipe: suma(x => P(x) && vivo(x), 'b'), beneficio: suma(x => L(x) && x.estado !== 'Cancelado', 'b') },
      fases: { proyectos: contar(x => L(x) && vivo(x), 'fase'), propuestas: contar(x => P(x) && vivo(x), 'fase'), activos: contar(act, 'fase') },
      estados: { proyectos: contar(L, 'estado'), propuestas: contar(P, 'estado') },
      rag: Object.fromEntries(['Verde', 'Ámbar', 'Rojo'].map(r => [r, n(x => L(x) && vivo(x) && x.rag === r)])),
      riesgos: { abiertos: Number(riesgos[0].abiertos), top: ids(top) },
      criticos: ids(criticos),
      hitos: { vencidos: Number(vencidos[0].n), proximos: ids(proximos) },
      decisiones: { pendientes: Number(nDec[0].n), primeras: ids(decs) },
      trimestres: [1, 2, 3, 4].map(q => ({ q, n: Number(trim.find(x => x.q === q)?.n ?? 0), primeros: ids(trim.filter(x => x.q === q)) })),
      salud: { total: vivos, ids: ids(salud) },
      ...(resumen ? { resumen } : {}),
    };
  }
  /** Capacidad agregada en la base: meses activos por líder, los proyectos solo de quien se abre y las 4 candidatas */
  async capacidad(c: ConsultaCapacidad): Promise<DatosCapacidad | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos;
    const veIni = c.alcance.todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const ver = c.alcance.todo ? '' : `JOIN apih.iniciativas i ON i.id = r.id AND ${veIni}`;
    const enArea = (c.area ? 'EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = r.id AND g.area = @area)' : '1 = 1') + yPersona('r.id', c.inis);
    const suFila = c.persona ? ' WHERE b.lider = @persona COLLATE Latin1_General_BIN2' : '';
    const fc = 'CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < @hoy) THEN CAST(@hoy AS date) ELSE r.fc END';
    const fin = `CASE WHEN r.fin_plan IS NULL THEN ${fc} WHEN ${fc} IS NULL OR r.fin_plan > ${fc} THEN r.fin_plan ELSE ${fc} END`;
    const carga = "r.es_prop = 0 AND r.lista = N'APIH_Proyectos' AND r.lider <> N'' AND r.estado NOT IN (N'', N'Finalizado', N'Cancelado', N'Stand By')";
    const base = `SELECT r.id, r.lider, r.fase, r.rag, ISNULL(r.cap_ini, CAST(@hoy AS date)) AS s, ${fin} AS e, CASE WHEN ${enArea} THEN 1 ELSE 0 END AS en
      FROM apih.iniciativa_resumen r ${ver} WHERE ${carga}`;
    const meses = c.meses.map((_, k) => `SUM(CASE WHEN b.s <= @e${k} AND (b.e IS NULL OR b.e >= @s${k}) THEN 1 ELSE 0 END) AS m${k}`).join(', ');
    const req = (await this.req()).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('hoy', sql.NVarChar(10), c.hoy).input('abierta', sql.NVarChar(200), c.abierta).input('cap', sql.Float, c.cap).input('montos', sql.Bit, c.veMontos).input('tope', sql.Int, c.topeProyectos)
      .input('persona', sql.NVarChar(200), c.persona ?? '').input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []));
    c.meses.forEach((m, k) => { req.input('s' + k, sql.NVarChar(10), m.s).input('e' + k, sql.NVarChar(10), m.e); });
    // puntaje = (base + retorno × 15 + factor del líder × 10) / 5; quien ya lleva proyectos suma menos; el retorno solo para quien ve montos
    const retorno = 'CASE WHEN @montos = 1 AND r.presupuesto > 0 THEN CASE WHEN (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 < 0 THEN 0 WHEN (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 > 1 THEN 1 ELSE (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 END * 75 ELSE 0 END';
    const punto = `CASE WHEN r.pun_base IS NULL THEN 0 ELSE FLOOR((r.pun_base + ${retorno} + CASE WHEN r.lider = N'' THEN 0 ELSE
      CASE WHEN 1 - ISNULL(l.n, 0) / ISNULL(k.c, @cap) < 0 THEN 0 ELSE 1 - ISNULL(l.n, 0) / ISNULL(k.c, @cap) END * 50 END) / 5.0 + 0.5) END`;
    req.input('caps', sql.NVarChar(sql.MAX), await this.capsPorLider(c.capPers, c.cap));
    const rs = (await req.query(`
      SELECT b.lider AS n, COUNT_BIG(*) AS np, ${meses} FROM (${base}) b${suFila} GROUP BY b.lider HAVING SUM(b.en) > 0 OPTION (RECOMPILE);

      SELECT TOP (@tope) b.id, CONVERT(char(10), b.s, 23) AS s, CONVERT(char(10), b.e, 23) AS e, ISNULL(x.titulo, N'') AS titulo, b.fase, b.rag
      FROM (${base} AND r.lider = @abierta) b JOIN apih.iniciativas x ON x.id = b.id
      WHERE EXISTS (SELECT 1 FROM (${base} AND r.lider = @abierta) q WHERE q.en = 1) ORDER BY b.id OPTION (RECOMPILE);

      SELECT TOP (4) r.id, ISNULL(x.titulo, N'') AS titulo, r.fase, r.lider, ${punto} AS puntaje
      FROM apih.iniciativa_resumen r JOIN apih.iniciativas x ON x.id = r.id ${c.alcance.todo ? '' : `JOIN apih.iniciativas i ON i.id = r.id AND ${veIni}`}
      LEFT JOIN (SELECT r.lider, COUNT_BIG(*) AS n FROM apih.iniciativa_resumen r ${ver} WHERE r.es_prop = 0 AND r.lider <> N'' AND r.estado NOT IN (N'', N'Finalizado', N'Cancelado', N'Stand By') GROUP BY r.lider) l ON l.lider = r.lider
      LEFT JOIN OPENJSON(@caps) WITH (lider nvarchar(200), c float) k ON k.lider COLLATE DATABASE_DEFAULT = r.lider COLLATE DATABASE_DEFAULT
      WHERE r.es_prop = 1 AND r.estado = N'Vigente' AND ${enArea} AND (r.fase = N'Aprobación' OR (r.fase = N'Evaluación' AND ${punto} >= 70))
      ORDER BY puntaje DESC, r.lista, r.id OPTION (RECOMPILE);`)).recordsets as unknown as any[][];
    const [gente, proyectos, candidatas] = rs;
    return {
      gente: gente.map(g => ({ n: g.n, np: Number(g.np), ns: c.meses.map((_, k) => Number(g['m' + k])) })),
      proyectos, candidatas: candidatas.map(x => ({ id: x.id, titulo: x.titulo, fase: x.fase, lider: x.lider, puntaje: Number(x.puntaje) })),
    };
  }
  /** Las iniciativas marcadas como prioritarias, en el orden de su nivel de atención */
  async hojaRuta(c: ConsultaHojaRuta): Promise<{ ids: string[]; total: number } | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos;
    const veIni = c.alcance.todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const enArea = (c.area ? 'EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = r.id AND g.area = @area)' : '1 = 1') + yPersona('r.id', c.inis);
    const filas = (await (await this.req()).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('at', sql.NVarChar(sql.MAX), JSON.stringify(c.atenciones)).input('tope', sql.Int, c.tope)
      .input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? [])).query(`
      SELECT TOP (@tope) r.id, COUNT_BIG(*) OVER () AS total
      FROM apih.iniciativa_resumen r ${c.alcance.todo ? '' : `JOIN apih.iniciativas i ON i.id = r.id AND ${veIni}`}
      OUTER APPLY (SELECT MIN(CONVERT(int, a.[key])) AS k FROM OPENJSON(@at) a WHERE a.value ${bin} = r.atencion) o
      WHERE r.prioritaria = 1 AND r.estado NOT IN (N'Stand By', N'Cancelado', N'Rechazada', N'Aprobada') AND ${enArea}
      ORDER BY ISNULL(o.k, 99), r.id OPTION (RECOMPILE);`)).recordset;
    return { ids: filas.map(x => x.id as string), total: Number(filas[0]?.total ?? 0) };
  }
  /** Hitos vencidos (por proyecto en curso) y decisiones vencidas o escaladas: cuántos hay y los primeros `tope` por severidad, con sus documentos */
  async hallazgosPmo(c: ConsultaHallazgosPmo): Promise<HallazgosPmo> {
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos, todo = c.alcance.todo;
    const veIni = todo ? '1 = 1' : porFicha ? `(y.con_ficha = 0 OR y.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(y.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = y.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const veDec = todo ? '' : porFicha ? `AND h.ficha IN (SELECT N'' ${bin} UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `AND (h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    const enArea = (id: string) => (c.area ? `EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = ${id} AND g.area = @area)` : '1 = 1') + yPersona(id, c.inis);
    const vence = "TRY_CONVERT(date, NULLIF(LEFT(h.fecha, 10), N''), 23)";   // sin fecha no vence (SQL convierte el texto vacío en 1900)
    const pedir = async (): Promise<sql.Request> => (await this.req()).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('hoy', sql.VarChar(10), c.hoy).input('esc', sql.Int, c.escala).input('tope', sql.Int, c.tope).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []));
    const hitos = (await (await pedir()).query(`
      SELECT y.id AS ini, y.titulo, v.n, CASE WHEN DATEDIFF(day, v.m, @hoy) > 30 OR v.n > 2 THEN 3 ELSE 2 END AS sev INTO #h
      FROM (SELECT h.ini, COUNT_BIG(*) AS n, MIN(${vence}) AS m FROM apih.hitos h WHERE h.completado = 0 AND ${vence} < @hoy GROUP BY h.ini) v
      JOIN apih.iniciativas y ON y.id = v.ini AND y.es_prop = 0 AND y.estado = N'En curso' AND ${veIni} AND ${enArea('y.id')} OPTION (RECOMPILE);
      SELECT sev, COUNT_BIG(*) AS n FROM #h GROUP BY sev;
      SELECT t.ini, t.titulo, t.n, d.datos FROM (
        SELECT ini, titulo, n, sev, ROW_NUMBER() OVER (PARTITION BY sev ORDER BY ini) AS k FROM #h) t
      CROSS APPLY (SELECT TOP (3) r.datos, ${vence} AS f, h.id FROM apih.hitos h JOIN apih.registros r ON r.lista = N'APIH_Hitos' AND r.id = h.id COLLATE DATABASE_DEFAULT
        WHERE h.ini = t.ini AND h.completado = 0 AND ${vence} < @hoy ORDER BY ${vence}, h.id) d
      WHERE t.k <= @tope ORDER BY t.ini, d.f, d.id OPTION (RECOMPILE);
      DROP TABLE #h;`)).recordsets as any[];
    const desde = (union = '') => `FROM apih.tramites h ${union} LEFT JOIN (SELECT y.id FROM apih.iniciativas y WHERE ${veIni}) i ON i.id = h.ini
      WHERE h.clase = N'dec' AND h.estado = N'Pendiente' AND ${vence} < @hoy ${veDec} AND (h.ini = N'' OR (i.id IS NOT NULL AND ${enArea('i.id')}))`;
    const escalada = `${vence} < DATEADD(day, -@esc, CONVERT(date, @hoy, 23))`;
    const filasDe = (cond: string) => `SELECT TOP (@tope) h.id, r.datos ${desde('JOIN apih.registros r ON r.lista = h.origen COLLATE DATABASE_DEFAULT AND r.id = h.reg COLLATE DATABASE_DEFAULT')} AND ${cond} ORDER BY h.id OPTION (RECOMPILE);`;
    const dec = (await (await pedir()).query(`
      SELECT COUNT_BIG(*) AS vencidas, COUNT_BIG(CASE WHEN ${escalada} THEN 1 END) AS escaladas ${desde()} OPTION (RECOMPILE);
      ${filasDe('1 = 1')} ${filasDe(escalada)}`)).recordsets as any[];
    const porSev: Record<string, number> = {}, porIni = new Map<string, HallazgosPmo['hitos']['filas'][number]>();
    for (const x of hitos[0]) porSev[String(x.sev)] = Number(x.n);
    for (const x of hitos[1]) { let p = porIni.get(x.ini); if (!p) porIni.set(x.ini, p = { ini: x.ini, titulo: x.titulo, n: Number(x.n), docs: [] }); p.docs.push(String(x.datos).slice(3)); }
    const doc = (x: any) => ({ id: x.id as string, doc: String(x.datos).slice(3) });
    return { hitos: { porSev, filas: [...porIni.values()] }, decisiones: { vencidas: Number(dec[0][0].vencidas), escaladas: Number(dec[0][0].escaladas), filasVencidas: dec[1].map(doc), filasEscaladas: dec[2].map(doc) } };
  }
  /** Reglas PMO por iniciativa desde el resumen: cuenta todas por severidad y devuelve las primeras `tope` de cada una, por iniciativa y regla */
  async hallazgosProyectos(c: ConsultaHallazgosProyectos): Promise<{ porSev: Record<string, number>; filas: HallazgoProyecto[] } | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos, todo = c.alcance.todo;
    const veIni = todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const veRiesgo = todo ? '' : porFicha ? `AND h.ficha IN (SELECT N'' ${bin} UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `AND (h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    const enArea = (c.area ? 'AND EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = i.id AND g.area = @area)' : '') + yPersona('i.id', c.inis);
    // límites propios de quien lidera
    const req = await this.req();
    const lt = limite(req, 'tol', c.tolerancia, '@org'), ls = limite(req, 'sin', c.sinUpdate, '@sorg');
    const fc = 'CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < CAST(@hoy AS date)) THEN CAST(@hoy AS date) ELSE r.fc END';
    const pv = 'r.base_pres * CASE WHEN DATEDIFF(day, r.base_ini, @hoy) <= 0 THEN 0.0E0 ELSE CASE WHEN CAST(DATEDIFF(day, r.base_ini, @hoy) AS float) / (CASE WHEN DATEDIFF(day, r.base_ini, r.base_fin) < 1 THEN 1 ELSE DATEDIFF(day, r.base_ini, r.base_fin) END) > 1 THEN 1.0E0 ELSE CAST(DATEDIFF(day, r.base_ini, @hoy) AS float) / (CASE WHEN DATEDIFF(day, r.base_ini, r.base_fin) < 1 THEN 1 ELSE DATEDIFF(day, r.base_ini, r.base_fin) END) END END';
    const ev = 'r.base_pres * r.avance / 100';
    const base = `SELECT r.id, r.lista, r.avance, ${fc} AS fc, r.estado, r.est_rev, r.base_pres, r.gastado AS ac, r.base_ini, r.base_fin,
        CASE WHEN r.fin_plan IS NULL OR (${fc}) IS NULL OR (${fc}) <= r.fin_plan THEN 0 ELSE DATEDIFF(day, r.fin_plan, ${fc}) END AS desv,
        CASE WHEN r.act IS NULL THEN 999 ELSE DATEDIFF(day, r.act, @hoy) END AS du,
        ${lt.de('r.lider')} AS tol, ${ls.de('r.lider')} AS thr, ${pv} AS pv, ${ev} AS ev,
        CASE WHEN r.estado = N'En curso' AND r.cuenta_atraso = 1 THEN 1 ELSE 0 END AS activo
      FROM apih.iniciativa_resumen r JOIN apih.iniciativas i ON i.id = r.id AND ${veIni}
      WHERE r.es_prop = 0 AND r.estado IN (N'En curso', N'Pausado') ${enArea}`;
    const spi = 'CASE WHEN b.base_pres > 0 AND b.pv > 0 THEN b.ev / b.pv END', cpi = 'CASE WHEN b.base_pres > 0 AND b.ac > 0 THEN b.ev / b.ac END';
    req.input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('hoy', sql.VarChar(10), c.hoy).input('tope', sql.Int, c.tope).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []))
      .input('org', sql.Float, c.tolerancia.org).input('sorg', sql.Float, c.sinUpdate.org)
      .input('montos', sql.Bit, c.veMontos).input('uorg', sql.Int, c.umbral).input('um', sql.NVarChar(sql.MAX), JSON.stringify(c.propios));
    const rs = (await req.query(`
      ${lt.preparar}
      ${ls.preparar}
      SELECT * INTO #b FROM (${base}) x OPTION (RECOMPILE);
      SELECT p.id, p.lista, p.orden, p.sev INTO #p FROM (
        SELECT b.id, b.lista, 0 AS orden, CASE WHEN b.desv > 30 THEN 3 ELSE 2 END AS sev FROM #b b WHERE b.activo = 1 AND b.desv > b.tol
        UNION ALL SELECT b.id, b.lista, 1, CASE WHEN ${spi} < 0.7E0 OR ${cpi} < 0.7E0 THEN 3 ELSE 2 END FROM #b b WHERE @montos = 1 AND b.activo = 1 AND (${spi} < 0.85E0 OR ${cpi} < 0.85E0)
        UNION ALL SELECT b.id, b.lista, 2, CASE WHEN b.du > b.thr * 2 THEN 2 ELSE 1 END FROM #b b WHERE b.activo = 1 AND b.du > b.thr
        UNION ALL SELECT b.id, b.lista, 3, 1 FROM #b b WHERE b.estado = N'Pausado' AND b.est_rev < CAST(@hoy AS date)) p;
      SELECT sev, COUNT_BIG(*) AS n FROM #p GROUP BY sev;
      -- primero los elegidos; después su documento, buscado por clave (unirlo de una vez recorría todos los registros)
      SELECT t.id, t.lista, t.orden, t.sev, CONVERT(char(10), b.fc, 23) AS fc, b.desv, b.avance, b.du, ${spi} AS spi, ${cpi} AS cpi,
        CASE WHEN b.fc IS NULL OR b.base_fin IS NULL THEN NULL ELSE DATEDIFF(day, b.base_fin, b.fc) END AS dfin
      INTO #t FROM (SELECT id, lista, orden, sev, ROW_NUMBER() OVER (PARTITION BY sev ORDER BY id, orden) AS k FROM #p) t
      JOIN #b b ON b.id = t.id WHERE t.k <= @tope OPTION (RECOMPILE);
      SELECT t.id AS ini, t.orden, t.sev, g.datos, t.fc, t.desv, t.avance, t.du, t.spi, t.cpi, t.dfin,
        CASE WHEN t.orden = 0 THEN (SELECT COUNT(*) FROM apih.hitos h WHERE h.ini = t.id AND h.completado = 0 AND TRY_CONVERT(date, NULLIF(LEFT(h.fecha, 10), N''), 23) < CAST(@hoy AS date)) ELSE 0 END AS hv,
        CASE WHEN t.orden = 0 THEN (SELECT COUNT(*) FROM apih.riesgos h WHERE h.ini = t.id AND h.cerrado = 0 ${veRiesgo} AND h.prob * h.imp >= ISNULL((SELECT TOP (1) o.u FROM OPENJSON(@um) WITH (lider nvarchar(200), u int) o
          JOIN apih.iniciativas y ON y.id = t.id WHERE o.lider ${bin} = LOWER(TRIM(y.lider)) ${bin}), @uorg)) ELSE 0 END AS rc
      FROM #t t INNER LOOP JOIN apih.registros g ON g.lista = t.lista COLLATE DATABASE_DEFAULT AND g.id = t.id COLLATE DATABASE_DEFAULT
      ORDER BY t.id, t.orden OPTION (RECOMPILE);
      DROP TABLE #t;
            DROP TABLE #p; DROP TABLE #b;`)).recordsets as any[];
    const porSev: Record<string, number> = {};
    for (const x of rs[0]) porSev[String(x.sev)] = Number(x.n);
    return { porSev, filas: rs[1].map((x: any) => ({ ...x, doc: String(x.datos).slice(3), datos: undefined }) as HallazgoProyecto) };
  }
  /** Dependencias críticas y reglas de roadmap desde el resumen: cuenta todas por severidad y devuelve las primeras `tope` de cada una, en el orden de la referencia */
  async hallazgosRoadmap(c: ConsultaHallazgosRoadmap): Promise<{ porSev: Record<string, number>; porSevDep: Record<string, number>; filas: HallazgoRoadmap[] } | null> {
    if ((await (await this.req()).query('SELECT TOP (1) id FROM apih.resumen_pendiente')).recordset.length) return null;
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos, todo = c.alcance.todo;
    const veIni = todo ? '1 = 1' : porFicha ? `(i.con_ficha = 0 OR i.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const veRiesgo = todo ? '' : porFicha ? `AND h.ficha IN (SELECT N'' ${bin} UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `AND (h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    const enArea = (id: string) => (c.area ? `EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = ${id} AND g.area = @area)` : '1 = 1') + yPersona(id, c.inis);
    const req = await this.req();
    const lt = limite(req, 'tol', c.tolerancia, '@org'), la = limite(req, 'amb', c.amb, '@aorg'), lr = limite(req, 'roj', c.rojo, '@rorg');
    const retorno = 'CASE WHEN @montos = 1 AND r.presupuesto > 0 THEN CASE WHEN (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 < 0 THEN 0 WHEN (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 > 1 THEN 1 ELSE (r.beneficio - r.presupuesto) / r.presupuesto * 100 / 200 END * 75 ELSE 0 END';
    const punto = `CASE WHEN r.pun_base IS NULL THEN 0 ELSE FLOOR((r.pun_base + ${retorno} + CASE WHEN r.lider = N'' THEN 0 ELSE
      CASE WHEN 1 - ISNULL(l.n, 0) / ISNULL(k.c, @cap) < 0 THEN 0 ELSE 1 - ISNULL(l.n, 0) / ISNULL(k.c, @cap) END * 50 END) / 5.0 + 0.5) END`;
    const activa = 'b.es_prop = 0 AND b.estado NOT IN (N\'Finalizado\', N\'Cancelado\', N\'Stand By\')';
    req.input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('hoy', sql.VarChar(10), c.hoy).input('tope', sql.Int, c.tope).input('cap', sql.Int, c.cap).input('montos', sql.Bit, c.veMontos).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []))
      .input('deps', sql.Bit, c.dependencias).input('road', sql.Bit, c.roadmap)
      .input('org', sql.Float, c.tolerancia.org).input('aorg', sql.Float, c.amb.org).input('rorg', sql.Float, c.rojo.org)
      .input('uorg', sql.Int, c.umbral).input('um', sql.NVarChar(sql.MAX), JSON.stringify(c.propios)).input('iniciales', sql.NVarChar(sql.MAX), JSON.stringify(c.iniciales))
      .input('caps', sql.NVarChar(sql.MAX), await this.capsPorLider(c.capPers, c.cap));
    const rs = (await req.query(`
      ${lt.preparar}
      ${la.preparar}
      ${lr.preparar}
      -- lo visible, con el fin proyectado a hoy
      SELECT r.id, r.lista, r.es_prop, r.estado, r.fase, r.rag, r.prioridad, r.lider, r.fin_plan, r.deps, r.desde, r.est_rev, r.sin_sponsor, r.sin_bc, r.presupuesto, r.beneficio, r.pun_base, r.cuenta_atraso,
        CASE WHEN r.inicio LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]%' THEN LEFT(r.inicio, 10) END AS ip,
        CASE WHEN r.sube = 1 AND (r.fc IS NULL OR r.fc < CAST(@hoy AS date)) THEN CAST(@hoy AS date) ELSE r.fc END AS fc
      INTO #b FROM apih.iniciativa_resumen r JOIN apih.iniciativas i ON i.id = r.id AND ${veIni} OPTION (RECOMPILE);
      SELECT b.lider, COUNT_BIG(*) AS n INTO #carga FROM #b b WHERE ${activa} AND b.cuenta_atraso = 1 AND b.lider <> N'' GROUP BY b.lider;
      CREATE TABLE #p (bloque int NOT NULL, clave nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL, sub int NOT NULL, sev int NOT NULL, dep nvarchar(100) COLLATE Latin1_General_BIN2 NULL, rc int NOT NULL, pt int NOT NULL);

      SELECT b.id, CONVERT(int, d.[key]) AS sub, d.value ${bin} AS dep INTO #d FROM #b b CROSS APPLY OPENJSON(b.deps) d WHERE ${activa} AND b.deps <> N'' AND ${enArea('b.id')};
      IF @deps = 1
      BEGIN
        SELECT h.ini, COUNT_BIG(*) AS rc INTO #rc FROM apih.riesgos h
          LEFT JOIN #b y ON y.id = h.ini
          WHERE h.cerrado = 0 ${veRiesgo} AND h.ini IN (SELECT dep FROM #d)
            AND h.prob * h.imp >= ISNULL((SELECT TOP (1) o.u FROM OPENJSON(@um) WITH (lider nvarchar(200), u int) o WHERE o.lider ${bin} = LOWER(TRIM(y.lider)) ${bin}), @uorg)
          GROUP BY h.ini;
        INSERT INTO #p WITH (TABLOCK) SELECT 0, v.id, v.sub, CASE WHEN v.rojo + v.atrasada + CASE WHEN v.rc > 0 THEN 1 ELSE 0 END > 1 THEN 3 ELSE 2 END, v.dep, v.rc, 0
        FROM (SELECT d.id, d.sub, d.dep, CASE WHEN p.rag = N'Rojo' THEN 1 ELSE 0 END AS rojo,
                CASE WHEN p.cuenta_atraso = 1 AND p.fin_plan IS NOT NULL AND DATEDIFF(day, p.fin_plan, p.fc) > ${lt.de('p.lider')} AND p.fc > p.fin_plan THEN 1 ELSE 0 END AS atrasada,
                ISNULL(x.rc, 0) AS rc
              FROM #d d JOIN #b p ON p.id = d.dep LEFT JOIN #rc x ON x.ini = d.dep
              WHERE p.estado NOT IN (CASE WHEN p.es_prop = 1 THEN N'Aprobada' ELSE N'Finalizado' END, CASE WHEN p.es_prop = 1 THEN N'Rechazada' ELSE N'Cancelado' END, N'Retirada', N'Stand By')) v
        WHERE v.rojo + v.atrasada + v.rc > 0;
        -- predecesora cancelada: la dependencia sigue pendiente de resolver (rc = -1 la distingue al redactar)
        INSERT INTO #p WITH (TABLOCK) SELECT 0, d.id, d.sub, 2, d.dep, -1, 0 FROM #d d JOIN #b p ON p.id = d.dep
          WHERE (p.es_prop = 0 AND p.estado = N'Cancelado') OR (p.es_prop = 1 AND p.estado IN (N'Rechazada', N'Retirada'));
      END
      IF @road = 1
      BEGIN
        INSERT INTO #p WITH (TABLOCK) SELECT 1, g.lider, 0, 2, NULL, 0, 0 FROM #carga g LEFT JOIN OPENJSON(@caps) WITH (lider nvarchar(200), c float) k ON k.lider COLLATE DATABASE_DEFAULT = g.lider COLLATE DATABASE_DEFAULT WHERE g.n > ISNULL(k.c, @cap)
          AND EXISTS (SELECT 1 FROM #b b WHERE b.lider = g.lider AND ${activa} AND b.cuenta_atraso = 1 AND ${enArea('b.id')});
        INSERT INTO #p WITH (TABLOCK) SELECT 2, b.id, d.sub, 2, d.dep, 0, 0 FROM #d d JOIN #b b ON b.id = d.id JOIN #b p ON p.id = d.dep
          WHERE p.estado NOT IN (N'Finalizado', N'Cancelado', N'Aprobada', N'Rechazada', N'Retirada', N'Stand By') AND p.fase <> N'' AND p.fase <> N'Cierre'
            AND b.ip < CONVERT(char(10), p.fc, 23) AND b.estado = N'En curso' AND (b.fase IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@iniciales)) OR b.ip > @hoy);
        INSERT INTO #p WITH (TABLOCK) SELECT 2, b.id, 999999, 1, NULL, 0, 0 FROM #b b WHERE ${activa} AND b.cuenta_atraso = 1 AND b.fin_plan IS NOT NULL AND b.fc IS NOT NULL AND ${enArea('b.id')}
          AND DATEPART(year, b.fc) * 4 + DATEPART(quarter, b.fc) > DATEPART(year, b.fin_plan) * 4 + DATEPART(quarter, b.fin_plan);
        INSERT INTO #p WITH (TABLOCK) SELECT 3, t.id, 0, 1, NULL, 0, t.pt FROM (
          SELECT TOP (3) r.id, ${punto} AS pt FROM #b r
          LEFT JOIN (SELECT y.lider, COUNT_BIG(*) AS n FROM #b y WHERE y.es_prop = 0 AND y.lider <> N'' AND y.estado NOT IN (N'Finalizado', N'Cancelado', N'Stand By') GROUP BY y.lider) l ON l.lider = r.lider
          LEFT JOIN OPENJSON(@caps) WITH (lider nvarchar(200), c float) k ON k.lider COLLATE DATABASE_DEFAULT = r.lider COLLATE DATABASE_DEFAULT
          WHERE r.es_prop = 1 AND r.estado = N'Vigente' AND (r.fase = N'Aprobación' OR (r.fase = N'Evaluación' AND ${punto} >= 70)) ORDER BY pt DESC, r.id) t WHERE ${enArea('t.id')};
        SELECT b.id, b.estado, b.fase, b.est_rev, b.sin_sponsor, b.sin_bc, b.presupuesto, b.beneficio, ISNULL(DATEDIFF(day, b.desde, @hoy), 0) AS dias,
          ${la.de('b.lider')} AS amb, ${lr.de('b.lider')} AS roj
          INTO #q FROM #b b WHERE b.es_prop = 1 AND b.estado NOT IN (N'Aprobada', N'Rechazada', N'Retirada', N'Stand By') AND ${enArea('b.id')};
        INSERT INTO #p WITH (TABLOCK) SELECT 4, q.id, 0, CASE WHEN q.dias > q.roj THEN 2 ELSE 1 END, NULL, 0, 0 FROM #q q WHERE q.estado = N'Vigente' AND q.dias > q.amb;
        INSERT INTO #p WITH (TABLOCK) SELECT 4, q.id, 1, 1, NULL, 0, 0 FROM #q q WHERE q.estado = N'En espera' AND q.est_rev < CAST(@hoy AS date);
        INSERT INTO #p WITH (TABLOCK) SELECT 4, q.id, 2, 1, NULL, 0, 0 FROM #q q WHERE q.estado = N'Vigente'
          AND (q.sin_sponsor = 1 OR (q.fase IN (N'Caso de Negocio', N'Aprobación') AND (q.sin_bc = 1 OR @montos = 0 OR NOT (q.presupuesto > 0) OR NOT (q.beneficio > 0))));
        INSERT INTO #p WITH (TABLOCK) SELECT 5, b.id, 0, 1, NULL, 0, 0 FROM #b b JOIN #carga g ON g.lider = b.lider LEFT JOIN OPENJSON(@caps) WITH (lider nvarchar(200), c float) k ON k.lider COLLATE DATABASE_DEFAULT = g.lider COLLATE DATABASE_DEFAULT
          WHERE ${activa} AND b.prioridad = N'Baja' AND b.fase IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@iniciales)) AND g.n > ISNULL(k.c, @cap) AND ${enArea('b.id')};
      END

      SELECT sev, CASE WHEN bloque = 0 THEN 1 ELSE 0 END AS dependencia, COUNT_BIG(*) AS n FROM #p GROUP BY sev, CASE WHEN bloque = 0 THEN 1 ELSE 0 END;
      SELECT * INTO #t FROM (SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.sev, CASE WHEN p.bloque = 0 THEN 1 ELSE 0 END ORDER BY p.bloque, p.pt DESC, p.clave, p.sub) AS k FROM #p p) x WHERE x.k <= @tope;
      SELECT t.bloque, t.clave, t.sub, t.sev, g.datos, t.dep, y.titulo AS depTitulo, t.rc, t.pt, CONVERT(char(10), CASE WHEN t.dep IS NULL THEN b.fc ELSE p.fc END, 23) AS fc,
        CONVERT(char(10), b.fin_plan, 23) AS finPlan, b.ip AS inicio, CAST(CASE WHEN p.rag = N'Rojo' THEN 1 ELSE 0 END AS bit) AS rojo,
        CAST(CASE WHEN p.cuenta_atraso = 1 AND p.fc > p.fin_plan AND DATEDIFF(day, p.fin_plan, p.fc) > ${lt.de('p.lider')} THEN 1 ELSE 0 END AS bit) AS atrasada,
        CASE WHEN p.fc > p.fin_plan THEN DATEDIFF(day, p.fin_plan, p.fc) ELSE 0 END AS desv,
        ISNULL(CASE WHEN t.bloque = 1 THEN (SELECT z.n FROM #carga z WHERE z.lider = t.clave) ELSE cg.n END, 0) AS nl, ISNULL(DATEDIFF(day, b.desde, @hoy), 0) AS dias
      FROM #t t LEFT JOIN #b b ON t.bloque <> 1 AND b.id = t.clave LEFT JOIN #b p ON p.id = t.dep LEFT JOIN apih.iniciativas y ON y.id = t.dep
        LEFT JOIN #carga cg ON cg.lider = b.lider
        LEFT JOIN apih.registros g ON g.lista = b.lista COLLATE DATABASE_DEFAULT AND g.id = b.id COLLATE DATABASE_DEFAULT
      ORDER BY t.bloque, t.pt DESC, t.clave, t.sub OPTION (RECOMPILE);
      SELECT z.lider, z.id, z.titulo FROM (SELECT b.lider, b.id, y.titulo, ROW_NUMBER() OVER (PARTITION BY b.lider ORDER BY b.id) AS k FROM #t t JOIN #b b ON t.bloque = 1 AND b.lider = t.clave JOIN apih.iniciativas y ON y.id = b.id
        WHERE ${activa} AND b.cuenta_atraso = 1) z WHERE z.k <= 10 ORDER BY z.lider, z.id OPTION (RECOMPILE);`)).recordsets as any[];
    const porSev: Record<string, number> = {}, porSevDep: Record<string, number> = {};
    for (const x of rs[0]) { porSev[String(x.sev)] = (porSev[String(x.sev)] ?? 0) + Number(x.n); if (x.dependencia) porSevDep[String(x.sev)] = Number(x.n); }
    const lideres = new Map<string, { inis: string[]; titulos: (string | null)[] }>();
    for (const x of rs[2]) { let l = lideres.get(x.lider); if (!l) lideres.set(x.lider, l = { inis: [], titulos: [] }); l.inis.push(x.id); l.titulos.push(x.titulo); }
    return {
      porSev, porSevDep, filas: rs[1].map((x: any) => ({ ...x, nl: Number(x.nl), doc: x.datos === null ? null : String(x.datos).slice(3), datos: undefined,
        ...(x.bloque === 1 ? lideres.get(x.clave)! : { inis: [], titulos: [] }) }) as HallazgoRoadmap),
    };
  }
  /** Riesgos que disparan una regla de Análisis: cuántos hallazgos hay por severidad y los primeros `tope` de cada una, por id */
  async hallazgosRiesgos(c: ConsultaHallazgosRiesgos): Promise<{ porSev: Record<string, number>; filas: HallazgoRiesgo[] }> {
    const bin = 'COLLATE Latin1_General_BIN2', porFicha = !!c.alcance.proyectos, todo = c.alcance.todo;
    const veRiesgo = todo ? '' : porFicha ? `AND h.ficha IN (SELECT N'' ${bin} UNION SELECT value ${bin} FROM OPENJSON(@proy))`
      : `AND (h.comun = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))))`;
    const veIni = todo ? '1 = 1' : porFicha ? `(y.con_ficha = 0 OR y.id IN (SELECT value ${bin} FROM OPENJSON(@proy)))`
      : `(y.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = y.id AND (a.area = N'Transversal' OR a.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    // un riesgo sin iniciativa visible no se acota por área ni por persona
    const acota = (c.area ? 'EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = i.id AND g.area = @area)' : '1 = 1') + yPersona('i.id', c.inis);
    const enArea = c.area || c.inis ? `AND (i.id IS NULL OR (${acota}))` : '';
    const pedir = async (): Promise<sql.Request> => (await this.req()).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('org', sql.Int, c.umbral).input('tope', sql.Int, c.tope).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []));
    const um: { ini: string; u: number }[] = c.propios.length ? (await (await this.req()).input('l', sql.NVarChar(sql.MAX), JSON.stringify(c.propios))
      .query(`SELECT i.id AS ini, o.u FROM apih.iniciativas i JOIN OPENJSON(@l) WITH (lider nvarchar(200), u int) o ON LOWER(TRIM(i.lider)) ${bin} = o.lider ${bin}`)).recordset : [];
    const u = um.length ? 'CASE WHEN i.id IS NULL THEN @org ELSE ISNULL(o.u, @org) END' : '@org';
    const desde = `FROM apih.riesgos h
      LEFT JOIN (SELECT y.id, y.estado FROM apih.iniciativas y WHERE ${veIni}) i ON i.id = h.ini
      ${um.length ? `LEFT JOIN OPENJSON(@um) WITH (ini nvarchar(100), u int) o ON o.ini ${bin} = h.ini` : ''}
      WHERE h.cerrado = 0 ${veRiesgo} AND (i.id IS NULL OR i.estado NOT IN (N'Finalizado', N'Cancelado', N'Aprobada', N'Rechazada', N'Retirada', N'Stand By')) ${enArea}`;
    const critico = `h.prob * h.imp >= ${u}`, alto = `(${critico} OR h.imp >= 4 OR h.prob >= 4)`, sinMit = `(h.prob * h.imp >= 10 AND h.mit = N'')`;
    const cols = `h.id, h.ini, h.descripcion AS [desc], h.mit, h.estado, h.dueno, h.prob, h.imp, CAST(CASE WHEN i.id IS NULL THEN 0 ELSE 1 END AS bit) AS enM, ${u} AS u`;
    const q = async (s: string): Promise<any[]> => (await (await pedir()).input('um', sql.NVarChar(sql.MAX), JSON.stringify(um)).query(s)).recordset;
    const [n] = await q(`SELECT COUNT_BIG(CASE WHEN ${critico} THEN 1 END) AS criticos, COUNT_BIG(CASE WHEN NOT (${critico}) AND ${alto} THEN 1 END) AS altos, COUNT_BIG(CASE WHEN ${sinMit} THEN 1 END) AS sin_mit ${desde} OPTION (RECOMPILE)`);
    const tres = await q(`SELECT TOP (@tope) ${cols} ${desde} AND ${critico} ORDER BY h.id OPTION (RECOMPILE)`);
    const dos = await q(`SELECT TOP (@tope) ${cols} ${desde} AND ((NOT (${critico}) AND ${alto}) OR ${sinMit}) ORDER BY h.id OPTION (RECOMPILE)`);
    const filas = new Map<string, HallazgoRiesgo>([...tres, ...dos].map(x => [x.id as string, x as HallazgoRiesgo]));
    const porSev: Record<string, number> = {};
    if (Number(n.criticos)) porSev['3'] = Number(n.criticos);
    if (Number(n.altos) + Number(n.sin_mit)) porSev['2'] = Number(n.altos) + Number(n.sin_mit);
    return { porSev, filas: [...filas.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) };
  }
  async hitosPagina(c: ConsultaHitos): Promise<PaginaHitos> {
    const hasta7 = masDias(c.hoy, 7), fin = masDias(c.hoy, 69);
    const fechaOk = `(h.fecha LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]%')`;
    const estado = `CASE WHEN h.completado = 1 THEN 'done' WHEN NOT ${fechaOk} THEN 'ok' WHEN LEFT(h.fecha, 10) < @hoy THEN 'over' WHEN LEFT(h.fecha, 10) <= @h7 THEN 'soon' ELSE 'ok' END`;
    const universo = ["i.estado NOT IN (N'Stand By', N'Cancelado')"];
    if (!c.alcance.todo) universo.push(c.alcance.proyectos
      ? '(i.con_ficha = 0 OR i.id IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@proy)))'
      : "(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = i.id AND (a.area = N'Transversal' OR a.area IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas)))))");
    if (c.area) universo.push('EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = i.id AND g.area = @area)');
    if (c.tipo) universo.push(`i.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    // en dos ramas para que cada una use su índice: responsable propio, o sin responsable en iniciativas que lidera
    if (c.persona) universo.push("h.id IN (SELECT id FROM apih.hitos WHERE resp = @persona UNION ALL SELECT x.id FROM apih.iniciativas y JOIN apih.hitos x ON x.ini = y.id AND x.resp = N'' WHERE y.lider = @persona)");
    const tabla = [...universo];
    if (c.cat || c.sinCat) tabla.push('h.cat = @cat');
    // cada palabra escrita: en el nombre del hito (índice de palabras) o en el título de su iniciativa
    const busca = terminos(c.q), deTitulo: string[] = [];
    for (const [k, t] of busca.entries()) {
      const inis = (await (await this.req()).input('p', sql.NVarChar(61), t + '%')
        .query('SELECT i.id FROM apih.iniciativas i WHERE EXISTS (SELECT 1 FROM apih.palabras(i.titulo) t WHERE t.palabra LIKE @p)')).recordset.map((x: any) => x.id);
      deTitulo.push(JSON.stringify(inis));
      const propias = `SELECT w.id FROM apih.hitos_palabras w WHERE w.palabra LIKE @q${k}`;
      tabla.push(inis.length ? `h.id IN (${propias} UNION ALL SELECT b.id FROM apih.hitos b WHERE b.ini IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@i${k})))` : `h.id IN (${propias})`);
    }
    if (c.ini) tabla.push('h.ini = @ini');
    if (c.resp) tabla.push('h.resp = @resp');
    // el estado se traduce a un tramo de la clave de orden, para buscar en el índice en vez de recorrerlo
    const porEstado: Record<string, string[]> = {
      over: ["h.clave < CONCAT(N'0|', @hoy)"], soon: ["h.clave >= CONCAT(N'0|', @hoy)", "h.clave < CONCAT(N'0|', @h8)"],
      ok: ["h.clave < N'9|'", `(h.clave >= CONCAT(N'0|', @h8) OR NOT ${fechaOk})`], done: ["h.clave >= N'9|'"],
    };
    if (c.est) tabla.push(`${estado} = @est`, ...(porEstado[c.est] ?? []));
    const desde = 'FROM apih.hitos h JOIN apih.iniciativas i ON i.id = h.ini WHERE ';
    const pedir = async (): Promise<sql.Request> => busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%').input(`i${k}`, sql.NVarChar(sql.MAX), deTitulo[k]), await this.req())
      .input('hoy', sql.NVarChar(40), c.hoy).input('h7', sql.NVarChar(40), hasta7).input('h8', sql.NVarChar(40), masDias(c.hoy, 8)).input('fin', sql.NVarChar(40), fin)
      .input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas))
      .input('area', sql.NVarChar(200), c.area).input('persona', sql.NVarChar(200), c.persona).input('cat', sql.NVarChar(100), c.cat)
      .input('ini', sql.NVarChar(100), c.ini).input('resp', sql.NVarChar(200), c.resp).input('est', sql.NVarChar(10), c.est)
      .input('cur', sql.NVarChar(150), c.cursor).input('n', sql.Int, c.limite + 1);
    // en secuencia: dentro de una transacción todo comparte una sola conexión
    const filas = (await (await pedir()).query(`SELECT TOP (@n) h.id, h.ini, i.titulo AS iniTitulo, h.nombre, h.cat, h.fase, h.fecha, h.fecha_real AS fechaReal, h.resp, h.completado, h.clave
      ${desde}${[...tabla, 'h.clave > @cur'].join(' AND ')} ORDER BY h.clave OPTION (RECOMPILE)`)).recordset;
    // Totales y semanas: desde los conteos mantenidos (V011) si los filtros son de alcance, tipo, categoría o estado; si no, sobre las filas filtradas por índice
    const resumen = !c.persona && !c.alcance.proyectos;
    const resumenTabla = resumen && !c.ini && !c.resp && !busca.length;   // iniciativa, responsable y texto no están en los conteos
    const enAlcance = (sel: string) => `EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE ${sel})`;
    const vUni: string[] = ['1 = 1'];
    if (!c.alcance.todo) vUni.push(`(h.alcance = N'' OR ${enAlcance("s.value COLLATE Latin1_General_BIN2 = N'Transversal' OR s.value COLLATE Latin1_General_BIN2 IN (SELECT value COLLATE Latin1_General_BIN2 FROM OPENJSON(@areas))")})`);
    if (c.area) vUni.push(enAlcance('s.value COLLATE Latin1_General_BIN2 = @area'));
    if (c.tipo) vUni.push(`h.es_prop = ${c.tipo === 'prop' ? 1 : 0}`);
    const vTabla = [...vUni, ...(c.cat || c.sinCat ? ['h.cat = @cat'] : []), ...(c.est ? [`${estado} = @est`] : [])];
    const origen = resumen ? 'FROM apih.v_hitos_resumen h WITH (NOEXPAND) WHERE ' : desde;
    const uni = resumen ? vUni : universo, tab = resumen ? vTabla : tabla, contar = resumen ? 'ISNULL(SUM(h.n), 0)' : 'COUNT_BIG(*)';
    const tot = (await (await pedir()).query(`SELECT ${estado} AS k, ${contar} AS n ${origen}${uni.join(' AND ')} GROUP BY ${estado} OPTION (RECOMPILE)`)).recordset;
    const total = (await (await pedir()).query(busca.length
      ? `SELECT COUNT_BIG(*) AS n FROM (SELECT TOP (${TOPE_BUSQUEDA + 1}) 1 AS x ${desde}${tabla.join(' AND ')}) y OPTION (RECOMPILE)`
      : resumenTabla ? `SELECT ${contar} AS n ${origen}${tab.join(' AND ')} OPTION (RECOMPILE)` : `SELECT COUNT_BIG(*) AS n ${desde}${tabla.join(' AND ')} OPTION (RECOMPILE)`)).recordset[0].n;
    const sem = (await (await pedir()).query(`SELECT h.fecha AS f, ${contar} AS n ${origen}${[...uni, 'h.completado = 0', 'h.fecha >= @hoy', 'h.fecha <= @fin'].join(' AND ')} GROUP BY h.fecha OPTION (RECOMPILE)`)).recordset;
    const totales = { over: 0, soon: 0, ok: 0, done: 0 };
    for (const t of tot) totales[t.k as keyof typeof totales] = Number(t.n);
    const semanas = Array.from({ length: 10 }, (_, k) => { const a = masDias(c.hoy, k * 7), b = masDias(a, 6); return sem.filter((x: any) => x.f >= a && x.f <= b).reduce((s: number, x: any) => s + Number(x.n), 0); });
    return { filas: filas.map((x: any) => ({ ...x, completado: !!x.completado })), total: Number(total), totales, semanas };
  }
  /** Página de la bitácora (V012), de lo más nuevo a lo más antiguo. Los permisos se resuelven dentro de la consulta. */
  async bitacoraPagina(c: ConsultaBitacora): Promise<PaginaBitacora> {
    const bin = 'COLLATE Latin1_General_BIN2';
    const enAlcance = (sel: string) => `EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE ${sel})`;
    const deAreas = enAlcance(`s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))`);
    const tipos = `h.tipo IN (SELECT value ${bin} FROM OPENJSON(@tipos))`;
    // restringido a proyectos: se entra por el índice de cada ficha permitida (y las entradas sin ficha), no filtrando todo
    const porFicha = !!c.alcance.proyectos;
    const fichas = `(SELECT N'' COLLATE Latin1_General_BIN2 AS f UNION SELECT value ${bin} FROM OPENJSON(@proy)) p`;
    const alcance = c.alcance.todo || porFicha ? [] : [`(h.comun = 1 OR ${deAreas})`];
    const filtros = [...alcance, tipos];
    if (c.area) filtros.push(`(h.libre = 1 OR ${enAlcance(`s.value ${bin} = @area`)})`);
    if (c.ini) filtros.push(c.ini === '__gen' ? "h.ini = N''" : 'h.ini = @ini');
    if (c.tema) filtros.push('h.tema = @tema');
    if (c.inis) filtros.push(`(h.ini = N'' OR h.ini IN (SELECT value ${bin} FROM OPENJSON(@inis)))`);
    // cada palabra escrita debe iniciar alguna palabra de la entrada o del título de su iniciativa
    const busca = terminos(c.q), deTitulo: string[] = [];
    for (const [k, t] of busca.entries()) {
      const inis = (await (await this.req()).input('p', sql.NVarChar(61), t + '%').query('SELECT i.id FROM apih.iniciativas i WHERE EXISTS (SELECT 1 FROM apih.palabras(i.titulo) t WHERE t.palabra LIKE @p)')).recordset.map((x: any) => x.id);
      deTitulo.push(JSON.stringify(inis));
      // quien no ve montos no encuentra las palabras que solo están en un monto
      const enEntrada = `SELECT w.clave FROM apih.bitacora_palabras w WHERE w.palabra LIKE @q${k}${c.veMontos ? '' : ' AND w.solo_montos = 0'}`;
      filtros.push(inis.length ? `h.clave IN (${enEntrada} UNION ALL SELECT b.clave FROM apih.bitacora b WHERE b.ini IN (SELECT value ${bin} FROM OPENJSON(@i${k})))` : `h.clave IN (${enEntrada})`);
    }
    const donde = (l: string[]) => (l.length ? 'WHERE ' + l.join(' AND ') : '');
    const pedir = async (): Promise<sql.Request> => busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%').input(`i${k}`, sql.NVarChar(sql.MAX), deTitulo[k]), await this.req())
      .input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('tipos', sql.NVarChar(sql.MAX), JSON.stringify(c.tipos))
      .input('area', sql.NVarChar(200), c.area).input('ini', sql.NVarChar(100), c.ini).input('tema', sql.NVarChar(120), c.tema).input('inis', sql.NVarChar(sql.MAX), JSON.stringify(c.inis ?? []))
      .input('cur', sql.NVarChar(150), c.cursor).input('n', sql.Int, c.limite + 1);
    const cols = 'h.id, h.ini, h.tipo, h.tema, h.autor, h.ts, h.texto, h.meta, h.en_pres AS inPres, h.clave';
    const pag = c.cursor ? [...filtros, 'h.clave < @cur'] : filtros;
    const unaFicha = 'apih.bitacora h WITH (FORCESEEK, INDEX(ix_bitacora_ficha))';
    const origen = porFicha ? `${fichas} JOIN ${unaFicha} ON h.ficha = p.f` : 'apih.bitacora h';
    const filas = (await (await pedir()).query(porFicha
      ? `SELECT TOP (@n) x.* FROM ${fichas} CROSS APPLY (SELECT TOP (@n) ${cols} FROM ${unaFicha} ${donde(['h.ficha = p.f', ...pag])} ORDER BY h.clave DESC) x ORDER BY x.clave DESC OPTION (RECOMPILE)`
      : `SELECT TOP (@n) ${cols} FROM apih.bitacora h ${donde(pag)} ORDER BY h.clave DESC OPTION (RECOMPILE)`)).recordset;
    // totales y temas desde los conteos mantenidos cuando los filtros lo permiten
    const resumen = !porFicha && !c.ini && !c.inis && !busca.length;
    const deResumen = [...alcance, tipos, ...(c.tema ? ['h.tema = @tema'] : []), ...(c.area ? [`(h.libre = 1 OR ${enAlcance(`s.value ${bin} = @area`)})`] : [])];
    const total = (await (await pedir()).query(resumen
      ? `SELECT ISNULL(SUM(h.n), 0) AS n FROM apih.v_bitacora_resumen h WITH (NOEXPAND) ${donde(deResumen)} OPTION (RECOMPILE)`
      : busca.length
      // al buscar no se cuenta más allá del tope: una palabra común no obliga a recorrer todas las coincidencias
      ? `SELECT COUNT_BIG(*) AS n FROM (SELECT TOP (${TOPE_BUSQUEDA + 1}) 1 AS x FROM ${origen} ${donde(filtros)}) y OPTION (RECOMPILE)`
      : `SELECT COUNT_BIG(*) AS n FROM ${origen} ${donde(filtros)} OPTION (RECOMPILE)`)).recordset[0].n;
    const temas = (await (await pedir()).query(`SELECT DISTINCT h.tema FROM ${porFicha ? origen : 'apih.v_bitacora_resumen h WITH (NOEXPAND)'} ${donde([...alcance, "h.tema <> N''"])} OPTION (RECOMPILE)`)).recordset;
    return { filas: filas.map((x: any) => ({ ...x, inPres: !!x.inPres })), total: Number(total), temas: temas.map((x: any) => x.tema).sort() };
  }
  async riesgosPagina(c: ConsultaRiesgos): Promise<PaginaRiesgos> {
    const bin = 'COLLATE Latin1_General_BIN2';
    const porFicha = !!c.alcance.proyectos;
    const enAlcance = (sel: string) => `EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE ${sel})`;
    const alcance = c.alcance.todo || porFicha ? [] : [`(h.comun = 1 OR ${enAlcance(`s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))`)})`];
    // filtros de la iniciativa: una sin iniciativa pasa los de área y tipo
    const universo = [...alcance, 'h.sb = 0'];
    if (c.area) universo.push(`(h.libre = 1 OR ${enAlcance(`s.value ${bin} = @area`)})`);
    if (c.tipo) universo.push(`(h.libre = 1 OR h.es_prop = ${c.tipo === 'prop' ? 1 : 0})`);
    const delUniverso = [...universo];
    if (c.persona) universo.push("h.id IN (SELECT id FROM apih.riesgos WHERE dueno = @persona UNION ALL SELECT x.id FROM apih.iniciativas y JOIN apih.riesgos x ON x.ini = y.id AND x.dueno = N'' WHERE y.lider = @persona)");

    // umbral propio de quien lidera: solo para las iniciativas afectadas
    const um: { ini: string; u: number }[] = c.propios.length ? (await (await this.req()).input('l', sql.NVarChar(sql.MAX), JSON.stringify(c.propios))
      .query(`SELECT i.id AS ini, o.u FROM apih.iniciativas i JOIN OPENJSON(@l) WITH (lider nvarchar(200), u int) o ON LOWER(TRIM(i.lider)) ${bin} = o.lider ${bin}`)).recordset : [];
    const unir = um.length ? `LEFT JOIN OPENJSON(@um) WITH (ini nvarchar(100), u int) o ON o.ini ${bin} = h.ini` : '';
    const u = um.length ? 'ISNULL(o.u, @org)' : '@org';
    const e = '(h.prob * h.imp)';
    const NIVEL: Record<string, string> = { 'Crítico': `${e} >= ${u}`, Alto: `${e} < ${u} AND ${e} >= 10`, Medio: `${e} < ${u} AND ${e} < 10 AND ${e} >= 5`, Bajo: `${e} < ${u} AND ${e} < 5` };

    const tabla = [...universo];
    if (c.abiertos) tabla.push('h.cerrado = 0');
    if (c.ini) tabla.push('h.ini = @ini');
    if (c.estado) tabla.push('h.estado = @estado');
    if (c.cat) tabla.push('h.cat = @cat');
    if (c.dueno) tabla.push('h.dueno = @dueno');
    if (c.nivel) tabla.push(NIVEL[c.nivel] ?? '1 = 0');
    if (c.prob || c.imp) tabla.push('h.prob = @prob AND h.imp = @imp', 'h.clave >= @k1 AND h.clave < @k2');   // el tramo de la clave permite ir directo a la celda
    const busca = terminos(c.q), deTitulo: string[] = [];
    for (const [k, t] of busca.entries()) {
      const inis = (await (await this.req()).input('p', sql.NVarChar(61), t + '%').query('SELECT i.id FROM apih.iniciativas i WHERE EXISTS (SELECT 1 FROM apih.palabras(i.titulo) t WHERE t.palabra LIKE @p)')).recordset.map((x: any) => x.id);
      deTitulo.push(JSON.stringify(inis));
      const propias = `SELECT w.id FROM apih.riesgos_palabras w WHERE w.palabra LIKE @q${k}`;
      tabla.push(inis.length ? `h.id IN (${propias} UNION ALL SELECT b.id FROM apih.riesgos b WHERE b.ini IN (SELECT value ${bin} FROM OPENJSON(@i${k})))` : `h.id IN (${propias})`);
    }
    const donde = (l: string[]) => (l.length ? 'WHERE ' + l.join(' AND ') : '');
    const kc = 200000 - c.prob * c.imp;
    const pedir = async (): Promise<sql.Request> => busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%').input(`i${k}`, sql.NVarChar(sql.MAX), deTitulo[k]), await this.req())
      .input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? [])).input('um', sql.NVarChar(sql.MAX), JSON.stringify(um)).input('org', sql.Int, c.umbral)
      .input('area', sql.NVarChar(200), c.area).input('persona', sql.NVarChar(200), c.persona).input('ini', sql.NVarChar(100), c.ini).input('estado', sql.NVarChar(40), c.estado).input('cat', sql.NVarChar(100), c.cat).input('dueno', sql.NVarChar(200), c.dueno)
      .input('prob', sql.Int, c.prob).input('imp', sql.Int, c.imp).input('k1', sql.NVarChar(20), `${kc}|`).input('k2', sql.NVarChar(20), `${kc}}`)
      .input('cur', sql.NVarChar(120), c.cursor).input('n', sql.Int, c.limite + 1);
    const fichas = `(SELECT N'' COLLATE Latin1_General_BIN2 AS f UNION SELECT value ${bin} FROM OPENJSON(@proy)) p`;
    const unaFicha = 'apih.riesgos h WITH (FORCESEEK, INDEX(ix_riesgos_ficha))';
    const origen = porFicha ? `${fichas} JOIN ${unaFicha} ON h.ficha = p.f` : 'apih.riesgos h';
    const q = async (s: string): Promise<any[]> => (await (await pedir()).query(s)).recordset;

    const cols = `h.id, h.ini, h.descripcion AS [desc], h.cat, h.prob, h.imp, ${u} AS u, h.mit, h.dueno, h.estado, h.clave, (SELECT i.titulo FROM apih.iniciativas i WHERE i.id = h.ini) AS iniTitulo`;
    const pag = c.cursor ? [...tabla, 'h.clave > @cur'] : tabla;
    const filas = await q(porFicha
      ? `SELECT TOP (@n) x.* FROM ${fichas} CROSS APPLY (SELECT TOP (@n) ${cols} FROM ${unaFicha} ${unir} ${donde(['h.ficha = p.f', ...pag])} ORDER BY h.clave) x ORDER BY x.clave OPTION (RECOMPILE)`
      : `SELECT TOP (@n) ${cols} FROM apih.riesgos h ${unir} ${donde(pag)} ORDER BY h.clave OPTION (RECOMPILE)`);

    // grupos para matriz y totales: desde los conteos mantenidos, corrigiendo las iniciativas con umbral propio
    const g = 'h.estado, h.cat, h.prob, h.imp';
    const resumen = !porFicha && !c.persona;
    let grupos: any[];
    if (resumen) {
      grupos = await q(`SELECT ${g}, @org AS u, SUM(h.n) AS n FROM apih.v_riesgos_resumen h WITH (NOEXPAND) ${donde(universo)} GROUP BY ${g} OPTION (RECOMPILE)`);
      if (um.length) {
        const aparte = await q(`SELECT ${g}, o.u, COUNT_BIG(*) AS n FROM OPENJSON(@um) WITH (ini nvarchar(100), u int) o JOIN apih.riesgos h ON h.ini = o.ini ${bin} ${donde(universo)} GROUP BY ${g}, o.u OPTION (RECOMPILE)`);
        grupos = [...grupos, ...aparte, ...aparte.map(x => ({ ...x, u: c.umbral, n: -Number(x.n) }))];
      }
    } else grupos = await q(`SELECT ${g}, ${u} AS u, COUNT_BIG(*) AS n FROM ${origen} ${unir} ${donde(universo)} GROUP BY ${g}${um.length ? ', o.u' : ''} OPTION (RECOMPILE)`);

    // el total de la tabla sale de los grupos salvo que haya filtros que no están en ellos
    let total: number | null = null;
    if (busca.length) total = Number((await q(`SELECT COUNT_BIG(*) AS n FROM (SELECT TOP (${TOPE_BUSQUEDA + 1}) 1 AS x FROM ${origen} ${unir} ${donde(tabla)}) y OPTION (RECOMPILE)`))[0].n);
    else if (c.ini || c.dueno) total = Number((await q(`SELECT COUNT_BIG(*) AS n FROM ${origen} ${unir} ${donde(tabla)} OPTION (RECOMPILE)`))[0].n);

    const porIni = await q(`SELECT TOP (6) h.ini, (SELECT i.titulo FROM apih.iniciativas i WHERE i.id = h.ini) AS titulo, SUM(h.v) AS v FROM ${resumen
      ? `apih.v_riesgos_ini h WITH (NOEXPAND) ${donde([...universo, "h.ini <> N''"])}`
      : `(SELECT h.ini, h.prob * h.imp AS v FROM ${origen} ${donde([...universo, 'h.cerrado = 0', "h.ini <> N''"])}) h`} GROUP BY h.ini ORDER BY SUM(h.v) DESC, h.ini OPTION (RECOMPILE)`);
    const duenos = await q(`SELECT DISTINCT h.dueno FROM ${porFicha ? origen : 'apih.v_riesgos_duenos h WITH (NOEXPAND)'} ${donde([...alcance, "h.dueno <> N''"])} OPTION (RECOMPILE)`);
    return { filas, total, grupos: grupos.map(x => ({ estado: x.estado, cat: x.cat, prob: x.prob, imp: x.imp, u: x.u, n: Number(x.n) })), porIni: porIni.map(x => ({ ini: x.ini, titulo: x.titulo, v: Number(x.v) })), duenos: duenos.map(x => x.dueno).sort() };
  }
  async tramitesPagina(c: ConsultaTramites): Promise<PaginaTramites> {
    const bin = 'COLLATE Latin1_General_BIN2';
    const porFicha = !!c.alcance.proyectos;
    const enAlcance = (sel: string) => `EXISTS (SELECT 1 FROM STRING_SPLIT(h.alcance, N',') s WHERE ${sel})`;
    const permiso = c.alcance.todo || porFicha ? [] : [`(h.comun = 1 OR ${enAlcance(`s.value ${bin} = N'Transversal' OR s.value ${bin} IN (SELECT value ${bin} FROM OPENJSON(@areas))`)})`];
    const vivos = ['h.clase = @clase', ...permiso, 'h.sb = 0'];
    const universo = [...vivos];
    if (c.area) universo.push(`(h.libre = 1 OR EXISTS (SELECT 1 FROM STRING_SPLIT(h.areas, N',') s WHERE s.value ${bin} = @area))`);
    if (c.persona) universo.push(`h.num IN (SELECT num FROM apih.tramites WHERE clase = @clase AND persona = @persona UNION ALL SELECT x.num FROM apih.iniciativas y JOIN apih.tramites x ON x.ini = y.id AND x.clase = @clase AND x.persona = N'' WHERE y.lider = @persona)`);
    const deMi = 'h.persona = @yo', meDeben = 'h.de = @yo AND h.persona <> @yo';

    // un punto de acta puede nombrar una iniciativa que la persona no ve: ni su título se entrega ni se busca por él
    const veIni = c.alcance.todo ? '1 = 1' : porFicha ? `i.id IN (SELECT value ${bin} FROM OPENJSON(@proy))`
      : `(i.comun = 1 OR EXISTS (SELECT 1 FROM apih.iniciativa_areas g WHERE g.ini = i.id AND (g.area = N'Transversal' OR g.area IN (SELECT value ${bin} FROM OPENJSON(@areas)))))`;
    const tabla = [...universo];
    if (c.clase === 'acu' && c.vista !== 'todos') tabla.push(c.vista === 'debo' ? deMi : meDeben);
    // en compromisos el filtro es abierto/cerrado, que es el primer carácter de la clave
    if (c.estado) tabla.push(c.clase === 'acu' ? (c.estado === 'Abierto' ? "h.clave < N'1|'" : "h.clave >= N'1|'") : 'h.estado = @estado');
    if (c.tipo) tabla.push('h.tipo = @tipo');
    if (c.ini) tabla.push(c.ini === '__gen' ? "h.ini = N''" : 'h.ini = @ini');
    const busca = terminos(c.q), deTitulo: string[] = [];
    for (const [k, t] of busca.entries()) {
      const inis = (await (await this.req()).input('p', sql.NVarChar(61), t + '%').input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
        .query(`SELECT i.id FROM apih.iniciativas i WHERE ${veIni} AND EXISTS (SELECT 1 FROM apih.palabras(i.titulo) t WHERE t.palabra LIKE @p)`)).recordset.map((x: any) => x.id);
      deTitulo.push(JSON.stringify(inis));
      const propias = `SELECT w.num FROM apih.tramites_palabras w WHERE w.palabra LIKE @q${k}`;
      tabla.push(inis.length ? `h.num IN (${propias} UNION ALL SELECT b.num FROM apih.tramites b WHERE b.ini IN (SELECT value ${bin} FROM OPENJSON(@i${k})))` : `h.num IN (${propias})`);
    }
    const donde = (l: string[]) => 'WHERE ' + l.join(' AND ');
    const pedir = async (): Promise<sql.Request> => busca.reduce((r, t, k) => r.input(`q${k}`, sql.NVarChar(61), t + '%').input(`i${k}`, sql.NVarChar(sql.MAX), deTitulo[k]), await this.req())
      .input('clase', sql.NVarChar(3), c.clase).input('areas', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.areas)).input('proy', sql.NVarChar(sql.MAX), JSON.stringify(c.alcance.proyectos ?? []))
      .input('area', sql.NVarChar(200), c.area).input('persona', sql.NVarChar(200), c.persona).input('yo', sql.NVarChar(200), c.yo).input('ini', sql.NVarChar(100), c.ini).input('estado', sql.NVarChar(40), c.estado).input('tipo', sql.NVarChar(100), c.tipo)
      .input('cur', sql.NVarChar(300), c.cursor).input('n', sql.Int, c.limite + 1);
    const q = async (s: string): Promise<any[]> => (await (await pedir()).query(s)).recordset;
    const fichas = `(SELECT N'' COLLATE Latin1_General_BIN2 AS f UNION SELECT value ${bin} FROM OPENJSON(@proy)) p`;
    const unaFicha = 'apih.tramites h WITH (FORCESEEK, INDEX(ix_tramites_ficha))';
    const origen = porFicha ? `${fichas} JOIN ${unaFicha} ON h.clase = @clase AND h.ficha = p.f` : 'apih.tramites h';

    const pag = c.cursor ? [...tabla, 'h.clave > @cur'] : tabla;
    const cols = 'h.num, h.origen, h.reg, h.k, h.pos, h.id, h.ini, h.clave';
    const elegidas = porFicha
      ? `SELECT TOP (@n) x.* FROM ${fichas} CROSS APPLY (SELECT TOP (@n) ${cols} FROM ${unaFicha} ${donde(['h.clase = @clase', 'h.ficha = p.f', ...pag])} ORDER BY h.clave) x ORDER BY x.clave`
      : `SELECT TOP (@n) ${cols} FROM apih.tramites h ${donde(pag)} ORDER BY h.clave`;
    // primero se eligen las filas por índice y recién después se lee el registro de cada una
    const filas = await q(`SELECT e.origen, e.reg, e.k, e.pos, e.id, e.clave, r.datos, (SELECT i.titulo FROM apih.iniciativas i WHERE i.id = e.ini AND ${veIni}) AS iniTitulo
      FROM (${elegidas}) e JOIN apih.registros r ON r.lista = e.origen COLLATE DATABASE_DEFAULT AND r.id = e.reg COLLATE DATABASE_DEFAULT ORDER BY e.clave OPTION (RECOMPILE)`);

    // contadores: desde los conteos mantenidos; las vistas propias («debo», «me deben») salen del índice por persona
    const globales = c.clase === 'acu' ? universo : vivos;
    const resumen = !porFicha && !(c.clase === 'acu' && c.persona);
    const fecha = c.clase === 'acu' ? 'h.fkpi' : "N''";
    const g = `h.tipo, h.estado, h.abierto${c.clase === 'acu' ? ', h.fkpi' : ''}`;
    const grupos = await q(resumen
      ? `SELECT h.tipo, h.estado, h.abierto, ${fecha} AS fecha, SUM(h.n) AS n FROM apih.v_tramites_resumen h WITH (NOEXPAND) ${donde(globales)} GROUP BY ${g} OPTION (RECOMPILE)`
      : `SELECT h.tipo, h.estado, h.abierto, ${fecha} AS fecha, COUNT_BIG(*) AS n FROM ${origen} ${donde(globales)} GROUP BY ${g} OPTION (RECOMPILE)`);
    const propias = async (cond: string): Promise<any[]> => c.clase !== 'acu' ? [] : q(`SELECT h.tipo, h.estado, h.abierto, ${fecha} AS fecha, COUNT_BIG(*) AS n FROM ${origen} ${donde([...universo, cond])} GROUP BY ${g} OPTION (RECOMPILE)`);
    const debo = await propias(deMi), deben = await propias(meDeben);

    // el total de la tabla sale de los contadores salvo que haya filtros que no están en ellos
    const enContadores = !busca.length && !c.ini && (c.clase === 'acu' || (!c.area && !c.persona));
    const total = enContadores ? null : Number((await q(busca.length
      ? `SELECT COUNT_BIG(*) AS n FROM (SELECT TOP (${TOPE_BUSQUEDA + 1}) 1 AS x FROM ${origen} ${donde(tabla)}) y OPTION (RECOMPILE)`
      : `SELECT COUNT_BIG(*) AS n FROM ${origen} ${donde(tabla)} OPTION (RECOMPILE)`))[0].n);
    const num = (l: any[]) => l.map(x => ({ tipo: x.tipo, estado: x.estado, abierto: !!x.abierto, fecha: x.fecha, n: Number(x.n) }));
    return { filas, total, grupos: num(grupos), debo: num(debo), deben: num(deben) };
  }
  async ping(): Promise<boolean> { try { await (await this.conectar()).request().query('SELECT 1 AS ok'); return true; } catch { return false; } }

  /** tools/migrar.mjs registra cada migración aplicada (V035 permite leerla); si no se puede leer, la base está atrasada */
  async esquemaAlDia(): Promise<boolean> {
    const r = await (await this.conectar()).request().query(`SELECT MAX(TRY_CONVERT(int, SUBSTRING(version, 2, CHARINDEX(N'__', version) - 2))) AS v FROM dbo.__apih_migraciones WHERE version LIKE N'V[0-9]%[_][_]%'`);
    return Number(r.recordset[0]?.v ?? 0) >= ESQUEMA_MINIMO;
  }

  async yaAplicada(email: string, op: string): Promise<boolean> {
    const r = await (await this.req()).input('e', sql.NVarChar(200), email).input('o', sql.NVarChar(80), op).query('SELECT 1 AS ok FROM apih.operaciones WHERE email=@e AND op=@o');
    return r.recordset.length > 0;
  }

  async commit(cs: Cambio[]): Promise<void> {
    const propia = !this.tx.getStore();
    const t = this.tx.getStore() ?? new sql.Transaction(await this.conectar());
    if (propia) await t.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const rq = () => new sql.Request(t);
      const resumenes = new Map<string, Resumen | null>();
      for (const c of cs) {
        switch (c.t) {
          case 'put': {
            const r = c.row;
            const q = rq().input('l', sql.NVarChar(40), r.lista).input('i', sql.NVarChar(100), r.id).input('d', sql.NVarChar(sql.MAX), r.datos).input('a', sql.DateTime2(3), new Date(r.actualizado))
              .input('m', sql.NVarChar(200), r.modificado_por).input('ar', sql.NVarChar(400), r.area).input('p', sql.NVarChar(200), r.propietario);
            const insertar = 'INSERT INTO apih.registros(lista,id,datos,actualizado,modificado_por,area,propietario) VALUES(@l,@i,@d,@a,@m,@ar,@p);';
            // un alta nunca sobrescribe: si la base ya tiene ese id (también con otras mayúsculas), falla
            if (c.nuevo) await q.query(insertar).catch((e: any) => { throw e?.number === 2627 || e?.number === 2601 ? new ApihError(`el id «${r.id}» ya existe`, '23505') : e; });
            else await q.query(`UPDATE apih.registros SET datos=@d, actualizado=@a, modificado_por=@m, area=@ar, propietario=@p WHERE lista=@l AND id=@i;
                           IF @@ROWCOUNT = 0 ${insertar}`);
            const publico = r.lista === 'APIH_Bitacora' ? textoPublico(r.datos) : null;
            if (publico !== null) await rq().input('i', sql.NVarChar(100), r.id).input('t', sql.NVarChar(sql.MAX), publico).query('UPDATE apih.bitacora SET texto_pub=@t WHERE id=@i AND texto_pub IS NULL');
            break;
          }
          case 'del': await rq().input('l', sql.NVarChar(40), c.lista).input('i', sql.NVarChar(100), c.id).query('DELETE FROM apih.registros WHERE lista=@l AND id=@i'); break;
          case 'perfil': {
            const p = c.perfil;
            await rq().input('e', sql.NVarChar(200), p.email).input('n', sql.NVarChar(200), p.nombre).input('r', sql.NVarChar(10), p.rol).input('ar', sql.NVarChar(20), p.app_rol)
              .input('as', sql.NVarChar(sql.MAX), JSON.stringify(p.areas)).input('vt', sql.Bit, p.ve_todo).input('vm', sql.Bit, p.ve_montos).input('g', sql.Bit, p.gobierna).input('ac', sql.Bit, p.activo)
              .input('ca', sql.NVarChar(200), p.cargo).input('cp', sql.Int, p.capacidad).input('pr', sql.NVarChar(sql.MAX), JSON.stringify(p.proyectos)).input('pe', sql.Bit, p.pendiente).input('so', sql.DateTime2(3), p.solicitado ? new Date(p.solicitado) : null)
              .query(`UPDATE apih.perfiles SET nombre=@n, rol=@r, app_rol=@ar, areas=@as, ve_todo=@vt, ve_montos=@vm, gobierna=@g, activo=@ac, cargo=@ca, capacidad=@cp, proyectos=@pr, pendiente=@pe, solicitado=@so WHERE email=@e;
                      IF @@ROWCOUNT = 0 INSERT INTO apih.perfiles(email,nombre,rol,app_rol,areas,ve_todo,ve_montos,gobierna,activo,cargo,capacidad,proyectos,pendiente,solicitado) VALUES(@e,@n,@r,@ar,@as,@vt,@vm,@g,@ac,@ca,@cp,@pr,@pe,@so);`);
            break;
          }
          case 'sesion':
            if (c.como) await rq().input('a', sql.NVarChar(200), c.admin).input('c', sql.NVarChar(200), c.como).input('h', sql.DateTime2(3), new Date(c.hasta!))
              .query('UPDATE apih.sesion_como SET como=@c, hasta=@h WHERE admin=@a; IF @@ROWCOUNT = 0 INSERT INTO apih.sesion_como(admin,como,hasta) VALUES(@a,@c,@h);');
            else await rq().input('a', sql.NVarChar(200), c.admin).query('DELETE FROM apih.sesion_como WHERE admin=@a');
            break;
          case 'audit': {
            const a = c.entry;
            await rq().input('ts', sql.DateTime2(3), new Date(a.ts)).input('e', sql.NVarChar(200), a.email).input('ac', sql.NVarChar(80), a.accion.slice(0, 80)).input('l', sql.NVarChar(40), a.lista).input('i', sql.NVarChar(100), a.id_registro)
              .input('ar', sql.NVarChar(400), a.area).input('tm', sql.Bit, a.toco_montos).input('cm', sql.NVarChar(sql.MAX), a.campos ? JSON.stringify(a.campos) : null)
              .query('INSERT INTO apih.auditoria(ts,email,accion,lista,id_registro,area,toco_montos,campos) VALUES(@ts,@e,@ac,@l,@i,@ar,@tm,@cm)');
            break;
          }
          case 'audit_campos':
            await rq().input('l', sql.NVarChar(40), c.lista).input('i', sql.NVarChar(100), c.id).input('cm', sql.NVarChar(sql.MAX), JSON.stringify(c.campos))
              .query(`UPDATE apih.auditoria SET campos=@cm WHERE n = (SELECT MAX(n) FROM apih.auditoria WHERE lista=@l AND id_registro=@i AND accion='update')`);
            break;
          case 'resumen':
            resumenes.set(c.id, c.r);   // se escriben juntos al final
            break;
          case 'tenedor': {
            const q = rq().input('id', sql.NVarChar(100), c.id);
            const borra = 'DELETE FROM apih.tenedores_pendiente WHERE id=@id; DELETE FROM apih.tenedores WHERE id=@id;';
            if (!c.r) { await q.query(borra); break; }
            const cols = c.r.h.map((v, k) => { q.input(`h${k}`, sql.TinyInt, v); return k < 8 ? `h_on${k}` : `h_off${k - 8}`; });
            await q.input('con', sql.TinyInt, c.r.on).input('sin', sql.TinyInt, c.r.off).input('ll', sql.Bit, c.r.lleno)
              .query(`${borra} INSERT INTO apih.tenedores (id, con, sin, lleno, ${cols.join(', ')}) VALUES (@id, @con, @sin, @ll, ${c.r.h.map((_, k) => `@h${k}`).join(', ')});`);
            break;
          }
          case 'meta_claves':
            await rq().query('DELETE FROM apih.claves_monto');
            for (const k of c.claves) await rq().input('k', sql.NVarChar(80), k).query('INSERT INTO apih.claves_monto(clave) VALUES(@k)');
            break;
          case 'operacion':
            await rq().input('e', sql.NVarChar(200), c.email).input('o', sql.NVarChar(80), c.op)
              .query('DELETE FROM apih.operaciones WHERE email=@e AND creada < DATEADD(day, -2, SYSUTCDATETIME()); INSERT INTO apih.operaciones(email,op) VALUES(@e,@o);');
            break;
          case 'meta_dominios':
            await rq().query('DELETE FROM apih.dominios');
            for (const k of c.dominios) await rq().input('k', sql.NVarChar(200), k).query('INSERT INTO apih.dominios(dominio) VALUES(@k)');
            break;
        }
      }
      if (resumenes.size) await escribirResumenes(rq(), resumenes);
      if (propia) await t.commit();
    } catch (e) { if (propia) await t.rollback().catch(() => undefined); throw e; }
  }

  /** Cola local (evita agotar el pool) + bloqueo de aplicación en la base (serializa entre instancias). La transacción se confirma al terminar `fn`. */
  enTransaccion(): boolean { return !!this.tx.getStore(); }
  exclusivo<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.cola.then(() => this.conLock(fn), () => this.conLock(fn));
    this.cola = p.catch(() => undefined);
    return p;
  }
  private async conLock<T>(fn: () => Promise<T>): Promise<T> {
    for (let intento = 0; ; intento++) {
      try { return await this.unaVez(fn); } catch (e) {
        if (intento >= this.reintentos || !esTransitorio(e)) throw e;
        await dormir(this.esperas[Math.min(intento, this.esperas.length - 1)] ?? 0);
      }
    }
  }
  private async unaVez<T>(fn: () => Promise<T>): Promise<T> {
    const pool = await this.conectar(), t = new sql.Transaction(pool);
    await t.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const r = await new sql.Request(t).input('ms', sql.Int, this.esperaBloqueo).query(`DECLARE @r int; EXEC @r = sp_getapplock @Resource='apih_escritura', @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=@ms; SELECT @r AS r;`);
      if ((r.recordset[0].r as number) < 0) throw Object.assign(new Error('APIH: el sistema está ocupado, intenta de nuevo'), { status: 503, ocupado: true });
      const out = await this.tx.run(t, fn);
      // si la confirmación falla no se sabe si quedó escrita: no se reintenta (podría duplicar)
      await t.commit().catch((e: unknown) => { throw Object.assign(new Error('APIH: no se pudo confirmar si se guardó: revisa antes de repetirlo', { cause: e }), { status: 503 }); });
      return out;
    } catch (e) { await t.rollback().catch(() => undefined); throw e; }
  }
  async cerrar(): Promise<void> { await this.pool.close(); }
}
