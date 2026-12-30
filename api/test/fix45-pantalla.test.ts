import { describe, expect, it } from 'vitest';
import { ADMIN, Mundo } from './helpers.js';
import { faseCascada } from '../src/commands/metodologia.js';
import { actualizacionSemanal } from '../src/commands/seguimiento.js';

const prj = (x: object = {}) => ({ lista: 'APIH_Proyectos', id: 'PRJ-001', j: { tipo: 'Proyecto', titulo: 'P', lider: 'Eva TI', area: 'TI', estado: 'En curso', rag: 'Verde', fase: 'Piloto', ...x } });
const metodo = { fasesProp: ['Recepción', 'Aprobación'], fasesPrj: ['Planificación', 'Piloto', 'Cierre'], faseDesc: { Piloto: 'prueba' }, tipos: [{ id: 'T-1', nombre: 'N', hitos: [{ n: 'a', fase: 'Piloto', dias: 1 }] }] };
const conCfg = async (m: Mundo, x: object = metodo) => m.sembrar([{ lista: 'APIH_Config', id: 'cfg', j: { metodo: x } }, prj()]);

describe('H33: renombrar fase es una sola operación', () => {
  it('renombra la configuración y los registros', async () => {
    const m = new Mundo(); await conCfg(m);
    await m.como(ADMIN, c => faseCascada(c, 'renombrar', 'Piloto', 'Marcha blanca'));
    const c = m.fila('APIH_Config', 'cfg').metodo;
    expect(c.fasesPrj).toEqual(['Planificación', 'Marcha blanca', 'Cierre']);
    expect(c.faseDesc).toEqual({ 'Marcha blanca': 'prueba' });
    expect(c.tipos[0].hitos[0].fase).toBe('Marcha blanca');
    expect(m.fila('APIH_Proyectos', 'PRJ-001').fase).toBe('Marcha blanca');
  });
  it('con la configuración ya renombrada no falla y arrastra los registros', async () => {
    const m = new Mundo(); await conCfg(m, { ...metodo, fasesPrj: ['Planificación', 'Marcha blanca', 'Cierre'] });
    await m.como(ADMIN, c => faseCascada(c, 'renombrar', 'Piloto', 'Marcha blanca'));
    expect(m.fila('APIH_Proyectos', 'PRJ-001').fase).toBe('Marcha blanca');
  });
  it('un nombre ya usado se rechaza sin cambiar nada', async () => {
    const m = new Mundo(); await conCfg(m);
    await expect(m.como(ADMIN, c => faseCascada(c, 'renombrar', 'Piloto', 'cierre'))).rejects.toThrow(/ya existe/);
    expect(m.fila('APIH_Config', 'cfg').metodo.fasesPrj).toEqual(metodo.fasesPrj);
    expect(m.fila('APIH_Proyectos', 'PRJ-001').fase).toBe('Piloto');
  });
});

describe('H28: logros en la actualización semanal', () => {
  it('ausente se conserva; vacío explícito borra', async () => {
    const m = new Mundo(); await m.sembrar([prj({ fase: 'Ejecución', logros: 'L', proximos: 'P' })]);
    await m.como(ADMIN, c => actualizacionSemanal(c, 'PRJ-001', { avance: 10 }, false));
    expect(m.fila('APIH_Proyectos', 'PRJ-001')).toMatchObject({ logros: 'L', proximos: 'P' });
    await m.como(ADMIN, c => actualizacionSemanal(c, 'PRJ-001', { avance: 10, logros: '' }, false));
    expect(m.fila('APIH_Proyectos', 'PRJ-001')).toMatchObject({ logros: '', proximos: 'P' });
  });
});
