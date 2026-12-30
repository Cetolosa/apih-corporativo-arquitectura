/* H21: una página de registros no lee la lista completa y entrega lo mismo que recortar el resultado completo. */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP, LECTOR, RESTR } from './helpers.js';
import { listar } from '../src/domain/registros.js';

const m = new Mundo();
const ids = Array.from({ length: 45 }, (_, k) => (k % 3 === 0 ? 'prj-' : k % 3 === 1 ? 'PRJ-' : 'PRJ_') + String(k).padStart(3, '0'));
const PERFILES = [ADMIN, ED_TI, ED_OP, LECTOR, RESTR, 'sin@perfil.cl'];

beforeAll(async () => {
  await m.sembrar([...ids, 'PRJ-001x'].map((id, k) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area: ['TI', 'Operaciones', '', 'Transversal'][k % 4], presupuesto: 1000 + k } })));
});

describe('paginación de registros', () => {
  it('cada página es el recorte exacto del resultado completo, con cualquier perfil', async () => {
    for (const who of PERFILES) {
      const todo = await m.como(who, ctx => listar(ctx, 'APIH_Proyectos', 0, 1_000_000));
      for (const lim of [1, 4, 7, 1000]) for (let off = 0; off <= todo.length + lim; off += lim)
        expect(await m.como(who, ctx => listar(ctx, 'APIH_Proyectos', off, lim)), `${who} ${off}/${lim}`).toEqual(todo.slice(off, off + lim));
    }
  });
  it('lee solo las filas de la página', async () => {
    const entera = vi.spyOn(m.backend, 'loadList'), fila = vi.spyOn(m.backend, 'loadRow');
    await m.como(ED_TI, ctx => listar(ctx, 'APIH_Proyectos', 5, 3));
    expect(entera.mock.calls.filter(c => c[0] === 'APIH_Proyectos')).toHaveLength(0);
    expect(fila.mock.calls.filter(c => c[0] === 'APIH_Proyectos')).toHaveLength(3);
    vi.restoreAllMocks();
  });
  it('si una fila desaparece entre las dos lecturas, la página no queda corta', async () => {
    const todo = await m.como(ADMIN, ctx => listar(ctx, 'APIH_Proyectos', 0, 1_000_000));
    const real = m.backend.claves.bind(m.backend);
    vi.spyOn(m.backend, 'claves').mockImplementationOnce(async l => [...await real(l), { lista: l, id: '000-borrada', area: null, propietario: null }]);
    expect(await m.como(ADMIN, ctx => listar(ctx, 'APIH_Proyectos', 0, 5))).toEqual(todo.slice(0, 5));
    vi.restoreAllMocks();
  });
});
