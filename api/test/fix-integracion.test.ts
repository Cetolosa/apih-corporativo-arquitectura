/* Hallazgos detectados al integrar las correcciones */
import { describe, it, expect, beforeEach } from 'vitest';
import { Mundo, ADMIN, ED_TI, perfil } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';

const PMO = 'pmo@aramark.cl';
let m: Mundo;
const cmd = (email: string, n: string, a: any = {}): Promise<any> => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const alta = async (extra: any = {}): Promise<string> =>
  (await cmd(ADMIN, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Base', lider: 'Eva TI', area: 'TI', motivoAlta: 'x', ...extra } })).id;

beforeEach(() => { m = new Mundo(); m.backend.perfiles.set(PMO, perfil({ email: PMO, areas: ['Operaciones'], gobierna: true })); });

describe('integración', () => {
  it('no se agregan documentos a una iniciativa que no se ve', async () => {
    const id = await alta();
    await expect(cmd(PMO, 'apih_guardar_documento', { p_ini: id, p_datos: { nombre: 'x', url: 'https://ejemplo.invalid/a' } })).rejects.toThrow(/no existe/);
  });
});
