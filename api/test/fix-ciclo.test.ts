import { describe, expect, it } from 'vitest';
import { ADMIN, Mundo } from './helpers.js';
import { guardarIniciativa } from '../src/commands/iniciativa.js';
import { transicion } from '../src/commands/ciclo.js';
import { solicitarCambio, resolverCambio } from '../src/commands/gestion.js';
import { faseCascada } from '../src/commands/metodologia.js';

const w = (ini: string, fin: string) => ({ ini, fin });
const FF = { Planificación: w('2026-10-01', '2026-10-05'), Ejecución: w('2026-10-06', '2026-10-15'), Transición: w('2026-10-16', '2026-10-20'), Cierre: w('2026-10-21', '2026-10-30') };
const prj = (x: object = {}) => ({ lista: 'APIH_Proyectos', id: 'PRJ-001', j: { tipo: 'Proyecto', titulo: 'P', lider: 'Eva TI', area: 'TI', estado: 'En curso', fase: 'Cierre', inicioPlan: '2026-10-01', finPlan: '2026-10-30', fasesFechas: FF, ...x } });

describe('planificación', () => {
  it('H24: un rango menor que las fases se rechaza en alta y edición; el mínimo cabe exacto', async () => {
    const m = new Mundo();
    const d = { titulo: 'N', lider: 'Eva TI', area: 'TI', motivoAlta: 'urgente', inicioPlan: '2026-10-01', finPlan: '2026-10-02' };
    await expect(m.como(ADMIN, c => guardarIniciativa(c, null, 'Proyecto', d))).rejects.toThrow(/no alcanza/);
    const { id } = await m.como(ADMIN, c => guardarIniciativa(c, null, 'Proyecto', { ...d, finPlan: '2026-10-04' }));
    expect(m.fila('APIH_Proyectos', id as string).finPlan).toBe('2026-10-04');
    await m.sembrar([prj()]);
    await expect(m.como(ADMIN, c => guardarIniciativa(c, 'PRJ-001', null, { finPlan: '2026-10-03' }))).rejects.toThrow(/no alcanza/);
    await m.como(ADMIN, c => guardarIniciativa(c, 'PRJ-001', null, { finPlan: '2026-10-04' }));
    expect(m.fila('APIH_Proyectos', 'PRJ-001').fasesFechas.Cierre).toEqual(w('2026-10-04', '2026-10-04'));
  });

  it('H31: al finalizar, el 100% queda en el historial', async () => {
    const m = new Mundo();
    await m.sembrar([prj({ avanceManual: 75, hist: [['2026-10-20', 75]] }), { lista: 'APIH_Hitos', id: 'HIT-1', j: { ini: 'PRJ-001', nombre: 'h', fase: 'Cierre', completado: true } }]);
    await m.como(ADMIN, c => transicion(c, { p_id: 'PRJ-001', p_estado: 'Finalizado', p_forzar: true, p_nota: 'cierre' }));
    const p = m.fila('APIH_Proyectos', 'PRJ-001');
    expect(p.avance).toBe(100);
    expect(p.hist.at(-1)).toEqual(['2026-10-28', 100]);
  });

  it('H32: adelantar el fin contra una subfase se detiene al solicitar y al aprobar', async () => {
    const m = new Mundo(), sf = [{ id: 's1', nombre: 'Acta', fase: 'Cierre', inicio: '2026-10-26', fin: '2026-10-29' }];
    const pedir = () => m.como(ADMIN, c => solicitarCambio(c, { p_ini: 'PRJ-001', p_tipo: 'Fecha', p_desc: 'adelantar', p_motivo: 'x', p_fnue: '2026-10-24' }));
    await m.sembrar([prj({ subfases: sf })]);
    await expect(pedir()).rejects.toThrow(/subfase «Acta».*reprograma/);
    await m.sembrar([prj({ subfases: [] })]);
    const { id } = await pedir();
    await m.sembrar([prj({ subfases: sf })]);
    await expect(m.como(ADMIN, c => resolverCambio(c, id as string, 'Aprobado'))).rejects.toThrow(/reprograma la subfase/);
    expect(m.fila('APIH_Cambios', id as string).estado).toBe('Solicitado');
    expect(m.fila('APIH_Proyectos', 'PRJ-001').finPlan).toBe('2026-10-30');
  });

  it('H33: eliminar y restablecer migran fase, fechas, notas, subfases, hitos y configuración', async () => {
    const BASE = ['Planificación', 'Ejecución', 'Transición', 'Cierre'];
    for (const accion of ['eliminar', 'restablecer']) {
      const m = new Mundo();
      await m.sembrar([
        { lista: 'APIH_Config', id: 'cfg', j: { metodo: { fasesPrj: ['Planificación', 'Ejecución', 'Piloto', 'Transición', 'Cierre'], tipos: [{ nombre: 'T', hitos: [{ n: 'x', fase: 'Piloto' }] }] } } },
        prj({ fase: 'Ejecución', faseNota: { Piloto: 'nota' }, subfases: [{ id: 's1', nombre: 'S', fase: 'Piloto', inicio: '2026-10-12', fin: '2026-10-14' }],
          fasesFechas: { ...FF, Ejecución: w('2026-10-06', '2026-10-10'), Piloto: w('2026-10-11', '2026-10-15') } }),
        { lista: 'APIH_Hitos', id: 'HIT-1', j: { ini: 'PRJ-001', nombre: 'h', fase: 'Piloto', subfase: 's1' } },
      ]);
      await m.como(ADMIN, c => faseCascada(c, accion, accion === 'eliminar' ? 'Piloto' : '', accion === 'eliminar' ? 'Ejecución' : null));
      const p = m.fila('APIH_Proyectos', 'PRJ-001'), met = m.fila('APIH_Config', 'cfg').metodo;
      expect(p.fasesFechas).toEqual(FF);
      expect(p.faseNota).toEqual({ Ejecución: 'nota' });
      expect(p.subfases[0].fase).toBe('Ejecución');
      expect(m.fila('APIH_Hitos', 'HIT-1').fase).toBe('Ejecución');
      expect(met.fasesPrj).toEqual(BASE);
      expect(met.tipos[0].hitos[0].fase).toBe('Ejecución');
    }
  });
});
