/* Una prueba por hallazgo de indicadores (H35–H49). Cubren la ruta de referencia (memoria); la paridad con Azure SQL va en listas.integ.test.ts. */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { trabajo } from '../src/commands/trabajo.js';
import { contadores } from '../src/commands/contadores.js';
import { inicio } from '../src/commands/inicio.js';
import { resumenEjecutivo } from '../src/commands/resumenEjecutivo.js';
import { listaTramites } from '../src/commands/listasTramites.js';
import { calculosBase, personasDir, resumen } from '../src/commands/calculos.js';
import { hallazgos } from '../src/commands/hallazgos.js';
import { cielo } from '../src/commands/cielo.js';

const d = (n: number) => new Date(Date.UTC(2026, 9, 28) + n * 86400000).toISOString().slice(0, 10);
const ini = (id: string, extra: object = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area: 'TI', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: 'Eva TI', creada: d(-100), actualizada: d(0), inicioPlan: d(-60), finPlan: d(60), ...extra } });
const reg = (lista: string, id: string, j: object) => ({ lista, id, j });
async function mundo(...filas: { lista: string; id: string; j: any }[]) { const m = new Mundo(); await m.sembrar(filas); return m; }
const cifras = (m: Mundo, p_filtros: object = {}) => m.como(ADMIN, c => inicio(c, { p_filtros })) as Promise<any>;
const reglas = async (m: Mundo): Promise<any[]> => m.como(ADMIN, async c => (await hallazgos(c, await calculosBase(c))).hallazgos as any[]);

describe('indicadores', () => {
  it('H35: «Mi trabajo» no cambia al pedir ninguna señal', async () => {
    const m = await mundo(ini('PRJ-001', { ultimoInforme: d(0), finPlan: d(14) }));
    const todo: any = await m.como(ED_TI, c => trabajo(c)), sin: any = await m.como(ED_TI, c => trabajo(c, []));
    expect(sin.trabajo).toEqual(todo.trabajo);
    expect(sin.trabajo.filter((x: any) => x.k === 'upd')).toEqual([]);
  });

  it('H36: el menú no cuenta hitos vencidos de proyectos cancelados', async () => {
    const m = await mundo(ini('PRJ-001', { estado: 'Cancelado' }), reg('APIH_Hitos', 'h1', { ini: 'PRJ-001', nombre: 'h', fecha: d(-3) }));
    expect(((await m.como(ADMIN, c => contadores(c, {}))) as any).hitos).toBe(0);
    expect((await cifras(m)).hitos.vencidos).toBe(0);
  });

  it('H37: con filtro de área, los riesgos abiertos y el top son del área y sin cancelados', async () => {
    const r = (id: string, i: string, prob: number) => reg('APIH_Riesgos', id, { ini: i, desc: id, prob, imp: prob, estado: 'Abierto' });
    const m = await mundo(ini('PRJ-001'), ini('PRJ-002', { area: 'Operaciones' }), ini('PRJ-003', { estado: 'Cancelado' }), r('r1', 'PRJ-001', 2), r('r2', 'PRJ-002', 3), r('r3', 'PRJ-003', 3));
    const x = await cifras(m, { area: 'TI' });
    expect(x.kpis.riesgosCrit).toBe(0);
    expect(x.riesgos).toEqual({ abiertos: 1, top: ['r1'] });
  });

  it('H38: el máximo personal del líder genera «Sobrecarga de líder»', async () => {
    const m = await mundo(ini('PRJ-001'), ini('PRJ-002'));
    const x: any[] = await m.como(ADMIN, async c => { (await c.cfg()).capPers = { 'eva ti': 1 }; return (await hallazgos(c, await calculosBase(c))).hallazgos as any[]; });
    expect(x.find(h => h.regla === 'Sobrecarga de líder' && h.titulo.includes('capacidad 1'))).toBeTruthy();
  });

  it('H39: cancelar la predecesora deja una alerta hasta quitar la dependencia', async () => {
    const m = await mundo(ini('PRJ-001', { estado: 'Cancelado' }), ini('PRJ-002', { deps: ['PRJ-001'] }));
    const alerta = async () => (await reglas(m)).filter(h => h.regla === 'Dependencias críticas');
    expect((await alerta()).map(h => [h.ini, h.titulo.includes('cancelada')])).toEqual([['PRJ-002', true]]);
    await m.sembrar([ini('PRJ-002', { deps: [] })]);
    expect(await alerta()).toEqual([]);
  });

  it('H40: el resumen ejecutivo no anuncia hitos de proyectos cancelados', async () => {
    const m = await mundo(ini('PRJ-001', { estado: 'Cancelado' }), ini('PRJ-002'),
      reg('APIH_Hitos', 'h1', { ini: 'PRJ-001', nombre: 'muerto', fecha: d(5) }), reg('APIH_Hitos', 'h2', { ini: 'PRJ-002', nombre: 'vivo', fecha: d(5) }));
    const r: any = await m.como(ADMIN, c => resumenEjecutivo(c, {}));
    expect(r.proximos.map((h: any) => h.nombre)).toEqual(['vivo']);
  });

  it('H42: «Cumplidos» no cuenta los cancelados', async () => {
    const c = (id: string, estado: string) => reg('APIH_Compromisos', id, { texto: id, estado, resp: 'Ada Admin', limite: d(1) });
    const m = await mundo(c('c1', 'Cancelado'), c('c2', 'Cumplido'), c('c3', 'Abierto'));
    const r: any = await m.como(ADMIN, x => listaTramites(x, 'acu', { p_filtros: { vista: 'todos', estado: '' } }));
    expect(r.totales).toMatchObject({ abiertos: 1, cumplidos: 1 });
  });

  it('H43: editar la ficha no enciende «Al día»; el informe de avance sí', async () => {
    const m = await mundo(ini('PRJ-001', { actualizada: d(0) }), reg('APIH_Bitacora', 'b1', { ini: 'PRJ-001', tipo: 'Actualización', ts: d(0) + 'T10:00:00', texto: 'Hito completado: x' }));
    const alDia = async () => ((await m.como(ADMIN, c => cielo(c))) as any).proy['PRJ-001'].st.dia;
    expect(await alDia()).toBe('off');
    await m.sembrar([reg('APIH_Bitacora', 'b2', { ini: 'PRJ-001', tipo: 'Actualización', ts: d(0) + 'T11:00:00', texto: 'Actualización semanal: sin cambios de indicadores' })]);
    expect(await alDia()).toBe('on');
  });

  it('H44: una fase propia de la metodología cuenta como activa en todas partes', async () => {
    const m = await mundo(ini('PRJ-001', { fase: 'Piloto', rag: 'Verde', lider: 'Ada Admin', actualizada: d(-40) }));
    const [x, t, ct, on] = await m.como(ADMIN, async c => {
      (await c.cfg()).metodo = { fasesPrj: ['Planificación', 'Piloto', 'Cierre'] };
      return [await inicio(c, {}, true), await trabajo(c), await cielo(c), (await resumen(c, await calculosBase(c))).ontrack] as any[];
    });
    expect(x.kpis.activos).toBe(1);
    expect(x.fases.activos).toEqual({ Piloto: 1 });
    expect(x.criticos).toEqual(['PRJ-001']);
    expect(Object.keys(ct.proy)).toEqual(['PRJ-001']);
    expect(on['PRJ-001']).toBe(true);
    expect(t.trabajo.map((i: any) => i.k)).toContain('upd');
  });

  it('H45: el directorio incluye los roles en propuestas, sin sumarlas a proyectos liderados', async () => {
    const m = await mundo(reg('APIH_Propuestas', 'PROP-001', { titulo: 'P', area: 'TI', tipo: 'Propuesta', estado: 'Vigente', fase: 'Evaluación', lider: 'Eva TI', sponsor: 'Sonia' }));
    const p = await m.como(ADMIN, c => personasDir(c));
    expect(p.find(x => x.n === 'Eva TI')).toMatchObject({ roles: { 'Líder de propuesta': 1 }, lidera: 0 });
    expect(p.find(x => x.n === 'Sonia')).toMatchObject({ roles: { Sponsor: 1 } });
  });

  it('H48: «Mi trabajo» trae el hito asignado aunque no lidere, también en la lectura acotada', async () => {
    const m = await mundo(ini('PRJ-001', { lider: 'Omar Op' }), reg('APIH_Hitos', 'h1', { ini: 'PRJ-001', nombre: 'delegado', fecha: d(-2), resp: 'Eva TI' }),
      reg('APIH_Hitos', 'h2', { ini: 'PRJ-001', nombre: 'ajeno', fecha: d(-2), resp: 'Omar Op' }));
    const hitos = async (p: string[] | null) => ((await m.como(ED_TI, c => trabajo(c, p))) as any).trabajo.filter((x: any) => x.k === 'hito').map((x: any) => x.id);
    expect(await hitos(null)).toEqual(['h1']);
    m.backend.candidatosTrabajo = async () => ({ inis: ['PRJ-001'], riesgos: [], decisiones: [], compromisos: [] });   // como la consulta SQL: incluye la iniciativa del hito
    expect(await hitos([])).toEqual(['h1']);
  });

  it('H49: presupuesto y beneficio salen del mismo conjunto', async () => {
    const x = { presupuesto: 1000, beneficio: 2000, moneda: 'CLP' };
    const m = await mundo(ini('PRJ-001', x), ini('PRJ-002', { ...x, estado: 'Finalizado' }), ini('PRJ-003', { ...x, estado: 'Cancelado' }));
    const { montos } = await cifras(m);
    expect([montos.pres.CLP, montos.beneficio.CLP]).toEqual([2000, 4000]);
  });
});
