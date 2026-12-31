/* I06 / H49: una sola regla de indicadores en el servidor; por moneda, sin denominador ni dato = null (mismos casos que 172_indicadores.sql) */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';
import { inicio } from '../src/commands/inicio.js';
import { resumenEjecutivo } from '../src/commands/resumenEjecutivo.js';
import { listaPortafolio } from '../src/commands/listaPortafolio.js';
import { calculosBase } from '../src/commands/calculos.js';
import { hallazgos } from '../src/commands/hallazgos.js';

const ini = (id: string, moneda: string, extra: object = {}) => ({ lista: 'APIH_Proyectos', id, j: { id, titulo: id, area: 'TI', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', categoria: 'K1', moneda, inicioPlan: '2026-01-01', finPlan: '2026-12-31', ...extra } });
const FILAS = [
  ini('PRJ-001', 'CLP', { presupuesto: 100, gastado: 50, beneficio: 150, ahorroReal: 30 }),
  ini('PRJ-002', 'USD', { presupuesto: 1000, gastado: 1200, beneficio: 2000 }),
  ini('PRJ-003', 'UF', { beneficio: 500, gastado: 7, categoria: 'K2' }),
  ini('PRJ-004', 'CLP', { presupuesto: 0, gastado: 900, beneficio: 1000, categoria: 'K2' }),
  ini('PRJ-005', 'CLP', { estado: 'Cancelado', presupuesto: 999, gastado: 999, beneficio: 1 }),
  ini('PRJ-006', 'USD', { presupuesto: 1000, categoria: 'K2' }),
];
const IDS = FILAS.map(f => f.id);
async function mundo(filas: any[] = FILAS) { const m = new Mundo(); await m.sembrar(filas); return m; }
const cmd = (m: Mundo, quien: string, n: string, a: any) => m.como(quien, c => COMANDOS[n]!.run(c, a)) as Promise<any>;

describe('indicadores financieros', () => {
  it('Inicio, resumen ejecutivo, portafolio y apih_finanzas entregan los mismos valores por moneda', async () => {
    const m = await mundo();
    const i: any = await m.como(ADMIN, c => inicio(c, {}));
    const r: any = await m.como(ADMIN, c => resumenEjecutivo(c, {}));
    const p: any = await m.como(ADMIN, c => listaPortafolio(c, {}));
    const f = await cmd(m, ADMIN, 'apih_finanzas', { p_ids: IDS, p_grupo: 'categoria' });
    expect(i.montos.fin.CLP).toMatchObject({ roi: 50, ejec: 50 });
    expect(i.montos.fin.USD).toMatchObject({ roi: 0, ejec: 60 });
    expect(i.montos.fin.UF).toBeUndefined();   // sin presupuesto: no disponible, nunca 0 %
    expect(r.montos.fin).toEqual(i.montos.fin);
    for (const k of ['CLP', 'USD']) { expect(p.totales.fin[k].ejec).toBe(i.montos.fin[k].ejec); expect(f.montos.fin[k].roi).toBe(i.montos.fin[k].roi); }
    expect([f.grupos.K1.fin.USD.ejec, f.grupos.K2.fin.USD.ejec, f.grupos.K2.fin.CLP]).toEqual([120, 0, undefined]);
  });

  it('por iniciativa un campo ausente no es un cero', async () => {
    const ci: any = (await (await mundo()).como(ADMIN, c => calculosBase(c))).ini;
    expect(ci['PRJ-001']).toMatchObject({ ejec: 50, roi: 50, realPct: 20 });
    expect(ci['PRJ-003']).toMatchObject({ ejec: null, roi: null });
    expect(ci['PRJ-006']).toMatchObject({ ejec: null, roi: null, realPct: null });
  });

  it('sin permiso de montos no llega ningún indicador', async () => {
    const m = await mundo();
    const f = await cmd(m, ED_TI, 'apih_finanzas', { p_ids: IDS });
    expect(f.montos.fin).toEqual({});
    expect(f.items['PRJ-002'].ejec).toBeNull();
    expect(((await m.como(ED_TI, c => inicio(c, {}))) as any).montos.fin).toEqual({});
  });

  it('línea base y cambio de presupuesto en otra moneda: sin valor ganado y sin aprobar el monto', async () => {
    const m = await mundo([ini('PRJ-001', 'CLP', { presupuesto: 100, gastado: 50 })]);
    expect((await cmd(m, ADMIN, 'apih_congelar_base', { p_id: 'PRJ-001' })).moneda).toBe('CLP');
    const evm = () => m.como(ADMIN, async c => (await hallazgos(c, await calculosBase(c))).evm as any);
    expect((await evm())['PRJ-001']).toBeDefined();
    const { id } = await cmd(m, ADMIN, 'apih_solicitar_cambio', { p_ini: 'PRJ-001', p_tipo: 'Presupuesto', p_desc: 'Más', p_motivo: 'Motivo', p_pnue: 200 });
    const fila = m.backend.rows.get([...m.backend.rows.keys()].find(k => k.includes('PRJ-001'))!)!;
    fila.datos = fila.datos.replace('"moneda":"CLP","inicioPlan"', '"moneda":"USD","inicioPlan"');
    expect((await evm())['PRJ-001']).toBeUndefined();
    await expect(cmd(m, ADMIN, 'apih_resolver_cambio', { p_id: id, p_estado: 'Aprobado' })).rejects.toThrow(/se pidió en CLP/);
  });
});
