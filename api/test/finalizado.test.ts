/* Estado final «Finalizado» y Mi cocina con proyectos en Cierre */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN } from './helpers.js';
import { cielo } from '../src/commands/cielo.js';
import { etapas, transicion } from '../src/commands/ciclo.js';

const PRJ = (id: string, estado: string) => ({ lista: 'APIH_Proyectos', id, j: { titulo: id, area: 'TI', tipo: 'Proyecto', fase: 'Cierre', estado, avance: 100, rag: 'Verde', lider: 'Ada Admin', creada: '2026-01-01', deps: [] } });

describe('estado final «Finalizado»', () => {
  it('normaliza «Completado», pone Cierre «En curso» en Mi cocina y es definitivo', async () => {
    const m = new Mundo();
    await m.sembrar([PRJ('PRJ-001', 'En curso'), PRJ('PRJ-002', 'Pausado'), PRJ('PRJ-003', 'Completado')]);
    expect(m.fila('APIH_Proyectos', 'PRJ-003').estado).toBe('Finalizado');
    const c: any = await m.como(ADMIN, ctx => cielo(ctx));
    expect(Object.keys(c.proy)).toEqual(['PRJ-001']);
    const e = await m.como(ADMIN, ctx => etapas(ctx, 'PRJ-001'));
    expect(e.find(x => x.id === 'e:Finalizado')?.t).toBe('Finalizar proyecto');
    await m.como(ADMIN, ctx => transicion(ctx, { p_id: 'PRJ-001', p_fase: null, p_estado: 'Finalizado', p_motivo: '', p_rev: null, p_forzar: true, p_nota: 'prueba', p_reprogramar: false }));
    expect(m.fila('APIH_Proyectos', 'PRJ-001').estado).toBe('Finalizado');
    expect(m.fila('APIH_Proyectos', 'PRJ-001').finReal).toBeTruthy();
    expect(Object.keys(((await m.como(ADMIN, ctx => cielo(ctx))) as any).proy)).toEqual([]);
    expect(await m.como(ADMIN, ctx => etapas(ctx, 'PRJ-001'))).toEqual([]);
  });
});
