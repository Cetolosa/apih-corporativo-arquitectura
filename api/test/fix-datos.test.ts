/* Integridad funcional: H23, H25–H30, H34, H46 */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN } from './helpers.js';
import { guardarHito, hitoEstado } from '../src/commands/hitos.js';
import { importarProyecto } from '../src/commands/archivo.js';
import { cargarLote } from '../src/commands/importacion.js';
import { actualizacionSemanal, accionRecuperacion } from '../src/commands/seguimiento.js';
import { solicitarCambio, resolverCambio } from '../src/commands/gestion.js';
import type { Ctx } from '../src/domain/ctx.js';

const PRJ = 'PRJ-001';
const base = { tipo: 'Proyecto', titulo: 'P', lider: 'Ada Admin', area: 'TI', estado: 'En curso', fase: 'Ejecución', rag: 'Verde', inicioPlan: '2026-10-01', finPlan: '2027-03-31', presupuesto: 1000, avance: 0 };
async function mundo(extra: any = {}, filas: { lista: string; id: string; j: any }[] = []) {
  const m = new Mundo();
  await m.sembrar([{ lista: 'APIH_Proyectos', id: PRJ, j: { ...base, ...extra } }, ...filas]);
  return m;
}
const adm = <T>(m: Mundo, fn: (c: Ctx) => Promise<T>) => m.como(ADMIN, fn);
const todas = (m: Mundo, l: string): any[] => [...m.backend.rows.values()].filter(r => r.lista === l).map(r => JSON.parse(r.datos.slice(3)));
const archivo = (extra: any) => ({ formato: 'apih-proyecto-archivo', proyecto_id: PRJ, ...extra });
const hitoHecho = { lista: 'APIH_Hitos', id: 'HIT-001', j: { ini: PRJ, nombre: 'Acta', fase: 'Ejecución', fecha: '2026-11-05', completado: true, fechaReal: '2026-10-20' } };

describe('integridad de datos', () => {
  it('H23 repetir la confirmación conserva la fecha real y no duplica bitácora', async () => {
    const m = await mundo({}, [{ lista: 'APIH_Hitos', id: 'HIT-001', j: { ini: PRJ, nombre: 'Acta', fase: 'Ejecución', fecha: '2026-11-05', completado: false, fechaReal: null } }]);
    await adm(m, c => hitoEstado(c, 'HIT-001', true));
    m.reloj.t = new Date('2026-10-29T15:00:00Z');
    const r = await adm(m, c => hitoEstado(c, 'HIT-001', true));
    expect(r.fechaReal).toBe('2026-10-28');
    expect(m.fila('APIH_Hitos', 'HIT-001').fechaReal).toBe('2026-10-28');
    expect(todas(m, 'APIH_Bitacora').filter(b => b.texto.startsWith('Hito completado'))).toHaveLength(1);
  });

  it('H25 la importación informa la fecha real como omitida, nunca como aplicada', async () => {
    const m = await mundo({}, [hitoHecho]);
    for (const simular of [true, false]) {
      const r = await adm(m, c => importarProyecto(c, PRJ, archivo({ hitos: [{ id: 'HIT-001', fechaReal: '2026-10-10' }] }), simular));
      expect(r.cambios).toEqual([]);
      expect(r.ok).toBe(0);
      expect(r.omitidos.join()).toMatch(/fechaReal 2026-10-10 no se importa/);
    }
    expect(m.fila('APIH_Hitos', 'HIT-001').fechaReal).toBe('2026-10-20');
  });

  it('H26 filas duplicadas dentro del archivo crean un solo hito; otra fase es otro hito', async () => {
    const m = await mundo();
    const h = { nombre: 'Piloto', fase: 'Ejecución', fecha: '2027-01-15' };
    const a = archivo({ hitos: [h, { ...h, nombre: ' piloto ' }, { ...h, fase: 'Cierre' }] });
    const pre = await adm(m, c => importarProyecto(c, PRJ, a, true));
    const r = await adm(m, c => importarProyecto(c, PRJ, a, false));
    expect(r.ok).toBe(2);
    expect(r.cambios).toEqual(pre.cambios);
    expect(r.omitidos.join()).toMatch(/Fila 2 de hitos: .*ya existe/);
    expect(todas(m, 'APIH_Hitos')).toHaveLength(2);
  });

  it('H27 cambios solo lista lo persistido; lo rechazado va en omitidos', async () => {
    const m = await mundo();
    const a = archivo({ proyecto: { titulo: 'Nuevo título', rag: 'Morado' } });
    for (const simular of [true, false]) {
      const r = await adm(m, c => importarProyecto(c, PRJ, a, simular));
      expect(r.cambios.join()).toMatch(/titulo: P → Nuevo título/);
      expect(r.cambios.join()).not.toMatch(/rag/);
      expect(r.omitidos.join()).toMatch(/Ficha rag/);
    }
    expect(m.fila('APIH_Proyectos', PRJ)).toMatchObject({ titulo: 'Nuevo título', rag: 'Verde' });
  });

  it('H28 campo ausente se conserva; vacío explícito borra', async () => {
    const m = await mundo({ proximos: 'Validar entregable', issue: 'Esperando aprobación', finEst: '2027-04-10' });
    await adm(m, c => actualizacionSemanal(c, PRJ, { avance: 10 }, false));
    expect(m.fila('APIH_Proyectos', PRJ)).toMatchObject({ proximos: 'Validar entregable', issue: 'Esperando aprobación', finEst: '2027-04-10' });
    await adm(m, c => actualizacionSemanal(c, PRJ, { avance: 10, proximos: '', issue: '', finEst: '' }, false));
    const p = m.fila('APIH_Proyectos', PRJ);
    expect([p.proximos, p.issue, p.finEst]).toEqual(['', '', null]);
  });

  it('H29 no se aprueba un cambio evaluado contra un presupuesto que ya no rige', async () => {
    const m = await mundo();
    const pedir = (pNue: number) => adm(m, c => solicitarCambio(c, { p_ini: PRJ, p_tipo: 'Presupuesto', p_desc: 'x', p_motivo: 'y', p_pnue: pNue }));
    const a = await pedir(1200), b = await pedir(1400);
    await adm(m, c => resolverCambio(c, a.id, 'Aprobado'));
    await expect(adm(m, c => resolverCambio(c, b.id, 'Aprobado'))).rejects.toMatchObject({ detalle: expect.stringMatching(/era 1000 y hoy es 1200/) });
    expect(m.fila('APIH_Proyectos', PRJ).presupuesto).toBe(1200);
    expect(m.fila('APIH_Cambios', b.id).estado).toBe('Solicitado');
    await adm(m, c => resolverCambio(c, b.id, 'Rechazado', 'reevaluar'));
  });

  it('H30 la bitácora no afirma que cambió la línea base y la base queda intacta', async () => {
    const snap = { fecha: '2026-10-01', inicio: '2026-10-01', fin: '2027-03-31', pres: 1000, hitos: [] };
    const m = await mundo({ base: snap });
    const a = await adm(m, c => solicitarCambio(c, { p_ini: PRJ, p_tipo: 'Presupuesto', p_desc: 'x', p_motivo: 'y', p_pnue: 1300 }));
    await adm(m, c => resolverCambio(c, a.id, 'Aprobado'));
    expect(m.fila('APIH_Proyectos', PRJ).base).toEqual(snap);
    const meta = todas(m, 'APIH_Bitacora').map(b => b.meta).filter(Boolean).join();
    expect(meta).toMatch(/presupuesto vigente; la línea base no se modifica/);
    expect(meta).not.toMatch(/Línea base actualizada/);
  });

  it('H34 crear o importar el último hito ya completado cierra igual que marcarlo después', async () => {
    const h = { ini: PRJ, nombre: 'Cierre', fase: 'Cierre', fecha: '2026-11-05' };
    const estado = (m: Mundo) => m.fila('APIH_Proyectos', PRJ).estado;
    const proy = () => mundo({ fase: 'Cierre', resultadoNota: 'Resultado alcanzado y documentado' });
    const despues = await proy();
    const { id } = await adm(despues, c => guardarHito(c, null, h));
    await adm(despues, c => hitoEstado(c, id, true));
    expect(estado(despues)).toBe('Finalizado');
    const alta = await proy();
    await adm(alta, c => guardarHito(c, null, { ...h, completado: true }));
    expect(estado(alta)).toBe('Finalizado');
    // importaciones: el cierre se evalúa con todas las filas, no tras la primera completada
    const filas = [{ ...h, completado: true }, { ...h, nombre: 'Pendiente' }];
    const imp = await proy();
    await adm(imp, c => importarProyecto(c, PRJ, archivo({ hitos: filas }), false));
    expect(estado(imp)).toBe('En curso');
    const imp2 = await proy();
    const r = await adm(imp2, c => importarProyecto(c, PRJ, archivo({ hitos: filas.slice(0, 1) }), false));
    expect(estado(imp2)).toBe('Finalizado');
    expect(r.cambios.join()).toMatch(/cierre automático/);
    const lote = await proy();
    await adm(lote, c => cargarLote(c, 'x', PRJ, filas.map(datos => ({ k: 'hito', datos }))));
    expect(estado(lote)).toBe('En curso');
    const lote2 = await proy();
    await adm(lote2, c => cargarLote(c, 'x', PRJ, [{ k: 'hito', datos: filas[0] }]));
    expect(estado(lote2)).toBe('Finalizado');
  });

  it('H46 usa el comité Programado de hoy en adelante más próximo, o falla con claridad', async () => {
    const com = (id: string, fecha: string) => ({ lista: 'APIH_Comites', id, j: { nombre: id, fecha, estado: 'Programado', acciones: [] } });
    const m = await mundo({}, [com('COM-001', '2026-10-15'), com('COM-003', '2026-11-20'), com('COM-002', '2026-10-30')]);
    const r = await adm(m, c => accionRecuperacion(c, PRJ));
    expect(r).toMatchObject({ comite: 'COM-002', fecha: '2026-10-30' });
    const solo = await mundo({}, [com('COM-001', '2026-10-15')]);
    await expect(adm(solo, c => accionRecuperacion(c, PRJ))).rejects.toMatchObject({ detalle: expect.stringMatching(/de hoy en adelante/) });
  });
});
