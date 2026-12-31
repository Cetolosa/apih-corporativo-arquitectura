/* Editar una nota interna: el servidor la marca como editada y el catálogo de campos debe admitirlo. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { Mundo, ADMIN } from './helpers.js';
import { guardarNota } from '../src/commands/notas.js';

describe('nota interna', () => {
  it('se puede editar con el catálogo de campos puesto', async () => {
    const m = new Mundo();
    m.backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));
    await m.sembrar([{ lista: 'APIH_Proyectos', id: 'PRJ-001', j: { titulo: 'T', area: 'TI', tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución' } }]);
    const { id } = (await m.como(ADMIN, c => guardarNota(c, null, { ini: 'PRJ-001', tipo: 'interna', texto: 'original' }))) as { id: string };
    await m.como(ADMIN, c => guardarNota(c, id, { texto: 'corregida' }));
    expect(m.fila('APIH_Notas', id)).toMatchObject({ texto: 'corregida', edit: true });
  });
});
