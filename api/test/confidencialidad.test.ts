/* SEC-01, 02, 05, 06, 07: pruebas negativas por rol (espejo de supabase/tests/129 en el prototipo). */
import { describe, it, expect, beforeEach } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP, LECTOR } from './helpers.js';
import { listar } from '../src/domain/registros.js';
import { COMANDOS } from '../src/commands/index.js';

let m: Mundo;
const cmd = (email: string, n: string, a: any = {}) => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const texto = async (email: string, lista: string) => (await m.como(email, ctx => listar(ctx, lista))).map(f => f.datos).join('\n');

beforeEach(async () => {
  m = new Mundo();
  const base = { lider: 'x', tipo: 'Proyecto', fase: 'Ejecución', estado: 'En curso', rag: 'Verde', deps: [] };
  await m.sembrar([
    { lista: 'APIH_Proyectos', id: 'PRJ-801', j: { ...base, titulo: 'Propio', area: 'TI', presupuesto: 123456, gastado: 11111, base: { pres: 123456 }, baseHist: [{ pres: 98765 }] } },
    { lista: 'APIH_Proyectos', id: 'PRJ-802', j: { ...base, titulo: 'SECRETO-B', area: 'Operaciones' } },
    { lista: 'APIH_Comites', id: 'COM-9', j: { estado: 'Programado', fecha: '2026-11-05', acciones: [] } },
    { lista: 'APIH_Hitos', id: 'HIT-801', j: { ini: 'PRJ-801', nombre: 'Hito movible', fase: 'Ejecución', fecha: '2026-11-20', resp: 'x' } },
  ]);
  await cmd(ADMIN, 'apih_comentar', { p_ini: 'PRJ-802', p_texto: 'nota SECRETO-B' });
  await cmd(ADMIN, 'apih_guardar_iniciativa', { p_id: 'PRJ-801', p_datos: { presupuesto: 222222 } });
  await cmd(ADMIN, 'apih_registrar_consumo', { p_id: 'PRJ-801', p_gastado: 33333 });
});

describe('confidencialidad', () => {
  it('SEC-01: la bitácora sigue el alcance de su iniciativa, también tras eliminarla', async () => {
    expect(await texto(LECTOR, 'APIH_Bitacora')).not.toContain('SECRETO-B');
    expect(await texto(LECTOR, 'APIH_Bitacora')).toContain('PRJ-801');
    await cmd(ADMIN, 'apih_eliminar_iniciativa', { p_id: 'PRJ-802' });
    expect(await texto(LECTOR, 'APIH_Bitacora')).not.toContain('SECRETO-B');
  });
  it('SEC-02: sin permiso de montos no se leen, no se escriben y no se confirman', async () => {
    const todo = (await texto(ED_TI, 'APIH_Proyectos')) + (await texto(ED_TI, 'APIH_Bitacora'));
    expect(todo).not.toMatch(/123456|222222|33333|11111|98765|222\.222|33\.333|11\.111/);
    expect(todo).toContain('Presupuesto: (reservado)');
    await expect(cmd(ED_TI, 'apih_confirmar_consumo', { p_id: 'PRJ-801' })).rejects.toThrow(/montos/);
    const prev = await cmd(ED_TI, 'apih_importar_proyecto', { p_ini: 'PRJ-801', p_archivo: { formato: 'apih-proyecto-archivo', proyecto_id: 'PRJ-801', proyecto: { presupuesto: 8, gastado: 9 } }, p_simular: true });
    expect(JSON.stringify(prev)).not.toMatch(/222222|33333|222\.222|33\.333/);
    await cmd(ED_TI, 'apih_guardar_iniciativa', { p_id: 'PRJ-801', p_datos: { presupuesto: 42, titulo: 'Propio' } });
    expect(m.fila('APIH_Proyectos', 'PRJ-801').presupuesto).toBe(222222);
    expect(await texto(ADMIN, 'APIH_Bitacora')).not.toContain('→ 42');
    expect(await texto(ADMIN, 'APIH_Bitacora')).toContain('123456 → 222222');
  });
  it('SEC-05: un lector no crea registros sin iniciativa', async () => {
    await expect(cmd(LECTOR, 'apih_guardar_compromiso', { p_datos: { texto: 'x', resp: 'y', limite: '2026-11-10' } })).rejects.toThrow(/sin permiso/);
    await expect(cmd(LECTOR, 'apih_guardar_decision', { p_datos: { titulo: 'x', tipo: 'Mantener', limite: '2026-11-10' } })).rejects.toThrow(/sin permiso/);
    await expect(cmd(ED_TI, 'apih_guardar_compromiso', { p_datos: { texto: 'x', resp: 'y', limite: '2026-11-10' } })).resolves.toBeTruthy();
  });
  it('SEC-06: al cambiar de área, el alcance de los hijos cambia con ella', async () => {
    await cmd(ADMIN, 'apih_guardar_iniciativa', { p_id: 'PRJ-801', p_datos: { titulo: 'Propio', areaArr: ['Operaciones'] } });
    expect(await texto(ED_TI, 'APIH_Hitos')).not.toContain('Hito movible');
    await expect(cmd(ED_TI, 'apih_hito_estado', { p_id: 'HIT-801', p_completado: true })).rejects.toThrow(/sin permiso/);
    expect(await texto(ED_OP, 'APIH_Hitos')).toContain('Hito movible');
    await expect(cmd(ED_OP, 'apih_hito_estado', { p_id: 'HIT-801', p_completado: true })).resolves.toBeTruthy();
  });
  it('SEC-07: el Reglas PMO respeta alcance y congelamiento', async () => {
    m.backend.perfiles.get(ED_TI)!.gobierna = true;
    await expect(cmd(ED_TI, 'apih_recordar_avance', { p_id: 'PRJ-802' })).rejects.toThrow(/no existe/);
    await expect(cmd(ED_TI, 'apih_accion_recuperacion', { p_id: 'PRJ-802' })).rejects.toThrow(/no existe/);
    await m.sembrar([{ lista: 'APIH_Config', id: 'cfg', j: { readOnly: true } }]);
    await expect(cmd(ED_TI, 'apih_recordar_avance', { p_id: 'PRJ-801' })).rejects.toThrow(/solo lectura/);
  });
});
