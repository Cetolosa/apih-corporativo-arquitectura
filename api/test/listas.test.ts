/* Lecturas por pantalla: página, totales, filtros y permisos de la lista de hitos */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, RESTR } from './helpers.js';
import { listaHitos, listaBitacora, listaRiesgos } from '../src/commands/listas.js';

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

describe('apih_lista_riesgos', () => {
  const r = new Mundo();
  const leer = (who: string, a: any = {}) => r.como(who, ctx => listaRiesgos(ctx, a)) as Promise<any>;
  const rsk = (id: string, i: string, prob: number, imp: number, extra = {}) => ({ lista: 'APIH_Riesgos', id, j: { ini: i, desc: 'Riesgo ' + id, cat: 'Técnico', prob, imp, estado: 'Abierto', ...extra } });
  beforeAll(async () => {
    await r.sembrar([ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones'), ini('PRJ-003', 'TI', { estado: 'Stand By' }),
      rsk('r1', 'PRJ-001', 5, 5), rsk('r2', 'PRJ-001', 3, 4, { dueno: 'Omar Op', estado: 'En mitigación' }), rsk('r3', 'PRJ-002', 1, 2), rsk('r4', 'PRJ-002', 4, 4, { estado: 'Cerrado' }), rsk('r5', 'PRJ-003', 5, 5)]);
  });
  it('ordena por exposición y entrega matriz y totales de los abiertos', async () => {
    const x = await leer(ADMIN);
    expect(x.filas.map((f: any) => [f.id, f.expo, f.nivel, f.critico])).toEqual([['r1', 25, 'Crítico', true], ['r2', 12, 'Alto', false], ['r3', 2, 'Bajo', false]]);
    expect(x.total).toBe(3);
    expect(x.totales).toEqual({ abiertos: 3, cerrados: 1, criticos: 1, altos: 1, medios: 0, bajos: 1, exposicion: 39, mitigacion: 1 });
    expect(x.matriz).toEqual([{ prob: 1, imp: 2, n: 1 }, { prob: 3, imp: 4, n: 1 }, { prob: 5, imp: 5, n: 1 }]);
    expect(x.porIniciativa.map((i: any) => [i.ini, i.v])).toEqual([['PRJ-001', 37], ['PRJ-002', 2]]);
    expect(x.duenos).toEqual(['Omar Op']);
  });
  it('filtra la tabla sin cambiar los totales y respeta los permisos', async () => {
    const x = await leer(ADMIN, { p_filtros: { nivel: 'Alto' } });
    expect(x.total).toBe(1); expect(x.totales.abiertos).toBe(3);
    expect((await leer(ADMIN, { p_filtros: { prob: 4, imp: 4, ocultarCerrados: false } })).filas.map((f: any) => f.id)).toEqual(['r4']);
    expect((await leer(ADMIN, { p_filtros: { q: 'ries r3' } })).total).toBe(1);
    expect(new Set((await leer(RESTR)).filas.map((f: any) => f.ini))).toEqual(new Set(['PRJ-001']));
    expect((await leer('sin@perfil.cl')).total).toBe(0);
  });
});
