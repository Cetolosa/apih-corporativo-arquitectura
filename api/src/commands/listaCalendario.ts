/* Calendario: hitos, entregas y vencimientos (decisiones, riesgos, acciones y compromisos de comité) entre dos fechas.
 * Comités, ciclos de presentación y eventos propios son pocos y la pantalla ya los tiene: no vienen aquí.
 * La consulta indexada (Azure SQL) y el cálculo de referencia, que recorre lo visible, deben dar lo mismo. */
import { T, isArr, isObj, type Obj } from '../lib/j.js';
import { fechaValida } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { vis } from '../domain/lectura.js';
import { calculosBase } from './calculos.js';
import { estaHecha, esPropuesta } from '../domain/resumen.js';
import { cmdLectura } from './tipos.js';
import { alcance, inisDe, esDe } from './listas.js';
import type { FilaCalendario } from '../store/types.js';

export const TIPOS_CAL = ['Hito', 'Entrega', 'Vencimiento'];
const TOPE_DIA = 4, LIMITE = 100, LIMITE_MAX = 500, DIAS_MAX = 62;
/** orden dentro de un mismo día: el de la pantalla */
const ORDEN = { hito: 0, ent: 1, dec: 2, rsk: 3, acu: 4 } as const;
export interface Evento { f: string; k: keyof typeof ORDEN; id: string; ini: string; l: string; s: string; resp: string; done?: boolean; rag?: string; comp?: boolean; comite?: string }

/** entregan las iniciativas en cualquier fase de proyecto de la metodología, también las personalizadas */
async function eventos(ctx: Ctx): Promise<{ ev: Evento[]; areas: Map<string, string[]>; lideres: Map<string, string> }> {
  const calc = (await calculosBase(ctx)).ini as Record<string, Obj>;
  const entregan = await ctx.fases(false);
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
    if (estaHecha(prop, t(r.j, 'estado')) || !entregan.includes(t(r.j, 'fase'))) continue;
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
  return { ev: ev.filter(e => (e.f = e.f.slice(0, 10)) !== '' && fechaValida(e.f)), areas, lideres: new Map([...inis].map(([id, j]) => [id, T(j, 'lider') ?? ''])) };
}

/** `p_filtros`: `desde`, `hasta` (la grilla), `listaDesde`, `listaHasta` (el detalle), `tipos`, `area` (global), `ini` */
/** El mismo evento que el cálculo de referencia, armado con el registro leído */
function deFila(x: FilaCalendario): Evento {
  let j: Obj = {}; try { j = JSON.parse(x.datos.slice(3)); } catch { /* fila ilegible */ }
  const t = (o: Obj, k: string): string => T(o, k) ?? '', base = { f: x.f, id: x.id, ini: x.ini };
  if (x.o === 0) return { ...base, k: 'hito', l: t(j, 'nombre'), s: x.titulo ?? '', resp: t(j, 'resp'), done: t(j, 'completado') === 'true' };
  if (x.o === 1) return { ...base, k: 'ent', l: t(j, 'titulo'), s: t(j, 'fase'), resp: t(j, 'lider'), rag: t(j, 'rag') };
  if (x.o === 2) return { ...base, k: 'dec', l: t(j, 'titulo'), s: t(j, 'tipo'), resp: t(j, 'solicita') };
  if (x.o === 3) return { ...base, k: 'rsk', l: t(j, 'desc'), s: x.titulo ?? '', resp: t(j, 'dueno') };
  const col = j[x.col], a: Obj = isArr(col) && isObj(col[x.pos]) ? (col[x.pos] as Obj) : {};
  return { ...base, k: 'acu', l: t(a, 'texto'), s: t(a, 'resp'), resp: '', comp: x.col === 'compromisos', comite: x.reg };
}

export async function listaCalendario(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const nada: Obj = { dias: {}, filas: [], cursor: null, total: 0, universo: 0, filtrados: 0 };
  const desde = s('desde'), hasta = s('hasta');
  if ((await ctx.rol()) === null || !fechaValida(desde) || !fechaValida(hasta) || hasta < desde || (Date.parse(hasta) - Date.parse(desde)) / 86400000 >= DIAS_MAX) return nada;
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE) || LIMITE)));
  const tipos = isArr(f.tipos) ? f.tipos.map(String) : TIPOS_CAL, area = s('area') === 'Todas' ? '' : s('area'), ini = s('ini');
  const dentro = (v: string, x: string): string => (fechaValida(v) ? v : x);
  const ld = [dentro(s('listaDesde'), desde), desde].sort()[1], lh = [dentro(s('listaHasta'), hasta), hasta].sort()[0];
  const cur = typeof a.p_cursor === 'string' ? a.p_cursor : '';
  // con persona: hitos de quien responde (o lidera) y entregas de quien lidera; lo demás, de quien figura y, sin nombre, de sus iniciativas.
  // El universo (el «de N» de la pantalla) cuenta las entregas de todas sus iniciativas.
  const persona = s('persona'), inis = persona ? inisDe(f) ?? [] : null;
  const indexada = referencia ? undefined : ctx.uow.backend.calendarioPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const c = cur.split('|');
    const r = await indexada({ ...(await alcance(ctx)), hoy: await ctx.hoy(), entregan: await ctx.fases(false), desde, hasta, listaDesde: ld, listaHasta: lh, tipos: tipos.filter(x => TIPOS_CAL.includes(x)), area, ini, persona, inis,
      cursor: c.length >= 4 ? [c[0], Number(c[1]), c.slice(2, -1).join('|'), c[c.length - 1]] : null, limite, tope: TOPE_DIA });
    if (r) {
      const dias: Record<string, { n: number; top: Evento[] }> = {};
      for (const d of r.dias) dias[d.f] = { n: d.n, top: [] };
      for (const x of r.top) dias[x.f].top.push(deFila(x));
      const vistas = r.filas.slice(0, limite), u = vistas[vistas.length - 1];
      return { dias, filas: vistas.map(deFila), cursor: r.filas.length > limite ? `${u.f}|${u.o}|${u.id}|${u.reg}` : null, total: r.total, universo: r.universo, filtrados: r.filtrados };
    }
  }
  const { ev, areas, lideres } = await eventos(ctx);
  const tipo = (e: Evento): string => (e.k === 'hito' ? 'Hito' : e.k === 'ent' ? 'Entrega' : 'Vencimiento');
  const suya = esDe(inis);
  const propio = (e: Evento): boolean => !persona || (e.k === 'hito' ? (e.resp || lideres.get(e.ini)) === persona : e.k !== 'ent' || suya(e.ini));
  const deLa = (e: Evento): boolean => { if (!persona || e.k === 'hito') return true; if (e.k === 'ent') return e.resp === persona; const r = e.k === 'acu' ? e.s : e.resp; return r ? r === persona : suya(e.ini); };
  const delTipo = ev.filter(e => tipos.includes(tipo(e)) && propio(e));
  const filtrados = delTipo.filter(e => deLa(e) && !(area && !(areas.get(e.ini) ?? []).includes(area)) && !(ini && e.ini !== ini))
    .sort((x, y) => (x.f !== y.f ? (x.f < y.f ? -1 : 1) : ORDEN[x.k] - ORDEN[y.k] || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0) || ((x.comite ?? '') < (y.comite ?? '') ? -1 : (x.comite ?? '') > (y.comite ?? '') ? 1 : 0)));
  const dias: Record<string, { n: number; top: Evento[] }> = {};
  for (const e of filtrados) if (e.f >= desde && e.f <= hasta) {
    const d = (dias[e.f] ??= { n: 0, top: [] });
    d.n++;
    if (d.top.length < TOPE_DIA) d.top.push(e);
  }
  const detalle = filtrados.filter(e => e.f >= ld && e.f <= lh);
  const clave = (e: Evento): string => `${e.f}|${ORDEN[e.k]}|${e.id}|${e.comite ?? ''}`;
  const resto = cur ? detalle.filter(e => clave(e) > cur) : detalle, filas = resto.slice(0, limite);
  return { dias, filas, cursor: resto.length > filas.length ? clave(filas[filas.length - 1]) : null, total: detalle.length, universo: delTipo.length, filtrados: filtrados.length };
}

export const listasCalendario = { apih_lista_calendario: cmdLectura(listaCalendario) };
