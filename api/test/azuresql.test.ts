/* V3 · adaptador Azure SQL con un doble de prueba de `mssql`: transacciones, bloqueo de aplicación, rollback, serialización y mapeo de filas.
   No prueba SQL real (eso lo hace test/azuresql.integ.test.ts contra una base de verdad); prueba el control de flujo del adaptador. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => {
  const st: { log: string[]; lock: number; falla: RegExp | null; respuestas: [RegExp, any[]][]; pausa: Promise<void> | null; niveles: any[]; fallas: any[] } = { log: [], lock: 0, falla: null, respuestas: [], pausa: null, niveles: [], fallas: [] };
  return st;
});

vi.mock('mssql', () => {
  const tipo = (n: string) => Object.assign((x?: any) => ({ n, x }), { n });
  class Request {
    p: Record<string, any> = {};
    constructor(public tx?: any) {}
    input(k: string, _t: any, v: any) { this.p[k] = v; return this; }
    async query(t: string) {
      h.log.push(`${this.tx ? 'tx' : 'pool'}:${t.replace(/\s+/g, ' ').trim().slice(0, 60)}`);
      if (h.pausa && /sp_getapplock/.test(t) === false && /FIN_PAUSA/.test(t)) await h.pausa;
      if (h.falla && h.falla.test(t)) throw new Error('fallo de prueba');
      if (/sp_getapplock/.test(t) && h.fallas.length) throw h.fallas.shift();
      if (/sp_getapplock/.test(t)) return { recordset: [{ r: h.lock }] };
      for (const [re, rs] of h.respuestas) if (re.test(t)) return { recordset: rs };
      return { recordset: [] };
    }
  }
  class Transaction {
    constructor(public pool: any) {}
    async begin(nivel?: any) { h.niveles.push(nivel); h.log.push('begin'); }
    async commit() { h.log.push('commit'); }
    async rollback() { h.log.push('rollback'); }
  }
  class ConnectionPool {
    constructor(public cfg: any) {}
    async connect() { h.log.push('connect'); return this; }
    request() { return new Request(); }
    async close() { h.log.push('close'); }
  }
  const sql = { ConnectionPool, Transaction, Request, NVarChar: tipo('NVarChar'), Int: tipo('Int'), Bit: tipo('Bit'), DateTime2: tipo('DateTime2'), MAX: 'MAX', ISOLATION_LEVEL: { SERIALIZABLE: 'SERIALIZABLE' } };
  return { default: sql };
});

import { AzureSqlBackend, esTransitorio } from '../src/store/azuresql.js';
import type { Row } from '../src/store/types.js';

const nuevo = () => new AzureSqlBackend({ servidor: 's', base: 'b', identidadAdministrada: false, usuario: 'u', clave: 'c', esperasMs: [1, 1] });
const fila = (id: string): Row => ({ lista: 'APIH_Hitos', id, datos: 'p1.{}', actualizado: '2026-10-29T10:00:00.000Z', modificado_por: 'a@x.cl', area: null, propietario: null });
beforeEach(() => { h.log.length = 0; h.lock = 0; h.falla = null; h.respuestas = []; h.pausa = null; h.niveles = []; h.fallas = []; });

describe('exclusivo (sp_getapplock dentro de una transacción)', () => {
  it('abre la transacción, toma el bloqueo exclusivo, ejecuta y confirma', async () => {
    const b = nuevo();
    const r = await b.exclusivo(async () => { await b.commit([{ t: 'del', lista: 'APIH_Hitos', id: 'H1' }]); return 42; });
    expect(r).toBe(42);
    expect(h.log).toEqual(['connect', 'begin', expect.stringMatching(/^tx:DECLARE @r int; EXEC @r = sp_getapplock/), 'tx:DELETE FROM apih.registros WHERE lista=@l AND id=@i', 'commit']);
  });
  it('si la función falla hace rollback, no confirma y propaga el error', async () => {
    const b = nuevo();
    await expect(b.exclusivo(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(h.log).toContain('rollback'); expect(h.log).not.toContain('commit');
  });
  it('si no obtiene el bloqueo responde 503 «sistema ocupado» y revierte', async () => {
    h.lock = -1;
    const b = nuevo();
    await expect(b.exclusivo(async () => 1)).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/ocupado/) });
    expect(h.log).toContain('rollback'); expect(h.log).not.toContain('commit');
  });
  it('dos escrituras simultáneas se ejecutan una después de la otra (la segunda no empieza hasta confirmar la primera)', async () => {
    const b = nuevo();
    let liberar!: () => void; h.pausa = new Promise(r => { liberar = r; });
    const a = b.exclusivo(async () => { h.log.push('A:inicio'); await h.pausa; h.log.push('A:fin'); return 'a'; });
    const c = b.exclusivo(async () => { h.log.push('C:inicio'); return 'c'; });
    await new Promise(r => setTimeout(r, 20));
    expect(h.log).not.toContain('C:inicio');   // C espera a A
    liberar();
    expect(await Promise.all([a, c])).toEqual(['a', 'c']);
    const i = (x: string) => h.log.indexOf(x);
    expect(i('A:fin')).toBeLessThan(i('C:inicio'));
    expect(h.log.filter(x => x === 'commit').length).toBe(2);
  });
  it('un fallo de una escritura no bloquea a la siguiente', async () => {
    const b = nuevo();
    await expect(b.exclusivo(async () => { throw new Error('x'); })).rejects.toThrow();
    expect(await b.exclusivo(async () => 'ok')).toBe('ok');
  });
});

describe('commit', () => {
  it('fuera de exclusivo abre y confirma su propia transacción', async () => {
    const b = nuevo();
    await b.commit([{ t: 'put', row: fila('H1'), nuevo: false }]);
    expect(h.log).toEqual(['connect', 'begin', expect.stringMatching(/^tx:UPDATE apih\.registros SET datos=@d/), 'commit']);
  });
  it('si una sentencia falla revierte todo y relanza', async () => {
    const b = nuevo(); h.falla = /DELETE FROM apih\.registros/;
    await expect(b.commit([{ t: 'put', row: fila('H1'), nuevo: true }, { t: 'del', lista: 'APIH_Hitos', id: 'H2' }])).rejects.toThrow('fallo de prueba');
    expect(h.log.slice(-1)).toEqual(['rollback']); expect(h.log).not.toContain('commit');
  });
  it('cubre todos los tipos de cambio en el orden recibido', async () => {
    const b = nuevo();
    await b.commit([
      { t: 'put', row: fila('H1'), nuevo: false }, { t: 'del', lista: 'APIH_Hitos', id: 'H2' },
      { t: 'perfil', perfil: { email: 'a@x.cl', nombre: 'A', rol: 'editor', app_rol: 'Colaborador', areas: ['TI'], ve_todo: false, ve_montos: false, gobierna: false, activo: true, cargo: '', capacidad: null, proyectos: [], pendiente: false, solicitado: null } },
      { t: 'sesion', admin: 'a@x.cl', como: 'b@x.cl', hasta: '2026-10-30T00:00:00.000Z' }, { t: 'sesion', admin: 'a@x.cl', como: null },
      { t: 'audit', entry: { ts: '2026-10-29T10:00:00.000Z', email: 'a@x.cl', accion: 'update', lista: 'APIH_Hitos', id_registro: 'H1', area: null, toco_montos: false, campos: ['nombre'] } },
      { t: 'audit_campos', lista: 'APIH_Hitos', id: 'H1', campos: ['nombre'] },
      { t: 'meta_claves', claves: ['presupuesto', 'gastado'] }, { t: 'meta_dominios', dominios: ['aramark.cl'] },
    ]);
    const q = h.log.filter(x => x.startsWith('tx:')).map(x => `${x.slice(3).split(' ')[0]} ${(x.match(/apih\.\w+/) ?? [''])[0]}`);
    expect(q).toEqual(['UPDATE apih.registros', 'DELETE apih.registros', 'UPDATE apih.perfiles', 'UPDATE apih.sesion_como', 'DELETE apih.sesion_como', 'INSERT apih.auditoria', 'UPDATE apih.auditoria',
      'DELETE apih.claves_monto', 'INSERT apih.claves_monto', 'INSERT apih.claves_monto', 'DELETE apih.dominios', 'INSERT apih.dominios']);
  });
  it('dentro de exclusivo usa la transacción en curso (no abre otra)', async () => {
    const b = nuevo();
    await b.exclusivo(async () => { await b.commit([{ t: 'del', lista: 'L', id: '1' }]); await b.commit([{ t: 'del', lista: 'L', id: '2' }]); });
    expect(h.log.filter(x => x === 'begin').length).toBe(1);
    expect(h.log.filter(x => x === 'commit').length).toBe(1);
  });
});

describe('lecturas y utilidades', () => {
  it('mapea filas, perfiles y auditoría desde los conjuntos de resultados', async () => {
    const b = nuevo();
    h.respuestas = [
      [/FROM apih\.registros WHERE lista = @l AND id = @i/, [{ lista: 'L', id: '1', datos: 'p1.{}', actualizado: new Date('2026-10-29T10:00:00Z'), modificado_por: null, area: 'TI', propietario: null }]],
      [/FROM apih\.registros WHERE lista = @l ORDER BY id/, [{ lista: 'L', id: '1', datos: 'p1.{}', actualizado: '2026-10-29T10:00:00Z', modificado_por: 'a', area: null, propietario: null }]],
      [/FROM apih\.perfiles/, [{ email: 'a@x.cl', nombre: null, rol: 'editor', app_rol: 'Colaborador', areas: '["TI"]', ve_todo: 0, ve_montos: 1, gobierna: 0, activo: 1, cargo: null, capacidad: null, proyectos: null, pendiente: 0, solicitado: null }]],
      [/FROM apih\.auditoria/, [{ n: '7', ts: new Date('2026-10-29T10:00:00Z'), email: 'a', accion: 'update', lista: 'L', id_registro: '1', area: null, toco_montos: 1, campos: '["x"]' }]],
      [/FROM apih\.sesion_como/, [{ admin: 'a', como: 'b', hasta: new Date('2026-10-30T00:00:00Z') }]],
    ];
    expect(await b.loadRow('L', '1')).toMatchObject({ id: '1', area: 'TI', actualizado: '2026-10-29T10:00:00.000Z' });
    expect((await b.loadList('L'))[0].actualizado).toBe('2026-10-29T10:00:00.000Z');
    expect(await b.loadPerfiles()).toEqual([expect.objectContaining({ areas: ['TI'], ve_montos: true, proyectos: [], cargo: '' })]);
    expect(await b.loadAuditoria(10)).toEqual([expect.objectContaining({ n: 7, toco_montos: true, campos: ['x'] })]);
    expect(await b.loadSesion('a')).toMatchObject({ como: 'b', hasta: '2026-10-30T00:00:00.000Z' });
  });
  it('loadRow/loadSesion devuelven null si no hay fila', async () => {
    const b = nuevo();
    expect(await b.loadRow('L', 'x')).toBeNull(); expect(await b.loadSesion('x')).toBeNull();
  });
  it('loadMeta agrupa los campos por lista', async () => {
    const b = nuevo();
    h.respuestas = [[/FROM apih\.claves_monto/, [{ clave: 'presupuesto' }]], [/FROM apih\.campos_permitidos/, [{ lista: 'A', campo: 'x' }, { lista: 'A', campo: 'y' }, { lista: 'B', campo: 'z' }]], [/FROM apih\.dominios/, [{ dominio: 'aramark.cl' }]]];
    expect(await b.loadMeta()).toEqual({ claves_monto: ['presupuesto'], campos: { A: ['x', 'y'], B: ['z'] }, dominios: ['aramark.cl'] });
  });
  it('ping: true si responde, false si la base falla; cerrar cierra el pool', async () => {
    const b = nuevo();
    expect(await b.ping()).toBe(true);
    h.falla = /SELECT 1 AS ok/; expect(await b.ping()).toBe(false);
    h.falla = null; await b.cerrar(); expect(h.log).toContain('close');
  });
  it('usa identidad administrada cuando se configura (sin usuario ni clave)', async () => {
    const b = new AzureSqlBackend({ servidor: 's', base: 'b', identidadAdministrada: true, clientId: 'cid' });
    expect(((b as any).pool.cfg)).toMatchObject({ authentication: { type: 'azure-active-directory-default', options: { clientId: 'cid' } }, options: { encrypt: true, trustServerCertificate: false } });
    expect((b as any).pool.cfg.user).toBeUndefined();
  });
});

describe('V3 · aislamiento SERIALIZABLE', () => {
  it('la transacción de escritura y la de commit suelto usan SERIALIZABLE', async () => {
    const b = nuevo();
    await b.exclusivo(async () => 1);
    await b.commit([{ t: 'del', lista: 'L', id: '1' }]);
    expect(h.niveles).toEqual(['SERIALIZABLE', 'SERIALIZABLE']);
  });
});

describe('V9 · tiempos acotados y reintento corto solo ante errores transitorios', () => {
  it('tiempos por defecto: sentencia 15 s, conexión 15 s, bloqueo 5 s', async () => {
    const b = nuevo();
    expect((b as any).pool.cfg).toMatchObject({ requestTimeout: 15000, connectionTimeout: 15000 });
    expect((b as any).esperaBloqueo).toBe(5000); expect((b as any).reintentos).toBe(2);
  });
  it('reintenta la transacción completa ante un error transitorio y luego confirma', async () => {
    const b = nuevo(); h.fallas = [Object.assign(new Error('deadlock'), { number: 1205 })];
    let veces = 0;
    expect(await b.exclusivo(async () => { veces++; return 'ok'; })).toBe('ok');
    expect(veces).toBe(1);
    expect(h.log.filter(x => x === 'begin').length).toBe(2);
    expect(h.log.filter(x => x === 'rollback').length).toBe(1);
    expect(h.log.filter(x => x === 'commit').length).toBe(1);
  });
  it('a lo más 2 reintentos: el tercer fallo transitorio se propaga', async () => {
    const b = nuevo(); h.fallas = [1, 2, 3].map(() => Object.assign(new Error('Azure SQL no disponible'), { number: 40613 }));
    await expect(b.exclusivo(async () => 1)).rejects.toThrow(/no disponible/);
    expect(h.log.filter(x => x === 'begin').length).toBe(3);
  });
  it('«sistema ocupado» (bloqueo no obtenido) se reintenta y, si persiste, responde 503', async () => {
    h.lock = -1;
    const b = nuevo();
    await expect(b.exclusivo(async () => 1)).rejects.toMatchObject({ status: 503 });
    expect(h.log.filter(x => x === 'begin').length).toBe(3);
  });
  it('los errores de negocio no se reintentan', async () => {
    const b = nuevo(); let veces = 0;
    await expect(b.exclusivo(async () => { veces++; throw Object.assign(new Error('regla'), { status: 422 }); })).rejects.toThrow('regla');
    expect(veces).toBe(1);
  });
  it('clasifica errores transitorios', () => {
    expect(esTransitorio({ number: 40501 })).toBe(true);
    expect(esTransitorio({ originalError: { info: { number: 1205 } } })).toBe(true);
    expect(esTransitorio({ code: 'ESOCKET' })).toBe(true);
    expect(esTransitorio({ number: 2627 })).toBe(false);
    expect(esTransitorio({ status: 403, number: 1205 })).toBe(false);
    expect(esTransitorio(null)).toBe(false);
  });
});
