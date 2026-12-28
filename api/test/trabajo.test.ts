/* «Mi trabajo» leyendo solo las filas de la persona y las señales pedidas: misma salida que leyendo todo */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP, RESTR } from './helpers.js';
import { trabajo } from '../src/commands/trabajo.js';

const m = new Mundo(), yo = 'Eva TI';
const d = (n: number) => new Date(Date.UTC(2026, 9, 28) + n * 86400000).toISOString().slice(0, 10);
const ini = (id: string, area: string, lider: string, extra = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area, tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider, inicioPlan: d(-60), finPlan: d(-5), presupuesto: 100, gastado: 90, actualizada: d(-40), ...extra } });
const leidas: string[] = [];

beforeAll(async () => {
  await m.sembrar([ini('PRJ-001', 'TI', yo), ini('PRJ-002', 'Operaciones', yo), ini('PRJ-003', 'TI', 'Omar Op'), ini('PRJ-004', 'TI', yo, { estado: 'Stand By' }), ini('PRJ-005', 'Operaciones', 'Omar Op'),
    { lista: 'APIH_Hitos', id: 'h1', j: { ini: 'PRJ-001', nombre: 'vencido', fecha: d(-3) } },
    { lista: 'APIH_Hitos', id: 'h2', j: { ini: 'PRJ-002', nombre: 'próximo', fecha: d(3) } },
    { lista: 'APIH_Hitos', id: 'h3', j: { ini: 'PRJ-003', nombre: 'ajeno', fecha: d(-3) } },
    { lista: 'APIH_Riesgos', id: 'r1', j: { ini: 'PRJ-003', desc: 'mío en ajena', dueno: yo, prob: 5, imp: 5, estado: 'Abierto', fRev: d(1) } },
    { lista: 'APIH_Riesgos', id: 'r2', j: { ini: 'PRJ-001', desc: 'de otro', dueno: 'Omar Op', prob: 5, imp: 5, estado: 'Abierto', fRev: d(1) } },
    { lista: 'APIH_Decisiones', id: 'd1', j: { ini: 'PRJ-005', titulo: 'pido', solicita: yo, estado: 'Pendiente', limite: d(2) } },
    { lista: 'APIH_Decisiones', id: 'd2', j: { ini: 'PRJ-004', titulo: 'en pausa', solicita: yo, estado: 'Pendiente', limite: d(2) } },
    { lista: 'APIH_Compromisos', id: 'c1', j: { ini: 'PRJ-003', texto: 'compromiso', resp: yo, estado: 'Abierto', limite: d(-1) } },
    { lista: 'APIH_Comites', id: 'k1', j: { nombre: 'Comité', acciones: [{ id: 'a1', ini: 'PRJ-005', texto: 'acción', resp: yo, estado: 'Abierta', limite: d(4) }] } }]);
  // un almacén que sabe cuáles son las filas de la persona, como Azure SQL
  m.backend.candidatosTrabajo = async p => {
    const de = async (l: string, f: (j: any) => boolean) => (await m.backend.loadList(l)).filter(r => f(JSON.parse(r.datos.slice(3)))).map(r => r.id);
    leidas.push(p);
    return { inis: await de('APIH_Proyectos', j => j.lider === p), riesgos: await de('APIH_Riesgos', j => j.dueno === p),
      decisiones: await de('APIH_Decisiones', j => j.solicita === p), compromisos: await de('APIH_Compromisos', j => j.resp === p) };
  };
});

describe('apih_trabajo por persona', () => {
  const pedidas = [[], ['PRJ-001'], ['PRJ-003', 'PRJ-004', 'NO-EXISTE']];
  it('da lo mismo que leer todo, por perfil y por señales pedidas', async () => {
    for (const email of [ADMIN, ED_TI, ED_OP, RESTR]) for (const p of pedidas) {
      const todo = await m.como(email, c => trabajo(c, p, true));
      expect(await m.como(email, c => trabajo(c, p)), `${email} ${p.join()}`).toEqual(todo);
    }
    expect(leidas.length).toBeGreaterThan(0);
  });
  it('trae lo propio y solo las señales pedidas', async () => {
    const r: any = await m.como(ED_TI, c => trabajo(c, ['PRJ-001']));
    expect(Object.keys(r.senales)).toEqual(['PRJ-001']);
    expect(r.trabajo.length).toBeGreaterThan(2);
    const todo: any = await m.como(ED_TI, c => trabajo(c));
    expect(r.senales['PRJ-001']).toEqual(todo.senales['PRJ-001']);
    expect(r.trabajo).toEqual(todo.trabajo);
  });
});
