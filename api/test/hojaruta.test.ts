/* Hoja de ruta: permisos de la marca, mezcla generado/lámina y escritura directa bloqueada */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { hojaRutaGuardar } from '../src/commands/hojaruta.js';
import { guardarIniciativa } from '../src/commands/iniciativa.js';
import { escribirFila } from '../src/domain/pipeline.js';

describe('hoja de ruta', () => {
  it('solo Administra marca; volver a generar no pisa lo editado; el formulario no la toca', async () => {
    const m = new Mundo();
    m.backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));
    await m.sembrar([{ lista: 'APIH_Proyectos', id: 'PRJ-010', j: { titulo: 'Base', area: 'TI', tipo: 'Proyecto', fase: 'Ejecución', estado: 'En curso', lider: 'L', deps: [] } }]);
    const g = (quien: string, p: any) => m.como(quien, c => hojaRutaGuardar(c, 'PRJ-010', p));
    const f = () => m.fila('APIH_Proyectos', 'PRJ-010');
    await expect(g(ED_TI, { prioritaria: true })).rejects.toThrow(/Administra/);
    await expect(m.como(ED_TI, c => escribirFila(c, 'APIH_Proyectos', 'PRJ-010', 'p1.' + JSON.stringify({ ...f(), prioritaria: true })))).rejects.toThrow(/hoja de ruta/);
    await g(ED_TI, { final: { foco: 'mío' } });
    await g(ADMIN, { prioritaria: true, atencion: 'Urgencia actual' });
    await expect(g(ADMIN, { atencion: 'Otra' })).rejects.toThrow(/no válido/);
    await g(ADMIN, { generado: { foco: 'A', avance: '10%', barras: [{ t: 'Piloto', de: '2026-12', a: '2027-01', e: 'actual' }] } });
    expect([f().ruta.fin.foco, f().ruta.fin.avance, f().ruta.gen.foco, f().ruta.nuevo]).toEqual(['mío', '10%', 'A', ['foco']]);
    await g(ADMIN, { final: { barras: [{ t: 'Discovery', de: '2026-12', a: '2027-01', e: 'inicio' }] } });
    await g(ADMIN, { usar: ['foco'] });
    expect([f().ruta.fin.foco, f().ruta.nuevo]).toEqual(['A', []]);
    await m.como(ADMIN, c => guardarIniciativa(c, 'PRJ-010', null, { titulo: 'Base 2', prioritaria: false, atencion: '', ruta: {} }));
    expect([f().titulo, f().prioritaria, f().atencion, f().ruta.fin.foco]).toEqual(['Base 2', true, 'Urgencia actual', 'A']);
  });
});
