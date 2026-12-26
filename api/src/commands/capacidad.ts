/* Capacidad (docs/contrato-lectura.md): carga por líder con los datos de cada proyecto que la pantalla muestra y las propuestas candidatas.
 * Primer escalón: cálculo de referencia que recorre las listas. */
import { T, isObj, type Obj } from '../lib/j.js';
import { Ctx } from '../domain/ctx.js';
import { calculosBase, capacidad } from './calculos.js';
import { filtroGlobal } from './contadores.js';
import { puntajes } from './hallazgos.js';
import { cmdLectura } from './tipos.js';

export async function pantallaCapacidad(ctx: Ctx, a: Obj): Promise<Obj> {
  if ((await ctx.rol()) === null) return { meses: [], gente: [], candidatas: [] };
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const g = await filtroGlobal(ctx, s('area') === 'Todas' ? '' : s('area'), s('persona'));
  const calc = await calculosBase(ctx), c = await capacidad(ctx, calc), persona = s('persona');
  const j = (id: string): Obj => g.inis.get(id)?.j ?? {}, t = (id: string, k: string): string => T(j(id), k) ?? '';
  const gente = (c.gente as Obj[])
    .filter(p => (!persona || p.n === persona) && (p.ps as Obj[]).some(q => g.inis.has(q.id as string) && g.enFiltro(q.id as string)))
    .map(p => ({ ...p, ps: (p.ps as Obj[]).map(q => ({ ...q, titulo: t(q.id as string, 'titulo'), fase: t(q.id as string, 'fase'), rag: t(q.id as string, 'rag') })) }));
  const M: Record<string, Obj> = {}, ids = [...g.inis.keys()];
  for (const [id, i] of g.inis) M[id] = { ...i.j, _prop: i.prop };
  const pun = puntajes(calc, M, ids, Math.max(1, Math.round(await ctx.cfgNum('capacidadMax'))));
  const punto = (id: string): number => Number(pun[id]) || 0;
  const candidatas = ids.filter(id => g.inis.get(id)!.prop && g.viva(id) && g.enFiltro(id) && t(id, 'estado') === 'Vigente' && (t(id, 'fase') === 'Aprobación' || (t(id, 'fase') === 'Evaluación' && punto(id) >= 70)))
    .sort((x, y) => punto(y) - punto(x)).slice(0, 4).map(id => ({ id, titulo: t(id, 'titulo'), fase: t(id, 'fase'), lider: t(id, 'lider'), puntaje: punto(id) }));
  return { meses: c.meses, gente, candidatas };
}

export const capacidadCmd = { apih_pantalla_capacidad: cmdLectura(pantallaCapacidad) };
