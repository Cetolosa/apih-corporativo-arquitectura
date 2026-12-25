/* Calendario: hitos, entregas y vencimientos (decisiones, riesgos, acciones y compromisos de comité) entre dos fechas.
 * Comités, ciclos de presentación y eventos propios son pocos y la pantalla ya los tiene: no vienen aquí.
 * Este es el cálculo de referencia: recorre lo visible. La consulta indexada tendrá que dar lo mismo. */
import { T, isArr, isObj, type Obj } from '../lib/j.js';
import { fechaValida } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { vis } from '../domain/lectura.js';
import { calculosBase } from './calculos.js';
import { estaHecha, esPropuesta } from '../domain/resumen.js';
import { cmdLectura } from './tipos.js';

export const TIPOS_CAL = ['Hito', 'Entrega', 'Vencimiento'];
const TOPE_DIA = 4, LIMITE = 100, LIMITE_MAX = 500, DIAS_MAX = 62;
const ENTREGAN = ['Planificación', 'Ejecución', 'Transición', 'Cierre'];
/** orden dentro de un mismo día: el de la pantalla */
const ORDEN = { hito: 0, ent: 1, dec: 2, rsk: 3, acu: 4 } as const;
export interface Evento { f: string; k: keyof typeof ORDEN; id: string; ini: string; l: string; s: string; resp: string; done?: boolean; rag?: string; comp?: boolean; comite?: string }

async function eventos(ctx: Ctx): Promise<{ ev: Evento[]; areas: Map<string, string[]> }> {
  const calc = (await calculosBase(ctx)).ini as Record<string, Obj>;
  const inis = new Map<string, Obj>(), areas = new Map<string, string[]>(), ev: Evento[] = [];
  const reg = await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Decisiones', 'APIH_Riesgos', 'APIH_Comites');
  const de = (l: string) => reg.filter(r => r.lista === l);
  const t = (j: Obj, k: string): string => T(j, k) ?? '';
  for (const r of [...de('APIH_Proyectos'), ...de('APIH_Propuestas')]) {
    inis.set(r.id, r.j);
    areas.set(r.id, t(r.j, 'area').split(',').map(v => v.trim()).filter(Boolean));
  }
  const sb = (id: string): boolean => t(inis.get(id) ?? {}, 'estado') === 'Stand By';
  for (const r of de('APIH_Hitos')) {
    const id = t(r.j, 'ini'), i = inis.get(id);
    if (i && !sb(id)) ev.push({ f: t(r.j, 'fecha'), k: 'hito', id: r.id, ini: id, l: t(r.j, 'nombre'), s: t(i, 'titulo'), resp: t(r.j, 'resp'), done: t(r.j, 'completado') === 'true' });
  }
  for (const r of [...de('APIH_Proyectos'), ...de('APIH_Propuestas')]) {
    const prop = esPropuesta(r.lista, r.j), c = calc[r.id] ?? {};
    if (estaHecha(prop, t(r.j, 'estado')) || !ENTREGAN.includes(t(r.j, 'fase'))) continue;
    ev.push({ f: String(c.forecast || t(r.j, 'finEst') || t(r.j, 'finPlan')), k: 'ent', id: r.id, ini: r.id, l: t(r.j, 'titulo'), s: t(r.j, 'fase'), resp: t(r.j, 'lider'), rag: t(r.j, 'rag') });
  }
  for (const r of de('APIH_Decisiones')) if (t(r.j, 'estado') === 'Pendiente' && !sb(t(r.j, 'ini')))
    ev.push({ f: t(r.j, 'limite'), k: 'dec', id: r.id, ini: t(r.j, 'ini'), l: t(r.j, 'titulo'), s: t(r.j, 'tipo'), resp: t(r.j, 'solicita') });
  for (const r of de('APIH_Riesgos')) {
    const id = t(r.j, 'ini'), i = inis.get(id);
    if (t(r.j, 'estado') !== 'Cerrado' && !sb(id)) ev.push({ f: t(r.j, 'fRev'), k: 'rsk', id: r.id, ini: id, l: t(r.j, 'desc'), s: i ? t(i, 'titulo') : '', resp: t(r.j, 'dueno') });
  }
  for (const c of de('APIH_Comites')) for (const col of ['acciones', 'compromisos'] as const) {
    const v = c.j[col];
    if (isArr(v)) v.forEach((a, n) => {
      if (isObj(a) && ['Abierta', 'Abierto'].includes(t(a, 'estado')))
        ev.push({ f: t(a, 'limite'), k: 'acu', id: String(a.id ?? `${c.id}-${col}-${n}`), ini: t(a, 'ini'), l: t(a, 'texto'), s: t(a, 'resp'), resp: '', comp: col === 'compromisos', comite: c.id });
    });
  }
  return { ev: ev.filter(e => (e.f = e.f.slice(0, 10)) !== '' && fechaValida(e.f)), areas };
}

/** `p_filtros`: `desde`, `hasta` (la grilla), `listaDesde`, `listaHasta` (el detalle), `tipos`, `area` (global), `ini` */
export async function listaCalendario(ctx: Ctx, a: Obj): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const nada: Obj = { dias: {}, filas: [], cursor: null, total: 0, universo: 0 };
  const desde = s('desde'), hasta = s('hasta');
  if ((await ctx.rol()) === null || !fechaValida(desde) || !fechaValida(hasta) || hasta < desde || (Date.parse(hasta) - Date.parse(desde)) / 86400000 >= DIAS_MAX) return nada;
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE) || LIMITE)));
  const tipos = isArr(f.tipos) ? f.tipos.map(String) : TIPOS_CAL, area = s('area') === 'Todas' ? '' : s('area'), ini = s('ini');
  const { ev, areas } = await eventos(ctx);
  const tipo = (e: Evento): string => (e.k === 'hito' ? 'Hito' : e.k === 'ent' ? 'Entrega' : 'Vencimiento');
  const delTipo = ev.filter(e => tipos.includes(tipo(e)));
  const filtrados = delTipo.filter(e => !(area && !(areas.get(e.ini) ?? []).includes(area)) && !(ini && e.ini !== ini))
    .sort((x, y) => (x.f !== y.f ? (x.f < y.f ? -1 : 1) : ORDEN[x.k] - ORDEN[y.k] || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)));
  const dias: Record<string, { n: number; top: Evento[] }> = {};
  for (const e of filtrados) if (e.f >= desde && e.f <= hasta) {
    const d = (dias[e.f] ??= { n: 0, top: [] });
    d.n++;
    if (d.top.length < TOPE_DIA) d.top.push(e);
  }
  const ld = fechaValida(s('listaDesde')) ? s('listaDesde') : desde, lh = fechaValida(s('listaHasta')) ? s('listaHasta') : hasta;
  const detalle = filtrados.filter(e => e.f >= ld && e.f <= lh);
  const clave = (e: Evento): string => `${e.f}|${ORDEN[e.k]}|${e.id}`;
  const cur = typeof a.p_cursor === 'string' ? a.p_cursor : '';
  const resto = cur ? detalle.filter(e => clave(e) > cur) : detalle, filas = resto.slice(0, limite);
  return { dias, filas, cursor: resto.length > filas.length ? clave(filas[filas.length - 1]) : null, total: detalle.length, universo: delTipo.length };
}

export const listasCalendario = { apih_lista_calendario: cmdLectura(listaCalendario) };
