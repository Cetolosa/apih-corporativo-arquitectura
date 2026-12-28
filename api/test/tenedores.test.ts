/* Tenedores de la cartera: el resumen por proyecto da lo mismo que el cálculo completo de apih_cielo */
import { describe, it, expect, beforeAll } from 'vitest';
import { Mundo, ADMIN, ED_TI, RESTR } from './helpers.js';
import { cielo, lleno } from '../src/commands/cielo.js';
import { tenedorDe, carteraTenedores } from '../src/commands/tenedores.js';

const m = new Mundo();
const d = (n: number) => new Date(Date.UTC(2026, 9, 28) + n * 86400000).toISOString().slice(0, 10);
const ini = (id: string, area: string, extra = {}) => ({ lista: 'APIH_Proyectos', id, j: { titulo: 'T ' + id, area, tipo: 'Proyecto', estado: 'En curso', fase: 'Ejecución', lider: 'Eva TI', creada: d(-200), inicioPlan: d(-90), finPlan: d(30), avance: 40, hist: [[d(-20), 20], [d(-6), 40]], actualizada: d(-1), ...extra } });
const reg = (lista: string, id: string, j: object) => ({ lista, id, j });

beforeAll(async () => {
  const filas: any[] = [ini('PRJ-001', 'TI'), ini('PRJ-002', 'Operaciones', { avance: 100 }), ini('PRJ-003', 'TI', { finPlan: d(-20), actualizada: d(-40), hist: [] }),
    ini('PRJ-004', 'TI', { creada: d(-15) }), ini('PRJ-005', 'TI', { estado: 'Stand By' }), ini('PRJ-006', 'TI,Operaciones', { fase: 'Cierre' }), ini('PRJ-007', 'TI', { creada: d(30) })];
  for (const k of [1, 2, 3, 4, 6]) {
    const i = `PRJ-00${k}`;
    filas.push(reg('APIH_Hitos', `h${k}a`, { ini: i, nombre: 'a', fecha: d(-10 * k), completado: k % 2 === 0, fechaReal: k % 2 === 0 ? d(-5) : null }),
      reg('APIH_Hitos', `h${k}b`, { ini: i, nombre: 'b', fecha: d(20) }),
      reg('APIH_Compromisos', `c${k}`, { ini: i, texto: 'c', estado: k === 2 ? 'Cumplido' : 'Abierto', limite: d(-7 * k), fechaReal: k === 2 ? d(-15) : null, creada: d(-60) }),
      reg('APIH_Riesgos', `r${k}`, { ini: i, desc: 'r', estado: 'Abierto', prob: Math.min(k, 5), imp: 5, mit: k === 1 ? 'plan' : '', fRev: d(k - 2) }),
      reg('APIH_Bitacora', `b${k}`, { ini: i, tipo: 'Actualización', ts: d(-7 * (k - 1)) + 'T10:00:00', texto: k === 2 ? 'Sin novedades' : 'avance' }));
  }
  // otra persona lidera dos proyectos; Eva aporta ahí un cambio, un compromiso y una actualización (cuentan en sus insignias)
  filas.push(ini('PRJ-008', 'TI', { lider: 'Ana Otra' }), ini('PRJ-009', 'Operaciones', { lider: 'Ana Otra' }),
    reg('APIH_Cambios', 'x8', { ini: 'PRJ-008', tipo: 'Fecha', estado: 'Aprobado', solicita: 'Eva TI', fAnt: d(10), creada: d(-25) }),
    reg('APIH_Compromisos', 'c9', { ini: 'PRJ-009', texto: 'c', estado: 'Cumplido', resp: 'Eva TI', limite: d(-3), fechaReal: d(-4), creada: d(-60) }),
    reg('APIH_Bitacora', 'b9', { ini: 'PRJ-009', tipo: 'Actualización', autor: 'Eva TI', ts: d(-2) + 'T10:00:00', texto: 'Actualización semanal: listo' }));
  filas.push(reg('APIH_Cambios', 'x3', { ini: 'PRJ-003', tipo: 'Fecha', estado: 'Aprobado', creada: d(-25) }));
  await m.sembrar(filas);
});

describe('tenedores de la cartera', () => {
  it('cada proyecto da los mismos tenedores, semanas y «lleno» que apih_cielo', async () => {
    const c: any = await m.como(ADMIN, x => cielo(x));
    expect(Object.keys(c.proy).length).toBeGreaterThanOrEqual(5);
    for (const id of ['PRJ-001', 'PRJ-002', 'PRJ-003', 'PRJ-004', 'PRJ-005', 'PRJ-006', 'PRJ-007']) {
      const t = await m.como(ADMIN, x => tenedorDe(x, id)), p = c.proy[id];
      if (!p) { expect(t, id).toBeNull(); continue; }
      const n = (v: string) => Object.values(p.st).filter(s => s === v).length;
      expect(t, id).toEqual({ on: n('on'), off: n('off'), lleno: p.lleno === true, h: [...c.hist[id].map((h: any) => h?.[0] ?? 0), ...c.hist[id].map((h: any) => h?.[1] ?? 0)] });
    }
  });
  it('la cartera respeta área y perfil, y con el resumen guardado responde igual', async () => {
    for (const email of [ADMIN, ED_TI, RESTR]) for (const area of ['Todas', 'TI', 'Operaciones', 'NO-EXISTE']) {
      const a = { p_filtros: { area } }, ref: any = await m.como(email, c => carteraTenedores(c, a, true));
      // un almacén con el resumen de cada proyecto visible, sumado como lo hace la base
      // (se calcula antes: dentro de la llamada el almacén está tomado y no admite otra)
      const c: any = await m.como(email, x => cielo(x)), filas: { id: string; t: NonNullable<Awaited<ReturnType<typeof tenedorDe>>>; area: string }[] = [];
      const areas = new Map((await m.backend.loadList('APIH_Proyectos')).map(r => [r.id, JSON.parse(r.datos.slice(3)).area as string]));
      for (const id of Object.keys(c.proy).sort()) filas.push({ id, t: (await m.como(ADMIN, x => tenedorDe(x, id)))!, area: areas.get(id)! });
      m.backend.tenedoresCartera = async q => {
        const de = filas.filter(f => !q.area || f.area.split(',').includes(q.area)), s = (l: typeof de, g: (t: typeof de[0]['t']) => number) => l.reduce((n, f) => n + g(f.t), 0);
        const faltan = de.filter(f => f.t.off > 0).sort((x, y) => y.t.off - x.t.off);
        return { n: de.length, on: s(de, t => t.on), off: s(de, t => t.off), llenas: de.filter(f => f.t.lleno).length, serie: Array.from({ length: 8 }, (_, k) => [s(de, t => t.h[k]), s(de, t => t.h[8 + k])] as [number, number]),
          ayuda: { ids: faltan.slice(0, 4).map(f => f.id), total: faltan.length }, total: { on: s(filas, t => t.on), off: s(filas, t => t.off) } };
      };
      expect(await m.como(email, c => carteraTenedores(c, a)), `${email} ${area}`).toEqual(ref);
      delete m.backend.tenedoresCartera;
    }
    expect(lleno(null)).toBeNull();
  });
  it('acotado a unas iniciativas y una persona, apih_cielo entrega de cada una lo mismo que el cálculo completo', async () => {
    const listas: Record<string, { id: string; j: any }[]> = {};
    for (const l of ['APIH_Proyectos', 'APIH_Cambios', 'APIH_Compromisos', 'APIH_Bitacora']) listas[l] = (await m.backend.loadList(l)).map(r => ({ id: r.id, j: JSON.parse(r.datos.slice(3)) }));
    const de = (l: string, k: string, yo: string) => listas[l]!.filter(r => r.j[k] === yo).map(r => r.id);
    m.backend.candidatosCielo = async (yo, personas, inis) => ({ inis: [...new Set([...listas.APIH_Proyectos!.filter(r => personas.includes(r.j.lider)).map(r => r.id), ...inis])],
      cambios: de('APIH_Cambios', 'solicita', yo), compromisos: de('APIH_Compromisos', 'resp', yo), bitacora: de('APIH_Bitacora', 'autor', yo) });
    const pctDe = new Map<string, { on: number; off: number }>();
    for (const email of [ADMIN, ED_TI, RESTR]) {
      const c: any = await m.como(email, x => cielo(x)), t = { on: 0, off: 0 };
      for (const p of Object.values<any>(c.proy)) for (const s of Object.values(p.st)) { if (s === 'on') t.on++; if (s === 'off') t.off++; }
      pctDe.set(email, t);
    }
    let quien = ADMIN;
    m.backend.tenedoresCartera = async () => ({ n: 0, on: 0, off: 0, llenas: 0, serie: [], ayuda: { ids: [], total: 0 }, total: pctDe.get(quien)! });
    let parciales = 0;
    for (const email of [ADMIN, ED_TI, RESTR]) for (const pide of [{ inis: ['PRJ-001'], persona: '' }, { inis: ['PRJ-009', 'NO-EXISTE'], persona: 'Ana Otra' }, { inis: [], persona: '' }]) {
      quien = email;
      const ref: any = await m.como(email, c => cielo(c)), a: any = await m.como(email, c => cielo(c, pide)), caso = `${email} ${JSON.stringify(pide)}`;
      for (const k of ['W', 'tareas', 'yo'] as const) expect(a[k], `${k} ${caso}`).toEqual(ref[k]);
      for (const k of ['proy', 'hist', 'impecables', 'pasos', 'personas'] as const) for (const id of Object.keys(a[k])) expect(a[k][id], `${k} ${id} ${caso}`).toEqual(ref[k][id]);
      for (const id of pide.inis) for (const k of ['proy', 'hist', 'pasos'] as const) expect(a[k][id], `pedida ${k} ${id} ${caso}`).toEqual(ref[k][id]);
      if (pide.persona && ref.personas[pide.persona]) expect(a.personas[pide.persona]).toBeDefined();
      if (Object.keys(a.proy).length < Object.keys(ref.proy).length) parciales++;
    }
    expect(parciales, 'de verdad lee solo una parte').toBeGreaterThan(0);
    delete m.backend.tenedoresCartera;
    const a: any = await m.como(ADMIN, c => cielo(c, { inis: ['PRJ-001'], persona: '' }));
    expect(Object.keys(a.proy), 'sin resumen al día calcula todo, una sola vez').toEqual(Object.keys(((await m.como(ADMIN, c => cielo(c))) as any).proy));
    delete m.backend.candidatosCielo;
  });
});
