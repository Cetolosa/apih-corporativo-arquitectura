/* Hallazgos R1, R2, R3, R5, R7 de la revisión independiente (I01, I02, I04, I05); paridad SQL en supabase/tests/175_hallazgos.sql */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN, ED_TI, perfil } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';
import { exigirCatalogosEnUso, faseCascada } from '../src/commands/metodologia.js';
import { guardarSubfase } from '../src/commands/hitos.js';
import type { Obj } from '../src/lib/j.js';

const PRJ = 'PRJ-001';
const prj = { tipo: 'Proyecto', titulo: 'Uno', lider: 'Ada Admin', area: 'TI,Zeta', estado: 'En curso', fase: 'Ejecución', rag: 'Verde', inicioPlan: '2026-10-01', finPlan: '2027-03-31', presupuesto: 1000, deps: [] };
const METODO = { fasesProp: ['Recepción', 'Evaluación', 'Caso de Negocio', 'Aprobación'], fasesPrj: ['Planificación', 'Diseño', 'Ejecución', 'Transición', 'Cierre'], tipos: [] };
const sf = (id: string, fase: string, nombre = 'Pruebas') => ({ id: `${PRJ}-${id}`, nombre, fase, inicio: '2026-10-01', fin: '2026-10-02', resp: '' });
async function mundo(extra: Obj = {}) {
  const m = new Mundo();
  await m.sembrar([{ lista: 'APIH_Config', id: 'cfg', j: { metodo: METODO } }, { lista: 'APIH_Proyectos', id: PRJ, j: { ...prj, ...extra } },
    { lista: 'APIH_Hitos', id: 'HIT-001', j: { ini: PRJ, nombre: 'H', fase: 'Ejecución', fecha: '2026-11-05', completado: false } }]);
  return m;
}
const cmd = (m: Mundo, n: string, a: Obj, como = ADMIN) => m.como(como, c => COMANDOS[n].run(c, a));
const todas = (m: Mundo, l: string): any[] => [...m.backend.rows.values()].filter(r => r.lista === l).map(r => JSON.parse(r.datos.slice(3)));

describe('R1 editar una solicitud de cambio', () => {
  const alta = (m: Mundo, extra: Obj = {}) => cmd(m, 'apih_solicitar_cambio', { p_ini: PRJ, p_tipo: 'Presupuesto', p_desc: 'original', p_motivo: 'm', p_pnue: 2000, ...extra });
  it('se guarda en el servidor, con las mismas reglas y sin pisar ni aprobar a ciegas', async () => {
    const m = await mundo();
    await alta(m);
    await cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { desc: ' corregida ' }, p_antes: { desc: 'original' } });
    expect(m.fila('APIH_Cambios', 'CHG-001')).toMatchObject({ desc: 'corregida', pNue: 2000, pAnt: 1000, estado: 'Solicitado' });
    await expect(cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { desc: 'x' }, p_antes: { desc: 'original' } })).rejects.toThrow(/otra persona cambió «desc»/);
    await expect(cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { desc: '' } })).rejects.toThrow(/indica qué cambia/);
    await expect(cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { fNue: '2026-09-01' } })).rejects.toThrow(/anterior al inicio plan/);
    await expect(cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { estado: 'Aprobado' } })).resolves.toBeTruthy();   // no editable por aquí
    expect(m.fila('APIH_Cambios', 'CHG-001').estado).toBe('Solicitado');
    await expect(cmd(m, 'apih_resolver_cambio', { p_id: 'CHG-001', p_estado: 'Aprobado', p_antes: { desc: 'original' } })).rejects.toThrow(/otra persona cambió «desc»/);
    await cmd(m, 'apih_resolver_cambio', { p_id: 'CHG-001', p_estado: 'Rechazado', p_nota: 'no', p_antes: { desc: 'corregida' } });
    await expect(cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { desc: 'x' } })).rejects.toThrow(/ya resuelta/);
  });
  it('quien no ve montos edita el texto y el monto propuesto se conserva', async () => {
    const m = await mundo();
    await alta(m);
    await cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { motivo: 'otro', pNue: 0 }, p_antes: { motivo: 'm', pNue: 0 } }, ED_TI);
    expect(m.fila('APIH_Cambios', 'CHG-001')).toMatchObject({ motivo: 'otro', pNue: 2000 });
    await expect(cmd(m, 'apih_guardar_cambio', { p_id: 'CHG-001', p_datos: { pNue: 5 } }, ED_TI)).rejects.toThrow(/montos/);
  });
});

describe('R2 importar iniciativas', () => {
  const items = [
    { titulo: 'Pausada sin motivo', estado: 'Pausado' }, { titulo: 'Finalizada', estado: 'Finalizado' },
    { titulo: 'Pausada', estado: 'Pausado', estadoMotivo: 'Presupuesto', estadoRev: '2026-12-01', clasif: 'Estratégico', gasto: 'CAPEX', contrato: 'Con contrato', ahorroReal: 40, problema: 'Lento', objetivos: 'Rápido', usuarios: 'Operación', solicitante: 'Ana', score: { valor: 3 }, tipoIni: 'Nada', raro: 1,
      hitos: [{ nombre: 'H', peso: 20, extra: 'x', completado: 'si' }], riesgos: [{ desc: 'R', otro: 'y' }] },
  ];
  it('cada dato se aplica o se informa; el estado se respeta o la iniciativa no entra; vista previa = guardado', async () => {
    const m = await mundo();
    const pre = await cmd(m, 'apih_importar_iniciativas', { p_items: items, p_simular: true });
    const r = await cmd(m, 'apih_importar_iniciativas', { p_items: items });
    expect({ ...r, vistaPrevia: true }).toEqual(pre);
    expect(r.creadas).toHaveLength(1);
    const av = r.avisos.join('\n');
    for (const re of [/Pausada sin motivo: no se importó.*estadoMotivo/, /Finalizada: no se importó/, /«raro» no se importa/, /«extra» no se importa/, /«otro» no se importa/, /«tipoIni» con un valor no válido/, /«completado» con un valor/]) expect(av).toMatch(re);
    expect(m.fila('APIH_Proyectos', r.creadas[0].id)).toMatchObject({ estado: 'Pausado', estadoMotivo: 'Presupuesto', estadoRev: '2026-12-01', clasif: 'Estratégico', gasto: 'CAPEX', contrato: 'Con contrato', ahorroReal: 40, problema: 'Lento', objetivos: 'Rápido', usuarios: 'Operación', solicitante: 'Ana', score: { valor: 3 } });
    expect(todas(m, 'APIH_Hitos').find(h => h.ini === r.creadas[0].id)).toMatchObject({ peso: 20 });
  });
});

describe('R3 área en uso', () => {
  it('cuenta las áreas combinadas y las asignadas a personas activas', async () => {
    const m = await mundo();
    m.backend.perfiles.set('p@aramark.cl', perfil({ email: 'p@aramark.cl', areas: ['Solo'] }));
    m.backend.perfiles.set('q@aramark.cl', perfil({ email: 'q@aramark.cl', areas: ['Libre'], activo: false }));
    const areas = ['TI', 'Zeta', 'Operaciones', 'Solo', 'Libre'];
    const quitar = (a: string) => m.como(ADMIN, c => exigirCatalogosEnUso(c, { areas }, { areas: areas.filter(x => x !== a) }));
    await expect(quitar('Zeta')).rejects.toThrow(/1 registro/);
    await expect(quitar('Solo')).rejects.toThrow(/persona/);
    await expect(quitar('Libre')).resolves.toBeUndefined();
  });
});

describe('R5 fases y subfases homónimas', () => {
  it('eliminar la fase se rechaza sin cambiar nada; datos ya repetidos se pueden editar', async () => {
    const m = await mundo({ subfases: [sf('SF1', 'Planificación'), sf('SF2', 'Diseño', 'pruebas ')] });
    await expect(m.como(ADMIN, c => faseCascada(c, 'eliminar', 'Diseño', 'Planificación'))).rejects.toThrow(/renombra una antes/);
    expect(m.fila('APIH_Proyectos', PRJ).subfases[1].fase).toBe('Diseño');
    const d = await mundo({ fasesFechas: { Ejecución: { ini: '2026-10-01', fin: '2027-03-31' } }, subfases: [sf('SF1', 'Ejecución'), sf('SF2', 'Ejecución')] });
    await d.como(ADMIN, c => guardarSubfase(c, PRJ, `${PRJ}-SF1`, { nombre: 'Pruebas', fase: 'Ejecución', resp: 'Otra' }));
    await expect(d.como(ADMIN, c => guardarSubfase(c, PRJ, null, { nombre: 'PRUEBAS', fase: 'Ejecución' }))).rejects.toThrow(/ya existe/);
  });
});

describe('R7 fila repetida en la carga', () => {
  it('se informa como repetida, no como cambio de otra persona', async () => {
    const m = await mundo();
    const f = (fecha: string) => ({ k: 'hito', id: 'HIT-001', datos: { fecha }, antes: { fecha: '2026-11-05' } });
    const r = await cmd(m, 'apih_cargar_lote', { p_items: [f('2026-11-08'), f('2026-11-09')], p_simular: true });
    expect(r).toMatchObject({ ok: 1, errores: [] });
    expect(r.omitidos.join()).toMatch(/fila repetida/);
  });
});
