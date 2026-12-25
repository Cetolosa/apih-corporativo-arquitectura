/* Tabla de Iniciativas por página: mismas cifras que apih_calculos, filtros, orden por cifras calculadas, cursor y permisos */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI, RESTR } from './helpers.js';
import { listaPortafolio, listaTablero, listaCronograma, listaRoadmap } from '../src/commands/listaPortafolio.js';
import { calculosBase } from '../src/commands/calculos.js';

const m = new Mundo();   // hoy = 2026-10-28
const ini = (id: string, area: string, extra = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area, tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', fase: 'Ejecución', rag: 'Verde', ...extra } });
const hito = (id: string, i: string, fecha: string, extra = {}) => ({ lista: 'APIH_Hitos', id, j: { ini: i, nombre: 'H ' + id, fecha, fase: 'Ejecución', ...extra } });
const pedir = (who: string, f: any = {}, lim = 100, cursor: string | null = null) => m.como(who, ctx => listaPortafolio(ctx, { p_filtros: f, p_limite: lim, p_cursor: cursor })) as Promise<any>;
const ids = (r: any) => r.filas.map((x: any) => x.id);

beforeAll(async () => {
  await m.sembrar([
    ini('PRJ-001', 'TI', { inicioPlan: '2026-01-01', finPlan: '2026-10-01', presupuesto: 100, avance: 40 }),
    ini('PRJ-002', 'Operaciones', { inicioPlan: '2026-01-01', finPlan: '2027-01-01', presupuesto: 50, moneda: 'USD', rag: 'Rojo' }),
    ini('PRJ-003', 'TI', { estado: 'Finalizado', fase: 'Cierre', finPlan: '2026-05-01', finReal: '2026-05-01' }),
    { lista: 'APIH_Propuestas', id: 'PRO-001', j: { titulo: 'Menús', area: 'TI', tipo: 'Propuesta', estado: 'Vigente', fase: 'Evaluación', lider: 'Omar Op' } },
    hito('h1', 'PRJ-001', '2026-12-15'), hito('h2', 'PRJ-001', '2026-09-01', { completado: true }), hito('h3', 'PRJ-002', '2026-11-10'),
  ]);
});

describe('apih_lista_portafolio', () => {
  it('entrega por fila las mismas cifras que apih_calculos, el conteo de hitos y el próximo', async () => {
    const r = await pedir(ADMIN), base: any = await m.como(ADMIN, ctx => calculosBase(ctx));
    expect(ids(r)).toEqual(['PRJ-001', 'PRJ-002', 'PRJ-003', 'PRO-001']);
    for (const x of r.filas) expect(x.calc).toEqual({ avance: base.ini[x.id].avance, desv: base.ini[x.id].desv });
    expect(r.filas[0].hitos).toEqual({ listos: 1, total: 2, proximo: { id: 'h1', nombre: 'H h1', fecha: '2026-12-15' } });
    expect(r.totales.presupuesto).toEqual({ CLP: 100, USD: 50 });
    expect(r.universo).toEqual({ proyectos: 3, propuestas: 1, responsables: ['Ada Admin', 'Omar Op'] });
  });
  it('entrega el pie de la tabla: beneficio, avance promedio de proyectos y atrasados según la tolerancia', async () => {
    const r = await pedir(ADMIN), base: any = await m.como(ADMIN, ctx => calculosBase(ctx));
    const prj = ['PRJ-001', 'PRJ-002', 'PRJ-003'];
    expect(r.totales.atrasados).toBe(prj.filter(i => base.ini[i].atrasado).length);
    expect(r.totales.atrasados).toBe(1);
    expect(r.totales.avance).toBeCloseTo(prj.reduce((s, i) => s + base.ini[i].avance, 0) / 3, 2);
    expect(r.totales.beneficio).toEqual({});
    expect((await pedir(ADMIN, { tipo: 'prop' })).totales).toMatchObject({ avance: 0, atrasados: 0 });
  });
  it('ordena por cifras calculadas y pagina sin repetir ni saltar, en ambos sentidos', async () => {
    for (const orden of ['desv', 'avance', 'afase', 'hitosn', 'fase', 'rag', 'titulo']) for (const dir of [1, -1]) {
      const entero = ids(await pedir(ADMIN, { orden, dir })), por1: string[] = [];
      let cursor: string | null = null;
      do { const r: any = await pedir(ADMIN, { orden, dir }, 1, cursor); por1.push(...ids(r)); cursor = r.cursor; } while (cursor);
      expect(por1, `${orden} ${dir}`).toEqual(entero);
      expect(entero).toHaveLength(4);
    }
    expect(ids(await pedir(ADMIN, { orden: 'desv', dir: -1 }))[0]).toBe('PRJ-001');
  });
  it('filtra en el servidor y los contadores del universo no cambian con la tabla', async () => {
    expect(ids(await pedir(ADMIN, { tipo: 'prop' }))).toEqual(['PRO-001']);
    expect(ids(await pedir(ADMIN, { hideDone: true }))).toEqual(['PRJ-001', 'PRJ-002', 'PRO-001']);
    expect(ids(await pedir(ADMIN, { q: 'men' }))).toEqual(['PRO-001']);
    expect(ids(await pedir(ADMIN, { rag: 'Rojo' }))).toEqual(['PRJ-002']);
    const r = await pedir(ADMIN, { resp: 'Omar Op' });
    expect(r.total).toBe(1); expect(r.universo.proyectos).toBe(3);
    expect((await pedir(ADMIN, { area: 'Operaciones' })).universo).toEqual({ proyectos: 1, propuestas: 0, responsables: ['Ada Admin'] });
  });
  it('respeta áreas y montos de quien consulta', async () => {
    const ed = await pedir(ED_TI), res = await pedir(RESTR);
    expect(ids(ed)).not.toContain('PRJ-002');
    expect(res.total).toBeLessThan(4);
    for (const who of [ED_TI, RESTR]) {
      const base: any = await m.como(who, ctx => calculosBase(ctx)), r = await pedir(who);
      expect(ids(r)).toEqual(Object.keys(base.ini).sort());
    }
  });
});

describe('apih_lista_tablero', () => {
  const tablero = (who: string, f: any = {}) => m.como(who, ctx => listaTablero(ctx, { p_filtros: f })) as Promise<any>;
  it('cuenta por fase y entrega solo las primeras tarjetas de cada columna', async () => {
    const r = await tablero(ADMIN);
    expect(r.columnas).toEqual({ 'Ejecución': expect.objectContaining({ total: 2, propuestas: 0 }), 'Cierre': expect.objectContaining({ total: 1 }), 'Evaluación': expect.objectContaining({ total: 1, propuestas: 1 }) });
    expect(r.total).toBe(4);
    const uno = await tablero(ADMIN, { limites: { 'Ejecución': 1 } });
    expect(ids(uno).sort()).toEqual(['PRJ-001', 'PRJ-003', 'PRO-001']);
    expect(uno.columnas['Ejecución'].total).toBe(2);
    expect((await tablero(ADMIN, { hideDone: true })).columnas.Cierre).toBeUndefined();
  });
  it('respeta áreas y no muestra Stand By', async () => {
    expect(ids(await tablero(ED_TI))).not.toContain('PRJ-002');
    await m.sembrar([ini('PRJ-009', 'TI', { estado: 'Stand By' })]);
    expect(ids(await tablero(ADMIN))).not.toContain('PRJ-009');
  });
});

describe('apih_lista_cronograma', () => {
  const crono = (f: any = {}, lim = 100, cursor: string | null = null) => m.como(ADMIN, ctx => listaCronograma(ctx, { p_filtros: f, p_limite: lim, p_cursor: cursor })) as Promise<any>;
  it('ordena por grupo e inicio, pagina sin saltar y deja fuera las que no tienen fechas', async () => {
    for (const group of ['', 'area', 'fase']) {
      const entero = ids(await crono({ group })), por1: string[] = [];
      let cursor: string | null = null;
      do { const r: any = await crono({ group }, 1, cursor); por1.push(...ids(r)); cursor = r.cursor; } while (cursor);
      expect(por1, group).toEqual(entero);
      expect(entero).not.toContain('PRO-001');
    }
    expect(ids(await crono({ fases: 'act' }))).not.toContain('PRJ-003');
    expect(ids(await crono({ group: 'area' }))[0]).toBe('PRJ-002');
  });
});

describe('apih_lista_roadmap', () => {
  const road = (f: any = {}, lim = 100, cursor: string | null = null) => m.como(ADMIN, ctx => listaRoadmap(ctx, { p_filtros: { desde: '2026-01-01', ...f }, p_limite: lim, p_cursor: cursor })) as Promise<any>;
  it('pagina la ventana sin saltar y cuadra entregas, antes y después', async () => {
    for (const lane of ['', 'area', 'lider', 'fase']) {
      const entero = await road({ lane }), por1: string[] = [];
      let cursor: string | null = null;
      do { const r: any = await road({ lane }, 1, cursor); por1.push(...ids(r)); cursor = r.cursor; } while (cursor);
      expect(por1, lane).toEqual(ids(entero));
      expect(entero.entregas.reduce((a: number, b: number) => a + b, 0)).toBe(entero.total);
      expect(entero.carriles.reduce((a: number, c: any) => a + c.n, 0)).toBeGreaterThanOrEqual(entero.total + entero.antes + entero.despues);
    }
    expect((await road({ desde: 'x' })).filas).toEqual([]);
  });
});
