/* Contratos compartidos con la SPA y con el prototipo: los mismos casos (JSON) que validan las compuertas y el avance en el navegador. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Mundo, ADMIN } from './helpers.js';
import { faltanTransicion, faltanAprobar } from '../src/commands/ciclo.js';
import { avanceCalc } from '../src/domain/plan.js';

const caso = (f: string): any[] => JSON.parse(readFileSync(new URL(`./contrato/${f}.json`, import.meta.url), 'utf8'));
const sorted = (a: string[]) => [...a];

describe('contrato · compuertas de transición', () => {
  for (const c of caso('gates_transicion')) {
    it(c.nombre, async () => {
      const m = new Mundo();
      const esProp = c.ini.tipo === 'Propuesta';
      const filas: any[] = [{ lista: esProp ? 'APIH_Propuestas' : 'APIH_Proyectos', id: 'PRJ-T1', j: { titulo: 'T', ...(esProp ? { estado: 'Vigente' } : {}), ...c.ini } }];
      c.hitos.forEach((h: any, i: number) => filas.push({ lista: 'APIH_Hitos', id: `HIT-${i + 1}`, j: { nombre: 'h' + i, ini: 'PRJ-T1', ...h } }));
      c.riesgos.forEach((r: any, i: number) => filas.push({ lista: 'APIH_Riesgos', id: `RSK-${i + 1}`, j: { desc: 'r' + i, ini: 'PRJ-T1', ...r } }));
      await m.sembrar(filas);
      const faltan = await m.como(ADMIN, ctx => faltanTransicion(ctx, 'PRJ-T1', c.hasta));
      expect(sorted(faltan)).toEqual(sorted(c.faltan));
    });
  }
});
describe('contrato · compuertas de aprobación', () => {
  for (const c of caso('gates_aprobar')) {
    it(c.nombre, async () => {
      const m = new Mundo();
      const filas: any[] = [{ lista: 'APIH_Propuestas', id: c.prop.id, j: { titulo: 'P', tipo: 'Propuesta', estado: 'Vigente', ...c.prop } }];
      (c.decisiones ?? []).forEach((d: any, i: number) => filas.push({ lista: 'APIH_Decisiones', id: `DEC-${i + 1}`, j: { titulo: 'd', ini: c.prop.id, ...d } }));
      await m.sembrar(filas);
      const faltan = await m.como(ADMIN, ctx => faltanAprobar(ctx, c.prop.id));
      expect(sorted(faltan)).toEqual(sorted(c.faltan));
    });
  }
});
describe('contrato · avance calculado', () => {
  for (const c of caso('avance_calc')) {
    it(c.nombre, async () => {
      const m = new Mundo();
      const filas: any[] = [{ lista: 'APIH_Proyectos', id: 'PRJ-A1', j: { titulo: 'A', tipo: 'Proyecto', estado: 'En curso', ...c.proy } }];
      c.hitos.forEach((h: any, i: number) => filas.push({ lista: 'APIH_Hitos', id: `HIT-${i + 1}`, j: { nombre: 'h' + i, ini: 'PRJ-A1', ...h } }));
      await m.sembrar(filas);
      const av = await m.como(ADMIN, async ctx => avanceCalc(ctx, JSON.parse((await ctx.uow.row('APIH_Proyectos', 'PRJ-A1'))!.datos.slice(3)), 'PRJ-A1'));
      expect(av).toBe(c.avance);
    });
  }
});
