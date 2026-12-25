/* Calendario (cálculo de referencia): qué fechas entran, en qué orden, filtros, páginas y permisos */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, RESTR } from './helpers.js';
import { listaCalendario } from '../src/commands/listaCalendario.js';

const m = new Mundo();   // hoy = 2026-10-28
const reg = (lista: string, id: string, j: Record<string, unknown>) => ({ lista, id, j });
const ini = (id: string, area: string, extra = {}) => reg('APIH_Proyectos', id, { titulo: 'T ' + id, area, tipo: 'Proyecto', estado: 'En curso', lider: 'Ada Admin', fase: 'Ejecución', rag: 'Verde', ...extra });
const G = { desde: '2026-10-26', hasta: '2026-12-06', listaDesde: '2026-11-01', listaHasta: '2026-11-30' };
const pedir = (who: string, f: any = {}, lim = 100, cursor: string | null = null) => m.como(who, ctx => listaCalendario(ctx, { p_filtros: { ...G, ...f }, p_limite: lim, p_cursor: cursor })) as Promise<any>;
const ids = (r: any) => r.filas.map((x: any) => x.id);

beforeAll(async () => {
  await m.sembrar([
    ini('PRJ-001', 'TI', { finPlan: '2026-11-10' }),
    ini('PRJ-002', 'Operaciones', { finPlan: '2027-03-01' }),
    ini('PRJ-009', 'TI', { estado: 'Stand By', finPlan: '2027-03-01' }),
    reg('APIH_Hitos', 'h1', { ini: 'PRJ-001', nombre: 'H1', fecha: '2026-11-10' }),
    reg('APIH_Hitos', 'h2', { ini: 'PRJ-002', nombre: 'H2', fecha: '2026-11-03', completado: true }),
    reg('APIH_Hitos', 'h9', { ini: 'PRJ-009', nombre: 'oculto: Stand By', fecha: '2026-11-10' }),
    reg('APIH_Decisiones', 'DEC-1', { ini: 'PRJ-001', titulo: 'D1', estado: 'Pendiente', limite: '2026-11-10' }),
    reg('APIH_Decisiones', 'DEC-2', { ini: 'PRJ-001', titulo: 'D2', estado: 'Aprobada', limite: '2026-11-10' }),
    reg('APIH_Riesgos', 'RSK-1', { ini: 'PRJ-001', desc: 'R1', estado: 'Abierto', fRev: '2026-12-01' }),
    reg('APIH_Comites', 'COM-1', { nombre: 'C', fecha: '2026-11-02', acciones: [{ id: 'A1', texto: 'a', estado: 'Abierta', limite: '2026-11-10', ini: 'PRJ-001' }, { id: 'A2', texto: 'b', estado: 'Cerrada', limite: '2026-11-10' }], compromisos: [] }),
  ]);
});

describe('apih_lista_calendario', () => {
  it('cuenta por día, ordena por fecha y origen, y deja fuera cerrados y Stand By', async () => {
    const r = await pedir(ADMIN);
    expect(ids(r)).toEqual(['h2', 'h1', 'PRJ-001', 'DEC-1', 'A1']);
    expect(r.dias['2026-11-10'].n).toBe(4);
    expect(r.dias['2026-12-01'].n).toBe(1);   // dentro de la grilla, fuera del detalle del mes
    expect(r.total).toBe(5);
    expect([r.filtrados, r.universo]).toEqual([8, 8]);
  });
  it('pagina sin saltar y filtra por tipo, área e iniciativa', async () => {
    const out: string[] = [];
    let cursor: string | null = null;
    do { const r: any = await pedir(ADMIN, {}, 2, cursor); out.push(...ids(r)); cursor = r.cursor; } while (cursor);
    expect(out).toEqual(ids(await pedir(ADMIN)));
    expect(ids(await pedir(ADMIN, { tipos: ['Hito'] }))).toEqual(['h2', 'h1']);
    expect(ids(await pedir(ADMIN, { area: 'Operaciones' }))).toEqual(['h2']);
    expect(ids(await pedir(ADMIN, { ini: 'PRJ-002' }))).toEqual(['h2']);
    expect((await pedir(ADMIN, { hasta: '2027-06-01' })).filas).toEqual([]);
  });
  it('no entrega lo que la persona no ve', async () => {
    const r = await pedir(RESTR);
    for (const x of r.filas) expect(x.ini === '' || x.ini === 'PRJ-001' || x.k === 'acu').toBe(true);
    expect(ids(r)).not.toContain('h2');
  });
});
