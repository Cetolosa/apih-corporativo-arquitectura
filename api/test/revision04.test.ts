/* Revisión independiente 04: H07, H33, H50 */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN } from './helpers.js';
import { faseCascada } from '../src/commands/metodologia.js';
import { importarProyecto } from '../src/commands/archivo.js';
import { ajustes } from '../src/commands/ajustes.js';
import { confirmarConsumo } from '../src/commands/importacion.js';
import { guardarCambio, solicitarCambio } from '../src/commands/gestion.js';
import type { Ctx } from '../src/domain/ctx.js';

const PRJ = 'PRJ-001';
const base = { tipo: 'Proyecto', titulo: 'P', lider: 'Ada Admin', area: 'TI', estado: 'En curso', fase: 'Ejecución', rag: 'Verde', inicioPlan: '2026-10-01', finPlan: '2027-03-31', presupuesto: 1000, gastado: 100, avance: 0 };
async function mundo(extra: any = {}, filas: { lista: string; id: string; j: any }[] = []) {
  const m = new Mundo();
  await m.sembrar([{ lista: 'APIH_Proyectos', id: PRJ, j: { ...base, ...extra } }, ...filas]);
  return m;
}
const adm = <T>(m: Mundo, fn: (c: Ctx) => Promise<T>) => m.como(ADMIN, fn);
const riesgos = (m: Mundo): any[] => [...m.backend.rows.values()].filter(r => r.lista === 'APIH_Riesgos').map(r => JSON.parse(r.datos.slice(3)));
const metodo = { id: 'cfg', lista: 'APIH_Config', j: { metodo: { fasesProp: ['Recepción', 'Pre-estudio', 'Evaluación', 'Caso de Negocio', 'Aprobación'], fasesPrj: ['Planificación', 'Piloto', 'Ejecución', 'Transición', 'Cierre'], tipos: [{ nombre: 'T', hitos: [{ n: 'a', fase: 'Pre-estudio' }, { n: 'b', fase: 'Piloto' }] }] } } };

describe('revisión 04', () => {
  it('H33: al restablecer, el hito de plantilla queda en una fase de su mismo tipo', async () => {
    const m = await mundo({}, [metodo]);
    await adm(m, c => faseCascada(c, 'restablecer', '', null));
    expect(m.fila('APIH_Config', 'cfg').metodo.tipos[0].hitos.map((h: any) => h.fase)).toEqual(['Evaluación', 'Ejecución']);
  });

  it('H33: dos notas que no caben juntas detienen la migración sin recortar nada', async () => {
    const notas = { Piloto: 'a'.repeat(400), 'Ejecución': 'b'.repeat(400) };
    const m = await mundo({ faseNota: notas }, [metodo]);
    await expect(adm(m, c => faseCascada(c, 'eliminar', 'Piloto', 'Ejecución'))).rejects.toThrow(/500 caracteres/);
    expect(m.fila('APIH_Proyectos', PRJ).faseNota).toEqual(notas);
    expect(m.fila('APIH_Config', 'cfg').metodo.fasesPrj).toContain('Piloto');
  });

  it('H50: el riesgo repetido se omite y se informa; uno distinto o uno ya cerrado sí entra', async () => {
    const m = await mundo({}, [{ lista: 'APIH_Riesgos', id: 'RSK-001', j: { ini: PRJ, desc: 'Corte de energía', prob: 2, imp: 2, estado: 'Cerrado' } }]);
    const x = { desc: 'Atraso del proveedor', prob: 3, imp: 3 };
    const f = { formato: 'apih-proyecto-archivo', proyecto_id: PRJ, riesgos: [x, x, { desc: 'Atraso del proveedor de red', prob: 3, imp: 3 }, { desc: 'Corte de energía', prob: 2, imp: 2 }] };
    for (const simular of [true, false]) {
      const r = await adm(m, c => importarProyecto(c, PRJ, f, simular));
      expect(r.ok).toBe(3);
      expect(r.omitidos.join()).toMatch(/Atraso del proveedor» ya existe/);
    }
    const r = await adm(m, c => importarProyecto(c, PRJ, f, false));
    expect(r.ok).toBe(0);
    expect(riesgos(m)).toHaveLength(4);
  });

  it('H07: guardar preferencias con una copia anterior no borra los pendientes', async () => {
    const k = 'cfgU:' + ADMIN;
    const m = await mundo({}, [{ lista: 'APIH_Config', id: k, j: { n: 'Ada Admin', v: { sem: { t: [{ id: 't1' }], aj: { x: 15 } } } } }]);
    await adm(m, async c => ajustes.apih_guardar_ajuste.run(c, { p_clave: k, p_version: (await c.uow.row('APIH_Config', k))!.actualizado, p_valor: { n: 'Ada Admin', v: { ui: 'pro', sem: { visita: 'hoy', t: [] } } } }));
    expect(m.fila('APIH_Config', k).v).toEqual({ ui: 'pro', sem: { visita: 'hoy', t: [{ id: 't1' }], aj: { x: 15 } } });
  });

  it('H07: no se confirma un consumo que otra persona cambió', async () => {
    const m = await mundo({ gastado: 500 });
    await expect(adm(m, c => confirmarConsumo(c, PRJ, { gastado: 100, presupuesto: 1000 }))).rejects.toThrow(/otra persona cambió/);
    await adm(m, c => confirmarConsumo(c, PRJ, { gastado: 500, presupuesto: 1000 }));
  });

  it('S1: cambiar de iniciativa no convierte el monto en otra moneda', async () => {
    const m = await mundo({}, [{ lista: 'APIH_Proyectos', id: 'PRJ-002', j: { ...base, titulo: 'USD', moneda: 'USD' } }]);
    const { id } = await adm(m, c => solicitarCambio(c, { p_ini: PRJ, p_tipo: 'Presupuesto', p_desc: 'd', p_motivo: 'm', p_pnue: 500 }));
    await expect(adm(m, c => guardarCambio(c, id as string, { ini: 'PRJ-002', pNue: 500 }))).rejects.toThrow(/ingresa el monto en USD/);
    await adm(m, c => guardarCambio(c, id as string, { ini: 'PRJ-002', pNue: 7 }));
    expect(m.fila('APIH_Cambios', id as string)).toMatchObject({ ini: 'PRJ-002', pNue: 7, moneda: 'USD' });
  });
});
