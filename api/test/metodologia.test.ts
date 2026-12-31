/* Metodología y catálogos: I01 (referencias), I02 (sin recortes), H33 */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN } from './helpers.js';
import { faseCascada } from '../src/commands/metodologia.js';
import { guardarAjuste } from '../src/commands/ajustes.js';
import { importarIniciativas } from '../src/commands/importacion.js';

const cfg = { areas: ['TI', 'Libre'], metodo: { fasesProp: ['Recepción', 'Aprobación'], fasesPrj: ['Planificación', 'Piloto', 'Cierre'], tipos: [{ id: 'T-1', nombre: 'Uno', hitos: [] }] } };
async function mundo() {
  const m = new Mundo();
  await m.sembrar([{ lista: 'APIH_Config', id: 'cfg', j: cfg }, { lista: 'APIH_Proyectos', id: 'PRJ-001', j: { tipo: 'Proyecto', titulo: 'P', lider: 'Ada Admin', area: 'TI', estado: 'En curso', rag: 'Verde', fase: 'Planificación', tipoIni: 'Uno', faseNota: { Piloto: 'n' } } }]);
  return m;
}
const guardar = (m: Mundo, v: object) => m.como(ADMIN, c => guardarAjuste(c, 'cfg', v));

describe('catálogos', () => {
  it('no se quita un área ni una fase en uso; lo libre sí', async () => {
    const m = await mundo(), actual = m.fila('APIH_Config', 'cfg');
    await expect(guardar(m, { ...actual, areas: ['Libre'] })).rejects.toThrow(/la usan 1/);
    await expect(guardar(m, { ...actual, metodo: { ...cfg.metodo, fasesPrj: ['Planificación', 'Cierre'] } })).rejects.toThrow(/Eliminar fase/);
    await guardar(m, { ...actual, areas: ['TI'] });
    expect(m.fila('APIH_Config', 'cfg').areas).toEqual(['TI']);
  });
  it('renombrar un tipo arrastra las iniciativas', async () => {
    const m = await mundo();
    await m.como(ADMIN, c => faseCascada(c, 'renombrar_tipo', 'Uno', 'Dos'));
    expect(m.fila('APIH_Proyectos', 'PRJ-001').tipoIni).toBe('Dos');
    expect(m.fila('APIH_Config', 'cfg').metodo.tipos[0].nombre).toBe('Dos');
  });
});

describe('importar iniciativas no recorta textos', () => {
  it('la que no cabe no entra y se informa; la del límite exacto entra completa', async () => {
    const m = await mundo();
    const r = await m.como(ADMIN, c => importarIniciativas(c, [
      { titulo: 'Larga', desc: 'x'.repeat(501) },
      { titulo: 'Subfase larga', subfases: [{ nombre: 's'.repeat(121), fase: 'Piloto' }] },
      { titulo: 'Justa', desc: 'x'.repeat(500) },
    ]));
    expect(r.creadas.map((x: any) => x.titulo)).toEqual(['Justa']);
    expect(r.avisos.join()).toMatch(/Larga: no se importó.*501/);
    expect(r.avisos.join()).toMatch(/subfase tiene 121/);
  });
});
