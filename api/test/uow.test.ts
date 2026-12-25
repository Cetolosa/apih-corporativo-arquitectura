/* La unidad de trabajo escribe sin cargar la lista; lo pendiente se ve igual y se puede deshacer */
import { describe, it, expect } from 'vitest';
import { MemoriaBackend } from '../src/store/memoria.js';
import { UnitOfWork, relojReal } from '../src/store/uow.js';
import type { Row } from '../src/store/types.js';

const fila = (id: string, n: number): Row => ({ lista: 'L', id, datos: 'p1.{"ini":"I","n":' + n + '}', actualizado: '2026-01-01T00:00:00.000Z', modificado_por: null, area: null, propietario: null });

describe('unidad de trabajo sin carga completa', () => {
  it('ve lo pendiente, deshace hasta la marca y no pierde lo de la base', async () => {
    const b = new MemoriaBackend();
    await b.commit([{ t: 'put', row: fila('L-1', 1), nuevo: true }, { t: 'put', row: fila('L-2', 2), nuevo: true }]);
    const u = new UnitOfWork(b, relojReal);
    await u.put(fila('L-3', 3), true); await u.del('L', 'L-1');
    expect(await u.row('L', 'L-1')).toBeNull();
    expect((await u.rows('L')).map(r => r.id)).toEqual(['L-2', 'L-3']);
    expect(await u.maxNum('L', 'L')).toBe(3);
    const marca = u.mark();
    await u.put(fila('L-2', 20), false); await u.put(fila('L-4', 4), true);
    u.rollback(marca);
    expect((await u.rowsDe1('L', 'I')).map(r => r.datos)).toEqual([fila('L-2', 2).datos, fila('L-3', 3).datos]);
    await u.commit();
    expect((await b.loadList('L')).map(r => r.id).sort()).toEqual(['L-2', 'L-3']);
  });
  it('el índice por iniciativa refleja lo escrito y lo deshecho', async () => {
    const b = new MemoriaBackend();
    await b.commit([{ t: 'put', row: fila('L-1', 1), nuevo: true }]);
    const u = new UnitOfWork(b, relojReal), ids = async () => (await u.rowsDe1('L', 'I')).map(r => r.id);
    await u.rows('L');
    expect(await ids()).toEqual(['L-1']);
    const marca = u.mark();
    await u.put(fila('L-2', 2), true);
    expect(await ids()).toEqual(['L-1', 'L-2']);
    await u.del('L', 'L-1');
    expect(await ids()).toEqual(['L-2']);
    u.rollback(marca);
    expect(await ids()).toEqual(['L-1']);
    expect(await u.rowsDe1('L', 'otra')).toEqual([]);
  });
  it('deshacer un cambio hecho antes de cargar la lista vuelve a leerla', async () => {
    const b = new MemoriaBackend();
    await b.commit([{ t: 'put', row: fila('L-1', 1), nuevo: true }]);
    const u = new UnitOfWork(b, relojReal), marca = u.mark();
    await u.put(fila('L-1', 10), false); await u.rows('L'); u.rollback(marca);
    expect((await u.row('L', 'L-1'))!.datos).toBe(fila('L-1', 1).datos);
  });
});
