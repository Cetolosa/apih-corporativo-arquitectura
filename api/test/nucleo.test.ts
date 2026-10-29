import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP, LECTOR, RESTR } from './helpers.js';
import { guardarLote, listar, borrarLote } from '../src/domain/registros.js';
import { ApihError } from '../src/lib/j.js';

const PRJ = (id: string, area: string, extra: any = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'P ' + id, area, estado: 'En curso', fase: 'Planificación', rag: 'Verde', presupuesto: 1000, ...extra } });

describe('núcleo: permisos por rol y área', () => {
  it('cada área ve y edita lo suyo; lector no escribe; restringido solo su proyecto', async () => {
    const m = new Mundo();
    await m.sembrar([PRJ('PRJ-001', 'TI'), PRJ('PRJ-002', 'Operaciones'), PRJ('PRJ-003', '')]);
    const ve = async (e: string) => (await m.como(e, ctx => listar(ctx, 'APIH_Proyectos'))).map(f => f.id + (f.puede_editar ? '*' : ''));
    expect(await ve(ADMIN)).toEqual(['PRJ-001*', 'PRJ-002*', 'PRJ-003*']);
    expect(await ve(ED_TI)).toEqual(['PRJ-001*', 'PRJ-003*']);
    expect(await ve(ED_OP)).toEqual(['PRJ-002*', 'PRJ-003*']);
    expect(await ve(LECTOR)).toEqual(['PRJ-001', 'PRJ-003']);
    expect(await ve(RESTR)).toEqual(['PRJ-001*']);
    expect(await ve('nadie@x.cl')).toEqual([]);
  });
  it('montos: se retiran a quien no los ve', async () => {
    const m = new Mundo();
    await m.sembrar([PRJ('PRJ-001', 'TI')]);
    const v = (await m.como(ED_TI, ctx => listar(ctx, 'APIH_Proyectos')))[0];
    expect(JSON.parse(v.datos.slice(3)).presupuesto).toBeUndefined();
    const a = (await m.como(ADMIN, ctx => listar(ctx, 'APIH_Proyectos')))[0];
    expect(JSON.parse(a.datos.slice(3)).presupuesto).toBe(1000);
  });
  it('quien no ve montos no puede cambiarlos (se conservan)', async () => {
    const m = new Mundo();
    await m.sembrar([PRJ('PRJ-001', 'TI')]);
    const cur = m.fila('APIH_Proyectos', 'PRJ-001');
    const r = await m.como(ED_TI, ctx => guardarLote(ctx, [{ lista: 'APIH_Proyectos', id: 'PRJ-001', datos: 'p1.' + JSON.stringify({ ...cur, presupuesto: 9, titulo: 'Nuevo' }) }]));
    expect(r[0].ok).toBe(true);
    expect(m.fila('APIH_Proyectos', 'PRJ-001')).toMatchObject({ titulo: 'Nuevo', presupuesto: 1000 });
  });
  it('escritura ajena → 403; conflicto de versión → 409', async () => {
    const m = new Mundo();
    await m.sembrar([PRJ('PRJ-002', 'Operaciones')]);
    const cur = m.fila('APIH_Proyectos', 'PRJ-002');
    const d = 'p1.' + JSON.stringify({ ...cur, titulo: 'x' });
    const r1 = await m.como(ED_TI, ctx => guardarLote(ctx, [{ lista: 'APIH_Proyectos', id: 'PRJ-002', datos: d }]));
    expect(r1[0]).toMatchObject({ ok: false, status: 403 });
    const r2 = await m.como(ED_OP, ctx => guardarLote(ctx, [{ lista: 'APIH_Proyectos', id: 'PRJ-002', datos: d, version: '2000-01-01T00:00:00.000Z' }]));
    expect(r2[0]).toMatchObject({ ok: false, conflicto: true, status: 409 });
    const v = (await m.como(ED_OP, ctx => listar(ctx, 'APIH_Proyectos')))[0].actualizado;
    const r3 = await m.como(ED_OP, ctx => guardarLote(ctx, [{ lista: 'APIH_Proyectos', id: 'PRJ-002', datos: d, version: v }]));
    expect(r3[0].ok).toBe(true);
  });
  it('una iniciativa nueva no puede nacer en otra fase ni estado', async () => {
    const m = new Mundo();
    const d = (x: any) => 'p1.' + JSON.stringify({ id: 'PRJ-010', titulo: 'T', area: 'TI', ...x });
    const r = await m.como(ED_TI, ctx => guardarLote(ctx, [{ lista: 'APIH_Proyectos', id: 'PRJ-010', datos: d({ fase: 'Cierre' }) }]));
    expect(r[0]).toMatchObject({ ok: false, status: 403, campo: 'fase' });
    const r2 = await m.como(ED_TI, ctx => guardarLote(ctx, [{ lista: 'APIH_Proyectos', id: 'PRJ-010', datos: d({}) }]));
    expect(r2[0].ok).toBe(true);
    expect(m.backend.rows.get('APIH_Proyectos\u0001PRJ-010')!.area).toBe('TI,@PRJ-010');
  });
  it('validaciones de formato con el campo en el error', async () => {
    const m = new Mundo();
    const r = await m.como(ADMIN, ctx => guardarLote(ctx, [{ lista: 'APIH_Hitos', id: 'H-1', datos: 'p1.' + JSON.stringify({ id: 'H-1', nombre: 'a', fecha: '2026-02-31' }) }]));
    expect(r[0]).toMatchObject({ ok: false, status: 400, campo: 'fecha' });
  });
  it('el avance del proyecto sigue a sus hitos y queda auditado', async () => {
    const m = new Mundo();
    await m.sembrar([PRJ('PRJ-001', 'TI', { fase: 'Planificación' })]);
    await m.sembrar([{ lista: 'APIH_Hitos', id: 'H-1', j: { nombre: 'a', ini: 'PRJ-001', fase: 'Planificación', completado: true } }, { lista: 'APIH_Hitos', id: 'H-2', j: { nombre: 'b', ini: 'PRJ-001', fase: 'Planificación', completado: false } }]);
    // 4 fases iguales (sin fechas): Planificación 50 % → 1/4 de 50 = 12.5 → 13
    expect(m.fila('APIH_Proyectos', 'PRJ-001').avance).toBe(13);
    await m.como(ADMIN, ctx => borrarLote(ctx, 'APIH_Hitos', ['H-2']));
    expect(m.fila('APIH_Proyectos', 'PRJ-001').avance).toBe(25);
    expect(m.backend.auditoria.some(a => a.accion === 'delete' && a.id_registro === 'H-2')).toBe(true);
  });
});
