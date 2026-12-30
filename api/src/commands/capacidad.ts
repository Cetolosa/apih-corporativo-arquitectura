/* Capacidad (docs/contrato-lectura.md): carga por líder con los datos de cada proyecto que la pantalla muestra y las propuestas candidatas.
 * Azure SQL agrega desde el resumen por iniciativa; el cálculo sobre las listas es la referencia. */
import { T, isObj, type Obj } from '../lib/j.js';
import { Ctx } from '../domain/ctx.js';
import { calculosBase, capacidad, filaCapacidad, mesesDesde } from './calculos.js';
import { alcance, inisDe } from './listas.js';
import { filtroGlobal } from './contadores.js';
import { puntajes } from './hallazgos.js';
import { cmdLectura } from './tipos.js';

export const TOPE_PROYECTOS = 200;

export async function pantallaCapacidad(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  if ((await ctx.rol()) === null) return { meses: [], gente: [], candidatas: [] };
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const area = s('area') === 'Todas' ? '' : s('area'), persona = s('persona'), abierta = s('abierta');
  const capmax = Math.max(1, Math.round(await ctx.cfgNum('capacidadMax')));
  // con un almacén indexado se agrega en la base. Con filtro por persona, la pantalla envía las iniciativas en que participa
  const suyas = persona ? inisDe(f) : null;
  const indexada = referencia || (persona && !suyas) ? undefined : ctx.uow.backend.capacidad?.bind(ctx.uow.backend);
  if (indexada) {
    const hoy = await ctx.hoy(), meses = mesesDesde(hoy), cfg = await ctx.cfg();
    const d = await indexada({ ...(await alcance(ctx)), area, abierta, hoy, meses, cap: capmax, veMontos: await ctx.veMontos(), topeProyectos: TOPE_PROYECTOS, persona, inis: suyas, capPers: isObj(cfg.capPers) ? cfg.capPers : {} });
    if (d) return { meses, candidatas: d.candidatas, gente: d.gente.map(p => ({ ...filaCapacidad(p.n, p.ns, isObj(cfg.capPers) ? cfg.capPers : {}, capmax), np: p.np, ps: p.n === abierta ? d.proyectos : [] })) };
  }
  const g = await filtroGlobal(ctx, area, persona, suyas);
  const calc = await calculosBase(ctx), c = await capacidad(ctx, calc);
  const j = (id: string): Obj => g.inis.get(id)?.j ?? {}, t = (id: string, k: string): string => T(j(id), k) ?? '';
  const gente = (c.gente as Obj[])
    .filter(p => (!persona || p.n === persona) && (p.ps as Obj[]).some(q => g.inis.has(q.id as string) && g.enFiltro(q.id as string)))
    .map(p => {
      const ps = p.ps as Obj[];   // los proyectos solo de la persona abierta: la pantalla muestra el resto como cantidad
      return { ...p, np: ps.length, ps: p.n !== abierta ? [] : [...ps].sort((x, y) => (String(x.id) < String(y.id) ? -1 : 1)).slice(0, TOPE_PROYECTOS).map(q => ({ ...q, titulo: t(q.id as string, 'titulo'), fase: t(q.id as string, 'fase'), rag: t(q.id as string, 'rag') })) };
    });
  const M: Record<string, Obj> = {}, ids = [...g.inis.keys()];
  for (const [id, i] of g.inis) M[id] = { ...i.j, _prop: i.prop };
  const cfg = await ctx.cfg(), pun = puntajes(calc, M, ids, capmax, isObj(cfg.capPers) ? cfg.capPers : {});
  const punto = (id: string): number => Number(pun[id]) || 0;
  const candidatas = ids.filter(id => g.inis.get(id)!.prop && g.viva(id) && g.enFiltro(id) && t(id, 'estado') === 'Vigente' && (t(id, 'fase') === 'Aprobación' || (t(id, 'fase') === 'Evaluación' && punto(id) >= 70)))
    .sort((x, y) => punto(y) - punto(x)).slice(0, 4).map(id => ({ id, titulo: t(id, 'titulo'), fase: t(id, 'fase'), lider: t(id, 'lider'), puntaje: punto(id) }));
  return { meses: c.meses, gente, candidatas };
}

export const capacidadCmd = { apih_pantalla_capacidad: cmdLectura((ctx, a) => pantallaCapacidad(ctx, a)) };
