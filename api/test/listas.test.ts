/* Lecturas por pantalla: página, totales, filtros y permisos de la lista de hitos */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, RESTR } from './helpers.js';
import { listaHitos, listaBitacora } from '../src/commands/listas.js';

const m = new Mundo();   // hoy = 2026-10-28
const ini = (id: string, area: string, extra = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area, tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', ...extra } });
const hito = (id: string, i: string, fecha: string, extra = {}) => ({ lista: 'APIH_Hitos', id, j: { ini: i, nombre: 'H ' + id, fecha, ...extra } });
const pedir = (who: string, a: any = {}) => m.como(who, ctx => listaHitos(ctx, a)) as Promise<any>;

beforeAll(async () => {
  await m.sembrar([ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones'), ini('PRJ-003', 'TI', { estado: 'Stand By' }),
    hito('h1', 'PRJ-001', '2026-10-01'), hito('h2', 'PRJ-001', '2026-11-01'), hito('h3', 'PRJ-002', '2026-12-01', { resp: 'Omar Op' }),
    hito('h4', 'PRJ-001', '2026-09-01', { completado: true, fechaReal: '2026-09-05' }), hito('h5', 'PRJ-002', '2026-11-01'), hito('h6', 'PRJ-003', '2026-11-01'), hito('h7', 'NO-EXISTE', '2026-11-01')]);
});

describe('apih_lista_hitos', () => {
  it('ordena pendientes por fecha, deja completados al final y cuenta totales', async () => {
    const r = await pedir(ADMIN);
    expect(r.filas.map((x: any) => x.id)).toEqual(['h1', 'h2', 'h5', 'h3', 'h4']);
    expect(r.totales).toEqual({ over: 1, soon: 2, ok: 1, done: 1 });
    expect(r.total).toBe(5); expect(r.cursor).toBeNull(); expect(r.semanas[0].n).toBe(2);
  });
  it('pagina por cursor sin repetir ni saltar, aunque entre un hito nuevo', async () => {
    const vistos: string[] = []; let cursor: string | null = null;
    do { const r: any = await pedir(ADMIN, { p_limite: 2, p_cursor: cursor }); vistos.push(...r.filas.map((x: any) => x.id)); cursor = r.cursor; } while (cursor);
    expect(vistos).toEqual(['h1', 'h2', 'h5', 'h3', 'h4']);
  });
  it('filtra en el servidor sin cambiar los totales de la pantalla', async () => {
    const r = await pedir(ADMIN, { p_filtros: { est: 'soon' } });
    expect(r.filas.map((x: any) => x.id)).toEqual(['h2', 'h5']); expect(r.totales.over).toBe(1);
    expect((await pedir(ADMIN, { p_filtros: { area: 'Operaciones' } })).total).toBe(2);
    expect((await pedir(ADMIN, { p_filtros: { persona: 'Omar Op' } })).total).toBe(1);
    expect((await pedir(ADMIN, { p_filtros: { q: 't prj-002' } })).total).toBe(2);
  });
  it('solo entrega lo que la persona puede ver', async () => {
    const r = await pedir(RESTR);
    expect(new Set(r.filas.map((x: any) => x.ini))).toEqual(new Set(['PRJ-001']));
    expect(r.total).toBe(3); expect((await pedir('sin@perfil.cl')).total).toBe(0);
  });
});

describe('apih_lista_bitacora', () => {
  const b = new Mundo();
  const leer = (who: string, a: any = {}) => b.como(who, ctx => listaBitacora(ctx, a)) as Promise<any>;
  beforeAll(async () => {
    await b.sembrar([ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones'),
      ...[1, 2, 3].map(n => ({ lista: 'APIH_Bitacora', id: 'b' + n, j: { ini: n === 3 ? 'PRJ-002' : 'PRJ-001', tipo: 'Cambio', ts: `2026-10-0${n}T10:00`, texto: 'Presupuesto: ' + n + '000', autor: 'Ada' } }))]);
  });
  it('pagina de lo más nuevo a lo más antiguo y no muestra montos a quien no los ve', async () => {
    const r = await leer(ADMIN, { p_limite: 2 });
    expect(r.filas.map((x: any) => x.id)).toEqual(['b3', 'b2']); expect((await leer(ADMIN, { p_cursor: r.cursor })).filas.map((x: any) => x.id)).toEqual(['b1']);
    const v = await leer(RESTR);
    expect(v.total).toBe(2); expect(v.filas[0].texto).toBe('Presupuesto: (reservado)');
    expect((await leer(RESTR, { p_filtros: { q: '2000' } })).total).toBe(0);
  });
});
