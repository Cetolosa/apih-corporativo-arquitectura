/* Análisis del portafolio (docs/contrato-lectura.md): hasta 200 hallazgos, los más severos primero, con los conteos sobre todos.
 * Por ahora las reglas se evalúan recorriendo las listas; falta la versión indexada. */
import { isObj, num, type Obj } from '../lib/j.js';
import { Ctx } from '../domain/ctx.js';
import { calculosBase } from './calculos.js';
import { filtroGlobal } from './contadores.js';
import { hallazgos, reglasRiesgo } from './hallazgos.js';
import { alcance, umbrales } from './listas.js';
import { cmdLectura } from './tipos.js';

export const TOPE_HALLAZGOS = 200;
const GRUPOS: Record<string, string> = { PMO: 'pmo', Riesgos: 'riesgos', Roadmap: 'roadmap' };

/** Reglas de cada riesgo (sin las de dependencias) con lectura indexada: hallazgos por severidad y los primeros de cada una.
 *  Aún no la usa la pantalla: entra cuando PMO y roadmap tengan la suya. `null` si el almacén no la ofrece. */
export async function hallazgosDeRiesgos(ctx: Ctx, area: string): Promise<{ porSev: Record<string, number>; filas: Obj[] } | null> {
  const leer = ctx.uow.backend.hallazgosRiesgos?.bind(ctx.uow.backend);
  if (!leer) return null;
  const cfg = await ctx.cfg();
  if ((await ctx.rol()) === null || (isObj(cfg.reglas) && cfg.reglas.riesgos === false)) return { porSev: {}, filas: [] };
  const r = await leer({ ...(await alcance(ctx)), ...(await umbrales(ctx)), area, tope: TOPE_HALLAZGOS, umbralSin: num(cfg, 'umbralCritico') });   // sin iniciativa visible las reglas usan el valor guardado (0 si no hay), como apih_calculos
  const filas = r.filas.flatMap(x => reglasRiesgo(x.id, { desc: x.desc, mit: x.mit, estado: x.estado, dueno: x.dueno, prob: x.prob, imp: x.imp }, x.ini || null, x.enM, x.prob * x.imp >= x.u, x.prob * x.imp));
  const sev = (s: number): Obj[] => filas.filter(x => x.sev === s).slice(0, TOPE_HALLAZGOS);
  return { porSev: r.porSev, filas: [...sev(3), ...sev(2)] };
}

export async function pantallaAnalisis(ctx: Ctx, a: Obj): Promise<Obj> {
  const nada = { filas: [], n: 0, total: 0, porSev: {}, porGrupo: {} };
  if ((await ctx.rol()) === null) return nada;
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const area = s('area') === 'Todas' ? '' : s('area'), grupo = s('grupo'), sev = Number(f.sev) || 0;
  const g = await filtroGlobal(ctx, area, s('persona'));
  const h = await hallazgos(ctx, await calculosBase(ctx)), cfg = await ctx.cfg(), reglas: Obj = isObj(cfg.reglas) ? cfg.reglas : {};
  const todos = (h.hallazgos as Obj[]).filter(x => reglas[GRUPOS[x.grupo as string] ?? ''] !== false
    && (!(x.inis as string[]).length || (x.inis as string[]).some(id => g.inis.has(id) && g.enFiltro(id))));
  const porSev: Obj = {}, porGrupo: Obj = {};
  for (const x of todos) { porSev[x.sev as number] = ((porSev[x.sev as number] as number) ?? 0) + 1; porGrupo[x.grupo as string] = ((porGrupo[x.grupo as string] as number) ?? 0) + 1; }
  const elegidos = todos.filter(x => (!sev || x.sev === sev) && (!grupo || x.grupo === grupo));
  return { filas: elegidos.slice(0, TOPE_HALLAZGOS), n: elegidos.length, total: todos.length, porSev, porGrupo };
}

export const analisis = {
  apih_pantalla_analisis: cmdLectura((ctx, a) => pantallaAnalisis(ctx, a)),
};
