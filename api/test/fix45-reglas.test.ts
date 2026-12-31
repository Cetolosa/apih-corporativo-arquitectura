/* H43 (la antigüedad del avance sale del informe semanal) y H44 (fases según la metodología). Ruta de referencia (memoria). */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { trabajo } from '../src/commands/trabajo.js';
import { actualizacionSemanal } from '../src/commands/seguimiento.js';
import { calculosBase } from '../src/commands/calculos.js';
import { hallazgos } from '../src/commands/hallazgos.js';
import { listaCalendario } from '../src/commands/listaCalendario.js';
import { listaCronograma } from '../src/commands/listaPortafolio.js';
import { resumenDe } from '../src/domain/resumen.js';
import { escribirFila } from '../src/domain/pipeline.js';

const d = (n: number) => new Date(Date.UTC(2026, 9, 28) + n * 86400000).toISOString().slice(0, 10);
const ini = (id: string, extra: object = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area: 'TI', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: 'Eva TI', creada: d(-100), actualizada: d(0), inicioPlan: d(-60), finPlan: d(60), ...extra } });
async function mundo(...filas: { lista: string; id: string; j: any }[]) { const m = new Mundo(); await m.sembrar(filas); return m; }
const reglas = (m: Mundo): Promise<any[]> => m.como(ADMIN, async c => (await hallazgos(c, await calculosBase(c))).hallazgos as any[]);
const tarea = async (m: Mundo) => ((await m.como(ED_TI, c => trabajo(c))) as any).trabajo.filter((x: any) => x.k === 'upd');
const editar = (m: Mundo, extra: object) => m.como(ED_TI, c => escribirFila(c, 'APIH_Proyectos', 'PRJ-001', 'p1.' + JSON.stringify({ ...m.fila('APIH_Proyectos', 'PRJ-001'), ...extra })));
const METODO = { lista: 'APIH_Config', id: 'cfg', j: { metodo: { fasesPrj: ['Planificación', 'Diseño', 'Ejecución', 'Piloto', 'Transición', 'Cierre'] } } };

describe('H43: antigüedad del avance', () => {
  it('editar la ficha no apaga la alerta ni la tarea; el informe sí', async () => {
    const m = await mundo(ini('PRJ-001', { creada: d(-40) }));
    await editar(m, { titulo: 'Ortografía', actualizada: d(0) });
    const a = (await reglas(m)).find(h => h.regla === 'Sin actualización');
    expect(a.titulo).toContain('hace 40 d');
    expect(a.detalle).toContain('Sin informes de avance desde');
    expect((await tarea(m)).map((x: any) => x.t)).toEqual(['Actualizar avance (hace 40 d)']);
    await m.como(ED_TI, c => actualizacionSemanal(c, 'PRJ-001', null, true));
    expect(m.fila('APIH_Proyectos', 'PRJ-001').ultimoInforme).toBe(d(0));
    expect((await reglas(m)).filter(h => h.regla === 'Sin actualización')).toEqual([]);
    expect(await tarea(m)).toEqual([]);
  });

  it('la ficha no puede escribir la fecha del informe', async () => {
    const m = await mundo(ini('PRJ-001', { ultimoInforme: d(-30) }));
    await editar(m, { ultimoInforme: d(0) });
    expect(m.fila('APIH_Proyectos', 'PRJ-001').ultimoInforme).toBe(d(-30));
    const m2 = await mundo(ini('PRJ-001'));
    await expect(editar(m2, { ultimoInforme: d(0) })).rejects.toThrow('campo desconocido');
  });

  it('el resumen guardado (SQL) usa la misma fecha', async () => {
    const m = await mundo(ini('PRJ-001', { ultimoInforme: d(-20) }), ini('PRJ-002', { creada: d(-7) }));
    const act = (id: string) => m.como(ADMIN, async c => (await resumenDe(c, 'APIH_Proyectos', m.fila('APIH_Proyectos', id), id)).act);
    expect([await act('PRJ-001'), await act('PRJ-002')]).toEqual([d(-20), d(-7)]);
  });
});

describe('H44: fases de la metodología', () => {
  it('el calendario incluye las entregas de fases personalizadas', async () => {
    const m = await mundo(METODO, ini('PRJ-001', { fase: 'Piloto', finPlan: d(5) }));
    const r: any = await m.como(ADMIN, c => listaCalendario(c, { p_filtros: { desde: d(0), hasta: d(10), tipos: ['Entrega'] } }));
    expect(r.filas.map((x: any) => x.ini)).toEqual(['PRJ-001']);
  });

  it('secuencia y «pausar» valen en una fase propia anterior a Ejecución, no en una posterior', async () => {
    const filas = (fase: string) => [METODO, ini('PRJ-001', { finPlan: d(30) }), ini('PRJ-002', { fase, prioridad: 'Baja', deps: ['PRJ-001'], inicioPlan: d(-10) })];
    const de = async (fase: string) => {
      const m = await mundo(...filas(fase));
      return m.como(ADMIN, async c => { (await c.cfg()).capPers = { 'eva ti': 1 }; return ((await hallazgos(c, await calculosBase(c))).hallazgos as any[])
        .filter(h => h.ini === 'PRJ-002' && (h.regla === 'Secuencia de dependencias' || String(h.titulo).startsWith('Considera pausar'))).length; });
    };
    expect(await de('Diseño')).toBe(2);
    expect(await de('Piloto')).toBe(0);
  });

  it('el cronograma «en ejecución» incluye las fases propias', async () => {
    const m = await mundo(METODO, ini('PRJ-001', { fase: 'Piloto' }), ini('PRJ-002', { fase: 'Cierre' }));
    const r: any = await m.como(ADMIN, c => listaCronograma(c, { p_filtros: { fases: 'act' } }));
    expect(r.filas.map((x: any) => x.id)).toEqual(['PRJ-001']);
  });
});
