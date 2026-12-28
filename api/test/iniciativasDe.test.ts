/* Iniciativas en que responde una persona (filtro por persona sin las listas), según lo que ve quien pregunta */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { iniciativasDe } from '../src/commands/contadores.js';

const m = new Mundo();
const ini = (id: string, area: string, estado = 'En curso') => ({ lista: 'APIH_Proyectos', id, j: { titulo: id, area, tipo: 'Proyecto', estado, lider: 'Otra' } });
const de = (who: string, persona: unknown) => m.como(who, c => iniciativasDe(c, { p_filtros: { persona } }));

beforeAll(async () => {
  await m.sembrar([ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones'), ini('PRJ-003', 'TI'), ini('PRJ-004', 'TI', 'Stand By'),
    { lista: 'APIH_Hitos', id: 'h1', j: { ini: 'PRJ-001', nombre: 'h', resp: 'Quena' } },
    { lista: 'APIH_Riesgos', id: 'r1', j: { ini: 'PRJ-002', desc: 'r', dueno: 'Quena' } },
    { lista: 'APIH_Decisiones', id: 'd1', j: { ini: 'PRJ-003', titulo: 'd', solicita: 'Quena' } },
    { lista: 'APIH_Decisiones', id: 'd2', j: { ini: 'PRJ-004', titulo: 'd', solicita: 'Quena' } },
    { lista: 'APIH_Hitos', id: 'h2', j: { ini: 'PRJ-003', nombre: 'h', resp: 'quena' } }]);
});

describe('apih_iniciativas_de', () => {
  it('hitos, riesgos y decisiones (no las de iniciativas en Stand By), solo lo visible y con el nombre exacto', async () => {
    expect(await de(ADMIN, 'Quena')).toEqual(['PRJ-001', 'PRJ-002', 'PRJ-003']);
    expect(await de(ED_TI, 'Quena')).toEqual(['PRJ-001', 'PRJ-003']);
    expect(await de(ADMIN, 'Nadie')).toEqual([]);
    expect(await de('nadie@aramark.cl', 'Quena')).toEqual([]);
    await expect(de(ADMIN, '')).rejects.toThrow('falta la persona');
  });
});
