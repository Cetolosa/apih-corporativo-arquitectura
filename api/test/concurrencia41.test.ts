/* H07 / I05: dos sesiones sobre la misma versión (texto generado, casillas de comité, ajustes compartidos) */
import { describe, it, expect, beforeEach } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';
import { validarArgs } from '../src/http/esquemas.js';

let m: Mundo;
const cmd = (email: string, n: string, a: any = {}): Promise<any> => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const conflicto = { status: 409 };
beforeEach(async () => {
  m = new Mundo();
  await m.sembrar([
    { lista: 'APIH_Proyectos', id: 'PRJ-001', j: { tipo: 'Proyecto', titulo: 'P', lider: 'Eva TI', area: 'TI', estado: 'En curso', fase: 'Ejecución', rag: 'Verde', inicioPlan: '2026-10-01', finPlan: '2027-03-31' } },
    { lista: 'APIH_Comites', id: 'COM-001', j: { nombre: 'C', fecha: '2026-11-01', estado: 'Programado', participantes: [{ n: 'Ada', asistio: false }], temas: [], acciones: [{ id: 'ACC-1', texto: 'a', estado: 'Abierta' }], compromisos: [], decisiones: [] } },
  ]);
});

describe('concurrencia 4.1', () => {
  it('texto generado: una carga atrasada no reemplaza uno más nuevo', async () => {
    const cargar = (foco: string) => cmd(ADMIN, 'apih_hoja_ruta_guardar', { p_id: 'PRJ-001', p_datos: { generado: { foco } }, p_antes: { gen: { foco: null } } });
    await cargar('nuevo');
    await expect(cargar('viejo')).rejects.toMatchObject(conflicto);
    expect(m.fila('APIH_Proyectos', 'PRJ-001').ruta.gen.foco).toBe('nuevo');
  });
  it('casillas de comité: marcar lo ya marcado no reescribe ni repite la bitácora', async () => {
    const marcar = (col: string, ref: string) => cmd(ADMIN, 'apih_comite_marcar', { p_id: 'COM-001', p_col: col, p_ref: ref, p_valor: true });
    await marcar('acciones', 'ACC-1'); await marcar('participantes', '0');
    const filas = () => [...m.backend.rows.values()].filter(r => r.lista === 'APIH_Bitacora' || r.id === 'COM-001').map(r => r.id + r.actualizado);
    const antes = filas();
    await marcar('acciones', 'ACC-1'); await marcar('participantes', '0');
    expect(filas()).toEqual(antes);
  });
  it('ajustes compartidos y copias de presentación: sin la versión vigente no se reemplazan', async () => {
    const casos: [string, any, any][] = [['eventos', [1], [2]], ['ptpl', [1], [2]], ['psnap:PRS-1', { a: 1 }, { a: 2 }], [`cfgU:${ADMIN}`, { n: 'Ada', v: { ui: 'a' } }, { n: 'Ada', v: { ui: 'b' } }]];
    for (const [k, a, b] of casos) {
      const g = (p_valor: any, p_version?: string) => cmd(ADMIN, 'apih_guardar_ajuste', { p_clave: k, p_valor, p_version });
      const v1 = (await g(a, '')).version;
      await expect(g(b)).rejects.toMatchObject(conflicto);
      await expect(g(b, '')).rejects.toMatchObject(conflicto);
      await g(b, v1);
      await expect(g(a, v1)).rejects.toMatchObject(conflicto);
    }
  });
  it('dos personas a la vez sobre el mismo dato de la ficha: entra una', async () => {
    const g = (q: string, t: string) => cmd(q, 'apih_guardar_iniciativa', { p_id: 'PRJ-001', p_datos: { titulo: t }, p_antes: { titulo: 'P' } });
    const r = await Promise.allSettled([g(ADMIN, 'de Ada'), g(ED_TI, 'de Eva')]);
    expect(r.map(x => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(['de Ada', 'de Eva']).toContain(m.fila('APIH_Proyectos', 'PRJ-001').titulo);
  });
  it('la API admite p_antes al confirmar consumo (la pantalla lo envía)', () => {
    expect(() => validarArgs('apih_confirmar_consumo', { p_id: 'PRJ-001', p_antes: { gastado: 1 } })).not.toThrow();
  });
  it('completar con archivo: lo escrito después de la vista previa no se pisa (R4)', async () => {
    const p_archivo = { formato: 'apih-proyecto-archivo', proyecto_id: 'PRJ-001', proyecto: { resumen: 'del archivo' } };
    const vista = () => cmd(ADMIN, 'apih_importar_proyecto', { p_ini: 'PRJ-001', p_archivo, p_simular: true });
    const aplicar = (p_version: string) => cmd(ADMIN, 'apih_importar_proyecto', { p_ini: 'PRJ-001', p_archivo, p_simular: false, p_version });
    const v1 = (await vista()).version;
    await cmd(ADMIN, 'apih_guardar_iniciativa', { p_id: 'PRJ-001', p_datos: { resumen: 'de otra persona' } });
    await expect(aplicar(v1)).rejects.toMatchObject(conflicto);
    expect(m.fila('APIH_Proyectos', 'PRJ-001').resumen).toBe('de otra persona');
    expect((await aplicar((await vista()).version)).ok).toBe(1);
  });
});
