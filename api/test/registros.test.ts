/* Registros por código: mismas filas, permisos y montos ocultos que la lista completa */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI, LECTOR, RESTR } from './helpers.js';
import { listaRegistros, listaFicha } from '../src/commands/listaRegistros.js';
import { listar } from '../src/domain/registros.js';

const m = new Mundo();
const ini = (id: string, area: string) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area, tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', presupuesto: 100, gastado: 7 } });
const dec = (id: string, ref: string) => ({ lista: 'APIH_Decisiones', id, j: { ini: ref, titulo: id, estado: 'Pendiente' } });
const LISTAS = ['APIH_Proyectos', 'APIH_Decisiones'], IDS = ['PRJ-001', 'PRJ-002', 'DEC-1', 'DEC-2', 'no-existe'];
const pedir = (who: string, f: any) => m.como(who, ctx => listaRegistros(ctx, { p_filtros: f })) as Promise<any>;

beforeAll(async () => { await m.sembrar([ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones'), ini('PRJ-003', 'TI'), dec('DEC-1', 'PRJ-001'), dec('DEC-2', 'PRJ-002')]); });

describe('apih_lista_registros', () => {
  it('entrega a cada perfil lo mismo que la lista completa, limitado a los códigos pedidos', async () => {
    for (const who of [ADMIN, ED_TI, LECTOR, RESTR, 'nadie@aramark.cl']) {
      const ref: any[] = [];
      for (const l of LISTAS) for (const r of await m.como(who, ctx => listar(ctx, l, 0, 1000))) if (IDS.includes(r.id)) ref.push({ id: r.id, lista: l, registro: JSON.parse(r.datos.slice(3)), puedeEditar: r.puede_editar, actualizado: r.actualizado });
      ref.sort((a, b) => (a.id < b.id ? -1 : 1));
      expect((await pedir(who, { listas: LISTAS, ids: IDS })).filas).toEqual(ref);
    }
    expect((await pedir(ADMIN, { listas: LISTAS, ids: IDS })).filas.map((x: any) => x.id)).toEqual(['DEC-1', 'DEC-2', 'PRJ-001', 'PRJ-002']);
  });
  it('rechaza listas ajenas y más de 200 códigos', async () => {
    await expect(pedir(ADMIN, { listas: ['APIH_Config'], ids: ['x'] })).rejects.toThrow('lista no admitida');
    await expect(pedir(ADMIN, { listas: LISTAS, ids: Array.from({ length: 201 }, (_, i) => 'x' + i) })).rejects.toThrow('200');
  });
});

describe('apih_lista_ficha', () => {
  const ficha = (who: string, ref: string) => m.como(who, ctx => listaFicha(ctx, { p_filtros: { ini: ref } })) as Promise<any>;
  it('entrega la iniciativa, lo que cuelga de ella y sus dependencias, según el perfil', async () => {
    await m.sembrar([
      { lista: 'APIH_Proyectos', id: 'PRJ-010', j: { titulo: 'F', area: 'TI', tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', deps: ['PRJ-002'], presupuesto: 5 } },
      { lista: 'APIH_Hitos', id: 'h10', j: { ini: 'PRJ-010', nombre: 'h' } }, { lista: 'APIH_Hitos', id: 'h11', j: { ini: 'PRJ-001', nombre: 'ajeno' } },
      dec('DEC-10', 'PRJ-010'),
      ...Array.from({ length: 30 }, (_, i) => ({ lista: 'APIH_Bitacora', id: 'b' + String(i).padStart(2, '0'), j: { ini: 'PRJ-010', tipo: 'Comentario', ts: '2026-10-01T10:' + String(i).padStart(2, '0'), texto: 't' + i } })),
    ]);
    const ids = (r: any, l: string) => r.filas.filter((x: any) => x.lista === l).map((x: any) => x.id);
    const a = await ficha(ADMIN, 'PRJ-010');
    expect(ids(a, 'APIH_Proyectos')).toEqual(['PRJ-010', 'PRJ-002']);
    expect(ids(a, 'APIH_Hitos')).toEqual(['h10']);
    expect(ids(a, 'APIH_Decisiones')).toEqual(['DEC-10']);
    expect(ids(a, 'APIH_Bitacora')).toEqual(Array.from({ length: 25 }, (_, i) => 'b' + String(29 - i).padStart(2, '0')));
    const t = await ficha(ED_TI, 'PRJ-010');   // no ve Operaciones ni montos
    expect(ids(t, 'APIH_Proyectos')).toEqual(['PRJ-010']);
    expect(t.filas[0].registro).not.toHaveProperty('presupuesto');
    expect((await ficha(ED_TI, 'PRJ-002')).filas).toEqual([]);
    expect((await ficha(ADMIN, 'no-existe')).filas).toEqual([]);
  });
  it('con `inis` entrega solo lo que cuelga de las iniciativas visibles, y la bitácora desde la marca pedida', async () => {
    const hijas = (who: string, f: any) => m.como(who, ctx => listaFicha(ctx, { p_filtros: f })) as Promise<any>;
    const ids = (r: any) => r.filas.map((x: any) => x.id).sort();
    expect(ids(await hijas(ADMIN, { inis: ['PRJ-010', 'no-existe'] }))).toEqual(['DEC-10', 'h10']);
    expect(ids(await hijas(ADMIN, { inis: ['PRJ-010'], desde: '2026-10-01T10:28' }))).toEqual(['DEC-10', 'b28', 'b29', 'h10']);
    expect((await hijas(ED_TI, { inis: ['PRJ-002'] })).filas).toEqual([]);
    await expect(hijas(ADMIN, { inis: Array.from({ length: 51 }, (_, i) => 'x' + i) })).rejects.toThrow('50');
  });
});
