/* Lecturas por pantalla (docs/contrato-lectura.md): devuelven solo la página pedida y los totales, no la lista completa.
 * Etapa 1: fija el contrato sobre el almacén actual, que aún lee todas las filas; la etapa 2 lo resuelve en la base. */
import { T, isObj, type Obj } from '../lib/j.js';
import { add } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { vis } from '../domain/lectura.js';
import { estadoHito } from './calculos.js';
import { cmdLectura } from './tipos.js';

export const LIMITE_DEF = 100, LIMITE_MAX = 200;

export async function listaHitos(ctx: Ctx, a: Obj): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const lim = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF)));
  const hoy = await ctx.hoy();
  const inis: Record<string, Obj> = {};
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) inis[r.id] = { ...r.j, esProp: r.lista === 'APIH_Propuestas' || T(r.j, 'tipo') === 'Propuesta' };
  // universo de la pantalla: filtros globales (área, tipo, persona); los totales se cuentan sobre él
  const universo: { h: Obj; id: string; e: Obj; ini: string; titulo: string; clave: string }[] = [];
  for (const r of await vis(ctx, 'APIH_Hitos')) {
    const h = r.j, ini = T(h, 'ini') ?? '', i = inis[ini];
    if (!i || ['Stand By', 'Cancelado'].includes(T(i, 'estado') ?? '')) continue;
    if (s('area') && s('area') !== 'Todas' && !(T(i, 'area') ?? '').split(',').map(x => x.trim()).includes(s('area'))) continue;
    if ((s('tipo') === 'prj' && i.esProp) || (s('tipo') === 'prop' && !i.esProp)) continue;
    if (s('persona') && ((T(h, 'resp') || T(i, 'lider')) ?? '') !== s('persona')) continue;
    const fecha = T(h, 'fecha') ?? '';
    universo.push({ h, id: r.id, e: estadoHito(h, hoy), ini, titulo: T(i, 'titulo') ?? '—', clave: `${T(h, 'completado') === 'true' ? 9 : 0}|${fecha}|${r.id}` });
  }
  const totales = { over: 0, soon: 0, ok: 0, done: 0 };
  for (const x of universo) totales[(x.e.k === 'late' ? 'done' : x.e.k) as keyof typeof totales]++;
  const semanas = Array.from({ length: 10 }, (_, k) => {
    const desde = add(hoy, k * 7)!, hasta = add(desde, 6)!;
    return { desde, n: universo.filter(x => T(x.h, 'completado') !== 'true' && (T(x.h, 'fecha') ?? '') >= desde && (T(x.h, 'fecha') ?? '') <= hasta).length };
  });
  // filtros de la tabla
  const q = s('q').toLowerCase(), cat = s('cat'), est = s('est'), iniF = s('ini'), resp = s('resp');
  const filtradas = universo.filter(x =>
    (!cat || (T(x.h, 'cat') ?? '') === (cat === '—' ? '' : cat)) &&
    (!q || ((T(x.h, 'nombre') ?? '') + x.titulo).toLowerCase().includes(q)) &&
    (!iniF || x.ini === iniF) && (!resp || T(x.h, 'resp') === resp) &&
    (!est || (est === 'done' ? x.e.k === 'done' || x.e.k === 'late' : x.e.k === est)))
    .sort((x, y) => (x.clave < y.clave ? -1 : x.clave > y.clave ? 1 : 0));
  // cursor = clave del último entregado: no salta ni repite filas si se agregan hitos entre páginas
  const desde = typeof a.p_cursor === 'string' && a.p_cursor ? filtradas.filter(x => x.clave > a.p_cursor) : filtradas;
  const pagina = desde.slice(0, lim);
  return {
    filas: pagina.map(x => ({ id: x.id, ini: x.ini, iniTitulo: x.titulo, nombre: x.h.nombre ?? '', cat: x.h.cat ?? '', fase: x.h.fase ?? '', fecha: x.h.fecha ?? null, fechaReal: x.h.fechaReal ?? null, resp: x.h.resp ?? '', completado: T(x.h, 'completado') === 'true', estado: x.e })),
    cursor: desde.length > pagina.length ? pagina[pagina.length - 1].clave : null,
    total: filtradas.length, totales, semanas,
  };
}

export const listas = { apih_lista_hitos: cmdLectura(listaHitos) };
