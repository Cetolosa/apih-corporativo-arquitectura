/* Tenedores de la cartera («Salón de chefs» y «Meta del equipo») desde un resumen por proyecto (V031).
 * El resumen usa la misma cuenta que apih_cielo; se recalcula al guardar y, porque la semana en curso cambia con el día,
 * completo una vez al día (tools/tenedores.ts). Mientras esté atrasado o incompleto se calcula todo, como antes. */
import { T, num, rnd, isObj, type Obj } from '../lib/j.js';
import { Ctx, jd } from '../domain/ctx.js';
import { UnitOfWork, relojReal } from '../store/uow.js';
import type { Backend, Cambio, Tenedor } from '../store/types.js';
import { fasesActivas, proyeccion } from './calculos.js';
import { cielo, lunes, mas, enCartera, informeSemanal, estrellas, lleno, type Cx } from './cielo.js';
import { alcance } from './listas.js';
import { cmdLectura } from './tipos.js';

const SEMANAS = 8, CAMPOS = ['dia', 'hit', 'cmp', 'rsk', 'gob'];
const cuenta = (o: Obj, v: string, campos = CAMPOS): number => campos.filter(k => o[k] === v).length;

/** Resumen de un proyecto leyendo solo lo suyo; null si no entra en la cartera de Mi cocina */
export async function tenedorDe(ctx: Ctx, id: string): Promise<Tenedor | null> {
  const fila = await ctx.uow.row('APIH_Proyectos', id), j = fila ? jd(fila) : null;
  if (!j || !isObj(j) || !enCartera(j, await fasesActivas(ctx))) return null;
  const de = async (l: string): Promise<Obj[]> => (await ctx.uow.rowsDe1(l, id)).map(r => jd(r)).filter(isObj) as Obj[];
  const hoy = await ctx.hoy(), w0 = lunes(hoy);
  const hs = await de('APIH_Hitos'), umbral = await ctx.umbral(j, 'umbralCritico');
  const cx: Cx = {
    hit: { [id]: hs }, cmp: { [id]: await de('APIH_Compromisos') }, cam: { [id]: await de('APIH_Cambios') },
    rsk: { [id]: (await de('APIH_Riesgos')).filter(r => T(r, 'estado') !== 'Cerrado').map(r => ({ ...r, _crit: num(r, 'prob') * num(r, 'imp') >= umbral })) },
    bit: { [id]: (await de('APIH_Bitacora')).filter(informeSemanal).map(b => [(T(b, 'ts') ?? '').slice(0, 10), /sin novedades/i.test(T(b, 'texto') ?? '') ? 'nc' : 'real'] as [string, string]) },
  };
  const p = proyeccion(j, hs, hoy, await fasesActivas(ctx));
  const ci = { forecast: p.fc, desv: p.ds };
  const creada = (T(j, 'creada') ?? '0').slice(0, 10);
  if (creada > mas(w0, 6)) return null;
  const on: number[] = [], off: number[] = [];
  let actual: Obj | null = null;
  for (let wk = SEMANAS - 1; wk >= 0; wk--) {   // de la más antigua a la actual, como la serie de la pantalla
    const w = mas(w0, -7 * wk), o = creada > mas(w, 6) ? null : await estrellas(ctx, cx, j, id, w, hoy, ci);
    on.push(o ? cuenta(o, 'on', ['dia', 'hit', 'cmp']) : 0); off.push(o ? cuenta(o, 'off', ['dia', 'hit', 'cmp']) : 0);
    if (wk === 0) actual = o;
  }
  if (!actual) return null;
  return { on: cuenta(actual, 'on'), off: cuenta(actual, 'off'), lleno: lleno(actual) === true, h: [...on, ...off] };
}

const GRUPO = 20, LISTAS = ['APIH_Hitos', 'APIH_Compromisos', 'APIH_Cambios', 'APIH_Riesgos', 'APIH_Bitacora'];
/** Calcula hasta `n` pendientes dentro de la transacción en curso. `plazoMs` corta entre grupos, igual que los resúmenes. */
export async function ponerTenedoresAlDia(backend: Backend, n = 200, plazoMs = Infinity): Promise<number> {
  if (!backend.tenedoresPendientes) return 0;
  const uow = new UnitOfWork(backend, relojReal), ctx = new Ctx(uow, { email: null, service: true }), hasta = Date.now() + plazoMs;
  let hechos = 0;
  while (hechos < n) {
    const pedir = Math.min(GRUPO, n - hechos), ids = await backend.tenedoresPendientes(pedir);
    for (const l of LISTAS) await uow.precargarHijas(l, ids);   // una consulta por lista y grupo, no por proyecto
    const cambios: Cambio[] = [];
    for (const id of ids) cambios.push({ t: 'tenedor', id, r: await tenedorDe(ctx, id) });
    if (cambios.length) await backend.commit(cambios);
    hechos += ids.length;
    if (ids.length < pedir || Date.now() >= hasta) break;
  }
  return hechos;
}
UnitOfWork.derivarTenedores = backend => ponerTenedoresAlDia(backend, 200, 300);

const pct = (on: number, off: number): number => (on + off > 0 ? rnd(on / (on + off) * 100) : 0);
const enArea = (j: Obj, area: string): boolean => !area || (T(j, 'area') ?? '').split(',').includes(area);

/** «Salón de chefs» de la cartera visible (filtro global de área) y porcentaje de toda la cartera para la meta del equipo */
export async function carteraTenedores(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const area = typeof f.area === 'string' && f.area !== 'Todas' ? f.area : '';
  const cfg = await ctx.cfg(), activo = (await ctx.rol()) !== null && (T(cfg, 'cieloOn') ?? 'true') !== 'false';
  const indexada = referencia || !activo ? undefined : ctx.uow.backend.tenedoresCartera?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), area, hoy: await ctx.hoy() });
    if (r) return { n: r.n, on: r.on, off: r.off, llenas: r.llenas, serie: r.serie.map(([on, off]) => pct(on, off)), ayuda: r.ayuda, pct: pct(r.total.on, r.total.off) };
  }
  const c = await cielo(ctx);
  const todos: string[] = Object.keys(c.proy).sort();
  const filas = new Map<string, Obj>();
  for (const id of todos) { const r = await ctx.uow.row('APIH_Proyectos', id), j = r ? jd(r) : null; if (j) filas.set(id, j); }
  const ids = todos.filter(id => filas.has(id) && enArea(filas.get(id)!, area));
  const suma = (l: string[], v: string): number => l.reduce((s, id) => s + cuenta(c.proy[id].st, v), 0);
  const serie = Array.from({ length: SEMANAS }, (_, k) => { let on = 0, off = 0; for (const id of ids) { const h = c.hist[id]?.[k]; if (h) { on += h[0]; off += h[1]; } } return pct(on, off); });
  const faltan = ids.filter(id => cuenta(c.proy[id].st, 'off') > 0).sort((x, y) => cuenta(c.proy[y].st, 'off') - cuenta(c.proy[x].st, 'off'));
  return { n: ids.length, on: suma(ids, 'on'), off: suma(ids, 'off'), llenas: ids.filter(id => c.proy[id].lleno === true).length, serie, ayuda: { ids: faltan.slice(0, 4), total: faltan.length }, pct: pct(suma(todos, 'on'), suma(todos, 'off')) };
}

/** Porcentaje de tenedores encendidos de todo lo visible, desde el resumen guardado; null si no hay resumen al día */
export async function pctCartera(ctx: Ctx): Promise<number | null> {
  const r = await ctx.uow.backend.tenedoresCartera?.({ ...(await alcance(ctx)), area: '', hoy: await ctx.hoy() });
  return r ? pct(r.total.on, r.total.off) : null;
}

export const tenedoresCmd = { apih_tenedores_cartera: cmdLectura((ctx, a) => carteraTenedores(ctx, a)) };
