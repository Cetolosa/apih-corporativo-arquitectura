/* Sondeo por cambios: qué registros releer desde una marca, sin recorrer la base, y cuándo hay que releer todo */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { stamp, cambiosDesde, borrarLote } from '../src/domain/registros.js';

const m = new Mundo();
const marca = () => m.como(ADMIN, async c => Number((await stamp(c)).actualizado));
const desde = (who: string, n: number) => m.como(who, c => cambiosDesde(c, n));
const ini = (id: string, area: string) => ({ lista: 'APIH_Proyectos', id, j: { titulo: id, area, tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin' } });
const hito = (id: string, ref: string, nombre = id) => ({ lista: 'APIH_Hitos', id, j: { ini: ref, nombre } });

beforeAll(async () => { await m.sembrar([ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones')]); });

describe('cambiosDesde', () => {
  it('sin cambios, lista vacía; con cambios, solo los registros visibles para quien pregunta', async () => {
    const n = await marca();
    expect(await desde(ADMIN, n)).toEqual({ actualizado: String(n), cambios: [] });
    await m.sembrar([hito('h1', 'PRJ-001'), hito('h2', 'PRJ-002')]);
    await m.sembrar([hito('h1', 'PRJ-001', 'otra vez')]);
    const r = await desde(ADMIN, n);
    expect(Number(r.actualizado)).toBe(await marca());
    expect(r.cambios).toEqual(expect.arrayContaining([['APIH_Hitos', 'h1'], ['APIH_Hitos', 'h2']]));
    expect(r.cambios!.filter(x => x[1] === 'h1')).toHaveLength(1);
    expect((await desde(ED_TI, n)).cambios).not.toContainEqual(['APIH_Hitos', 'h2']);   // no ve Operaciones
  });
  it('un borrado también se informa', async () => {
    await m.sembrar([{ lista: 'APIH_Bitacora', id: 'b1', j: { ini: 'PRJ-001', ts: '2026-10-01T10:00', texto: 't' } }]);
    const n = await marca();
    expect(await m.como(ADMIN, c => borrarLote(c, 'APIH_Bitacora', ['b1']))).toEqual([expect.objectContaining({ ok: true })]);
    expect((await desde(ADMIN, n)).cambios).toEqual([['APIH_Bitacora', 'b1']]);
  });
  it('hay que releer todo: configuración, cambio de área, marca inválida o demasiados cambios', async () => {
    let n = await marca();
    await m.sembrar([{ lista: 'APIH_Config', id: 'cfg', j: { umbral: 15 } }]);
    expect((await desde(ADMIN, n)).cambios).toBeNull();
    n = await marca();
    await m.sembrar([ini('PRJ-001', 'Operaciones')]);
    expect((await desde(ADMIN, n)).cambios).toBeNull();
    expect((await desde(ADMIN, (await marca()) + 5)).cambios).toBeNull();
    expect((await desde(ADMIN, NaN)).cambios).toBeNull();
    n = await marca();
    await m.sembrar(Array.from({ length: 101 }, (_, i) => hito('x' + i, 'PRJ-001')));
    expect((await desde(ADMIN, n)).cambios).toBeNull();
    expect((await desde('nadie@aramark.cl', 0)).cambios).toBeNull();
  });
});
