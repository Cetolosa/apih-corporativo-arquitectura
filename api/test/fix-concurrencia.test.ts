/* Edición concurrente (H07): la segunda persona recibe conflicto y no sobrescribe */
import { describe, it, expect, beforeEach } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';

let m: Mundo, id: string;
const cmd = (email: string, n: string, a: any = {}): Promise<any> => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const guardar = (quien: string, datos: any, antes: any) => cmd(quien, 'apih_guardar_iniciativa', { p_id: id, p_datos: datos, p_antes: antes });

beforeEach(async () => {
  m = new Mundo();
  id = (await cmd(ADMIN, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Base', lider: 'Eva TI', area: 'TI', motivoAlta: 'x', resumen: 'v0' } })).id;
});

describe('edición concurrente', () => {
  it('el mismo dato cambiado por otra persona da conflicto y no se sobrescribe', async () => {
    await guardar(ADMIN, { resumen: 'de la primera' }, { resumen: 'v0' });
    await expect(guardar(ED_TI, { resumen: 'de la segunda' }, { resumen: 'v0' })).rejects.toMatchObject({ code: '40001', campo: 'resumen' });
    expect(m.fila('APIH_Proyectos', id).resumen).toBe('de la primera');
  });
  it('datos distintos, o el mismo valor, se guardan', async () => {
    await guardar(ADMIN, { resumen: 'nuevo' }, { resumen: 'v0' });
    await guardar(ED_TI, { titulo: 'Otro título' }, { titulo: 'Base' });
    await guardar(ED_TI, { resumen: 'nuevo' }, { resumen: 'v0' });
    expect(m.fila('APIH_Proyectos', id)).toMatchObject({ resumen: 'nuevo', titulo: 'Otro título' });
  });
  it('quien no ve el registro no puede sondear valores con p_antes', async () => {
    await expect(guardar(ED_OP, { resumen: 'z' }, { resumen: 'adivinado' })).rejects.toMatchObject({ code: '42501' });
  });
});
