/* Entrega 4.1 · importaciones y duplicados (I03, I04): identidad exacta, vista previa = guardado = informe */
import { describe, it, expect } from 'vitest';
import { Mundo, ADMIN } from './helpers.js';
import { importarProyecto } from '../src/commands/archivo.js';
import { cargarLote, importarIniciativas } from '../src/commands/importacion.js';
import { plantillaHitos } from '../src/commands/hitos.js';
import type { Ctx } from '../src/domain/ctx.js';

const PRJ = 'PRJ-001';
const base = { tipo: 'Proyecto', titulo: 'P', lider: 'Ada Admin', area: 'TI', estado: 'En curso', fase: 'Ejecución', rag: 'Verde', inicioPlan: '2026-10-01', finPlan: '2027-03-31', presupuesto: 1000, avance: 0 };
const hecho = { lista: 'APIH_Hitos', id: 'HIT-001', j: { ini: PRJ, nombre: 'Acta', fase: 'Ejecución', fecha: '2026-11-05', completado: true, fechaReal: '2026-10-20' } };
async function mundo(filas: { lista: string; id: string; j: any }[] = [], extra: any = {}) {
  const m = new Mundo();
  await m.sembrar([{ lista: 'APIH_Proyectos', id: PRJ, j: { ...base, ...extra } }, ...filas]);
  return m;
}
const adm = <T>(m: Mundo, fn: (c: Ctx) => Promise<T>) => m.como(ADMIN, fn);
const todas = (m: Mundo, l: string): any[] => [...m.backend.rows.values()].filter(r => r.lista === l).map(r => JSON.parse(r.datos.slice(3)));
const cuentas = (r: any) => ({ ok: r.ok, errores: r.errores, omitidos: r.omitidos });
const hito = (datos: any, id: string | null = null) => ({ k: 'hito', id, datos });
const riesgo = (desc: string) => ({ k: 'riesgo', id: null, datos: { ini: PRJ, desc, prob: 2, imp: 2 } });
const nuevo = (nombre: string, fase = 'Ejecución') => hito({ ini: PRJ, nombre, fase, fecha: '2027-01-15' });

describe('carga por lote (Excel)', () => {
  it('no duplica hitos ni riesgos, ni en el archivo ni contra lo vigente; lo parecido u otra fase entra; vista previa = guardado', async () => {
    const m = await mundo([hecho]);
    const items = [nuevo(' acta '), nuevo('Piloto'), nuevo('PILOTO'), nuevo('Piloto 2'), nuevo('Acta', 'Cierre'), riesgo('Atraso'), riesgo('atraso '), riesgo('Atraso de red')];
    const pre = await adm(m, c => cargarLote(c, 'x', PRJ, items, true));
    expect(todas(m, 'APIH_Hitos')).toHaveLength(1);
    expect(todas(m, 'APIH_Bitacora')).toHaveLength(0);
    const r = await adm(m, c => cargarLote(c, 'x', PRJ, items));
    expect(cuentas(r)).toEqual(cuentas(pre));
    expect(r.ok).toBe(5);
    expect(r.omitidos).toHaveLength(3);
    expect(todas(m, 'APIH_Hitos')).toHaveLength(4);
    expect(todas(m, 'APIH_Riesgos')).toHaveLength(2);
    const otra = await adm(m, c => cargarLote(c, 'x', PRJ, items));
    expect(otra.ok).toBe(0);
    expect(otra.omitidos).toHaveLength(items.length);
  });

  it('H25 la fecha real no cambia y se informa omitida; la segunda fila del mismo hito no pisa a la primera', async () => {
    const m = await mundo([hecho]);
    const items = [hito({ fechaReal: '2026-10-10' }, 'HIT-001'), hito({ fecha: '2026-11-06' }, 'HIT-001'), hito({ fecha: '2026-12-24' }, 'HIT-001')];
    for (const simular of [true, false]) {
      const r = await adm(m, c => cargarLote(c, 'x', PRJ, items, simular));
      expect(r.ok).toBe(1);
      expect(r.omitidos.join()).toMatch(/fechaReal 2026-10-10 no se importa/);
      expect(r.omitidos.join()).toMatch(/fila repetida/);
    }
    expect(m.fila('APIH_Hitos', 'HIT-001')).toMatchObject({ fecha: '2026-11-06', fechaReal: '2026-10-20' });
  });
});

describe('completar con archivo', () => {
  it('dos filas del mismo registro y una subfase repetida se informan, igual en vista previa y guardado', async () => {
    const m = await mundo([hecho]);
    const sf = { nombre: 'Piloto', fase: 'Ejecución' };
    const a = { formato: 'apih-proyecto-archivo', proyecto_id: PRJ, hitos: [{ id: 'HIT-001', nombre: 'Uno' }, { id: 'HIT-001', nombre: 'Dos' }, 'basura'], subfases: [sf, sf] };
    const pre = await adm(m, c => importarProyecto(c, PRJ, a, true));
    const r = await adm(m, c => importarProyecto(c, PRJ, a, false));
    expect([...r.omitidos, ...r.errores]).toEqual(pre.omitidos);
    expect(r.ok).toBe(pre.ok);
    expect(r.errores).toEqual([]);
    expect(r.omitidos).toHaveLength(3);
    expect(m.fila('APIH_Hitos', 'HIT-001').nombre).toBe('Uno');
  });
});

describe('importar iniciativas', () => {
  const x = { tipo: 'Proyecto', titulo: 'Nueva', area: 'TI', lider: 'Ada Admin', sponsor: "O'Higgins <x>", tags: ['ok', 5], avance: 500, deps: ['PRJ-999'],
    hitos: [{ nombre: 'Acta', fase: 'Ejecución', fecha: '2027-01-10' }, { nombre: 'ACTA', fase: 'Ejecución' }, { nombre: 'Acta', fase: 'Cierre' }, { fecha: '2027-01-01' }, { nombre: 'Res', resp: "D'Angelo", dias: 'muchos', fechaReal: 'ayer' }],
    riesgos: [{ desc: 'Atraso' }, { desc: 'atraso' }, { desc: 'Atraso de red', dueno: 'a<b', prob: 9, fRev: '2027-13-40' }] };

  it('repetidos dentro del archivo, todo valor descartado se informa; la vista previa no guarda y coincide', async () => {
    const m = await mundo();
    const items = [x, { ...x, titulo: ' nueva' }, { titulo: 'p' }];
    const pre = await adm(m, c => importarIniciativas(c, items, true));
    expect(todas(m, 'APIH_Hitos')).toHaveLength(0);
    expect(todas(m, 'APIH_Proyectos')).toHaveLength(1);
    const r = await adm(m, c => importarIniciativas(c, items));
    expect({ ...r, vistaPrevia: true }).toEqual(pre);
    expect(r).toMatchObject({ hitos: 3, riesgos: 2, omitidas: ['nueva', 'p'] });
    const av = r.avisos.join('\n');
    for (const re of [/repetido en Ejecución/, /riesgo «atraso» repetido/, /sin nombre/, /«sponsor» con un valor no válido/, /«tags» trae elementos/, /hito «Res»: «resp»/, /«dias»/, /«dueno»/, /«prob»/, /«fRev»/, /«avance» con un valor no válido/, /PRJ-999 no existe/]) expect(av).toMatch(re);
  });
});

describe('plantillas', () => {
  it('la plantilla no duplica un hito que solo difiere en mayúsculas o espacios', async () => {
    const m = await mundo([hecho, { lista: 'APIH_Config', id: 'cfg', j: { metodo: { tipos: [{ nombre: 'T', hitos: [{ n: 'ACTA ', fase: 'Ejecución', dias: 1 }, { n: 'Otro', fase: 'Ejecución', dias: 2 }] }] } } }]);
    expect(await adm(m, c => plantillaHitos(c, PRJ, 'T', ['Ejecución'], '2026-11-01', ''))).toBe(1);
  });
});
