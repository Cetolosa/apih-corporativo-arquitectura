/* Registros por código: mismas filas, permisos y montos ocultos que la lista completa */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI, LECTOR, RESTR } from './helpers.js';
import { listaRegistros } from '../src/commands/listaRegistros.js';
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
      for (const l of LISTAS) for (const r of await m.como(who, ctx => listar(ctx, l, 0, 1000))) if (IDS.includes(r.id)) ref.push({ id: r.id, lista: l, registro: JSON.parse(r.datos.slice(3)), puedeEditar: r.puede_editar });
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
