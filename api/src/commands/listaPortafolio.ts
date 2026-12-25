/* Contrato de la tabla de Iniciativas por página (docs/contrato-lectura.md). Cálculo de REFERENCIA: recorre toda la cartera.
 * Sirve para fijar la respuesta y comparar contra él la lectura con resumen guardado; no escala por sí solo. */
import { T, num, isArr, isObj, type Obj } from '../lib/j.js';
import { vis } from '../domain/lectura.js';
import { palabras, terminos } from '../domain/palabras.js';
import { calculosBase } from './calculos.js';
import { LIMITE_DEF, LIMITE_MAX } from './listas.js';
import { CATALOGO, MONEDAS, esPropuesta, estaHecha } from '../domain/resumen.js';
import { sinMontos } from '../domain/registros.js';
import { alcance } from './listas.js';
import type { PaginaPortafolio, Tolerancia } from '../store/types.js';
import type { Ctx } from '../domain/ctx.js';
import { cmdLectura } from './tipos.js';

type Fila = { id: string; registro: Obj; calc: { avance: number; desv: number }; atrasado: boolean; hitos: { listos: number; total: number; proximo: Obj | null }; prop: boolean; afase: number };
type Valor = string | number;
/** Órdenes de la tabla. Los de catálogo (fase, estado, RAG, prioridad) usan el orden del catálogo, no el alfabético. */
const ORDEN: Record<string, (x: Fila, cat: (k: string, v: string | null) => number) => Valor> = {
  id: x => x.id, titulo: x => (T(x.registro, 'titulo') ?? '').toLowerCase().slice(0, 400).trimEnd(), lider: x => T(x.registro, 'lider') ?? '',
  fase: (x, cat) => cat('fase', T(x.registro, 'fase')), estado: (x, cat) => cat('estado', T(x.registro, 'estado')),
  rag: (x, cat) => cat('rag', T(x.registro, 'rag')), prioridad: (x, cat) => cat('prio', T(x.registro, 'prioridad')),
  avance: x => Number(x.calc.avance) || 0, afase: x => x.afase, desv: x => Number(x.calc.desv) || 0,
  hitosn: x => (x.hitos.total ? x.hitos.listos / x.hitos.total : -1), inicioPlan: x => T(x.registro, 'inicioPlan') ?? '', finPlan: x => T(x.registro, 'finPlan') ?? '',
  presupuesto: x => num(x.registro, 'presupuesto'),
};
const comparar = (a: [Valor, string], b: [Valor, string], dir: number): number =>
  (a[0] < b[0] ? -dir : a[0] > b[0] ? dir : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
const lee = (cursor: string): [Valor, string] | null => {
  try { const c = JSON.parse(cursor); return isArr(c) && c.length === 2 ? [c[0] as Valor, String(c[1])] : null; } catch { return null; }
};

export async function listaPortafolio(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF)));
  const nada: Obj = { filas: [], cursor: null, total: 0, universo: { proyectos: 0, propuestas: 0, responsables: [] }, totales: { presupuesto: {}, gastado: {}, beneficio: {}, avance: 0, atrasados: 0 } };
  if ((await ctx.rol()) === null) return nada;
  const clave = Object.hasOwn(ORDEN, s('orden')) ? s('orden') : 'id', dir = Number(f.dir) === -1 ? -1 : 1;
  const cur = typeof a.p_cursor === 'string' && a.p_cursor ? lee(a.p_cursor) : null;
  const indexada = referencia ? undefined : ctx.uow.backend.portafolioPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), veMontos: await ctx.veMontos(), area: s('area') === 'Todas' ? '' : s('area'), tipo: s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '',
      q: s('q'), fase: s('fase'), estado: s('estado'), rag: s('rag'), tini: s('tini'), prio: s('prio'), resp: s('resp'), hideDone: f.hideDone === true, orden: clave, dir, hoy: await ctx.hoy(), cursor: cur, limite, tolerancia: await tolerancias(ctx) });
    if (r) return respuesta(ctx, r, limite);
  }
  const calc = (await calculosBase(ctx)).ini as Record<string, Obj>;
  const hitos: Record<string, Obj[]> = {};
  for (const r of await vis(ctx, 'APIH_Hitos')) (hitos[T(r.j, 'ini') ?? ''] ??= []).push({ ...r.j, id: r.id });
  const todas: Fila[] = (await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')).map(r => {
    const hs = hitos[r.id] ?? [], c = calc[r.id] ?? {};
    const pendientes = hs.filter(h => T(h, 'completado') !== 'true' && T(h, 'fecha')).sort((x, y) => (String(x.fecha) < String(y.fecha) ? -1 : String(x.fecha) > String(y.fecha) ? 1 : String(x.id) < String(y.id) ? -1 : 1));
    const actual = (isArr(c.ventanas) ? (c.ventanas as Obj[]) : []).find(v => v.fase === T(r.j, 'fase'));
    const p = pendientes[0];
    return { id: r.id, registro: r.j, calc: { avance: Number(c.avance) || 0, desv: Number(c.desv) || 0 }, atrasado: c.atrasado === true, prop: esPropuesta(r.lista, r.j),
      afase: actual?.unidades ? Number(actual.avance) : Math.round(Number(c.avance) || 0),
      hitos: { listos: hs.filter(h => T(h, 'completado') === 'true').length, total: hs.length, proximo: p ? { id: p.id, nombre: p.nombre ?? '', fecha: p.fecha } : null } };
  });
  // universo de la pantalla: filtro global de área; el selector de tipo solo acota la tabla
  const universo = todas.filter(x => !(s('area') && s('area') !== 'Todas' && !(T(x.registro, 'area') ?? '').split(',').map(v => v.trim()).includes(s('area'))));
  const busca = terminos(s('q')), tipo = s('tipo');
  const hecho = (x: Fila) => estaHecha(x.prop, T(x.registro, 'estado') ?? '');
  const igual: [string, string][] = [['fase', 'fase'], ['estado', 'estado'], ['rag', 'rag'], ['tini', 'tipoIni'], ['prio', 'prioridad'], ['resp', 'lider']];
  const filtradas = universo.filter(x =>
    !(tipo === 'prj' && x.prop) && !(tipo === 'prop' && !x.prop) && igual.every(([k, campo]) => !s(k) || T(x.registro, campo) === s(k)) && !(f.hideDone === true && hecho(x)) &&
    (!busca.length || (hay => busca.every(t => hay.some(p => p.startsWith(t))))(palabras([x.id, ...['titulo', 'lider', 'sponsor', 'proveedor', 'desc'].map(k => T(x.registro, k) ?? '')].join(' ')))));
  const cat = (k: string, v: string | null) => CATALOGO[k as keyof typeof CATALOGO].indexOf(v ?? '');
  const par = (x: Fila): [Valor, string] => [ORDEN[clave](x, cat), x.id];
  const ordenadas = filtradas.map(x => ({ x, p: par(x) })).sort((a, b) => comparar(a.p, b.p, dir));
  const resto = cur ? ordenadas.filter(o => comparar(o.p, cur, dir) > 0) : ordenadas;
  const vistas = resto.slice(0, limite);
  const suma = (lista: Fila[], campo: string) => lista.reduce<Record<string, number>>((m, x) => {
    const v = num(x.registro, campo), mon = MONEDAS.includes(T(x.registro, 'moneda') ?? '') ? T(x.registro, 'moneda')! : 'CLP';
    if (v) m[mon] = (m[mon] ?? 0) + v;
    return m;
  }, {});
  return {
    filas: vistas.map(({ x }) => ({ id: x.id, registro: x.registro, calc: x.calc, hitos: x.hitos, afase: x.afase })),
    cursor: resto.length > vistas.length ? JSON.stringify(vistas[vistas.length - 1].p) : null,
    total: filtradas.length,
    universo: { proyectos: universo.filter(x => !x.prop).length, propuestas: universo.filter(x => x.prop).length,
      responsables: [...new Set(universo.map(x => T(x.registro, 'lider') ?? ''))].filter(Boolean).sort() },
    totales: {
      presupuesto: suma(filtradas, 'presupuesto'), gastado: suma(filtradas.filter(x => !x.prop), 'gastado'), beneficio: suma(filtradas, 'beneficio'),
      avance: promedio(filtradas.filter(x => !x.prop).map(x => x.calc.avance)), atrasados: filtradas.filter(x => !x.prop && x.atrasado).length,
    },
  };
}

const promedio = (v: number[]): number => (v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length * 100) / 100 : 0);

/** La tolerancia de atraso rige por quien lidera, salvo que la organización la haya fijado (misma regla que ctx.umbral) */
async function tolerancias(ctx: Ctx): Promise<Tolerancia> {
  const org = await ctx.cfgNum('tolDesv'), lideres: Record<string, number> = {};
  for (const p of await ctx.uow.perfiles()) {
    const nombre = p.nombre?.trim().toLowerCase();
    if (!nombre || Object.hasOwn(lideres, nombre)) continue;
    lideres[nombre] = await ctx.umbral({ lider: p.nombre }, 'tolDesv');
  }
  return { org, lideres };
}

/** La misma forma de respuesta desde la lectura indexada */
async function respuesta(ctx: Ctx, r: PaginaPortafolio, limite: number): Promise<Obj> {
  const ve = await ctx.veMontos(), claves = (await ctx.uow.meta()).claves_monto;
  const vistas = r.filas.slice(0, limite), u = vistas[vistas.length - 1];
  return {
    filas: vistas.map(x => {
      let registro: Obj = {}; try { registro = JSON.parse(x.datos.slice(3)); } catch { /* fila ilegible */ }
      return { id: x.id, registro: ve ? registro : sinMontos('APIH_Proyectos', registro, claves), calc: { avance: x.avance, desv: x.desv }, afase: x.afase,
        hitos: { listos: x.listos, total: x.total_hitos, proximo: x.prox_id === null ? null : { id: x.prox_id, nombre: x.prox_nombre, fecha: x.prox_fecha } } };
    }),
    cursor: r.filas.length > limite ? JSON.stringify([u.v, u.id]) : null,
    total: r.total, universo: r.universo, totales: r.totales,
  };
}

export const listasPortafolio = { apih_lista_portafolio: cmdLectura(listaPortafolio) };
